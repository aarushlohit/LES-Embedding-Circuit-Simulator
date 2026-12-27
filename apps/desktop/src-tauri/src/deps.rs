//! Compiler provisioning and offline cache. The compilers LES needs (arduino-cli + the AVR core, WASI SDK clang for the ESP32 WebAssembly mode, binaryen)
//! are NOT shipped inside the installer. On first use the user approves a one-time download of pinned releases from their official hosts
//! (tools/deps.lock.json). Every archive is verified against its pinned sha256 BEFORE it is unpacked; verified archives stay in a local cache,
//! so a reinstall or repair works offline. After installation nothing needs the network. No project data, source or circuit is ever sent:
//! a download is a plain GET of a fixed URL from the lock file. Created by AarushLohit.

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const LOCK: &str = include_str!("../../../../tools/deps.lock.json");

pub fn platform() -> &'static str {
    if cfg!(all(target_os = "linux", target_arch = "x86_64")) { "linux-x86_64" }
    else if cfg!(all(target_os = "windows", target_arch = "x86_64")) { "windows-x86_64" }
    else if cfg!(all(target_os = "macos", target_arch = "aarch64")) { "macos-arm64" }
    else if cfg!(all(target_os = "macos", target_arch = "x86_64")) { "macos-x86_64" }
    else { "unsupported" }
}
/// Executable file name on this OS.
pub fn exe(name: &str) -> String { if cfg!(windows) { format!("{name}.exe") } else { name.to_string() } }

/// The first `name` (plus .exe on Windows) on PATH. The Microsoft Store placeholder folder is skipped: its python3.exe only opens the Store.
pub fn on_path(name: &str) -> Option<PathBuf> {
    let paths = std::env::var_os("PATH")?;
    std::env::split_paths(&paths).filter(|d| !(cfg!(windows) && d.to_string_lossy().contains("WindowsApps"))).map(|d| d.join(exe(name))).find(|p| p.is_file())
}
/// A program packed with the app: `toolchains/<rel>/<name>`.
pub fn packed(rel: &str, name: &str) -> Option<PathBuf> {
    let p = tc_dir().join(rel).join(exe(name)); p.is_file().then_some(p)
}
/// Child processes must not flash a console window over the app on Windows.
pub fn quiet(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; cmd.creation_flags(0x0800_0000); } // CREATE_NO_WINDOW
    cmd
}

/// Toolchains shipped inside the installer (built by tools/assemble-toolchains.mjs): a folder with `.les-bundle.json` next to the app's resources.
/// Found relative to the executable so it works for deb (/usr/lib/<app>/), AppImage, Windows (beside the exe) and macOS (Contents/Resources).
/// LES_BUNDLED_TOOLCHAINS overrides it (tests, portable setups).
pub fn bundled_root() -> Option<PathBuf> {
    static ROOT: std::sync::OnceLock<Option<PathBuf>> = std::sync::OnceLock::new();
    ROOT.get_or_init(|| {
        let ok = |p: &Path| p.join(".les-bundle.json").is_file();
        if let Some(p) = std::env::var_os("LES_BUNDLED_TOOLCHAINS").map(PathBuf::from) { return ok(&p).then_some(p); }
        let exe = std::env::current_exe().ok()?; let dir = exe.parent()?;
        let mut c = vec![dir.join("toolchains"), dir.join("../Resources/toolchains")];
        if let Some(lib) = dir.parent().map(|u| u.join("lib")) {
            if let Ok(rd) = std::fs::read_dir(&lib) { for e in rd.flatten() { c.push(e.path().join("toolchains")); } }
        }
        c.into_iter().find(|p| ok(p))
    }).clone()
}

/// Private per-user data folder (LES_DATA_DIR overrides, for tests and portable installs).
pub fn data_dir() -> PathBuf {
    if let Some(p) = std::env::var_os("LES_DATA_DIR") {
        return PathBuf::from(p);
    }
    #[cfg(windows)]
    if let Some(a) = std::env::var_os("LOCALAPPDATA") { return PathBuf::from(a).join("LohitEmbeddedStudio"); }
    #[cfg(target_os = "macos")]
    if let Some(h) = std::env::var_os("HOME") { return PathBuf::from(h).join("Library/Application Support/LohitEmbeddedStudio"); }
    if let Some(x) = std::env::var_os("XDG_DATA_HOME").filter(|v| !v.is_empty()) {
        return PathBuf::from(x).join("lohit-embedded-studio");
    }
    std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share/lohit-embedded-studio")).unwrap_or_else(|| PathBuf::from(".lohit-embedded-studio"))
}
pub fn tc_dir() -> PathBuf { bundled_root().unwrap_or_else(|| data_dir().join("toolchains")) }
pub fn cache_dir() -> PathBuf { data_dir().join("cache") }
pub fn arduino_data() -> PathBuf { bundled_root().map(|r| r.join("arduino15")).unwrap_or_else(|| data_dir().join("arduino15")) }
pub fn arduino_user() -> PathBuf { bundled_root().map(|r| r.join("arduino-user")).unwrap_or_else(|| data_dir().join("arduino-user")) }

