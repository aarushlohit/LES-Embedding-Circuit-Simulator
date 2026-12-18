//! `.lesproj` import/export tests: every rejection is exercised with a crafted archive. Created by AarushLohit.
use super::*;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::Write;
use zip::write::SimpleFileOptions;

const FILE: u32 = 0o644;
const SYMLINK: u32 = 1;

fn hex(b: &[u8]) -> String { Sha256::digest(b).iter().map(|x| format!("{x:02x}")).collect() }
fn diagram() -> String {
    r#"{"version":1,"author":"t","parts":[{"type":"wokwi-led","id":"led1","top":0,"left":0,"attrs":{"color":"red"}},{"type":"wokwi-resistor","id":"r1","top":5,"left":5}],"connections":[["led1:A","r1:1","green",[]]]}"#.into()
}
fn manifest(listed: &[(&str, Vec<u8>)]) -> Value {
    json!({
        "formatVersion": 1, "name": "imported", "created": "2026-12-16T00:00:00Z", "modified": "2026-12-16T00:00:00Z",
        "createdWith": "Lohit Embedded Studio", "credit": "Created by AarushLohit", "requiredCapabilities": ["engine:avr"],
        "files": listed.iter().map(|(p, d)| json!({"path": p, "sha256": hex(d), "size": d.len()})).collect::<Vec<_>>(),
        "project": {"schemaVersion": 1, "name": "imported", "engine": "avr"}
    })
}
/// Raw archive writer: entries are (name, data, mode) where mode is FILE-style permissions or SYMLINK.
fn zip_raw(entries: &[(String, Vec<u8>, u32)]) -> Vec<u8> {
    let mut w = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (n, d, m) in entries {
        if *m == SYMLINK { w.add_symlink(n.as_str(), String::from_utf8_lossy(d), SimpleFileOptions::default()).unwrap(); continue; }
        if n.ends_with('/') { w.add_directory(n.as_str(), SimpleFileOptions::default()).unwrap(); continue; }
        w.start_file(n.as_str(), SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated).unix_permissions(*m)).unwrap();
        w.write_all(d).unwrap();
    }
    w.finish().unwrap().into_inner()
}
/// A package with a correct manifest for diagram.json + `extra`, after `edit` is applied to the manifest.
fn pkg_with(extra: &[(&str, &[u8], u32)], edit: impl FnOnce(&mut Value)) -> Vec<u8> {
    let mut listed: Vec<(&str, Vec<u8>)> = vec![("diagram.json", diagram().into_bytes())];
    for (n, d, m) in extra { if *m != SYMLINK && !n.ends_with('/') { listed.push((n, d.to_vec())); } }
    let mut m = manifest(&listed);
    edit(&mut m);
    let mut entries = vec![("project.json".to_string(), serde_json::to_vec(&m).unwrap(), FILE), ("diagram.json".to_string(), diagram().into_bytes(), FILE)];
    for (n, d, mode) in extra { entries.push((n.to_string(), d.to_vec(), *mode)); }
    zip_raw(&entries)
}
fn pkg(extra: &[(&str, &[u8])]) -> Vec<u8> {
    let e: Vec<(&str, &[u8], u32)> = extra.iter().map(|(n, d)| (*n, *d, FILE)).collect();
    pkg_with(&e, |_| {})
}
fn rejects(bytes: &[u8], l: &Limits, why: &str) {
    match parse(bytes, l) {
        Ok(p) => panic!("accepted an archive that must be rejected ({why}): {p:?}"),
        Err(e) => assert!(e.to_lowercase().contains(&why.to_lowercase()), "rejected for the wrong reason: wanted {why:?}, got {e:?}"),
    }
}
fn d() -> Limits { Limits::default() }

#[test]
fn well_formed_package_is_accepted_and_extras_are_reported_not_stored() {
    let p = parse(&pkg(&[("firmware/main.ino", b"void setup(){}\nvoid loop(){}\n"), ("README.md", b"# hi\n"), ("tuning.json", b"{\"kp\":1}")]), &d()).unwrap();
    assert_eq!(p.name, "imported");
    assert_eq!(p.files.keys().collect::<Vec<_>>(), ["diagram.json", "project.json", "tuning.json"]);
    assert_eq!(p.files["diagram.json"], diagram());
    assert_eq!(p.not_stored, vec!["README.md".to_string(), "firmware/main.ino".to_string()]);
    assert_eq!(p.required_capabilities, vec!["engine:avr".to_string()]);
}

