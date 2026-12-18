//! Portable `.lesproj` packages (blueprint §6.5, §16). Created by AarushLohit.
//!
//! Format (formatVersion 1): a ZIP (Stored/Deflate only) with
//!   project.json   manifest: formatVersion, name, created, modified, createdWith "Lohit Embedded Studio", credit,
//!                  requiredCapabilities, files [{path, sha256, size}] for EVERY other file, project (the stored
//!                  project.json object)
//!   diagram.json   required; Wokwi-style circuit
//!   tuning.json    optional
//!   README.md, firmware/**, assets/**, results/**   optional, allow-listed text/image types only
//! Import treats the archive as untrusted: everything is validated in memory (bounds, paths, entry types, manifest,
//! hashes, diagram shape) BEFORE anything is written; then the project is created through
//! `projects::create_new`, which commits atomically and never overwrites. The local store currently keeps only
//! project.json / diagram.json / tuning.json, so validated optional files are reported as `notStored`, never
//! silently dropped. Nothing in an archive is ever executed.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::io::{Read, Write};
use std::path::Path;
use tauri::Manager;

pub const FORMAT_VERSION: u32 = 1;
pub const MAX_ARCHIVE: usize = 16 << 20;

/// Import bounds (zip-bomb and resource limits). Tests use smaller values; the app uses `default()`.
pub struct Limits { pub max_archive: usize, pub max_entries: usize, pub max_total: u64, pub max_file: u64, pub max_ratio: u64 }
impl Default for Limits {
    fn default() -> Self { Limits { max_archive: MAX_ARCHIVE, max_entries: 256, max_total: 32 << 20, max_file: 4 << 20, max_ratio: 200 } }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Parsed {
    pub name: String,
    #[serde(skip)]
    pub files: BTreeMap<String, String>,
    pub not_stored: Vec<String>,
    pub required_capabilities: Vec<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Manifest {
    format_version: u32,
    name: String,
    created: String,
    modified: String,
    created_with: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    credit: Option<String>,
    required_capabilities: Vec<String>,
    files: Vec<FileEntry>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    project: Option<serde_json::Value>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct FileEntry { path: String, sha256: String, size: u64 }

fn sha256_hex(b: &[u8]) -> String { Sha256::digest(b).iter().map(|x| format!("{x:02x}")).collect() }

// ---------------- paths and content ----------------

const BLOCKED_EXT: [&str; 30] = ["exe", "dll", "so", "dylib", "sh", "bash", "zsh", "bat", "cmd", "ps1", "psm1", "vbs", "vbe", "wsf",
    "js", "mjs", "cjs", "py", "pyw", "pl", "rb", "php", "jar", "app", "com", "msi", "scr", "lnk", "desktop", "command"];
const TEXT_EXT: [&str; 14] = ["ino", "c", "h", "cpp", "hpp", "cc", "s", "asm", "vhd", "vhdl", "txt", "md", "json", "csv"];
const IMAGE_EXT: [&str; 5] = ["png", "jpg", "jpeg", "gif", "webp"];

#[derive(PartialEq)]
enum Kind { Manifest, Stored, Extra { text: bool } }

fn ext_of(p: &str) -> String { p.rsplit('/').next().unwrap_or("").rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default() }

/// Syntactic path checks shared by files and directory entries (without the trailing '/').
fn check_path(p: &str) -> Result<Vec<&str>, String> {
    if p.is_empty() || p.len() > 200 { return Err(format!("entry name {p:?} is empty or too long")); }
    if p.contains('\\') { return Err(format!("entry {p:?} contains a backslash")); }
    if p.starts_with('/') || p.contains(':') { return Err(format!("entry {p:?} is an absolute path")); }
    let comps: Vec<&str> = p.split('/').collect();
    if comps.iter().any(|c| *c == "..") { return Err(format!("entry {p:?} contains '..'")); }
    if comps.len() > 6 { return Err(format!("entry {p:?} is nested too deeply")); }
    for c in &comps {
        if c.is_empty() || *c == "." { return Err(format!("entry {p:?} has an empty or '.' component")); }
        if c.starts_with('.') { return Err(format!("unknown top-level or hidden entry {p:?}")); }
        if c.len() > 100 || !c.chars().all(|ch| ch.is_ascii_alphanumeric() || "._- ".contains(ch)) {
            return Err(format!("entry {p:?} has characters outside [A-Za-z0-9._- ]"));
        }
    }
    Ok(comps)
}
const EXTRA_DIRS: [&str; 3] = ["firmware", "assets", "results"];

fn classify_file(p: &str) -> Result<Kind, String> {
    let comps = check_path(p)?;
    if comps.len() == 1 {
        return match p {
            "project.json" => Ok(Kind::Manifest),
            "diagram.json" | "tuning.json" => Ok(Kind::Stored),
            "README.md" => Ok(Kind::Extra { text: true }),
            _ => Err(format!("unknown top-level entry {p:?}")),
        };
    }
    if !EXTRA_DIRS.contains(&comps[0]) { return Err(format!("unknown top-level entry {p:?}")); }
    let ext = ext_of(p);
    if BLOCKED_EXT.contains(&ext.as_str()) { return Err(format!("{p:?} is an executable or script; packages may not contain them")); }
    let text = match comps[0] {
        "firmware" => TEXT_EXT.contains(&ext.as_str()),
        "results" => TEXT_EXT.contains(&ext.as_str()) || ext == "png",
        _ => TEXT_EXT.contains(&ext.as_str()) || IMAGE_EXT.contains(&ext.as_str()),
    };
    let image = IMAGE_EXT.contains(&ext.as_str()) && comps[0] != "firmware";
    if !text && !image { return Err(format!("file type of {p:?} is not allowed in {}/", comps[0])); }
    Ok(Kind::Extra { text: !image })
}

fn check_dir(p: &str) -> Result<(), String> {
    let comps = check_path(p)?;
    if !EXTRA_DIRS.contains(&comps[0]) { return Err(format!("unknown top-level entry {:?}", format!("{p}/"))); }
    Ok(())
}

fn check_content(p: &str, data: &[u8], text: bool) -> Result<(), String> {
    const MAGIC: [&[u8]; 8] = [b"\x7fELF", b"MZ", b"#!", b"\xca\xfe\xba\xbe", b"\xfe\xed\xfa", b"\xcf\xfa\xed\xfe", b"\xce\xfa\xed\xfe", b"PK\x03\x04"];
    if MAGIC.iter().any(|m| data.starts_with(m)) { return Err(format!("{p:?} has executable content (binary/script/archive header)")); }
    if text && std::str::from_utf8(data).is_err() { return Err(format!("{p:?} is not valid UTF-8 text")); }
    Ok(())
}

// ---------------- diagram shape (mirrors packages/circuit importWokwi structural rules) ----------------

fn valid_id(s: &str) -> bool { !s.is_empty() && s.len() <= 64 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') }

pub fn validate_diagram(text: &str) -> Result<(), String> {
    let e = |m: String| Err(format!("diagram.json: {m}"));
    if text.len() > crate::projects::MAX_FILE { return e("exceeds 1000000 bytes".into()); }
    let v: serde_json::Value = match serde_json::from_str(text.trim_start_matches('\u{feff}')) { Ok(v) => v, Err(x) => return e(format!("not valid JSON: {x}")) };
    let Some(o) = v.as_object() else { return e("root must be an object".into()) };
    if o.get("version").and_then(|x| x.as_u64()) != Some(1) || !o["version"].is_number() { return e("only version 1 is supported".into()); }
    let (Some(parts), Some(conns)) = (o.get("parts").and_then(|x| x.as_array()), o.get("connections").and_then(|x| x.as_array())) else {
        return e("\"parts\" and \"connections\" must be arrays".into());
    };
    if parts.len() > 500 || conns.len() > 5000 { return e("too many parts or connections".into()); }
    let mut ids = BTreeSet::new();
    for (i, p) in parts.iter().enumerate() {
        let Some(p) = p.as_object() else { return e(format!("parts[{i}] must be an object")) };
        let id = p.get("id").and_then(|x| x.as_str()).unwrap_or("");
        if !valid_id(id) { return e(format!("parts[{i}] has an invalid id")); }
        if !ids.insert(id.to_string()) { return e(format!("duplicate part id {id:?}")); }
        if !p.get("type").is_some_and(|x| x.is_string()) { return e(format!("parts[{i}].type must be a string")); }
        for k in ["top", "left"] {
            if !p.get(k).and_then(|x| x.as_f64()).is_some_and(|x| x.abs() <= 1e6) { return e(format!("parts[{i}].{k} must be a number within ±1e6")); }
        }
        if let Some(r) = p.get("rotate") { if !r.as_f64().is_some_and(|x| x.abs() <= 360.0) { return e(format!("parts[{i}].rotate is invalid")); } }
        if let Some(a) = p.get("attrs") {
            let Some(a) = a.as_object() else { return e(format!("parts[{i}].attrs must be an object")) };
            if a.len() > 64 || a.values().any(|x| !(x.is_string() || x.is_number())) { return e(format!("parts[{i}].attrs values must be strings or numbers")); }
        }
    }
    for (i, c) in conns.iter().enumerate() {
        let Some(c) = c.as_array().filter(|c| (2..=4).contains(&c.len())) else { return e(format!("connections[{i}] must be [from, to, color?, route?]")) };
        for end in &c[..2] {
            let Some((part, _pin)) = end.as_str().and_then(|s| s.split_once(':')) else { return e(format!("connections[{i}] endpoint must be \"part:pin\"")) };
            if !ids.contains(part) { return e(format!("connections[{i}] references unknown part {part:?}")); }
        }
    }
    Ok(())
}

// ---------------- manifest ----------------

fn valid_capability(c: &str) -> bool {
    !c.is_empty() && c.len() <= 64 && c.chars().all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || ":._-".contains(ch))
        && c.chars().next().is_some_and(|ch| ch.is_ascii_alphanumeric())
}
fn valid_timestamp(t: &str) -> bool { !t.is_empty() && t.len() <= 40 && t.chars().all(|c| c.is_ascii_digit() || "TZ:+-.".contains(c)) }

/// RFC 3339 UTC timestamp (seconds) without external crates.
fn rfc3339(t: std::time::SystemTime) -> String {
    let s = t.duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) as i64;
    let (days, rem) = (s.div_euclid(86_400), s.rem_euclid(86_400));
    // civil-from-days (H. Hinnant)
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z", rem / 3600, rem % 3600 / 60, rem % 60)
}

// ---------------- export ----------------

/// Build a `.lesproj` from a stored project's files (project.json, diagram.json, tuning.json).
pub fn build(name: &str, files: &BTreeMap<String, String>, now: std::time::SystemTime) -> Result<Vec<u8>, String> {
    if !crate::projects::valid_name(name) { return Err("invalid project name".into()); }
    let diagram = files.get("diagram.json").ok_or("project has no diagram.json; save the circuit first")?;
    validate_diagram(diagram)?;
    let project: Option<serde_json::Value> = files.get("project.json").and_then(|s| serde_json::from_str(s).ok()).filter(|v: &serde_json::Value| v.is_object());
    let get = |k: &str| project.as_ref().and_then(|p| p.get(k));
    let stamp = rfc3339(now);
    let created = get("created").and_then(|v| v.as_str()).filter(|s| valid_timestamp(s)).map(str::to_string).unwrap_or_else(|| stamp.clone());
    let required_capabilities: Vec<String> = match get("requiredCapabilities").and_then(|v| v.as_array()) {
        Some(a) => a.iter().filter_map(|v| v.as_str()).filter(|s| valid_capability(s)).map(str::to_string).collect(),
        None => get("engine").and_then(|v| v.as_str()).map(|e| format!("engine:{e}")).filter(|c| valid_capability(c)).into_iter().collect(),
    };
    let mut payload: Vec<(&str, &[u8])> = vec![("diagram.json", diagram.as_bytes())];
    if let Some(t) = files.get("tuning.json") { payload.push(("tuning.json", t.as_bytes())); }
    let manifest = Manifest {
        format_version: FORMAT_VERSION, name: name.to_string(), created, modified: stamp,
        created_with: crate::PRODUCT.to_string(), credit: Some(crate::CREDIT.to_string()), required_capabilities,
        files: payload.iter().map(|(p, d)| FileEntry { path: p.to_string(), sha256: sha256_hex(d), size: d.len() as u64 }).collect(),
        project,
    };
    let mj = serde_json::to_vec_pretty(&manifest).map_err(|e| e.to_string())?;
    let mut w = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let opt = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated).unix_permissions(0o644);
    for (p, d) in std::iter::once(("project.json", mj.as_slice())).chain(payload) {
        w.start_file(p, opt).map_err(|e| e.to_string())?;
        w.write_all(d).map_err(|e| e.to_string())?;
    }
    Ok(w.finish().map_err(|e| e.to_string())?.into_inner())
}

// ---------------- import ----------------

/// Validate an untrusted `.lesproj` completely in memory. Writes nothing.
pub fn parse(bytes: &[u8], l: &Limits) -> Result<Parsed, String> {
    if bytes.len() > l.max_archive { return Err(format!("archive too large ({} bytes; limit {})", bytes.len(), l.max_archive)); }
    let mut z = zip::ZipArchive::new(std::io::Cursor::new(bytes)).map_err(|e| format!("not a valid ZIP archive: {e}"))?;
    if z.has_duplicate_names() { return Err("archive contains duplicate entry names".into()); }
    if z.len() > l.max_entries { return Err(format!("archive has too many entries ({}; limit {})", z.len(), l.max_entries)); }

    // pass 1: metadata only — names, types, declared sizes; nothing is decompressed yet
    let mut seen = BTreeSet::new();
    let mut plan: Vec<(usize, String, Kind)> = Vec::new();
    let mut total: u64 = 0;
    for i in 0..z.len() {
        let f = z.by_index_raw(i).map_err(|e| format!("entry {i}: {e}"))?;
        let name = std::str::from_utf8(f.name_raw()).map_err(|_| format!("entry {i} name is not UTF-8"))?.to_string();
        if !seen.insert(name.trim_end_matches('/').to_lowercase()) { return Err(format!("duplicate entry name {name:?} (names are compared case-insensitively)")); }
        if f.is_symlink() { return Err(format!("entry {name:?} is a symlink; links are not allowed")); }
        if f.encrypted() { return Err(format!("entry {name:?} is encrypted")); }
        if let Some(mode) = f.unix_mode() {
            let ty = mode & 0o170000;
            if ty != 0 && ty != 0o100000 && ty != 0o040000 { return Err(format!("entry {name:?} is not a regular file or directory")); }
            if !f.is_dir() && mode & 0o111 != 0 { return Err(format!("entry {name:?} has executable permission bits")); }
        }
        if f.is_dir() { check_dir(name.trim_end_matches('/'))?; continue; }
        let kind = classify_file(&name)?;
        if !matches!(f.compression(), zip::CompressionMethod::Stored | zip::CompressionMethod::Deflated) {
            return Err(format!("entry {name:?} uses an unsupported compression method"));
        }
        let (size, csize) = (f.size(), f.compressed_size());
        if size > l.max_file { return Err(format!("entry {name:?} exceeds the per-file limit ({size} > {} bytes)", l.max_file)); }
        total = total.saturating_add(size);
        if total > l.max_total { return Err(format!("total uncompressed size exceeds {} bytes", l.max_total)); }
        if size > 1024 && size / csize.max(1) > l.max_ratio { return Err(format!("entry {name:?} compression ratio exceeds {}:1 (possible zip bomb)", l.max_ratio)); }
        if matches!(kind, Kind::Manifest | Kind::Stored) && size > crate::projects::MAX_FILE as u64 {
            return Err(format!("{name} exceeds the per-file limit of {} bytes", crate::projects::MAX_FILE));
        }
        plan.push((i, name, kind));
    }

    // pass 2: decompress with hard caps (declared sizes may lie); CRC is verified by the reader at EOF
    let mut data: BTreeMap<String, (Vec<u8>, Kind)> = BTreeMap::new();
    let mut actual_total: u64 = 0;
    for (i, name, kind) in plan {
        let mut f = z.by_index(i).map_err(|e| format!("{name}: {e}"))?;
        let (declared, csize) = (f.size(), f.compressed_size());
        let mut buf = Vec::new();
        (&mut f).take(l.max_file + 1).read_to_end(&mut buf).map_err(|e| format!("{name}: {e}"))?;
        let n = buf.len() as u64;
        if n > l.max_file { return Err(format!("entry {name:?} exceeds the per-file limit")); }
        if n != declared { return Err(format!("entry {name:?} size does not match its header")); }
        actual_total += n;
        if actual_total > l.max_total { return Err(format!("total uncompressed size exceeds {} bytes", l.max_total)); }
        if n > 1024 && n / csize.max(1) > l.max_ratio { return Err(format!("entry {name:?} compression ratio exceeds {}:1", l.max_ratio)); }
        if let Kind::Extra { text } = kind { check_content(&name, &buf, text)?; }
        data.insert(name, (buf, kind));
    }

    // manifest
    let (mbytes, _) = data.remove("project.json").ok_or("archive has no project.json manifest")?;
    let m: Manifest = serde_json::from_slice(&mbytes).map_err(|e| format!("project.json manifest is invalid: {e}"))?;
    if m.format_version != FORMAT_VERSION { return Err(format!("unsupported formatVersion {} (this version reads {FORMAT_VERSION})", m.format_version)); }
    if m.created_with != crate::PRODUCT { return Err(format!("manifest createdWith must be {:?}", crate::PRODUCT)); }
    if m.credit.as_deref().is_some_and(|c| c != crate::CREDIT) { return Err("manifest credit does not match".into()); }
    if !crate::projects::valid_name(&m.name) { return Err("manifest name is not a valid project name".into()); }
    if !valid_timestamp(&m.created) || !valid_timestamp(&m.modified) { return Err("manifest created/modified must be timestamps".into()); }
    if m.required_capabilities.len() > 32 || !m.required_capabilities.iter().all(|c| valid_capability(c)) {
        return Err("manifest requiredCapabilities must be up to 32 lowercase identifiers".into());
    }
    if m.project.as_ref().is_some_and(|p| !p.is_object()) { return Err("manifest project must be an object".into()); }
    let mut listed = BTreeSet::new();
    for fe in &m.files {
        if !listed.insert(fe.path.clone()) { return Err(format!("manifest lists {:?} twice", fe.path)); }
        if fe.sha256.len() != 64 || !fe.sha256.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) {
            return Err(format!("manifest sha256 for {:?} must be 64 lowercase hex digits", fe.path));
        }
        let Some((d, _)) = data.get(&fe.path) else { return Err(format!("manifest lists {:?} but it is missing from the archive", fe.path)) };
        if d.len() as u64 != fe.size { return Err(format!("{:?} size does not match the manifest", fe.path)); }
        if sha256_hex(d) != fe.sha256 { return Err(format!("hash mismatch for {:?}", fe.path)); }
    }
    if let Some(extra) = data.keys().find(|k| !listed.contains(*k)) { return Err(format!("{extra:?} is in the archive but not listed in the manifest")); }

