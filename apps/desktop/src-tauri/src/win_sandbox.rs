//! Windows sandbox for anything that processes student code (the compilers). Created by AarushLohit.
//!
//! The child runs inside an AppContainer with NO capabilities: no network (not even loopback), no access to the user's files, read-only access to
//! Windows and to the compiler folders, and write access to its own job folder only. A Job Object caps memory and process count and kills every
//! descendant at the deadline. It fails CLOSED: any error before the child starts means the child is not started.
use std::ffi::{c_void, OsStr, OsString};
use std::io;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::path::{Path, PathBuf};
use std::ptr::{null, null_mut};
use std::time::Duration;
use windows_sys::Win32::Foundation::{LocalFree, SetHandleInformation, HANDLE, HANDLE_FLAG_INHERIT, WAIT_OBJECT_0};
use windows_sys::Win32::Security::Authorization::{GetNamedSecurityInfoW, SetEntriesInAclW, SetNamedSecurityInfoW, EXPLICIT_ACCESS_W, GRANT_ACCESS, SE_FILE_OBJECT, TRUSTEE_IS_SID, TRUSTEE_W};
use windows_sys::Win32::Security::Isolation::{CreateAppContainerProfile, DeriveAppContainerSidFromAppContainerName};
use windows_sys::Win32::Security::{CreateWellKnownSid, EqualSid, GetAce, WinBuiltinAnyPackageSid, ACCESS_ALLOWED_ACE, ACL, DACL_SECURITY_INFORMATION, PSID, SECURITY_ATTRIBUTES, SECURITY_CAPABILITIES};
use windows_sys::Win32::System::JobObjects::{AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject, TerminateJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_ACTIVE_PROCESS, JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION, JOB_OBJECT_LIMIT_JOB_MEMORY, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE};
use windows_sys::Win32::System::Pipes::CreatePipe;
use windows_sys::Win32::System::Threading::{CreateProcessW, DeleteProcThreadAttributeList, GetExitCodeProcess, InitializeProcThreadAttributeList, ResumeThread, TerminateProcess, UpdateProcThreadAttribute, WaitForSingleObject, CREATE_NO_WINDOW, CREATE_SUSPENDED, CREATE_UNICODE_ENVIRONMENT, EXTENDED_STARTUPINFO_PRESENT, PROCESS_INFORMATION, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES, STARTF_USESTDHANDLES, STARTUPINFOEXW};

const JOB_MEMORY: usize = 3 * 1024 * 1024 * 1024;
const JOB_PROCESSES: u32 = 64;
const CONTAINER: &str = "LohitEmbeddedStudio.Compiler";
#[cfg(test)]
static MITIGATION: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0); // probe only
const READ_EXECUTE: u32 = 0x0012_00A9; // FILE_GENERIC_READ | FILE_GENERIC_EXECUTE
const MODIFY: u32 = 0x0013_01BF; // read, write, execute, delete; not "change permissions" or "take ownership"
const INHERIT: u32 = 3; // OBJECT_INHERIT_ACE | CONTAINER_INHERIT_ACE

fn wide(s: impl AsRef<OsStr>) -> Vec<u16> { s.as_ref().encode_wide().chain(Some(0)).collect() }
fn last(what: &str) -> String { format!("SANDBOX_UNAVAILABLE: {what}: {}", io::Error::last_os_error()) }

/// SID of the LES compiler container; created once per Windows user and kept for the life of the process.
fn container_sid() -> Result<PSID, String> {
    static SID: std::sync::OnceLock<Result<usize, String>> = std::sync::OnceLock::new();
    SID.get_or_init(|| {
        let (name, desc) = (wide(CONTAINER), wide("Lohit Embedded Studio compiler sandbox"));
        let mut sid: PSID = null_mut();
        // SAFETY: NUL-terminated strings that outlive the calls; `sid` receives an allocation that is deliberately never freed.
        let hr = unsafe {
            let hr = CreateAppContainerProfile(name.as_ptr(), name.as_ptr(), desc.as_ptr(), null(), 0, &mut sid);
            if hr as u32 == 0x8007_00B7 { DeriveAppContainerSidFromAppContainerName(name.as_ptr(), &mut sid) } else { hr } // ERROR_ALREADY_EXISTS
        };
        if hr < 0 || sid.is_null() { Err(format!("SANDBOX_UNAVAILABLE: Windows could not create the compiler sandbox (0x{:08x})", hr as u32)) } else { Ok(sid as usize) }
    }).clone().map(|s| s as PSID)
}

