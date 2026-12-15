# Engineering review — commits 2f03872, 0e7f3be, 3ee4b4c
Lohit Embedded Studio — Created by AarushLohit. Review date 2026-12-16. Linux x64 only.

**Reviewer independence: limited.** The same agent (Claude) that wrote these commits performed this review. To compensate,
every check below uses a *different method or tool* than the code under review (matrix exponential vs RK4, hand cycle-count
vs emulator, fresh GHDL designs, fuzz inputs, direct calls into the Rust host). A human or second-agent review is still recommended.
No production code was changed. Reproduction scripts: `docs/review/repro/` (absolute paths are hard-coded to this machine).

Legend: **Confirmed** = reproduced by a command in this review, with output. **Assumption** = reasoning or recollection not
verified against a primary source or a run.

## Summary
| # | Sev | Area | Finding | Status |
|---|---|---|---|---|
| H1 | High | VHDL | Scalar std_logic `U`/`H`/`L`/`W`/`-` changes are silently dropped; signed/integer shown as unsigned codes | Confirmed |
| H2 | High | Tauri host | `run_bounded` deadlocks on >64 KiB tool output and reports it as a timeout | Confirmed |
| H3 | High | Analog/telemetry | ns quantisation collapses SPICE timestamps; desktop accepts τ down to 1 ps | Confirmed |
| M1 | Med | AVR | Intel HEX record types 02/03/05 silently ignored → data placed at wrong address | Confirmed |
| M2 | Med | Motor | `step`/`integrate` have no stability or parameter guard; unstable dt diverges silently | Confirmed |
| M3 | Med | Motor/desktop | Load slider allows torque > stall torque; "pump" runs backwards at steady state | Confirmed |
| M4 | Med | LPC2148 | Model gaps (IOSET read, unmapped offsets read 0, access size ignored, non-LPC memory map) + docs contradict each other on address verification | Confirmed (silicon behaviour: assumption) |
| M5 | Med | Graph Studio | Earlier e2e failures not reproduced (0/10); root cause unknown; e2e relies on fixed sleeps and writes to real user dirs | Confirmed (cause: assumption) |
| M6 | Med | Licensing | No LES licence, no third-party notices; GPL/MPL redistribution obligations not yet addressed | Confirmed (legal reading: assumption) |
| L1 | Low | Motor | Coulomb law: RK4 drops to first order at ω = 0 (k1 sees zero friction) | Confirmed |
| L2 | Low | TinyML | Per-layer INT8 reference reuses TFLite's own intermediates and quant params; DSP oracle is the same formula | Confirmed |
| L3 | Low | Circuit | `maxBytes` counts UTF-16 units; duplicate JSON keys last-wins silently; UTF-8 BOM rejected | Confirmed |
| L4 | Low | Projects/temp | Multi-file save not atomic as a set; fixed tmp name; no dir fsync; project-dir symlink followed; predictable /tmp dirs with default perms | Confirmed by code (threat: assumption) |
| L5 | Low | ESP32 | "Timers verified" means deterministic, not hardware-accurate; ±1 ms tolerance cannot separate tick quantisation from clock error | Confirmed |
| L6 | Low | Tests | Tolerances looser than available oracles; several gaps (see §12) | Confirmed |

---
## 1. Motor and analog solver accuracy
**Verified (Confirmed).** Independent oracle: closed-form linear solution via augmented matrix exponential (Taylor +
scaling/squaring, NumPy), on an *underdamped* motor (eigenvalues −5.03 ± 15.0j; existing tests only cover overdamped,
`engines/motor/tests/reference.rs:12`). RK4 relative ω error at t = 0.1 s: 2.6e-15 (dt 1 µs), 9.8e-16 (10 µs), 2.5e-14 (100 µs), 2.7e-10 (1 ms).
ngspice RC (`engines/analog`): R·C from 1e-12 s to 1e5 s, worst |v − 5(1−e^(−t/τ))| = 1.40e-7 V at every scale.

