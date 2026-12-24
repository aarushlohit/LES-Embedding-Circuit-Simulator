//! ESP32 WebAssembly compatibility mode, compile step: the student's C++ is compiled by a real compiler (clang, wasm32-wasi, libc++) against the
//! documented LES Arduino-ESP32 header (engines/wasm/shim) and prepared for suspension with binaryen asyncify. The result is a WebAssembly module
//! that the UI runs inside the WebAssembly sandbox. Student code is never executed natively: only the compiler runs here, inside the same
//! resource-limited runner as the other engines (T08). Toolchain: LES_WASM_ROOT (default ~/.local/share/les-dev/wasm/root) + clang++ on PATH.
//! Created by AarushLohit.

use crate::tools::{run_confined, tool_ro, Confine, JobSlot, TempDir};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::Duration;

const MAX_FILES: usize = 40;
const MAX_TOTAL: usize = 768 * 1024;
const MAX_WASM: u64 = 8 * 1024 * 1024;
const SHIM: &[(&str, &str)] = &[("Arduino.h", include_str!("../../../../engines/wasm/shim/Arduino.h"))];
/// Header names that resolve to the compatibility layer (everything the layer implements). Any other `#include` is a normal "file not found" error.
const FORWARD: &[&str] = &[
    "Wire.h", "Servo.h", "ESP32Servo.h", "LiquidCrystal.h", "Preferences.h", "EEPROM.h", "SPI.h", "Stream.h", "Print.h", "WString.h", "WiFi.h", "WiFiClient.h", "PubSubClient.h",
    "Adafruit_BMP280.h", "Adafruit_SHT31.h", "Adafruit_Sensor.h", "Adafruit_I2CDevice.h",
];
/// Names of the host imports that may suspend the program (must match engines/wasm/index.ts).
const SUSPENDING: &[&str] = &[
    "pin_mode", "digital_write", "digital_read", "analog_read", "analog_write", "tone", "no_tone", "servo", "millis", "micros", "delay_us", "serial_write", "serial_available", "serial_read", "i2c_write",
    "i2c_read", "lcd", "nvm_set", "nvm_get", "spi_transfer", "lib", "lib_str",
];
const EXPORTS: &[&str] = &[
    "les_run", "les_call_isr", "les_call_timer", "les_async_buf", "les_wire_rxbuf", "les_wire_deliver", "les_wire_request", "les_wire_replybuf", "les_scratch", "les_mqtt_deliver", "_initialize",
];