/// Let the container use `path` and everything below it. Folders that already admit app containers (Program Files does) are left untouched.
fn grant(path: &Path, sid: PSID, mask: u32) -> Result<(), String> {
    let w = wide(path); let mut dacl: *mut ACL = null_mut(); let mut sd: *mut c_void = null_mut();
    // SAFETY: every pointer is valid for the call; buffers returned by Windows are released with LocalFree exactly once.
    unsafe {
        let e = GetNamedSecurityInfoW(w.as_ptr(), SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, null_mut(), null_mut(), &mut dacl, null_mut(), &mut sd);
        if e != 0 { return Err(format!("SANDBOX_UNAVAILABLE: {}: cannot read its permissions (error {e})", path.display())); }
        let (mut any, mut len) = ([0u8; 68], 68u32);
        let have_any = CreateWellKnownSid(WinBuiltinAnyPackageSid, null_mut(), any.as_mut_ptr().cast(), &mut len) != 0;
        let mut ok = false;
        if !dacl.is_null() {
            for i in 0..(*dacl).AceCount as u32 {
                let mut ace: *mut c_void = null_mut();
                if GetAce(dacl, i, &mut ace) == 0 { break; }
                let a = ace as *const ACCESS_ALLOWED_ACE;
                if (*a).Header.AceType != 0 || (*a).Header.AceFlags & 0x08 != 0 { continue; } // only "allow" entries that apply to this folder itself
                let s = std::ptr::addr_of!((*a).SidStart) as PSID;
                if (*a).Mask & mask == mask && (EqualSid(s, sid) != 0 || (have_any && EqualSid(s, any.as_mut_ptr().cast()) != 0)) { ok = true; break; }
            }
        }
        let mut err = 0;
        if !ok {
            let ea = EXPLICIT_ACCESS_W { grfAccessPermissions: mask, grfAccessMode: GRANT_ACCESS, grfInheritance: INHERIT, Trustee: TRUSTEE_W { TrusteeForm: TRUSTEE_IS_SID, ptstrName: sid.cast(), ..Default::default() } };
            let mut acl: *mut ACL = null_mut();
            err = SetEntriesInAclW(1, &ea, dacl, &mut acl);
            if err == 0 {
                err = SetNamedSecurityInfoW(w.as_ptr(), SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, null_mut(), null_mut(), acl, null());
                LocalFree(acl.cast());
            }
        }
        LocalFree(sd);
        if err != 0 { return Err(format!("SANDBOX_UNAVAILABLE: {}: cannot give the sandbox access (error {err})", path.display())); }
    }
    Ok(())
}

/// One argument quoted by the rules the Microsoft C runtime uses to split a command line.
pub fn quote(arg: &OsStr) -> Vec<u16> {
    let a: Vec<u16> = arg.encode_wide().collect(); let (q, bs) = (b'"' as u16, b'\\' as u16);
    if !a.is_empty() && !a.iter().any(|&c| c == q || c == b' ' as u16 || c == b'\t' as u16 || c == b'\n' as u16) { return a; }
    let mut out = vec![q]; let mut run = 0;
    for &c in &a {
        if c == bs { run += 1; } else {
            if c == q { out.extend(std::iter::repeat_n(bs, run + 1)); }
            run = 0;
        }
        out.push(c);
    }
    out.extend(std::iter::repeat_n(bs, run)); out.push(q); out
}

