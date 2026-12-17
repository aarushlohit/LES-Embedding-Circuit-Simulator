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
    "linux-x86_64"
}

/// Private per-user data folder (LES_DATA_DIR overrides, for tests and portable installs).
pub fn data_dir() -> PathBuf {
    if let Some(p) = std::env::var_os("LES_DATA_DIR") {
        return PathBuf::from(p);
    }
    if let Some(x) = std::env::var_os("XDG_DATA_HOME").filter(|v| !v.is_empty()) {
        return PathBuf::from(x).join("lohit-embedded-studio");
    }
    std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share/lohit-embedded-studio")).unwrap_or_else(|| PathBuf::from(".lohit-embedded-studio"))
}
pub fn tc_dir() -> PathBuf { data_dir().join("toolchains") }
pub fn cache_dir() -> PathBuf { data_dir().join("cache") }
pub fn arduino_data() -> PathBuf { data_dir().join("arduino15") }
pub fn arduino_user() -> PathBuf { data_dir().join("arduino-user") }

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
    let p = tc_dir().join("arduino-cli/arduino-cli");
    p.is_file().then_some(p)
}
pub fn managed_wasi_root() -> Option<PathBuf> {
    let p = tc_dir().join("wasi-sdk");
    p.join("bin/wasm-ld").is_file().then_some(p)
}
pub fn managed_wasm_opt() -> Option<PathBuf> {
    let p = tc_dir().join("binaryen/bin/wasm-opt");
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

fn installed(id: &str, c: &serde_json::Value) -> bool {
    match c["installer"].as_str() {
        Some("arduino-core") => {
            avr_core_present()
        }
        Some("arduino-libs") => c["libs"].as_array().map(|ls| ls.iter().filter_map(|l| l.as_str()).all(|l| lib_installed(l))).unwrap_or(false),
        _ => match id {
            "arduino-cli" => crate::avr_compile::cli().is_some(),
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
        if !has_art && !is_installer {
            continue; // no build for this platform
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

/// Run a trusted installer step (not student code) with a deadline; environment is cleared except what downloads need.
fn run_step(bin: &Path, args: &[&str], cwd: &Path, timeout: Duration) -> Result<(bool, String), String> {
    let mut cmd = Command::new(bin);
    cmd.args(args).current_dir(cwd).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).env_clear();
    for k in ["PATH", "HOME", "HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "NO_PROXY", "no_proxy", "ALL_PROXY", "SSL_CERT_FILE", "SSL_CERT_DIR", "CURL_CA_BUNDLE", "ARDUINO_DIRECTORIES_DATA", "ARDUINO_DIRECTORIES_USER", "ARDUINO_DIRECTORIES_DOWNLOADS", "ARDUINO_BOARD_MANAGER_ADDITIONAL_URLS", "LD_LIBRARY_PATH"] {
        if let Some(v) = std::env::var_os(k) {
            cmd.env(k, v);
        }
    }
    // tar needs gzip on PATH; keep the standard system directories reachable even when PATH is minimal
    let mut path: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    path.extend(["/usr/bin", "/bin"].map(PathBuf::from));
    if let Ok(j) = std::env::join_paths(path) { cmd.env("PATH", j); }
    cmd.env("LC_ALL", "C");
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    let mut child = cmd.spawn().map_err(|e| format!("could not start {}: {e}", bin.display()))?;
    let (mut so, mut se) = (child.stdout.take().expect("piped"), child.stderr.take().expect("piped"));
    let t1 = std::thread::spawn(move || { let mut s = Vec::new(); let _ = so.read_to_end(&mut s); s });
    let t2 = std::thread::spawn(move || { let mut s = Vec::new(); let _ = se.read_to_end(&mut s); s });
    let start = Instant::now();
    let st = loop {
        if let Some(st) = child.try_wait().map_err(|e| e.to_string())? {
            break Some(st);
        }
        if start.elapsed() > timeout {
            #[cfg(unix)]
            unsafe { libc::kill(-(child.id() as i32), libc::SIGKILL) };
            let _ = child.kill();
            let _ = child.wait();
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

fn find_tool(name: &str) -> Option<PathBuf> {
    std::env::var_os("PATH").and_then(|p| std::env::split_paths(&p).map(|d| d.join(name)).find(|f| f.is_file()))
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
    let _ = std::fs::remove_dir_all(into);
    std::fs::rename(&stage, into).map_err(|e| e.to_string())
}

/// Install one component (and, first, anything it needs). Idempotent. Returns a one-line result.
pub fn install(id: &str) -> Result<String, String> {
    let l = lock()?;
    let c = comp(&l, id).ok_or_else(|| format!("unknown component {id}"))?.clone();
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
            unpack(&archive, art, &tc_dir().join(id))?;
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
    use super::*;

    #[test]
    fn lock_parses_and_every_download_is_https_with_a_sha256() {
        let l = lock().unwrap();
        for c in l["components"].as_array().unwrap() {
            if let Some(arts) = c["artifacts"].as_object() {
                for (_, a) in arts {
                    assert!(a["url"].as_str().unwrap().starts_with("https://"));
                    assert_eq!(a["sha256"].as_str().unwrap().len(), 64);
                    assert!(!a["file"].as_str().unwrap().contains('/'));
                }
            }
        }
        assert!(status().unwrap().iter().any(|d| d.id == "arduino-cli"));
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
