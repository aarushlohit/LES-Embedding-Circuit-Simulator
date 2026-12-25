//! Real AVR compile for the UNO (Exp "any code"): the student's sketch goes through the real avr-gcc via arduino-cli and the resulting
//! Intel HEX is run by the AVR emulator in the UI. Nothing is executed natively: the firmware only ever runs inside avr8js.
//! Needs `arduino-cli` and the `arduino:avr` core on this computer (LES_ARDUINO_CLI, or PATH); not bundled yet. Created by AarushLohit.

use crate::tools::{run_bounded, run_confined, tool_ro, Confine, JobSlot, TempDir};
use crate::wasm_compile::SourceFile;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::Duration;

const MAX_SOURCE: usize = 256 * 1024;
const MAX_HEX: u64 = 2 * 1024 * 1024;

#[derive(Serialize, Debug, PartialEq)]
pub struct Diagnostic {
    /// Student file the message is about (`sketch.ino`, `led.cpp`, ...).
    pub file: String,
    pub line: u32,
    pub column: u32,
    pub severity: String,
    pub message: String,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AvrBuild {
    pub ok: bool,
    /// Intel HEX of the compiled sketch (empty when `ok` is false).
    pub hex: String,
    pub diagnostics: Vec<Diagnostic>,
    /// Raw compiler text when no line-numbered diagnostic could be extracted.
    pub raw: String,
    pub toolchain: String,
    /// Approved libraries installed for this build (one-time download from the official Arduino library index).
    pub provisioned: Vec<String>,
}

pub fn cli() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("LES_ARDUINO_CLI") {
        let p = PathBuf::from(p);
        return p.is_file().then_some(p);
    }
    crate::deps::managed_cli().or_else(|| std::env::var_os("PATH").and_then(|paths| std::env::split_paths(&paths).map(|d| d.join(crate::deps::exe("arduino-cli"))).find(|p| p.is_file())))
}

/// Refuse sources that could make the compiler read files outside the sketch (`#include "/etc/passwd"`, `#include <../x>`,
/// assembler `.incbin`/`.include`): their contents would otherwise appear in diagnostics or in the firmware.
pub fn check_source(src: &str) -> Result<(), String> {
    if src.len() > MAX_SOURCE {
        return Err(format!("sketch is larger than {} KiB", MAX_SOURCE / 1024));
    }
    if src.contains('\0') {
        return Err("sketch contains a NUL byte".into());
    }
    for (i, l) in src.lines().enumerate() {
        let t = l.trim_start();
        if let Some(rest) = t.strip_prefix('#') {
            let rest = rest.trim_start();
            if let Some(inc) = rest.strip_prefix("include").or_else(|| rest.strip_prefix("include_next")) {
                let inc = inc.trim();
                let target = inc.trim_start_matches(['<', '"']).split(['>', '"']).next().unwrap_or("");
                let bad = target.contains("..") || target.starts_with('/') || target.contains(['\\', ':']) || (inc.starts_with('"') && target.contains('/'));
                if bad {
                    return Err(format!("line {}: #include of a path outside the sketch is not allowed", i + 1));
                }
            }
        }
        if l.contains(".incbin") || l.contains(".include") {
            return Err(format!("line {}: assembler file inclusion is not allowed", i + 1));
        }
    }
    Ok(())
}

/// Turn gcc output (`.../sketch/led.cpp:12:5: error: message`) into line-numbered diagnostics for the editor.
pub fn parse_diagnostics(out: &str) -> Vec<Diagnostic> {
    let mut v = Vec::new();
    for l in out.lines() {
        let Some(k) = l.find("/sketch/").or_else(|| l.find("\\sketch\\")).map(|k| k + "/sketch/".len()).or_else(|| l.find("sketch.ino:").map(|_| 0)) else { continue };
        let rest = &l[k..];
        let mut it = rest.splitn(5, ':');
        let (Some(f), Some(a), Some(b), Some(c), Some(d)) = (it.next(), it.next(), it.next(), it.next(), it.next()) else { continue };
        let (Ok(line), Ok(column)) = (a.trim().parse::<u32>(), b.trim().parse::<u32>()) else { continue };
        let sev = c.trim();
        if sev != "error" && sev != "fatal error" && sev != "warning" {
            continue;
        }
        v.push(Diagnostic { file: f.rsplit(['/', '\\']).next().unwrap_or(f).to_string(), line, column, severity: if sev == "warning" { "warning".into() } else { "error".into() }, message: d.trim().chars().take(300).collect() });
        if v.len() >= 30 {
            break;
        }
    }
    v
}

