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

/// Private scratch directory (T08): random name, created exclusively with mode 0700, removed on drop.
pub struct TempDir(PathBuf);
impl TempDir {
    pub fn new(tag: &str) -> std::io::Result<Self> {
        use std::hash::{BuildHasher, Hasher};
        for _ in 0..16 {
            let mut h = std::collections::hash_map::RandomState::new().build_hasher();
            h.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
            let p = std::env::temp_dir().join(format!("les-{tag}-{:016x}", h.finish()));
            let mut b = std::fs::DirBuilder::new();
            #[cfg(unix)]
            std::os::unix::fs::DirBuilderExt::mode(&mut b, 0o700);
            match b.create(&p) {
                Ok(()) => {
                    let m = std::fs::symlink_metadata(&p)?;
                    if !m.is_dir() {
                        return Err(std::io::Error::other("temp path is not a directory"));
                    }
                    return Ok(Self(p));
                }
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(e),
            }
        }
        Err(std::io::Error::other("could not create a private temp directory"))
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

/// Per-process limits for engine children (T08). Files above FSIZE fail with EFBIG instead of filling the disk.
pub const ENGINE_FSIZE_BYTES: u64 = 64 * 1024 * 1024;
const ENGINE_NOFILE: u64 = 256;
/// At most this many engine jobs run at once; further requests are refused (not queued) so the UI can say so.
pub const MAX_ENGINE_JOBS: usize = 2;
static JOBS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
pub struct JobSlot(());
impl JobSlot {
    pub fn acquire() -> Result<Self, String> {
        use std::sync::atomic::Ordering::SeqCst;
        let mut cur = JOBS.load(SeqCst);
        loop {
            if cur >= MAX_ENGINE_JOBS {
                return Err(format!("{MAX_ENGINE_JOBS} engine jobs are already running; try again when one finishes"));
            }
            match JOBS.compare_exchange(cur, cur + 1, SeqCst, SeqCst) {
                Ok(_) => return Ok(Self(())),
                Err(v) => cur = v,
            }
        }
    }
}
impl Drop for JobSlot {
    fn drop(&mut self) {
        JOBS.fetch_sub(1, std::sync::atomic::Ordering::SeqCst);
    }
}

/// Environment passed to engines: nothing inherited except the variables an allowlisted tool needs to find its own files.
const PASS_ENV: &[&str] = &["PATH", "LD_LIBRARY_PATH", "SPICE_LIB_DIR", "SPICE_SCRIPTS", "GHDL_PREFIX", "ARDUINO_DIRECTORIES_DATA", "ARDUINO_DIRECTORIES_USER", "ARDUINO_DIRECTORIES_DOWNLOADS"];

fn drain<R: Read + Send + 'static>(r: R) -> std::thread::JoinHandle<(Vec<u8>, bool)> {
    std::thread::spawn(move || {
        let mut r = r;
        let mut kept = Vec::new();
        let mut buf = [0u8; 16384];
        let mut truncated = false;
        loop {
            match r.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let room = MAX_OUTPUT.saturating_sub(kept.len());
                    kept.extend_from_slice(&buf[..n.min(room)]);
                    truncated |= n > room;
                }
            }
        }
        (kept, truncated)
    })
}

/// Run an allowlisted engine with a deadline (T08). stdout/stderr are drained concurrently (no pipe deadlock) and
/// retained up to MAX_OUTPUT each; the child runs in its own process group, which is killed as a whole on timeout;
/// environment is cleared except PASS_ENV, locale fixed to C; file size, open files and core dumps are limited.
/// Returns (exit success, stdout+stderr, with a note if output was truncated).
pub fn run_bounded(bin: &Path, args: &[&str], cwd: &Path, timeout: Duration) -> Result<(bool, String), String> {
    run_bounded_input(bin, args, cwd, timeout, None)
}

