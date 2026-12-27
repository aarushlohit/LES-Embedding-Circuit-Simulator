//! Class activity in the owner's Firebase project (Firestore), without any server of our own. Created by AarushLohit.
//!
//! Writing: this copy of LES signs in to Firebase anonymously (a random account, no name or e-mail) and adds one document per event. The rules in
//! firebase/firestore.rules accept only well-formed events, never changes, and let nobody but admins read other people's events.
//! Reading: only with an admin's own sign-in; the admin's token stays in this process and is never handed to the page.
use serde_json::{json, Value};
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, PartialEq)]
pub struct Project { pub id: String, pub api_key: String, pub sign_up: String, pub refresh: String, pub documents: String }

const CONFIG: &str = include_str!("../../../../firebase/firebase-config.json");
pub const TYPES: [&str; 9] = ["signin", "unlock", "wrong-code", "practicum-start", "record-export", "example-open", "exam-start", "exam-report", "exam-finish"];
/// Writes per request: Firestore limits how much rule checking one request may cause.
const CHUNK: usize = 10;
pub const MAX_READ: usize = 3000;

impl Project {
    /// The project in firebase/firebase-config.json. `local` (tests): one local address that stands in for every Google service.
    pub fn new(local: Option<&str>) -> Result<Self, String> {
        let c: Value = serde_json::from_str(CONFIG).map_err(|e| format!("firebase-config.json: {e}"))?;
        let (id, api_key) = (c["projectId"].as_str().ok_or("firebase-config.json: projectId")?.to_string(), c["apiKey"].as_str().ok_or("firebase-config.json: apiKey")?.to_string());
        let at = |google: &str| match local { Some(l) => format!("{l}/{google}"), None => format!("https://{google}") };
        Ok(Self { sign_up: at("identitytoolkit.googleapis.com/v1/accounts:signUp"), refresh: at("securetoken.googleapis.com/v1/token"), documents: at(&format!("firestore.googleapis.com/v1/projects/{id}/databases/(default)/documents")), id, api_key })
    }
    fn name(&self, path: &str) -> String { format!("projects/{}/databases/(default)/documents/{path}", self.id) }
}

fn http() -> Result<reqwest::Client, String> { reqwest::Client::builder().timeout(Duration::from_secs(20)).redirect(reqwest::redirect::Policy::none()).build().map_err(|e| e.to_string()) }
async fn answer(r: Result<reqwest::Response, reqwest::Error>) -> Result<(u16, Value), String> {
    let r = r.map_err(|_| "no connection to Firebase".to_string())?; let s = r.status().as_u16(); Ok((s, r.json().await.unwrap_or(Value::Null)))
}
fn reason(v: &Value) -> String { v["error"]["message"].as_str().unwrap_or("unexpected answer").chars().take(160).collect() }

pub struct Identity { pub uid: String, pub token: String, pub until: Instant }
static IDENTITY: tauri::async_runtime::Mutex<Option<Identity>> = tauri::async_runtime::Mutex::const_new(None);

/// The anonymous account of this copy: reused through its refresh token in `file`, created on first use.
async fn identity(p: &Project, file: &std::path::Path) -> Result<Identity, String> {
    let life = |s: &Value| Instant::now() + Duration::from_secs(s.as_str().and_then(|x| x.parse::<u64>().ok()).unwrap_or(3600).saturating_sub(300));
    if let Some(old) = std::fs::read_to_string(file).ok().map(|t| t.trim().to_string()).filter(|t| !t.is_empty() && t.len() < 4096) {
        let (s, v) = answer(http()?.post(format!("{}?key={}", p.refresh, p.api_key)).form(&[("grant_type", "refresh_token"), ("refresh_token", old.as_str())]).send().await).await?;
        if let (200, Some(uid), Some(token)) = (s, v["user_id"].as_str(), v["id_token"].as_str()) { return Ok(Identity { uid: uid.into(), token: token.into(), until: life(&v["expires_in"]) }); }
        if s >= 500 { return Err(format!("Firebase: {}", reason(&v))); } // otherwise the account is gone: make a new one
    }
    let (s, v) = answer(http()?.post(format!("{}?key={}", p.sign_up, p.api_key)).json(&json!({ "returnSecureToken": true })).send().await).await?;
    if s != 200 {
        let m = reason(&v);
        return Err(if m.contains("ADMIN_ONLY_OPERATION") || m.contains("OPERATION_NOT_ALLOWED") { "Anonymous sign-in is not enabled in the Firebase project".into() } else { format!("Firebase refused the sign-in: {m}") });
    }
    let (uid, token) = (v["localId"].as_str().ok_or("Firebase returned no user id")?, v["idToken"].as_str().ok_or("Firebase returned no token")?);
    if let Some(d) = file.parent() { let _ = std::fs::create_dir_all(d); }
    std::fs::write(file, v["refreshToken"].as_str().unwrap_or("")).map_err(|e| format!("{}: {e}", file.display()))?;
    #[cfg(unix)] { use std::os::unix::fs::PermissionsExt; let _ = std::fs::set_permissions(file, std::fs::Permissions::from_mode(0o600)); }
    Ok(Identity { uid: uid.into(), token: token.into(), until: life(&v["expiresIn"]) })
}

