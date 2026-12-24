//! Signed in-app updates (Lohit Embedded Studio — Created by AarushLohit).
//! The updater is ENABLED only when the build was given the owner's public key (`plugins.updater.pubkey`, injected by the release
//! workflow). Development and unsigned builds have an empty key and report `disabled`; they never contact the network.
//! Every package is verified against that key before install; the signed version must equal the announced version
//! (`requireSignedVersion`), and a release that is not newer than the running version is never offered (no downgrade).
use serde::Serialize;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Runtime, State};
use tauri_plugin_updater::{Update, UpdaterExt};

pub const ENDPOINT: &str = "https://github.com/aarushlohit/LES-Embedding-Circuit-Simulator/releases/latest/download/latest.json";

#[derive(Default)]
pub struct UpdaterSlot {
    update: Mutex<Option<Update>>,
    bytes: Mutex<Option<Vec<u8>>>,
    task: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
    progress: Mutex<Progress>,
}

/// Polled by the Settings panel (no event permissions needed): idle | downloading | ready | failed.
#[derive(Serialize, Clone, Debug)]
pub struct Progress { pub state: &'static str, pub downloaded: u64, pub total: Option<u64>, pub error: Option<String> }
impl Default for Progress { fn default() -> Self { Self { state: "idle", downloaded: 0, total: None, error: None } } }

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Check {
    pub state: &'static str, // disabled | up-to-date | available | offline | error
    pub current: String,
    pub version: Option<String>,
    pub notes: Option<String>,
    pub date: Option<String>,
    pub message: Option<String>,
}
fn check_of(state: &'static str, current: &str, message: Option<String>) -> Check { Check { state, current: current.into(), version: None, notes: None, date: None, message } }

/// True only if the build carries a public key. LES_DISABLE_UPDATER=1 also disables it explicitly.
pub fn enabled<R: Runtime>(app: &AppHandle<R>) -> bool {
    if std::env::var("LES_DISABLE_UPDATER").is_ok_and(|v| v == "1") { return false; }
    app.config().plugins.0.get("updater").and_then(|u| u.get("pubkey")).and_then(|k| k.as_str()).is_some_and(|k| !k.trim().is_empty())
}

pub async fn check_with<R: Runtime>(app: &AppHandle<R>, slot: &UpdaterSlot) -> Check {
    let current = app.package_info().version.to_string();
    if !enabled(app) { return check_of("disabled", &current, Some(DISABLED_MESSAGE.into())); }
    let updater = match app.updater_builder().timeout(Duration::from_secs(15)).build() { Ok(u) => u, Err(e) => return check_of("error", &current, Some(e.to_string())) };
    match updater.check().await {
        Ok(None) => { *slot.update.lock().unwrap() = None; check_of("up-to-date", &current, None) }
        Ok(Some(u)) => {
            let c = Check { state: "available", current: current.clone(), version: Some(u.version.clone()), notes: u.body.clone(), date: u.date.map(|d| d.to_string()), message: None };
            *slot.update.lock().unwrap() = Some(u); *slot.bytes.lock().unwrap() = None; c
        }
        Err(tauri_plugin_updater::Error::Reqwest(e)) if e.is_connect() || e.is_timeout() || e.is_request() => check_of("offline", &current, Some("Could not reach the update server. You appear to be offline; the app keeps working.".into())),
        Err(tauri_plugin_updater::Error::ReleaseNotFound) => check_of("up-to-date", &current, Some("No release is published yet.".into())),
        Err(e) => check_of("error", &current, Some(e.to_string())),
    }
}

/// Downloads and cryptographically verifies a package. Never installs.
pub async fn download_with(update: &Update, mut progress: impl FnMut(u64, Option<u64>)) -> Result<Vec<u8>, String> {
    let mut got = 0u64;
    let bytes = update.download(|n, total| { got += n as u64; progress(got, total); }, || {}).await.map_err(|e| format!("download failed: {e}"))?;
    update.verify(&bytes).map_err(|e| format!("signature verification failed; the package was rejected: {e}"))?;
    Ok(bytes)
}

#[tauri::command]
pub async fn updater_status<R: Runtime>(app: AppHandle<R>) -> Check { status_of(&app) }
/// What the Settings panel shows before any check: the running version, and why updates are off when they are.
pub fn status_of<R: Runtime>(app: &AppHandle<R>) -> Check { let cur = app.package_info().version.to_string(); if enabled(app) { check_of("up-to-date", &cur, None) } else { check_of("disabled", &cur, Some(DISABLED_MESSAGE.into())) } }
const DISABLED_MESSAGE: &str = "Updates are disabled in this build: it carries no update-signing key (development or unsigned build).";
#[tauri::command]
pub async fn updater_check<R: Runtime>(app: AppHandle<R>, slot: State<'_, UpdaterSlot>) -> Result<Check, String> { Ok(check_with(&app, &slot).await) }

/// Starts the download after the user confirmed it; progress and result arrive as events.
#[tauri::command]
pub async fn updater_download<R: Runtime>(app: AppHandle<R>, slot: State<'_, UpdaterSlot>, confirmed: bool) -> Result<(), String> {
    if !confirmed { return Err("download needs the user's confirmation".into()); }
    let update = slot.update.lock().unwrap().clone().ok_or("no update is available; check first")?;
    if slot.task.lock().unwrap().as_ref().is_some_and(|t| !t.inner().is_finished()) { return Err("a download is already running".into()); }
    *slot.progress.lock().unwrap() = Progress { state: "downloading", ..Progress::default() };
    let a = app.clone();
    let handle = tauri::async_runtime::spawn(async move {
        use tauri::Manager; let a2 = a.clone();
        match download_with(&update, move |d, t| { let st = a2.state::<UpdaterSlot>(); let mut p = st.progress.lock().unwrap(); p.downloaded = d; p.total = t; }).await {
            Ok(b) => { let st = a.state::<UpdaterSlot>(); *st.bytes.lock().unwrap() = Some(b); st.progress.lock().unwrap().state = "ready"; }
            Err(m) => { let st = a.state::<UpdaterSlot>(); *st.progress.lock().unwrap() = Progress { state: "failed", error: Some(m), ..Progress::default() }; }
        }
    });
    *slot.task.lock().unwrap() = Some(handle); Ok(())
}
#[tauri::command]
pub fn updater_cancel(slot: State<'_, UpdaterSlot>) -> bool { if let Some(t) = slot.task.lock().unwrap().take() { t.abort(); *slot.bytes.lock().unwrap() = None; *slot.progress.lock().unwrap() = Progress::default(); true } else { false } }
#[tauri::command]
pub fn updater_progress(slot: State<'_, UpdaterSlot>) -> Progress { slot.progress.lock().unwrap().clone() }

/// Installs the verified package (verified again inside install) after confirmation, then restarts.
#[tauri::command]
pub fn updater_install_restart<R: Runtime>(app: AppHandle<R>, slot: State<'_, UpdaterSlot>, confirmed: bool) -> Result<(), String> {
    if !confirmed { return Err("installation needs the user's confirmation".into()); }
    let update = slot.update.lock().unwrap().clone().ok_or("no update is available")?;
    let bytes = slot.bytes.lock().unwrap().take().ok_or("nothing downloaded yet")?;
    update.install(bytes).map_err(|e| format!("install refused: {e}"))?;
    app.restart()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use base64::Engine;

    /// A throwaway minisign key pair made for each run (never a release key).
    struct TestKey { pk_b64: String, sk: minisign::SecretKey }
    fn test_key() -> TestKey {
        let kp = minisign::KeyPair::generate_unencrypted_keypair().unwrap();
        TestKey { pk_b64: base64::engine::general_purpose::STANDARD.encode(kp.pk.to_box().unwrap().to_string()), sk: kp.sk }
    }
    fn sign(k: &TestKey, data: &[u8], version: &str) -> String {
        let tc = format!("timestamp:1\tfile:les.AppImage.tar.gz\tversion:{version}");
        let sig = minisign::sign(None, &k.sk, std::io::Cursor::new(data), Some(&tc), None).unwrap();
        base64::engine::general_purpose::STANDARD.encode(sig.to_string())
    }
    /// One-shot-per-request HTTP server on loopback: /latest.json -> manifest (built once the port is known), anything else -> the package.
    fn serve(manifest: impl FnOnce(u16) -> String, pkg: Vec<u8>) -> u16 {
        let l = TcpListener::bind("127.0.0.1:0").unwrap(); let port = l.local_addr().unwrap().port(); let latest = manifest(port);
        std::thread::spawn(move || { for c in l.incoming() { let Ok(mut c) = c else { continue }; let mut buf = [0u8; 2048]; let n = c.read(&mut buf).unwrap_or(0); let req = String::from_utf8_lossy(&buf[..n]).to_string();
            let (ct, body) = if req.starts_with("GET /latest.json") { ("application/json", latest.clone().into_bytes()) } else { ("application/octet-stream", pkg.clone()) };
            let _ = write!(c, "HTTP/1.1 200 OK\r\nContent-Type: {ct}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()); let _ = c.write_all(&body); } });
        port
    }
    fn app_with(pubkey: &str, endpoint: &str, version: &str) -> tauri::App<tauri::test::MockRuntime> {
        let mut ctx = tauri::test::mock_context(tauri::test::noop_assets());
        ctx.config_mut().plugins.0.insert("updater".into(), serde_json::json!({ "endpoints": [endpoint], "pubkey": pubkey, "requireSignedVersion": true, "dangerousInsecureTransportProtocol": true }));
        ctx.package_info_mut().version = version.parse().unwrap();
        tauri::test::mock_builder().plugin(tauri_plugin_updater::Builder::new().build()).build(ctx).unwrap()
    }
    fn manifest(port: u16, version: &str, sig: &str) -> String {
        let target = format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH);
        serde_json::json!({ "version": version, "notes": "Created by AarushLohit", "platforms": { target: { "signature": sig, "url": format!("http://127.0.0.1:{port}/pkg") } } }).to_string()
    }
    fn block<T>(f: impl std::future::Future<Output = T>) -> T { tauri::async_runtime::block_on(f) }
    /// check against a local server offering `offer` signed with `signer`, for an app built with `trust` as its key
    fn check_offer(trust: &TestKey, signer: &TestKey, pkg: &[u8], current: &str, offer: &str, signed_for: &str) -> (Check, UpdaterSlot) {
        let sig = sign(signer, pkg, signed_for); let port = serve(|p| manifest(p, offer, &sig), pkg.to_vec());
        let app = app_with(&trust.pk_b64, &format!("http://127.0.0.1:{port}/latest.json"), current); let slot = UpdaterSlot::default();
        let c = block(check_with(app.handle(), &slot)); (c, slot)
    }

    #[test]
    fn disabled_without_a_key_and_never_touches_the_network() {
        let app = app_with("", "http://127.0.0.1:9/latest.json", "0.1.0"); let c = block(check_with(app.handle(), &UpdaterSlot::default()));
        assert_eq!(c.state, "disabled"); assert!(c.message.unwrap().contains("no update-signing key"));
    }
    #[test]
    fn status_explains_why_updates_are_off_and_shows_the_version() {
        let app = app_with("", "http://127.0.0.1:9/latest.json", "0.1.0"); let c = status_of(app.handle()); assert_eq!((c.state, c.current.as_str()), ("disabled", "0.1.0")); assert!(c.message.unwrap().contains("Updates are disabled in this build"));
        let k = test_key(); let on = app_with(&k.pk_b64, "http://127.0.0.1:9/latest.json", "0.1.0"); assert_eq!(status_of(on.handle()).state, "up-to-date");
    }
    #[test]
    fn offline_is_reported_not_crashed() {
        let k = test_key(); let app = app_with(&k.pk_b64, "http://127.0.0.1:9/latest.json", "0.1.0");
        let c = block(check_with(app.handle(), &UpdaterSlot::default())); assert_eq!(c.state, "offline", "{c:?}");
    }
    #[test]
    fn signed_update_is_offered_downloaded_with_progress_and_verified() {
        let k = test_key(); let pkg = vec![7u8; 100_000]; let (c, slot) = check_offer(&k, &k, &pkg, "0.1.0", "0.2.0", "0.2.0");
        assert_eq!((c.state, c.current.as_str(), c.version.as_deref(), c.notes.as_deref()), ("available", "0.1.0", Some("0.2.0"), Some("Created by AarushLohit")), "{c:?}");
        let u = slot.update.lock().unwrap().clone().unwrap(); let mut last = 0u64; let got = block(download_with(&u, |d, _| last = d)).unwrap();
        assert_eq!(got, pkg); assert_eq!(last as usize, pkg.len(), "progress reached the full size");
    }
    #[test]
    fn same_or_older_version_is_never_offered_no_downgrade() {
        let k = test_key(); for offer in ["0.1.0", "0.0.9"] { let (c, _) = check_offer(&k, &k, b"x", "0.1.0", offer, offer); assert_eq!(c.state, "up-to-date", "offer {offer}: {c:?}"); }
    }
    #[test]
    fn signature_by_another_key_is_rejected() {
        let (trusted, attacker) = (test_key(), test_key()); let pkg = b"EVIL".to_vec(); let (c, slot) = check_offer(&trusted, &attacker, &pkg, "0.1.0", "0.2.0", "0.2.0");
        // the check may refuse early or offer it; either way the package must never verify
        if c.state == "available" { let u = slot.update.lock().unwrap().clone().unwrap(); let r = block(download_with(&u, |_, _| {})); assert!(r.is_err(), "attacker-signed package must be rejected"); } else { assert_eq!(c.state, "error", "{c:?}"); }
    }
    #[test]
    fn corrupted_download_is_rejected() {
        let k = test_key(); let good = vec![1u8; 4096]; let sig = sign(&k, &good, "0.2.0"); let mut bad = good.clone(); bad[100] ^= 0xff;
        let port = serve(|p| manifest(p, "0.2.0", &sig), bad); let app = app_with(&k.pk_b64, &format!("http://127.0.0.1:{port}/latest.json"), "0.1.0"); let slot = UpdaterSlot::default();
        assert_eq!(block(check_with(app.handle(), &slot)).state, "available"); let u = slot.update.lock().unwrap().clone().unwrap();
        let r = block(download_with(&u, |_, _| {})); assert!(r.is_err(), "a corrupted package must never verify");
    }
    #[test]
    fn old_signed_release_announced_as_new_is_rejected() {
        // downgrade by replay: the endpoint announces 9.9.9 but the (validly signed) package was signed for 0.0.5
        let k = test_key(); let pkg = b"OLD-BUT-GENUINE".to_vec(); let (c, slot) = check_offer(&k, &k, &pkg, "0.1.0", "9.9.9", "0.0.5");
        if c.state == "available" { let u = slot.update.lock().unwrap().clone().unwrap(); assert!(block(download_with(&u, |_, _| {})).is_err(), "signed-version mismatch must be rejected"); } else { assert_eq!(c.state, "error", "{c:?}"); }
    }
    /// Real install onto a temporary stand-in for the AppImage (never the running binary).
    #[cfg(unix)]
    fn install_case(tamper: bool) -> (Result<(), String>, Vec<u8>) {
        use std::os::unix::fs::PermissionsExt;
        let k = test_key(); let new_pkg = { let mut v = b"\x7fELF LES-NEW-VERSION ".to_vec(); v.extend(vec![9u8; 5000]); v }; let sig = sign(&k, &new_pkg, "0.2.0");
        let served = if tamper { let mut b = new_pkg.clone(); b[40] ^= 1; b } else { new_pkg.clone() };
        let port = serve(|p| manifest(p, "0.2.0", &sig), served); let dir = std::env::temp_dir().join(format!("les-upd-{}-{tamper}", std::process::id())); std::fs::create_dir_all(&dir).unwrap();
        let exe = dir.join("Lohit.AppImage"); std::fs::write(&exe, b"\x7fELF LES-OLD-VERSION").unwrap(); std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).unwrap();
        let app = app_with(&k.pk_b64, &format!("http://127.0.0.1:{port}/latest.json"), "0.1.0");
        let updater = app.handle().updater_builder().executable_path(&exe).build().unwrap(); let u = block(updater.check()).unwrap().expect("update offered");
        let r = block(download_with(&u, |_, _| {})).and_then(|bytes| u.install(bytes).map_err(|e| e.to_string()));
        let after = std::fs::read(&exe).unwrap(); let _ = std::fs::remove_dir_all(&dir); (r, after)
    }
    #[cfg(unix)]
    #[test]
    fn install_replaces_the_executable_with_the_verified_package() {
        let (r, after) = install_case(false); assert!(r.is_ok(), "{r:?}"); assert!(after.starts_with(b"\x7fELF LES-NEW-VERSION"), "the file now holds the new version");
    }
    #[cfg(unix)]
    #[test]
    fn a_tampered_package_never_touches_the_installed_executable() {
        let (r, after) = install_case(true); assert!(r.is_err()); assert_eq!(after, b"\x7fELF LES-OLD-VERSION", "the old executable is untouched");
    }
    #[test]
    fn cancellation_aborts_a_pending_download_task() {
        let slot = UpdaterSlot::default(); let h = tauri::async_runtime::spawn(async { tokio_sleep().await }); *slot.task.lock().unwrap() = Some(h);
        let t = slot.task.lock().unwrap().take().unwrap(); t.abort(); block(async { std::thread::sleep(Duration::from_millis(50)); }); assert!(t.inner().is_finished());
    }
    async fn tokio_sleep() { tauri::async_runtime::spawn_blocking(|| std::thread::sleep(Duration::from_secs(30))).await.ok(); }
}

#[cfg(test)]
mod tests_support {
    use super::*; use std::io::{Read, Write}; use std::net::TcpListener;
    pub fn run_case(pubkey: &str, sig: &str, version: &str, pkg: Vec<u8>) -> Result<(), String> {
        let l = TcpListener::bind("127.0.0.1:0").unwrap(); let port = l.local_addr().unwrap().port();
        let target = format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH);
        let latest = serde_json::json!({ "version": version, "platforms": { target: { "signature": sig, "url": format!("http://127.0.0.1:{port}/pkg") } } }).to_string();
        std::thread::spawn(move || { for c in l.incoming() { let Ok(mut c) = c else { continue }; let mut b = [0u8; 2048]; let n = c.read(&mut b).unwrap_or(0); let r = String::from_utf8_lossy(&b[..n]).to_string();
            let body = if r.starts_with("GET /latest.json") { latest.clone().into_bytes() } else { pkg.clone() }; let _ = write!(c, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()); let _ = c.write_all(&body); } });
        let mut ctx = tauri::test::mock_context(tauri::test::noop_assets());
        ctx.config_mut().plugins.0.insert("updater".into(), serde_json::json!({ "endpoints": [format!("http://127.0.0.1:{port}/latest.json")], "pubkey": pubkey, "requireSignedVersion": true, "dangerousInsecureTransportProtocol": true }));
        ctx.package_info_mut().version = "0.0.1".parse().unwrap();
        let app = tauri::test::mock_builder().plugin(tauri_plugin_updater::Builder::new().build()).build(ctx).unwrap(); let slot = UpdaterSlot::default();
        let c = tauri::async_runtime::block_on(check_with(app.handle(), &slot)); if c.state != "available" { return Err(format!("{c:?}")); }
        let u = slot.update.lock().unwrap().clone().unwrap(); tauri::async_runtime::block_on(download_with(&u, |_, _| {})).map(|_| ())
    }
}

#[cfg(test)]
mod real_artifact {
    use super::tests_support::*;
    /// Manual check (ignored by default): a package produced by the real `tauri build` + CLI signature, verified by this updater.
    /// LES_REAL_ARTIFACT=<AppImage> LES_REAL_PUBKEY=<test.key.pub> LES_REAL_VERSION=<version> cargo test --release --lib real_cli_signed -- --ignored
    #[test]
    #[ignore]
    fn real_cli_signed_artifact_verifies_and_a_flipped_byte_does_not() {
        let (path, pk, ver) = (std::env::var("LES_REAL_ARTIFACT").unwrap(), std::env::var("LES_REAL_PUBKEY").unwrap(), std::env::var("LES_REAL_VERSION").unwrap());
        let pkg = std::fs::read(&path).unwrap(); let sig = std::fs::read_to_string(format!("{path}.sig")).unwrap().trim().to_string(); let pk = std::fs::read_to_string(pk).unwrap().trim().to_string();
        assert!(run_case(&pk, &sig, &ver, pkg.clone()).is_ok(), "genuine CLI-signed package must verify");
        let mut bad = pkg; let n = bad.len() / 2; bad[n] ^= 1; assert!(run_case(&pk, &sig, &ver, bad).is_err(), "one flipped byte must be rejected");
    }
}