/// As `run_bounded`, with stdin read from a host-written file (e.g. a JSON spec in the job's TempDir) instead of null.
pub fn run_bounded_input(bin: &Path, args: &[&str], cwd: &Path, timeout: Duration, stdin: Option<&Path>) -> Result<(bool, String), String> {
    let input = match stdin {
        Some(p) => Stdio::from(std::fs::File::open(p).map_err(|e| format!("{}: {e}", p.display()))?),
        None => Stdio::null(),
    };
    let mut cmd = Command::new(bin);
    cmd.args(args).current_dir(cwd).stdin(input).stdout(Stdio::piped()).stderr(Stdio::piped()).env_clear();
    for k in PASS_ENV {
        if let Some(v) = std::env::var_os(k) {
            cmd.env(k, v);
        }
    }
    cmd.env("LC_ALL", "C").env("LANG", "C").env("HOME", cwd).env("TMPDIR", cwd);
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
        let cpu = timeout.as_secs() + 2;
        // SAFETY: only async-signal-safe setrlimit calls between fork and exec.
        unsafe {
            cmd.pre_exec(move || {
                let set = |res, v: u64| {
                    let l = libc::rlimit { rlim_cur: v as libc::rlim_t, rlim_max: v as libc::rlim_t };
                    if libc::setrlimit(res, &l) != 0 {
                        return Err(std::io::Error::last_os_error());
                    }
                    Ok(())
                };
                set(libc::RLIMIT_FSIZE, ENGINE_FSIZE_BYTES)?;
                set(libc::RLIMIT_NOFILE, ENGINE_NOFILE)?;
                set(libc::RLIMIT_CORE, 0)?;
                set(libc::RLIMIT_CPU, cpu)?;
                Ok(())
            });
        }
    }
    let mut child = cmd.spawn().map_err(|e| format!("failed to start {}: {e}", bin.display()))?;
    let out = drain(child.stdout.take().expect("piped"));
    let err = drain(child.stderr.take().expect("piped"));
    let start = Instant::now();
    let status = loop {
        if let Some(st) = child.try_wait().map_err(|e| e.to_string())? {
            break Some(st);
        }
        if start.elapsed() > timeout {
            kill_tree(&mut child);
            break None;
        }
        std::thread::sleep(Duration::from_millis(5));
    };
    let (o, ot) = out.join().unwrap_or_default();
    let (e, et) = err.join().unwrap_or_default();
    match status {
        None => Err(format!("{} timed out after {:?} and was killed (with its process group)", bin.display(), timeout)),
        Some(st) => {
            let mut s = String::from_utf8_lossy(&o).into_owned() + &String::from_utf8_lossy(&e);
            if ot || et {
                s += &format!("\n[LES: output truncated at {MAX_OUTPUT} bytes per stream]");
            }
            Ok((st.success(), s))
        }
    }
}

fn kill_tree(child: &mut std::process::Child) {
    #[cfg(unix)]
    // SAFETY: plain kill(2) on the process group we created with process_group(0).
    unsafe {
        libc::kill(-(child.id() as i32), libc::SIGKILL);
    }
    let _ = child.kill();
    let _ = child.wait();
}

