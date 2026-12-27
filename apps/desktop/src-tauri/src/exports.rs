// Fixed-format desktop exports. Created by AarushLohit
use std::io::{Cursor, Write};
use tauri::Manager;

fn save(app: &tauri::AppHandle, name: &str, bytes: &[u8]) -> Result<String, String> {
    let dir = crate::projects::export_dir(app)?;
    crate::projects::export_to(&dir, name, bytes).map(|p| p.display().to_string())
}

#[tauri::command]
pub async fn export_png(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err("expected PNG bytes".into());
    };
    if data.len() > 8 * 1024 * 1024 || !data.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("expected a PNG up to 8 MiB".into());
    }
    let bytes = data.clone();
    tauri::async_runtime::spawn_blocking(move || save(&app, "graph.png", &bytes))
        .await
        .map_err(|e| e.to_string())?
}

/// A practicum record is a .docx (ZIP): require the local-file signature and a sane size before writing anything.
fn check_record(data: &[u8]) -> Result<(), String> {
    if data.len() > 32 * 1024 * 1024 || !data.starts_with(b"PK\x03\x04") {
        return Err("expected a .docx (zip) up to 32 MiB".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn export_record(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<String, String> {
    save_docx(app, request, "practicum-record.docx").await
}

#[tauri::command]
pub async fn export_exam_report(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    save_docx(app, request, "exam-report.docx").await
}

async fn save_docx(app: tauri::AppHandle, request: tauri::ipc::Request<'_>, name: &'static str) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err("expected .docx bytes".into());
    };
    check_record(data)?;
    let bytes = data.clone();
    tauri::async_runtime::spawn_blocking(move || save(&app, name, &bytes))
        .await
        .map_err(|e| e.to_string())?
}

fn archive(context: &str, prompt: &str) -> Result<Vec<u8>, String> {
    if context.len() + prompt.len() > 2 * 1024 * 1024 {
        return Err("context exceeds 2 MiB".into());
    }
    serde_json::from_str::<serde_json::Value>(context).map_err(|e| e.to_string())?;
    let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    for (name, text) in [("context.json", context), ("prompt.md", prompt)] {
        writer
            .start_file(name, options)
            .map_err(|e| e.to_string())?;
        writer
            .write_all(text.as_bytes())
            .map_err(|e| e.to_string())?;
    }
    Ok(writer.finish().map_err(|e| e.to_string())?.into_inner())
}

#[tauri::command]
pub async fn export_context(
    app: tauri::AppHandle,
    context: String,
    prompt: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        save(&app, "les-agent-context.zip", &archive(&context, &prompt)?)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[test]
fn context_entries_round_trip() {
    use std::io::Read;
    let bytes = archive("{}", "Created by AarushLohit").unwrap();
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
    assert_eq!(zip.len(), 2);
    for (name, expected) in [
        ("context.json", "{}"),
        ("prompt.md", "Created by AarushLohit"),
    ] {
        let mut text = String::new();
        zip.by_name(name)
            .unwrap()
            .read_to_string(&mut text)
            .unwrap();
        assert_eq!(text, expected);
    }
    assert!(archive("invalid", "").is_err());
}

#[test]
fn record_bytes_are_checked() {
    assert!(check_record(b"PK\x03\x04rest").is_ok());
    assert!(check_record(b"not a zip").is_err());
    assert!(check_record(b"").is_err());
    let big = [b"PK\x03\x04".as_slice(), &vec![0u8; 32 * 1024 * 1024]].concat();
    assert!(check_record(&big).is_err());
}
