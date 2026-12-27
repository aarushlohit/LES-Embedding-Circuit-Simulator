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
    if name == "ngspice" { // the Windows package has a separate program without a window
        if let Some(p) = crate::deps::packed("ngspice/Spice64/bin", "ngspice_con") { return Some(p); }
    }
    crate::deps::packed(&format!("{name}/bin"), name).or_else(|| crate::deps::on_path(name))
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
                Err(e) => return Err(std::io::Error::new(e.kind(), format!("cannot create a temporary folder in {}: {e}", std::env::temp_dir().display()))),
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
const PASS_ENV: &[&str] = &["PATH", "LD_LIBRARY_PATH", "SPICE_LIB_DIR", "SPICE_SCRIPTS", "GHDL_PREFIX", "ARDUINO_DIRECTORIES_DATA", "ARDUINO_DIRECTORIES_USER", "ARDUINO_DIRECTORIES_DOWNLOADS", "SystemRoot", "SYSTEMROOT", "windir", "TEMP", "TMP", "PATHEXT"];

pub(crate) fn drain<R: Read + Send + 'static>(r: R) -> std::thread::JoinHandle<(Vec<u8>, bool)> {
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
    run_inner(bin, args, cwd, timeout, stdin.map_or(Input::Nothing, Input::File), None)
}

/// As `run_bounded`, with `text` typed on stdin after `delay` (QEMU's monitor: let the program run, then ask for the registers).
pub fn run_bounded_typed(bin: &Path, args: &[&str], cwd: &Path, timeout: Duration, delay: Duration, text: &'static str) -> Result<(bool, String), String> {
    run_inner(bin, args, cwd, timeout, Input::Later(delay, text), None)
}
enum Input<'a> { Nothing, File(&'a Path), Later(Duration, &'static str) }

/// OS-level confinement for anything that processes student-controlled input (compilers, the ARM emulator harness).
/// Implemented with bubblewrap (unprivileged user namespaces): the child sees only a read-only allowlist of system and
/// toolchain directories plus its own job directory (read-write); no network (empty network namespace), separate PID/IPC/UTS
/// namespaces (killing the sandbox kills every descendant), no access to the user's home, projects, keys or other jobs.
/// Fails CLOSED: without a working sandbox the job is refused, never run unconfined.
pub struct Confine<'a> {
    /// Extra read-only directories (toolchain roots, Arduino data) needed by this tool.
    pub ro: Vec<PathBuf>,
    /// The single read-write directory (the job's TempDir).
    pub rw: &'a Path,
}

const SYSTEM_RO: &[&str] = &["/usr", "/lib", "/lib64", "/lib32", "/bin", "/sbin", "/etc/ld.so.cache", "/etc/ld.so.conf", "/etc/ld.so.conf.d", "/etc/alternatives", "/etc/localtime"];

/// True if a bubblewrap sandbox can actually be created here (checked by really starting one; cached on success).
pub fn sandbox_available() -> Result<(), String> {
    static OK: std::sync::OnceLock<()> = std::sync::OnceLock::new();
    if OK.get().is_some() {
        return Ok(());
    }
    #[cfg(windows)]
    {
        let d = TempDir::new("sbx").map_err(|e| e.to_string())?;
        let cmd = PathBuf::from(std::env::var_os("SystemRoot").unwrap_or("C:\\Windows".into())).join("System32\\cmd.exe");
        return match win_confined(&cmd, &["/d", "/c", "echo sandbox-ok"], d.path(), Duration::from_secs(20), None, &Confine { ro: vec![], rw: d.path() })? {
            (true, o) if o.contains("sandbox-ok") => { let _ = OK.set(()); Ok(()) }
            (_, o) => Err(format!("SANDBOX_UNAVAILABLE: the Windows compiler sandbox did not start: {}", o.trim())),
        };
    }
    #[cfg(not(windows))]
    {
    let bwrap = bwrap_path().ok_or("SANDBOX_UNAVAILABLE: bubblewrap (bwrap) is not installed; student code is not compiled without OS-level isolation")?;
    let st = Command::new(&bwrap)
        .args(["--unshare-all", "--die-with-parent", "--ro-bind", "/usr", "/usr", "--symlink", "usr/bin", "/bin", "--symlink", "usr/lib", "/lib", "--symlink", "usr/lib64", "/lib64", "--proc", "/proc", "--dev", "/dev", "/usr/bin/true"])
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status();
    match st {
        Ok(s) if s.success() => {
            let _ = OK.set(());
            Ok(())
        }
        _ => Err("SANDBOX_UNAVAILABLE: this system blocks the compiler sandbox (unprivileged user namespaces), so your code is not compiled. On Ubuntu 23.10 and later install LES from the .deb package, which sets the permission for LES only".into()),
    }
    }
}