pub fn compile_with(cli: Option<&Path>, files: &[SourceFile]) -> Result<AvrBuild, String> {
    let cli = cli.ok_or("TOOLCHAIN_MISSING:avr — the AVR compiler is not installed yet (one-time download, then it works offline)")?;
    if !crate::deps::avr_core_present() {
        return Err("TOOLCHAIN_MISSING:avr — the Arduino AVR core (avr-gcc) is not installed yet (one-time download, then it works offline)".into());
    }
    crate::wasm_compile::check_files(files)?;
    if !files.iter().any(|f| f.name.to_ascii_lowercase().ends_with(".ino")) {
        return Err("a UNO project needs a sketch.ino".into());
    }
    let dir = TempDir::new("avr").map_err(|e| e.to_string())?;
    let sk = dir.path().join("sketch");
    std::fs::create_dir(&sk).map_err(|e| e.to_string())?;
    // arduino-cli wants the main file to be <folder>.ino: the first .ino is the main sketch; further .ino tabs, .cpp and .h keep their names.
    let mut main_done = false;
    for f in files {
        let is_ino = f.name.to_ascii_lowercase().ends_with(".ino");
        let name = if is_ino && !main_done { main_done = true; "sketch.ino".to_string() } else { f.name.clone() };
        if name == "sketch.ino" && !is_ino {
            return Err("a file named sketch.ino must be the main .ino file".into());
        }
        std::fs::write(sk.join(&name), &f.content).map_err(|e| e.to_string())?;
    }
    let build = dir.path().join("build");
    // build cache lives inside the job directory: nothing is shared between jobs or left outside the sandbox's one writable path
    let cache = dir.path().join("cache");
    std::fs::create_dir(&cache).map_err(|e| e.to_string())?;
    let mut provisioned: Vec<String> = Vec::new();
    let mut note = String::new();
    for a in crate::libs::missing(&files.iter().map(|f| f.content.as_str()).collect::<Vec<_>>(), false) {
        match crate::libs::provision(cli, a) {
            Ok(n) => provisioned.push(n),
            Err(e) => note = e,
        }
    }
    // Windows: relative to the job folder, because the sandbox may not list the folders above it
    fn arg<'a>(p: &'a Path, short: &'a str) -> Result<&'a str, String> { if cfg!(windows) { Ok(short) } else { p.to_str().ok_or_else(|| "bad path".into()) } }
    let confine = Confine { ro: tool_ro(cli, &[]), rw: dir.path() };
    let (ok, out) = run_confined(
        cli,
        &["compile", "--fqbn", "arduino:avr:uno", "--warnings", "default", "--build-path", arg(&build, "build")?, "--build-cache-path", arg(&cache, "cache")?, arg(&sk, "sketch")?],
        dir.path(),
        Duration::from_secs(120),
        None,
        &confine,
    )?;
    let hex_path = build.join("sketch.ino.hex");
    let toolchain = "avr-gcc via arduino-cli (arduino:avr:uno)".to_string();
    if ok && hex_path.is_file() {
        let m = std::fs::metadata(&hex_path).map_err(|e| e.to_string())?;
        if m.len() > MAX_HEX {
            return Err("compiled firmware is unexpectedly large".into());
        }
        let hex = std::fs::read_to_string(&hex_path).map_err(|e| e.to_string())?;
        return Ok(AvrBuild { ok: true, hex, diagnostics: parse_diagnostics(&out).into_iter().filter(|d| d.severity == "warning").collect(), raw: String::new(), toolchain, provisioned });
    }
    let diagnostics = parse_diagnostics(&out);
    let raw = if diagnostics.iter().any(|d| d.severity == "error") { String::new() } else { out.chars().rev().take(1500).collect::<Vec<_>>().into_iter().rev().collect() };
    Ok(AvrBuild { ok: false, hex: String::new(), diagnostics, raw: if note.is_empty() { raw } else { format!("{note}\n{raw}") }, toolchain, provisioned })
}