    // stored files
    let text = |k: &str, d: Vec<u8>| String::from_utf8(d).map_err(|_| format!("{k} is not valid UTF-8"));
    let mut files = BTreeMap::new();
    let mut not_stored = Vec::new();
    for (k, (d, kind)) in data {
        if kind == Kind::Stored { files.insert(k.clone(), text(&k, d)?); } else { not_stored.push(k); }
    }
    let diagram = files.get("diagram.json").ok_or("archive has no diagram.json")?;
    validate_diagram(diagram)?;
    if let Some(t) = files.get("tuning.json") { serde_json::from_str::<serde_json::Value>(t).map_err(|e| format!("tuning.json is not valid JSON: {e}"))?; }
    let project = m.project.unwrap_or_else(|| serde_json::json!({ "schemaVersion": 1 }));
    files.insert("project.json".into(), serde_json::to_string_pretty(&project).map_err(|e| e.to_string())?);
    Ok(Parsed { name: m.name, files, not_stored, required_capabilities: m.required_capabilities })
}

/// Validate, then create a new project under `root` (never overwrites; `name-2`, ... on collision).
pub fn import_to(root: &Path, bytes: &[u8], l: &Limits) -> Result<Parsed, String> {
    let mut p = parse(bytes, l)?;
    let files = p.files.clone();
    let final_name = crate::projects::create_new(root, &p.name, &|name: &str| {
        let mut f = files.clone();
        let mut pj: serde_json::Value = serde_json::from_str(&f["project.json"]).map_err(|e| e.to_string())?;
        pj["name"] = serde_json::Value::String(name.to_string());
        f.insert("project.json".into(), serde_json::to_string_pretty(&pj).map_err(|e| e.to_string())?);
        Ok(f)
    })?;
    p.name = final_name;
    Ok(p)
}

