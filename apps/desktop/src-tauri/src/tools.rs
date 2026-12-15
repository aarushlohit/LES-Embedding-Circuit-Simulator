//! Allowlisted external engines. Each command builds its own arguments; no caller-provided
//! strings reach a process. Bundled, trusted fixtures only (threat model T4).

use serde::Serialize;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const MAX_OUTPUT: usize = 8 * 1024 * 1024;

/// Resolve an allowlisted tool: LES_TOOL_<NAME> (dev override) or PATH. Never a caller-supplied path.
pub fn tool(name: &str) -> Option<PathBuf> {
    if !["ngspice", "ghdl"].contains(&name) {
        return None;
    }
    if let Ok(p) = std::env::var(format!("LES_TOOL_{}", name.to_uppercase())) {
        let p = PathBuf::from(p);
        return p.is_file().then_some(p);
    }
    std::env::var_os("PATH").and_then(|paths| std::env::split_paths(&paths).map(|d| d.join(name)).find(|p| p.is_file()))
}

pub struct TempDir(PathBuf);
impl TempDir {
    pub fn new(tag: &str) -> std::io::Result<Self> {
        static N: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let p = std::env::temp_dir().join(format!("les-{tag}-{}-{}", std::process::id(), N.fetch_add(1, std::sync::atomic::Ordering::SeqCst)));
        std::fs::create_dir(&p)?;
        Ok(Self(p))
    }
    pub fn path(&self) -> &Path {
        &self.0
    }
}
impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Run with timeout; kill on expiry. Returns (exit ok, combined output truncated).
pub fn run_bounded(bin: &Path, args: &[&str], cwd: &Path, timeout: Duration) -> Result<(bool, String), String> {
    let mut child = Command::new(bin).args(args).current_dir(cwd).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped())
        .spawn().map_err(|e| format!("failed to start {}: {e}", bin.display()))?;
    let start = Instant::now();
    loop {
        if let Some(st) = child.try_wait().map_err(|e| e.to_string())? {
            let mut out = String::new();
            let mut err = String::new();
            child.stdout.take().unwrap().take(MAX_OUTPUT as u64).read_to_string(&mut out).ok();
            child.stderr.take().unwrap().take(MAX_OUTPUT as u64).read_to_string(&mut err).ok();
            return Ok((st.success(), out + &err));
        }
        if start.elapsed() > timeout {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!("{} timed out after {:?} and was killed", bin.display(), timeout));
        }
        std::thread::sleep(Duration::from_millis(10));
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Capability {
    id: &'static str,
    available: bool,
    detail: String,
}

#[tauri::command]
pub fn capabilities() -> Vec<Capability> {
    let t = |n: &str| tool(n).map(|p| p.display().to_string());
    vec![
        Capability { id: "motor", available: true, detail: format!("in-process numerical model {}", les_motor::MODEL_VERSION) },
        Capability { id: "avr", available: true, detail: "avr8js in the UI, bundled reference blink firmware (avr-gcc 14.2.0)".into() },
        Capability { id: "ngspice", available: t("ngspice").is_some(), detail: t("ngspice").unwrap_or_else(|| "ngspice not found".into()) },
        Capability { id: "ghdl", available: t("ghdl").is_some(), detail: t("ghdl").unwrap_or_else(|| "ghdl not found".into()) },
        Capability { id: "esp32", available: false, detail: "ESP32 firmware mode is not available in the desktop app (see capability matrix)".into() },
    ]
}