/// One event as a Firestore write, cut to what the rules accept; None for something that is not an event.
pub fn write_of(p: &Project, uid: &str, device: &str, e: &Value) -> Option<Value> {
    let text = |k: &str, max: usize| e[k].as_str().unwrap_or("").chars().filter(|c| !c.is_control()).collect::<String>().trim().chars().take(max).collect::<String>();
    let (t, kind, name) = (e["t"].as_i64()?, e["type"].as_str()?, text("name", 40));
    if !TYPES.contains(&kind) || name.is_empty() || t <= 1_700_000_000_000 { return None; }
    let cls = text("cls", 1); let cls = if "ABCDEFG".contains(&cls) { cls } else { String::new() };
    let n = e["practicum"].as_i64().filter(|n| (1..=15).contains(n)).unwrap_or(0);
    Some(json!({
        "update": { "name": p.name(&format!("activity/{uid}-{t}-{kind}")), "fields": {
            "uid": { "stringValue": uid }, "device": { "stringValue": device }, "t": { "integerValue": t.to_string() }, "type": { "stringValue": kind }, "name": { "stringValue": name },
            "cls": { "stringValue": cls }, "practicum": { "integerValue": n.to_string() }, "detail": { "stringValue": text("detail", 120) }, "verified": { "booleanValue": false } } },
        "currentDocument": { "exists": false },
        "updateTransforms": [{ "fieldPath": "received", "setToServerValue": "REQUEST_TIME" }]
    }))
}

async fn commit(p: &Project, token: &str, writes: &[Value]) -> Result<(u16, Value), String> {
    answer(http()?.post(format!("{}:commit", p.documents)).bearer_auth(token).json(&json!({ "writes": writes })).send().await).await
}

/// Adds the batch. An event that is already there (the earlier answer got lost) counts as sent. Any other refusal is an error, so nothing is dropped.
pub async fn send(p: &Project, file: &std::path::Path, batch: &Value) -> Result<u64, String> {
    let device = batch["device"].as_str().filter(|d| d.len() == 32 && d.bytes().all(|b| b.is_ascii_hexdigit())).ok_or("bad device id")?.to_ascii_lowercase();
    let mut slot = IDENTITY.lock().await;
    if slot.as_ref().is_none_or(|i| i.until <= Instant::now()) { *slot = Some(identity(p, file).await?); }
    let (uid, token) = slot.as_ref().map(|i| (i.uid.clone(), i.token.clone())).unwrap();
    let writes: Vec<Value> = batch["events"].as_array().ok_or("events required")?.iter().filter_map(|e| write_of(p, &uid, &device, e)).collect();
    let mut sent = 0;
    for part in writes.chunks(CHUNK) {
        let (s, v) = commit(p, &token, part).await?;
        if s == 200 { sent += part.len() as u64; continue; }
        if s == 401 { *slot = None; return Err("Firebase sign-in expired; trying again".into()); }
        if s >= 500 || s == 429 { return Err(format!("Firebase: {}", reason(&v))); }
        for w in part {
            let (s, v) = commit(p, &token, std::slice::from_ref(w)).await?;
            if s != 200 {
                let id = w["update"]["name"].as_str().and_then(|n| n.rsplit('/').next()).unwrap_or("");
                let (have, _) = answer(http()?.get(format!("{}/activity/{id}", p.documents)).bearer_auth(&token).send().await).await?;
                if have != 200 { return Err(format!("Firebase did not accept the activity: {}", reason(&v))); }
            }
            sent += 1;
        }
    }
    Ok(sent)
}

