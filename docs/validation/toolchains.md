# Development toolchains (Linux x64, Parrot 7.5 / Debian 13, recorded 2026-12-16)
No root install was performed (sudo requires a password). Everything lives in `~/.local/share/les-dev`; `source tools/les-dev-env.sh`.
This is a **developer environment**, not a distribution mechanism: packaging (blueprint §8) is not implemented.

| Tool | Version | Source / verification |
|---|---|---|
| avr-gcc / avr-libc | 14.2.0 | system package (pre-installed) |
| avr8js | 0.21.1 (MIT) | npm, package-lock |
| arduino-cli | 1.6.0 | GitHub release tarball, SHA-256 verified against `1.6.0-checksums.txt` |
| Arduino cores | arduino:avr 1.8.8, esp32:esp32 4.0.0 | Arduino + Espressif official board indexes (private data dir) |
| Espressif QEMU (xtensa) | esp_develop_9.2.2_20261109 | espressif/qemu GitHub release, SHA-256 verified |
| qemu-system-arm | 10.0.13 (Debian) | `apt-get download` (apt signature-verified) + `dpkg -x` into private sysroot |
| arm-none-eabi-gcc | 14.2.1 (Debian 15:14.2.rel1-1) + newlib | same |
| GHDL | 5.0.1 mcode (Debian) | same |
| ngspice | 44.2 (Debian) | same |
| Unicorn | 2.1.4 | PyPI wheel, dedicated venv `venv-emu` |
| TensorFlow / NumPy | 2.22.0 / 2.5.5 | PyPI, venv `venv` |
| Tauri CLI | 2.13.1 | `cargo install tauri-cli --locked` (crates.io) |
| WebKitGTK headers | 2.54.3 (`-dev` debs) | `apt-get download` into sysroot + pkg-config overlay; runtime libs are the installed system ones |
| Mosquitto | 2.0.21 | system package (pre-installed); **not yet exercised** |
| TFLite Micro | — | **not built**; only host `tf.lite.Interpreter` was used |

Install commands (actual): see git history of this file / session log; summary:
`apt-get download ngspice ghdl-mcode ghdl-common qemu-system-arm … libwebkit2gtk-4.1-dev …` then `dpkg -x` each into the sysroot;
`curl` + `sha256sum -c` for arduino-cli and Espressif QEMU; `arduino-cli core install arduino:avr esp32:esp32`;
`python3 -m venv` + `pip install unicorn==2.1.4` / `pip install numpy tensorflow-cpu`; `cargo install tauri-cli --version '^2' --locked`.
For a normal machine: `sudo apt-get install qemu-system-arm ghdl ngspice gcc-arm-none-eabi libnewlib-arm-none-eabi libwebkit2gtk-4.1-dev librsvg2-dev libayatana-appindicator3-dev libxdo-dev` (all from the existing Debian/Parrot repos).
