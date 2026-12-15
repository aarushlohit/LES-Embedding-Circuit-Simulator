# Lohit Embedded Studio (LES)
*Engineering the future of embedded systems education.* — **Created by AarushLohit**

Version 0.1.0-alpha. Offline-first embedded systems simulation lab. **Pre-alpha prototype: Linux x64 only; Windows/macOS untested.**
What works and what does not: `docs/validation/capability-matrix.md` and `docs/validation/desktop.md`.

## Develop (Linux x64)
```
source tools/les-dev-env.sh          # private toolchains, see docs/validation/toolchains.md
npm install && npm run build:firmware
cargo build --release --manifest-path engines/motor/Cargo.toml
npm test                              # TS unit + engine + reference tests (engines skip if a tool is missing)
npm run test:rust                     # motor + desktop host
cd apps/desktop && cargo tauri dev    # desktop app (export LES_TOOL_NGSPICE / LES_TOOL_GHDL for RC/VHDL)
node tests/e2e/desktop.e2e.mjs        # real-app e2e, needs tauri-driver + a display and `cargo tauri build --debug --no-bundle`
```
Not affiliated with or endorsed by Karunya University or Wokwi. diagram.json support is a documented subset, not full Wokwi compatibility.
Third-party: avr8js, uPlot, React, Tauri (see About). External engines (ngspice, GHDL, QEMU, Unicorn, TensorFlow) are separate programs.
