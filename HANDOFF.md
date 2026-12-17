# Lohit Embedded Studio (LES) — Handoff
Created by AarushLohit. Branch: `feature/general-simulation` (NOT pushed). Date: 2026-12-17.

## What exists now
General-purpose simulation for **Arduino UNO R3** and **ESP32 DevKit V1**. The 15 practicums are ordinary example projects on the same engine.

| Board | Mode (always shown in UI) | How it runs |
|---|---|---|
| UNO | AVR firmware | real `avr-gcc` via `arduino-cli`, firmware on avr8js (ATmega328P) in a Web Worker |
| ESP32 | WebAssembly | clang 19 wasm32 + LES Arduino-ESP32 shim (`engines/wasm/shim/Arduino.h`) + binaryen asyncify, in a Worker. NOT ESP32 machine code |
| either | Interpreter | legacy C++-subset interpreter; only if the user selects it or the toolchain is missing. A compile failure is an error, never a silent fallback |

Features: blank project + board pick, `.ino/.cpp/.h` multi-file, diagram.json paste/Apply, manual wiring, approved-library auto-provision (offline afterwards), Serial Monitor/Plotter, GPIO graphs, sensor sliders, line-highlighted compile errors, `.lesproj` save/export, multi-board projects (Exp 5: ESP32 master + UNO I2C slave).
API support lists: `docs/validation/wasm-api.md`. Actual test results: `docs/validation/capability-matrix.md`.

## Verification status (honest)
- Earlier full runs (before the manual-test fixes): `npm test` 354/354, Rust 72/72, e2e 38/38, `tsc` clean.
- After the manual-test fixes: **Rust 72/72 pass**, `tsc` clean, `agentPrompt` tests 6/6. **Full `npm test` and `npm run test:e2e` have NOT been re-run since these edits** (my last `npm test` re-run was interrupted). Do this first.
- Manual GUI test on Linux (private Xvfb, isolated HOME): blank UNO + ESP32 projects, compile/run, errors, palette, wiring, undo, pot knob, diagram paste, save/reopen, `.lesproj` export, Check circuit + Fix, theme, Help, second board + per-board mode, interpreter mode, labs Exp 1–6 (Exp 5 I2C master/slave verified end to end).
- **Not tested:** Windows (never launched), macOS, labs Exp 7–15 on the final build, infinite-loop watchdog in the GUI, project rename/duplicate/trash, `.lesproj` import via GUI, LCD/servo/7-seg by hand, keyboard on the live display :0 (works only on Xvfb).

## Uncommitted changes (commit after tests pass; generic identity)
`git -c user.name=LES-dev -c user.email=les-dev@localhost commit …`
Fixes from the manual test: export folder fallback (`projects.rs export_dir`), readable part ids, serial follows output, canvas re-fit, palette first-row click + new part placed in view, modal anchoring, no phantom GPIO/EEPROM entries (avrcore), "Save project" copy, stale-message clearing, Help/limits text rewritten (was stale: said compile was disabled), execution mode is now per-project (resets to Automatic on new project/example), aux files and extra-board sketches survive draft recovery, new board triggers re-fit, interpreter error hints at the real compiler.

## Known nits / open items
- After opening a project from Home the app stays on Home.
- Toolbar buttons shift width as Start/Pause change; wires route through board art; some labels overlap.
- Toolchains are **not bundled**: dev uses `tools/provision-wasm.sh` (+ `tools/wasm-toolchain.lock.json`) and `source tools/les-dev-env.sh`. Installer bundling is undecided.
- Add regression tests for the fixed GUI bugs (palette click, serial follow, export fallback, part ids). Update the capability matrix with the manual-test bug list.

## Needs the owner's decision
Windows/Wine testing, macOS, toolchain bundling, pushing / opening a PR. None done without go-ahead.

## Hard rules (CLAUDE.md)
No generative AI in AutoFix; never rewrite student firmware; never present mock output as firmware (use `source`); no hardware flashing; never upload source/circuits; never mark unrun tests passed; no placeholders as working.

## Commands
`source tools/les-dev-env.sh` · `npm test` · `cargo test --release --manifest-path apps/desktop/src-tauri/Cargo.toml` · `npm run test:e2e` (GDK_BACKEND=x11, fresh `LES_E2E_OUT`) · `cd apps/desktop && npm run build && cargo tauri build --debug --no-bundle`
