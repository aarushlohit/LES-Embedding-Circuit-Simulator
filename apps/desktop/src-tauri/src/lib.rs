//! Lohit Embedded Studio desktop host. Created by AarushLohit.
//!
//! Security posture:
//! - Only the typed commands below are exposed. No shell/fs/http plugins.
//! - External tools come from a fixed allowlist, take only Rust-built arguments, run on BUNDLED
//!   fixtures inside a fresh temp dir, with a timeout and kill. Student code is never compiled or run
//!   here until sandboxing exists (threat T4).
//! - Project files are restricted to fixed names under the app's projects root, written atomically.
//! - .lesproj archives are untrusted: validated fully in memory before a new project is committed; never executed.

pub mod admin_auth;
pub mod arm_run;
pub mod avr_compile;
mod updater;
mod google_auth;
pub mod deps;
pub mod libs;
pub mod wasm_compile;
pub mod motor_run;
pub mod lesproj;
pub mod projects;
pub mod activity_store;
mod exports;
mod telemetry;
pub mod tools;
#[cfg(windows)]
mod win_drive;
#[cfg(windows)]
mod win_sandbox;
mod acl_test;

use serde::Serialize;

pub const PRODUCT: &str = "Lohit Embedded Studio";
pub const CREDIT: &str = "Created by AarushLohit";
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct About {
    product: &'static str,
    credit: &'static str,
    version: &'static str,
    motor_model: &'static str,
}

#[tauri::command]
fn about() -> About {
    About { product: PRODUCT, credit: CREDIT, version: VERSION, motor_model: les_motor::MODEL_VERSION }
}

/// Run every packed tool once, through the same code a student's click uses, and record what really happened.
/// Python, QEMU and GHDL are packed on Windows only; elsewhere they are checked when the computer has them.
fn run_packed_tools() -> serde_json::Map<String, serde_json::Value> {
    use tauri::async_runtime::block_on;
    let src = |text: &str| vec![wasm_compile::SourceFile { name: "sketch.ino".into(), content: text.into() }];
    let mut out = serde_json::Map::new();
    let mut check = |name: &str, f: &dyn Fn() -> Result<String, String>| {
        let t = std::time::Instant::now(); let r = f();
        out.insert(name.into(), serde_json::json!({ "ok": r.is_ok(), "detail": r.unwrap_or_else(|e| e), "ms": t.elapsed().as_millis() as u64 }));
    };
    let uno = || {
        let b = block_on(avr_compile::avr_compile(src("#include <Servo.h>\nServo s;\nvoid setup(){ s.attach(9); Serial.begin(9600); }\nvoid loop(){ Serial.println(analogRead(0) * 1.5); }\n")))?;
        if b.ok && b.hex.starts_with(':') { Ok(format!("{} characters of Intel HEX", b.hex.len())) } else { Err(format!("{:?} {}", b.diagnostics, b.raw)) }
    };
    // macOS has no compiler sandbox yet: compiling stays off there unless the user turned it on ("sandboxed" in the report says so)
    let compiles = !cfg!(target_os = "macos") || tools::unsandboxed_enabled();
    if compiles { check("uno", &uno); check("unoAgain", &uno); }
    if compiles { check("esp32", &|| {
        let b = block_on(wasm_compile::wasm_compile(src("void setup(){ Serial.begin(115200); }\nvoid loop(){ Serial.println(analogRead(34)); delay(10); }\n")))?;
        if b.ok && !b.wasm_b64.is_empty() { Ok(format!("{} characters of WebAssembly", b.wasm_b64.len())) } else { Err(format!("{:?} {}", b.diagnostics, b.raw)) }
    }); }
    let need = cfg!(windows);
    if need || (arm_run::python().is_some() && deps::managed_unicorn().is_some()) {
        check("arm", &|| block_on(arm_run::arm_run("exp07".into())).and_then(|a| match a.fault { None => Ok(format!("{} steps", a.steps)), Some(f) => Err(f) }));
    }
    if need || arm_run::qemu().is_some() { check("qemu", &|| block_on(arm_run::arm_exceptions()).map(|a| format!("cpsr {:#x}", a.cpsr))); }
    if need || tools::tool("ghdl").is_some() { check("ghdl", &|| block_on(tools::ghdl_run("traffic".into())).and_then(|g| g.result())); }
    if need || tools::tool("ngspice").is_some() { check("ngspice", &|| block_on(tools::spice_rc(1000.0, 1e-6, 5.0)).and_then(|s| if s.table.lines().count() > 10 { Ok(format!("{} rows", s.table.lines().count())) } else { Err("no waveform".into()) })); }
    out
}