#[derive(Deserialize, Debug, Clone)]
pub struct SourceFile {
    pub name: String,
    pub content: String,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Diagnostic {
    pub file: String,
    pub line: u32,
    pub column: u32,
    pub severity: String,
    pub message: String,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct WasmBuild {
    pub ok: bool,
    /// Base64 of the WebAssembly module (empty when `ok` is false).
    pub wasm_b64: String,
    pub diagnostics: Vec<Diagnostic>,
    pub raw: String,
    pub toolchain: String,
    /// Approved libraries installed for this build (one-time download from the official Arduino library index).
    pub provisioned: Vec<String>,
}

/// Toolchain root. Managed install (WASI SDK, downloaded by the dependency manager) first, then the developer layout (LES_WASM_ROOT / ~/.local/share/les-dev/wasm/root).
pub fn root() -> Option<PathBuf> {
    if std::env::var_os("LES_WASM_ROOT").is_none() {
        if let Some(r) = crate::deps::managed_wasi_root() {
            return Some(r);
        }
    }
    let p = std::env::var_os("LES_WASM_ROOT").map(PathBuf::from).or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share/les-dev/wasm/root")))?;
    p.join("usr/bin/wasm-ld-19").is_file().then_some(p)
}

/// WASI SDK layout (managed install) versus the Debian-package layout used for development.
fn is_wasi_sdk(root: &Path) -> bool {
    root.join("share/wasi-sysroot").is_dir()
}

pub fn clang() -> Option<PathBuf> {
    if let Some(r) = root().filter(|r| is_wasi_sdk(r)) {
        let c = r.join("bin").join(crate::deps::exe("clang++"));
        return c.is_file().then_some(c);
    }
    std::env::var_os("PATH").and_then(|paths| std::env::split_paths(&paths).flat_map(|d| [d.join("clang++"), d.join("clang++-19")]).find(|p| p.is_file()))
}

pub fn safe_name(n: &str) -> bool {
    !n.is_empty() && n.len() <= 64 && n.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-')) && !n.starts_with('.') && !n.contains("..")
        && [".cpp", ".cc", ".cxx", ".c", ".h", ".hpp", ".ino"].iter().any(|e| n.to_ascii_lowercase().ends_with(e))
}

/// Same rules as the AVR path: no includes outside the sketch, no assembler file inclusion.
pub fn check_files(files: &[SourceFile]) -> Result<(), String> {
    if files.is_empty() || files.len() > MAX_FILES {
        return Err(format!("a project has between 1 and {MAX_FILES} source files"));
    }
    if files.iter().map(|f| f.content.len()).sum::<usize>() > MAX_TOTAL {
        return Err(format!("the project is larger than {} KiB", MAX_TOTAL / 1024));
    }
    for f in files {
        if !safe_name(&f.name) {
            return Err(format!("file name {:?} is not allowed (letters, digits, _ . - ; extensions .ino .cpp .h .hpp .c)", f.name));
        }
        crate::avr_compile::check_source(&f.content).map_err(|e| format!("{}: {e}", f.name))?;
    }
    Ok(())
}

/// `sketch.ino:12:5: error: message` (the preprocessor's #line keeps the student's own file names and lines).
pub fn parse_clang(out: &str) -> Vec<Diagnostic> {
    let mut v = Vec::new();
    for l in out.lines() {
        // a Windows drive letter (`C:\\...`) is not a field separator
        let b = l.as_bytes(); let l = if b.len() > 2 && b[0].is_ascii_alphabetic() && b[1] == b':' && matches!(b[2], b'/' | b'\\') { &l[2..] } else { l };
        let mut it = l.splitn(5, ':');
        let (Some(f), Some(a), Some(b), Some(c), Some(d)) = (it.next(), it.next(), it.next(), it.next(), it.next()) else { continue };
        let (Ok(line), Ok(column)) = (a.parse::<u32>(), b.parse::<u32>()) else { continue };
        let sev = c.trim();
        let severity = match sev {
            "error" | "fatal error" => "error",
            "warning" => "warning",
            _ => continue,
        };
        let file = f.rsplit(['/', '\\']).next().unwrap_or(f).to_string();
        v.push(Diagnostic { file, line, column, severity: severity.into(), message: d.trim().chars().take(300).collect() });
        if v.len() >= 40 {
            break;
        }
    }
    v
}

pub fn b64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut o = String::with_capacity(data.len() * 4 / 3 + 4);
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        o.push(T[(n >> 18) as usize & 63] as char);
        o.push(T[(n >> 12) as usize & 63] as char);
        o.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        o.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    o
}

pub fn compile_with(root: Option<&Path>, clang: Option<&Path>, files: &[SourceFile]) -> Result<WasmBuild, String> {
    let root = root.ok_or("TOOLCHAIN_MISSING:wasm — the WebAssembly compiler is not installed yet (one-time download, then it works offline)")?;
    let clang = clang.ok_or("TOOLCHAIN_MISSING:wasm — clang++ is not available (install the compilers from the app, or put clang++ on PATH for the developer layout)")?;
    check_files(files)?;
    if let Some(f) = files.iter().find(|f| f.content.contains("__asm") || f.content.contains("asm(") || f.content.contains("asm volatile")) {
        return Err(format!("{}: inline assembly is not supported in WebAssembly mode (the target is WebAssembly, not Xtensa)", f.name));
    }
    let dir = TempDir::new("wasm").map_err(|e| e.to_string())?;
    let (shim, src) = (dir.path().join("shim"), dir.path().join("src"));
    std::fs::create_dir(&shim).map_err(|e| e.to_string())?;
    std::fs::create_dir(&src).map_err(|e| e.to_string())?;
    for (n, c) in SHIM {
        std::fs::write(shim.join(n), c).map_err(|e| e.to_string())?;
    }
    for n in FORWARD {
        std::fs::write(shim.join(n), "#pragma once\n#include \"Arduino.h\"\n").map_err(|e| e.to_string())?;
    }
    let mut srcs: Vec<String> = Vec::new();
    for f in files {
        std::fs::write(src.join(&f.name), &f.content).map_err(|e| e.to_string())?;
        let l = f.name.to_ascii_lowercase();
        if l.ends_with(".cpp") || l.ends_with(".cc") || l.ends_with(".cxx") {
            srcs.push(src.join(&f.name).to_string_lossy().into_owned());
        }
    }
    // approved header-only libraries (ArduinoJson): installed once if missing, then added to the include path
    let mut provisioned: Vec<String> = Vec::new();
    let sources: Vec<&str> = files.iter().map(|f| f.content.as_str()).collect();
    if let Some(cli) = crate::avr_compile::cli() {
        for a in crate::libs::missing(&sources, true) {
            if let Ok(n) = crate::libs::provision(&cli, a) {
                provisioned.push(n);
            }
        }
    }
    let heads: Vec<String> = sources.iter().flat_map(|s| crate::libs::included_headers(s)).collect();
    let lib_includes: Vec<String> = crate::libs::APPROVED.iter().filter(|a| a.wasm && heads.iter().any(|h| h == a.header)).filter_map(|a| crate::libs::lib_dir(a)).map(|d| d.join("src")).filter(|d| d.is_dir()).map(|d| d.to_string_lossy().into_owned()).collect();
    let wasi = is_wasi_sdk(root);
    let (inc_cxx, inc_c, lib, wasm_ld, builtins) = if wasi {
        let sr = root.join("share/wasi-sysroot");
        (sr.join("include/wasm32-wasi/c++/v1"), sr.join("include/wasm32-wasi"), sr.join("lib/wasm32-wasi"), root.join("bin").join(crate::deps::exe("wasm-ld")), root.join("lib/clang/19/lib/wasi/libclang_rt.builtins-wasm32.a"))
    } else {
        (root.join("usr/include/wasm32-wasi/c++/v1"), root.join("usr/include/wasm32-wasi"), root.join("usr/lib/wasm32-wasi"), root.join("usr/bin/wasm-ld-19"), root.join("usr/lib/llvm-19/lib/clang/19/lib/wasi/libclang_rt.builtins-wasm32.a"))
    };
    let s = |p: PathBuf| p.to_string_lossy().into_owned();
    let out_raw = dir.path().join("raw.wasm");
    let mut args: Vec<String> = ["--target=wasm32-wasi", "-std=gnu++17", "-O1", "-fno-exceptions", "-fno-rtti", "-Wall", "-Wno-unused-function", "-Wno-unused-variable", "-nostdlib", "-nostdlib++"].map(String::from).to_vec();
    for d in &lib_includes {
        args.extend(["-isystem".into(), d.clone()]);
    }
    args.extend(["-I".into(), s(shim.clone()), "-I".into(), s(src.clone()), "-isystem".into(), s(inc_cxx), "-isystem".into(), s(inc_c)]);
    args.push(format!("-fuse-ld={}", s(wasm_ld)));
    args.extend(["-Wl,--no-entry".into(), "-Wl,--allow-undefined".into()]);
    args.extend(EXPORTS.iter().map(|e| format!("-Wl,--export={e}")));
    args.push(s(lib.join("crt1-reactor.o")));
    args.extend(srcs);
    args.extend([format!("-L{}", s(lib.clone())), "-lc++".into(), "-lc++abi".into(), "-lc".into(), s(builtins), "-o".into(), s(out_raw.clone())]);
    let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();
    let confine = Confine { ro: tool_ro(clang, &[root.to_path_buf()]), rw: dir.path() };
    let (ok, out) = run_confined(clang, &arg_refs, dir.path(), Duration::from_secs(120), None, &confine)?;
    let toolchain = "clang (wasm32-wasi, libc++) + LES Arduino-ESP32 compatibility layer".to_string();
    let diagnostics = parse_clang(&out);
    if !ok || !out_raw.is_file() {
        let raw = if diagnostics.iter().any(|d| d.severity == "error") { String::new() } else { out.chars().rev().take(1500).collect::<Vec<_>>().into_iter().rev().collect() };
        return Ok(WasmBuild { ok: false, wasm_b64: String::new(), diagnostics, raw, toolchain, provisioned });
    }
    // asyncify: lets delay() and friends suspend the program (a virtual-time scheduler, not a real sleep)
    let out_final = dir.path().join("out.wasm");
    let imports = SUSPENDING.iter().map(|n| format!("les.{n}")).collect::<Vec<_>>().join(",");
    let libdir = s(root.join("usr/lib/x86_64-linux-gnu"));
    let wasm_opt = if wasi { crate::deps::managed_wasm_opt().ok_or("TOOLCHAIN_MISSING:wasm — binaryen (wasm-opt) is not installed yet")? } else { root.join("usr/bin/wasm-opt") };
    let confine2 = Confine { ro: tool_ro(&wasm_opt, &[root.to_path_buf()]), rw: dir.path() };
    let (imports, out_raw, opt, out_s) = (format!("--pass-arg=asyncify-imports@{imports}"), s(out_raw), s(wasm_opt.clone()), s(out_final.clone()));
    let mut a2 = vec!["-O1", "--asyncify", &imports, &out_raw, "-o", &out_s];
    // the developer layout keeps binaryen's shared library in a private folder; the packaged one finds its own
    let ld = format!("LD_LIBRARY_PATH={libdir}");
    let bin2 = if wasi { wasm_opt.as_path() } else { a2.splice(0..0, [ld.as_str(), opt.as_str()]); Path::new("/usr/bin/env") };
    let (ok2, out2) = run_confined(bin2, &a2, dir.path(), Duration::from_secs(120), None, &confine2)?;
    if !ok2 || !out_final.is_file() {
        return Ok(WasmBuild { ok: false, wasm_b64: String::new(), diagnostics, raw: format!("wasm-opt failed: {}", out2.chars().take(600).collect::<String>()), toolchain, provisioned });
    }
    let m = std::fs::metadata(&out_final).map_err(|e| e.to_string())?;
    if m.len() > MAX_WASM {
        return Err("compiled module is unexpectedly large".into());
    }
    let bytes = std::fs::read(&out_final).map_err(|e| e.to_string())?;
    Ok(WasmBuild { ok: true, wasm_b64: b64(&bytes), diagnostics: diagnostics.into_iter().filter(|d| d.severity == "warning").collect(), raw: String::new(), toolchain, provisioned })
}

/// Capability probe: toolchain root + clang present. Cached for the session.
pub fn availability() -> (bool, String) {
    match (root(), clang()) {
        (Some(r), Some(c)) => (true, format!("clang {} + libc++ (wasm32) under {}", c.display(), r.display())),
        (None, _) => (false, "WebAssembly toolchain not installed (the app downloads it once on first use)".into()),
        (_, None) => (false, "clang++ not found".into()),
    }
}

#[tauri::command]
pub async fn wasm_compile(files: Vec<SourceFile>) -> Result<WasmBuild, String> {
    let slot = JobSlot::acquire()?;
    tauri::async_runtime::spawn_blocking(move || {
        let _slot = slot;
        compile_with(root().as_deref(), clang().as_deref(), &files)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    fn f(n: &str, c: &str) -> SourceFile {
        SourceFile { name: n.into(), content: c.into() }
    }

    #[test]
    fn parses_clang_errors_with_student_file_and_line() {
        let out = "sketch.ino:5:119: error: use of undeclared identifier 'biggest'\n/tmp/x/src/led.cpp:3:7: warning: unused variable 'q'\n    5 | void loop(){}\n1 error generated.\n";
        let d = parse_clang(out);
        assert_eq!(d.len(), 2);
        assert_eq!((d[0].file.as_str(), d[0].line, d[0].column, d[0].severity.as_str()), ("sketch.ino", 5, 119, "error"));
        assert_eq!((d[1].file.as_str(), d[1].severity.as_str()), ("led.cpp", "warning"));
    }

    #[test]
    fn file_names_includes_and_assembly_are_validated() {
        assert!(check_files(&[f("sketch.ino", "void setup(){}\nvoid loop(){}\n"), f("led.h", "#pragma once\n"), f("led.cpp", "#include \"led.h\"\n")]).is_ok());
        for bad in ["../evil.cpp", "a b.cpp", "x.exe", ".hidden.h", ""] {
            assert!(check_files(&[f(bad, "")]).is_err(), "{bad}");
        }
        assert!(check_files(&[f("a.cpp", "#include \"/etc/passwd\"\n")]).is_err());
        assert!(check_files(&[f("a.cpp", "void f(){ asm volatile(\"nop\"); }\n")]).is_ok(), "allowed in general (AVR); the WebAssembly path refuses it separately");
        assert!(compile_with(Some(Path::new("/x")), Some(Path::new("/y")), &[f("a.cpp", "void f(){ asm volatile(\"nop\"); }\n")]).unwrap_err().contains("inline assembly"));
        assert!(check_files(&[]).is_err());
        assert!(check_files(&(0..41).map(|i| f(&format!("f{i}.cpp"), "")).collect::<Vec<_>>()).is_err());
    }

    #[test]
    fn base64_matches_known_vectors() {
        assert_eq!(b64(b""), "");
        assert_eq!(b64(b"f"), "Zg==");
        assert_eq!(b64(b"fo"), "Zm8=");
        assert_eq!(b64(b"foo"), "Zm9v");
        assert_eq!(b64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn without_a_toolchain_it_is_a_clear_error() {
        let e = compile_with(None, None, &[f("sketch.ino", "")]).unwrap_err();
        assert!(e.starts_with("TOOLCHAIN_MISSING:wasm"), "{e}"); // the UI turns this marker into the one-time download offer
    }

    /// Real compile through the sandboxed runner; reports itself as not run (never as passed) without the toolchain.
    #[test]
    fn real_compile_good_and_bad() {
        let (Some(r), Some(c)) = (root(), clang()) else { eprintln!("LES-UNRUN: WebAssembly toolchain missing"); return };
        let good = compile_with(Some(&r), Some(&c), &[f("sketch.cpp", "#include <Arduino.h>\nstruct P{int a;}; void setup(){ pinMode(2,OUTPUT); P p{1}; digitalWrite(2,p.a);} void loop(){ delay(10);} \n")]).unwrap();
        assert!(good.ok && !good.wasm_b64.is_empty(), "{:?} {}", good.diagnostics, good.raw);
        assert!(good.wasm_b64.starts_with("AGFzb"), "a wasm module starts with \\0asm"); // base64 of \0asm
        let bad = compile_with(Some(&r), Some(&c), &[f("sketch.cpp", "#include <Arduino.h>\nvoid setup(){\n  Serial.begin(115200)\n}\nvoid loop(){}\n")]).unwrap();
        assert!(!bad.ok && bad.wasm_b64.is_empty());
        assert!(bad.diagnostics.iter().any(|d| d.severity == "error" && d.line == 3), "{:?} {}", bad.diagnostics, bad.raw);
    }
}