fn bwrap_path() -> Option<PathBuf> {
    ["/usr/bin/bwrap", "/bin/bwrap", "/usr/local/bin/bwrap"].iter().map(PathBuf::from).find(|p| p.is_file())
}

/// Read-only directories a confined tool needs: its own directory, the directories named by the passed-through
/// environment variables (library, data and spice paths), plus caller extras. Missing paths are skipped.
pub fn tool_ro(bin: &Path, extra: &[PathBuf]) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = Vec::new();
    if let Some(p) = bin.parent() {
        v.push(p.to_path_buf());
    }
    // Windows: TEMP and the Windows folder are in PASS_ENV too, and other jobs live in TEMP, so only the compiler folders are listed there
    for k in PASS_ENV.iter().filter(|k| if cfg!(windows) { k.starts_with("ARDUINO_") || **k == "GHDL_PREFIX" } else { **k != "PATH" }) {
        if let Some(val) = std::env::var_os(k) {
            v.extend(std::env::split_paths(&val));
        }
    }
    v.extend(extra.iter().cloned());
    v.retain(|p| p.is_dir() && !p.starts_with("/usr") && !p.starts_with("/lib") && !p.starts_with("/bin"));
    v.sort();
    v.dedup();
    v
}

/// The exact argv prefix that confines a child: exposed for tests so the policy itself can be asserted.
pub fn confine_args(c: &Confine, cwd: &Path, env: &[(String, std::ffi::OsString)]) -> Result<Vec<std::ffi::OsString>, String> {
    use std::ffi::OsString;
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let mut a: Vec<OsString> = ["--unshare-all", "--die-with-parent", "--new-session", "--clearenv", "--cap-drop", "ALL"].iter().map(OsString::from).collect();
    for p in SYSTEM_RO {
        let p = Path::new(p);
        if p.exists() {
            let canon = std::fs::canonicalize(p).unwrap_or(p.to_path_buf());
            if canon == p || !p.is_symlink() {
                a.extend(["--ro-bind".into(), p.into(), p.into()]);
            } else {
                // merged-/usr systems: /bin -> usr/bin
                let t = std::fs::read_link(p).map_err(|e| e.to_string())?;
                a.extend(["--symlink".into(), t.into(), p.into()]);
            }
        }
    }
    // The private /tmp must be mounted BEFORE the read-only toolchain binds: an AppImage runs from /tmp/.mount_*, and a later tmpfs would hide the bundled toolchains.
    a.extend(["--tmpfs".into(), "/tmp".into()]);
    for p in &c.ro {
        let canon = std::fs::canonicalize(p).map_err(|e| format!("{}: {e}", p.display()))?;
        // never expose the home directory itself, the filesystem root, or an ancestor of either
        if canon == Path::new("/") || home.as_ref().is_some_and(|h| h.starts_with(&canon) || *h == canon) {
            return Err(format!("refusing to expose {} to the sandbox", canon.display()));
        }
        a.extend(["--ro-bind".into(), canon.clone().into(), canon.into()]);
    }
    let rw = std::fs::canonicalize(c.rw).map_err(|e| e.to_string())?;
    let cwd = std::fs::canonicalize(cwd).map_err(|e| e.to_string())?;
    a.extend(["--proc".into(), "/proc".into(), "--dev".into(), "/dev".into()]);
    a.extend(["--bind".into(), rw.clone().into(), rw.into(), "--chdir".into(), cwd.into()]);
    for (k, v) in env {
        a.extend(["--setenv".into(), k.into(), v.clone()]);
    }
    a.push("--".into());
    Ok(a)
}

