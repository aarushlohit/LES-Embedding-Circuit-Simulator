//! T09 regression: IPC authorisation is explicit and least-privilege. Created by AarushLohit.
//! The app manifest (build.rs) must list exactly the registered commands, and the main window's capability must grant
//! exactly those `allow-*` permissions plus nothing broader (no `core:default`, no remote origins, no other windows).
#[cfg(test)]
mod tests {
    const BUILD_RS: &str = include_str!("../build.rs");
    const LIB_RS: &str = include_str!("lib.rs");
    const CAP: &str = include_str!("../capabilities/default.json");

    fn registered() -> Vec<String> {
        let h = LIB_RS.split("generate_handler![").nth(1).unwrap().split(']').next().unwrap();
        let mut v: Vec<String> = h.split(',').map(|s| s.trim().rsplit("::").next().unwrap().to_string()).filter(|s| !s.is_empty()).collect();
        v.sort();
        v
    }
    #[test]
    fn app_manifest_lists_every_registered_command() {
        let m = BUILD_RS.split(".commands(&[").nth(1).expect("build.rs must declare an AppManifest command list").split(']').next().unwrap();
        let mut v: Vec<String> = m.split(',').map(|s| s.trim().trim_matches('"').to_string()).filter(|s| !s.is_empty()).collect();
        v.sort();
        assert_eq!(v, registered());
    }
    #[test]
    fn arm_run_is_registered_declared_and_granted() {
        assert!(registered().contains(&"arm_run".to_string()));
        assert!(BUILD_RS.contains("\"arm_run\""));
        assert!(CAP.contains("\"allow-arm-run\""));
    }
    #[test]
    fn main_window_capability_grants_exactly_the_app_commands() {
        let c: serde_json::Value = serde_json::from_str(CAP).unwrap();
        assert_eq!(c["windows"], serde_json::json!(["main"]));
        assert!(c.get("remote").is_none(), "no remote origin may invoke commands");
        assert!(c.get("webviews").is_none());
        let mut perms: Vec<String> = c["permissions"].as_array().unwrap().iter().map(|p| p.as_str().expect("plain permission ids only").to_string()).collect();
        perms.sort();
        let mut want: Vec<String> = registered().iter().map(|c| format!("allow-{}", c.replace('_', "-"))).collect();
        want.sort();
        assert_eq!(perms, want, "capability must not grant core:default or anything beyond the app's own commands");
    }
}