/// The signed-in admin of this run of the app.
#[derive(Default)]
pub struct AdminSession(pub Mutex<Option<String>>);

/// Whether the owner listed this account in `admins/{uid}`.
pub async fn is_listed_admin(p: &Project, uid: &str, token: &str) -> Result<bool, String> {
    if uid.is_empty() || !uid.bytes().all(|b| b.is_ascii_alphanumeric()) { return Ok(false); }
    Ok(answer(http()?.get(format!("{}/admins/{uid}", p.documents)).bearer_auth(token).send().await).await?.0 == 200)
}

/// The newest events of the whole class, newest first, in the shape of the local log.
pub async fn read(p: &Project, token: &str) -> Result<Vec<Value>, String> {
    let q = json!({ "structuredQuery": { "from": [{ "collectionId": "activity" }], "orderBy": [{ "field": { "fieldPath": "received" }, "direction": "DESCENDING" }], "limit": MAX_READ } });
    let (s, v) = answer(http()?.post(format!("{}:runQuery", p.documents)).bearer_auth(token).json(&q).send().await).await?;
    if s == 401 { return Err("Your admin sign-in has expired. Sign in again.".into()); }
    let rows = v.as_array().filter(|_| s == 200).ok_or_else(|| format!("Firebase refused: {}", reason(if v.is_array() { &v[0] } else { &v })))?;
    Ok(rows.iter().filter_map(|r| r["document"]["fields"].as_object()).map(|f| {
        let s = |k: &str| f.get(k).and_then(|x| x["stringValue"].as_str()).unwrap_or("").to_string(); let n = |k: &str| f.get(k).and_then(|x| x["integerValue"].as_str()).and_then(|x| x.parse::<i64>().ok()).unwrap_or(0);
        let mut e = json!({ "t": n("t"), "type": s("type"), "name": s("name"), "cls": s("cls"), "detail": s("detail") }); if n("practicum") > 0 { e["practicum"] = n("practicum").into(); } e
    }).collect())
}