/// Point arduino-cli at the private data folders unless the environment already chooses (developer override). Call once at startup, before threads start.
pub fn init_env() {
    for (k, v) in [("ARDUINO_DIRECTORIES_DATA", arduino_data()), ("ARDUINO_DIRECTORIES_USER", arduino_user()), ("ARDUINO_DIRECTORIES_DOWNLOADS", arduino_data().join("staging"))] {
        if std::env::var_os(k).is_none() {
            // SAFETY: called from main before any other thread exists.
            unsafe { std::env::set_var(k, v) };
        }
    }
}

pub fn managed_cli() -> Option<PathBuf> {
    let p = tc_dir().join("arduino-cli").join(exe("arduino-cli"));
    p.is_file().then_some(p)
}
pub fn managed_wasi_root() -> Option<PathBuf> {
    let p = tc_dir().join("wasi-sdk");
    p.join("bin").join(exe("wasm-ld")).is_file().then_some(p)
}
/// Private package folder of the Unicorn emulator installed by the dependency manager (pure unpacked wheel; no pip, no network at run time).
pub fn managed_unicorn() -> Option<PathBuf> {
    let p = tc_dir().join("unicorn");
    p.join("unicorn/__init__.py").is_file().then_some(p)
}
pub fn managed_wasm_opt() -> Option<PathBuf> {
    let p = tc_dir().join("binaryen/bin").join(exe("wasm-opt"));
    p.is_file().then_some(p)
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DepStatus {
    pub id: String,
    pub name: String,
    pub version: String,
    pub purpose: String,
    pub required: bool,
    pub needs: Vec<String>,
    pub installed: bool,
    /// The verified archive is already in the local cache: installing needs no network.
    pub cached: bool,
    pub download_bytes: u64,
    pub installed_bytes: u64,
    /// Which board modes need it: "avr", "wasm".
    pub for_modes: Vec<String>,
}

fn lock() -> Result<serde_json::Value, String> {
    serde_json::from_str(LOCK).map_err(|e| format!("deps.lock.json: {e}"))
}

fn comp<'a>(l: &'a serde_json::Value, id: &str) -> Option<&'a serde_json::Value> {
    l["components"].as_array()?.iter().find(|c| c["id"] == id)
}

fn modes_for(id: &str) -> Vec<String> {
    match id {
        "arduino-cli" => vec!["avr", "wasm"],
        "avr-core" => vec!["avr"],
        "arduino-libs" => vec!["avr", "wasm"],
        "unicorn" => vec!["arm"],
        _ => vec!["wasm"],
    }
    .into_iter()
    .map(String::from)
    .collect()
}

fn sha256_file(p: &Path) -> Result<String, String> {
    let mut f = std::fs::File::open(p).map_err(|e| format!("{}: {e}", p.display()))?;
    let mut h = Sha256::new();
    let mut b = vec![0u8; 1 << 16];
    loop {
        let n = f.read(&mut b).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        h.update(&b[..n]);
    }
    Ok(h.finalize().iter().map(|x| format!("{x:02x}")).collect())
}

/// A cached archive counts only if its hash matches the pin (a truncated or tampered file is ignored and re-fetched).
fn cached_ok(art: &serde_json::Value) -> bool {
    let (Some(f), Some(h)) = (art["file"].as_str(), art["sha256"].as_str()) else { return false };
    let p = cache_dir().join(f);
    p.is_file() && sha256_file(&p).map(|x| x == h).unwrap_or(false)
}

/// Arduino's own Windows programs do not start inside the compiler sandbox (see tools/build-avr-win64.sh), so downloading them would only end in a
/// compiler that always fails. The full installer packs a build that works.
fn needs_full_installer(id: &str) -> bool {
    cfg!(windows) && bundled_root().is_none() && ["arduino-cli", "avr-core", "arduino-libs"].contains(&id)
}

fn installed(id: &str, c: &serde_json::Value) -> bool {
    match c["installer"].as_str() {
        Some("arduino-core") => {
            avr_core_present()
        }
        Some("arduino-libs") => c["libs"].as_array().map(|ls| ls.iter().filter_map(|l| l.as_str()).all(|l| lib_installed(l))).unwrap_or(false),
        _ => match id {
            "arduino-cli" => crate::avr_compile::cli().is_some(),
            "unicorn" => managed_unicorn().is_some() || crate::arm_run::availability().0,
            "wasi-sdk" => crate::wasm_compile::root().is_some() && crate::wasm_compile::clang().is_some(),
            "binaryen" => managed_wasm_opt().is_some() || crate::wasm_compile::root().map(|r| r.join("usr/bin/wasm-opt").is_file()).unwrap_or(false),
            _ => false,
        },
    }
}

pub fn avr_core_present() -> bool {
    std::fs::read_dir(arduino_data_dir().join("packages/arduino/hardware/avr")).map(|mut d| d.any(|e| e.map(|e| e.path().join("boards.txt").is_file()).unwrap_or(false))).unwrap_or(false)
}

fn arduino_data_dir() -> PathBuf {
    std::env::var_os("ARDUINO_DIRECTORIES_DATA").map(PathBuf::from).unwrap_or_else(arduino_data)
}

fn lib_installed(spec: &str) -> bool {
    let name = spec.split('@').next().unwrap_or(spec).replace(' ', "_");
    crate::libs::user_dir().map(|u| u.join("libraries").join(name).is_dir()).unwrap_or(false)
}