pub fn run_confined(bin: &Path, args: &[&str], cwd: &Path, timeout: Duration, stdin: Option<&Path>, c: &Confine) -> Result<(bool, String), String> {
    if cfg!(target_os = "linux") {
        sandbox_available()?;
        return run_inner(bin, args, cwd, timeout, stdin.map_or(Input::Nothing, Input::File), Some(c));
    }
    #[cfg(windows)]
    if sandbox_available().is_ok() { return win_confined(bin, args, cwd, timeout, stdin, c); }
    // macOS (and a Windows where the AppContainer cannot start) has no OS-level sandbox for compilers. Compiling a student's own code there is OFF by default; an explicit,
    // warned opt-in (Settings) runs the compiler with a cleared environment, a private job folder and a timeout, but WITHOUT isolation from the user's files.
    if unsandboxed_enabled() { return run_inner(bin, args, cwd, timeout, stdin.map_or(Input::Nothing, Input::File), None); }
    Err("SANDBOX_UNAVAILABLE: compiling your own code is turned off on this operating system because no OS-level sandbox is available here. The bundled examples and the circuit simulator work normally. You can enable unsandboxed compiling in Settings if you trust the code you compile.".into())
}

/// Windows/macOS only: explicit opt-in marker kept in the per-user data folder. Always false on Linux (which uses bubblewrap).
pub fn unsandboxed_enabled() -> bool { !cfg!(target_os = "linux") && crate::deps::data_dir().join("allow-unsandboxed-compile").is_file() }
pub fn set_unsandboxed(on: bool) -> Result<(), String> {
    if cfg!(target_os = "linux") { return Err("this computer uses the bubblewrap sandbox; there is nothing to enable".into()); }
    let p = crate::deps::data_dir().join("allow-unsandboxed-compile");
    if on { std::fs::create_dir_all(crate::deps::data_dir()).map_err(|e| e.to_string())?; std::fs::write(&p, b"1\n").map_err(|e| e.to_string()) }
    else { match std::fs::remove_file(&p) { Ok(()) => Ok(()), Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()), Err(e) => Err(e.to_string()) } }
}
#[derive(serde::Serialize)]
pub struct CompilePolicy { pub os: &'static str, pub sandboxed: bool, pub unsandboxed_enabled: bool }
#[tauri::command]
pub fn compile_policy() -> CompilePolicy { CompilePolicy { os: std::env::consts::OS, sandboxed: !cfg!(target_os = "macos") && sandbox_available().is_ok(), unsandboxed_enabled: unsandboxed_enabled() } }
#[tauri::command]
pub fn set_unsandboxed_compile(on: bool, confirmed: bool) -> Result<(), String> { if on && !confirmed { return Err("confirmation required".into()); } set_unsandboxed(on) }

/// The whole environment of an engine or compiler process.
fn child_env(cwd: &Path) -> Vec<(String, std::ffi::OsString)> {
    let mut env: Vec<(String, std::ffi::OsString)> = Vec::new();
    for k in PASS_ENV {
        if let Some(v) = std::env::var_os(k) {
            env.push((k.to_string(), v));
        }
    }
    for (k, v) in [("LC_ALL", "C"), ("LANG", "C")] {
        env.push((k.into(), v.into()));
    }
    env.push(("HOME".into(), cwd.as_os_str().to_owned()));
    env.push(("TMPDIR".into(), cwd.as_os_str().to_owned()));
    // arduino-cli creates its downloads folder on every start and stops when it cannot; the default lies inside the installed, read-only tools
    env.retain(|(k, _)| k != "ARDUINO_DIRECTORIES_DOWNLOADS");
    env.push(("ARDUINO_DIRECTORIES_DOWNLOADS".into(), cwd.join("downloads").into()));
    if cfg!(windows) { // Windows programs look here instead of HOME/TMPDIR; later entries replace the inherited ones
        for k in ["TEMP", "TMP", "USERPROFILE", "LOCALAPPDATA", "APPDATA"] { env.push((k.into(), cwd.as_os_str().to_owned())); }
    }
    env
}

/// `run_confined` on Windows: AppContainer + Job Object (win_sandbox.rs).
#[cfg(windows)]
fn win_confined(bin: &Path, args: &[&str], cwd: &Path, timeout: Duration, stdin: Option<&Path>, c: &Confine) -> Result<(bool, String), String> {
    let home = std::env::var_os("USERPROFILE").map(PathBuf::from);
    for p in &c.ro { // never expose a drive, the user's folder or anything above it
        if p.parent().is_none() || home.as_ref().is_some_and(|h| h.starts_with(p)) { return Err(format!("refusing to expose {} to the sandbox", p.display())); }
    }
    let mut env = child_env(cwd); let (mut bin, mut ro) = (bin.to_path_buf(), c.ro.clone()); let mut own: Vec<String> = Vec::new();
    // the packed arduino-cli needs its folders at the root of a drive (see win_drive.rs); it unpacks nothing at compile time, so "downloads" can be the job folder
    let _drive = match crate::deps::bundled_root().filter(|r| bin.starts_with(r) && bin.file_stem().is_some_and(|n| n == "arduino-cli")) {
        Some(root) => {
            let d = crate::win_drive::Drive::map(&root)?;
            bin = d.path(&bin); ro = ro.iter().map(|p| d.path(p)).collect();
            env.retain(|(k, _)| k != "ARDUINO_DIRECTORIES_DOWNLOADS"); // always ours: the default is a folder inside the read-only tools, and arduino-cli stops when it cannot create it
            for (_, v) in env.iter_mut().filter(|(k, _)| k.starts_with("ARDUINO_DIRECTORIES_")) { *v = d.path(Path::new(v)).into(); }
            env.push(("ARDUINO_DIRECTORIES_DOWNLOADS".into(), cwd.join("downloads").into()));
            Some(d)
        }
        // Compilers downloaded into the user's own folder: LLVM programs resolve their own path by listing every folder above them, which the sandbox may not
        // do there (Program Files allows it). Same answer: the tools folder becomes a drive, in the program path and in the arguments.
        None => {
            let tc = crate::deps::tc_dir();
            if crate::deps::bundled_root().is_none() && bin.starts_with(&tc) {
                let d = crate::win_drive::Drive::map(&std::path::absolute(&tc).map_err(|e| e.to_string())?)?;
                let (from, to) = (tc.to_string_lossy().into_owned(), d.path(&std::path::absolute(&tc).map_err(|e| e.to_string())?).to_string_lossy().trim_end_matches('\\').to_string());
                bin = PathBuf::from(bin.to_string_lossy().replace(&from, &to));
                own = args.iter().map(|a| a.replace(&from, &to)).collect(); ro.push(tc);
                Some(d)
            } else { None }
        }
    };
    let mapped: Vec<&str> = own.iter().map(String::as_str).collect();
    let args = if own.is_empty() { args } else { &mapped[..] };
    let bin = bin.as_path();
    match crate::win_sandbox::run(crate::win_sandbox::Spec { bin, args, cwd, timeout, stdin, env, ro: &ro, rw: c.rw })? {
        crate::win_sandbox::Outcome::TimedOut => Err(format!("{} timed out after {timeout:?} and was killed (with every process it started)", bin.display())),
        crate::win_sandbox::Outcome::Exited { ok, out, err } => Ok((ok, join_output(out, err))),
    }
}
fn join_output((o, ot): (Vec<u8>, bool), (e, et): (Vec<u8>, bool)) -> String {
    let mut s = String::from_utf8_lossy(&o).into_owned() + &String::from_utf8_lossy(&e);
    if ot || et { s += &format!("\n[LES: output truncated at {MAX_OUTPUT} bytes per stream]"); }
    s
}

fn run_inner(bin: &Path, args: &[&str], cwd: &Path, timeout: Duration, stdin: Input, confine: Option<&Confine>) -> Result<(bool, String), String> {
    let input = match &stdin {
        Input::File(p) => Stdio::from(std::fs::File::open(p).map_err(|e| format!("{}: {e}", p.display()))?),
        Input::Nothing => Stdio::null(),
        Input::Later(..) => Stdio::piped(),
    };
    let env = child_env(cwd);
    let mut cmd = match confine {
        Some(c) => {
            let mut cmd = Command::new(bwrap_path().ok_or("SANDBOX_UNAVAILABLE: bwrap not found")?);
            cmd.args(confine_args(c, cwd, &env)?).arg(bin);
            cmd
        }
        None => Command::new(bin),
    };
    cmd.args(args).current_dir(cwd).stdin(input).stdout(Stdio::piped()).stderr(Stdio::piped()).env_clear();
    if confine.is_none() {
        for (k, v) in &env {
            cmd.env(k, v);
        }
    }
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
    let mut child = crate::deps::quiet(&mut cmd).spawn().map_err(|e| format!("failed to start {}: {e}", bin.display()))?;
    if let (Input::Later(delay, text), Some(mut w)) = (stdin, child.stdin.take()) {
        std::thread::spawn(move || { std::thread::sleep(delay); let _ = std::io::Write::write_all(&mut w, text.as_bytes()); });
    }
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
    let (o, e) = (out.join().unwrap_or_default(), err.join().unwrap_or_default());
    match status {
        None => Err(format!("{} timed out after {:?} and was killed (with its process group)", bin.display(), timeout)),
        Some(st) => Ok((st.success(), join_output(o, e))),
    }
}

pub(crate) fn kill_tree(child: &mut std::process::Child) {
    // Windows has no process groups to signal: taskkill /T also ends the programs our child started. They would otherwise survive the timeout
    // and keep the output pipes open. (Student code runs in the sandbox's Job Object instead, see win_sandbox.rs.)
    #[cfg(windows)]
    if let Some(root) = std::env::var_os("SystemRoot") {
        let mut k = Command::new(PathBuf::from(root).join("System32").join("taskkill.exe"));
        k.args(["/PID", &child.id().to_string(), "/T", "/F"]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        let _ = crate::deps::quiet(&mut k).status();
    }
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

/// Off the window's thread: the first check starts Python and arduino-cli, which can take seconds on a slow disk.
#[tauri::command]
pub async fn capabilities() -> Result<Vec<Capability>, String> {
    tauri::async_runtime::spawn_blocking(probe_capabilities).await.map_err(|e| e.to_string())
}

fn probe_capabilities() -> Vec<Capability> {
    let t = |n: &str| tool(n).map(|p| p.display().to_string());
    vec![
        Capability { id: "motor", available: true, detail: format!("in-process numerical model {}", les_motor::MODEL_VERSION) },
        Capability { id: "avr", available: true, detail: "avr8js in the UI, bundled reference blink firmware (compiled by avr-gcc)".into() },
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
    pub table: String,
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

impl GhdlOut {
    /// For the self-test: a finished run with a waveform, or the tool's own text.
    pub fn result(self) -> Result<String, String> { if self.ok && self.vcd.contains("$enddefinitions") { Ok(format!("{} bytes of waveform", self.vcd.len())) } else { Err(self.log) } }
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

/// Tests whose prerequisite is missing must say so in a machine-readable way (the release gate counts these as UNRUN, never as passed).
#[cfg(test)]
pub fn unrun(test: &str, reason: &str) {
    eprintln!("LES-UNRUN: {test}: {reason}");
}

#[cfg(test)]
mod tests {
    #[cfg(unix)]
    #[test]
    fn private_tmp_is_mounted_before_toolchain_binds_so_an_appimage_mount_under_tmp_stays_visible() {
        let d = std::env::temp_dir().join(format!("les-ro-{}", std::process::id())); std::fs::create_dir_all(&d).unwrap();
        let rw = std::env::temp_dir().join(format!("les-rw-{}", std::process::id())); std::fs::create_dir_all(&rw).unwrap();
        let a: Vec<String> = confine_args(&Confine { ro: vec![d.clone()], rw: &rw }, &rw, &[]).unwrap().iter().map(|x| x.to_string_lossy().into_owned()).collect();
        let tmpfs = a.iter().position(|x| x == "--tmpfs").expect("tmpfs"); let canon = std::fs::canonicalize(&d).unwrap().to_string_lossy().into_owned();
        let bind = a.iter().position(|x| *x == canon).expect("ro bind of the toolchain dir");
        assert!(tmpfs < bind, "tmpfs /tmp must precede the toolchain bind: {a:?}"); assert_eq!(a.iter().filter(|x| *x == "--tmpfs").count(), 1);
        let _ = std::fs::remove_dir_all(&d); let _ = std::fs::remove_dir_all(&rw);
    }

    use super::*;

    #[cfg(unix)]
    fn sandbox_or_unrun(name: &str) -> bool {
        match sandbox_available() {
            Ok(()) => true,
            Err(e) => {
                unrun(name, &e);
                false
            }
        }
    }
    #[cfg(unix)]
    fn sh(script: &str, dir: &TempDir) -> (bool, String) {
        let c = Confine { ro: vec![], rw: dir.path() };
        run_confined(Path::new("/bin/sh"), &["-c", script], dir.path(), Duration::from_secs(10), None, &c).unwrap()
    }

    #[cfg(unix)]
    #[test]
    fn confined_child_cannot_read_home_or_other_jobs_or_host_etc() {
        if !sandbox_or_unrun("confined_child_cannot_read_home") { return }
        let home = std::env::var("HOME").unwrap();
        let other = TempDir::new("other").unwrap();
        std::fs::write(other.path().join("secret"), "SECRET-OTHER-JOB").unwrap();
        let marker = Path::new(&home).join(".les-confine-marker");
        std::fs::write(&marker, "SECRET-HOME").unwrap();
        let d = TempDir::new("conf").unwrap();
        let (_, out) = sh(&format!("cat '{}' 2>&1; cat '{}/secret' 2>&1; cat /etc/passwd 2>&1; ls {home} 2>&1; cat /proc/1/environ 2>&1 | head -c 50", marker.display(), other.path().display()), &d);
        let _ = std::fs::remove_file(&marker);
        assert!(!out.contains("SECRET-HOME") && !out.contains("SECRET-OTHER-JOB") && !out.contains("root:"), "{out}");
        assert!(out.matches("No such file").count() >= 3, "{out}");
    }

    #[cfg(unix)]
    #[test]
    fn confined_child_can_write_only_its_job_directory() {
        if !sandbox_or_unrun("confined_child_can_write_only") { return }
        let d = TempDir::new("conf").unwrap();
        let outside = std::env::temp_dir().join(format!("les-escape-{}", std::process::id()));
        let _ = std::fs::remove_file(&outside);
        let (_, out) = sh(&format!("echo hi > ok.txt && echo inside-ok; echo x > '{}' 2>&1; echo x > /usr/les-x 2>&1; echo x > /etc/les-x 2>&1; echo x > $HOME/../escape 2>&1", outside.display()), &d);
        assert!(out.contains("inside-ok"), "{out}");
        assert!(d.path().join("ok.txt").is_file());
        assert!(!outside.exists(), "wrote outside the job dir");
        assert!(!Path::new("/usr/les-x").exists());
    }

    #[cfg(unix)]
    #[test]
    fn confined_child_has_no_network_even_to_host_loopback() {
        if !sandbox_or_unrun("confined_child_has_no_network") { return }
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let d = TempDir::new("conf").unwrap();
        // /bin/sh's /dev/tcp is a bashism; use a tiny python-free probe: the network namespace has only a down loopback and no routes
        let (_, out) = sh(&format!("cat /proc/net/dev | tail -n +3 | cut -d: -f1 | tr -d ' ' | tr '\n' ','; echo; (exec 3<>/dev/tcp/127.0.0.1/{port}) 2>&1 && echo CONNECTED || echo NOCONNECT"), &d);
        l.set_nonblocking(true).unwrap();
        assert!(l.accept().is_err(), "the host listener received a connection from the sandbox");
        assert!(!out.contains("CONNECTED
") || out.contains("NOCONNECT"), "{out}");
        let ifaces = out.lines().next().unwrap_or("");
        assert!(ifaces.split(',').filter(|s| !s.is_empty()).all(|i| i == "lo"), "only loopback may exist: {ifaces}");
    }

    #[cfg(unix)]
    #[test]
    fn confined_children_are_all_killed_at_the_deadline() {
        if !sandbox_or_unrun("confined_children_are_all_killed") { return }
        let d = TempDir::new("conf").unwrap();
        let c = Confine { ro: vec![], rw: d.path() };
        let tag = format!("les-sleep-{}", std::process::id());
        let script = format!("exec -a {tag} sleep 300 & sleep 300 & wait");
        let t = Instant::now();
        let r = run_confined(Path::new("/bin/sh"), &["-c", &script], d.path(), Duration::from_millis(600), None, &c);
        assert!(r.is_err() && t.elapsed() < Duration::from_secs(5), "{r:?}");
        std::thread::sleep(Duration::from_millis(300));
        let left = std::fs::read_dir("/proc").unwrap().flatten().filter(|e| std::fs::read_to_string(e.path().join("cmdline")).map(|c| c.contains(&tag)).unwrap_or(false)).count();
        assert_eq!(left, 0, "descendants survived the deadline");
    }

    #[cfg(unix)]
    #[test]
    fn confinement_refuses_to_expose_home_or_root() {
        let d = TempDir::new("conf").unwrap();
        let home = PathBuf::from(std::env::var("HOME").unwrap());
        for bad in [home.clone(), home.parent().unwrap().to_path_buf(), PathBuf::from("/")] {
            let c = Confine { ro: vec![bad.clone()], rw: d.path() };
            assert!(confine_args(&c, d.path(), &[]).is_err(), "{}", bad.display());
        }
    }

    #[cfg(unix)]
    /// The deadline must end grandchildren too: a surviving one keeps the pipes open and the call would block until it exits by itself.
    #[cfg(windows)]
    #[test]
    fn timeout_ends_the_whole_process_tree() {
        let d = TempDir::new("tree").unwrap(); let t = Instant::now();
        let r = run_bounded(&crate::deps::on_path("cmd").unwrap(), &["/C", "ping", "-n", "30", "127.0.0.1"], d.path(), Duration::from_millis(700));
        assert!(r.unwrap_err().contains("timed out"));
        assert!(t.elapsed() < Duration::from_secs(10), "a grandchild outlived the timeout: {:?}", t.elapsed());
    }

    /// Regression: from an installed package the default downloads folder is read-only and every UNO compile failed.
    #[test]
    fn arduino_downloads_always_go_to_the_job_folder() {
        let d = TempDir::new("dl").unwrap(); let env = child_env(d.path());
        let v: Vec<_> = env.iter().filter(|(k, _)| k == "ARDUINO_DIRECTORIES_DOWNLOADS").map(|(_, v)| PathBuf::from(v)).collect();
        assert_eq!(v, [d.path().join("downloads")]);
    }

    #[test]
    fn missing_sandbox_fails_closed_for_confined_jobs() {
        // run_confined must never fall through to an unconfined run: with the sandbox check failing it returns SANDBOX_UNAVAILABLE.
        // Simulated by asking for a path the allowlist refuses; the refusal happens before any process is spawned.
        let d = TempDir::new("conf").unwrap();
        let c = Confine { ro: vec![PathBuf::from("/")], rw: d.path() };
        let r = run_confined(Path::new("/bin/sh"), &["-c", "echo ran > ran.txt"], d.path(), Duration::from_secs(5), None, &c);
        if sandbox_available().is_ok() { assert!(r.is_err()); }
        assert!(!d.path().join("ran.txt").exists());
    }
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


#[cfg(test)]
mod policy_tests {
    use super::*;
    #[test]
    fn linux_never_offers_the_unsandboxed_switch() {
        if cfg!(target_os = "linux") { assert!(set_unsandboxed(true).is_err()); assert!(!unsandboxed_enabled()); }
        assert!(set_unsandboxed_compile(true, false).is_err(), "enabling needs explicit confirmation");
    }
}