#[test]
fn archive_size_cap() { rejects(&pkg(&[]), &Limits { max_archive: 100, ..d() }, "archive too large"); }
#[test]
fn entry_count_cap() {
    let b = pkg(&[("firmware/a.c", b"a"), ("firmware/b.c", b"b"), ("firmware/c.c", b"c")]);
    rejects(&b, &Limits { max_entries: 3, ..d() }, "too many entries");
}
#[test]
fn total_uncompressed_cap() {
    let x = vec![b'x'; 3000];
    rejects(&pkg(&[("firmware/a.c", &x), ("firmware/b.c", &x)]), &Limits { max_total: 5000, max_ratio: 1_000_000, ..d() }, "total uncompressed");
}
#[test]
fn per_file_cap() {
    let x = vec![b'x'; 6000];
    rejects(&pkg(&[("firmware/a.c", &x)]), &Limits { max_file: 5000, max_ratio: 1_000_000, ..d() }, "per-file");
}
#[test]
fn zip_bomb_compression_ratio_cap() {
    let zeros = vec![b'0'; 900_000];
    rejects(&pkg(&[("results/run.csv", &zeros)]), &d(), "compression ratio");
}
#[test]
fn absolute_paths() {
    rejects(&pkg(&[("/etc/passwd", b"x")]), &d(), "absolute path");
    rejects(&pkg(&[("C:/x.c", b"x")]), &d(), "absolute path");
}
#[test]
fn parent_traversal() {
    rejects(&pkg(&[("firmware/../x.c", b"x")]), &d(), "'..'");
    rejects(&pkg(&[("../x.c", b"x")]), &d(), "'..'");
}
#[test]
fn backslashes() { rejects(&pkg(&[("firmware\\a.c", b"x")]), &d(), "backslash"); }
#[test]
fn symlink_entries() { rejects(&pkg_with(&[("firmware/link.c", b"/etc/passwd", SYMLINK)], |_| {}), &d(), "symlink"); }
#[cfg(unix)] // the zip writer only records Unix mode bits when run on a Unix host; the reader check itself is platform-independent
#[test]
fn executable_permission_bits() { rejects(&pkg_with(&[("firmware/a.c", b"int x;", 0o755)], |_| {}), &d(), "executable"); }
#[test]
fn exact_duplicate_names() {
    // the writer refuses duplicates, so write a distinct name and patch it in the local and central headers
    let mut b = pkg(&[("firmware/a.c", b"one"), ("firmware/b.c", b"two")]);
    let (from, to) = (b"firmware/b.c", b"firmware/a.c");
    let mut i = 0;
    while i + from.len() <= b.len() { if &b[i..i + from.len()] == from { b[i..i + from.len()].copy_from_slice(to); } i += 1; }
    rejects(&b, &d(), "duplicate");
}
#[test]
fn case_insensitive_duplicate_names() {
    rejects(&pkg(&[("firmware/Main.c", b"one"), ("firmware/main.C", b"two")]), &d(), "duplicate");
    rejects(&pkg(&[("Diagram.json", b"{}")]), &d(), "duplicate");
}
#[test]
fn unknown_top_level_entries() {
    rejects(&pkg(&[("evil.json", b"{}")]), &d(), "unknown top-level");
    rejects(&pkg(&[("history/x.json", b"{}")]), &d(), "unknown top-level");
    rejects(&pkg(&[("node_modules/", b"")]), &d(), "unknown top-level");
    rejects(&pkg(&[(".hidden", b"x")]), &d(), "unknown top-level");
}
#[test]
fn executables_and_scripts_by_extension_and_layout() {
    for n in ["firmware/run.sh", "assets/setup.exe", "firmware/boot.py", "results/x.bat", "firmware/lib.so", "assets/x.js", "README.sh"] {
        let why = if n == "README.sh" { "unknown top-level" } else { "executable or script" };
        rejects(&pkg(&[(n, b"x")]), &d(), why);
    }
    rejects(&pkg(&[("firmware/a.bin", b"x")]), &d(), "not allowed");
    rejects(&pkg(&[("assets/notes.svg", b"<svg/>")]), &d(), "not allowed");
}
#[test]
fn executable_content_behind_an_innocent_extension() {
    rejects(&pkg(&[("firmware/a.c", b"\x7fELF\x02\x01\x01")]), &d(), "executable content");
    rejects(&pkg(&[("firmware/b.ino", b"#!/bin/sh\nrm -rf ~\n")]), &d(), "executable content");
    rejects(&pkg(&[("assets/c.png", b"MZ\x90\x00")]), &d(), "executable content");
    rejects(&pkg(&[("firmware/d.c", b"\xff\xfe\x00bad utf8")]), &d(), "utf-8");
}
#[test]
fn manifest_schema_mismatches() {
    rejects(&pkg_with(&[], |m| m["formatVersion"] = json!(2)), &d(), "formatVersion");
    rejects(&pkg_with(&[], |m| m["createdWith"] = json!("Other Tool")), &d(), "createdWith");
    rejects(&pkg_with(&[], |m| m["credit"] = json!("someone else")), &d(), "credit");
    rejects(&pkg_with(&[], |m| m["extra"] = json!(1)), &d(), "manifest");
    rejects(&pkg_with(&[], |m| m["name"] = json!("../x")), &d(), "name");
    rejects(&pkg_with(&[], |m| m["requiredCapabilities"] = json!(["ok", "Bad Cap!"])), &d(), "capabilit");
    rejects(&pkg_with(&[], |m| m["files"].as_array_mut().unwrap().push(json!({"path": "tuning.json", "sha256": hex(b"{}"), "size": 2}))), &d(), "missing");
    rejects(&pkg_with(&[], |m| m["files"] = json!([])), &d(), "not listed");
    rejects(&pkg_with(&[], |m| m["files"][0]["size"] = json!(1)), &d(), "size");
    rejects(&pkg_with(&[], |m| m["project"] = json!([1])), &d(), "project");
    rejects(&zip_raw(&[("diagram.json".into(), diagram().into_bytes(), FILE)]), &d(), "project.json");
    rejects(&zip_raw(&[("project.json".into(), b"{not json".to_vec(), FILE), ("diagram.json".into(), diagram().into_bytes(), FILE)]), &d(), "manifest");
    let no_diagram = { let m = manifest(&[]); zip_raw(&[("project.json".into(), serde_json::to_vec(&m).unwrap(), FILE)]) };
    rejects(&no_diagram, &d(), "diagram.json");
}
#[test]
fn hash_mismatch() {
    rejects(&pkg_with(&[], |m| m["files"][0]["sha256"] = json!(hex(b"something else"))), &d(), "hash mismatch");
    rejects(&pkg_with(&[], |m| m["files"][0]["sha256"] = json!("ABC")), &d(), "sha256");
}
#[test]
fn diagram_that_fails_circuit_validation() {
    let bad = |text: &str| {
        let m = manifest(&[("diagram.json", text.as_bytes().to_vec())]);
        zip_raw(&[("project.json".into(), serde_json::to_vec(&m).unwrap(), FILE), ("diagram.json".into(), text.as_bytes().to_vec(), FILE)])
    };
    for t in [
        "[1]",
        r#"{"version":2,"parts":[],"connections":[]}"#,
        r#"{"version":1,"parts":{},"connections":[]}"#,
        r#"{"version":1,"parts":[{"type":"wokwi-led","id":"a b","top":0,"left":0}],"connections":[]}"#,
        r#"{"version":1,"parts":[{"type":"wokwi-led","id":"a","top":0,"left":0},{"type":"wokwi-led","id":"a","top":0,"left":0}],"connections":[]}"#,
        r#"{"version":1,"parts":[{"type":"wokwi-led","id":"a","top":"0","left":0}],"connections":[]}"#,
        r#"{"version":1,"parts":[{"type":"wokwi-led","id":"a","top":0,"left":0,"attrs":{"x":[1]}}],"connections":[]}"#,
        r#"{"version":1,"parts":[{"type":"wokwi-led","id":"a","top":0,"left":0}],"connections":[["a:A","ghost:1"]]}"#,
        r#"{"version":1,"parts":[{"type":"wokwi-led","id":"a","top":0,"left":0}],"connections":[["a:A"]]}"#,
    ] { rejects(&bad(t), &d(), "diagram.json"); }
}