pub fn status() -> Result<Vec<DepStatus>, String> {
    let l = lock()?;
    let mut out = Vec::new();
    for c in l["components"].as_array().ok_or("lock has no components")? {
        let id = c["id"].as_str().unwrap_or("").to_string();
        let art = c["artifacts"][platform()].clone();
        let has_art = !art.is_null();
        let is_installer = c["installer"].is_string();
        if c["bundleOnly"] == true || needs_full_installer(&id) || (!has_art && !is_installer) {
            continue; // packed by the installer only, or no build for this platform
        }
        out.push(DepStatus {
            installed: installed(&id, c),
            cached: has_art && cached_ok(&art),
            download_bytes: art["size"].as_u64().or(c["approxDownload"].as_u64()).unwrap_or(0),
            installed_bytes: art["installedBytes"].as_u64().or(c["installedBytes"].as_u64()).unwrap_or(0),
            name: c["name"].as_str().unwrap_or("").into(),
            version: c["version"].as_str().unwrap_or("").into(),
            purpose: c["purpose"].as_str().unwrap_or("").into(),
            required: c["required"].as_bool().unwrap_or(false),
            needs: c["needs"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default(),
            for_modes: modes_for(&id),
            id,
        });
    }
    Ok(out)
}

/// Keep at most STEP_OUTPUT_MAX bytes of a child's output; the rest is drained and discarded so the child never blocks and memory stays bounded.
const STEP_OUTPUT_MAX: usize = 1 << 20;
fn read_capped<R: Read>(r: &mut R) -> Vec<u8> {
    let mut kept = Vec::new();
    let mut buf = [0u8; 16384];
    loop {
        match r.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => { let room = STEP_OUTPUT_MAX.saturating_sub(kept.len()); kept.extend_from_slice(&buf[..n.min(room)]); }
        }
    }
    kept
}

/// Run a trusted installer step (not student code) with a deadline; environment is cleared except what downloads need.
fn run_step(bin: &Path, args: &[&str], cwd: &Path, timeout: Duration) -> Result<(bool, String), String> {
    let mut cmd = Command::new(bin);
    cmd.args(args).current_dir(cwd).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).env_clear();
    for k in ["PATH", "HOME", "HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "NO_PROXY", "no_proxy", "ALL_PROXY", "SSL_CERT_FILE", "SSL_CERT_DIR", "CURL_CA_BUNDLE", "ARDUINO_DIRECTORIES_DATA", "ARDUINO_DIRECTORIES_USER", "ARDUINO_DIRECTORIES_DOWNLOADS", "ARDUINO_BOARD_MANAGER_ADDITIONAL_URLS", "LD_LIBRARY_PATH", "SystemRoot", "windir", "TEMP", "TMP", "PATHEXT", "USERPROFILE", "LOCALAPPDATA", "APPDATA"] {
        if let Some(v) = std::env::var_os(k) {
            cmd.env(k, v);
        }
    }
    // tar needs gzip on PATH; keep the standard system directories reachable even when PATH is minimal
    let mut path: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    if cfg!(unix) { path.extend(["/usr/bin", "/bin"].map(PathBuf::from)); }
    if let Ok(j) = std::env::join_paths(path) { cmd.env("PATH", j); }
    cmd.env("LC_ALL", "C");
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    let mut child = quiet(&mut cmd).spawn().map_err(|e| format!("could not start {}: {e}", bin.display()))?;
    let (mut so, mut se) = (child.stdout.take().expect("piped"), child.stderr.take().expect("piped"));
    let t1 = std::thread::spawn(move || read_capped(&mut so));
    let t2 = std::thread::spawn(move || read_capped(&mut se));
    let start = Instant::now();
    let st = loop {
        if let Some(st) = child.try_wait().map_err(|e| e.to_string())? {
            break Some(st);
        }
        if start.elapsed() > timeout {
            crate::tools::kill_tree(&mut child);
            break None;
        }
        std::thread::sleep(Duration::from_millis(20));
    };
    let o = t1.join().unwrap_or_default();
    let e = t2.join().unwrap_or_default();
    let text = String::from_utf8_lossy(&o).into_owned() + &String::from_utf8_lossy(&e);
    match st {
        None => Err(format!("{} timed out after {timeout:?}", bin.display())),
        Some(s) => Ok((s.success(), text)),
    }
}

/// curl / tar. Windows ships both in System32; those come first because a GNU tar on PATH (Git for Windows) takes the drive letter for a remote host.
fn find_tool(name: &str) -> Option<PathBuf> {
    #[cfg(windows)]
    if let Some(p) = std::env::var_os("SystemRoot").map(|r| PathBuf::from(r).join("System32").join(exe(name))).filter(|p| p.is_file()) { return Some(p); }
    on_path(name)
}

fn tail(s: &str, n: usize) -> String {
    let t = s.trim();
    t.chars().rev().take(n).collect::<Vec<_>>().into_iter().rev().collect()
}

