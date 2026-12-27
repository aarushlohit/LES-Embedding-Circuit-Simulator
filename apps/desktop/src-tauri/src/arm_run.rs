//! ARM experiments (Exp 7/8/11) on the REAL Unicorn harness (engines/arm/unicorn_run.py). Created by AarushLohit.
//!
//! The UI passes only a fixture id from a fixed allow-list; the host builds the harness spec itself. Only bundled
//! reference programs (engines/arm/fw, built by engines/arm/build.mjs) are run, never student code (threat T4).
//! Unicorn emulates an ARM926EJ-S core, NOT an ARM7TDMI; `steps` are executed instructions, NOT CPU cycles.

use crate::tools::{run_bounded_input, run_bounded_typed, JobSlot, TempDir};
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

const HARNESS: &str = include_str!("../../../../engines/arm/unicorn_run.py");
const MAX_BIN: u64 = 512 * 1024;
const MAX_ELF: u64 = 1024 * 1024;
/// Address never reached by the fixtures: runs that stop by step count use it as `until` (same as the engine tests).
const NEVER: u32 = 0x000f_fff0;

pub struct Fixture {
    pub id: &'static str,
    elf: &'static str,
    start: &'static str,
    until: Option<&'static str>,
    max_steps: u32,
    /// LPC2148 mode with a fixed input schedule: (initial P0 pin levels, [(step, P0 pin levels)]).
    lpc: Option<(u32, &'static [(u32, u32)])>,
}

const ALL_HIGH: u32 = 0xffff_ffff;
/// Exp 11: active-low switches. Nothing pressed, then P0.1 pressed at step 100, then P0.0 + P0.3 pressed at step 250.
const EXP11_SCHEDULE: &[(u32, u32)] = &[(100, ALL_HIGH & !(1 << 1)), (250, ALL_HIGH & !0b1001)];

pub const FIXTURES: &[Fixture] = &[
    Fixture { id: "exp07", elf: "exp07", start: "exp07_start", until: Some("exp07_done"), max_steps: 10_000, lpc: None },
    Fixture { id: "exp07dot", elf: "exp07dot", start: "dot_start", until: Some("dot_done"), max_steps: 10_000, lpc: None },
    Fixture { id: "exp08", elf: "exp08", start: "ld_start", until: Some("ld_done"), max_steps: 10_000, lpc: None },
    Fixture { id: "exp11", elf: "exp11", start: "ex11_start", until: None, max_steps: 400, lpc: Some((ALL_HIGH, EXP11_SCHEDULE)) },
];

/// Look up a fixture by id; anything not in the allow-list (paths, code, other names) is refused.
pub fn fixture(id: &str) -> Result<&'static Fixture, String> {
    FIXTURES.iter().find(|f| f.id == id).ok_or_else(|| format!("unknown ARM fixture {id:?}; allowed: exp07, exp07dot, exp08, exp11"))
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Flags {
    pub n: bool,
    pub z: bool,
    pub c: bool,
    pub v: bool,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LedStep {
    pub step: u64,
    pub reg: String,
    /// P0.8..P0.11 pin levels, bit 0 = P0.8.
    pub leds: u8,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ArmOut {
    pub fixture: String,
    /// Where the numbers come from (never a mock): the Unicorn harness running a bundled reference program.
    pub source: &'static str,
    pub cpu_model: String,
    pub regs: Vec<u32>,
    pub cpsr: u32,
    pub flags: Flags,
    pub steps: u64,
    pub fault: Option<String>,
    pub reached_end: bool,
    pub leds: Option<Vec<LedStep>>,
}

/// Parse the harness JSON (first JSON value in the combined stdout+stderr).
pub fn parse_output(id: &str, out: &str) -> Result<ArmOut, String> {
    let tail = || out.chars().rev().take(400).collect::<Vec<_>>().into_iter().rev().collect::<String>();
    let v: serde_json::Value = serde_json::Deserializer::from_str(out.trim_start())
        .into_iter::<serde_json::Value>()
        .next()
        .and_then(|r| r.ok())
        .ok_or_else(|| format!("Unicorn harness did not return JSON: {}", tail()))?;
    let u32_of = |x: &serde_json::Value, what: &str| x.as_u64().and_then(|n| u32::try_from(n).ok()).ok_or_else(|| format!("harness output: bad {what}"));
    let regs = v["regs"].as_array().ok_or("harness output: missing regs")?;
    if regs.len() != 16 {
        return Err(format!("harness output: expected 16 registers, got {}", regs.len()));
    }
    let regs = regs.iter().map(|r| u32_of(r, "register")).collect::<Result<Vec<_>, _>>()?;
    let cpsr = u32_of(&v["cpsr"], "cpsr")?;
    let leds = match v["gpio"]["trace"].as_array() {
        None => None,
        Some(t) => Some(
            t.iter()
                .map(|e| {
                    Ok(LedStep {
                        step: e["step"].as_u64().ok_or("harness output: bad trace step")?,
                        reg: e["reg"].as_str().unwrap_or("").chars().take(16).collect(),
                        leds: ((u32_of(&e["pins"], "trace pins")? >> 8) & 0xf) as u8,
                    })
                })
                .collect::<Result<Vec<_>, String>>()?,
        ),
    };
    Ok(ArmOut {
        fixture: id.to_string(),
        source: "unicorn-harness (bundled reference program)",
        cpu_model: v["cpu_model"].as_str().ok_or("harness output: missing cpu_model")?.to_string(),
        regs,
        cpsr,
        flags: Flags { n: cpsr & (1 << 31) != 0, z: cpsr & (1 << 30) != 0, c: cpsr & (1 << 29) != 0, v: cpsr & (1 << 28) != 0 },
        steps: v["steps"].as_u64().ok_or("harness output: missing steps")?,
        fault: v["fault"].as_str().map(|f| f.chars().take(400).collect()),
        reached_end: v["reached_until"].as_bool().unwrap_or(false),
        leds,
    })
}

/// Symbol table of an ELF32 little-endian file (bounds-checked; malformed input is an error, never a panic).
pub fn elf_symbols(b: &[u8]) -> Result<HashMap<String, u32>, String> {
    let bad = || "fixture ELF is malformed".to_string();
    let u16_at = |o: usize| b.get(o..o + 2).map(|x| u16::from_le_bytes([x[0], x[1]]) as usize).ok_or_else(bad);
    let u32_at = |o: usize| b.get(o..o + 4).map(|x| u32::from_le_bytes([x[0], x[1], x[2], x[3]])).ok_or_else(bad);
    if b.get(..6) != Some(b"\x7fELF\x01\x01") {
        return Err("fixture is not an ELF32 little-endian file".into());
    }
    let (shoff, shentsize, shnum) = (u32_at(0x20)? as usize, u16_at(0x2e)?, u16_at(0x30)?);
    if shentsize < 40 {
        return Err(bad());
    }
    let sh = |i: usize| -> Result<(u32, usize, usize, usize), String> {
        let o = shoff.checked_add(i.checked_mul(shentsize).ok_or_else(bad)?).ok_or_else(bad)?;
        Ok((u32_at(o + 4)?, u32_at(o + 16)? as usize, u32_at(o + 20)? as usize, u32_at(o + 24)? as usize))
    };
    let mut out = HashMap::new();
    for i in 0..shnum {
        let (ty, off, size, link) = sh(i)?;
        if ty != 2 {
            continue; // SHT_SYMTAB only
        }
        let (_, stroff, strsize, _) = sh(link)?;
        let strtab = b.get(stroff..stroff.checked_add(strsize).ok_or_else(bad)?).ok_or_else(bad)?;
        for e in (0..size / 16).map(|k| off + k * 16) {
            let name = u32_at(e)? as usize;
            let value = u32_at(e + 4)?;
            let s = strtab.get(name..).ok_or_else(bad)?;
            let s = &s[..s.iter().position(|&c| c == 0).unwrap_or(s.len())];
            if !s.is_empty() {
                out.insert(String::from_utf8_lossy(s).into_owned(), value);
            }
        }
    }
    if out.is_empty() {
        return Err(bad());
    }
    Ok(out)
}

/// Python for the emulator: LES_EMU_PY (dev override, like engines/arm/index.ts) or python3 on PATH.
pub fn python() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("LES_EMU_PY") {
        let p = PathBuf::from(p);
        return p.is_file().then_some(p);
    }
    crate::deps::packed("python", "python").or_else(|| crate::deps::on_path("python3")).or_else(|| if cfg!(windows) { crate::deps::on_path("python") } else { None })
}

/// Built fixtures: LES_ARM_FW_DIR (dev override) or the repository's engines/arm/fw/build (from engines/arm/build.mjs).
pub fn fw_dir() -> PathBuf {
    fw_dir_from(std::env::var_os("LES_ARM_FW_DIR").map(PathBuf::from), std::env::current_exe().ok().as_deref())
}

/// Resolution order: explicit override, then the fixtures installed with the app (`arm-fw` next to the executable or in the package's lib
/// folder), then the source tree (development only). A packaged app therefore never reads the repository.
pub fn fw_dir_from(override_dir: Option<PathBuf>, exe: Option<&Path>) -> PathBuf {
    if let Some(d) = override_dir {
        return d;
    }
    if let Some(dir) = exe.and_then(|e| e.parent()) {
        for c in [dir.join("arm-fw"), dir.join("../lib/Lohit Embedded Studio/arm-fw"), dir.join("../Resources/arm-fw")] {
            if c.join("exp09.elf").is_file() {
                return c;
            }
        }
    }
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../engines/arm/fw/build")
}

/// Argument vector that runs `script` with isolated Python (-I) and, when the app installed Unicorn itself, its private package folder on sys.path.
pub fn python_args(script: &str) -> Vec<String> {
    match crate::deps::managed_unicorn() {
        Some(site) => vec!["-I".into(), "-B".into(), "-c".into(), format!("import sys,runpy; sys.path.insert(0, {:?}); runpy.run_path({:?}, run_name='__main__')", site.display().to_string(), script)],
        None => vec!["-I".into(), "-B".into(), script.into()],
    }
}

/// Run one allow-listed fixture with an explicit interpreter and fixture directory (blocking).
pub fn run_with(py: Option<&Path>, fw: &Path, id: &str) -> Result<ArmOut, String> {
    let fx = fixture(id)?;
    let py = py.ok_or("Python for the ARM emulator was not found (set LES_EMU_PY or install python3 with the unicorn package)")?;
    let read = |ext: &str, limit: u64| -> Result<Vec<u8>, String> {
        let p = fw.join(format!("{}.{ext}", fx.elf));
        let m = std::fs::symlink_metadata(&p)
            .map_err(|_| format!("ARM fixture {} is not built (run: node engines/arm/build.mjs)", p.display()))?;
        if !m.is_file() || m.len() > limit {
            return Err(format!("ARM fixture {} is not a regular file within {limit} bytes", p.display()));
        }
        std::fs::read(&p).map_err(|e| format!("{}: {e}", p.display()))
    };
    let (elf, bin) = (read("elf", MAX_ELF)?, read("bin", MAX_BIN)?);
    let syms = elf_symbols(&elf)?;
    let sym = |n: &str| syms.get(n).copied().ok_or_else(|| format!("symbol {n} missing from fixture {}", fx.elf));
    let mut spec = serde_json::json!({
        "bin": "fw.bin", "base": 0x10000, "start": sym(fx.start)?,
        "until": match fx.until { Some(u) => sym(u)?, None => NEVER }, "max_steps": fx.max_steps,
    });
    if let Some((inputs, schedule)) = fx.lpc {
        spec["lpc2148"] = serde_json::json!({ "inputs": inputs, "schedule": schedule.iter().map(|(s, v)| [*s, *v]).collect::<Vec<_>>() });
    }
    let dir = TempDir::new("arm").map_err(|e| e.to_string())?;
    std::fs::write(dir.path().join("fw.bin"), bin).map_err(|e| e.to_string())?;
    std::fs::write(dir.path().join("unicorn_run.py"), HARNESS).map_err(|e| e.to_string())?;
    std::fs::write(dir.path().join("spec.json"), spec.to_string()).map_err(|e| e.to_string())?;
    let spec_path = dir.path().join("spec.json");
    let (ok, out) = { let av = python_args("unicorn_run.py"); let ar: Vec<&str> = av.iter().map(String::as_str).collect(); run_bounded_input(py, &ar, dir.path(), Duration::from_secs(20), Some(&spec_path))? };
    if !ok {
        return Err(format!("Unicorn harness failed: {}", &out[out.len().saturating_sub(400)..]));
    }
    parse_output(fx.id, &out)
}

/// Capability probe: python + `import unicorn` + all fixtures present. Cached for the session.
pub fn availability() -> (bool, String) {
    static CACHE: std::sync::OnceLock<(bool, String)> = std::sync::OnceLock::new();
    if let Some(v) = CACHE.get() { return v.clone(); }
    let r = (|| {
            let Some(py) = python() else { return (false, "python3 not found (set LES_EMU_PY)".into()) };
            let fw = fw_dir();
            if let Some(f) = FIXTURES.iter().find(|f| !fw.join(format!("{}.bin", f.elf)).is_file() || !fw.join(format!("{}.elf", f.elf)).is_file()) {
                return (false, format!("ARM fixture {} not built (run: node engines/arm/build.mjs)", f.elf));
            }
            let probe = TempDir::new("armprobe").map_err(|e| e.to_string()).and_then(|d| {
                { let code = "import unicorn; print(unicorn.__version__)"; let av = match crate::deps::managed_unicorn() { Some(s) => vec!["-I".to_string(), "-B".into(), "-c".into(), format!("import sys; sys.path.insert(0, {:?}); {code}", s.display().to_string())], None => vec!["-I".to_string(), "-B".into(), "-c".into(), code.into()] }; let ar: Vec<&str> = av.iter().map(String::as_str).collect(); run_bounded_input(&py, &ar, d.path(), Duration::from_secs(10), None) }
            });
            match probe {
                Ok((true, v)) => (true, format!("Unicorn {} (ARM926EJ-S core, not ARM7TDMI) via {}", v.trim(), py.display())),
                _ => (false, format!("the unicorn Python package is not importable by {}", py.display())),
            }
    })();
    if r.0 { let _ = CACHE.set(r.clone()); } // only success is cached: a later install must be noticed
    r
}

#[tauri::command]
pub async fn arm_run(fixture: String) -> Result<ArmOut, String> {
    let id = self::fixture(&fixture)?.id;
    let slot = JobSlot::acquire()?;
    tauri::async_runtime::spawn_blocking(move || {
        let _slot = slot;
        run_with(python().as_deref(), &fw_dir(), id)
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---- Exp 9: processor modes + SWI exception entry/return. Unicorn does not vector exceptions, so this one bundled
// reference program runs on QEMU (versatilepb, ARM926EJ-S) when `qemu-system-arm` is installed. Never student code.

/// QEMU for Exp 9: LES_QEMU_ARM (dev override) or qemu-system-arm on PATH.
pub fn qemu() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("LES_QEMU_ARM") {
        let p = PathBuf::from(p);
        return p.is_file().then_some(p);
    }
    crate::deps::packed("qemu", "qemu-system-arm").or_else(|| crate::deps::on_path("qemu-system-arm"))
}

/// Parse QEMU's `info registers` text: R00..R15 and the PSR line.
pub fn parse_qemu_regs(out: &str) -> Result<(Vec<u32>, u32), String> {
    let hex8 = |at: &str| u32::from_str_radix(at.get(..8).unwrap_or(""), 16).ok();
    let mut regs = Vec::with_capacity(16);
    for i in 0..16 {
        let key = format!("R{i:02}=");
        let v = out.find(&key).and_then(|k| hex8(&out[k + key.len()..])).ok_or_else(|| format!("QEMU output: register R{i:02} not found"))?;
        regs.push(v);
    }
    let cpsr = out.find("PSR=").and_then(|k| hex8(&out[k + 4..])).ok_or("QEMU output: PSR not found")?;
    Ok((regs, cpsr))
}

/// Run the bundled Exp 9 program under QEMU for a short fixed time, stop it, and read the registers (blocking).
pub fn run_exp9_with(qemu: Option<&Path>, fw: &Path) -> Result<ArmOut, String> {
    let qemu = qemu.ok_or("qemu-system-arm was not found (install QEMU or set LES_QEMU_ARM)")?;
    let elf_path = fw.join("exp09.elf");
    let m = std::fs::symlink_metadata(&elf_path).map_err(|_| format!("ARM fixture {} is not built (run: node engines/arm/build.mjs)", elf_path.display()))?;
    if !m.is_file() || m.len() > MAX_ELF {
        return Err(format!("ARM fixture {} is not a regular file within {MAX_ELF} bytes", elf_path.display()));
    }
    let elf = std::fs::read(&elf_path).map_err(|e| format!("{}: {e}", elf_path.display()))?;
    let done = *elf_symbols(&elf)?.get("ex9_done").ok_or("symbol ex9_done missing from fixture exp09")?;
    let dir = TempDir::new("armq").map_err(|e| e.to_string())?;
    std::fs::write(dir.path().join("exp09.elf"), &elf).map_err(|e| e.to_string())?;
    // The program loops forever at ex9_done; give it 0.5 s of host time, then stop and read the registers.
    // A busy or slow computer may need longer just to start QEMU, so an early stop is repeated with more time before it is reported.
    let mut result = (Vec::new(), 0);
    for wait_ms in [500, 2_000, 6_000] {
        let (ok, out) = run_bounded_typed(qemu, &["-M", "versatilepb", "-cpu", "arm926", "-display", "none", "-serial", "none", "-monitor", "stdio", "-kernel", "exp09.elf"],
            dir.path(), Duration::from_secs(20), Duration::from_millis(wait_ms), "stop\ninfo registers\nquit\n")?;
        if !ok {
            return Err(format!("QEMU failed: {}", out.chars().rev().take(300).collect::<Vec<_>>().into_iter().rev().collect::<String>()));
        }
        result = parse_qemu_regs(&out)?;
        if result.0[15] == done { break; }
    }
    let (regs, cpsr) = result;
    let reached = regs[15] == done;
    Ok(ArmOut {
        fixture: "exp09".into(),
        source: "qemu-system-arm versatilepb (bundled reference program)",
        cpu_model: "ARM926EJ-S in QEMU (not ARM7TDMI)".into(),
        flags: Flags { n: cpsr & (1 << 31) != 0, z: cpsr & (1 << 30) != 0, c: cpsr & (1 << 29) != 0, v: cpsr & (1 << 28) != 0 },
        regs,
        cpsr,
        steps: 0,
        fault: (!reached).then(|| "program did not reach ex9_done within the run time".to_string()),
        reached_end: reached,
        leds: None,
    })
}

/// Capability probe for Exp 9 (QEMU + built fixture). Cached for the session.
pub fn qemu_availability() -> (bool, String) {
    static CACHE: std::sync::OnceLock<(bool, String)> = std::sync::OnceLock::new();
    if let Some(v) = CACHE.get() { return v.clone(); }
    let r = (|| {
            let Some(q) = qemu() else { return (false, "qemu-system-arm not found (install QEMU or set LES_QEMU_ARM)".into()) };
            if !fw_dir().join("exp09.elf").is_file() {
                return (false, "ARM fixture exp09 not built (run: node engines/arm/build.mjs)".into());
            }
            (true, format!("QEMU versatilepb / ARM926EJ-S via {}", q.display()))
    })();
    if r.0 { let _ = CACHE.set(r.clone()); } // only success is cached: a later install must be noticed
    r
}

#[tauri::command]
pub async fn arm_exceptions() -> Result<ArmOut, String> {
    let slot = JobSlot::acquire()?;
    tauri::async_runtime::spawn_blocking(move || {
        let _slot = slot;
        run_exp9_with(qemu().as_deref(), &fw_dir())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    #[test]
    fn packaged_fixtures_win_over_the_source_tree_and_an_override_wins_over_both() {
        let r = std::env::temp_dir().join(format!("les-fw-{}", std::process::id()));
        let app = r.join("bin"); let fw = app.join("arm-fw"); std::fs::create_dir_all(&fw).unwrap();
        std::fs::write(fw.join("exp09.elf"), b"x").unwrap();
        let exe = app.join("lohit-studio");
        assert_eq!(super::fw_dir_from(None, Some(&exe)), fw, "installed fixtures are used when present");
        assert_eq!(super::fw_dir_from(Some("/override".into()), Some(&exe)), PathBuf::from("/override"));
        let other = r.join("elsewhere").join("lohit-studio");
        assert!(super::fw_dir_from(None, Some(&other)).ends_with("engines/arm/fw/build"), "no installed copy: development source tree");
        let _ = std::fs::remove_dir_all(r);
    }
    use super::*;

    /// Recorded from qemu-system-arm 10.0.13 `info registers` on exp09.elf (2026-12-16).
    const RECORDED_EXP09: &str = "CPU#0\r\nR00=0000005b R01=00000000 R02=40000193 R03=40000110\r\nR04=00007000 R05=00000124 R06=00000042 R07=00000000\r\nR08=00000000 R09=00006000 R10=40000110 R11=00000000\r\nR12=00000000 R13=00006000 R14=00000000 R15=0000012c\r\nPSR=40000110 -Z-- A usr32\r\n";

    #[test]
    fn parses_recorded_qemu_registers() {
        let (r, cpsr) = parse_qemu_regs(RECORDED_EXP09).unwrap();
        assert_eq!((r[0], r[2] & 0x1f, r[3] & 0x1f, r[4], r[6], r[9], r[15]), (0x5b, 0x13, 0x10, 0x7000, 0x42, 0x6000, 0x12c));
        assert_eq!(cpsr, 0x4000_0110);
        assert!(parse_qemu_regs("garbage").is_err());
        assert!(parse_qemu_regs("R00=0000005b").is_err());
    }

    /// Real run: needs qemu-system-arm and the built exp09.elf. Reports itself as not run (never as passed) when absent.
    #[test]
    fn exp9_runs_on_real_qemu_when_installed() {
        let Some(q) = qemu() else { eprintln!("LES-UNRUN: qemu-system-arm not found"); return };
        if !fw_dir().join("exp09.elf").is_file() { eprintln!("LES-UNRUN: exp09.elf not built"); return }
        let o = run_exp9_with(Some(&q), &fw_dir()).unwrap();
        assert!(o.reached_end, "{:?}", o.fault);
        assert_eq!((o.regs[0], o.regs[2] & 0x1f, o.regs[3] & 0x1f, o.regs[4], o.regs[6], o.regs[9]), (0x5b, 0x13, 0x10, 0x7000, 0x42, 0x6000));
        assert_eq!(o.cpsr & 0x1f, 0x10);
        assert!(o.flags.z, "user Z flag restored after the SWI return");
    }

    #[test]
    fn exp9_without_qemu_is_a_clear_error() {
        let e = run_exp9_with(None, Path::new("/nonexistent")).unwrap_err();
        assert!(e.contains("qemu-system-arm was not found"), "{e}");
    }

    /// Recorded from `python3 engines/arm/unicorn_run.py` on exp07 (2026-12-16), with a trailing stderr line.
    const RECORDED_EXP07: &str = r#"{"engine": "unicorn", "cpu_model": "ARM926EJ-S (not ARM7TDMI)", "regs": [0, 5, 4, 20, 76, 0, 7, 8, 0, 0, 0, 0, 0, 0, 0, 65564], "cpsr": 1610613203, "pc": 65564, "reached_until": true, "steps": 7, "fault": null, "mem": {}}
some warning on stderr"#;

    #[test]
    fn fixture_allow_list_rejects_anything_else() {
        for ok in ["exp07", "exp07dot", "exp08", "exp11"] {
            assert_eq!(fixture(ok).unwrap().id, ok);
        }
        for bad in ["", "exp09", "exp08u", "lpcmodel", "EXP07", "exp07 ", "../exp07", "/etc/passwd", "exp07.bin", "fw/build/exp07", "exp07;rm"] {
            assert!(fixture(bad).is_err(), "{bad:?} must be refused");
        }
    }

    #[test]
    fn parses_recorded_harness_output() {
        let r = parse_output("exp07", RECORDED_EXP07).unwrap();
        assert_eq!(r.regs.len(), 16);
        assert_eq!((r.regs[3], r.regs[4], r.regs[5], r.regs[15]), (20, 76, 0, 0x1001c));
        assert_eq!(r.flags, Flags { n: false, z: true, c: true, v: false });
        assert_eq!(r.steps, 7);
        assert!(r.reached_end && r.fault.is_none() && r.leds.is_none());
        assert!(r.cpu_model.contains("ARM926EJ-S") && r.cpu_model.contains("not ARM7TDMI"));
    }

    #[test]
    fn parses_gpio_trace_into_led_levels() {
        let j = r#"{"cpu_model":"ARM926EJ-S (not ARM7TDMI)","regs":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,4294967295],"cpsr":16,"reached_until":false,"steps":400,"fault":null,
            "gpio":{"trace":[{"step":5,"reg":"IODIR0","value":3840,"pins":4294963455},{"step":120,"reg":"IOSET0","value":512,"pins":4294967295}]}}"#;
        let r = parse_output("exp11", j).unwrap();
        assert_eq!(r.regs[15], u32::MAX);
        let l = r.leds.unwrap();
        assert_eq!((l[0].step, l[0].leds, l[1].leds), (5, 0b0000, 0b1111));
    }

    #[test]
    fn malformed_output_is_an_error() {
        assert!(parse_output("exp07", "Traceback (most recent call last): ModuleNotFoundError: unicorn").is_err());
        assert!(parse_output("exp07", r#"{"regs":[1,2,3],"cpsr":0,"steps":1,"cpu_model":"x"}"#).is_err(), "must have 16 registers");
        assert!(parse_output("exp07", r#"{"regs":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,4294967296],"cpsr":0,"steps":1,"cpu_model":"x"}"#).is_err());
    }

    #[test]
    fn malformed_elf_is_an_error_not_a_panic() {
        assert!(elf_symbols(b"").is_err());
        assert!(elf_symbols(b"\x7fELF\x01\x01\x01").is_err());
        let mut b = vec![0u8; 64];
        b[..4].copy_from_slice(b"\x7fELF");
        b[4] = 1;
        b[5] = 1;
        b[0x20..0x24].copy_from_slice(&0xffff_fff0u32.to_le_bytes());
        b[0x30] = 5;
        assert!(elf_symbols(&b).is_err());
    }

    #[test]
    fn refuses_with_clear_error_when_tools_are_missing() {
        let d = TempDir::new("t").unwrap();
        let e = run_with(None, d.path(), "exp07").unwrap_err();
        assert!(e.contains("Python") && e.contains("LES_EMU_PY"), "{e}");
        let e = run_with(Some(Path::new("/bin/true")), d.path(), "exp07").unwrap_err();
        assert!(e.contains("fixture") && e.contains("build.mjs"), "{e}");
        assert!(run_with(Some(Path::new("/bin/true")), d.path(), "../../etc/passwd").unwrap_err().contains("unknown"));
    }

    #[test]
    fn real_unicorn_exp07_r4_76_r5_0_z_set() {
        let (ok, why) = availability();
        if !ok {
            eprintln!("SKIPPED real_unicorn_exp07: {why} (source tools/les-dev-env.sh and run node engines/arm/build.mjs)");
            return;
        }
        let r = run_with(python().as_deref(), &fw_dir(), "exp07").unwrap();
        assert!(r.reached_end && r.fault.is_none(), "{:?}", r.fault);
        assert_eq!((r.regs[4], r.regs[5]), (76, 0));
        assert!(r.flags.z);
        assert_eq!(r.steps, 7);
        assert!(r.cpu_model.contains("ARM926EJ-S"));
    }

    #[test]
    fn real_unicorn_exp11_leds_follow_switches() {
        let (ok, why) = availability();
        if !ok {
            eprintln!("SKIPPED real_unicorn_exp11: {why}");
            return;
        }
        let r = run_with(python().as_deref(), &fw_dir(), "exp11").unwrap();
        let l = r.leds.unwrap();
        let at = |s: u64| l.iter().filter(|x| x.step <= s).last().unwrap().leds;
        assert_eq!((at(99), at(240), at(400)), (0b0000, 0b0010, 0b1001));
    }
}
