# Full Engineering Review

Lohit Embedded Studio — Created by AarushLohit

## Independent verification · 18 December 2026

Revision `d86a6d267b29f19dcc734e32fe9d85d9721fac78` on Linux x86-64. The tracked tree was clean at entry. The existing untracked `.claude/` directory was preserved. The review used the locally provisioned environment from `tools/les-dev-env.sh`, local WebKitGTK on Xvfb, and virtual wiring. The prior implementer results were treated as claims. Production source was left intact.

**Release decision: blocked.** The desktop prototype runs locally. Student compiler commands lack the required OS isolation, a superseded build can run in a new workspace, and the release command omits a supported test directory. Curriculum fidelity, clean offline installation and signed distribution remain open.

### Findings

|ID and severity|Location|Evidence and recommended correction|
|---|---|---|
|IV-01 · High|[`tools.rs:120`](../../../apps/desktop/src-tauri/src/tools.rs#L120), [`lib.rs:54`](../../../apps/desktop/src-tauri/src/lib.rs#L54), [`useSim.ts:112`](../../../apps/desktop/src/useSim.ts#L112)|Source review found that the enabled compiler IPC commands use a temp directory, filtered environment, process group and resource limits. The launcher provides no OS-enforced filesystem confinement or network restriction for the host compiler. Web Workers and a Wasm watchdog address guest execution, and the native compile boundary still needs independent enforcement. Gate student compilation until the supported OS can enforce filesystem, network and process limits. Correct the contradictory host and UI safety claims.|
|IV-02 · High|[`test-release.mjs:17`](../../../tools/test-release.mjs#L17), [`package.json:17`](../../../package.json#L17), [`provision.rs:9`](../../../apps/desktop/src-tauri/tests/provision.rs#L9), [`libs.rs:78`](../../../apps/desktop/src-tauri/src/libs.rs#L78)|The gate discovers only direct test children, dropping three nested simulator test files that `npm test` includes. Network-gated Rust tests return successfully before their assertions. E2E and locale runs are outside the gate. Share test discovery and emit explicit blocked/skipped outcomes for unavailable prerequisites. Include desktop E2E, and bind publication to the required verification matrix.|
|IV-03 · High|[`deps.rs:226`](../../../apps/desktop/src-tauri/src/deps.rs#L226), [`deps.rs:281`](../../../apps/desktop/src-tauri/src/deps.rs#L281), [`libs.rs:51`](../../../apps/desktop/src-tauri/src/libs.rs#L51), [`tauri.conf.json:21`](../../../apps/desktop/src-tauri/tauri.conf.json#L21)|The rebuilt DEB and RPM start with local dependencies and tools. The onboarding path requires online Arduino index/core downloads, compile can install unversioned approved libraries, and activation deletes the previous directory before rename. The lock lacks a signature and is Linux x64 only. Ship a signed offline manifest, exact versions for automatic installs, verified staged activation with rollback, and clean-machine health checks.|
|IV-04 · Medium|[`telemetry.ts:23`](../../../apps/desktop/src/telemetry.ts#L23), [`telemetry.ts:36`](../../../apps/desktop/src/telemetry.ts#L36), [`telemetry.ts:78`](../../../apps/desktop/src/telemetry.ts#L78)|Two accepted samples at 9007199254740990 and 9007199254740991 ns returned a single plot point and two CSV rows. Sequence `0,3,3` produced three accepted samples, zero rejected and zero dropped. Use exact or run-relative timestamps for alignment and ranges, retain exact CSV timestamps, and detect sequence gaps and duplicates.|
|IV-05 · Medium|[`vcd.ts:72`](../../../engines/vhdl/vcd.ts#L72)|A new fixture accepted an unterminated dump block and a stray `$end`, and refused a time-zero initialization dump preceding an explicit time marker. Track dump-block structure and support defined initialization semantics with fixtures for all three cases.|
|IV-06 · Medium|[`App.tsx:78`](../../../apps/desktop/src/App.tsx#L78), [`lesproj.rs:310`](../../../apps/desktop/src-tauri/src/lesproj.rs#L310)|Live save/reopen, ZIP round-trip and SIGKILL recovery passed for their asserted fields. The single shared recovery slot excludes unapplied JSON. Archive extras are validated and listed in `not_stored` without persisting them. Add project-keyed atomic drafts, prior-generation recovery and lossless handling or explicit refusal of optional payloads.|
|IV-07 · Medium|[`manifests.test.ts:75`](../../../packages/experiment-schema/test/manifests.test.ts#L75), [`sim.ts:224`](../../../packages/sim/sim.ts#L224), [`labs.ts:323`](../../../apps/desktop/src/labs.ts#L323)|The manifest contract hard-codes outdated availability for the new simulator and Exp 9 cards. Exp 12 uses a behavioral counter beside a separate GHDL run. Exp 14's desktop example uses the heuristic while the C deploy path is exercised externally to that card. Update manifests by mode, use the supplied manual as a versioned source, and require faculty review and mode-specific acceptance evidence.|
|IV-08 · Medium|[`ci.yml:23`](../../../.github/workflows/ci.yml#L23), [`probe-capabilities.mjs:45`](../../../tools/probe-capabilities.mjs#L45)|Hosted workflow provisioning omits required local toolchains. The probe checks per-capability Node evidence rather than release status. Treat its output as scoped engine evidence and publish an independent release verdict, with a fully provisioned tagged runner.|
|IV-09 · Medium|[`deps.rs:174`](../../../apps/desktop/src-tauri/src/deps.rs#L174), [`deps.rs:374`](../../../apps/desktop/src-tauri/src/deps.rs#L374)|Provisioning uses a separate runner that buffers output into unbounded vectors. The nominal corrupt-cache unit test only compares a digest. Use a bounded provisioning runner and add installer-level offline, hash refusal, interruption and concurrent activation regressions. The local IPC cache test below exercised actual checksum refusal.|
|IV-10 · Medium|[`license-inventory.mjs:83`](../../../tools/license-inventory.mjs#L83), [`tauri.conf.json:20`](../../../apps/desktop/src-tauri/tauri.conf.json#L20)|The extracted DEB and RPM each had four files and contained no license notices, SBOM or installer credit text. The license command generates repository artifacts independently of Tauri packaging. Bundle and validate a pinned package-specific notice set and exact attribution in the published artifact. The local declared-metadata check does not establish redistribution clearance.|
|IV-11 · High|[`useSim.ts:108`](../../../apps/desktop/src/useSim.ts#L108), [`useSim.ts:125`](../../../apps/desktop/src/useSim.ts#L125), [`App.tsx:199`](../../../apps/desktop/src/App.tsx#L199)|A real AVR compile delayed three seconds by a local wrapper completed after a switch to a blank ESP32 project. Stop was disabled during the build. The previous sketch's serial marker then appeared in the new workspace. Bind compile jobs to a run generation, cancel on Stop and project changes, and reject late results before launching a worker or changing UI state.|
|IV-12 · Medium|[`labs.ts:48`](../../../apps/desktop/src/labs.ts#L48), [`labs.ts:61`](../../../apps/desktop/src/labs.ts#L61), [`wasmcore.ts:118`](../../../packages/sim/wasmcore.ts#L118)|Manual pp. 4–6. In the exact dynamic sketch, the GPIO4 input fell at 1.250000 s and GPIO18 rose at 2.000026 s while UART printed 6 µs. Log external edge, ISR entry and alarm transition separately. Test multiple phases and obtain approval for an immediate-alarm variant.|
|IV-13 · Medium|[`labs.ts:200`](../../../apps/desktop/src/labs.ts#L200), [`sim.ts:242`](../../../packages/sim/sim.ts#L242)|Manual pp. 11–12. The static master missed the first LED pattern with the wired interpreted UNO slave, then ran 2→3→0→1 and repeated. Dynamic commands 0–3 ACKed. Measure initial bus/receiver readiness and cover the first static frame.|
|IV-14 · Low|[`styles.css:38`](../../../apps/desktop/src/styles.css#L38), [`styles.css:134`](../../../apps/desktop/src/styles.css#L134)|The captured HDL graph screen shows blue navigation and green primary controls. Blueprint §§0/2 require grayscale chrome. Use neutral theme tokens for these controls and retain functional circuit colors.|

### Independent reference checks

- **Wired UNO and ESP32 compatibility mode.** New sketches sampled a pull-up button and drove a resistor/LED with a 23 ms sampling delay. UNO used D4/D7 and actual AVR machine code. ESP32 used D26/D27 and clang/Wasm. Both transitioned off → on → off, printing 91 → 37 → 91 with the virtual ground wired. Removing only the button ground prevented the press response on both. The UNO trace also showed an early initialization edge before sampling began. Physical wiring and flashing were outside the Phase 1 review.
- **Science.** Analytic motor comparisons repeated with worst absolute current and speed errors of about 2.21e-13 A and 4.04e-12 rad/s for the tested friction cases. Real GHDL preserved nine raw logic states. Independent FFT sine, square and DC amplitudes passed. The additional VCD fixture verified gaps, stats and raw CSV and exposed IV-04/05. Real ngspice at τ=17 and 63 µs gave 411 points each, with maximum error below 10 µV against the analytic 3.3 V RC step. Both traces were explicitly refused by the 0.1% minimum-step rounding policy.
- **Manual.** All 15 practicums were compared to the PDF. Exact variants ran within the boundaries described in the [curriculum cross-check](CURRICULUM_ACCEPTANCE_MATRIX.md). Fresh AVR disassembly counted DDR at cycle 13, first PORT write at 18 and 8,000,005 cycles between output toggles.
- **Exp 14.** Eight independently seeded feature pairs plus four boundary fixtures ran on each board path. Every input quantization pair and output integer matched the TensorFlow Lite `BUILTIN_REF` interpreter for the same trained model. The C header is the hand-written integer port. TensorFlow Lite Micro, Xtensa machine code and physical latency were outside this evidence.
- **Dependency provisioning.** Through the app's IPC, a locally available Arduino CLI 1.6.0 archive matching the lock SHA-256 installed and reinstalled in a fresh managed directory. A damaged cache and an invalid replacement from a local curl stub were refused before activation. WASI SDK, Binaryen and AVR core clean provisioning was not exercised. The user excluded network provisioning tests.
- **Defensive coverage.** Existing Rust regressions cover exact generated Tauri grants, source guards, file/output bounds, deadlines and child-group cleanup, symlink confinement, interrupted saves, overwrite avoidance and ZIP limits. TypeScript regressions cover malformed protocol, VCD, Intel HEX, SPICE inputs and circuit imports. Desktop checks cover actual IPC denial, runaway guest termination and crash recovery. These regressions do not establish OS compiler isolation or exhaustive parser coverage. The isolation conclusion is a source inspection of the boundary.

See the [current execution record](TEST_EXECUTION_LOG.md), [curriculum cross-check](CURRICULUM_ACCEPTANCE_MATRIX.md), and [blueprint traceability](BLUEPRINT_TRACEABILITY.md) for coverage and qualifications. The historical review below refers to an earlier revision.

16 December 2026 · master · a332a35059229dda91cbbb66f80614aafb8eb36f plus explicitly identified working changes

Baseline source locations refer to the commit above unless specified. Logs live in evidence/. Tests were rerun locally. Only the five regression cases with before/after results have direct red evidence in this review. Storage and UI changes follow the follow-up instruction to fix issues. Existing student firmware and user projects were untouched.

## LES-01 · High · §13 trace integrity

Reproduced · `apps/desktop/src/telemetry.ts:76-83`

Expected Extrema at measured simulation times, with gaps. Observed — One bucket returned (0 ns,−4) and (3 ns,9) instead of a peak at 1 ns, unknown at 3 ns and trough at 4 ns. Impact — Reversed temporal order and hid a missing observation.

Evidence — red.log vs green.log, decimation test. Disposition — Fixed by selecting original shared indices and both sides of gaps. Limits — Frequent gaps can exceed the soft display budget.

## LES-02 · High · §13 closed intervals

Reproduced · `apps/desktop/src/telemetry.ts:88,97,119 and analysis.ts:8`

Expected Include the right endpoint in raw statistics and CSV. Observed — At 60 s, adding 1e-15 left the same float. Only 1 of 2 samples counted. Impact — Wrong cursor, export and analysis inputs.

Evidence — red.log first assertion, green.log all four consumers. Disposition — Fixed with a strict upper bound. Limits — Seconds as double can still lose separation near the long-duration limit.

## LES-03 · High · §4 provenance

Reproduced · `apps/desktop/src/telemetry.ts:41-47`

Expected Stable unit and source for each run/channel. Observed — Both changed samples accepted under the original metadata. Impact — Mixed data could be labeled as HDL.

Evidence — red.log rejected 0 instead of 2, green.log. Disposition — Fixed by refusing changes and refusing non-simulation data in the simulation view. Limits — Host time plotting remains unavailable.

## LES-04 · Medium · §13 FFT

Reproduced · `apps/desktop/src/analysis.ts:93`

Expected Refuse zero gain. Observed — Two-point Hann returned success with zero amplitude. Impact — False silence at Nyquist.

Evidence — red.log and green.log, rectangular control amplitude 2. Disposition — Fixed with explicit diagnostic and rectangular alternative. Limits — No irregular resampling.

## LES-05 · High · §9 interrupted writes

Reproduced · `apps/desktop/src-tauri/src/projects.rs:286`

Expected Allow another save following a crash. Observed — Uncommitted generation 2 blocked rename with OS error 39. Impact — Persistent save failure despite readable previous state.

Evidence — interrupted.log vs storage.log, disposable incomplete commit. Disposition — Fixed by advancing past orphan numbers, retaining committed backup. Limits — No actual power cut, full disk or cross-platform crash campaign.

## LES-06 · Medium · §16 archive disclosure

Confirmed by source inspection · `apps/desktop/src/help/agentPrompt.ts:20,75 and src-tauri/src/lesproj.rs:210`

Expected Describe discarded payloads consistently. Observed — Help simultaneously promised and denied firmware retention. Impact — Students might discard originals.

Evidence — Compared text with payload list and Rust roundtrip tests. Disposition — Corrected Help. Keep original archives until optional data has lossless support. Limits — No native picker roundtrip.

## LES-07 · High · §10 capability evidence

Confirmed by source inspection · `tools/probe-capabilities.mjs:43-50`

Expected Verify the current tree and every declared evidence group. Observed — Any matching historical subset with passing outcomes was sufficient. Impact — Stale capability labels could mislead.

Evidence — Inspected filter, contractpost.log exercises new predicate. Disposition — Added tree fingerprint, group presence and exit checks. CI builds ARM and motor prerequisites. Limits — Fingerprint excludes tool versions, ignored artifacts and external dependencies. Group coverage cannot detect every removed test.

## LES-08 · Medium · §10 E2E cleanup

Partially verified · `tests/e2e/desktop.e2e.mjs:338 (revised harness)`

Expected Driver and wrapper exit after writing the result. Observed — Batch 3 run 8 reported all 29 checks but Node stayed alive past 150 seconds. Impact — Matrix can stall after assertions finish.

Evidence — stalled-result.json and candidate3.log, live process tree. Disposition — Closed driver pipes, disabled HTTP keepalive and bounded driver shutdown. See teardown.log. Limits — Exact retained handle not proven. Further concurrent soak needed.

## LES-09 · High · §8 redistribution

Confirmed by source inspection · `apps/desktop/src-tauri/src/arm_run.rs:13,174 and docs/legal/LICENSING_REVIEW.md:61`

Expected Document actual delivered runner and fixtures. Observed — Host embeds Python harness while licensing discussion describes a development-only runner. Fixture resolution defaults to the source tree. Impact — No evidence of self-contained or cleared ARM distribution.

Evidence — Inspection of include_str and fixture resolution plus release.log. Disposition — Reconcile harness inventory, tool packaging and selected obligations before distributing. Limits — No installer was produced. Legal conclusions require counsel.

## Desktop and projects

The actual Xvfb/WebKit shell showed monochrome navigation, a single selected experiment, Details, source badges, adaptive time ticks, a statistics table and persistent attribution. See graphs.png and graph.png. Theme switching and attribution passed. No complete keyboard, focus, contrast, responsive layout, scaling, screen reader or reduced-effects audit. Hover-based A/B cursor placement remains pointer dependent. Display pause now records the viewport and Fit all requests an explicit interval. Motor pause was exercised directly. Display pause, pan, zoom, cursor deltas and persistence after restart need separate UI checks. Histogram, FFT and configuration unit tests passed. Image tests cover the time chart. No PDF or general graph replay.

Save and open passed in isolated storage. Added search, blank circuit, name persistence across tabs, duplicate, rename, recoverable Trash and restore. Collision tests preserve existing files. Reload recovery used a blank applied circuit. This is one local snapshot, excludes pending text, does not implement per-project autosave, backup browsing or persistent undo. Two generations are retained on normal saves. Deletion is reversible only. The project ZIP validates a manifest, size, path and hashes in Rust, never launches contents, and retains only project, diagram and optional tuning JSON. Firmware, assets, results and README are omitted. No assertion of lossless interchange. New JSON and ZIP Help exports use the installed registry and prompt. Independent two-part JSON was accepted, but generation of a full ZIP project from public documentation alone was not established.

## Catalog and deterministic AutoFix

Registry inventory with exact IDs, declared fidelity and pin counts is in science.log. One UNO has bundled blink coverage. LED and resistor have limited behavioral treatment. The ten remaining entries are visual only, including the DC motor part. The separate numerical pump panel does not simulate arbitrary diagram wiring. No independent pin-by-pin external compatibility, artwork or component telemetry certification.

Rule evidence in release.log and packages/circuit/autofix.ts:10–23,118–138,270–301. LED_NO_RESISTOR recommends E12 330 Ω for a single 5 V path with 2 V red LED and 10 mA target, giving 9.09 mA. At 3.3 V the 150 Ω choice gives 8.67 mA. LED_OVERCURRENT catches 100 Ω at 30 mA. LED_REVERSED swaps polarity on a supported series path. These three offer corrections. LED_RESISTOR_UNKNOWN withholds guesses. FLOATING_INPUT distinguishes a missing pull from unknown GPIO configuration. SUPPLY_SHORT flags rails, OUTPUT_SHORT depends on direction, CONTENTION distinguishes unequal supplies from uncertain GPIOs. MISSING_GROUND checks powered modules, INPUT_ONLY_AS_OUTPUT detects an LED on GPIO34, MOTOR_DIRECT estimates 500 mA at 5 V and 10 Ω. These eight are diagnostics. No firmware writes or generative dependency in the rule path. Tests cover ambiguity, diff, revalidation, rollback and history. The real desktop ran Check circuit on a valid diagram. Preview and confirmation were not driven for every rule. No general electrical repair claim.

## Evidence limitations

The historical tracker, two reviews, ADRs, red artifacts, handoff, manifests, CI, legal and threat documents were located. Historical results are not counted. ADR 0001 describes a shell still awaiting scaffolding. The baseline already built it. Handoff counts for licensing, IPC and E2E are stale. The curriculum directory differs from the proposed layout. The original PDF and faculty approvals were not verified. This review did not reconstruct every historical commit, read every historical artifact line by line or verify every clause independently.