#[tauri::command]
pub async fn admin_activity(app: tauri::AppHandle, session: tauri::State<'_, AdminSession>) -> Result<Vec<Value>, String> {
    let token = session.0.lock().map_err(|e| e.to_string())?.clone().ok_or("Sign in as an admin first.")?;
    read(&crate::telemetry::project(&app)?, &token).await
}
#[tauri::command]
pub fn admin_sign_out(session: tauri::State<'_, AdminSession>) { if let Ok(mut s) = session.0.lock() { *s = None; } }

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::sync::{Arc, Mutex as M};
    /// A stand-in for Google that keeps documents by name, refuses a second create, and can lose one answer.
    fn google(lose_first_commit: bool) -> (String, Arc<M<Vec<Value>>>, Arc<M<Vec<String>>>) {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap(); let url = format!("http://{}", l.local_addr().unwrap());
        let (docs, log) = (Arc::new(M::new(Vec::<Value>::new())), Arc::new(M::new(Vec::<String>::new()))); let (d, g) = (docs.clone(), log.clone()); let mut lose = lose_first_commit;
        std::thread::spawn(move || for s in l.incoming() {
            let mut s = s.unwrap(); let mut b = Vec::new(); let mut buf = [0u8; 8192];
            let (head, body) = loop { let n = s.read(&mut buf).unwrap_or(0); b.extend_from_slice(&buf[..n]); let t = String::from_utf8_lossy(&b).to_string();
                if let Some(i) = t.find("\r\n\r\n") { let len = t[..i].lines().find_map(|x| x.to_ascii_lowercase().strip_prefix("content-length: ").and_then(|v| v.trim().parse::<usize>().ok())).unwrap_or(0); if b.len() >= i + 4 + len { break (t[..i].to_string(), String::from_utf8_lossy(&b[i + 4..]).to_string()); } }
                if n == 0 { break (t, String::new()); } };
            let first = head.lines().next().unwrap_or("").to_string(); g.lock().unwrap().push(first.clone()); let mut docs = d.lock().unwrap();
            let (code, out) = if first.contains("accounts:signUp") { (200, json!({ "localId": "u1", "idToken": "tok", "refreshToken": "r1", "expiresIn": "3600" })) }
                else if first.contains("/v1/token") { (200, json!({ "user_id": "u1", "id_token": "tok", "expires_in": "3600" })) }
                else if first.contains(":commit") {
                    let w = serde_json::from_str::<Value>(&body).unwrap()["writes"].as_array().unwrap().clone(); let known = |x: &Value| docs.iter().any(|y| y["update"]["name"] == x["update"]["name"]);
                    if !head.contains("Bearer tok") && !head.contains("bearer tok") { (401, json!({ "error": { "message": "no token" } })) } else if w.iter().any(known) { (403, json!({ "error": { "message": "Missing or insufficient permissions." } })) }
                    else { docs.extend(w); if lose { lose = false; continue; } (200, json!({})) }
                } else if first.starts_with("GET") { let id = first.split(' ').nth(1).unwrap().rsplit('/').next().unwrap().to_string(); if docs.iter().any(|x| x["update"]["name"].as_str().unwrap().ends_with(&id)) { (200, json!({})) } else { (403, json!({})) } }
                else { (404, json!({})) };
            let out = out.to_string(); let _ = write!(s, "HTTP/1.1 {code} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{out}", out.len());
        });
        (url, docs, log)
    }
    fn batch(n: i64) -> Value { json!({ "device": "a".repeat(32), "events": (0..n).map(|i| json!({ "t": 1_800_000_000_000i64 + i, "type": "unlock", "name": "Asha", "cls": "B", "practicum": 3 })).collect::<Vec<_>>() }) }

    #[test]
    fn events_are_cut_to_what_the_rules_accept_and_carry_nothing_else() {
        let p = Project::new(None).unwrap(); let e = json!({ "t": 1_800_000_000_000i64, "type": "exam-report", "name": "  Asha\u{7} K ", "cls": "Z", "practicum": 99, "detail": "x".repeat(500), "source": "void setup(){}" });
        let w = write_of(&p, "u1", &"a".repeat(32), &e).unwrap(); let f = &w["update"]["fields"];
        assert_eq!((f["name"]["stringValue"].as_str(), f["cls"]["stringValue"].as_str(), f["practicum"]["integerValue"].as_str(), f["detail"]["stringValue"].as_str().unwrap().len()), (Some("Asha K"), Some(""), Some("0"), 120));
        assert!(!w.to_string().contains("setup") && w["update"]["name"].as_str().unwrap().ends_with("/documents/activity/u1-1800000000000-exam-report")); assert_eq!(w["currentDocument"]["exists"], false);
        for bad in [json!({ "t": 5, "type": "unlock", "name": "A" }), json!({ "t": 1_800_000_000_000i64, "type": "hack", "name": "A" }), json!({ "t": 1_800_000_000_000i64, "type": "unlock", "name": " " })] { assert!(write_of(&p, "u1", "", &bad).is_none(), "{bad}"); }
    }
    #[test]
    fn a_batch_is_sent_once_even_when_the_first_answer_is_lost_and_the_account_is_reused() {
        let (url, docs, log) = google(true); let p = Project::new(Some(&url)).unwrap(); let d = crate::tools::TempDir::new("fb").unwrap(); let f = d.path().join("x").join("id");
        tauri::async_runtime::block_on(async {
            assert!(send(&p, &f, &batch(3)).await.is_err(), "the lost answer is an error, so the events stay queued"); assert_eq!(docs.lock().unwrap().len(), 3);
            assert_eq!(send(&p, &f, &batch(13)).await.unwrap(), 13); assert_eq!(docs.lock().unwrap().len(), 13, "no event twice");
            *IDENTITY.lock().await = None; assert_eq!(send(&p, &f, &batch(13)).await.unwrap(), 13);
        });
        assert_eq!(log.lock().unwrap().iter().filter(|l| l.contains("signUp")).count(), 1, "one account per copy"); assert_eq!(std::fs::read_to_string(f).unwrap(), "r1");
    }
}