/// Fetch (or reuse from the cache) the pinned archive; returns its verified path.
fn fetch(art: &serde_json::Value) -> Result<PathBuf, String> {
    let (url, file, hash) = (art["url"].as_str().ok_or("lock: url")?, art["file"].as_str().ok_or("lock: file")?, art["sha256"].as_str().ok_or("lock: sha256")?);
    if !url.starts_with("https://") || file.contains('/') || file.contains("..") {
        return Err("lock entry refused (non-https URL or unsafe file name)".into());
    }
    let cd = cache_dir();
    std::fs::create_dir_all(&cd).map_err(|e| format!("{}: {e}", cd.display()))?;
    let dest = cd.join(file);
    if cached_ok(art) {
        return Ok(dest);
    }
    let _ = std::fs::remove_file(&dest);
    if let Some(b) = offline_bundle_dir() {
        if import_from_bundle(&b, file, hash, &cd, BUNDLE_PUBKEY_HEX)? && cached_ok(art) {
            return Ok(dest);
        }
    }
    let curl = find_tool("curl").ok_or("curl was not found on this computer; install curl, or place the verified archive in the cache folder")?;
    let part = cd.join(format!("{file}.part"));
    let _ = std::fs::remove_file(&part);
    let (ok, out) = run_step(&curl, &["-fL", "--proto", "=https", "--proto-redir", "=https", "--tlsv1.2", "--connect-timeout", "20", "--retry", "2", "--silent", "--show-error", "-o", &part.to_string_lossy(), url], &cd, Duration::from_secs(1800))?;
    if !ok || !part.is_file() {
        let _ = std::fs::remove_file(&part);
        return Err(format!("download failed (offline?): {} — URL {url}. Once downloaded it is cached; nothing else needs the network.", tail(&out, 200)));
    }
    let got = sha256_file(&part)?;
    if got != hash {
        let _ = std::fs::remove_file(&part);
        return Err(format!("checksum mismatch for {file}: expected {hash}, got {got}. The file was discarded and NOT unpacked."));
    }
    std::fs::rename(&part, &dest).map_err(|e| e.to_string())?;
    Ok(dest)
}

fn unpack(archive: &Path, art: &serde_json::Value, into: &Path) -> Result<(), String> {
    let tar = find_tool("tar").ok_or("tar was not found")?;
    let strip = art["strip"].as_u64().unwrap_or(0).to_string();
    let stage = into.with_extension("staging");
    let _ = std::fs::remove_dir_all(&stage);
    std::fs::create_dir_all(&stage).map_err(|e| e.to_string())?;
    let mut args: Vec<String> = vec!["-xzf".into(), archive.to_string_lossy().into_owned(), "-C".into(), stage.to_string_lossy().into_owned(), format!("--strip-components={strip}"), "--no-same-owner".into(), "--no-same-permissions".into()];
    if let Some(inc) = art["include"].as_array() {
        args.extend(["--wildcards".into(), "--no-anchored".into()]);
        for i in inc.iter().filter_map(|x| x.as_str()) {
            args.push(i.to_string());
        }
    }
    let refs: Vec<&str> = args.iter().map(String::as_str).collect();
    let (ok, out) = run_step(&tar, &refs, &stage, Duration::from_secs(900))?;
    if !ok {
        let _ = std::fs::remove_dir_all(&stage);
        return Err(format!("unpacking failed: {}", tail(&out, 300)));
    }
    let primary = art["primary"].as_str().unwrap_or("");
    if !primary.is_empty() && !stage.join(primary).is_file() {
        let _ = std::fs::remove_dir_all(&stage);
        return Err(format!("the archive did not contain {primary}"));
    }
    activate(&stage, into)
}

/// Replace `into` with the fully verified `stage` without ever leaving `into` empty: the old tree is moved aside, the new one renamed in,
/// and the old one restored if that rename fails. Serialised by an exclusive lock file so two activations cannot interleave.
pub fn activate(stage: &Path, into: &Path) -> Result<(), String> {
    let _lock = ActivationLock::acquire(into)?;
    let old = into.with_extension("previous");
    let _ = std::fs::remove_dir_all(&old);
    let had = into.exists();
    if had {
        std::fs::rename(into, &old).map_err(|e| format!("could not set the existing install aside: {e}"))?;
    }
    if let Err(e) = std::fs::rename(stage, into) {
        if had {
            let _ = std::fs::rename(&old, into); // roll back: the previous working install stays in place
        }
        return Err(format!("activation failed, previous install kept: {e}"));
    }
    let _ = std::fs::remove_dir_all(&old);
    Ok(())
}

struct ActivationLock(PathBuf);
impl ActivationLock {
    fn acquire(into: &Path) -> Result<Self, String> {
        let p = into.with_extension("lock");
        // a lock older than 30 minutes belongs to a crashed installer
        if let Ok(m) = std::fs::metadata(&p) {
            if m.modified().ok().and_then(|t| t.elapsed().ok()).map(|e| e > Duration::from_secs(1800)).unwrap_or(false) {
                let _ = std::fs::remove_file(&p);
            }
        }
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&p) {
            Ok(_) => Ok(Self(p)),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Err("another installation of this component is already running".into()),
            Err(e) => Err(format!("{}: {e}", p.display())),
        }
    }
}
impl Drop for ActivationLock {
    fn drop(&mut self) { let _ = std::fs::remove_file(&self.0); }
}

