//! Google sign-in for the desktop app: system browser + PKCE + state + nonce + loopback redirect (Lohit Embedded Studio — Created by AarushLohit).
//! The public client ID is in google-oauth.json. A Google "Desktop app" client may require its client secret at the token endpoint; Google
//! documents that secret as non-confidential, but this project never commits it: it is read from LES_GOOGLE_CLIENT_SECRET at run time
//! (or compiled in by the owner's release build). No refresh token is requested or stored, so nothing sensitive persists after sign-in.
//! The ID token comes straight from Google's token endpoint over TLS, so its claims (issuer, audience, expiry, nonce) are checked
//! without re-verifying the signature (OpenID Connect Core §3.1.3.7).
use tauri::Manager;
use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::net::TcpListener;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::URL_SAFE_NO_PAD;
pub const AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
pub const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";

#[derive(Deserialize)] struct Conf { #[serde(rename = "clientId")] client_id: String, scopes: String }
fn conf() -> Conf { serde_json::from_str(include_str!("../google-oauth.json")).expect("google-oauth.json") }

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Profile { pub name: String, pub email: Option<String>, #[serde(rename = "firebaseUid")] pub firebase_uid: Option<String>, #[serde(rename = "firebaseNote")] pub firebase_note: Option<String> }

pub fn random_token(bytes: usize) -> String { use rand::RngCore; let mut b = vec![0u8; bytes]; rand::rngs::OsRng.fill_bytes(&mut b); B64.encode(b) }
pub fn pkce_challenge(verifier: &str) -> String { B64.encode(Sha256::digest(verifier.as_bytes())) }
fn enc(s: &str) -> String { url::form_urlencoded::byte_serialize(s.as_bytes()).collect() }
pub fn auth_url(base: &str, client_id: &str, scopes: &str, redirect: &str, state: &str, challenge: &str, nonce: &str) -> String {
    format!("{base}?response_type=code&client_id={}&redirect_uri={}&scope={}&state={}&nonce={}&code_challenge={}&code_challenge_method=S256&prompt=select_account", enc(client_id), enc(redirect), enc(scopes), enc(state), enc(nonce), enc(challenge))
}

/// First line of the redirect request -> authorization code, or why it is refused.
pub fn parse_redirect(request: &str, expected_state: &str) -> Result<String, String> {
    let line = request.lines().next().unwrap_or(""); let target = line.strip_prefix("GET ").and_then(|r| r.split(' ').next()).ok_or("not a GET redirect")?;
    let u = url::Url::parse(&format!("http://127.0.0.1{target}")).map_err(|_| "malformed redirect")?; let q: std::collections::HashMap<_, _> = u.query_pairs().into_owned().collect();
    if let Some(e) = q.get("error") { return Err(format!("Google sign-in was not completed ({e})")); }
    if q.get("state").map(String::as_str) != Some(expected_state) { return Err("state mismatch: the response did not come from this sign-in attempt".into()); }
    q.get("code").cloned().filter(|c| !c.is_empty()).ok_or_else(|| "the redirect carried no authorization code".into())
}

/// Claims of an ID token received directly from the token endpoint.
pub fn check_id_token(id_token: &str, client_id: &str, nonce: &str, now_s: u64) -> Result<Profile, String> {
    let payload = id_token.split('.').nth(1).ok_or("malformed ID token")?; let raw = B64.decode(payload).map_err(|_| "malformed ID token payload")?;
    let c: serde_json::Value = serde_json::from_slice(&raw).map_err(|_| "ID token payload is not JSON")?;
    let iss = c["iss"].as_str().unwrap_or(""); if iss != "https://accounts.google.com" && iss != "accounts.google.com" { return Err(format!("ID token issuer {iss:?} is not Google")); }
    if c["aud"].as_str() != Some(client_id) { return Err("ID token was issued for a different application".into()); }
    if c["exp"].as_u64().unwrap_or(0) <= now_s { return Err("ID token has expired".into()); }
    if c["nonce"].as_str() != Some(nonce) { return Err("ID token nonce mismatch".into()); }
    let name = c["name"].as_str().or(c["given_name"].as_str()).or(c["email"].as_str()).ok_or("ID token has no name")?.to_string();
    Ok(Profile { name, email: c["email"].as_str().map(String::from), firebase_uid: None, firebase_note: None })
}

pub const FIREBASE_IDP_URL: &str = "https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp";
pub struct Endpoints { pub auth: String, pub token: String, pub firebase: String, pub firebase_api_key: Option<String> }
impl Default for Endpoints { fn default() -> Self { Self { auth: AUTH_URL.into(), token: TOKEN_URL.into(), firebase: FIREBASE_IDP_URL.into(), firebase_api_key: firebase_api_key() } } }
pub(crate) fn firebase_api_key() -> Option<String> { serde_json::from_str::<serde_json::Value>(include_str!("../../../../firebase/firebase-config.json")).ok()?["apiKey"].as_str().map(String::from) }

/// Exchanges the Google ID token for a Firebase identity (Firebase Auth must have the Google provider enabled and this client ID safelisted).
/// Only the Firebase user id is kept; no Firebase token is stored. Failure is reported, never fatal: Google sign-in itself stays valid.
pub async fn firebase_uid(endpoint: &str, api_key: &str, google_id_token: &str) -> Result<String, String> {
    let body = serde_json::json!({ "postBody": format!("id_token={google_id_token}&providerId=google.com"), "requestUri": "http://localhost", "returnSecureToken": true, "returnIdpCredential": false });
    let r = reqwest::Client::builder().timeout(Duration::from_secs(20)).build().map_err(|e| e.to_string())?.post(format!("{endpoint}?key={api_key}")).json(&body).send().await.map_err(|e| format!("Firebase unreachable: {e}"))?;
    let ok = r.status().is_success(); let j: serde_json::Value = r.json().await.map_err(|_| "Firebase returned an unreadable response".to_string())?;
    if !ok { return Err(format!("Firebase refused the sign-in: {}", j["error"]["message"].as_str().unwrap_or("unknown error"))); }
    j["localId"].as_str().map(String::from).ok_or_else(|| "Firebase returned no user id".into())
}

/// Whole flow. `open_browser` receives the authorization URL (the real one launches the system browser).
pub async fn sign_in(ep: Endpoints, client_id: &str, scopes: &str, secret: Option<String>, timeout: Duration, open_browser: impl FnOnce(&str)) -> Result<Profile, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("cannot listen on loopback: {e}"))?; listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port(); let redirect = format!("http://127.0.0.1:{port}/");
    let (state, verifier, nonce) = (random_token(24), random_token(48), random_token(16));
    open_browser(&auth_url(&ep.auth, client_id, scopes, &redirect, &state, &pkce_challenge(&verifier), &nonce));
    let st = state.clone();
    let code = tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let t0 = Instant::now();
        loop {
            if t0.elapsed() > timeout { return Err("sign-in timed out; nothing was changed".into()); }
            match listener.accept() {
                Ok((mut s, _)) => { s.set_nonblocking(false).ok(); s.set_read_timeout(Some(Duration::from_secs(5))).ok(); let mut buf = [0u8; 4096]; let mut n = 0; while n < buf.len() { match s.read(&mut buf[n..]) { Ok(0) | Err(_) => break, Ok(k) => { n += k; if buf[..n].contains(&b'\n') { break; } } } } let req = String::from_utf8_lossy(&buf[..n]).to_string();
                    if !req.starts_with("GET /?") && !req.starts_with("GET /favicon") { let _ = write!(s, "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"); continue; }
                    if req.starts_with("GET /favicon") { let _ = write!(s, "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"); continue; }
                    let r = parse_redirect(&req, &st); let msg = if r.is_ok() { "Signed in. You can close this tab and return to Lohit Embedded Studio." } else { "Sign-in was not completed. You can close this tab." };
                    let body = format!("<!doctype html><meta charset=utf-8><title>Lohit Embedded Studio</title><p style=\"font:16px sans-serif\">{msg}</p><p style=\"font:12px sans-serif\">Created by AarushLohit</p>");
                    let _ = write!(s, "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()); return r; }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(50)),
                Err(e) => return Err(e.to_string()),
            }
        }
    }).await.map_err(|e| e.to_string())??;
    let mut form = vec![("client_id", client_id.to_string()), ("code", code), ("code_verifier", verifier), ("redirect_uri", redirect), ("grant_type", "authorization_code".into())];
    if let Some(s) = secret.filter(|s| !s.is_empty()) { form.push(("client_secret", s)); }
    let resp = reqwest::Client::builder().timeout(Duration::from_secs(20)).build().map_err(|e| e.to_string())?.post(&ep.token).form(&form).send().await
        .map_err(|e| if e.is_connect() || e.is_timeout() { "Could not reach Google. You appear to be offline; guest mode still works.".to_string() } else { e.to_string() })?;
    let ok = resp.status().is_success(); let body: serde_json::Value = resp.json().await.map_err(|_| "Google returned an unreadable response".to_string())?;
    if !ok { return Err(format!("Google refused the sign-in: {}", body["error_description"].as_str().or(body["error"].as_str()).unwrap_or("unknown error"))); }
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let idt = body["id_token"].as_str().ok_or("Google returned no ID token")?; let mut p = check_id_token(idt, client_id, &nonce, now)?;
    match &ep.firebase_api_key { Some(k) => match firebase_uid(&ep.firebase, k, idt).await { Ok(u) => p.firebase_uid = Some(u), Err(e) => p.firebase_note = Some(e) }, None => p.firebase_note = Some("Firebase is not configured in this build".into()) }
    Ok(p)
}