/// `lohit-studio --self-test [out.json]`: report what the installer provisioned (no window, no network) and exit 0 only when the bundled compilers are all in place.
/// Used by the installer CI tests; writes to a file because the Windows build has no console.
fn self_test(out: Option<String>) -> i32 {
    let opt = |p: Option<std::path::PathBuf>| p.map(|x| x.display().to_string());
    let rep = serde_json::json!({
        "product": PRODUCT, "version": VERSION, "platform": deps::platform(), "os": std::env::consts::OS,
        "bundledRoot": opt(deps::bundled_root()), "arduinoCli": opt(avr_compile::cli()), "avrCore": avr_compile::availability().0,
        "wasiSdk": opt(deps::managed_wasi_root()), "wasmOpt": opt(deps::managed_wasm_opt()), "unicorn": opt(deps::managed_unicorn()),
        "armFixtures": arm_run::availability().0, "sandboxed": tools::sandbox_available().is_ok(), "unsandboxedCompileEnabled": tools::unsandboxed_enabled(),
    });
    let checks = if deps::bundled_root().is_some() { run_packed_tools() } else { serde_json::Map::new() };
    let ran = checks.values().all(|c| c["ok"] == true);
    let complete = ran && rep["bundledRoot"].is_string() && rep["arduinoCli"].is_string() && rep["avrCore"] == true && rep["wasiSdk"].is_string() && rep["wasmOpt"].is_string();
    let text = serde_json::to_string_pretty(&serde_json::json!({ "complete": complete, "report": rep, "checks": checks })).unwrap_or_default();
    match out { Some(p) => { let _ = std::fs::write(p, text); } None => println!("{text}") }
    if complete { 0 } else { 1 }
}

pub fn run() {
    deps::init_env();
    let args: Vec<String> = std::env::args().collect();
    if let Some(i) = args.iter().position(|a| a == "--self-test") { std::process::exit(self_test(args.get(i + 1).filter(|a| !a.starts_with("--")).cloned())); }
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updater::UpdaterSlot::default())
        .manage(motor_run::MotorState::default())
        .manage(activity_store::AdminSession::default())
        .invoke_handler(tauri::generate_handler![
            about,
            google_auth::google_sign_in,
            google_auth::google_ready,
            admin_auth::admin_sign_in,
            activity_store::admin_activity,
            activity_store::admin_sign_out,
            updater::updater_status,
            updater::updater_check,
            updater::updater_download,
            updater::updater_cancel,
            updater::updater_progress,
            updater::updater_install_restart,
            tools::capabilities,
            tools::spice_rc,
            tools::ghdl_run,
            arm_run::arm_run,
            arm_run::arm_exceptions,
            deps::deps_status,
            deps::deps_install,
            avr_compile::avr_compile,
            wasm_compile::wasm_compile,
            motor_run::motor_start,
            motor_run::motor_set,
            motor_run::motor_stop,
            motor_run::motor_pause,
            projects::export_text,
            exports::export_png,
            exports::export_record,
            exports::export_exam_report,
            telemetry::telemetry_config,
            tools::compile_policy,
            tools::set_unsandboxed_compile,
            telemetry::telemetry_send,
            exports::export_context,
            projects::project_list,
            projects::project_load,
            projects::project_save,
            projects::project_manage,
            lesproj::project_export_lesproj,
            lesproj::project_import_lesproj,
            lesproj::project_preview_lesproj,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Lohit Embedded Studio");
}

#[cfg(test)]
mod practicum_sketches {
    use sha2::Digest;
    /// LES_SKETCHES: folder from tools/export-practicum-sketches.mjs. Compiles each one exactly as the app does and writes `<name> <sha256>` lines to
    /// LES_SKETCHES_OUT, so CI can compare Windows with Linux.
    #[test]
    fn every_practicum_sketch_compiles() {
        let Some(dir) = std::env::var_os("LES_SKETCHES") else { return crate::tools::unrun("every_practicum_sketch_compiles", "LES_SKETCHES not set") };
        let mut names: Vec<_> = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap().path()).collect(); names.sort();
        let (mut out, mut bad) = (String::new(), Vec::new());
        for d in &names {
            let name = d.file_name().unwrap().to_string_lossy().to_string();
            let files: Vec<_> = std::fs::read_dir(d).unwrap().map(|f| f.unwrap().path()).map(|f| crate::wasm_compile::SourceFile { name: f.file_name().unwrap().to_string_lossy().into(), content: std::fs::read_to_string(&f).unwrap() }).collect();
            let t = std::time::Instant::now();
            let r = if name.ends_with("avr") { crate::avr_compile::compile_with(crate::avr_compile::cli().as_deref(), &files).map(|b| (b.ok, b.hex.replace('\r', ""), format!("{:?} {}", b.diagnostics, b.raw))) }
                else { crate::wasm_compile::compile_with(crate::wasm_compile::root().as_deref(), crate::wasm_compile::clang().as_deref(), &files).map(|b| (b.ok, b.wasm_b64, format!("{:?} {}", b.diagnostics, b.raw))) };
            match r {
                Ok((true, code, _)) if !code.is_empty() => { out += &format!("{name} {:x}\n", sha2::Sha256::digest(code.as_bytes())); println!("{name}: {} ms", t.elapsed().as_millis()); }
                Ok((_, _, why)) | Err(why) => bad.push(format!("{name}: {why}")),
            }
        }
        if let Some(p) = std::env::var_os("LES_SKETCHES_OUT") { std::fs::write(p, &out).unwrap(); }
        assert!(bad.is_empty() && !names.is_empty(), "{}", bad.join("\n"));
    }
}