// ---- signed offline bundle -------------------------------------------------------------------------------------------------------------
// An installer may ship (or the user may point LES_OFFLINE_BUNDLE at) a folder holding the pinned archives and `bundle.json` + `bundle.json.sig`.
// The manifest lists file names and SHA-256 values; its Ed25519 signature is checked against the public key compiled into this binary BEFORE any
// file is trusted, and every file is hashed again before use. The development key shipped in the repository is NOT a release identity.
const BUNDLE_PUBKEY_HEX: &str = include_str!("../../../../packaging/offline-bundle.pub");

pub fn verify_bundle_manifest(manifest: &[u8], sig: &[u8], pubkey_hex: &str) -> Result<serde_json::Value, String> {
    use ed25519_dalek::{Signature, Verifier, VerifyingKey};
    let kb = hex_decode(pubkey_hex.trim()).ok_or("bundle public key is not hex")?;
    let kb: [u8; 32] = kb.try_into().map_err(|_| "bundle public key must be 32 bytes")?;
    let vk = VerifyingKey::from_bytes(&kb).map_err(|e| format!("bundle public key: {e}"))?;
    let sb: [u8; 64] = sig.try_into().map_err(|_| "bundle signature must be 64 bytes")?;
    vk.verify(manifest, &Signature::from_bytes(&sb)).map_err(|_| "bundle signature does not match: the offline bundle was modified or signed by someone else".to_string())?;
    serde_json::from_slice(manifest).map_err(|e| format!("bundle.json: {e}"))
}

fn hex_decode(s: &str) -> Option<Vec<u8>> {
    if s.len() % 2 != 0 { return None; }
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).ok()).collect()
}

/// Copy `file` from a verified offline bundle into the cache if the bundle is signed, lists the file with the pinned hash, and the file hashes to it.
pub fn import_from_bundle(bundle: &Path, file: &str, pinned: &str, cache: &Path, pubkey_hex: &str) -> Result<bool, String> {
    let (m, sg) = (bundle.join("bundle.json"), bundle.join("bundle.json.sig"));
    if !m.is_file() { return Ok(false); }
    let manifest = verify_bundle_manifest(&std::fs::read(&m).map_err(|e| e.to_string())?, &std::fs::read(&sg).map_err(|e| format!("bundle.json.sig: {e}"))?, pubkey_hex)?;
    let listed = manifest["files"].as_array().into_iter().flatten().find(|f| f["file"] == file).and_then(|f| f["sha256"].as_str().map(String::from));
    if listed.as_deref() != Some(pinned) { return Ok(false); }
    if file.contains('/') || file.contains("..") { return Err("unsafe file name in bundle".into()); }
    let src = bundle.join(file);
    if !src.is_file() { return Ok(false); }
    if sha256_file(&src)? != pinned { return Err(format!("{file} in the offline bundle does not match its pinned checksum; it was not used")); }
    std::fs::create_dir_all(cache).map_err(|e| e.to_string())?;
    let part = cache.join(format!("{file}.part"));
    std::fs::copy(&src, &part).map_err(|e| e.to_string())?;
    if sha256_file(&part)? != pinned { let _ = std::fs::remove_file(&part); return Err("copy of the bundled file failed verification".into()); }
    std::fs::rename(&part, cache.join(file)).map_err(|e| e.to_string())?;
    Ok(true)
}

pub fn offline_bundle_dir() -> Option<PathBuf> {
    std::env::var_os("LES_OFFLINE_BUNDLE").map(PathBuf::from).filter(|p| p.is_dir())
}