/// Read an engine output file only if it is a regular file within `limit` bytes (checked before reading).
pub fn read_bounded(path: &Path, limit: u64) -> Result<String, String> {
    let m = std::fs::symlink_metadata(path).map_err(|e| format!("{}: {e}", path.display()))?;
    if !m.is_file() {
        return Err(format!("{} is not a regular file", path.display()));
    }
    if m.len() > limit {
        return Err(format!("{} is {} bytes, above the {limit}-byte limit", path.display(), m.len()));
    }
    let mut s = String::new();
    std::fs::File::open(path).map_err(|e| e.to_string())?.take(limit + 1).read_to_string(&mut s).map_err(|e| e.to_string())?;
    if s.len() as u64 > limit {
        return Err("engine output grew while being read".into());
    }
    Ok(s)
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
        {
            let (available, detail) = crate::arm_run::availability();
            Capability { id: "arm", available, detail }
        },
        {
            let (available, detail) = crate::arm_run::qemu_availability();
            Capability { id: "arm-qemu", available, detail }
        },
        {
            let (available, detail) = crate::avr_compile::availability();
            Capability { id: "avr-compile", available, detail }
        },
        {
            let (available, detail) = crate::wasm_compile::availability();
            Capability { id: "wasm-compile", available, detail }
        },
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
    let slot = JobSlot::acquire()?;
    tauri::async_runtime::spawn_blocking(move || {
        let _slot = slot;
        let dir = TempDir::new("spice").map_err(|e| e.to_string())?;
        std::fs::write(dir.path().join("deck.cir"), deck).map_err(|e| e.to_string())?;
        let (ok, log) = run_bounded(&bin, &["-b", "deck.cir"], dir.path(), Duration::from_secs(20))?;
        if !ok {
            return Err(format!("ngspice failed: {}", &log[log.len().saturating_sub(400)..]));
        }
        let table = read_bounded(&dir.path().join("out.txt"), MAX_OUTPUT as u64)?;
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
    let slot = JobSlot::acquire()?;
    tauri::async_runtime::spawn_blocking(move || {
        let _slot = slot;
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
        let vcd = read_bounded(&dir.path().join("w.vcd"), MAX_OUTPUT as u64)?;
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
    #[cfg(unix)] // fixture runs POSIX tools (/bin/sleep, /usr/bin/env, sh); engines are not shipped on Windows yet
    #[test]
    fn timeout_kills_process() {
        let d = TempDir::new("t").unwrap();
        let e = run_bounded(Path::new("/bin/sleep"), &["5"], d.path(), Duration::from_millis(200)).unwrap_err();
        assert!(e.contains("killed"));
    }

    // ---- T08 regression tests (Created by AarushLohit) ----
    #[cfg(unix)] // fixture runs POSIX tools (/bin/sleep, /usr/bin/env, sh); engines are not shipped on Windows yet
    #[test]
    fn output_retention_is_bounded_and_truncation_is_reported() {
        let d = TempDir::new("t").unwrap();
        let (ok, out) = run_bounded(Path::new("/usr/bin/head"), &["-c", "9000000", "/dev/zero"], d.path(), Duration::from_secs(10)).unwrap();
        assert!(ok);
        assert!(out.len() < 9_000_000 && out.ends_with("per stream]"));
    }
    #[test]
    fn engine_job_admission_is_capped() {
        let held: Vec<_> = (0..MAX_ENGINE_JOBS).map(|_| JobSlot::acquire().unwrap()).collect();
        assert!(JobSlot::acquire().is_err());
        drop(held);
        assert!(JobSlot::acquire().is_ok());
    }
    #[test]
    fn oversized_or_non_regular_outputs_are_not_read() {
        let d = TempDir::new("t").unwrap();
        std::fs::write(d.path().join("o.txt"), vec![b'a'; 100]).unwrap();
        assert!(read_bounded(&d.path().join("o.txt"), 50).is_err());
        assert_eq!(read_bounded(&d.path().join("o.txt"), 100).unwrap().len(), 100);
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(d.path().join("o.txt"), d.path().join("l.txt")).unwrap();
            assert!(read_bounded(&d.path().join("l.txt"), 1000).is_err());
        }
    }
    #[cfg(unix)] // fixture runs POSIX tools (/bin/sleep, /usr/bin/env, sh); engines are not shipped on Windows yet
    #[test]
    fn large_output_is_drained_while_running_not_mistaken_for_timeout() {
        let d = TempDir::new("t").unwrap();
        let (ok, out) = run_bounded(Path::new("/usr/bin/head"), &["-c", "300000", "/dev/zero"], d.path(), Duration::from_secs(5)).expect("must not time out");
        assert!(ok);
        assert_eq!(out.len(), 300_000);
    }
    #[cfg(unix)]
    #[test]
    fn timeout_kills_the_whole_process_tree() {
        let d = TempDir::new("t").unwrap();
        let _ = run_bounded(Path::new("/bin/sh"), &["-c", "sleep 30 & echo $! > child.pid; wait"], d.path(), Duration::from_millis(300)).unwrap_err();
        std::thread::sleep(Duration::from_millis(200));
        let pid = std::fs::read_to_string(d.path().join("child.pid")).unwrap().trim().to_string();
        let is_zombie = std::fs::read_to_string(format!("/proc/{pid}/stat"))
            .ok()
            .and_then(|s| s.rsplit_once(')').map(|(_, rest)| rest.trim_start().starts_with('Z')))
            .unwrap_or(false);
        let alive = !is_zombie && std::process::Command::new("/bin/kill").args(["-0", &pid]).status().unwrap().success();
        assert!(!alive, "grandchild {pid} survived the timeout");
    }
    #[cfg(unix)] // fixture runs POSIX tools (/bin/sleep, /usr/bin/env, sh); engines are not shipped on Windows yet
    #[test]
    fn child_environment_is_normalised_and_does_not_inherit_secrets() {
        std::env::set_var("LES_TEST_SECRET_TOKEN", "do-not-leak");
        let d = TempDir::new("t").unwrap();
        let (_, out) = run_bounded(Path::new("/usr/bin/env"), &[], d.path(), Duration::from_secs(5)).unwrap();
        assert!(!out.contains("LES_TEST_SECRET_TOKEN"), "parent environment leaked into the engine process");
        assert!(out.contains("LC_ALL=C"), "engine locale must be fixed so numeric output is parseable");
    }
    #[cfg(unix)]
    #[test]
    fn temp_dirs_are_private_and_unpredictable() {
        use std::os::unix::fs::PermissionsExt;
        let a = TempDir::new("t").unwrap();
        let b = TempDir::new("t").unwrap();
        assert_eq!(std::fs::metadata(a.path()).unwrap().permissions().mode() & 0o777, 0o700);
        let (na, nb) = (a.path().file_name().unwrap().to_string_lossy().to_string(), b.path().file_name().unwrap().to_string_lossy().to_string());
        assert!(!na.contains(&std::process::id().to_string()) && na != nb, "{na} / {nb}");
    }
    #[cfg(unix)]
    #[test]
    fn engine_cannot_write_unbounded_files() {
        let d = TempDir::new("t").unwrap();
        let r = run_bounded(Path::new("/bin/sh"), &["-c", "head -c 80000000 /dev/zero > big.bin"], d.path(), Duration::from_secs(20)).unwrap();
        assert!(!r.0, "an 80 MB file write must fail under the engine file-size limit");
        assert!(std::fs::metadata(d.path().join("big.bin")).map(|m| m.len()).unwrap_or(0) <= 64 * 1024 * 1024);
    }
}

