//! Admin sign-in (Created by AarushLohit). Only a Firebase account with the server-assigned `admin` claim, or one the owner listed in the `admins`
//! collection, is let in; the app cannot create admins. The token stays in this process until sign-out or exit and is never handed to the page.
use base64::Engine;
use std::time::Duration;

const SIGN_IN_URL: &str = "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword";

pub async fn sign_in(endpoint: &str, api_key: &str, email: &str, password: &str, project: Option<&crate::activity_store::Project>) -> Result<(String, String), String> {
    let body = serde_json::json!({ "email": email.trim(), "password": password, "returnSecureToken": true });
    let r = reqwest::Client::builder().timeout(Duration::from_secs(20)).build().map_err(|e| e.to_string())?
        .post(format!("{endpoint}?key={api_key}")).json(&body).send().await
        .map_err(|_| "Could not reach Firebase. Admin sign-in needs an internet connection.".to_string())?;
    let ok = r.status().is_success();
    let j: serde_json::Value = r.json().await.map_err(|_| "Firebase returned an unreadable response".to_string())?;
    if !ok {
        let m = j["error"]["message"].as_str().unwrap_or("unknown error");
        return Err(match m {
            "INVALID_LOGIN_CREDENTIALS" | "INVALID_PASSWORD" | "EMAIL_NOT_FOUND" | "INVALID_EMAIL" => "Wrong email or password.".into(),
            _ => format!("Firebase refused the sign-in: {m}"),
        });
    }
    let claims: Option<serde_json::Value> = j["idToken"].as_str().and_then(|t| t.split('.').nth(1))
        .and_then(|p| base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(p).ok()).and_then(|b| serde_json::from_slice(&b).ok());
    let claims = claims.ok_or("Firebase returned no readable ID token")?;
    // Same rule as admin() in firebase/firestore.rules.
    let token = j["idToken"].as_str().unwrap_or("").to_string();
    let listed = match project { Some(p) if claims["admin"] != true && claims["role"] != "admin" => crate::activity_store::is_listed_admin(p, claims["user_id"].as_str().unwrap_or(""), &token).await?, _ => false };
    if claims["admin"] != true && claims["role"] != "admin" && !listed { return Err("This account is not an admin.".into()); }
    Ok((claims["email"].as_str().unwrap_or(email.trim()).to_string(), token))
}

#[tauri::command]
pub async fn admin_sign_in(session: tauri::State<'_, crate::activity_store::AdminSession>, email: String, password: String) -> Result<String, String> {
    let key = crate::google_auth::firebase_api_key().ok_or("Firebase is not configured in this build")?;
    let (who, token) = sign_in(SIGN_IN_URL, &key, &email, &password, Some(&crate::activity_store::Project::new(None)?)).await?;
    *session.0.lock().map_err(|e| e.to_string())? = Some(token);
    Ok(who)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    fn run(status: &str, body: String) -> Result<String, String> {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", l.local_addr().unwrap());
        let status = status.to_string();
        let server = std::thread::spawn(move || {
            let (mut s, _) = l.accept().unwrap();
            let _ = s.read(&mut [0u8; 4096]);
            write!(s, "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
        });
        let out = tauri::async_runtime::block_on(sign_in(&url, "k", "a@example.invalid", "pw", None)).map(|r| r.0);
        server.join().unwrap();
        out
    }
    fn token(claims: serde_json::Value) -> String {
        serde_json::json!({ "idToken": format!("h.{}.s", base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(claims.to_string())) }).to_string()
    }

    #[test] fn only_an_admin_claim_gets_in() {
        for c in [serde_json::json!({ "admin": true, "email": "a@example.invalid" }), serde_json::json!({ "role": "admin", "email": "a@example.invalid" })] {
            assert_eq!(run("200 OK", token(c)).unwrap(), "a@example.invalid");
        }
        for c in [serde_json::json!({}), serde_json::json!({ "admin": "true" }), serde_json::json!({ "admin": false }), serde_json::json!({ "role": "faculty" })] {
            assert!(run("200 OK", token(c.clone())).unwrap_err().contains("not an admin"), "{c}");
        }
    }
    #[test] fn refusals_and_bad_tokens_are_errors() {
        let refused = serde_json::json!({ "error": { "message": "INVALID_LOGIN_CREDENTIALS" } }).to_string();
        assert_eq!(run("400 Bad Request", refused).unwrap_err(), "Wrong email or password.");
        assert!(run("200 OK", "{}".into()).unwrap_err().contains("no readable ID token"));
    }
}
