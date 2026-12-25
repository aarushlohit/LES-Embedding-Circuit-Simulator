//! Local project workspace (T10). Created by AarushLohit.
//! Layout: <app-data>/projects/<name>/{.lock, current, g-NNNNNNNN/{project.json, diagram.json, tuning.json}}.
//! - Confinement: every path step is opened relative to a directory handle with O_NOFOLLOW (openat); symlinks anywhere
//!   below the projects root are refused, so nothing can redirect reads or writes outside it.
//! - Transactions: a save writes a complete new generation directory (exclusive, randomly named temp, fsync'd), then
//!   atomically replaces the `current` pointer file (temp + fsync + rename + directory fsync). An interrupted save leaves
//!   the previous generation current. The newest two generations are kept.
//! - Concurrency: an advisory flock on `.lock` serialises saves (exclusive) and loads (shared), across processes too.
//! - Legacy flat projects (files directly in the folder) are still readable; the next save migrates them.
//! - Imports (`create_new`, used by .lesproj) build the whole project in a hidden temp dir and rename it into place
//!   without replacement, so a crash never leaves a partial visible project.
//! - Exports never overwrite: a hard link from a private temp file claims the first free name.
//! Unix: hardened openat backend above. Windows: std::fs backend (see `winstore`), tested under Wine. Other platforms: explicit "not supported" error.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use tauri::Manager;

pub const FILES: [&str; 3] = ["project.json", "diagram.json", "tuning.json"];
pub const MAX_FILE: usize = 1_000_000;
const KEEP_GENERATIONS: usize = 2;
const LOCK_WAIT: std::time::Duration = std::time::Duration::from_secs(3);

pub fn valid_name(n: &str) -> bool {
    !n.is_empty() && n.len() <= 64 && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == ' ')
        && !n.starts_with(' ') && !n.ends_with(' ')
}

#[cfg(unix)]
mod fsx {
    //! Minimal openat-style helpers over libc. Every open uses O_NOFOLLOW | O_CLOEXEC.
    use std::ffi::CString;
    use std::fs::File;
    use std::io::{Read, Write};
    use std::os::fd::{AsRawFd, FromRawFd, OwnedFd, RawFd};
    use std::path::Path;

