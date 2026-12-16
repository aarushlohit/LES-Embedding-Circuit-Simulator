# Full Engineering Review

Lohit Embedded Studio — Created by AarushLohit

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
