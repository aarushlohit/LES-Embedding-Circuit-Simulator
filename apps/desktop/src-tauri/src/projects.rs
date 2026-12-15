//! Local project workspace: <app-data>/projects/<name>/{project.json, diagram.json, tuning.json}.
//! Names are validated, file names are fixed, writes are atomic (temp + fsync + rename).
//! Never deletes anything. Folder-based layout only; .lesproj ZIP import/export not yet implemented.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::Manager;

pub const FILES: [&str; 3] = ["project.json", "diagram.json", "tuning.json"];
pub const MAX_FILE: usize = 1_000_000;

pub fn valid_name(n: &str) -> bool {
    !n.is_empty() && n.len() <= 64 && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == ' ')
        && !n.starts_with(' ') && !n.ends_with(' ')
}

pub fn atomic_write(path: &Path, data: &[u8]) -> std::io::Result<()> {
    let tmp = path.with_extension("tmp-les");
    {
        let mut f = std::fs::File::create(&tmp)?;
        f.write_all(data)?;
        f.sync_all()?;
    }
    std::fs::rename(&tmp, path)
}

pub fn save_to(root: &Path, name: &str, files: &BTreeMap<String, String>) -> Result<(), String> {
    if !valid_name(name) {
        return Err("invalid project name".into());
    }
    for (k, v) in files {
        if !FILES.contains(&k.as_str()) {
            return Err(format!("file {k} is not part of the project layout"));
        }
        if v.len() > MAX_FILE {
            return Err(format!("{k} exceeds {MAX_FILE} bytes"));
        }
        serde_json::from_str::<serde_json::Value>(v).map_err(|e| format!("{k} is not valid JSON: {e}"))?;
    }
    let dir = root.join(name);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    for (k, v) in files {
        atomic_write(&dir.join(k), v.as_bytes()).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn load_from(root: &Path, name: &str) -> Result<BTreeMap<String, String>, String> {
    if !valid_name(name) {
        return Err("invalid project name".into());
    }
    let dir = root.join(name);
    let mut out = BTreeMap::new();
    for f in FILES {
        let p = dir.join(f);
        if let Ok(meta) = std::fs::symlink_metadata(&p) {
            if !meta.is_file() {
                return Err(format!("{f} is not a regular file"));
            }
            if meta.len() as usize > MAX_FILE {
                return Err(format!("{f} too large"));
            }
            out.insert(f.to_string(), std::fs::read_to_string(&p).map_err(|e| e.to_string())?);
        }
    }
    if out.is_empty() {
        return Err("project not found".into());
    }
    Ok(out)
}

fn root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let r = app.path().app_data_dir().map_err(|e| e.to_string())?.join("projects");
    std::fs::create_dir_all(&r).map_err(|e| e.to_string())?;
    Ok(r)
}

#[derive(Serialize, Deserialize)]
pub struct ProjectEntry {
    name: String,
}

#[tauri::command]
pub fn project_list(app: tauri::AppHandle) -> Result<Vec<ProjectEntry>, String> {
    let r = root(&app)?;
    let mut v: Vec<ProjectEntry> = std::fs::read_dir(&r).map_err(|e| e.to_string())?.flatten()
        .filter(|e| e.file_type().map(|t| t.is_dir()).unwrap_or(false))
        .filter_map(|e| e.file_name().into_string().ok()).filter(|n| valid_name(n)).map(|name| ProjectEntry { name }).collect();
    v.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(v)
}

#[tauri::command]
pub fn project_load(app: tauri::AppHandle, name: String) -> Result<BTreeMap<String, String>, String> {
    load_from(&root(&app)?, &name)
}

#[tauri::command]
pub fn project_save(app: tauri::AppHandle, name: String, files: BTreeMap<String, String>) -> Result<(), String> {
    save_to(&root(&app)?, &name, &files)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn names_reject_traversal_and_separators() {
        for bad in ["", "..", "../x", "a/b", "a\\b", " lead", "trail ", "x\0y", &"a".repeat(65)] {
            assert!(!valid_name(bad), "{bad:?}");
        }
        assert!(valid_name("Experiment 01_irrigation-v2"));
    }
    #[test]
    fn save_load_roundtrip_and_refusals() {
        let d = crate::tools::TempDir::new("proj").unwrap();
        let mut f = BTreeMap::new();
        f.insert("diagram.json".to_string(), "{\"version\":1}".to_string());
        save_to(d.path(), "p1", &f).unwrap();
        assert_eq!(load_from(d.path(), "p1").unwrap(), f);
        let mut evil = BTreeMap::new();
        evil.insert("../../etc/passwd".to_string(), "{}".to_string());
        assert!(save_to(d.path(), "p1", &evil).is_err());
        let mut notjson = BTreeMap::new();
        notjson.insert("project.json".to_string(), "{oops".to_string());
        assert!(save_to(d.path(), "p1", &notjson).is_err());
        assert_eq!(load_from(d.path(), "p1").unwrap(), f, "failed save must not corrupt existing data");
        assert!(load_from(d.path(), "../p1").is_err());
    }
}

/// Export a text artifact (CSV/JSON) to <Downloads>/LES-exports/<name>. Name is validated; returns the path.
#[tauri::command]
pub fn export_text(app: tauri::AppHandle, file_name: String, content: String) -> Result<String, String> {
    let ok = file_name.len() <= 96
        && (file_name.ends_with(".csv") || file_name.ends_with(".json"))
        && file_name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
        && !file_name.starts_with('.') && !file_name.contains("..");
    if !ok {
        return Err("invalid export file name".into());
    }
    if content.len() > 64 * 1024 * 1024 {
        return Err("export too large".into());
    }
    let dir = app.path().download_dir().map_err(|e| e.to_string())?.join("LES-exports");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let p = dir.join(&file_name);
    atomic_write(&p, content.as_bytes()).map_err(|e| e.to_string())?;
    Ok(p.display().to_string())
}