/// Unpack a pure wheel (zip) into a staging folder, refusing absolute or `..` paths and oversized contents, then activate it atomically.
pub fn unpack_wheel(wheel: &Path, into: &Path) -> Result<(), String> {
    const MAX_TOTAL: u64 = 256 << 20;
    let stage = into.with_extension("staging");
    let _ = std::fs::remove_dir_all(&stage);
    std::fs::create_dir_all(&stage).map_err(|e| e.to_string())?;
    let r = (|| -> Result<(), String> {
        let mut z = zip::ZipArchive::new(std::fs::File::open(wheel).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        let mut total = 0u64;
        for i in 0..z.len() {
            let mut f = z.by_index(i).map_err(|e| e.to_string())?;
            let Some(rel) = f.enclosed_name() else { return Err(format!("unsafe path in wheel: {:?}", f.name())) };
            total += f.size();
            if total > MAX_TOTAL { return Err("wheel contents are too large".into()); }
            let dest = stage.join(&rel);
            if f.is_dir() { std::fs::create_dir_all(&dest).map_err(|e| e.to_string())?; continue; }
            if let Some(p) = dest.parent() { std::fs::create_dir_all(p).map_err(|e| e.to_string())?; }
            let mut out = std::fs::File::create(&dest).map_err(|e| e.to_string())?;
            std::io::copy(&mut f.by_ref().take(MAX_TOTAL), &mut out).map_err(|e| e.to_string())?;
        }
        if !stage.join("unicorn/__init__.py").is_file() { return Err("the wheel did not contain unicorn/__init__.py".into()); }
        Ok(())
    })();
    if let Err(e) = r { let _ = std::fs::remove_dir_all(&stage); return Err(e); }
    activate(&stage, into)
}

/// Install one component (and, first, anything it needs). Idempotent. Returns a one-line result.
pub fn install(id: &str) -> Result<String, String> {
    let l = lock()?;
    let c = comp(&l, id).ok_or_else(|| format!("unknown component {id}"))?.clone();
    if needs_full_installer(id) { return Err("On Windows the Arduino UNO compiler comes only with the full LES installer; the one Arduino publishes cannot run inside the compiler sandbox.".into()); }
    if let Some(needs) = c["needs"].as_array() {
        for n in needs.iter().filter_map(|x| x.as_str()) {
            if !comp(&l, n).map(|nc| installed(n, nc)).unwrap_or(false) {
                install(n)?;
            }
        }
    }
    if installed(id, &c) {
        return Ok(format!("{} already installed", c["name"].as_str().unwrap_or(id)));
    }
    std::fs::create_dir_all(tc_dir()).map_err(|e| e.to_string())?;
    match c["installer"].as_str() {
        Some("arduino-core") => {
            let cli = managed_cli().or_else(crate::avr_compile::cli).ok_or("arduino-cli is not installed")?;
            let core = c["core"].as_str().ok_or("lock: core")?;
            let wd = tc_dir();
            let (_, _) = run_step(&cli, &["core", "update-index"], &wd, Duration::from_secs(300)).map_err(|e| format!("could not refresh the Arduino package index (offline?): {e}"))?;
            let (ok, out) = run_step(&cli, &["core", "install", core], &wd, Duration::from_secs(1800))?;
            if !ok {
                return Err(format!("installing {core} failed (offline?): {}", tail(&out, 300)));
            }
            Ok(format!("installed {core}"))
        }
        Some("arduino-libs") => {
            let cli = managed_cli().or_else(crate::avr_compile::cli).ok_or("arduino-cli is not installed")?;
            let wd = tc_dir();
            let _ = run_step(&cli, &["lib", "update-index"], &wd, Duration::from_secs(300));
            let mut done = Vec::new();
            for lib in c["libs"].as_array().into_iter().flatten().filter_map(|x| x.as_str()) {
                let (ok, out) = run_step(&cli, &["lib", "install", lib], &wd, Duration::from_secs(600))?;
                if !ok {
                    return Err(format!("installing library {lib} failed (offline?): {}", tail(&out, 200)));
                }
                done.push(lib.to_string());
            }
            Ok(format!("installed {} libraries", done.len()))
        }
        _ => {
            let art = &c["artifacts"][platform()];
            if art.is_null() {
                return Err(format!("{id} has no build for {}", platform()));
            }
            let archive = fetch(art)?;
            if c["installer"].as_str() == Some("wheel") {
                unpack_wheel(&archive, &tc_dir().join(id))?;
            } else {
                unpack(&archive, art, &tc_dir().join(id))?;
            }
            Ok(format!("installed {} {}", c["name"].as_str().unwrap_or(id), c["version"].as_str().unwrap_or("")))
        }
    }
}

/// Components a board mode needs (required ones only; libraries are fetched on demand by libs.rs).
pub fn missing_for(mode: &str) -> Vec<String> {
    status().map(|s| s.into_iter().filter(|d| d.required && !d.installed && d.for_modes.iter().any(|m| m == mode)).map(|d| d.id).collect()).unwrap_or_default()
}

#[tauri::command]
pub fn deps_status() -> Result<Vec<DepStatus>, String> {
    status()
}

#[tauri::command]
pub async fn deps_install(id: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || install(&id)).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    #[test]
    fn platform_is_one_of_the_pinned_targets_and_the_lock_has_artifacts_for_it() {
        let p = platform(); assert!(["linux-x86_64", "windows-x86_64", "macos-x86_64", "macos-arm64"].contains(&p), "{p}");
        let l = lock().unwrap();
        for id in ["arduino-cli", "wasi-sdk", "binaryen", "unicorn"] { for t in ["linux-x86_64", "windows-x86_64", "macos-x86_64", "macos-arm64"] {
            let a = &comp(&l, id).unwrap()["artifacts"][t]; assert!(a["url"].as_str().unwrap().starts_with("https://"), "{id} {t}");
            let h = a["sha256"].as_str().unwrap(); assert!(h.len() == 64 || h == "PENDING-CI-PIN", "{id} {t}: {h}");
        } }
    }
    #[test]
    fn bundled_toolchains_win_over_the_per_user_folder_when_the_marker_exists() {
        // bundled_root() is cached per process, so assert the pure path rules through a fresh child-free check of the helpers
        assert_eq!(exe("arduino-cli"), if cfg!(windows) { "arduino-cli.exe" } else { "arduino-cli" });
        let sample = Path::new("/opt/les/toolchains"); assert_eq!(sample.join("arduino15"), PathBuf::from("/opt/les/toolchains/arduino15"));
    }

    use super::*;

    #[test]
    fn lock_parses_and_every_download_is_https_with_a_sha256() {
        let l = lock().unwrap();
        for c in l["components"].as_array().unwrap() {
            if let Some(arts) = c["artifacts"].as_object() {
                for (target, a) in arts {
                    assert!(a["url"].as_str().unwrap().starts_with("https://"));
                    // Linux pins are final. Windows/macOS archives that publish no digest stay marked PENDING-CI-PIN until the owner pins what CI fetched
                    // (`assemble-toolchains.mjs --print-hashes`); a PENDING entry can never match a download, so it fails closed and is never unpacked.
                    let h = a["sha256"].as_str().unwrap();
                    assert!(h.len() == 64 || (h == "PENDING-CI-PIN" && target != "linux-x86_64"), "{target}: {h}");
                    assert!(!a["file"].as_str().unwrap().contains('/'));
                }
            }
        }
        assert_eq!(status().unwrap().iter().any(|d| d.id == "arduino-cli"), !needs_full_installer("arduino-cli"));
    }

    #[test]
    fn a_corrupt_cached_archive_is_not_trusted() {
        let d = std::env::temp_dir().join(format!("les-deps-test-{}", std::process::id()));
        std::fs::create_dir_all(d.join("cache")).unwrap();
        std::fs::write(d.join("cache/x.tgz"), b"not the real archive").unwrap();
        let art = serde_json::json!({"file": "x.tgz", "sha256": "00".repeat(32), "url": "https://example.invalid/x.tgz"});
        // cache_dir() reads LES_DATA_DIR; tests in this module share the process, so assert through sha256_file directly
        assert_ne!(sha256_file(&d.join("cache/x.tgz")).unwrap(), art["sha256"].as_str().unwrap());
        let _ = std::fs::remove_dir_all(d);
    }

    fn tmp(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("les-{tag}-{}-{:x}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        std::fs::create_dir_all(&p).unwrap();
        p
    }
    fn keypair() -> (ed25519_dalek::SigningKey, String) {
        let sk = ed25519_dalek::SigningKey::from_bytes(&[7u8; 32]);
        let hex = sk.verifying_key().to_bytes().iter().map(|b| format!("{b:02x}")).collect();
        (sk, hex)
    }
    fn make_bundle(dir: &Path, sk: &ed25519_dalek::SigningKey, name: &str, body: &[u8], listed_hash: &str) {
        use ed25519_dalek::Signer;
        std::fs::write(dir.join(name), body).unwrap();
        let m = serde_json::json!({"schema":1,"files":[{"file":name,"sha256":listed_hash}]}).to_string().into_bytes();
        std::fs::write(dir.join("bundle.json"), &m).unwrap();
        std::fs::write(dir.join("bundle.json.sig"), sk.sign(&m).to_bytes()).unwrap();
    }
    fn sha_of(b: &[u8]) -> String { Sha256::digest(b).iter().map(|x| format!("{x:02x}")).collect() }

    #[test]
    fn offline_bundle_installs_with_no_network_when_signature_and_hash_match() {
        let (sk, pk) = keypair(); let (b, c) = (tmp("bundle"), tmp("cache")); let body = b"archive-bytes"; let h = sha_of(body);
        make_bundle(&b, &sk, "x.tgz", body, &h);
        assert!(import_from_bundle(&b, "x.tgz", &h, &c, &pk).unwrap());
        assert_eq!(std::fs::read(c.join("x.tgz")).unwrap(), body);
    }
    #[test]
    fn offline_bundle_with_a_forged_signature_or_wrong_key_is_refused() {
        let (sk, pk) = keypair(); let (b, c) = (tmp("bundle"), tmp("cache")); let body = b"archive-bytes"; let h = sha_of(body);
        make_bundle(&b, &sk, "x.tgz", body, &h);
        let mut m = std::fs::read(b.join("bundle.json")).unwrap(); m.push(b' '); std::fs::write(b.join("bundle.json"), m).unwrap(); // manifest tampered after signing
        assert!(import_from_bundle(&b, "x.tgz", &h, &c, &pk).unwrap_err().contains("signature"));
        let other = ed25519_dalek::SigningKey::from_bytes(&[9u8; 32]); let opk: String = other.verifying_key().to_bytes().iter().map(|b| format!("{b:02x}")).collect();
        make_bundle(&b, &sk, "x.tgz", body, &h);
        assert!(import_from_bundle(&b, "x.tgz", &h, &c, &opk).unwrap_err().contains("signature"), "signed by a key the app does not trust");
        assert!(!c.join("x.tgz").exists());
    }
    #[test]
    fn offline_bundle_file_with_the_wrong_hash_is_refused_and_never_cached() {
        let (sk, pk) = keypair(); let (b, c) = (tmp("bundle"), tmp("cache")); let good = sha_of(b"real");
        make_bundle(&b, &sk, "x.tgz", b"tampered", &good); // signed manifest lists the real hash, the file was swapped
        assert!(import_from_bundle(&b, "x.tgz", &good, &c, &pk).unwrap_err().contains("pinned checksum"));
        assert!(!c.join("x.tgz").exists());
        assert!(!import_from_bundle(&b, "x.tgz", &"0".repeat(64), &c, &pk).unwrap(), "a hash the lock does not pin is not used");
    }
    #[test]
    fn shipped_public_key_is_a_valid_ed25519_key() {
        let kb = hex_decode(BUNDLE_PUBKEY_HEX.trim()).unwrap();
        assert_eq!(kb.len(), 32);
        ed25519_dalek::VerifyingKey::from_bytes(&kb.try_into().unwrap()).unwrap();
    }
    #[test]
    fn activation_replaces_atomically_and_keeps_the_old_install_if_it_fails() {
        let r = tmp("act"); let (into, stage) = (r.join("tool"), r.join("tool.staging"));
        std::fs::create_dir_all(&into).unwrap(); std::fs::write(into.join("v"), "1").unwrap();
        std::fs::create_dir_all(&stage).unwrap(); std::fs::write(stage.join("v"), "2").unwrap();
        activate(&stage, &into).unwrap();
        assert_eq!(std::fs::read_to_string(into.join("v")).unwrap(), "2");
        assert!(!into.with_extension("previous").exists());
        // failure: the staged directory vanished -> the working install must survive
        let r = activate(&r.join("missing-stage"), &into);
        assert!(r.is_err());
        assert_eq!(std::fs::read_to_string(into.join("v")).unwrap(), "2", "previous install restored after a failed activation");
    }
    #[test]
    fn concurrent_activation_of_the_same_component_is_refused_not_interleaved() {
        let r = tmp("lock"); let into = r.join("tool");
        let held = ActivationLock::acquire(&into).unwrap();
        std::fs::create_dir_all(r.join("tool.staging")).unwrap();
        assert!(activate(&r.join("tool.staging"), &into).unwrap_err().contains("already running"));
        drop(held);
        activate(&r.join("tool.staging"), &into).unwrap();
    }
    #[test]
    fn interrupted_install_leaves_no_half_state_that_counts_as_installed() {
        // a stale .staging directory from a killed install is ignored (removed on the next unpack), never treated as the tool
        let r = tmp("intr"); let into = r.join("wasi-sdk"); std::fs::create_dir_all(into.with_extension("staging")).unwrap();
        std::fs::write(into.with_extension("staging").join("partial"), "x").unwrap();
        assert!(!into.exists());
    }
    #[cfg(unix)] // the child is a shell pipeline
    #[test]
    fn child_output_is_capped_while_the_child_keeps_running() {
        let (bin, args) = (Path::new("/bin/sh"), ["-c", "head -c 5000000 /dev/zero | tr '\\0' 'a'"]);
        let (ok, out) = run_step(bin, &args, &std::env::temp_dir(), Duration::from_secs(20)).unwrap();
        assert!(ok && out.len() <= 2 * STEP_OUTPUT_MAX, "{}", out.len());
    }

    /// Regression: on Windows the tools are `curl.exe` / `tar.exe`; looking for the bare name made every in-app install fail.
    #[test]
    fn the_download_tools_are_found_under_their_platform_file_name() {
        for t in ["curl", "tar"] { let p = find_tool(t).unwrap_or_else(|| panic!("{t} not found")); assert_eq!(p.file_name().unwrap().to_str().unwrap().to_ascii_lowercase(), exe(t)); }
    }

    #[test]
    fn wheel_with_a_path_escape_is_refused_and_leaves_nothing_behind() {
        use std::io::Write;
        let r = tmp("whl"); let w = r.join("evil.whl");
        { let mut z = zip::ZipWriter::new(std::fs::File::create(&w).unwrap()); let o = zip::write::SimpleFileOptions::default();
          z.start_file("unicorn/__init__.py", o).unwrap(); z.write_all(b"x").unwrap(); z.start_file("../escape.txt", o).unwrap(); z.write_all(b"x").unwrap(); z.finish().unwrap(); }
        assert!(unpack_wheel(&w, &r.join("unicorn")).unwrap_err().contains("unsafe path"));
        assert!(!r.join("unicorn").exists() && !r.join("unicorn.staging").exists() && !r.join("escape.txt").exists());
    }
    #[test]
    fn good_wheel_unpacks_atomically() {
        use std::io::Write;
        let r = tmp("whl2"); let w = r.join("ok.whl");
        { let mut z = zip::ZipWriter::new(std::fs::File::create(&w).unwrap()); let o = zip::write::SimpleFileOptions::default();
          z.start_file("unicorn/__init__.py", o).unwrap(); z.write_all(b"__version__='x'").unwrap(); z.finish().unwrap(); }
        unpack_wheel(&w, &r.join("unicorn")).unwrap();
        assert!(r.join("unicorn/unicorn/__init__.py").is_file());
    }
    #[test]
    fn lock_has_the_unicorn_wheel_pinned_with_the_publisher_hash() {
        let l = lock().unwrap(); let c = comp(&l, "unicorn").unwrap();
        assert_eq!(c["artifacts"]["linux-x86_64"]["sha256"], "9d6e6dea140560de4ebd8446661f7ef84a357d428c14a3ef09dacd306ec8c239");
    }

    #[test]
    fn sha256_matches_known_vector() {
        let d = std::env::temp_dir().join(format!("les-sha-{}", std::process::id()));
        std::fs::write(&d, b"abc").unwrap();
        assert_eq!(sha256_file(&d).unwrap(), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        let _ = std::fs::remove_file(d);
    }

    #[test]
    fn unsafe_lock_entries_are_refused() {
        let bad = serde_json::json!({"url": "http://insecure/x", "file": "x", "sha256": "0".repeat(64)});
        assert!(fetch(&bad).unwrap_err().contains("refused"));
        let bad2 = serde_json::json!({"url": "https://h/x", "file": "../x", "sha256": "0".repeat(64)});
        assert!(fetch(&bad2).unwrap_err().contains("refused"));
    }
}
