//! Approved third-party libraries. A sketch may `#include` only what the compatibility layer provides or what is on this allow-list; an approved library
//! that is not installed yet is installed ONCE from the official Arduino library index with `arduino-cli lib install` (the only network use, no
//! project data is sent) and works offline afterwards. Anything else is a normal "file not found" compile error. Created by AarushLohit.

use crate::tools::{run_bounded, TempDir};
use std::path::{Path, PathBuf};
use std::time::Duration;

pub struct Approved {
    pub header: &'static str,
    /// Library name in the Arduino library index.
    pub name: &'static str,
    /// Exact version installed (must equal the entry in tools/deps.lock.json); automatic installs are never "latest".
    pub version: &'static str,
    /// Folder name arduino-cli installs it under (underscores for spaces).
    pub dir: &'static str,
    /// Usable by the AVR path (libraries that use the AVR/Arduino core directly).
    pub avr: bool,
    /// Usable by the WebAssembly path (header-only / pure C++ against the compatibility layer).
    pub wasm: bool,
}

pub const APPROVED: &[Approved] = &[
    Approved { header: "Servo.h", name: "Servo", version: "1.3.0", dir: "Servo", avr: true, wasm: false },
    Approved { header: "LiquidCrystal.h", name: "LiquidCrystal", version: "1.0.7", dir: "LiquidCrystal", avr: true, wasm: false },
    Approved { header: "DHT.h", name: "DHT sensor library", version: "1.4.7", dir: "DHT_sensor_library", avr: true, wasm: false },
    Approved { header: "ArduinoJson.h", name: "ArduinoJson", version: "7.4.3", dir: "ArduinoJson", avr: true, wasm: true },
    Approved { header: "Adafruit_BMP280.h", name: "Adafruit BMP280 Library", version: "3.0.0", dir: "Adafruit_BMP280_Library", avr: true, wasm: false },
    Approved { header: "Adafruit_SHT31.h", name: "Adafruit SHT31 Library", version: "2.2.2", dir: "Adafruit_SHT31_Library", avr: true, wasm: false },
];

/// Headers named by `#include <x.h>` / `#include "x.h"` lines.
pub fn included_headers(src: &str) -> Vec<String> {
    src.lines()
        .filter_map(|l| {
            let t = l.trim_start().strip_prefix('#')?.trim_start().strip_prefix("include")?.trim();
            let name = t.trim_start_matches(['<', '"']).split(['>', '"']).next()?;
            (!name.is_empty()).then(|| name.rsplit('/').next().unwrap_or(name).to_string())
        })
        .collect()
}

pub fn user_dir() -> Option<PathBuf> {
    std::env::var_os("ARDUINO_DIRECTORIES_USER").map(PathBuf::from).or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Arduino")))
}

pub fn lib_dir(a: &Approved) -> Option<PathBuf> {
    let d = user_dir()?.join("libraries").join(a.dir);
    d.is_dir().then_some(d)
}

/// `arduino-cli lib install <name>` (dependencies included). Returns the library name on success.
pub fn provision(cli: &Path, a: &Approved) -> Result<String, String> {
    let d = TempDir::new("libinst").map_err(|e| e.to_string())?;
    let (ok, out) = run_bounded(cli, &["lib", "install", &format!("{}@{}", a.name, a.version)], d.path(), Duration::from_secs(240))?;
    if ok && lib_dir(a).is_some() {
        Ok(a.name.to_string())
    } else {
        Err(format!("could not install the approved library \"{}\" (offline?): {}", a.name, out.chars().rev().take(200).collect::<Vec<_>>().into_iter().rev().collect::<String>().trim()))
    }
}

/// Approved libraries that the sources include and that are not installed yet.
pub fn missing<'a>(sources: &[&str], wasm: bool) -> Vec<&'a Approved> {
    let heads: Vec<String> = sources.iter().flat_map(|s| included_headers(s)).collect();
    APPROVED.iter().filter(|a| (if wasm { a.wasm } else { a.avr }) && heads.iter().any(|h| h == a.header) && lib_dir(a).is_none()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn automatic_installs_are_pinned_to_the_versions_in_the_lock() {
        let lock: serde_json::Value = serde_json::from_str(include_str!("../../../../tools/deps.lock.json")).unwrap();
        let libs: Vec<&str> = lock["components"].as_array().unwrap().iter().find(|c| c["id"] == "arduino-libs").unwrap()["libs"].as_array().unwrap().iter().map(|x| x.as_str().unwrap()).collect();
        for a in APPROVED {
            assert!(libs.contains(&format!("{}@{}", a.name, a.version).as_str()), "{} {} is not pinned in deps.lock.json", a.name, a.version);
        }
    }
    #[test]
    fn finds_included_headers_in_all_styles() {
        let h = included_headers("#include <Servo.h>\n  # include \"led.h\"\n#include <avr/pgmspace.h>\n// #include <no.h>\nint x;\n");
        assert_eq!(h, vec!["Servo.h", "led.h", "pgmspace.h"]);
    }
    /// Real network install + compile on both paths. Needs LES_TEST_NETWORK=1, arduino-cli, the AVR core and the WebAssembly toolchain; otherwise reported as NOT RUN.
    #[test]
    fn provisions_an_approved_library_once_and_compiles_with_it() {
        if std::env::var("LES_TEST_NETWORK").as_deref() != Ok("1") { eprintln!("LES-UNRUN-NETWORK: set LES_TEST_NETWORK=1 to test the one-time library download"); return }
        let (Some(cli), Some(r), Some(c)) = (crate::avr_compile::cli(), crate::wasm_compile::root(), crate::wasm_compile::clang()) else { eprintln!("LES-UNRUN: toolchains missing"); return };
        let src = "#include <ArduinoJson.h>\nvoid setup(){ Serial.begin(9600); JsonDocument d; d[\"n\"] = 42; String o; serializeJson(d, o); Serial.println(o); }\nvoid loop(){}\n";
        let f = |c: &str| vec![crate::wasm_compile::SourceFile { name: "sketch.ino".into(), content: c.into() }];
        let avr = crate::avr_compile::compile_with(Some(&cli), &f(src)).unwrap();
        assert!(avr.ok, "{:?} {}", avr.diagnostics, avr.raw);
        let wasm = crate::wasm_compile::compile_with(Some(&r), Some(&c), &[crate::wasm_compile::SourceFile { name: "sketch.ino.cpp".into(), content: format!("#include <Arduino.h>\n{src}") }]).unwrap();
        assert!(wasm.ok, "{:?} {}", wasm.diagnostics, wasm.raw);
        eprintln!("provisioned on first build: avr={:?} wasm={:?}", avr.provisioned, wasm.provisioned);
    }
    #[test]
    fn only_listed_libraries_are_approved() {
        assert!(APPROVED.iter().any(|a| a.header == "ArduinoJson.h"));
        assert!(!APPROVED.iter().any(|a| a.header == "Evil.h"));
        let m = missing(&["#include <DefinitelyNotAvailable.h>\n"], false);
        assert!(m.is_empty(), "unknown headers are never provisioned");
    }
}