**M2 (Confirmed)** `engines/motor/src/lib.rs:88-120`: `step`/`integrate` never call `validate()` and do not bound dt.
dt = 20 ms with τe = L/R = 5 ms → i = −1.29e35 A after 1 s, no error. R = 0 runs without error.
Production callers are safe today (bin validates, desktop uses fixed dt = 10 µs and const params), so the risk is latent.
*Fix:* make `integrate` return `Result`, validate params, require dt ≤ 0.5·min(L/R, J/b-ish time constant), reject non-finite state.

**M3 (Confirmed)** `apps/desktop/src-tauri/src/motor_run.rs:69` allows load ∈ [−0.5, 0.5] N·m; stall torque Kt·V/R = 0.3 N·m.
With `LoadLaw::Constant`, load 0.5 N·m gives steady ω = (12·0.05 − 2·0.5)/(2·1e-4 + 0.05²) = −148 rad/s (−1415 rpm) — an
"Exp 1 pump" turning backwards. *Fix:* use a load law that cannot drive the rotor (Coulomb/viscous/pump curve) or cap load below stall and label.

**L1 (Confirmed)** `lib.rs:74` returns 0 friction at ω = 0, so RK4 stage k1 omits Coulomb torque on breakaway:
effective first-step torque 0.2167 N·m vs Kt·i − Tc = 0.2000. Bias Tc/6 for one step per zero crossing → first-order error at
discontinuities. *Fix:* event-locate zero crossings or evaluate the stiction rule per stage.

**H3 (Confirmed)** `engines/analog/index.ts:74`, `apps/desktop/src/sources/useSources.ts:69`: `timeNs = round(t·1e9)`.
τ = 1 ps → all 5008 rows share timeNs 0 (1 distinct timestamp). τ = 1 µs → 4996 distinct of 5008. The desktop RC deck accepts
R ≥ 1 Ω and C ≥ 1 pF (`tools.rs:85`), so the UI can show a vertical line labelled "Numerical model".
*Fix:* reject runs whose output step < 1 ns (as `vcdToSamples` already does), or add a sub-ns time base in contract v2; clamp the UI ranges to τ ≥ 1 µs meanwhile.

## 2. AVR instruction execution and timing
**Verified (Confirmed).** Disassembled `blink.elf`; hand-counted with AVR instruction-set cycle counts
(IN/EOR/OUT/LDI/SUBI/SBCI 1, BRNE 2/1, RJMP 2, NOP 1): toggle period = 8 000 005 cycles. avr8js 0.21.1 measured exactly
8 000 005 between every PORTB write. timeNs is floor(cycles·62.5 ns) (e.g. 500 001 437 for 500 001 437.5) — sub-ns truncation, acceptable.
Coverage note: this validates ~10 opcodes and no peripherals (timer0/millis are not exercised by the busy-wait firmware).

**M1 (Confirmed)** `engines/avr/index.ts:18-25`: types 02/03/05 are ignored. A type-02 segment record placing a byte at
0x10000 instead put it at 0x0000. ATmega328P never needs 02, but ignoring it silently is wrong. *Fix:* implement 02 or reject unknown types.

**L6** `engines/avr/test/avr.test.ts:15` tolerates ±0.5 ms (8000 cycles); the exact 8 000 005 oracle is available — tighten.

## 3. ESP32 capability claims
Claims in `capability-matrix.md:11` match the pinned tests (`engines/esp32/test/esp32.test.ts`); rerun today as part of 55/55.
**L5 (Confirmed)**: "timers verified" is determinism (two icount runs identical) plus ±1 ms on a 1 s delay (measured 999 759 µs).
Arduino `delay()` → `vTaskDelay` can end up to one 1 ms tick early (assumption from FreeRTOS semantics), so the test cannot detect
a clock-scale error below 0.1 %. Wording should be "deterministic; agrees with nominal to 1 ms; not compared with hardware".
GPIO/LEDC/ADC absence: Confirmed on this build; *why* (missing QEMU device models) is an assumption.

## 4. ARM architecture compatibility
Matrix wording (ARM926 not ARM7TDMI; unaligned LDR differs; Unicorn does not vector SWI; steps ≠ cycles) matches the pinned
tests in `engines/arm/test/arm.test.ts`. No new defects. Note `unicorn_run.py:52` `count=max_steps` default 100 000 — a
program that hits the limit reports `reached_until: false` with `fault: null`; callers must check both.

