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
mod exports;
mod telemetry;
pub mod tools;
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
    let complete = rep["bundledRoot"].is_string() && rep["arduinoCli"].is_string() && rep["avrCore"] == true && rep["wasiSdk"].is_string() && rep["wasmOpt"].is_string();
    let text = serde_json::to_string_pretty(&serde_json::json!({ "complete": complete, "report": rep })).unwrap_or_default();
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
        .invoke_handler(tauri::generate_handler![
            about,
            google_auth::google_sign_in,
            admin_auth::admin_sign_in,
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