/// Sorted, NUL-separated environment block; for names that differ only in case the last value wins.
fn env_block(env: &[(String, OsString)]) -> Vec<u16> {
    let mut m = std::collections::BTreeMap::new();
    for (k, v) in env { m.insert(k.to_uppercase(), (k, v)); }
    let mut b: Vec<u16> = Vec::new();
    for (k, v) in m.values() { b.extend(k.encode_utf16()); b.push(b'=' as u16); b.extend(v.encode_wide()); b.push(0); }
    b.push(0); if b.len() == 1 { b.push(0); } b
}

fn owned(h: HANDLE) -> OwnedHandle { // SAFETY: callers pass a handle they just received and own.
    unsafe { OwnedHandle::from_raw_handle(h.cast()) }
}
/// (our read end, the child's inheritable write end)
fn pipe() -> Result<(std::fs::File, OwnedHandle), String> {
    let sa = SECURITY_ATTRIBUTES { nLength: size_of::<SECURITY_ATTRIBUTES>() as u32, lpSecurityDescriptor: null_mut(), bInheritHandle: 1 };
    let (mut r, mut w): (HANDLE, HANDLE) = (null_mut(), null_mut());
    // SAFETY: out-pointers are valid; both handles are owned immediately after success.
    unsafe {
        if CreatePipe(&mut r, &mut w, &sa, 0) == 0 { return Err(last("pipe")); }
        let (r, w) = (owned(r), owned(w));
        if SetHandleInformation(r.as_raw_handle().cast(), HANDLE_FLAG_INHERIT, 0) == 0 { return Err(last("pipe")); }
        Ok((std::fs::File::from(r), w))
    }
}

pub struct Spec<'a> { pub bin: &'a Path, pub args: &'a [&'a str], pub cwd: &'a Path, pub timeout: Duration, pub stdin: Option<&'a Path>, pub env: Vec<(String, OsString)>, pub ro: &'a [PathBuf], pub rw: &'a Path }
pub enum Outcome { Exited { ok: bool, out: (Vec<u8>, bool), err: (Vec<u8>, bool) }, TimedOut }