    fn c(name: &str) -> Result<CString, String> {
        if name.is_empty() || name.contains('/') || name == "." || name == ".." { return Err(format!("invalid path component {name:?}")); }
        CString::new(name).map_err(|_| "NUL in name".to_string())
    }
    fn err(what: &str) -> String { format!("{what}: {}", std::io::Error::last_os_error()) }
    fn fd(r: libc::c_int, what: &str) -> Result<OwnedFd, String> {
        if r < 0 { Err(err(what)) } else { Ok(unsafe { OwnedFd::from_raw_fd(r) }) }
    }
    pub struct Dir(pub OwnedFd);
    impl Dir {
        /// Open (creating if needed) an absolute base directory. The base itself is trusted (OS-provided app-data or
        /// Downloads location); it must be a directory owned by the current user.
        pub fn open_base(p: &Path, create: bool) -> Result<Dir, String> {
            if create { std::fs::create_dir_all(p).map_err(|e| format!("{}: {e}", p.display()))?; }
            let cp = CString::new(p.as_os_str().as_encoded_bytes()).map_err(|_| "NUL in path")?;
            let d = Dir(fd(unsafe { libc::open(cp.as_ptr(), libc::O_RDONLY | libc::O_DIRECTORY | libc::O_CLOEXEC) }, &p.display().to_string())?);
            let st = d.stat()?;
            if st.st_uid != unsafe { libc::geteuid() } { return Err(format!("{} is not owned by the current user", p.display())); }
            Ok(d)
        }
        pub fn stat(&self) -> Result<libc::stat, String> {
            let mut st: libc::stat = unsafe { std::mem::zeroed() };
            if unsafe { libc::fstat(self.0.as_raw_fd(), &mut st) } != 0 { return Err(err("fstat")); }
            Ok(st)
        }
        pub fn raw(&self) -> RawFd { self.0.as_raw_fd() }
        /// Open a sub-directory; refuses symlinks and non-directories.
        pub fn dir(&self, name: &str) -> Result<Dir, String> {
            let n = c(name)?;
            Ok(Dir(fd(unsafe { libc::openat(self.raw(), n.as_ptr(), libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC) }, name)?))
        }
        pub fn mkdir(&self, name: &str) -> Result<bool, String> {
            let n = c(name)?;
            if unsafe { libc::mkdirat(self.raw(), n.as_ptr(), 0o700) } == 0 { return Ok(true); }
            let e = std::io::Error::last_os_error();
            if e.raw_os_error() == Some(libc::EEXIST) { Ok(false) } else { Err(format!("mkdir {name}: {e}")) }
        }
        pub fn dir_create(&self, name: &str) -> Result<Dir, String> { self.mkdir(name)?; self.dir(name) }
        pub fn exists(&self, name: &str) -> bool {
            let Ok(n) = c(name) else { return false };
            let mut st: libc::stat = unsafe { std::mem::zeroed() };
            unsafe { libc::fstatat(self.raw(), n.as_ptr(), &mut st, libc::AT_SYMLINK_NOFOLLOW) == 0 }
        }
        /// Read a regular file (no symlinks) of at most `limit` bytes; size checked on the open handle.
        pub fn read(&self, name: &str, limit: usize) -> Result<Option<String>, String> {
            let n = c(name)?;
            let r = unsafe { libc::openat(self.raw(), n.as_ptr(), libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_CLOEXEC | libc::O_NONBLOCK) };
            if r < 0 {
                let e = std::io::Error::last_os_error();
                return if e.raw_os_error() == Some(libc::ENOENT) { Ok(None) } else { Err(format!("{name}: {e}")) };
            }
            let f = File::from(unsafe { OwnedFd::from_raw_fd(r) });
            let m = f.metadata().map_err(|e| e.to_string())?;
            if !m.is_file() { return Err(format!("{name} is not a regular file")); }
            if m.len() as usize > limit { return Err(format!("{name} exceeds {limit} bytes")); }
            let mut s = String::new();
            f.take(limit as u64 + 1).read_to_string(&mut s).map_err(|e| format!("{name}: {e}"))?;
            if s.len() > limit { return Err(format!("{name} grew while being read")); }
            Ok(Some(s))
        }
        /// Create a new file exclusively (fails if anything exists at that name, including a symlink), write, fsync.
        pub fn write_new(&self, name: &str, data: &[u8]) -> Result<(), String> {
            let n = c(name)?;
            let mut f = File::from(fd(unsafe { libc::openat(self.raw(), n.as_ptr(), libc::O_WRONLY | libc::O_CREAT | libc::O_EXCL | libc::O_NOFOLLOW | libc::O_CLOEXEC, 0o600) }, name)?);
            f.write_all(data).map_err(|e| format!("{name}: {e}"))?;
            f.sync_all().map_err(|e| format!("{name}: {e}"))
        }
        pub fn rename(&self, from: &str, to: &str) -> Result<(), String> {
            let (a, b) = (c(from)?, c(to)?);
            if unsafe { libc::renameat(self.raw(), a.as_ptr(), self.raw(), b.as_ptr()) } != 0 { return Err(err(&format!("rename {from} -> {to}"))); }
            Ok(())
        }
        /// Hard-link `from` to `to` in this directory; fails with Ok(false) if `to` exists (never overwrites).
        pub fn link_new(&self, from: &str, to: &str) -> Result<bool, String> {
            let (a, b) = (c(from)?, c(to)?);
            if unsafe { libc::linkat(self.raw(), a.as_ptr(), self.raw(), b.as_ptr(), 0) } == 0 { return Ok(true); }
            let e = std::io::Error::last_os_error();
            if e.raw_os_error() == Some(libc::EEXIST) { Ok(false) } else { Err(format!("link {to}: {e}")) }
        }
        /// Rename `from` to `to` in this directory only if `to` does not exist (Ok(false) if it does).
        /// Linux: renameat2(RENAME_NOREPLACE). Elsewhere, or where the filesystem lacks it: claim `to` with an
        /// exclusive mkdir, then atomically rename the directory `from` over that empty claim.
        pub fn rename_noreplace(&self, from: &str, to: &str) -> Result<bool, String> {
            let (a, b) = (c(from)?, c(to)?);
            #[cfg(target_os = "linux")]
            {
                if unsafe { libc::renameat2(self.raw(), a.as_ptr(), self.raw(), b.as_ptr(), libc::RENAME_NOREPLACE) } == 0 { return Ok(true); }
                let e = std::io::Error::last_os_error();
                match e.raw_os_error() {
                    Some(libc::EEXIST) => return Ok(false),
                    Some(libc::EINVAL) | Some(libc::ENOSYS) => {}
                    _ => return Err(format!("rename {from} -> {to}: {e}")),
                }
            }
            if !self.mkdir(to)? { return Ok(false); }
            if unsafe { libc::renameat(self.raw(), a.as_ptr(), self.raw(), b.as_ptr()) } != 0 {
                let e = err(&format!("rename {from} -> {to}"));
                let _ = self.unlink(to, true);
                return Err(e);
            }
            Ok(true)
        }
        pub fn unlink(&self, name: &str, dir: bool) -> Result<(), String> {
            let n = c(name)?;
            if unsafe { libc::unlinkat(self.raw(), n.as_ptr(), if dir { libc::AT_REMOVEDIR } else { 0 }) } != 0 { return Err(err(&format!("remove {name}"))); }
            Ok(())
        }
        /// Remove a directory tree created by LES (regular files only, one level), never following symlinks.
        pub fn remove_tree(&self, name: &str) -> Result<(), String> {
            let d = self.dir(name)?;
            for e in d.list()? { d.unlink(&e, false)?; }
            self.unlink(name, true)
        }
        pub fn sync(&self) -> Result<(), String> {
            if unsafe { libc::fsync(self.raw()) } != 0 { return Err(err("fsync dir")); }
            Ok(())
        }
        pub fn list(&self) -> Result<Vec<String>, String> {
            let dup = unsafe { libc::dup(self.raw()) };
            if dup < 0 { return Err(err("dup")); }
            let dp = unsafe { libc::fdopendir(dup) };
            if dp.is_null() { unsafe { libc::close(dup) }; return Err(err("fdopendir")); }
            unsafe { libc::rewinddir(dp) };
            let mut out = Vec::new();
            loop {
                let ent = unsafe { libc::readdir(dp) };
                if ent.is_null() { break; }
                let name = unsafe { std::ffi::CStr::from_ptr((*ent).d_name.as_ptr()) }.to_string_lossy().into_owned();
                if name != "." && name != ".." { out.push(name); }
            }
            unsafe { libc::closedir(dp) };
            Ok(out)
        }
        /// Advisory lock on `.lock` inside this directory (exclusive for writers, shared for readers), bounded wait.
        pub fn lock(&self, exclusive: bool, wait: std::time::Duration) -> Result<File, String> {
            let n = c(".lock")?;
            let f = File::from(fd(unsafe { libc::openat(self.raw(), n.as_ptr(), libc::O_RDWR | libc::O_CREAT | libc::O_NOFOLLOW | libc::O_CLOEXEC, 0o600) }, ".lock")?);
            let start = std::time::Instant::now();
            loop {
                if unsafe { libc::flock(f.as_raw_fd(), if exclusive { libc::LOCK_EX } else { libc::LOCK_SH } | libc::LOCK_NB) } == 0 { return Ok(f); }
                if start.elapsed() > wait { return Err("project is busy (another save or load is in progress); try again".into()); }
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
        }
    }
    pub fn rand_suffix() -> String {
        use std::hash::{BuildHasher, Hasher};
        let mut h = std::collections::hash_map::RandomState::new().build_hasher();
        h.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
        format!("{:016x}", h.finish())
    }
}

fn gen_name(n: u64) -> String { format!("g-{n:08}") }
fn parse_gen(s: &str) -> Option<u64> { s.strip_prefix("g-").filter(|d| d.len() == 8 && d.bytes().all(|b| b.is_ascii_digit())).and_then(|d| d.parse().ok()) }

#[cfg(unix)]
fn read_set(dir: &fsx::Dir) -> Result<BTreeMap<String, String>, String> {
    let mut out = BTreeMap::new();
    for f in FILES { if let Some(s) = dir.read(f, MAX_FILE)? { out.insert(f.to_string(), s); } }
    Ok(out)
}

#[cfg(unix)]
fn current_gen(p: &fsx::Dir) -> Result<Option<u64>, String> {
    match p.read("current", 64)? {
        None => Ok(None),
        Some(s) => parse_gen(s.trim()).map(Some).ok_or_else(|| "project pointer file is corrupt".to_string()),
    }
}

fn check_files(files: &BTreeMap<String, String>) -> Result<(), String> {
    for (k, v) in files {
        if !FILES.contains(&k.as_str()) { return Err(format!("file {k} is not part of the project layout")); }
        if v.len() > MAX_FILE { return Err(format!("{k} exceeds {MAX_FILE} bytes")); }
        serde_json::from_str::<serde_json::Value>(v).map_err(|e| format!("{k} is not valid JSON: {e}"))?;
    }
    Ok(())
}

#[cfg(unix)]
fn remove_import_tmp(base: &fsx::Dir, name: &str) -> Result<(), String> {
    let t = base.dir(name)?;
    for e in t.list()? { if t.dir(&e).is_ok() { t.remove_tree(&e)?; } else { t.unlink(&e, false)?; } }
    base.unlink(name, true)
}

/// Create a NEW project (used by `.lesproj` import); never merges into or overwrites an existing project. The whole
/// project (one generation + `current` pointer) is built and fsync'd inside a hidden `.tmp-import-*` directory, then
/// renamed into place without replacement: an interrupted import leaves no visible (partial) project, and the
/// leftover temp tree is removed by the next import. If `preferred` is taken, `name-2`, `name-3`, ... is claimed.
/// `files_for(final_name)` produces the complete file set for the name being claimed (e.g. to set project.json name).
#[cfg(unix)]
pub fn create_new(root: &Path, preferred: &str, files_for: &dyn Fn(&str) -> Result<BTreeMap<String, String>, String>) -> Result<String, String> {
    if !valid_name(preferred) { return Err("invalid project name".into()); }
    check_files(&files_for(preferred)?)?; // validate before touching the disk
    let base = fsx::Dir::open_base(root, true)?;
    let _lock = base.lock(true, LOCK_WAIT)?; // serialises imports, so stale-temp cleanup never races a live import
    for e in base.list()? { if e.starts_with(".tmp-import-") { let _ = remove_import_tmp(&base, &e); } }
    for k in 1..=99 {
        let cand = if k == 1 { preferred.to_string() } else { format!("{preferred}-{k}") };
        if !valid_name(&cand) { break; }
        if base.exists(&cand) { continue; }
        let files = files_for(&cand)?;
        check_files(&files)?;
        let tmp = format!(".tmp-import-{}", fsx::rand_suffix());
        if !base.mkdir(&tmp)? { return Err("import temp directory already exists".into()); }
        let res = (|| {
            let t = base.dir(&tmp)?;
            let g = t.dir_create(&gen_name(1))?;
            for (k, v) in &files { g.write_new(k, v.as_bytes())?; }
            g.sync()?;
            t.write_new("current", format!("{}\n", gen_name(1)).as_bytes())?;
            t.sync()?;
            base.sync()?;
            let claimed = base.rename_noreplace(&tmp, &cand)?; // commit point
            if claimed { base.sync()?; }
            Ok(claimed)
        })();
        match res {
            Ok(true) => return Ok(cand),
            Ok(false) => { let _ = remove_import_tmp(&base, &tmp); } // lost a race with a concurrent save; next name
            Err(e) => { let _ = remove_import_tmp(&base, &tmp); return Err(e); }
        }
    }
    Err(format!("no free project name for {preferred:?}"))
}

#[cfg(unix)]
pub fn save_to(root: &Path, name: &str, files: &BTreeMap<String, String>) -> Result<(), String> {
    if !valid_name(name) { return Err("invalid project name".into()); }
    check_files(files)?;
    let base = fsx::Dir::open_base(root, true)?;
    let _guard = base.lock(false, LOCK_WAIT)?;
    let created = base.mkdir(name)?;
    let p = base.dir(name)?; // O_NOFOLLOW: a planted symlink here is refused
    if created { base.sync()?; }
    let _lock = p.lock(true, LOCK_WAIT)?;
    let entries = p.list()?;
    // previous complete set: current generation, else legacy flat files
    let (prev, prev_gen) = match current_gen(&p)? {
        Some(g) => (read_set(&p.dir(&gen_name(g))?)?, g),
        None => (read_set(&p)?, entries.iter().filter_map(|e| parse_gen(e)).max().unwrap_or(0)),
    };
    let mut merged = prev;
    for (k, v) in files { merged.insert(k.clone(), v.clone()); }
    // leftovers of interrupted saves are private temp names starting with '.'
    for e in &entries { if e.starts_with(".tmp-") { let _ = p.remove_tree(e).or_else(|_| p.unlink(e, false)); } }
    // A prior interrupted save may have published a directory but never its pointer.
    // Do not reuse that number or count the orphan as a committed backup.
    let highest = entries.iter().filter_map(|e| parse_gen(e)).max().unwrap_or(0).max(prev_gen);
    if highest >= 99_999_999 { return Err("project generation limit reached".into()); }
    let next = gen_name(highest + 1);
    let tmp = format!(".tmp-{}", fsx::rand_suffix());
    let g = p.dir_create(&tmp)?;
    let res = (|| {
        for (k, v) in &merged { g.write_new(k, v.as_bytes())?; }
        g.sync()?;
        p.rename(&tmp, &next)?;
        p.sync()?;
        let ptr = format!(".tmp-{}", fsx::rand_suffix());
        p.write_new(&ptr, format!("{next}\n").as_bytes())?;
        p.rename(&ptr, "current")?; // commit point
        p.sync()
    })();
    if res.is_err() { let _ = p.remove_tree(&tmp); }
    res?;
    // prune: keep the newest KEEP_GENERATIONS generations; remove legacy flat files once a generation exists
    let mut gens: Vec<u64> = p.list()?.iter().filter_map(|e| parse_gen(e)).collect();
    for &g in &gens {
        if g > prev_gen && g <= highest { let _ = p.remove_tree(&gen_name(g)); }
    }
    gens.retain(|&g| g <= prev_gen || g > highest);
    gens.sort_unstable();
    for old in gens.iter().rev().skip(KEEP_GENERATIONS) { let _ = p.remove_tree(&gen_name(*old)); }
    for f in FILES { if p.exists(f) { let _ = p.unlink(f, false); } }
    Ok(())
}

#[cfg(unix)]
pub fn load_from(root: &Path, name: &str) -> Result<BTreeMap<String, String>, String> {
    if !valid_name(name) { return Err("invalid project name".into()); }
    let base = fsx::Dir::open_base(root, true)?;
    let p = base.dir(name).map_err(|e| if e.contains("No such file") { "project not found".to_string() } else { e })?;
    let _lock = p.lock(false, LOCK_WAIT)?;
    let mut out = match current_gen(&p)? { Some(g) => read_set(&p.dir(&gen_name(g))?)?, None => read_set(&p)? };
    if out.is_empty() { return Err("project not found".into()); }
    set_manifest_name(&mut out, name)?;
    Ok(out)
}

#[cfg(unix)]
pub fn list_in(root: &Path) -> Result<Vec<String>, String> {
    let base = fsx::Dir::open_base(root, true)?;
    let mut v: Vec<String> = base.list()?.into_iter().filter(|n| valid_name(n) && base.dir(n).is_ok()).collect();
    v.sort();
    Ok(v)
}

/// Write an export into `dir` without ever overwriting: claims `name`, else `stem-2.ext`, `stem-3.ext`, ...
#[cfg(unix)]
pub fn export_to(dir: &Path, file_name: &str, content: &[u8]) -> Result<PathBuf, String> {
    let d = fsx::Dir::open_base(dir, true)?;
    let tmp = format!(".tmp-{}", fsx::rand_suffix());
    d.write_new(&tmp, content)?;
    let (stem, ext) = file_name.rsplit_once('.').unwrap_or((file_name, ""));
    let mut out = Err("no free export name".to_string());
    for k in 1..=999 {
        let cand = if k == 1 { file_name.to_string() } else { format!("{stem}-{k}.{ext}") };
        match d.link_new(&tmp, &cand) {
            Ok(true) => { out = Ok(dir.join(&cand)); break; }
            Ok(false) => continue,
            Err(e) => { out = Err(e); break; }
        }
    }
    let _ = d.unlink(&tmp, false);
    let _ = d.sync();
    out
}

// ---------------------------------------------------------------------------------------------------------------------
// Windows backend (std::fs). Same on-disk layout and transaction design as the Unix backend: a save writes a complete new
// generation directory under a private temp name, renames it into place, then atomically replaces the `current` pointer
// (MoveFileEx with REPLACE_EXISTING via std::fs::rename). Differences, stated honestly:
//  - no openat/O_NOFOLLOW: links, symlinks and junctions (reparse points) are refused by checking attributes before use, which
//    narrows but cannot fully close the check-then-use window the Unix backend closes with directory handles;
//  - saves and loads are serialised within this process only (no cross-process advisory lock yet);
//  - Windows device names (CON, NUL, COM1 ...) are refused as project names.
// ---------------------------------------------------------------------------------------------------------------------
#[cfg(windows)]
mod winstore {
    use super::{ProjectAction, duplicate, check_files, gen_name, parse_gen, set_manifest_name, valid_name, FILES, KEEP_GENERATIONS, MAX_FILE};
    use std::collections::BTreeMap;
    use std::fs::{self, OpenOptions};
    use std::io::{Read, Write};
    use std::os::windows::fs::MetadataExt;
    use std::path::{Path, PathBuf};

