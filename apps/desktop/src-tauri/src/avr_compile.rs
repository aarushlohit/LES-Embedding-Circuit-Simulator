//! Real AVR compile for the UNO (Exp "any code"): the student's sketch goes through the real avr-gcc via arduino-cli and the resulting
//! Intel HEX is run by the AVR emulator in the UI. Nothing is executed natively: the firmware only ever runs inside avr8js.
//! Needs `arduino-cli` and the `arduino:avr` core on this computer (LES_ARDUINO_CLI, or PATH); not bundled yet. Created by AarushLohit.

use crate::tools::{run_bounded, JobSlot, TempDir};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::Duration;

const MAX_SOURCE: usize = 256 * 1024;
const MAX_HEX: u64 = 2 * 1024 * 1024;

#[derive(Serialize, Debug, PartialEq)]
pub struct Diagnostic {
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
}

pub fn cli() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("LES_ARDUINO_CLI") {
        let p = PathBuf::from(p);
        return p.is_file().then_some(p);
    }
    std::env::var_os("PATH").and_then(|paths| std::env::split_paths(&paths).map(|d| d.join("arduino-cli")).find(|p| p.is_file()))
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
                let bad = target.contains("..") || target.starts_with('/') || target.contains('\\') || (inc.starts_with('"') && target.contains('/'));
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

/// Turn gcc output (`.../sketch.ino:12:5: error: message`) into line-numbered diagnostics for the editor.
pub fn parse_diagnostics(out: &str) -> Vec<Diagnostic> {
    let mut v = Vec::new();
    for l in out.lines() {
        let Some(k) = l.find("sketch.ino:") else { continue };
        let rest = &l[k + "sketch.ino:".len()..];
        let mut it = rest.splitn(4, ':');
        let (Some(a), Some(b), Some(c), Some(d)) = (it.next(), it.next(), it.next(), it.next()) else { continue };
        let (Ok(line), Ok(column)) = (a.trim().parse::<u32>(), b.trim().parse::<u32>()) else { continue };
        let sev = c.trim();
        if sev != "error" && sev != "fatal error" && sev != "warning" {
            continue;
        }
        v.push(Diagnostic { line, column, severity: if sev == "warning" { "warning".into() } else { "error".into() }, message: d.trim().chars().take(300).collect() });
        if v.len() >= 30 {
            break;
        }
    }
    v
}

pub fn compile_with(cli: Option<&Path>, source: &str) -> Result<AvrBuild, String> {
    let cli = cli.ok_or("arduino-cli was not found (install arduino-cli with the arduino:avr core, or set LES_ARDUINO_CLI)")?;
    check_source(source)?;
    let dir = TempDir::new("avr").map_err(|e| e.to_string())?;
    let sk = dir.path().join("sketch");
    std::fs::create_dir(&sk).map_err(|e| e.to_string())?;
    std::fs::write(sk.join("sketch.ino"), source).map_err(|e| e.to_string())?;
    let build = dir.path().join("build");
    let cache = std::env::temp_dir().join("les-avr-build-cache");
    let _ = std::fs::create_dir_all(&cache);
    let (ok, out) = run_bounded(
        cli,
        &["compile", "--fqbn", "arduino:avr:uno", "--warnings", "default", "--build-path", build.to_str().ok_or("bad path")?, "--build-cache-path", cache.to_str().ok_or("bad path")?, sk.to_str().ok_or("bad path")?],
        dir.path(),
        Duration::from_secs(120),
    )?;
    let hex_path = build.join("sketch.ino.hex");
    let toolchain = "avr-gcc via arduino-cli (arduino:avr:uno)".to_string();
    if ok && hex_path.is_file() {
        let m = std::fs::metadata(&hex_path).map_err(|e| e.to_string())?;
        if m.len() > MAX_HEX {
            return Err("compiled firmware is unexpectedly large".into());
        }
        let hex = std::fs::read_to_string(&hex_path).map_err(|e| e.to_string())?;
        return Ok(AvrBuild { ok: true, hex, diagnostics: parse_diagnostics(&out).into_iter().filter(|d| d.severity == "warning").collect(), raw: String::new(), toolchain });
    }
    let diagnostics = parse_diagnostics(&out);
    let raw = if diagnostics.iter().any(|d| d.severity == "error") { String::new() } else { out.chars().rev().take(1500).collect::<Vec<_>>().into_iter().rev().collect() };
    Ok(AvrBuild { ok: false, hex: String::new(), diagnostics, raw, toolchain })
}