// ---------------- Tauri commands ----------------

/// Export a stored project as `<Downloads>/LES-exports/<name>.lesproj` (never overwrites); returns the path.
#[tauri::command]
pub async fn project_export_lesproj(app: tauri::AppHandle, name: String) -> Result<String, String> {
    let r = crate::projects::root(&app)?;
    let dir = crate::projects::export_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let files = crate::projects::load_from(&r, &name)?;
        let bytes = build(&name, &files, std::time::SystemTime::now())?;
        crate::projects::export_to(&dir, &format!("{}.lesproj", name.replace(' ', "_")), &bytes)
    }).await.map_err(|e| e.to_string())?.map(|p| p.display().to_string())
}

/// Validate an archive WITHOUT writing anything, so the UI can tell the user what will not be kept before they commit to an import.
#[tauri::command]
pub async fn project_preview_lesproj(request: tauri::ipc::Request<'_>) -> Result<Preview, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("expected the archive as raw bytes".into()) };
    if bytes.len() > MAX_ARCHIVE { return Err(format!("archive too large (limit {MAX_ARCHIVE} bytes)")); }
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || preview(&bytes, &Limits::default())).await.map_err(|e| e.to_string())?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preview { pub name: String, pub not_stored: Vec<String>, pub required_capabilities: Vec<String> }

pub fn preview(bytes: &[u8], l: &Limits) -> Result<Preview, String> {
    let p = parse(bytes, l)?;
    Ok(Preview { name: p.name, not_stored: p.not_stored, required_capabilities: p.required_capabilities })
}

/// Import a `.lesproj` whose bytes the user picked in the UI (raw IPC body, capped). Returns the created project.
#[tauri::command]
pub async fn project_import_lesproj(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<Parsed, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("expected the archive as raw bytes".into()) };
    if bytes.len() > MAX_ARCHIVE { return Err(format!("archive too large (limit {MAX_ARCHIVE} bytes)")); }
    let bytes = bytes.clone();
    let r = crate::projects::root(&app)?;
    tauri::async_runtime::spawn_blocking(move || import_to(&r, &bytes, &Limits::default())).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
#[path = "lesproj_tests.rs"]
mod tests;