/// The AVR core packed by the installer, looked up on disk. Asking arduino-cli (`core list`) fails for an ordinary user after an MSI install,
/// because it wants to write into its data folder and Program Files is read-only; the app then fell back to the interpreter although compiling worked.
fn packed_core(root: &std::path::Path) -> Option<String> {
    let a = root.join("arduino15/packages/arduino");
    let newest = |p: std::path::PathBuf, has: &str| std::fs::read_dir(p).ok()?.flatten().filter(|e| e.path().join(has).is_file()).map(|e| e.file_name().to_string_lossy().into_owned()).max();
    newest(a.join("tools/avr-gcc"), &format!("bin/{}", crate::deps::exe("avr-gcc")))?;
    newest(a.join("hardware/avr"), "platform.txt")
}

/// Capability probe: arduino-cli present and the arduino:avr core installed. Cached for the session.
pub fn availability() -> (bool, String) {
    static CACHE: std::sync::OnceLock<(bool, String)> = std::sync::OnceLock::new();
    if let Some(v) = CACHE.get() { return v.clone() }
    let r = (|| {
            let Some(c) = cli() else { return (false, "arduino-cli not found (install it with the arduino:avr core, or set LES_ARDUINO_CLI)".into()) };
            if let Some((root, v)) = crate::deps::bundled_root().filter(|r| c.starts_with(r)).and_then(|r| packed_core(&r).map(|v| (r, v))) { return (true, format!("real avr-gcc, Arduino AVR core {v}, packed in {}", root.display())) }
            let Ok(d) = TempDir::new("avrprobe") else { return (false, "cannot create a scratch directory".into()) };
            match run_bounded(&c, &["core", "list"], d.path(), Duration::from_secs(20)) {
                Ok((true, o)) if o.contains("arduino:avr") => (true, format!("real avr-gcc via {}", c.display())),
                Ok(_) => (false, "the arduino:avr core is not installed (arduino-cli core install arduino:avr)".into()),
                Err(e) => (false, e),
            }
    })();
    if r.0 { let _ = CACHE.set(r.clone()); } // only success is cached: a later install must be noticed
    r
}