#[cfg(unix)]
#[test]
fn round_trip_through_the_project_store_and_name_collisions() {
    let src = crate::tools::TempDir::new("lp-src").unwrap();
    let mut f = BTreeMap::new();
    f.insert("project.json".to_string(), r#"{"schemaVersion":1,"name":"exp 1","engine":"avr","board":"arduino-uno"}"#.to_string());
    f.insert("diagram.json".to_string(), diagram());
    f.insert("tuning.json".to_string(), r#"{"kp":1.5}"#.to_string());
    crate::projects::save_to(src.path(), "exp 1", &f).unwrap();
    let stored = crate::projects::load_from(src.path(), "exp 1").unwrap();
    let bytes = build("exp 1", &stored, std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_765_843_200)).unwrap();

    let dst = crate::tools::TempDir::new("lp-dst").unwrap();
    let a = import_to(dst.path(), &bytes, &d()).unwrap();
    assert_eq!(a.name, "exp 1");
    assert_eq!(a.required_capabilities, vec!["engine:avr".to_string()]);
    let got = crate::projects::load_from(dst.path(), "exp 1").unwrap();
    assert_eq!(got["diagram.json"], f["diagram.json"]);
    assert_eq!(got["tuning.json"], f["tuning.json"]);
    let pj: Value = serde_json::from_str(&got["project.json"]).unwrap();
    assert_eq!(pj, serde_json::from_str::<Value>(&f["project.json"]).unwrap());
    // importing again never overwrites: it claims the next free name
    let b = import_to(dst.path(), &bytes, &d()).unwrap();
    assert_eq!(b.name, "exp 1-2");
    assert_eq!(serde_json::from_str::<Value>(&crate::projects::load_from(dst.path(), "exp 1-2").unwrap()["project.json"]).unwrap()["name"], "exp 1-2");
    assert_eq!(crate::projects::list_in(dst.path()).unwrap(), vec!["exp 1".to_string(), "exp 1-2".to_string()]);
    // the manifest carries the product identity and hashes
    let m: Value = { let mut z = zip::ZipArchive::new(std::io::Cursor::new(&bytes)).unwrap(); let mut s = String::new();
        std::io::Read::read_to_string(&mut z.by_name("project.json").unwrap(), &mut s).unwrap(); serde_json::from_str(&s).unwrap() };
    assert_eq!(m["formatVersion"], 1);
    assert_eq!(m["createdWith"], "Lohit Embedded Studio");
    assert_eq!(m["modified"], "2025-12-16T00:00:00Z");
    assert_eq!(m["files"].as_array().unwrap().len(), 2);
}

#[cfg(unix)]
#[test]
fn rejected_import_writes_nothing_and_stale_import_temps_stay_invisible() {
    let dst = crate::tools::TempDir::new("lp-rej").unwrap();
    let root = dst.path().join("projects");
    assert!(import_to(&root, &pkg(&[("firmware/run.sh", b"x")]), &d()).is_err());
    assert!(!root.exists(), "a rejected import must not touch the disk");
    // a crashed import leaves only a hidden temp tree; it is not listed and is cleaned by the next import
    std::fs::create_dir_all(root.join(".tmp-import-dead").join("g-00000001")).unwrap();
    std::fs::write(root.join(".tmp-import-dead").join("g-00000001").join("diagram.json"), "{}").unwrap();
    assert!(crate::projects::list_in(&root).unwrap().is_empty());
    import_to(&root, &pkg(&[]), &d()).unwrap();
    assert!(!root.join(".tmp-import-dead").exists());
    assert_eq!(crate::projects::list_in(&root).unwrap(), vec!["imported".to_string()]);
}

#[test]
fn preview_reports_what_will_not_be_kept_and_writes_nothing() {
    // same archive as the extras test: README.md and firmware/main.ino are validated but not stored
    let bytes = pkg(&[("firmware/main.ino", b"void setup(){}\nvoid loop(){}\n"), ("README.md", b"# hi\n")]);
    let p = preview(&bytes, &d()).unwrap();
    assert_eq!(p.not_stored, vec!["README.md".to_string(), "firmware/main.ino".to_string()]);
    assert!(preview(b"not a zip", &d()).is_err());
}
