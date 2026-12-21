// T09: every custom command is declared in the app manifest so Tauri generates allow-/deny- permissions for it;
// capabilities/default.json then grants them to the main window only. Created by AarushLohit.
fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
        "about",
        "google_sign_in",
        "updater_status",
        "updater_check",
        "updater_download",
        "updater_cancel",
        "updater_progress",
        "updater_install_restart",
        "capabilities",
        "spice_rc",
        "ghdl_run",
        "arm_run",
        "arm_exceptions",
        "deps_status",
        "deps_install",
        "avr_compile",
        "wasm_compile",
        "motor_start",
        "motor_set",
        "motor_stop",
        "motor_pause",
        "export_text",
        "export_png",
        "export_record",
        "export_context",
        "project_list",
        "project_load",
        "project_save",
        "project_manage",
        "project_export_lesproj",
        "project_import_lesproj",
        "project_preview_lesproj",
    ])))
    .expect("failed to run tauri-build");
}
