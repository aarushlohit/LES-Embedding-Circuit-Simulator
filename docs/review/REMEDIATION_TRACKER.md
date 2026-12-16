# Remediation tracker
Lohit Embedded Studio — Created by AarushLohit. Findings: `CONSOLIDATED_FINDINGS.md`. Handoff: `HANDOFF_FOR_CODEX.md`.

Status vocabulary: Open · Fixed (self-verified) · Partially fixed · Mitigated · Blocked.
**No item is "independently verified".** The same agent (Claude) wrote and tested every correction. Codex verification is
pending for all rows. "Red" means the regression test, or an equivalent probe, was run against the unfixed code and failed.
That output is kept in `docs/review/evidence/red/`.

| Task | Findings | Status | Commit(s) | Regression tests | Red evidence |
|---|---|---|---|---|---|
| T01 C-locale startup | X-H1 | Fixed (self-verified) | 8d94a58, bd679ef, 7c8ad58 | apps/desktop/test/locale-guard.test.ts (3); e2e locale check; 52-run matrix incl. LC_ALL=C.UTF-8 and LC_ALL=C | T01-c-locale-before-fix.txt |
| T02 Graph error containment | X-H1, C-M5 | Fixed (self-verified) | 8d94a58, ea16cd9 | Graph.tsx boundary; e2e "no graph error panel" and "no uncaught JavaScript errors" | T02-webkit-empty-plot-before-fix.txt |
| T03 Empty/delayed/partial channels | X-H1 | Fixed (self-verified) | 8d94a58, ea16cd9 | telemetry.test.ts view/stats; e2e motor graphs all non-empty | T03-T06-T07-telemetry-before-fix.txt |
| T04 Historical motor flake | X-H1, C-M5 | Mitigated; root cause not provable | 62d881b (analysis), ea16cd9 | 52/52 matrix runs | analysis in docs/validation/e2e-matrix-2026-12-16.md |
| T05 E2E readiness/isolation | X-M10, C-M5 | Fixed (self-verified) | 62d881b | tests/e2e/desktop.e2e.mjs (19 asserted checks), run-matrix.mjs: 52/52 | old script used fixed sleeps and the real HOME (see diff) |
| T06 HDL integrity | X-H4, X-M7, C-H1 | Fixed (self-verified) | 5e10358, 8d94a58 | engines/vhdl/test/vcd-integrity.test.ts (6) | T06-vcd-before-fix.txt |
| T07 Timestamp integrity | X-M2, C-H3 | Fixed (self-verified): reject below 1 ns; v2 contract not started | 2b07b1d, 8d94a58 | engines/analog/test/timebase.test.ts (3), apps/desktop/test/spiceTable.test.ts (4), e2e τ = 1 ps refusal | T07-spice-timebase-before-fix.txt |
| T08 Subprocess bounds/temp | X-H3, C-H2, C-L4 | Fixed (self-verified) | 1728263 | 8 host tests in tools.rs; render-validation.test.ts (5) | T08-subprocess-before-fix.txt, T08-analog-render-before-fix.txt |
| T09 IPC least privilege | X-H3 | Fixed (self-verified) | e116fa9 | src/acl_test.rs (2); e2e runtime denial of plugin:event and plugin:window | T09-ipc-acl-before-fix.txt |
| T10 Project/export safety | X-H2, C-L4 | Fixed (self-verified), Unix only | 8d5c446 | 7 host tests in projects.rs; e2e isolated save and non-overwriting export | T10-projects-before-fix.txt |
| T11 Licensing | X-H5, C-M6 | Partially fixed: **release blocker open** | 6fcec09 | `npm run license:check` (currently FAILS: 7 components lack license text) | not applicable (new capability) |
| T12 Motor | X-M1, C-M2, C-M3, C-L1 | Fixed (self-verified) | a9466f9, 6be267a | engines/motor/tests/events_and_validation.rs (6); original 8 unchanged; host test pump direction; e2e min rpm ≥ 0 | T12-motor-before-fix.txt (+ T12-motor-red.rs) |
| T13 AVR | X-M3, C-M1, C-L6 | Fixed (self-verified); peripherals not expanded | 13e1c4c | engines/avr/test/hex-and-timing.test.ts (4) | T13-avr-before-fix.txt |
| T14 ESP32 claims | X-M4, C-L5 | Fixed (self-verified) | see commit "T14" | esp32.test.ts: exit reason asserted on every run + early-exit test | wording diff in capability matrix |
| T15 ARM/LPC2148 | X-M5, X-M6, C-M4 | Fixed (self-verified) for legacy GPIO and memory map | dfa394c | engines/arm/test/lpc2148-model.test.ts (4) | T15-lpc2148-before-fix.txt |
| T16 Circuit parser | X-M9, C-L3 | Fixed (self-verified) | d930018 | packages/circuit/test/hardening.test.ts (8) | T16-circuit-before-fix.txt |
| T17 TinyML | X-M8, C-L2 | Fixed (self-verified) on host reference kernels; TFLM not built | b79d7a6 | tests/reference/tinyml.test.ts (exact chained reference) | T17-tinyml-before-fix.txt |
| T18 Release gates | X-M10, C-L6 | Fixed (self-verified); CI release runner not provisioned | see commit "T18" | `npm run test:release` (fails on any skip); probe split into inventory and verified | old probe output in commit diff |
