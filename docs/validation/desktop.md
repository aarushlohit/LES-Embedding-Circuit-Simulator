# Desktop vertical slice — validation record (Linux x64 only, 2026-12-16)
Windows and macOS: **not built, not tested, no claims.** Linux build uses a dev sysroot for WebKitGTK headers (docs/validation/toolchains.md).

## How it was verified
- Unit: `cargo test` in apps/desktop/src-tauri — 7 tests (motor stream vs engine steady state, input validation, tool allowlist,
  RC deck validation, timeout kill, project name/path refusal, atomic save/load and failed-save non-corruption).
- Browser (headless Chromium via vite preview): AVR firmware runs in a Web Worker at ~real time (4.08 s sim in ~4 s host),
  D13 mean 2.517 V ≈ 50% duty; JSON apply, invalid-JSON diagnostics (E_UNKNOWN_PIN), undo/redo restoring canvas and JSON; 0 console errors.
- **Build first:** the E2E suites run against `node tests/e2e/build-e2e-app.mjs` (production code, generated test practicum codes, own cargo target); see HANDOFF.md "E2E and the practicum lock" and the last section of capability-matrix.md. Lock and Word export are covered by `tests/e2e/lock-export.e2e.mjs`.
- **Real app end-to-end** (`tests/e2e/desktop.e2e.mjs`, tauri-driver 2.2.0 + WebKitWebDriver 2.54.3, real `lohit-studio` binary):
  12 checks — attribution, host capabilities, live motor samples, parameter ACK with simulation time, pause freezes sim clock,
  stop, ngspice RC max = 4.966 V (= 5(1−e⁻⁵)), GHDL testbench + waveform channels with "HDL simulation" provenance,
  CSV export of raw samples with provenance header, project save/reopen, circuit tab, theme toggles both ways.
  **Result: 12/12 in 7 of the last 9 runs. 2 runs failed in the motor section (graph missing/empty in DOM); root cause not identified;
  failure capture (screenshot + page state) is now built into the test.** Treat the e2e as flaky until explained.

## Implemented (Linux x64)
Graph Studio: live plotting at ~30 Hz decoupled from simulation; pause display / pause simulation (motor); zoom (drag box, wheel), pan (Shift+drag),
double-click back to live; A/B cursors with Δt, 1/Δt and per-channel values; axis labels with units; min/max/mean/RMS over visible RAW samples;
min/max-envelope display decimation; dropped/rejected counters; provenance badges (shape + text) and engine string on every graph;
CSV export of raw samples with provenance header; analytic RC overlay explicitly labelled as reference, not data.
Sources: AVR firmware (avr8js, bundled reference hex), DC motor (Rust, live tuning with ACKs), RC transient (ngspice), VHDL (GHDL bundled designs).
Circuit: SVG canvas (drag parts, click-pin-to-pin wiring, select + Delete wires), diagram.json editor with Apply/Revert and line/col diagnostics,
one canonical graph + one transactional history (500), Ctrl+Z / Ctrl+Shift+Z; LED shows firmware D13 state only when connectivity rule passes.
Projects: list/save/open under app data dir, atomic writes, fixed filenames, open is an undoable transaction.
Design: monochrome tokens, light/dark, reduce transparency, reduce motion (also honours OS setting), visible focus, permanent "Created by AarushLohit".

## Known limitations / not done
- Part geometry is LES's own; Wokwi coordinates make parts overlap (resistor over UNO header). Wire routes preserved but drawn straight.
- Motor constant load law back-drives the rotor briefly at start (min −0.28 rpm): correct for a constant external torque, not for a pump.
- AVR runs only the bundled reference firmware; no student firmware compilation (no sandbox). No ESP32 firmware mode.
- No Monaco editor (plain textarea), no logic analyzer / I2C decode / FFT / histogram views, no PNG/SVG/PDF export, no persisted graph configs.
- No autosave, crash recovery, trash, .lesproj ZIP, Agent Prompt export, AutoFix, Firebase, signing, installers, updater.
- Accessibility: keyboard paths exist (tabs, buttons, pins, A/B keys); no screen-reader audit or contrast measurement performed.
- Performance targets (p95 < 100 ms, 8 ch × 1 kS/s ≥ 20 fps, soak) **not measured**.
- e2e test writes a project named `e2e-test-project` into the real app data dir.