pub fn rc_deck(r: f64, c: f64, v: f64) -> Result<String, String> {
    for (n, x, lo, hi) in [("R", r, 1.0, 1e7), ("C", c, 1e-12, 1e-2), ("V", v, -50.0, 50.0)] {
        if !x.is_finite() || x < lo || x > hi {
            return Err(format!("{n} must be finite and within [{lo:e}, {hi:e}]"));
        }
    }
    let tau = r * c;
    Ok(format!(
        "* LES RC charging\nVs in 0 DC {v:e}\nR1 in c {r:e}\nC1 c 0 {c:e}\n.ic v(c)=0\n.control\nset wr_singlescale\nset wr_vecnames\noption numdgt=15\ntran {:e} {:e} 0 {:e} uic\nwrdata out.txt v(c) i(Vs)\nquit\n.endc\n.end\n",
        tau / 200.0, tau * 5.0, tau / 1000.0
    ))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpiceOut {
    table: String,
    tau_s: f64,
    engine: String,
}

#[tauri::command]
pub async fn spice_rc(r: f64, c: f64, v: f64) -> Result<SpiceOut, String> {
    let deck = rc_deck(r, c, v)?;
    let bin = tool("ngspice").ok_or("ngspice is not installed; RC transient unavailable")?;
    tauri::async_runtime::spawn_blocking(move || {
        let dir = TempDir::new("spice").map_err(|e| e.to_string())?;
        std::fs::write(dir.path().join("deck.cir"), deck).map_err(|e| e.to_string())?;
        let (ok, log) = run_bounded(&bin, &["-b", "deck.cir"], dir.path(), Duration::from_secs(20))?;
        if !ok {
            return Err(format!("ngspice failed: {}", &log[log.len().saturating_sub(400)..]));
        }
        let table = std::fs::read_to_string(dir.path().join("out.txt")).map_err(|e| e.to_string())?;
        if table.len() > MAX_OUTPUT {
            return Err("ngspice output too large".into());
        }
        let (_, ver) = run_bounded(&bin, &["-v"], dir.path(), Duration::from_secs(5)).unwrap_or((false, String::new()));
        let engine = ver.split_whitespace().find(|w| w.starts_with("ngspice-")).unwrap_or("ngspice").to_string();
        Ok(SpiceOut { table, tau_s: r * c, engine })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GhdlOut {
    ok: bool,
    log: String,
    vcd: String,
}

const TRAFFIC: &str = include_str!("../../../../engines/vhdl/hdl/traffic.vhd");
const TRAFFIC_TB: &str = include_str!("../../../../engines/vhdl/hdl/traffic_tb.vhd");
const COUNTER: &str = include_str!("../../../../engines/vhdl/hdl/counter4.vhd");
const COUNTER_TB: &str = include_str!("../../../../engines/vhdl/hdl/counter4_tb.vhd");

#[tauri::command]
pub async fn ghdl_run(design: String) -> Result<GhdlOut, String> {
    let (files, top): (&[(&str, &str)], &str) = match design.as_str() {
        "traffic" => (&[("traffic.vhd", TRAFFIC), ("traffic_tb.vhd", TRAFFIC_TB)], "traffic_tb"),
        "counter4" => (&[("counter4.vhd", COUNTER), ("counter4_tb.vhd", COUNTER_TB)], "counter4_tb"),
        _ => return Err("unknown bundled design".into()),
    };
    let bin = tool("ghdl").ok_or("GHDL is not installed; HDL simulation unavailable")?;
    let files: Vec<(String, String)> = files.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect();
    let top = top.to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let dir = TempDir::new("ghdl").map_err(|e| e.to_string())?;
        let mut names = vec!["-a", "--std=08"];
        for (n, src) in &files {
            std::fs::write(dir.path().join(n), src).map_err(|e| e.to_string())?;
        }
        names.extend(files.iter().map(|(n, _)| n.as_str()));
        let t = Duration::from_secs(30);
        let mut log = String::new();
        for args in [names, vec!["-e", "--std=08", &top], vec!["-r", "--std=08", &top, "--vcd=w.vcd", "--stop-time=10us", "--assert-level=error"]] {
            let (ok, l) = run_bounded(&bin, &args, dir.path(), t)?;
            log += &l;
            if !ok {
                return Ok(GhdlOut { ok: false, log, vcd: String::new() });
            }
        }
        let vcd = std::fs::read_to_string(dir.path().join("w.vcd")).map_err(|e| e.to_string())?;
        if vcd.len() > MAX_OUTPUT {
            return Err("VCD too large".into());
        }
        Ok(GhdlOut { ok: true, log, vcd })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tool_allowlist_refuses_other_names() {
        assert!(tool("sh").is_none());
        assert!(tool("../../bin/sh").is_none());
    }
    #[test]
    fn rc_deck_rejects_bad_values() {
        assert!(rc_deck(f64::NAN, 1e-6, 5.0).is_err());
        assert!(rc_deck(0.0, 1e-6, 5.0).is_err());
        assert!(rc_deck(1e3, 1.0, 5.0).is_err());
        assert!(rc_deck(1e3, 1e-6, 5.0).unwrap().contains("tran 5e-6 5e-3 0 1e-6 uic"));
    }
    #[test]
    fn timeout_kills_process() {
        let d = TempDir::new("t").unwrap();
        let e = run_bounded(Path::new("/bin/sleep"), &["5"], d.path(), Duration::from_millis(200)).unwrap_err();
        assert!(e.contains("killed"));
    }
}
