# Claude Handoff

Lohit Embedded Studio — Created by AarushLohit

## Independent review of d86a6d2 · 18 December 2026

1. **Block untrusted compilation pending OS isolation.** Keep the explicit AVR and WebAssembly mode labels. Enforce a restricted filesystem view, disabled network and bounded process-tree lifecycle in the native runner. Add negative boundary tests to the existing ACL, timeout, archive and path coverage. Cancel pending compiles when a project changes and discard stale replies. Update the stale host comments and capability entries.
2. **Make the release gate account for every required test.** Use the same test discovery as `npm test`. Replace network-gated Rust early returns with explicitly unrun outcomes, and keep online provisioning outside the local verification lane. Require current-revision E2E, locale results and signed package evidence for release.
3. **Fix scientific time and VCD handling.** Preserve adjacent nanosecond samples at long offsets, account for sequence gaps and duplicates, track VCD dump-block structure, and keep the reproduced examples in the regression suite.
4. **Finish offline packaging and project recovery.** Bundle notices and pinned offline toolchains, add verified atomic activation and rollback, bound provisioning output, save drafts per project, and preserve or refuse optional archive payloads explicitly.
5. **Reconcile all 15 manifests with the original manual.** Use the manual comparisons to turn the Exp 2 timing and Exp 5 first-frame failures into regressions. Obtain faculty approval for corrected variants and reconcile the Exp 8 assembler warning and Exp 13 printed discrepancy. Label modeled MQTT, LPC2148 and FPGA bus behavior by mode. Keep the validated Exp 14 C deploy route distinct from the heuristic desktop card and the deferred TFLM route.

The [engineering report](FULL_ENGINEERING_REVIEW.md), [execution record](TEST_EXECUTION_LOG.md) and [capability matrix](../../validation/capability-matrix.md) give the revision-specific evidence. The prior handoff below is historical.

16 December 2026 · master · a332a35059229dda91cbbb66f80614aafb8eb36f plus explicitly identified working changes

1. Keep the five before/after regressions and inspect the revised plot, range and save logic. Test mixed-channel gap density, long time precision, separate clock domains and per-project recovery under actual interruption.
2. Preserve the failed matrix record. Verify teardown on repeated clean displays and ensure parent timeout cleans descendants. Keep isolated Downloads and evidence hashes. Provision the hosted toolchain before treating CI as a release signal.
3. Keep student code disabled. Establish isolated execution and platform-specific storage tests before expanding inputs. Resolve the embedded ARM runner inventory, license source and packaging questions before distribution.
4. Treat optional archive preservation, previous-generation restore, per-project autosave and unapplied editor recovery as separate work. Validate public-format project construction and native picker roundtrips.
5. Obtain faculty variants and instrument requirements before expanding ESP32 2–6, IRQ mode, bridge sampling, INT8 desktop and learned inference. Keep model labels. Measure eight-channel rendering and 60-minute and eight-hour workloads. Defer cloud deployment, signing and release to owners.

## Handoff for the next independent review (after remediation, 18 December 2026)

Review the commits after `d86a6d2` on `les/linux-stabilization` (not pushed). Suggested order: (1) try to escape the bubblewrap sandbox in `apps/desktop/src-tauri/src/tools.rs` (symlinks, `/proc`, `/dev`, inherited fds, the arduino data bind, output size) and check that fail-closed holds with user namespaces disabled; (2) re-run the Exp 2 phase sweep and Exp 5 static master against the original manual sketches, including the real UNO slave in AVR mode (only the interpreted slave was fixed and tested); (3) check telemetry seq semantics against every producer; (4) re-test the offline bundle (tamper, wrong key, interrupted activation, concurrent installs) and the extracted DEB (notices, ARM fixtures, no repository reads); (5) confirm the start page and guest/Google behavior (Google is deliberately unavailable); (6) verify the motor `speedOverride` is always labelled manual and that live-quantity edits do move the plots. Known gaps are in `docs/validation/external-blockers.md`. The implementer's gate results are claims, not verification.