#[tauri::command]
pub async fn avr_compile(files: Vec<SourceFile>) -> Result<AvrBuild, String> {
    let slot = JobSlot::acquire()?;
    tauri::async_runtime::spawn_blocking(move || {
        let _slot = slot;
        compile_with(cli().as_deref(), &files)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_gcc_errors_into_editor_lines() {
        let out = "/tmp/x/sketch/sketch.ino:5:23: error: expected ';' before '}' token\n/tmp/x/sketch/sketch.ino:9:1: warning: unused variable 'q'\nexit status 1\n";
        let d = parse_diagnostics(out);
        assert_eq!(d.len(), 2);
        assert_eq!((d[0].line, d[0].column, d[0].severity.as_str()), (5, 23, "error"));
        assert!(d[0].message.starts_with("expected ';'"));
        assert_eq!(d[1].severity, "warning");
        assert!(parse_diagnostics("nothing useful here").is_empty());
    }

    #[test]
    fn the_packed_core_is_found_on_disk_and_only_when_complete() {
        let d = TempDir::new("José K core").unwrap(); let a = d.path().join("arduino15/packages/arduino");
        assert_eq!(packed_core(d.path()), None);
        std::fs::create_dir_all(a.join("hardware/avr/1.8.8")).unwrap(); std::fs::write(a.join("hardware/avr/1.8.8/platform.txt"), "").unwrap();
        assert_eq!(packed_core(d.path()), None, "the core without its compiler is not usable");
        std::fs::create_dir_all(a.join("tools/avr-gcc/7.3.0/bin")).unwrap(); std::fs::write(a.join("tools/avr-gcc/7.3.0/bin").join(crate::deps::exe("avr-gcc")), "").unwrap();
        assert_eq!(packed_core(d.path()).as_deref(), Some("1.8.8"));
    }

    #[test]
    fn parses_windows_paths_from_gcc() {
        let d = parse_diagnostics("C:\\Users\\José K\\AppData\\Local\\Temp\\les-avr-1\\sketch\\sketch.ino:5:23: error: expected ';' before '}' token\r\nC:\\T\\les-avr-1\\sketch\\oops.cpp:1:18: warning: unused\r\n");
        assert_eq!(d.len(), 2, "{d:?}");
        assert_eq!((d[0].file.as_str(), d[0].line, d[0].column, d[0].severity.as_str()), ("sketch.ino", 5, 23, "error"));
        assert_eq!((d[1].file.as_str(), d[1].message.as_str()), ("oops.cpp", "unused"));
    }

    #[test]
    fn unsafe_includes_and_asm_file_reads_are_refused() {
        for bad in ["#include \"/etc/passwd\"\n", "#include <../../etc/shadow>\n", "#include \"sub/x.h\"\n", "#include <C:/Users/x/secret.txt>\n", "#include \"C:secret.txt\"\n", "# include </etc/hosts>\n", "void f(){ asm(\".incbin \\\"/etc/passwd\\\"\"); }\n"] {
            assert!(check_source(bad).is_err(), "{bad}");
        }
        for ok in ["#include <Wire.h>\n#include <avr/pgmspace.h>\n#include \"local.h\"\nvoid setup(){}\nvoid loop(){}\n", "// #include \"/not/real\"\n"] {
            assert!(check_source(ok).is_ok(), "{ok}");
        }
        assert!(check_source(&"x".repeat(MAX_SOURCE + 1)).is_err());
    }

    #[test]
    fn without_arduino_cli_it_is_a_clear_error() {
        let e = compile_with(None, &[SourceFile { name: "sketch.ino".into(), content: "void setup(){}void loop(){}".into() }]).unwrap_err();
        assert!(e.contains("TOOLCHAIN_MISSING:avr"), "{e}");
    }

    /// Real compile: needs arduino-cli + arduino:avr; reports itself as not run (never as passed) otherwise.
    #[test]
    fn real_compile_ok_and_real_error_lines() {
        let Some(c) = cli() else { eprintln!("LES-UNRUN: arduino-cli not found"); return };
        if !availability().0 { eprintln!("LES-UNRUN: arduino:avr core missing"); return }
        let sf = |n: &str, c: &str| SourceFile { name: n.into(), content: c.into() };
        let good = compile_with(Some(&c), &[sf("sketch.ino", "#include \"led.h\"\nvoid setup(){ pinMode(13,OUTPUT);} void loop(){ digitalWrite(13, twice(1)); }"), sf("led.h", "int twice(int x);\n"), sf("led.cpp", "#include \"led.h\"\nint twice(int x){ return x*2; }\n")]).unwrap();
        assert!(good.ok && good.hex.starts_with(":"), "{:?} {}", good.diagnostics, good.raw);
        let bad = compile_with(Some(&c), &[sf("sketch.ino", "void setup(){ Serial.begin(9600) }\nvoid loop(){}\n")]).unwrap();
        assert!(!bad.ok && bad.hex.is_empty());
        assert!(bad.diagnostics.iter().any(|d| d.severity == "error" && d.line == 1 && d.file == "sketch.ino"), "{:?} {}", bad.diagnostics, bad.raw);
        let bad2 = compile_with(Some(&c), &[sf("sketch.ino", "void setup(){} void loop(){}"), sf("oops.cpp", "int f(){ return missing_var; }\n")]).unwrap();
        assert!(bad2.diagnostics.iter().any(|d| d.file == "oops.cpp" && d.line == 1), "{:?}", bad2.diagnostics);
    }
}