/// Windows: not `cmd /C start`, which cuts the address at its first `&`.
fn launch(url: &str) { let _ = if cfg!(target_os = "macos") { std::process::Command::new("open").arg(url).spawn() } else if cfg!(windows) { std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", url]).spawn() } else { std::process::Command::new("xdg-open").arg(url).spawn() }; }

/// Where the owner can put the client secret so a menu or icon launch (no shell environment) still finds it.
/// That is the app's own data folder (where projects live, and what the setup guide names), not the toolchain folder; LES_DATA_DIR overrides it.
pub fn secret_file(override_dir: Option<std::ffi::OsString>, app_data: std::path::PathBuf) -> std::path::PathBuf { override_dir.map(std::path::PathBuf::from).unwrap_or(app_data).join("google-client-secret") }

/// Secret lookup order: environment, then the owner's release build, then a private file (Unix: readable by its owner only, else ignored and
/// reported). The value is never logged or returned to the page.
pub fn resolve_secret(env: Option<String>, built_in: Option<&str>, file: &std::path::Path) -> Result<Option<String>, String> {
    let clean = |s: &str| { let t = s.trim(); (!t.is_empty()).then(|| t.to_string()) };
    if let Some(v) = env.as_deref().and_then(clean) { return Ok(Some(v)); }
    if let Some(v) = built_in.and_then(clean) { return Ok(Some(v)); }
    let Ok(meta) = std::fs::metadata(file) else { return Ok(None) };
    #[cfg(unix)] { use std::os::unix::fs::PermissionsExt; if meta.permissions().mode() & 0o077 != 0 { return Err(format!("{} is readable by other users; run: chmod 600 \"{}\"", file.display(), file.display())); } }
    if !meta.is_file() || meta.len() > 512 { return Err(format!("{} is not a small text file", file.display())); }
    Ok(std::fs::read_to_string(file).ok().and_then(|t| clean(&t)))
}

/// Google's own wording plus what to do about it, when this copy was sent without a secret.
fn explain(err: String, had_secret: bool, file: &std::path::Path) -> String {
    if !had_secret && err.contains("client_secret is missing") {
        format!("{err} This copy of LES has no Google client secret configured. The owner can set the LES_GOOGLE_CLIENT_SECRET environment variable, or save the secret in {} (readable only by you). Guest mode works without it.", file.display())
    } else { err }
}

/// Whether this copy can finish a Google sign-in: Google requires the owner's client secret for this kind of client.
#[tauri::command]
pub fn google_ready(app: tauri::AppHandle) -> bool {
    let Ok(dir) = app.path().app_data_dir() else { return false };
    matches!(resolve_secret(std::env::var("LES_GOOGLE_CLIENT_SECRET").ok(), option_env!("LES_GOOGLE_CLIENT_SECRET"), &secret_file(std::env::var_os("LES_DATA_DIR"), dir)), Ok(Some(_)))
}

#[tauri::command]
pub async fn google_sign_in(app: tauri::AppHandle) -> Result<Profile, String> {
    let file = secret_file(std::env::var_os("LES_DATA_DIR"), app.path().app_data_dir().map_err(|e| e.to_string())?);
    let c = conf();
    let secret = resolve_secret(std::env::var("LES_GOOGLE_CLIENT_SECRET").ok(), option_env!("LES_GOOGLE_CLIENT_SECRET"), &file)?;
    let had = secret.is_some();
    sign_in(Endpoints::default(), &c.client_id, &c.scopes, secret, Duration::from_secs(300), launch).await.map_err(|e| explain(e, had, &file))
}

#[cfg(test)]
mod tests {
    #[test] fn secret_file_is_in_the_app_data_folder_unless_overridden() {
        assert_eq!(secret_file(None, "/app".into()), std::path::Path::new("/app/google-client-secret"));
        assert_eq!(secret_file(Some("/override".into()), "/app".into()), std::path::Path::new("/override/google-client-secret"));
    }
    use super::*;
    const CID: &str = "test-client.apps.googleusercontent.com";
    fn token(iss: &str, aud: &str, exp: u64, nonce: &str) -> String { let p = serde_json::json!({ "iss": iss, "aud": aud, "exp": exp, "nonce": nonce, "name": "Asha Rao", "email": "asha@example.invalid" }); format!("{}.{}.sig", B64.encode("{}"), B64.encode(p.to_string())) }
    #[test] fn pkce_matches_rfc7636_vector() { assert_eq!(pkce_challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"); }
    #[test] fn auth_url_has_pkce_state_nonce_and_no_secret() { let u = auth_url(AUTH_URL, CID, "openid profile", "http://127.0.0.1:5/", "S", "C", "N"); for p in ["code_challenge=C", "code_challenge_method=S256", "state=S", "nonce=N", "redirect_uri=http%3A%2F%2F127.0.0.1%3A5%2F", "scope=openid+profile"] { assert!(u.contains(p), "{p}"); } assert!(!u.contains("secret")); }
    #[test] fn redirect_parsing() {
        assert_eq!(parse_redirect("GET /?code=abc&state=S HTTP/1.1\r\n", "S").unwrap(), "abc");
        assert!(parse_redirect("GET /?code=abc&state=EVIL HTTP/1.1", "S").unwrap_err().contains("state mismatch"));
        assert!(parse_redirect("GET /?error=access_denied&state=S HTTP/1.1", "S").unwrap_err().contains("access_denied"));
        assert!(parse_redirect("GET /?state=S HTTP/1.1", "S").is_err()); assert!(parse_redirect("POST / HTTP/1.1", "S").is_err());
    }
    #[test] fn id_token_claims_are_enforced() {
        let ok = token("https://accounts.google.com", CID, 2_000, "N"); assert_eq!(check_id_token(&ok, CID, "N", 1_000).unwrap().name, "Asha Rao");
        assert!(check_id_token(&token("https://evil.example", CID, 2_000, "N"), CID, "N", 1_000).unwrap_err().contains("not Google"));
        assert!(check_id_token(&token("accounts.google.com", "other", 2_000, "N"), CID, "N", 1_000).unwrap_err().contains("different application"));
        assert!(check_id_token(&token("accounts.google.com", CID, 500, "N"), CID, "N", 1_000).unwrap_err().contains("expired"));
        assert!(check_id_token(&token("accounts.google.com", CID, 2_000, "X"), CID, "N", 1_000).unwrap_err().contains("nonce"));
        assert!(check_id_token("garbage", CID, "N", 1).is_err());
    }
    /// Mock Google token endpoint on loopback; `reply` builds the JSON given the posted form body.
    fn mock_token(status: u16, reply: impl Fn(&str) -> String + Send + 'static) -> (String, std::sync::mpsc::Receiver<String>) {
        let l = TcpListener::bind("127.0.0.1:0").unwrap(); let port = l.local_addr().unwrap().port(); let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || { if let Ok((mut c, _)) = l.accept() { let mut buf = vec![0u8; 8192]; let n = c.read(&mut buf).unwrap_or(0); let req = String::from_utf8_lossy(&buf[..n]).to_string(); let body = req.split("\r\n\r\n").nth(1).unwrap_or("").to_string(); let out = reply(&body); let _ = tx.send(body);
            let _ = write!(c, "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{out}", out.len()); } });
        (format!("http://127.0.0.1:{port}/token"), rx)
    }
    /// A "browser" that follows the authorization URL by calling the redirect itself, with chosen code/state behaviour.
    fn fake_browser(tamper_state: bool, deny: bool) -> impl FnOnce(&str) { move |url: &str| { let u = url::Url::parse(url).unwrap(); let q: std::collections::HashMap<_, _> = u.query_pairs().into_owned().collect(); let redirect = q["redirect_uri"].clone(); let st = if tamper_state { "evil".to_string() } else { q["state"].clone() }; let nonce = q["nonce"].clone(); let _ = nonce;
        std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(100)); let tail = if deny { format!("?error=access_denied&state={st}") } else { format!("?code=CODE123&state={st}") }; let port = redirect.trim_start_matches("http://127.0.0.1:").trim_end_matches('/').to_string(); if let Ok(mut s) = std::net::TcpStream::connect(format!("127.0.0.1:{port}")) { let _ = write!(s, "GET /{tail} HTTP/1.1\r\nHost: x\r\n\r\n"); let mut r = String::new(); let _ = s.read_to_string(&mut r); } }); } }
    fn run(ep: Endpoints, secret: Option<String>, b: impl FnOnce(&str)) -> Result<Profile, String> { tauri::async_runtime::block_on(sign_in(ep, CID, "openid profile", secret, Duration::from_secs(5), b)) }
    #[test] fn full_flow_against_a_mock_google_posts_verifier_and_secret_and_returns_the_profile() {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs();
        // the mock echoes the nonce it cannot know, so return a token whose nonce the test fixes via a captured auth URL
        let nonce_cell = std::sync::Arc::new(std::sync::Mutex::new(String::new())); let nc = nonce_cell.clone();
        let (token_url, rx) = mock_token(200, move |_| format!("{{\"id_token\":\"{}\"}}", token("https://accounts.google.com", CID, now + 600, &nc.lock().unwrap())));
        let nc2 = nonce_cell.clone(); let browser = fake_browser(false, false);
        let p = run(Endpoints { auth: "http://unused".into(), token: token_url, firebase: "http://127.0.0.1:9/idp".into(), firebase_api_key: None }, Some("SECRET-FROM-ENV".into()), move |u| { let q: std::collections::HashMap<_, _> = url::Url::parse(u).unwrap().query_pairs().into_owned().collect(); *nc2.lock().unwrap() = q["nonce"].clone(); browser(u); }).unwrap();
        assert_eq!((p.name.as_str(), p.email.as_deref(), p.firebase_uid.is_none()), ("Asha Rao", Some("asha@example.invalid"), true));
        let body = rx.recv().unwrap(); for part in ["grant_type=authorization_code", "code=CODE123", "code_verifier=", "client_secret=SECRET-FROM-ENV"] { assert!(body.contains(part), "{part} in {body}"); }
    }
    #[test] fn state_mismatch_and_denial_never_reach_the_token_endpoint() {
        for (tamper, deny, want) in [(true, false, "state mismatch"), (false, true, "access_denied")] { let r = run(Endpoints { auth: "http://unused".into(), token: "http://127.0.0.1:9/token".into(), firebase: String::new(), firebase_api_key: None }, None, fake_browser(tamper, deny)); assert!(r.unwrap_err().contains(want)); }
    }
    #[test] fn google_error_offline_and_timeout_are_reported() {
        let (tu, _rx) = mock_token(400, |_| "{\"error\":\"invalid_client\",\"error_description\":\"client_secret is missing.\"}".into());
        assert!(run(Endpoints { auth: "http://unused".into(), token: tu, firebase: String::new(), firebase_api_key: None }, None, fake_browser(false, false)).unwrap_err().contains("client_secret is missing"));
        let e = run(Endpoints { auth: "http://unused".into(), token: "http://127.0.0.1:9/token".into(), firebase: String::new(), firebase_api_key: None }, None, fake_browser(false, false)).unwrap_err(); assert!(e.contains("offline"), "{e}");
        let r = tauri::async_runtime::block_on(sign_in(Endpoints::default(), CID, "openid", None, Duration::from_millis(300), |_| {})); assert!(r.unwrap_err().contains("timed out"));
    }
    #[test] fn firebase_exchange_returns_the_uid_and_reports_refusals() {
        let (u, rx) = mock_token(200, |_| "{\"localId\":\"uid-42\",\"idToken\":\"never-stored\"}".into());
        assert_eq!(tauri::async_runtime::block_on(firebase_uid(&u, "KEY", "GOOGLE.ID.TOKEN")).unwrap(), "uid-42"); let b = rx.recv().unwrap(); assert!(b.contains("providerId=google.com") && b.contains("GOOGLE.ID.TOKEN"));
        let (u2, _r) = mock_token(400, |_| "{\"error\":{\"message\":\"INVALID_IDP_RESPONSE\"}}".into()); assert!(tauri::async_runtime::block_on(firebase_uid(&u2, "KEY", "x")).unwrap_err().contains("INVALID_IDP_RESPONSE"));
        assert!(tauri::async_runtime::block_on(firebase_uid("http://127.0.0.1:9/idp", "KEY", "x")).unwrap_err().contains("unreachable"));
    }
    #[test] fn secret_sources_are_ordered_trimmed_and_the_file_must_be_private() {
        let d = std::env::temp_dir().join(format!("les-gsec-{}", std::process::id())); std::fs::create_dir_all(&d).unwrap(); let f = d.join("google-client-secret");
        assert_eq!(resolve_secret(None, None, &f).unwrap(), None, "no source: nothing, not an error");
        std::fs::write(&f, "  FILE-SECRET\n").unwrap();
        #[cfg(unix)] { use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&f, std::fs::Permissions::from_mode(0o644)).unwrap(); let e = resolve_secret(None, None, &f).unwrap_err(); assert!(e.contains("chmod 600") && !e.contains("FILE-SECRET"), "{e}");
            std::fs::set_permissions(&f, std::fs::Permissions::from_mode(0o600)).unwrap(); }
        assert_eq!(resolve_secret(None, None, &f).unwrap().as_deref(), Some("FILE-SECRET"));
        assert_eq!(resolve_secret(None, Some("BUILT"), &f).unwrap().as_deref(), Some("BUILT"), "release build beats the file");
        assert_eq!(resolve_secret(Some(" ENV ".into()), Some("BUILT"), &f).unwrap().as_deref(), Some("ENV"), "environment wins");
        assert_eq!(resolve_secret(Some("  ".into()), None, &f).unwrap().as_deref(), Some("FILE-SECRET"), "a blank variable is ignored");
        std::fs::write(&f, "x".repeat(600)).unwrap(); #[cfg(unix)] { use std::os::unix::fs::PermissionsExt; std::fs::set_permissions(&f, std::fs::Permissions::from_mode(0o600)).unwrap(); }
        assert!(resolve_secret(None, None, &f).is_err(), "oversized file refused"); std::fs::remove_dir_all(&d).ok();
    }
    #[test] fn a_missing_secret_error_says_how_to_configure_it_without_hiding_googles_text() {
        let e = explain("Google refused the sign-in: client_secret is missing.".into(), false, std::path::Path::new("/d/google-client-secret")); assert!(e.contains("client_secret is missing") && e.contains("LES_GOOGLE_CLIENT_SECRET") && e.contains("google-client-secret"), "{e}");
        assert_eq!(explain("Google refused the sign-in: client_secret is missing.".into(), true, std::path::Path::new("/d/google-client-secret")), "Google refused the sign-in: client_secret is missing.", "a configured secret that Google still rejects is not our hint to give");
        assert_eq!(explain("timed out".into(), false, std::path::Path::new("/d/google-client-secret")), "timed out");
    }
    #[test] fn the_repository_holds_no_client_secret() { let t = include_str!("../google-oauth.json"); assert!(!t.contains("GOCSPX") && !t.to_lowercase().contains("secret")); assert!(conf().client_id.ends_with(".apps.googleusercontent.com")); }
}