/// Capability probe: arduino-cli present and the arduino:avr core installed. Cached for the session.
pub fn availability() -> (bool, String) {
    static CACHE: std::sync::OnceLock<(bool, String)> = std::sync::OnceLock::new();
    CACHE
        .get_or_init(|| {
            let Some(c) = cli() else { return (false, "arduino-cli not found (install it with the arduino:avr core, or set LES_ARDUINO_CLI)".into()) };
            let Ok(d) = TempDir::new("avrprobe") else { return (false, "cannot create a scratch directory".into()) };
            match run_bounded(&c, &["core", "list"], d.path(), Duration::from_secs(20)) {
                Ok((true, o)) if o.contains("arduino:avr") => (true, format!("real avr-gcc via {}", c.display())),
                Ok(_) => (false, "the arduino:avr core is not installed (arduino-cli core install arduino:avr)".into()),
                Err(e) => (false, e),
            }
        })
        .clone()
}

#[tauri::command]
pub async fn avr_compile(source: String) -> Result<AvrBuild, String> {
    let slot = JobSlot::acquire()?;
    tauri::async_runtime::spawn_blocking(move || {
        let _slot = slot;
        compile_with(cli().as_deref(), &source)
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
    fn unsafe_includes_and_asm_file_reads_are_refused() {
        for bad in ["#include \"/etc/passwd\"\n", "#include <../../etc/shadow>\n", "#include \"sub/x.h\"\n", "# include </etc/hosts>\n", "void f(){ asm(\".incbin \\\"/etc/passwd\\\"\"); }\n"] {
            assert!(check_source(bad).is_err(), "{bad}");
        }
        for ok in ["#include <Wire.h>\n#include <avr/pgmspace.h>\n#include \"local.h\"\nvoid setup(){}\nvoid loop(){}\n", "// #include \"/not/real\"\n"] {
            assert!(check_source(ok).is_ok(), "{ok}");
        }
        assert!(check_source(&"x".repeat(MAX_SOURCE + 1)).is_err());
    }

    #[test]
    fn without_arduino_cli_it_is_a_clear_error() {
        let e = compile_with(None, "void setup(){}void loop(){}").unwrap_err();
        assert!(e.contains("arduino-cli was not found"), "{e}");
    }

    /// Real compile: needs arduino-cli + arduino:avr; reports itself as not run (never as passed) otherwise.
    #[test]
    fn real_compile_ok_and_real_error_lines() {
        let Some(c) = cli() else { eprintln!("NOT RUN: arduino-cli not found"); return };
        if !availability().0 { eprintln!("NOT RUN: arduino:avr core missing"); return }
        let good = compile_with(Some(&c), "struct P{int a;}; class L{public: L(int p){pinMode(p,OUTPUT);} }; L l(13); void setup(){} void loop(){ P p{1}; digitalWrite(13, p.a); }").unwrap();
        assert!(good.ok && good.hex.starts_with(":"), "{:?}", good.raw);
        let bad = compile_with(Some(&c), "void setup(){ Serial.begin(9600) }\nvoid loop(){}\n").unwrap();
        assert!(!bad.ok && bad.hex.is_empty());
        assert!(bad.diagnostics.iter().any(|d| d.severity == "error" && d.line == 1), "{:?} {}", bad.diagnostics, bad.raw);
    }
}
