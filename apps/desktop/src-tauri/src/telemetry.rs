// Optional class-activity sync to the institution's own server. The endpoint and ingest key come ONLY from the packaged
// `telemetry.json` (empty by default = feature off), never from the web view, so the UI cannot redirect uploads. The payload is activity metadata
// (name, class, practicum numbers, event types, register number on record export): never source code, circuits or measurements. Created by AarushLohit.
use std::time::Duration;
use tauri::Manager;

const MAX_PAYLOAD: usize = 64 * 1024;

#[derive(Debug, PartialEq)]
pub struct Config { pub url: String, pub key: String }

/// Where class activity goes: the institution's own server (server/index.mjs) or the owner's Firebase project.
#[derive(Debug, PartialEq)]
pub enum Target { Server(Config), Firebase(crate::activity_store::Project) }

/// `https://…`, or plain `http://` only for localhost / 127.0.0.1 (development). No credentials in the URL.
pub fn check_endpoint(url: &str) -> Result<(), String> {
    let (scheme, rest) = url.split_once("://").ok_or("telemetry url must start with https://")?;
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    if host.is_empty() || host.contains('@') { return Err("telemetry url has no host or contains credentials".into()); }
    let hostname = host.rsplit_once(':').map_or(host, |(h, _)| h);
    match scheme {
        "https" => Ok(()),
        "http" if hostname == "localhost" || hostname == "127.0.0.1" => Ok(()),
        _ => Err("telemetry url must be https (http only for localhost)".into()),
    }
}

/// `Ok(None)` when the feature is switched off (empty url).
pub fn parse_target(text: &str) -> Result<Option<Target>, String> {
    let v: serde_json::Value = serde_json::from_str(text).map_err(|e| format!("telemetry.json: {e}"))?;
    match &v["firebase"] {
        serde_json::Value::Bool(true) => Ok(Some(Target::Firebase(crate::activity_store::Project::new(None)?))),
        // tests: a local stand-in for Google; never another host
        serde_json::Value::String(local) if local.starts_with("http://127.0.0.1:") => { check_endpoint(local)?; Ok(Some(Target::Firebase(crate::activity_store::Project::new(Some(local.trim_end_matches('/')))?))) }
        serde_json::Value::Null | serde_json::Value::Bool(false) => Ok(parse_config(text)?.map(Target::Server)),
        _ => Err("telemetry.json: firebase must be true or false".into()),
    }
}

pub fn parse_config(text: &str) -> Result<Option<Config>, String> {
    let v: serde_json::Value = serde_json::from_str(text).map_err(|e| format!("telemetry.json: {e}"))?;
    let url = v.get("url").and_then(|x| x.as_str()).unwrap_or("").trim().trim_end_matches('/').to_string();
    if url.is_empty() { return Ok(None); }
    check_endpoint(&url)?;
    let key = v.get("key").and_then(|x| x.as_str()).unwrap_or("").to_string();
    if key.len() < 16 { return Err("telemetry.json: key must be at least 16 characters".into()); }
    Ok(Some(Config { url, key }))
}

/// The Firebase project used for class activity (tests: the local stand-in), for the admin view.
pub fn project(app: &tauri::AppHandle) -> Result<crate::activity_store::Project, String> {
    match load(app)? { Some(Target::Firebase(p)) => Ok(p), _ => Err("Class activity is not collected in Firebase by this copy of LES.".into()) }
}

fn load(app: &tauri::AppHandle) -> Result<Option<Target>, String> {
    let path = std::env::var_os("LES_TELEMETRY_CONFIG").map(std::path::PathBuf::from)
        .or_else(|| app.path().resource_dir().ok().map(|d| d.join("telemetry.json")));
    match path.and_then(|p| std::fs::read_to_string(p).ok()) { Some(t) => parse_target(&t), None => Ok(None) }
}

#[derive(serde::Serialize)]
pub struct Status { pub enabled: bool, pub server: String }

#[tauri::command]
pub fn telemetry_config(app: tauri::AppHandle) -> Status {
    match load(&app) {
        Ok(Some(Target::Firebase(p))) => Status { enabled: true, server: format!("Google Firebase, project {}", p.id) },
        Ok(Some(Target::Server(c))) => Status { enabled: true, server: c.url.split_once("://").map_or(c.url.clone(), |(_, r)| r.split('/').next().unwrap_or("").to_string()) },
        _ => Status { enabled: false, server: String::new() },
    }
}

/// Posts one batch of events (JSON text from the web view) to the configured server. Returns the number the server accepted.
#[tauri::command]
pub async fn telemetry_send(app: tauri::AppHandle, payload: String) -> Result<u64, String> {
    if payload.len() > MAX_PAYLOAD { return Err("telemetry batch too large".into()); }
    let batch = serde_json::from_str::<serde_json::Value>(&payload).map_err(|e| format!("telemetry batch is not JSON: {e}"))?;
    let c = match load(&app)?.ok_or("class activity sync is not configured in this build")? {
        Target::Server(c) => c,
        Target::Firebase(p) => { let f = app.path().app_data_dir().map_err(|e| e.to_string())?.join("activity-account"); return crate::activity_store::send(&p, &f, &batch).await; }
    };
    let r = reqwest::Client::builder().timeout(Duration::from_secs(10)).redirect(reqwest::redirect::Policy::none()).build().map_err(|e| e.to_string())?
        .post(format!("{}/v1/events", c.url)).header("X-LES-Key", c.key).header("Content-Type", "application/json").body(payload).send().await.map_err(|e| e.to_string())?;
    if !r.status().is_success() { return Err(format!("server answered {}", r.status())); }
    let v: serde_json::Value = r.json().await.map_err(|e| e.to_string())?;
    Ok(v.get("accepted").and_then(|x| x.as_u64()).unwrap_or(0))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn endpoints_must_be_https_or_localhost() {
        assert!(check_endpoint("https://lab.example.edu").is_ok());
        assert!(check_endpoint("https://lab.example.edu:8443/x").is_ok());
        assert!(check_endpoint("http://localhost:8787").is_ok());
        assert!(check_endpoint("http://127.0.0.1:8787").is_ok());
        for bad in ["http://lab.example.edu", "ftp://x", "lab.example.edu", "https://", "https://user:pw@lab.example.edu", "http://localhost.evil.com"] { assert!(check_endpoint(bad).is_err(), "{bad}"); }
    }
    #[test]
    fn config_is_off_unless_url_and_strong_key_are_set() {
        assert_eq!(parse_config(r#"{"url":"","key":""}"#).unwrap(), None);
        assert!(parse_config(r#"{"url":"https://a.edu","key":"short"}"#).is_err());
        let c = parse_config(r#"{"url":"https://a.edu/","key":"0123456789abcdef"}"#).unwrap().unwrap();
        assert_eq!(c.url, "https://a.edu"); assert!(parse_config("not json").is_err());
        assert_eq!(parse_target(r#"{"url":"","key":""}"#).unwrap(), None); assert!(matches!(parse_target(r#"{"firebase":true}"#).unwrap(), Some(Target::Firebase(p)) if p.documents.starts_with("https://firestore.googleapis.com/")));
        for bad in [r#"{"firebase":"https://evil.example"}"#, r#"{"firebase":"http://127.0.0.1.evil.example"}"#, r#"{"firebase":"http://127.0.0.1:1@evil.example"}"#, r#"{"firebase":1}"#] { assert!(parse_target(bad).is_err(), "{bad}"); }
    }
}