## 5. LPC2148 register model
**M4 (Confirmed by code)** `engines/arm/unicorn_run.py`:
- `:19` reading IOSET0 returns 0 (on silicon it returns the output latch — *assumption from UM10139 recollection*).
- `:19,26` any other offset in the 4 KiB pages (IO1PIN/IO1SET/…, PINSEL1/2) reads 0 and writes are dropped silently. Should fault.
- `:18-25` `size` is ignored; byte/half-word accesses to e.g. offset 5 are dropped.
- `:33` RAM is mapped at 0 (1 MiB); LPC2148 has flash at 0 and 32 KiB SRAM at 0x4000_0000 (*assumption*), so stack/vector placement is not LPC-faithful.
- **Docs contradiction (Confirmed):** `capability-matrix.md:14` says addresses were "checked against UM10139"; the code comment says "reviewer must confirm",
  and the previous report listed them as unverified. No copy of UM10139 was consulted in this review. *Fix:* verify against the manual and cite section/table, or change the matrix to "unverified".

## 6. VHDL waveform conversion
**H1 (Confirmed)** `engines/vhdl/vcd.ts:32` scalar pattern `/^[01xzXZ]/`. GHDL 5.0.1 emits `U!`, `H"`, `L"` for std_logic; all were
dropped: signal `s` lost its initial `U`, signal `w` (H then L) produced **no samples at all**. Vectors with `U` are handled (`:45`).
`signed(3 downto 0) = -2` → value 14; `integer = -3` → 4294967293, unit "code" without signedness. Sub-ns changes (5.001 ns) throw — by design and documented.
*Fix:* accept the nine std_logic values (map U/X/W/- → missing; H→1 and L→0 with quality "weak" or "estimated"), and throw on any unrecognised token instead of skipping; carry signedness from `$var` type or the testbench.

## 7. TinyML quantisation and reference independence
**L2 (Confirmed by code)** `workers/ml/tinyml.py:84-100`: per-layer reference uses TFLite's *own* intermediate input tensor and the
model's own scales/zero-points. That independently checks the kernel arithmetic (0 LSB observed), but not (a) error propagation through
layers end-to-end, (b) whether the converter chose sensible scales, (c) bias scale = s_x·s_w. The DSP "oracle" (`tinyml.py:13-14`) is the
same formula as `packages/dsp` in another language — it catches implementation bugs, not spec errors. Requantisation uses float rounding vs TFLite fixed-point (test allows ±1 LSB; observed 0).
*Fix:* chain the integer reference end-to-end from the quantised input; assert bias scale; derive expected normalisation from the faculty spec, not from LES code.

## 8. Graph Studio intermittent initialisation failures
**Confirmed:** today 10/10 real-app e2e runs passed (12/12 checks each); failure capture never triggered. Earlier unexplained failures therefore not reproduced.
**Confirmed defects in the test:** `tests/e2e/desktop.e2e.mjs` waits with fixed `sleep()` (lines 29-97) rather than conditions; it saves
`e2e-test-project` into the real app-data dir and CSVs into the real Downloads dir.
**Assumptions (candidate causes):** (a) first run after rebuild — WebKit cold start exceeds the fixed sleeps (the post-fix failure was on a first run);
(b) `GraphPanel.tsx:41-42,101` — the plot is rebuilt only when `units` changes, and `units` is derived from `metas`, which only refreshes on `tick`,
which only advances after a successful frame; any frame error before the first successful render (now surfaced, previously thrown inside rAF) would freeze it.
*Fix:* condition-based waits; isolated `XDG_DATA_HOME`/download dir for e2e; record per-frame errors in a counter visible to the test; run e2e ≥ 50× in CI to bound the rate.