pub fn run(s: Spec) -> Result<Outcome, String> {
    let sid = container_sid()?;
    grant(s.rw, sid, MODIFY)?;
    // Windows rewrites LOCALAPPDATA and TEMP of a contained process to this folder below the LOCALAPPDATA it was given, but does not create it
    std::fs::create_dir_all(s.rw.join("Packages").join(CONTAINER.to_lowercase()).join("AC\\Temp")).map_err(|e| e.to_string())?;
    for p in s.ro { grant(p, sid, READ_EXECUTE)?; }

    let stdin = std::fs::File::open(s.stdin.unwrap_or(Path::new("NUL"))).map_err(|e| e.to_string())?;
    let ((out_r, out_w), (err_r, err_w)) = (pipe()?, pipe()?);
    let handles: [HANDLE; 3] = [stdin.as_raw_handle().cast(), out_w.as_raw_handle().cast(), err_w.as_raw_handle().cast()];
    // SAFETY: `handles[0]` is open for the whole function.
    if unsafe { SetHandleInformation(handles[0], HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT) } == 0 { return Err(last("stdin")); }

    let mut line = quote(s.bin.as_os_str());
    for a in s.args { line.push(b' ' as u16); line.extend(quote(OsStr::new(a))); }
    line.push(0);
    let (app, cwd, env) = (wide(s.bin), wide(s.cwd), env_block(&s.env));

    // SAFETY: a new unnamed job; the limits struct matches the information class. Closing `job` kills everything left inside it.
    let job = unsafe {
        let j = CreateJobObjectW(null(), null()); if j.is_null() { return Err(last("job object")); }
        let j = owned(j); let mut l = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        l.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_JOB_MEMORY | JOB_OBJECT_LIMIT_ACTIVE_PROCESS | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION;
        l.BasicLimitInformation.ActiveProcessLimit = JOB_PROCESSES; l.JobMemoryLimit = JOB_MEMORY;
        if SetInformationJobObject(j.as_raw_handle().cast(), JobObjectExtendedLimitInformation, (&raw const l).cast(), size_of_val(&l) as u32) == 0 { return Err(last("job limits")); }
        j
    };

    let caps = SECURITY_CAPABILITIES { AppContainerSid: sid, Capabilities: null_mut(), CapabilityCount: 0, Reserved: 0 };
    let mut pi = PROCESS_INFORMATION::default();
    // SAFETY: the attribute list is initialised before use and deleted after CreateProcessW; caps, handles, env and the strings outlive the call.
    let started = unsafe {
        let mut size = 0usize; InitializeProcThreadAttributeList(null_mut(), 3, 0, &mut size);
        let mut buf = vec![0usize; size.div_ceil(size_of::<usize>())]; let list = buf.as_mut_ptr().cast();
        if InitializeProcThreadAttributeList(list, 3, 0, &mut size) == 0 { return Err(last("process attributes")); }
        let set = UpdateProcThreadAttribute(list, 0, PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES as usize, (&raw const caps).cast(), size_of_val(&caps), null_mut(), null()) != 0
            && UpdateProcThreadAttribute(list, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST as usize, handles.as_ptr().cast(), size_of_val(&handles), null_mut(), null()) != 0;
        #[cfg(test)]
        let mit = MITIGATION.load(std::sync::atomic::Ordering::Relaxed);
        #[cfg(test)]
        let set = set && (mit == 0 || UpdateProcThreadAttribute(list, 0, 0x20007, (&raw const mit).cast(), 8, null_mut(), null()) != 0);
        let mut si = STARTUPINFOEXW::default(); si.StartupInfo.cb = size_of::<STARTUPINFOEXW>() as u32; si.lpAttributeList = list;
        si.StartupInfo.dwFlags = STARTF_USESTDHANDLES; si.StartupInfo.hStdInput = handles[0]; si.StartupInfo.hStdOutput = handles[1]; si.StartupInfo.hStdError = handles[2];
        let r = if set && CreateProcessW(app.as_ptr(), line.as_mut_ptr(), null(), null(), 1, EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT | CREATE_NO_WINDOW | CREATE_SUSPENDED, env.as_ptr().cast(), cwd.as_ptr(), (&raw const si).cast(), &mut pi) != 0 { Ok(()) } else { Err(last(&format!("could not start {}", s.bin.display()))) };
        DeleteProcThreadAttributeList(list); r
    };
    started?;
    let (process, thread) = (owned(pi.hProcess), owned(pi.hThread));
    // SAFETY: valid process, thread and job handles. The process is still suspended, so nothing has run outside the job.
    unsafe {
        if AssignProcessToJobObject(job.as_raw_handle().cast(), pi.hProcess) == 0 { let e = last("job assignment"); TerminateProcess(pi.hProcess, 1); return Err(e); }
        if ResumeThread(thread.as_raw_handle().cast()) == u32::MAX { return Err(last("resume")); }
    }
    drop((out_w, err_w, stdin)); // the child holds its own copies; ours would keep the pipes open for ever
    let (o, e) = (crate::tools::drain(out_r), crate::tools::drain(err_r));
    // SAFETY: valid handles owned by this function.
    let (exited, code) = unsafe {
        let exited = WaitForSingleObject(process.as_raw_handle().cast(), s.timeout.as_millis().min(u32::MAX as u128 - 1) as u32) == WAIT_OBJECT_0;
        let mut code = 1u32; if exited { GetExitCodeProcess(process.as_raw_handle().cast(), &mut code); }
        TerminateJobObject(job.as_raw_handle().cast(), 1); // also ends helpers that outlived the compiler, so the pipes close
        (exited, code)
    };
    let (out, err) = (o.join().unwrap_or_default(), e.join().unwrap_or_default());
    Ok(if exited { Outcome::Exited { ok: code == 0, out, err } } else { Outcome::TimedOut })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tools::{run_confined, sandbox_available, unrun, Confine, TempDir};
    use std::time::Instant;

    /// Wine has no AppContainer. The Windows CI job sets LES_REQUIRE_SANDBOX, so there a missing sandbox is a failure and never a silent skip.
    fn ready(name: &str) -> bool {
        match sandbox_available() { Ok(()) => true, Err(e) if std::env::var_os("LES_REQUIRE_SANDBOX").is_some() => panic!("{e}"), Err(e) => { unrun(name, &e); false } }
    }
    fn sys(n: &str) -> PathBuf { PathBuf::from(std::env::var_os("SystemRoot").unwrap()).join("System32").join(n) }
    /// Runs a batch file, so quoting inside the script is the script's own business.
    fn bat(script: &str, d: &TempDir, t: Duration) -> Result<(bool, String), String> {
        std::fs::write(d.path().join("t.bat"), format!("@echo off\r\n{}\r\n", script.replace('\n', "\r\n"))).unwrap();
        run_confined(&sys("cmd.exe"), &["/d", "/c", "t.bat"], d.path(), t, None, &Confine { ro: vec![], rw: d.path() })
    }

    #[test]
    fn arguments_survive_the_windows_command_line() {
        let q = |s: &str| String::from_utf16(&quote(OsStr::new(s))).unwrap();
        assert_eq!(q("plain"), "plain"); assert_eq!(q(""), "\"\""); assert_eq!(q("a b"), "\"a b\"");
        assert_eq!(q("say \"hi\""), "\"say \\\"hi\\\"\""); assert_eq!(q("C:\\my dir\\"), "\"C:\\my dir\\\\\""); assert_eq!(q("x\\\"y"), "\"x\\\\\\\"y\"");
    }
    #[test]
    fn sandbox_writes_its_job_folder_and_nothing_else() {
        if !ready("sandbox_writes_its_job_folder") { return }
        let (d, other) = (TempDir::new("José K").unwrap(), TempDir::new("other").unwrap());
        let home = PathBuf::from(std::env::var_os("USERPROFILE").unwrap()); let marker = home.join(format!("les-marker-{}.txt", std::process::id()));
        std::fs::write(&marker, "SECRET-HOME").unwrap(); std::fs::write(other.path().join("s.txt"), "SECRET-JOB").unwrap();
        let r = bat(&format!("echo hi>ok.txt\ntype ok.txt\ntype \"{m}\"\ntype \"{o}\\s.txt\"\necho x>>\"{m}\"\necho x>\"{o}\\new.txt\"\necho done", m = marker.display(), o = other.path().display()), &d, Duration::from_secs(20));
        let after = std::fs::read_to_string(&marker); let _ = std::fs::remove_file(&marker);
        let (_, out) = r.unwrap();
        assert!(out.contains("hi") && out.contains("done"), "{out}"); assert!(d.path().join("ok.txt").is_file());
        assert!(!out.contains("SECRET"), "{out}"); assert_eq!(after.unwrap(), "SECRET-HOME"); assert!(!other.path().join("new.txt").exists());
    }
    #[test]
    fn sandbox_has_no_network() {
        if !ready("sandbox_has_no_network") { return }
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap(); l.set_nonblocking(true).unwrap();
        let url = format!("http://127.0.0.1:{}/", l.local_addr().unwrap().port()); let d = TempDir::new("net").unwrap(); let args = ["-s", "-m", "3", url.as_str()];
        run_confined(&sys("curl.exe"), &args, d.path(), Duration::from_secs(20), None, &Confine { ro: vec![], rw: d.path() }).unwrap();
        assert!(l.accept().is_err(), "the sandbox reached a server on this computer");
        let _ = crate::tools::run_bounded(&sys("curl.exe"), &args, d.path(), Duration::from_secs(20));
        assert!(l.accept().is_ok(), "control: the same command outside the sandbox must connect, or this test proves nothing");
    }
    #[test]
    fn every_descendant_dies_at_the_deadline() {
        if !ready("every_descendant_dies_at_the_deadline") { return }
        let d = TempDir::new("kill").unwrap(); let t = Instant::now(); let beat = d.path().join("beat.txt");
        std::fs::write(d.path().join("loop.bat"), "@echo off\r\n:a\r\necho x>>beat.txt\r\ngoto a\r\n").unwrap();
        let r = bat("start /b cmd /d /c loop.bat\n:w\ngoto w", &d, Duration::from_secs(3));
        assert!(r.is_err() && t.elapsed() < Duration::from_secs(10), "{r:?}");
        let n = std::fs::metadata(&beat).expect("the background process must have run").len();
        std::thread::sleep(Duration::from_millis(700)); assert_eq!(std::fs::metadata(&beat).unwrap().len(), n, "a background process survived");
    }

    /// Not a check: prints how the real tools behave in the sandbox, for the Windows CI log. Run with `--ignored`.
    #[test]
    #[ignore]
    fn probe() {
        let Some(root) = crate::deps::bundled_root() else { return };
        let t = root.display().to_string();
        let go = |name: &str, script: &str| {
            let d = TempDir::new("José K").unwrap(); let j = d.path();
            std::fs::create_dir(j.join("sketch")).unwrap();
            std::fs::write(j.join("sketch/sketch.ino"), "#include <Servo.h>\nServo s;\nvoid setup(){ s.attach(9); go(); }\nvoid loop(){ Serial.println(analogRead(0)*1.5); }\nvoid go(){ Serial.begin(9600); }\n").unwrap();
            std::fs::write(j.join("t.bat"), format!("@echo off\r\n{}\r\n", script.replace("{T}", &t).replace('\n', "\r\n"))).unwrap();
            let r = run_confined(&sys("cmd.exe"), &["/d", "/c", "t.bat"], j, Duration::from_secs(60), None, &Confine { ro: vec![root.clone()], rw: j });
            println!("PROBE {name}: {}", match r { Ok((ok, o)) => format!("ok={ok}\n{}", o.chars().take(2500).collect::<String>()), Err(e) => e });
        };
        go("env", "echo TEMP=%TEMP%\necho LOCAL=%LOCALAPPDATA%\necho PROFILE=%USERPROFILE%\nif exist \"%TEMP%\\\" (echo temp exists) else (echo temp MISSING)\necho x>\"%TEMP%\\w.txt\" && echo temp writable\necho -- root\ndir /b C:\\\necho -- pf\ndir /b \"C:\\Program Files\" | find /c \" \"\necho -- tools\ndir /b \"{T}\"\necho -- packages\ndir /b \"{T}\\arduino15\\packages\"");
        let cli = "\"{T}\\arduino-cli\\arduino-cli.exe\" compile --fqbn arduino:avr:uno --build-path";
        go("cli-absolute", &format!("set ARDUINO_DIRECTORIES_DATA={{T}}\\arduino15\nset ARDUINO_DIRECTORIES_USER={{T}}\\arduino-user\n{cli} build sketch"));
        go("cli-relative-data", &format!("set J=%CD%\ncd /d \"{{T}}\"\nset ARDUINO_DIRECTORIES_DATA=arduino15\nset ARDUINO_DIRECTORIES_USER=arduino-user\n{cli} \"%J%\\build\" \"%J%\\sketch\""));
        go("cli-drive-data", &format!("dir /b L:\\\nset ARDUINO_DIRECTORIES_DATA=L:\\arduino15\nset ARDUINO_DIRECTORIES_USER=L:\\arduino-user\nset ARDUINO_DIRECTORIES_DOWNLOADS=%CD%\\dl\n{cli} build sketch"));
        go("avr-gcc", "for /d %%g in (\"{T}\\arduino15\\packages\\arduino\\tools\\avr-gcc\\*\") do set G=%%~g\necho int main(){for(;;);}>a.cpp\nmkdir tmp\nset TEMP=%CD%\\tmp\nset TMP=%CD%\\tmp\n\"%G%\\bin\\avr-g++\" -Os -flto -mmcu=atmega328p -c a.cpp -o a.o\necho compile %errorlevel%\n\"%G%\\bin\\avr-gcc\" -Os -flto -fuse-linker-plugin -Wl,--gc-sections -mmcu=atmega328p -o a.elf a.o -lm\necho link %errorlevel%\n\"%G%\\bin\\avr-objcopy\" -O ihex -R .eeprom a.elf a.hex\ntype a.hex");
        for m in [0x200u64, 0x20200, 0x220200] { // force-relocate off; + bottom-up ASLR off; + high-entropy ASLR off
            MITIGATION.store(m, std::sync::atomic::Ordering::Relaxed);
            go(&format!("avr mitigation {m:#x}"), "for /d %%g in (\"{T}\\arduino15\\packages\\arduino\\tools\\avr-gcc\\*\") do set G=%%~g\n\"%G%\\bin\\avr-g++\" --version\n\"%G%\\bin\\avr-objcopy\" --version\nC:\\Windows\\SysWOW64\\cmd.exe /d /c echo 32-bit cmd runs");
        }
        MITIGATION.store(0, std::sync::atomic::Ordering::Relaxed);
        go("ctags", "for /r \"{T}\\arduino15\\packages\\builtin\" %%f in (ctags.exe) do if exist \"%%f\" \"%%f\" -u --language-force=c++ -f - --c++-kinds=svpf --fields=KSTtzns --line-directives sketch\\sketch.ino");

        let q = root.join("qemu/qemu-system-arm.exe"); let elf = crate::arm_run::fw_dir().join("exp09.elf");
        for (name, extra, wait, keep) in [
            ("stdio-0.5s", vec!["-monitor", "stdio"], 500u64, false), ("stdio-4s", vec!["-monitor", "stdio"], 4000, false), ("stdio-4s-stdin-open", vec!["-monitor", "stdio"], 4000, true),
            ("tcp", vec!["-monitor", "tcp:127.0.0.1:45991,server=on,wait=off"], 3000, true),
        ] {
            use std::{io::{Read, Write}, process::{Command, Stdio}};
            let d = TempDir::new("q").unwrap(); std::fs::copy(&elf, d.path().join("e.elf")).unwrap(); let t0 = Instant::now();
            let log = |n: &str| std::fs::File::create(d.path().join(n)).unwrap();
            let mut c = Command::new(&q).args(["-M", "versatilepb", "-cpu", "arm926", "-display", "none", "-serial", "none", "-kernel", "e.elf"]).args(&extra).current_dir(d.path())
                .stdin(Stdio::piped()).stdout(log("o")).stderr(log("e")).spawn().unwrap();
            let mut w = c.stdin.take(); std::thread::sleep(Duration::from_millis(wait)); let cmds = b"stop\ninfo registers\nquit\n"; let mut net = String::new();
            if name == "tcp" {
                match std::net::TcpStream::connect("127.0.0.1:45991") { Ok(mut s) => { let _ = s.set_read_timeout(Some(Duration::from_secs(4))); let _ = s.write_all(cmds); let mut b = Vec::new(); let _ = s.read_to_end(&mut b); net = String::from_utf8_lossy(&b).into(); } Err(e) => net = e.to_string() }
            } else { let _ = w.as_mut().unwrap().write_all(cmds); if !keep { w = None; } }
            let mut code = None; for _ in 0..50 { if let Some(s) = c.try_wait().unwrap() { code = Some(s); break; } std::thread::sleep(Duration::from_millis(100)); }
            let ms = t0.elapsed().as_millis(); let _ = c.kill(); let _ = c.wait(); drop(w);
            let rd = |n: &str| String::from_utf8_lossy(&std::fs::read(d.path().join(n)).unwrap_or_default()).chars().take(900).collect::<String>();
            println!("PROBE qemu {name}: exit={code:?} {ms}ms\nOUT {}\nERR {}\nNET {}", rd("o"), rd("e"), net.chars().take(900).collect::<String>());
        }
    }
}
