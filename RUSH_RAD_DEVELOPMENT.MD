# Lohit Embedded Studio
Created by AarushLohit

## ESP32 rapid development plan for 16 December 2026

**Target by 23:59 IST** — Complete the Phase 1 ESP32 DevKit V1 track against [LES_MASTER_BLUEPRINT.md, Revision 5.0](LES_MASTER_BLUEPRINT.md). Full completion requires the approved ESP32 curriculum, real firmware execution through the desktop app, a sandboxed local student-sketch workflow, and verified offline release artifacts for the advertised platforms.

**First delivery gate** — Run Experiment 1 from the desktop with compiled ESP32 firmware controlling the virtual pump. The same-day deadline is a target. Full completion depends on the peripheral spike, course materials, sandboxing, native runners and release credentials. Record an explicit partial outcome if any full-completion gate remains open.

## Starting point

- The recorded Espressif QEMU 9.2.2 and Arduino ESP32 core 4.0.0 probe covers boot, UART and timers. On that configuration, GPIO output and enable and LEDC duty read back zero, and ADC produced no result within the probe window. GPIO input injection still needs investigation.
- The ESP32 adapter currently runs trusted probe sketches. The desktop pump uses a numerical model with manual duty control. The standard reference firmware build currently covers AVR.
- ESP32 I²C multi-device execution and local MQTT still need proof. The MCU-to-FPGA bridge and TFLite Micro also remain open for applicable curriculum variants. Windows and macOS testing, offline installers and an OS-level sandbox remain outstanding in the recorded matrix.
- The checkout contains ongoing desktop and validation edits. Preserve those changes and capture the exact tested revision and working-tree state before interpreting evidence.

Sources [capability matrix](docs/validation/capability-matrix.md) · [engine decision record](docs/adr/0007-esp32-arm-engine-findings.md) · [ESP32 probe adapter](engines/esp32/index.ts)

## Today's execution schedule

All times are IST. Keep peripheral investigation, curriculum fixtures and release prerequisites moving as independent workstreams where possible. Reserve the final verification window.

| Time | Work | Checkpoint |
|---|---|---|
| **11:00–12:00** | Capture toolchain availability and the working-tree baseline. Write contract tests first for capability gating, telemetry source, virtual I/O events, reset and replay. Reproduce the pinned probe. Check curriculum fixtures, runner access, sandbox prerequisites and release credentials early. | Baseline logs, failing contracts for missing behavior, and a named blocker for each unavailable prerequisite. |
| **12:00–14:00** | Isolate GPIO direction/latch, external digital input, ADC injection and LEDC output with minimal compiled fixtures. Check pin routing, register behavior and emulator configuration. Choose a route based on proven peripheral behavior and review licensing for any QEMU change. | By 14:00, show a compiled sketch reading an injected input and producing observable output, or identify the exact failing peripheral and unresolved dependency. |
| **14:00–17:00** | Connect the verified runtime to desktop compile/run/cancel/reset, virtual wiring, UART, plots and exports. Finish Experiment 1 end to end. In parallel, prepare fixtures for the remaining experiments and exercise available sandbox and installer paths. | Reproduce the fixed-duty and moisture-driven runs in the app. Capture firmware identity, stimulus, duty, model outputs and exported provenance. |
| **17:00–20:30** | Complete experiments 2–6 where prerequisites pass. Exercise applicable ESP32 variants of 12–15. Verify student sketch isolation, persistence and archive round trips. Run offline clean-machine smoke tests wherever a build and native runner are available. | Mark each experiment, execution mode and platform using observed evidence. Keep incomplete modes gated and use the time to finish independent checks. |
| **20:30–23:59** | Run release checks and independent reproduction where available. Fix regressions, retest affected paths, update the capability matrix and prepare the handoff. | Record whether the full gate passed, with exact evidence, open issues and the next action for each blocker. |

If the core peripheral gate misses its checkpoint, continue isolated device-model investigation, test independent features and keep Experiment 1 firmware mode unavailable until its prerequisites pass. Any behavioral run must declare its `source` throughout the app and exports. Host-compiled sketch logic can have a separately labeled execution mode and does not satisfy the ESP32 firmware gate.

## Acceptance checklist

- [ ] **Engine and desktop.** Build the original sketch offline against a pinned board core and execute the resulting ESP32 image. Prove GPIO input/output, interrupt delivery, ADC, LEDC and timer paths with fixtures. Distinguish compile failure, emulator exit, timeout and cancellation. Verify pause, reset, replay, bounded process cleanup and run export from the desktop.
- [ ] **Experiment 1.** Verify 191/255 duty for the fixed 5 s on/off cycle. Inject raw readings 2599, 2600, 2601 and 4095 on GPIO34 and verify recovery. Observe GPIO25 duty changing through the firmware path. Preserve the distinct `source` of firmware telemetry, manual override, and modeled RPM/current.
- [ ] **Experiments 2–4.** Inject GPIO4 faults at multiple phases and capture edge-to-ISR and edge-to-alarm independently. Verify NVS save, reset, virtual power cycle and unsaved changes. Check 1 Hz temperature sampling, JSON output and the alert boundary.
- [ ] **Experiments 5–6.** Run the virtual I²C master and slave at address 0x08 with commands 0–3, ACK, NACK and disconnect checks. Verify MQTT topic, payload, publish cadence, link state and reconnect with an isolated local broker.
- [ ] **Applicable variants of experiments 12–15.** Confirm ESP32 variants against the lab manual. Verify FPGA counter/flag sampling over GPIO16–19 and 23, ADC sampling and RMS, genuine INT8 inference on TFLite Micro where claimed, and the three-window alarm latch and ACK reset.
- [ ] **Student projects.** Sandbox compilation and execution with restricted filesystem access, network isolation by default, time/resource limits and process-tree cleanup. Verify source and results survive save, reopen, export and import. Retain original firmware and obtain faculty approval for course corrections.
- [ ] **Offline release.** Test clean installs, first-launch checks, dependency repair, student workflow, and update/rollback on the blueprint release targets. Verify version/hash pinning, redistribution and notices, signed artifacts, accessibility, security checks and curriculum acceptance. Advertise only platform and experiment combinations that passed.

## Evidence and closeout

Run and record the following alongside the ESP32 fixture suite, desktop E2E and release checks. The current `build:firmware` task builds the AVR fixture. Capture the ESP32 build and execution separately until that target is integrated.

```bash
npm test
cargo test --release --manifest-path engines/motor/Cargo.toml
npm run build:firmware
npm run probe
npm run test:e2e
npm run test:release
```

Update [docs/validation/capability-matrix.md](docs/validation/capability-matrix.md) with actual per-gate results. Record the command, tested revision, tool versions, OS/architecture, expected and observed behavior, status and evidence path. Mark skips and unrun checks explicitly. Probe inventory establishes tool presence. Fixture tests establish the behavior they exercise.

Keep all source, circuits and measurements local. Phase 1 stays simulation-only with no hardware flashing. AutoFix stays deterministic and circuit-only. Preserve student firmware. Gate unsupported modes and publish only claims backed by recorded evidence.