## 9. Circuit parser correctness and limits
**Verified (Confirmed):** 1e5-deep nesting, 20 MB input, 3000 parts, 50 000 wires, `__proto__` keys (no pollution), duplicate ids, ±1e309 coords, lone surrogates — all rejected with diagnostics in ≤ 61 ms.
**L3 (Confirmed):** `packages/circuit/index.ts:76` compares `text.length` (UTF-16 units) to `maxBytes`; 1 M Devanagari chars ≈ 3 MB pass. Duplicate keys resolve last-wins silently. A UTF-8 BOM (common from Windows editors) is an `E_SYNTAX` error.

## 10. Tauri IPC permissions and local file handling
**Verified (Confirmed by code):** capability `core:default` only; no shell/fs/http plugins; strict CSP; `freezePrototype`; tool paths from allowlist/env only;
project names `[A-Za-z0-9 _-]{1,64}`; fixed project file names; JSON-validated and size-limited; export names validated; inputs range-checked.
**H2 (Confirmed)** `apps/desktop/src-tauri/src/tools.rs:43-61`: stdout/stderr are read only after exit. Measured: 1 000 B output → OK in 11 ms; 70 000 B and 200 000 B → "timed out after 3s and was killed".
Today's fixtures are small, but a verbose GHDL assertion log or ngspice warning burst would be misreported as a timeout. *Fix:* drain pipes on threads (or `wait_with_output` with a watchdog), keep the byte cap.
**L4 (Confirmed by code)** `projects.rs:19-47`: each file is atomic, the 3-file set is not; tmp name is fixed (`*.tmp-les`, concurrent saves collide); no directory fsync after rename;
`load_from` rejects symlinked files but a symlinked *project directory* is followed on save and load. `tools.rs:28` temp dirs are `/tmp/les-<tag>-<pid>-<n>` with default permissions (readable by other local users on a shared lab PC; pre-creatable → DoS).
`export_text` silently overwrites an existing export of the same name. Exploitation requires local write access to the user's app-data (assumption: acceptable for Phase 1, not for lab PCs).

## 11. Dependency licensing and redistribution
**Confirmed:** no `LICENSE`, `NOTICE` or third-party notices file in the repo; LES packages declare no licence. JS runtime deps: React, react-dom, uPlot, avr8js (MIT), @tauri-apps/api (Apache-2.0 OR MIT).
Rust: 366 crates, mostly MIT/Apache-2.0; MPL-2.0: `cssparser`, `cssparser-macros`, `selectors`, `dtoa-short`, `option-ext`; also Unicode-3.0, BSD-3-Clause, Zlib, ISC.
External engines (not bundled yet): GHDL GPL-2.0, QEMU/Espressif QEMU GPL-2.0, Unicorn GPL-2.0, arduino-cli GPL-3.0, ngspice BSD-3/mixed, TensorFlow Apache-2.0.
**Assumptions (need legal review):** MPL-2.0 needs notice + source availability for those files; bundling GPL engines in installers needs a written source offer;
`unicorn_run.py` imports Unicorn in-process (GPL linking question if distributed); avr-gcc-built firmware is covered by the GCC runtime exception.
Blueprint §207 requires SBOM + notices before release. *Fix:* choose the LES licence, add `cargo about`/license-checker generated notices to the bundle, SBOM in CI.

## 12. Test independence and regression coverage
Confirmed today: `npm test` 55/55, skipped 0 (196 s); `npm run test:rust` 8 + 7; real-app e2e 10/10.
- Motor transient reference covers only real eigenvalues (`reference.rs:12`) → add the underdamped matrix-exp case (repro provided).
- AVR timing ±0.5 ms → exact 8 000 005 cycles.
- Missing regression tests for H1, H2, H3, M1, M4 (IOSET read, unmapped offsets), L3.
- Engine tests skip when tools are missing; CI must fail on `skipped > 0` for the engines it claims.
- No CI exists; e2e is manual. Several "oracles" are formulas written by the same author (DSP, motor steady state) — independent in method, not in authorship.

## Not reviewed
Real hardware; Windows/macOS; avr8js opcodes beyond the blink loop; ESP32 internals of Espressif QEMU; UM10139 itself (not consulted);
performance targets; accessibility. Firebase: the CLI works (`npx firebase-tools` 15.40.0, no account logged in) but there is no Firebase code or config in these commits to review.