    static GUARD: std::sync::Mutex<()> = std::sync::Mutex::new(());
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;

    pub fn lock() -> Result<std::sync::MutexGuard<'static, ()>, String> { GUARD.lock().map_err(|_| "project storage lock poisoned".to_string()) }
    pub fn reserved(n: &str) -> bool {
        let u = n.trim().to_ascii_uppercase();
        matches!(u.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CLOCK$") || ((u.starts_with("COM") || u.starts_with("LPT")) && u.len() == 4 && u.as_bytes()[3].is_ascii_digit() && u.as_bytes()[3] != b'0')
    }
    pub fn name_ok(n: &str) -> Result<(), String> { if valid_name(n) && !reserved(n) { Ok(()) } else { Err("invalid project name".into()) } }
    fn no_link(p: &Path) -> Result<(), String> {
        match fs::symlink_metadata(p) {
            Ok(m) if m.file_type().is_symlink() || m.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 => Err(format!("{} is a link; links are refused inside the projects folder", p.display())),
            Ok(_) | Err(_) => Ok(()),
        }
    }
    fn is_real_dir(p: &Path) -> bool { fs::symlink_metadata(p).map(|m| m.is_dir() && m.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0).unwrap_or(false) }
    pub fn rand_suffix() -> String {
        use std::hash::{BuildHasher, Hasher};
        let mut h = std::collections::hash_map::RandomState::new().build_hasher();
        h.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
        format!("{:016x}", h.finish())
    }
    fn write_new(path: &Path, bytes: &[u8]) -> Result<(), String> {
        let mut f = OpenOptions::new().write(true).create_new(true).open(path).map_err(|e| format!("{}: {e}", path.display()))?;
        f.write_all(bytes).and_then(|_| f.sync_all()).map_err(|e| format!("{}: {e}", path.display()))
    }
    fn read_small(path: &Path, max: usize) -> Result<Option<String>, String> {
        match fs::symlink_metadata(path) { Err(_) => return Ok(None), Ok(_) => no_link(path)? }
        let mut s = String::new();
        fs::File::open(path).and_then(|f| f.take(max as u64 + 1).read_to_string(&mut s)).map_err(|e| format!("{}: {e}", path.display()))?;
        if s.len() > max { return Err(format!("{} exceeds {max} bytes", path.display())); }
        Ok(Some(s))
    }
    fn list(p: &Path) -> Result<Vec<String>, String> {
        let rd = fs::read_dir(p).map_err(|e| format!("{}: {e}", p.display()))?;
        Ok(rd.filter_map(|e| e.ok()).filter_map(|e| e.file_name().into_string().ok()).collect())
    }
    fn read_set(dir: &Path) -> Result<BTreeMap<String, String>, String> {
        let mut out = BTreeMap::new();
        for f in FILES { if let Some(s) = read_small(&dir.join(f), MAX_FILE)? { out.insert(f.to_string(), s); } }
        Ok(out)
    }
    fn current_gen(p: &Path) -> Result<Option<u64>, String> {
        match read_small(&p.join("current"), 64)? { None => Ok(None), Some(s) => parse_gen(s.trim()).map(Some).ok_or_else(|| "project pointer file is corrupt".to_string()) }
    }
    fn remove(p: &Path) { let _ = fs::remove_dir_all(p).or_else(|_| fs::remove_file(p)); }

    pub fn save_to(root: &Path, name: &str, files: &BTreeMap<String, String>) -> Result<(), String> {
        name_ok(name)?; check_files(files)?;
        fs::create_dir_all(root).map_err(|e| e.to_string())?; no_link(root)?;
        let _g = lock()?; let p = root.join(name);
        if !p.exists() { fs::create_dir(&p).map_err(|e| e.to_string())?; }
        no_link(&p)?; if !is_real_dir(&p) { return Err("project path is not a directory".into()); }
        let entries = list(&p)?;
        let (prev, prev_gen) = match current_gen(&p)? {
            Some(g) => (read_set(&p.join(gen_name(g)))?, g),
            None => (read_set(&p)?, entries.iter().filter_map(|e| parse_gen(e)).max().unwrap_or(0)),
        };
        let mut merged = prev; for (k, v) in files { merged.insert(k.clone(), v.clone()); }
        for e in &entries { if e.starts_with(".tmp-") { remove(&p.join(e)); } }
        let highest = entries.iter().filter_map(|e| parse_gen(e)).max().unwrap_or(0).max(prev_gen);
        if highest >= 99_999_999 { return Err("project generation limit reached".into()); }
        let next = gen_name(highest + 1); let tmp = p.join(format!(".tmp-{}", rand_suffix()));
        fs::create_dir(&tmp).map_err(|e| e.to_string())?;
        let res = (|| -> Result<(), String> {
            for (k, v) in &merged { write_new(&tmp.join(k), v.as_bytes())?; }
            fs::rename(&tmp, p.join(&next)).map_err(|e| e.to_string())?;
            let ptr = p.join(format!(".tmp-{}", rand_suffix())); write_new(&ptr, format!("{next}\n").as_bytes())?;
            fs::rename(&ptr, p.join("current")).map_err(|e| { remove(&ptr); e.to_string() }) // commit point (replaces the old pointer)
        })();
        if res.is_err() { remove(&tmp); }
        res?;
        let mut gens: Vec<u64> = list(&p)?.iter().filter_map(|e| parse_gen(e)).collect();
        for &g in &gens { if g > prev_gen && g <= highest { remove(&p.join(gen_name(g))); } } // orphans of interrupted saves
        gens.retain(|&g| g <= prev_gen || g > highest); gens.sort_unstable();
        for old in gens.iter().rev().skip(KEEP_GENERATIONS) { remove(&p.join(gen_name(*old))); }
        for f in FILES { let lp = p.join(f); if lp.is_file() { let _ = fs::remove_file(lp); } } // legacy flat files, once a generation exists
        Ok(())
    }
    pub fn load_from(root: &Path, name: &str) -> Result<BTreeMap<String, String>, String> {
        name_ok(name)?; no_link(root)?; let p = root.join(name);
        if !is_real_dir(&p) { return Err("project not found".into()); }
        let _g = lock()?;
        let mut out = match current_gen(&p)? { Some(g) => read_set(&p.join(gen_name(g)))?, None => read_set(&p)? };
        if out.is_empty() { return Err("project not found".into()); }
        set_manifest_name(&mut out, name)?; Ok(out)
    }
    pub fn list_in(root: &Path) -> Result<Vec<String>, String> {
        if !root.exists() { return Ok(vec![]); } no_link(root)?;
        let mut v: Vec<String> = list(root)?.into_iter().filter(|n| name_ok(n).is_ok() && is_real_dir(&root.join(n))).collect(); v.sort(); Ok(v)
    }
    pub fn create_new(root: &Path, preferred: &str, files_for: &dyn Fn(&str) -> Result<BTreeMap<String, String>, String>) -> Result<String, String> {
        name_ok(preferred)?; check_files(&files_for(preferred)?)?;
        fs::create_dir_all(root).map_err(|e| e.to_string())?; no_link(root)?;
        let _g = lock()?;
        for e in list(root)? { if e.starts_with(".tmp-import-") { remove(&root.join(e)); } }
        for k in 1..=99 {
            let cand = if k == 1 { preferred.to_string() } else { format!("{preferred}-{k}") };
            if name_ok(&cand).is_err() { break; }
            if root.join(&cand).exists() { continue; }
            let files = files_for(&cand)?; check_files(&files)?;
            let tmp = root.join(format!(".tmp-import-{}", rand_suffix()));
            fs::create_dir(&tmp).map_err(|e| e.to_string())?;
            let res = (|| -> Result<(), String> {
                let g = tmp.join(gen_name(1)); fs::create_dir(&g).map_err(|e| e.to_string())?;
                for (k, v) in &files { write_new(&g.join(k), v.as_bytes())?; }
                write_new(&tmp.join("current"), format!("{}\n", gen_name(1)).as_bytes())?;
                fs::rename(&tmp, root.join(&cand)).map_err(|e| e.to_string()) // commit point; fails if the name was taken meanwhile
            })();
            match res { Ok(()) => return Ok(cand), Err(e) => { remove(&tmp); if root.join(&cand).exists() { continue; } return Err(e); } }
        }
        Err(format!("no free project name for {preferred:?}"))
    }
    pub fn trashed_in(root: &Path) -> Result<Vec<String>, String> {
        if !root.exists() { return Ok(vec![]); } no_link(root)?;
        let mut v: Vec<String> = list(root)?.into_iter().filter_map(|i| i.strip_prefix(".trash-").filter(|n| name_ok(n).is_ok() && is_real_dir(&root.join(&i))).map(str::to_string)).collect(); v.sort(); Ok(v)
    }
    pub fn manage(root: &Path, name: &str, action: ProjectAction, target: Option<&str>) -> Result<String, String> {
        name_ok(name)?; let trash = format!(".trash-{name}");
        let (from, to) = match action {
            ProjectAction::Duplicate => return duplicate(root, name, target),
            ProjectAction::Rename => { let t = target.ok_or("invalid new name")?; name_ok(t).map_err(|_| "invalid new name")?; (name, t) }
            ProjectAction::Trash => (name, trash.as_str()),
            ProjectAction::Restore => (trash.as_str(), name),
        };
        no_link(root)?; let _g = lock()?; let (a, b) = (root.join(from), root.join(to));
        if !is_real_dir(&a) { return Err("project not found".into()); }
        // Windows names ignore case, so "Pump" -> "pump" finds itself; that is a rename, not a collision
        if b.exists() && !from.eq_ignore_ascii_case(to) { return Err("Name already in use. Rename the active project before restoring or moving another copy to Trash.".into()); }
        fs::rename(&a, &b).map_err(|e| format!("could not rename the project (is a file in it open in another program?): {e}"))?;
        Ok(to.to_string())
    }
    pub fn export_to(dir: &Path, file_name: &str, content: &[u8]) -> Result<PathBuf, String> {
        if file_name.is_empty() || file_name.contains(['/', '\\', ':', '\0']) || file_name.starts_with('.') || reserved(file_name.split('.').next().unwrap_or("")) { return Err("invalid export file name".into()); }
        fs::create_dir_all(dir).map_err(|e| format!("cannot create {}: {e}", dir.display()))?; // the first export ever: LES-exports does not exist yet
        no_link(dir)?; let (stem, ext) = file_name.rsplit_once('.').unwrap_or((file_name, ""));
        for k in 1..=999 {
            let cand = if k == 1 { file_name.to_string() } else { format!("{stem}-{k}.{ext}") };
            match OpenOptions::new().write(true).create_new(true).open(dir.join(&cand)) {
                Ok(mut f) => { f.write_all(content).and_then(|_| f.sync_all()).map_err(|e| e.to_string())?; return Ok(dir.join(cand)); }
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(e.to_string()),
            }
        }
        Err("no free export name".into())
    }
}
#[cfg(windows)]
pub use winstore::{create_new, export_to, list_in, load_from, save_to};

#[cfg(not(any(unix, windows)))]
pub fn save_to(_: &Path, _: &str, _: &BTreeMap<String, String>) -> Result<(), String> { Err("project storage is not implemented on this platform yet".into()) }
#[cfg(not(any(unix, windows)))]
pub fn load_from(_: &Path, _: &str) -> Result<BTreeMap<String, String>, String> { Err("project storage is not implemented on this platform yet".into()) }
#[cfg(not(any(unix, windows)))]
pub fn list_in(_: &Path) -> Result<Vec<String>, String> { Err("project storage is not implemented on this platform yet".into()) }
#[cfg(not(any(unix, windows)))]
pub fn create_new(_: &Path, _: &str, _: &dyn Fn(&str) -> Result<BTreeMap<String, String>, String>) -> Result<String, String> { Err("project storage is not implemented on this platform yet".into()) }
#[cfg(not(any(unix, windows)))]
pub fn export_to(_: &Path, _: &str, _: &[u8]) -> Result<PathBuf, String> { Err("export is not implemented on this platform yet".into()) }

pub(crate) fn root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("projects"))
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ProjectAction {
    Rename,
    Duplicate,
    Trash,
    Restore,
}

/// Copy a project under a new name; same on every OS.
#[cfg(any(unix, windows))]
fn duplicate(root: &Path, name: &str, target: Option<&str>) -> Result<String, String> {
    let files = load_from(root, name)?;
    create_new(root, target.ok_or("missing copy name")?, &|chosen| {
        let mut copy = files.clone();
        set_manifest_name(&mut copy, chosen)?;
        Ok(copy)
    })
}

#[cfg(unix)]
fn trashed_in(root: &Path) -> Result<Vec<String>, String> {
    let base = fsx::Dir::open_base(root, false)?;
    let mut v: Vec<String> = base.list()?.into_iter().filter_map(|i| i.strip_prefix(".trash-").filter(|n| valid_name(n) && base.dir(&i).is_ok()).map(str::to_string)).collect();
    v.sort(); Ok(v)
}
#[cfg(windows)]
use winstore::trashed_in;

#[cfg(unix)]
fn manage(root: &Path, name: &str, action: ProjectAction, target: Option<&str>) -> Result<String, String> {
    if !valid_name(name) { return Err("invalid project name".into()); }
    let trash = format!(".trash-{name}");
    let (from, to) = match action {
        ProjectAction::Duplicate => return duplicate(root, name, target),
        ProjectAction::Rename => (name, target.filter(|n| valid_name(n)).ok_or("invalid new name")?),
        ProjectAction::Trash => (name, trash.as_str()),
        ProjectAction::Restore => (trash.as_str(), name),
    };
    let base = fsx::Dir::open_base(root, false)?;
    let _guard = base.lock(true, LOCK_WAIT)?;
    let project = base.dir(from)?;
    let _lock = project.lock(true, LOCK_WAIT)?;
    if !base.rename_noreplace(from, to)? {
        return Err("Name already in use. Rename the active project before restoring or moving another copy to Trash.".into());
    }
    base.sync()?;
    Ok(to.to_string())
}

#[cfg(windows)]
use winstore::manage;

// The directory is authoritative after an atomic rename. Reflect it in reads
// and exports without rewriting the previous committed generation.
fn set_manifest_name(files: &mut BTreeMap<String, String>, name: &str) -> Result<(), String> {
    if let Some(text) = files.get_mut("project.json") {
        let mut doc: serde_json::Value = serde_json::from_str(text).map_err(|e| e.to_string())?;
        if doc.get("name").is_some() && doc["name"] != name {
            doc["name"] = name.into();
            *text = serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn project_manage(app: tauri::AppHandle, name: String, action: ProjectAction, target: Option<String>) -> Result<String, String> {
    let r = root(&app)?;
    tauri::async_runtime::spawn_blocking(move || manage(&r, &name, action, target.as_deref())).await.map_err(|e| e.to_string())?
}

#[derive(Serialize, Deserialize)]
pub struct ProjectEntry {
    name: String,
    trashed: bool,
}

#[tauri::command]
pub async fn project_list(app: tauri::AppHandle) -> Result<Vec<ProjectEntry>, String> {
    let r = root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut entries: Vec<_> = list_in(&r)?.into_iter().map(|name| ProjectEntry { name, trashed: false }).collect();
        entries.extend(trashed_in(&r)?.into_iter().map(|name| ProjectEntry { name, trashed: true }));
        Ok(entries)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn project_load(app: tauri::AppHandle, name: String) -> Result<BTreeMap<String, String>, String> {
    let r = root(&app)?;
    tauri::async_runtime::spawn_blocking(move || load_from(&r, &name)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn project_save(app: tauri::AppHandle, name: String, files: BTreeMap<String, String>) -> Result<(), String> {
    let r = root(&app)?;
    tauri::async_runtime::spawn_blocking(move || save_to(&r, &name, &files)).await.map_err(|e| e.to_string())?
}

/// Where exports go: <Downloads>/LES-exports. Some systems have no XDG Downloads mapping (minimal Linux installs): fall back to ~/Downloads, then the home folder,
/// and say what is wrong in plain words instead of the platform's "unknown path".
pub fn export_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let p = app.path();
    let base = p.download_dir().ok().or_else(|| p.home_dir().ok().map(|h| h.join("Downloads"))).or_else(|| p.home_dir().ok())
        .ok_or("No Downloads or home folder could be found on this computer, so nothing can be exported. Set up a user home directory and try again.")?;
    Ok(base.join("LES-exports"))
}

pub fn valid_export_name(file_name: &str) -> bool {
    file_name.len() <= 96
        && (file_name.ends_with(".csv") || file_name.ends_with(".json") || file_name.ends_with(".svg"))
        && file_name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
        && !file_name.starts_with('.') && !file_name.contains("..")
}

/// Export a text artifact (CSV/JSON/SVG) to <Downloads>/LES-exports/, never overwriting; returns the path written.
#[tauri::command]
pub async fn export_text(app: tauri::AppHandle, file_name: String, content: String) -> Result<String, String> {
    if !valid_export_name(&file_name) { return Err("invalid export file name".into()); }
    if content.len() > 64 * 1024 * 1024 { return Err("export too large".into()); }
    let dir = export_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || export_to(&dir, &file_name, content.as_bytes())).await.map_err(|e| e.to_string())?
        .map(|p| p.display().to_string())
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

    #[test]
    fn interrupted_before_pointer_commit_does_not_block_next_save() {
        let d = crate::tools::TempDir::new("proj").unwrap();
        save_to(d.path(), "p", &files("a", "a")).unwrap();
        // Power lost after publishing generation 2 but before changing current.
        let orphan = d.path().join("p/g-00000002");
        std::fs::create_dir(&orphan).unwrap();
        std::fs::write(orphan.join("tuning.json"), "{}").unwrap();
        assert_eq!(load_from(d.path(), "p").unwrap(), files("a", "a"));
        save_to(d.path(), "p", &files("b", "b")).unwrap();
        assert_eq!(load_from(d.path(), "p").unwrap(), files("b", "b"));
        assert!(d.path().join("p/g-00000001").is_dir());
    }

    #[test]
    fn copy_rename_trash_restore_preserve_project_and_refuse_collisions() {
        use ProjectAction::*;
        let d = crate::tools::TempDir::new("proj").unwrap();
        let r = d.path();
        let mut f = files("a", "t");
        f.insert("project.json".into(), r#"{"name":"one","custom":3}"#.into());
        save_to(r, "one", &f).unwrap();
        assert_eq!(manage(r, "one", Duplicate, Some("two")).unwrap(), "two");
        assert!(manage(r, "one", Rename, Some("two")).is_err());
        manage(r, "two", Rename, Some("three")).unwrap();
        manage(r, "three", Trash, None).unwrap();
        assert_eq!(trashed_in(r).unwrap(), ["three"]);
        assert_eq!(list_in(r).unwrap(), ["one"]);
        save_to(r, "three", &files("new","new")).unwrap();
        assert!(manage(r, "three", Restore, None).is_err());
        manage(r, "three", Rename, Some("four")).unwrap();
        manage(r, "three", Restore, None).unwrap();
        let restored = load_from(r, "three").unwrap();
        assert_eq!(restored["tuning.json"], f["tuning.json"]);
        assert_eq!(serde_json::from_str::<serde_json::Value>(&restored["project.json"]).unwrap(), serde_json::json!({"name":"three","custom":3}));
        assert_eq!(load_from(r, "one").unwrap(), f);
    }

    #[cfg(windows)]
    #[test]
    fn windows_rename_can_change_case_and_refuses_device_names() {
        use ProjectAction::*;
        let d = crate::tools::TempDir::new("José K proj").unwrap(); let r = d.path();
        save_to(r, "Pump", &files("a", "a")).unwrap();
        manage(r, "Pump", Rename, Some("pump")).unwrap(); assert_eq!(list_in(r).unwrap(), ["pump"]);
        assert!(manage(r, "pump", Rename, Some("NUL")).is_err()); assert!(manage(r, "missing", Trash, None).is_err());
    }

    // ---- T10 regression tests (Created by AarushLohit) ----
    fn files(p: &str, t: &str) -> BTreeMap<String, String> {
        let mut f = BTreeMap::new();
        f.insert("project.json".to_string(), format!("{{\"v\":\"{p}\"}}"));
        f.insert("tuning.json".to_string(), format!("{{\"v\":\"{t}\"}}"));
        f
    }
    #[cfg(unix)]
    #[test]
    fn symlinked_project_directory_is_refused() {
        let d = crate::tools::TempDir::new("proj").unwrap();
        let outside = crate::tools::TempDir::new("outside").unwrap();
        std::os::unix::fs::symlink(outside.path(), d.path().join("evil")).unwrap();
        assert!(save_to(d.path(), "evil", &files("a", "a")).is_err(), "save followed a symlinked project dir");
        assert!(std::fs::read_dir(outside.path()).unwrap().next().is_none(), "data was written outside the project root");
        std::fs::write(outside.path().join("project.json"), "{}").unwrap();
        assert!(load_from(d.path(), "evil").is_err(), "load followed a symlinked project dir");
    }
    #[cfg(unix)]
    #[test]
    fn planted_symlink_at_a_temp_path_cannot_redirect_writes() {
        let d = crate::tools::TempDir::new("proj").unwrap();
        save_to(d.path(), "p", &files("a", "a")).unwrap();
        let victim = d.path().join("victim.txt");
        std::fs::write(&victim, "original").unwrap();
        for n in ["project.tmp-les", "tuning.tmp-les", "project.json.tmp-les"] {
            let _ = std::os::unix::fs::symlink(&victim, d.path().join("p").join(n));
        }
        let _ = save_to(d.path(), "p", &files("b", "b"));
        assert_eq!(std::fs::read_to_string(&victim).unwrap(), "original");
    }
    #[test]
    fn a_failed_save_never_leaves_a_mixed_project() {
        let d = crate::tools::TempDir::new("proj").unwrap();
        save_to(d.path(), "p", &files("A", "A")).unwrap();
        // obstacle that makes a path-based writer fail on the second file
        std::fs::create_dir_all(d.path().join("p").join("tuning.tmp-les")).unwrap();
        let r = save_to(d.path(), "p", &files("B", "B"));
        let got = load_from(d.path(), "p").unwrap();
        let (p, t) = (got["project.json"].clone(), got["tuning.json"].clone());
        assert_eq!(p, t, "mixed generation after save result {r:?}");
        if r.is_err() { assert!(p.contains('A')); } else { assert!(p.contains('B')); }
    }
    #[test]
    fn concurrent_saves_produce_one_complete_generation() {
        let d = std::sync::Arc::new(crate::tools::TempDir::new("proj").unwrap());
        save_to(d.path(), "p", &files("0", "0")).unwrap();
        let hs: Vec<_> = (1..=8).map(|k| { let d = d.clone(); std::thread::spawn(move || { let _ = save_to(d.path(), "p", &files(&k.to_string(), &k.to_string())); }) }).collect();
        for h in hs { h.join().unwrap(); }
        let got = load_from(d.path(), "p").unwrap();
        assert_eq!(got["project.json"], got["tuning.json"]);
    }

    #[test]
    fn the_first_export_creates_its_folder() {
        let d = crate::tools::TempDir::new("José K first").unwrap(); let dir = d.path().join("Downloads").join("LES-exports");
        std::fs::create_dir(d.path().join("Downloads")).unwrap();
        let p = export_to(&dir, "a.csv", b"1").unwrap(); assert_eq!(std::fs::read(&p).unwrap(), b"1"); assert!(p.starts_with(&dir));
    }
    #[test]
    fn exports_never_overwrite_and_pick_the_next_free_name() {
        let d = crate::tools::TempDir::new("exp").unwrap();
        let a = export_to(d.path(), "run-1.csv", b"first").unwrap();
        let b = export_to(d.path(), "run-1.csv", b"second").unwrap();
        assert_ne!(a, b);
        assert_eq!(std::fs::read_to_string(&a).unwrap(), "first");
        assert_eq!(std::fs::read_to_string(&b).unwrap(), "second");
        assert!(b.ends_with("run-1-2.csv"));
        assert!(!valid_export_name("../x.csv") && !valid_export_name(".x.csv") && !valid_export_name("x.sh"));
        assert!(valid_export_name("run-1-graph-time.svg") && !valid_export_name("x.png") && !valid_export_name("x.svg.sh"));
    }
    #[test]
    fn interrupted_save_keeps_previous_generation_current() {
        let d = crate::tools::TempDir::new("proj").unwrap();
        save_to(d.path(), "p", &files("A", "A")).unwrap();
        // simulate a crash after a new generation was written but before the pointer was replaced
        let pdir = d.path().join("p");
        std::fs::create_dir(pdir.join("g-00000099")).unwrap();
        std::fs::write(pdir.join("g-00000099").join("project.json"), "{\"v\":\"B\"}").unwrap();
        std::fs::create_dir(pdir.join(".tmp-deadbeef")).unwrap();
        let got = load_from(d.path(), "p").unwrap();
        assert!(got["project.json"].contains('A') && got["tuning.json"].contains('A'));
        save_to(d.path(), "p", &files("C", "C")).unwrap(); // recovers: cleans temp, commits a new generation
        assert!(load_from(d.path(), "p").unwrap()["project.json"].contains('C'));
        assert!(!pdir.join(".tmp-deadbeef").exists());
    }
    #[test]
    fn legacy_flat_projects_still_load_and_migrate_on_save() {
        let d = crate::tools::TempDir::new("proj").unwrap();
        std::fs::create_dir(d.path().join("old")).unwrap();
        std::fs::write(d.path().join("old").join("diagram.json"), "{\"version\":1}").unwrap();
        assert_eq!(load_from(d.path(), "old").unwrap()["diagram.json"], "{\"version\":1}");
        save_to(d.path(), "old", &files("x", "x")).unwrap();
        let got = load_from(d.path(), "old").unwrap();
        assert_eq!(got["diagram.json"], "{\"version\":1}", "unchanged files carry over");
        assert!(!d.path().join("old").join("diagram.json").exists(), "migrated into a generation");
    }
}
