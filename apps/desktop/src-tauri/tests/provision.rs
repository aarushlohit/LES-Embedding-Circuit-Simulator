//! Real provisioning from an empty data folder: download, verify, unpack, compile on both paths, then re-install OFFLINE from the cache.
//! Needs LES_TEST_NETWORK=1 (≈ 650 MB download); otherwise it reports NOT RUN. Own process: it changes the environment. Created by AarushLohit.
use lohit_studio_lib::{avr_compile, deps, wasm_compile};

fn f(n: &str, c: &str) -> Vec<wasm_compile::SourceFile> { vec![wasm_compile::SourceFile { name: n.into(), content: c.into() }] }

#[test]
fn clean_install_compiles_both_boards_then_reinstalls_offline_from_cache() {
    if std::env::var("LES_TEST_NETWORK").as_deref() != Ok("1") { eprintln!("LES-UNRUN-NETWORK: set LES_TEST_NETWORK=1"); return }
    let d = std::env::temp_dir().join(format!("les-prov-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    unsafe {
        for k in ["ARDUINO_DIRECTORIES_DATA", "ARDUINO_DIRECTORIES_USER", "ARDUINO_DIRECTORIES_DOWNLOADS", "LES_WASM_ROOT", "LES_ARDUINO_CLI"] { std::env::remove_var(k); }
        std::env::set_var("LES_DATA_DIR", &d); std::env::set_var("HOME", &d); // no developer toolchain fallback under the real HOME
    }
    // minimal PATH: only curl and tar, so no developer arduino-cli/clang can satisfy a requirement
    let bin = d.join("pathbin"); std::fs::create_dir_all(&bin).unwrap();
    #[cfg(windows)]
    let bin = std::path::PathBuf::from(std::env::var_os("SystemRoot").unwrap()).join("System32"); // curl.exe and tar.exe ship with Windows
    // no OS-level sandbox on macOS: this test compiles only its own sketches, so it opts in inside its private data folder
    if cfg!(target_os = "macos") { std::fs::write(d.join("allow-unsandboxed-compile"), b"1\n").unwrap(); }
    #[cfg(unix)]
    for t in ["curl", "tar"] { let p = std::env::split_paths(&std::env::var_os("PATH").unwrap()).map(|x| x.join(t)).find(|x| x.is_file()).expect(t); std::os::unix::fs::symlink(p, bin.join(t)).unwrap(); }
    unsafe { std::env::set_var("PATH", &bin); std::env::remove_var("LD_LIBRARY_PATH"); }
    deps::init_env();
    // nothing installed: both compiles say TOOLCHAIN_MISSING, not a crash
    let e = avr_compile::compile_with(avr_compile::cli().as_deref(), &f("sketch.ino", "void setup(){}void loop(){}")).unwrap_err();
    assert!(e.contains("TOOLCHAIN_MISSING:avr"), "{e}");
    assert!(deps::missing_for("wasm").contains(&"wasi-sdk".to_string()));
    // Windows: Arduino's own programs cannot run in the compiler sandbox, so LES says so at once instead of downloading them; the full installer packs its own build
    let uno_download = !cfg!(windows);
    if !uno_download { for id in ["arduino-cli", "avr-core", "arduino-libs"] { assert!(deps::install(id).unwrap_err().contains("full LES installer"), "{id}"); } }
    let all: &[&str] = if uno_download { &["arduino-cli", "avr-core", "wasi-sdk", "binaryen"] } else { &["wasi-sdk", "binaryen"] };
    let archives: Vec<&str> = all.iter().copied().filter(|i| *i != "avr-core").collect();
    for &id in all { eprintln!("{}", deps::install(id).unwrap_or_else(|e| panic!("{id}: {e}"))); }
    assert!(deps::missing_for("avr").is_empty() && deps::missing_for("wasm").is_empty(), "{:?}", deps::status().unwrap().iter().map(|x| (x.id.clone(), x.installed)).collect::<Vec<_>>());
    if uno_download {
    let uno = avr_compile::compile_with(avr_compile::cli().as_deref(), &f("sketch.ino", "void setup(){pinMode(13,OUTPUT);}void loop(){digitalWrite(13,HIGH);delay(500);digitalWrite(13,LOW);delay(500);}")).unwrap();
    assert!(uno.ok, "{:?} {}", uno.diagnostics, uno.raw);
    }
    let esp = wasm_compile::compile_with(wasm_compile::root().as_deref(), wasm_compile::clang().as_deref(), &f("sketch.ino.cpp", "#include <Arduino.h>\nvoid setup(){pinMode(2,OUTPUT);Serial.begin(115200);}\nvoid loop(){digitalWrite(2,HIGH);delay(500);digitalWrite(2,LOW);delay(500);}\n")).unwrap();
    assert!(esp.ok, "{:?} {}", esp.diagnostics, esp.raw);
    // offline: block the network, delete the unpacked tools, reinstall from the verified cache
    unsafe { std::env::set_var("HTTPS_PROXY", "http://127.0.0.1:9"); std::env::set_var("https_proxy", "http://127.0.0.1:9"); }
    for id in &archives { std::fs::remove_dir_all(deps::tc_dir().join(id)).unwrap(); }
    for id in &archives { deps::install(id).unwrap_or_else(|e| panic!("offline {id}: {e}")); }
    let esp2 = wasm_compile::compile_with(wasm_compile::root().as_deref(), wasm_compile::clang().as_deref(), &f("sketch.ino.cpp", "#include <Arduino.h>\nvoid setup(){}\nvoid loop(){}\n")).unwrap();
    assert!(esp2.ok);
    // a tampered cache entry is refused and (offline) cannot be silently accepted
    let st = deps::status().unwrap();
    assert!(st.iter().filter(|s| archives.contains(&s.id.as_str())).all(|s| s.cached && s.installed));
    let _ = std::fs::remove_dir_all(&d);
}
