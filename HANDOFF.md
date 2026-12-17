# Lohit Embedded Studio (LES) — Handoff
Created by AarushLohit. Branch: `les/linux-stabilization` (NOT pushed). Date: 2026-12-17.

## What exists now
General-purpose simulation for **Arduino UNO R3** and **ESP32 DevKit V1**. The 15 practicums are ordinary example projects on the same engine.

| Board | Mode (always shown in UI) | How it runs |
|---|---|---|
| UNO | AVR firmware | real `avr-gcc` via `arduino-cli`, firmware on avr8js (ATmega328P) in a Web Worker |
| ESP32 | WebAssembly | clang 19 wasm32 + LES Arduino-ESP32 shim (`engines/wasm/shim/Arduino.h`) + binaryen asyncify, in a Worker. NOT ESP32 machine code |
| either | Interpreter | legacy C++-subset interpreter; only if the user selects it or the toolchain is missing. A compile failure is an error, never a silent fallback |

Features: blank project + board pick, `.ino/.cpp/.h` multi-file, diagram.json paste/Apply, manual wiring, approved-library auto-provision (offline afterwards), Serial Monitor/Plotter, GPIO graphs, sensor sliders, line-highlighted compile errors, `.lesproj` save/export, multi-board projects (Exp 5: ESP32 master + UNO I2C slave).
API support lists: `docs/validation/wasm-api.md`. Actual test results: `docs/validation/capability-matrix.md`.

## Verification status (honest, 2026-12-17)
- Full runs on commit 5a75c40 + 8-channel graph dash patterns: `npm test` 365/365, motor Rust 8/8, host Rust 72/72, `npm run test:e2e` 43/43 (Xvfb, debug build). Logs not committed.
- Covered since the earlier handoff: project rename/duplicate/trash/restore, `.lesproj` GUI import, SIGKILL recovery, runaway-loop cancel, project open navigates to workspace, circuit/code integration on both boards.
- **Not tested:** Windows GUI, macOS, keyboard on a live (non-Xvfb) display, LCD/servo/7-seg by hand.

## Known nits / open items
- Toolbar width shifts; wires route through board art; some labels overlap.
- Toolchains are not bundled. Dev uses `tools/provision-wasm.sh` + `tools/wasm-toolchain.lock.json` and `source tools/les-dev-env.sh`. `tools/deps.lock.json` is the pinned manifest for the in-app dependency manager (work in progress, see progress log).

## Progress log (this session, 2026-12-17, all local, nothing pushed)
- Done: tests green; local commits; `deps.rs` provisioning with sha256 + offline cache + Compilers panel (clean-install test passed); `.deb` built and e2e 43/43 on the extracted binary; Exp 14 deployment test (UNO + ESP32 exact); manual conformance tests; release gate; locale matrix 20/20. Details and limits: end of `docs/validation/capability-matrix.md`.
- Gotcha: after any `cargo test`/`cargo build`, run `cd apps/desktop && cargo tauri build --debug --no-bundle` before `npm run test:e2e` (else the binary loads localhost:5173 and every e2e fails).
- Remaining blockers: Windows/macOS; real `dpkg -i` install and AppImage (need root / extra tools); clean-machine GUI download click-through; TFLite Micro; manual's Exp 13 text typo; avr-core is not in the offline cache; ARM/QEMU/GHDL tools not bundled.

## Needs the owner's decision
Windows/Wine testing, macOS, toolchain bundling, pushing / opening a PR. None done without go-ahead.

## Hard rules (CLAUDE.md)
No generative AI in AutoFix; never rewrite student firmware; never present mock output as firmware (use `source`); no hardware flashing; never upload source/circuits; never mark unrun tests passed; no placeholders as working.

## Commands
`source tools/les-dev-env.sh` · `npm test` · `cargo test --release --manifest-path apps/desktop/src-tauri/Cargo.toml` · `npm run test:e2e` (GDK_BACKEND=x11, fresh `LES_E2E_OUT`) · `cd apps/desktop && npm run build && cargo tauri build --debug --no-bundle`
