//! A drive letter for the packed Arduino tools while a sketch compiles (Windows). Created by AarushLohit.
//!
//! arduino-cli resolves its folders by listing every parent up to the drive root. The compiler sandbox may read the tools but may not list `C:\`,
//! so the tools get a root of their own instead of the sandbox getting more rights. The letter belongs to the signed-in user's session, needs no
//! administrator, is shared by jobs that overlap, and is removed after the last one. One left behind by a crash is reused.
use std::os::windows::ffi::{OsStrExt, OsStringExt};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use windows_sys::Win32::Storage::FileSystem::{DefineDosDeviceW, GetLogicalDrives, QueryDosDeviceW, DDD_EXACT_MATCH_ON_REMOVE, DDD_NO_BROADCAST_SYSTEM, DDD_RAW_TARGET_PATH, DDD_REMOVE_DEFINITION};

struct Mapped { root: PathBuf, letter: u8, users: usize }
static MAPPED: Mutex<Vec<Mapped>> = Mutex::new(Vec::new());

pub struct Drive { root: PathBuf, letter: u8 }

fn wide(s: &std::ffi::OsStr) -> Vec<u16> { s.encode_wide().chain(Some(0)).collect() }
fn name(letter: u8) -> Vec<u16> { vec![letter as u16, b':' as u16, 0] }
fn raw(root: &Path) -> std::ffi::OsString { let mut t = std::ffi::OsString::from("\\??\\"); t.push(root); t }
fn target(letter: u8) -> Option<std::ffi::OsString> {
    let mut b = vec![0u16; 1024];
    // SAFETY: NUL-terminated name, and the buffer length is the one passed.
    let n = unsafe { QueryDosDeviceW(name(letter).as_ptr(), b.as_mut_ptr(), b.len() as u32) };
    (n > 0).then(|| std::ffi::OsString::from_wide(&b[..b.iter().position(|&c| c == 0).unwrap_or(0)]))
}

impl Drive {
    pub fn map(root: &Path) -> Result<Drive, String> {
        let mut all = MAPPED.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(m) = all.iter_mut().find(|m| m.root == root) { m.users += 1; return Ok(Drive { root: root.into(), letter: m.letter }); }
        let want = raw(root);
        // SAFETY: no arguments.
        let used = unsafe { GetLogicalDrives() };
        let letters = || (b'D'..=b'Z').rev();
        let letter = match letters().find(|&l| target(l).is_some_and(|t| t.eq_ignore_ascii_case(&want))) {
            Some(l) => l, // left by an earlier run
            None => {
                let l = letters().find(|l| used & (1 << (l - b'A')) == 0 && target(*l).is_none()).ok_or("no free drive letter for the Arduino compiler")?;
                // SAFETY: NUL-terminated strings that outlive the call.
                if unsafe { DefineDosDeviceW(DDD_RAW_TARGET_PATH | DDD_NO_BROADCAST_SYSTEM, name(l).as_ptr(), wide(&want).as_ptr()) } == 0 { return Err(format!("could not prepare the Arduino compiler folder: {}", std::io::Error::last_os_error())); }
                l
            }
        };
        all.push(Mapped { root: root.into(), letter, users: 1 });
        Ok(Drive { root: root.into(), letter })
    }
    /// `path` as seen through the drive; paths outside the mapped folder are returned unchanged.
    pub fn path(&self, path: &Path) -> PathBuf {
        match path.strip_prefix(&self.root) { Ok(rest) => PathBuf::from(format!("{}:\\", self.letter as char)).join(rest), Err(_) => path.into() }
    }
}
impl Drop for Drive {
    fn drop(&mut self) {
        let mut all = MAPPED.lock().unwrap_or_else(|e| e.into_inner());
        let Some(i) = all.iter().position(|m| m.root == self.root) else { return };
        all[i].users -= 1;
        if all[i].users == 0 {
            all.remove(i);
            // SAFETY: as in `map`; the exact-match flag makes it impossible to remove anybody else's drive.
            unsafe { DefineDosDeviceW(DDD_REMOVE_DEFINITION | DDD_EXACT_MATCH_ON_REMOVE | DDD_RAW_TARGET_PATH | DDD_NO_BROADCAST_SYSTEM, name(self.letter).as_ptr(), wide(&raw(&self.root)).as_ptr()); }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn overlapping_jobs_share_one_letter_and_the_last_removes_it() {
        let d = crate::tools::TempDir::new("José K drive").unwrap(); std::fs::write(d.path().join("a.txt"), "hello").unwrap();
        let (a, b) = (Drive::map(d.path()).unwrap(), Drive::map(d.path()).unwrap());
        let p = a.path(&d.path().join("a.txt")); assert_eq!(p, b.path(&d.path().join("a.txt"))); assert_eq!(p.to_string_lossy().len(), "Z:\\a.txt".len());
        assert_eq!(std::fs::read_to_string(&p).unwrap(), "hello"); assert_eq!(a.path(Path::new("C:\\Windows")), Path::new("C:\\Windows"));
        drop(a); assert!(p.is_file()); let l = b.letter; drop(b); assert!(target(l).is_none());
    }
}
