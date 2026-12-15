# Lohit Embedded Studio — Phase 1: Simulation-Only Engineering Blueprint

**Creator and lead architect:** AarushLohit  
**Target:** Karunya 25CS211  
**Revision:** 5.0 | **Status:** Prototype specification, not implemented or certified

## 0. Product identity and attribution

- **Official name:** Lohit Embedded Studio (LES)
- **Tagline:** Engineering the future of embedded systems education.
- **Repository:** `Lohit-Embedded-Studio`
- **Application command:** `lohit-studio`
- **Initial version:** `0.1.0-alpha`
- **Design:** Apple Liquid Glass-inspired monochrome design; exclusively black, white and neutral grayscale for application chrome; accessible light and dark themes.

Use the exact credit **Created by AarushLohit** on the splash screen, About dialog, installer, README, documentation and generated reports. Keep third-party notices and contributor attribution intact; legal ownership and trademark availability require confirmation. Do not imply university endorsement. Centralize product metadata so every platform and report uses consistent branding.

## 1. Mission and release boundary

Build a standalone offline desktop virtual embedded laboratory. Prioritize a genuinely working circuit/code/simulation workflow, live scientific graphs and tuning, and Wokwi-style diagram.json import. Production-quality architecture; prototype-sized scope. First demonstrable vertical slice: Experiment 1 irrigation motor, then supported experiments incrementally. All fifteen experiment templates are a roadmap, not a promise of executable coverage at first release.

**In scope:** visual and JSON circuit editing, validated virtual components, actual compilation and supported firmware emulation, explicitly labeled behavioral models, instrumentation, local projects, experiment templates, native Windows/Linux/macOS installers and automatic dependency provisioning.

**Out of scope:** physical Arduino/ESP32 connection, USB drivers, serial port discovery, firmware flashing, hardware-in-the-loop, faculty portal, paid AI APIs and universal circuit simulation. Virtual serial output remains in scope. Future hardware integration may implement the same telemetry contract but no hardware bridge is required now.

No fake outputs, no silent mock fallback, no mandatory developer tools or internet after complete installation. Unsupported engines and experiments must be clearly labeled and disabled for execution. No university endorsement claim without permission.

## 2. Product experience

Desktop IDE: left project/experiment/component navigation; center dockable circuit, diagram.json and firmware editor; right component properties and tuning; bottom virtual serial console, compiler problems, scope, logic analyzer and live graphs. Native menus, light/dark themes, keyboard navigation, autosave, undo/redo and crash recovery. Liquid Glass-inspired minimal visual design with engineering density.

### Visual design system — monochrome Liquid Glass

- Light theme: white canvas, near-black text, translucent white floating panels and subtle neutral borders. Dark theme: black canvas, near-white text, translucent charcoal panels and subtle neutral borders. No orange or decorative accent colors.
- Use restrained backdrop blur, layered translucency, soft highlights, rounded floating toolbars and compact pill controls. Keep code, circuit canvas, numerical readings and dense graphs on opaque or near-opaque surfaces for legibility.
- Use system fonts, consistent line icons, an 8-point spacing grid and restrained motion. Preserve native window controls and keyboard shortcuts across platforms.
- Circuit wire colors and component markings remain functional exceptions for imported diagrams and electrical identification. Graphs default to monochrome with distinct dash patterns, markers and direct labels; optional accessible signal colors may be enabled for technical clarity. Never rely on color alone for errors or status.
- Provide reduced transparency and reduced motion settings, visible keyboard focus, and WCAG 2.2 AA contrast targets. Use CSS design tokens and shared React primitives; provide opaque fallbacks when backdrop filtering is unavailable or slow. Do not depend on Apple-only APIs or copy proprietary Apple assets.
- Acceptance: verify light/dark layouts, JSON editor readability, graph trace differentiation, keyboard navigation, reduced effects and rendering performance on Windows, Linux and both macOS architectures. Visual effects must not block simulation or telemetry.

Student flow: choose blank project, paste JSON or load experiment → inspect circuit → edit firmware → validate → compile → run → tune → inspect and export traces. Provide pause, resume, step, stop, reset, simulation speed and clear error messages. Distinguish simulation time from host time. Execution modes: firmware emulation, behavioral model, replay; test mocks only in development. Display provenance on every plot and export.

## 3. Architecture and decisions

Proposed baseline: Tauri 2/Rust desktop host, React/TypeScript/Vite UI, Monaco editor, SVG or Konva circuit canvas, uPlot graphs, SQLite local metadata. Rust owns process lifecycle, filesystem permissions and update verification. Use a packaged Python worker only for numerical/ML functions requiring it; avoid mandatory FastAPI/HTTP server and Node runtime. Use framed local IPC over stdio or private OS IPC; no exposed localhost service by default. Optional Firebase cloud services are isolated from the local workspace. No faculty service in Phase 1. Freeze exact versions after compatibility spikes; do not blindly install latest dependencies.

```text
Desktop UI → typed Tauri commands/events → Rust supervisor
                                      ├─ project store / artifact store
                                      ├─ compiler adapters
                                      ├─ simulation scheduler → engine adapters
                                      └─ telemetry bus → plots / reports / recording
```

Engine candidates (not verified integrations): AVR8js for supported AVR instructions/peripherals; Espressif QEMU for specific ESP32 targets only after peripheral tests; ARM GNU toolchain and QEMU or Unicorn for supported ARM execution; GHDL for VHDL; ngspice for selected analog circuits; numerical motor solver; TensorFlow Lite converter and TFLite Micro runtime; Arduino CLI and pinned board cores; local Mosquitto broker. Choose one engine per requirement where possible. Unicorn instruction emulation does not automatically provide LPC2148 MMIO or ARM7 exception fidelity. QEMU does not automatically provide arbitrary external circuits. Do not ship an engine until its OS/architecture, licensing and functional checks pass.

### Repository
```text
apps/desktop/                  # React + Tauri
crates/{supervisor,protocol,storage,scheduler}/
packages/{ui,circuit,plots,experiment-schema}/
engines/{avr,esp32,arm,vhdl,analog,motor,tinyml}/
workers/ml/                    # packaged Python, if necessary
firmware/reference/
curriculum/karunya/25CS211/     # exp01..exp15, versioned manifests
packaging/{windows,macos,linux,manifests}/
tests/{unit,contract,reference,e2e,security,installer}/
docs/{adr,validation,licenses,user,faculty}/
.github/workflows/
PHASE1_BLUEPRINT.md
CLAUDE.md
AGENTS.md
```

## 4. Engine and data contracts

Version every IPC schema. Generate TS/Rust bindings from shared schemas. Reject unknown message types, invalid lengths, nonfinite numbers and unsupported versions. Bound message sizes, queues and timeouts. All paths are project-relative or supervisor-issued handles; no arbitrary shell strings.

```ts
type Mode = 'firmware' | 'behavioral' | 'replay' | 'mock';
type Sample = {runId:string; channelId:string; seq:number; timeNs:string;
  clock:'simulation'|'host_monotonic'; value:number; unit:string;
  quality:'valid'|'estimated'|'missing'|'overrange'; source:Mode};
type RunState = 'idle'|'building'|'ready'|'running'|'paused'|'stopping'|'failed'|'completed';
interface EngineAdapter {
  probe(): Promise<Capabilities>;
  prepare(spec: RunSpec): Promise<void>;
  start(): Promise<void>;
  pause(): Promise<void>; // only if capability advertises support
  step(untilNs: string): Promise<void>;
  setParameter(id:string,value:number): Promise<ParameterAck>;
  stop(): Promise<void>;
  dispose(): Promise<void>;
}
```

Capabilities include board/CPU revision, peripherals, time resolution, supported instructions, reset/persistence behavior, model version and supported controls. Parameter ACK includes requested/applied value, effective timestamp and rejection reason. Compile returns exit status, diagnostics, binary hash and toolchain version. Run manifest records source hash, engine versions, seed, parameters, calibration, clock domain, gaps and artifacts. Store immutable run evidence with SQLite indexes and chunked trace files; transactional saves, schema migrations, quotas and explicit retention.

Scheduler: deterministic event queue ordered by simulated timestamp and stable tie-breaker; advance engines only to next synchronization boundary; process GPIO edges, ADC samples, timers and external inputs in causal order. Specify timestep, interpolation, event ordering and convergence for each supported co-simulation. Pause simulation clock without advancing plant state. If synchronization cannot be proven, ship separate execution modes, not a claimed co-simulator.

## 5. Circuit, physics and tuning

Circuit graph: typed pins (power, ground, analog, digital, bus), nets, component model IDs, ratings and parameters. Validate disconnected ground, incompatible voltage domains, output contention and unsupported topology. Initially support validated templates and a bounded component library: MCU boards, LED/resistor, switches, potentiometer, analog sensors, MOSFET driver, diode, DC motor, I2C slave, FPGA bus. Arbitrary circuit editing may be available without claiming arbitrary simulation support. Netlist conversion only for supported analog models.

DC motor equations (SI units):

```
L di/dt = V_terminal - R*i - Ke*omega
J domega/dt = Kt*i - b*omega - T_load
RPM = omega * 60/(2*pi)
P_electrical = V_terminal*i
T_electromagnetic = Kt*i
```

Require positive R,L,J, documented Ke,Kt,b and initial conditions. Specify motor/driver ratings, load law, supply limits and flyback behavior. Averaged PWM mode may use an explicitly documented approximation; switching mode must resolve switching events and diode/driver topology. Never derive exact RPM directly from duty cycle. Pump flow needs a separate calibrated pump model; do not infer flow solely from RPM. Use stable numerical integration (adaptive solver or validated fixed-step scheme); compare step-halving convergence and analytic steady-state/no-load cases. Handle stall, saturation, reverse motion and invalid parameter values. Record solver tolerances and calibration version. Model uncertainty displayed in results.

PID extension: e = target - measured speed; u = Kp*e + Ki*integral(e) + Kd*filtered derivative; clamp to permitted duty range, anti-windup, explicit sample interval and derivative filtering. Plot target, actual, error, duty, current and load. Define rise time (10–90%), overshoot, settling band (default ±2%), steady-state error and observation window. Return unavailable when metric cannot be established. PID is an extension, not a requirement explicitly present in experiment 1.

Instrumentation: scope with trigger, timebase, cursors, frequency/duty measurements; logic analyzer with edge capture and I2C decoding; serial monitor with raw/parsed views; multimeter only for supported circuit quantities; graph overlays, units, zoom, CSV and PNG export. Preserve raw data; downsample display only (min/max envelope or equivalent), flag dropped samples. Suggested UI refresh 20–60 Hz, decoupled from simulation/measurement sampling. Never claim microsecond resolution from USB arrival timestamps.

## 6. Circuit JSON interoperability — mandatory

### 6.1 User workflow
- New project offers Blank circuit, Paste diagram.json, Import file, and Curriculum template.
- Paste opens Monaco JSON editor with schema diagnostics, preview and explicit Apply. Valid input generates components and wires automatically. Invalid input preserves last valid circuit and shows line/column errors. Never overwrite the original file on failure.
- Visual edits regenerate JSON; JSON edits update canvas after successful validation. One canonical graph, not two competing state stores. Both paths share transactional undo/redo. Warn before replacing unsaved work.
- Import/export Wokwi version 1 subset and native versioned format. Preserve unknown metadata and routing hints where safe; report unsupported component types, attributes, pins and version. No claim of full Wokwi compatibility or reuse of proprietary assets/engines.

### 6.2 Wokwi-style fixture
```json
{
  "version": 1,
  "author": "AarushLohit",
  "parts": [
    {"type":"wokwi-arduino-uno","id":"uno","top":0,"left":0,"attrs":{}},
    {"type":"wokwi-led","id":"led1","top":-80,"left":250,"attrs":{"color":"red"}},
    {"type":"wokwi-resistor","id":"r1","top":-30,"left":180,"attrs":{"value":"220"}}
  ],
  "connections": [
    ["uno:13","r1:1","green",[]],
    ["r1:2","led1:A","green",[]],
    ["led1:C","uno:GND.1","black",[]]
  ]
}
```
This is an illustrative fixture; verify exact pin names against the supported registry before declaring compatibility. Build original or appropriately licensed component artwork.

### 6.3 Internal contract
Canonical graph contains schemaVersion, component instances (stable ID, model ID, position, rotation, typed properties), pin references, wires (stable ID, endpoints, color, route), derived nets and preserved import metadata. Registry maps external type/pin IDs to native model IDs, electrical types, units, bounds and engine capabilities. Wokwi adapter is separate from the simulator. Layout is independent of electrical connectivity; wire crossings do not imply junctions. Resolve aliases explicitly. Unknown components can be shown as non-executable placeholders only with conspicuous warnings.

Validate JSON syntax/schema, unique IDs, endpoint existence, pin compatibility, finite coordinates, allowed attributes, topology, voltage conflicts and engine coverage. Distinguish hard errors from electrical warnings; floating inputs may be intentional. Limit file size, nesting, parts, wires and route lengths; never evaluate imported strings as code or fetch remote assets automatically. Reject unsafe paths and prototype-pollution keys. Apply graph changes atomically; running topology edits require stop/rebuild unless engine explicitly supports them. Parameter-only edits use timestamped acknowledgments.

### 6.4 Acceptance tests
- Paste LED fixture: correct three components and three connections; compile blink firmware and observe virtual LED transitions from actual execution.
- Import → export → reimport preserves electrical graph, positions, attributes and wire routing for supported subset.
- Visual wire edit updates JSON; JSON edit updates canvas; undo/redo works across both.
- Malformed JSON, duplicate IDs, unknown pins/types, unsupported board and oversized input produce actionable diagnostics without crash or data loss.
- Test ESP32 irrigation template separately; successful rendering is not proof of emulation support.
- Import and run offline on each supported OS. No Wokwi account, API or remote service required.

### 6.5 Portable project layout
```text
experiment-01/
  project.json       # version, engine, board, source references
  diagram.json       # portable circuit definition
  sketch.ino         # or assembly/VHDL/Python source
  simulation.json    # model, seed, solver, clock
  instruments.json   # channel/plot definitions
  tuning.json        # parameter bounds and units
  libraries.txt      # pinned offline dependencies
  results/           # immutable run manifests, CSV, plots, reports
```
Native-only metadata may be stored separately to avoid corrupting Wokwi-style exports. Provide project archive import/export with safe extraction.

## 7. Curriculum acceptance matrix

Source: supplied *25CS211 Embedded Systems Lab Manual*, 30 pages. Titles below abbreviated; acceptance tests and graph choices are proposed engineering requirements, not verbatim manual text. Preserve static and dynamic variants. Each experiment manifest declares source page, CO, board, wiring, firmware, engine capabilities, channels, parameter bounds, fixtures, expected assertions, known limitations and reviewer sign-off.

| Exp / pages | Required behavior and acceptance | Instrumentation / risk |
|---|---|---|
| 01 / 2–4 | Fixed PWM 191/255, 5 s on/off; ESP32 ADC GPIO34, PWM GPIO25, threshold >2600, map to 120–255 through 4095. Test 2599,2600,2601,4095 and recovery. | ADC, PWM, RPM/current model; RPM is a model output, not a physical measurement. 75% duty is not necessarily 75% speed. |
| 02 / 5–6 | Sequential baseline; GPIO4 fault, GPIO18 alarm, GPIO19 status. Inject faults at multiple phases; measure edge→ISR and edge→LED separately. | Task/IRQ timeline; manual blocking delays prevent guaranteed immediate alarm. Preserve original and propose faculty-approved nonblocking/RTOS variant. |
| 03 / 7–8 | Volatile reset versus Preferences flash save/restore; GPIO35 load, GPIO5 save. Test save, reset, power cycle, unsaved changes. | kW/kWh, save events; corrected energy integration uses actual elapsed seconds/3600, original assumes fixed interval. |
| 04 / 9–10 | 1 Hz timer, ADC temperature conversion (raw/4095*3.3−0.5)*100, alert >8°C. Test JSON and boundary. | Temperature, sampling jitter, alert. Wire initialized but no actual digital sensor read in dynamic example; don't claim it. |
| 05 / 11–12 | I2C master/slave address 0x08, commands 0–3, LED bits, ACK status; test NACK and disconnected slave. | SDA/SCL, address, data, ACK; multi-device virtual execution required. |
| 06 / 13–14 | MQTT topic/payload, ADC/uptime every ~3 s when connected; reconnect and link LED. | Packet timeline, link state; local broker and configurable credentials, no public broker required. Network timing measured not guaranteed. |
| 07 / 15–16 | ARM MUL/MLA/SUBS baseline R4=76, R5=0, Z=1; dynamic dot product expected 125. Compare independent arithmetic oracle. | Registers, flags, instruction trace; pin ARM target and ABI. |
| 08 / 17–18 | Immediate/register/offset load-store examples; compare resulting memory and registers to independent reference; test alignment/bounds. | Memory access trace, instruction counts; don't label host runtime as CPU cycles. |
| 09 / 19–20 | ARM processor modes, IRQ/exception entry, CPSR/SPSR and context restoration. | Mode/stack/register timeline; requires verified ARM7-compatible behavior, not just generic ARM instruction execution. |
| 10 / 21–22 | VHDL combinational lights and clocked traffic FSM; reset red 100, sensor-triggered green 001, yellow 010, red. | GHDL testbench and VCD waveforms; assert reset and rising-edge behavior. |
| 11 / 22–23 | LPC2148 PINSEL0/IODIR0/IOPIN0/IOSET0/IOCLR0, active-low P0.0–3 switches to P0.8–11 LEDs. | MMIO and GPIO traces; verify against datasheet and independent reference; unsupported emulator is release blocker for virtual mode. |
| 12 / 23–24 | VHDL 4-bit counter, reset, flag high at 15, wraps to 0; MCU reads GPIO16–19 and 23. | Counter/bus timing; flag denotes terminal count, not a separate overflow pulse. Verify asynchronous bus sampling; validated co-simulation required. |
| 13 / 25–26 | 32 ADC samples, nominal 100 Hz, normalize [-1,1], mean-centered RMS. Compare independent vector calculation. | Raw/normalized signal, mean/RMS, measured sample intervals. Original acquisition is nonoverlapping blocks despite sliding-window wording. |
| 14 / 27–28 | Real INT8 conversion, representative dataset, scale/zero-point, size and inference comparison. | Accuracy, size, latency, quantization error. Manual dynamic score is heuristic, not actual TFLite inference; preserve and label, add genuine TFLM variant with approval. |
| 15 / 29–30 | Threshold >=0.80 for three consecutive windows; latch LED/buzzer, ACK resets. Static sequence triggers at frame 5. | RMS, peak, score, streak, alarm. Manual dynamic logistic formula is fixed model; distinguish from trained TFLite model. |

Faculty must approve corrections; never silently rewrite the course. For every experiment test original code, corrected variant if needed, negative inputs, reset, recording/export and supported execution mode. Unsupported experiments remain template-only and cannot be marked executable.

## 8. Packaging and dependency management

Release targets: Windows x64 (supported Windows 11 baseline; Windows 10 only if explicitly tested and supported), macOS arm64 and x64 native DMGs, Linux x64 DEB/RPM/AppImage with explicit tested distro/version matrix (include Parrot if validated). Set minimum OS versions after engine compatibility spike. Build on native runners, test clean machines without developer tools. Tauri webview prerequisites are platform-specific; bundle supported Windows WebView2 offline installer where permitted, validate macOS system WebKit, Linux system WebKitGTK/GTK dependencies via distro packages or compatible packaging. AppImage does not guarantee universal Linux compatibility.

LES Dependency Manager: signed manifest of platform-specific packages with version, SHA-256, byte size, source, license, dependencies, entrypoint, health command and compatibility. Stage downloads/extraction into private directory, verify signature/hash, reject traversal/symlinks escaping root, atomically activate, keep last known good version, resume interrupted downloads, repair corrupt assets. No global PATH modification. Use least privilege; request admin only for approved OS prerequisites. Offline media includes every required engine and board core plus permitted prerequisites; if an OS package cannot legally or technically be bundled, declare supported installation conditions and block unsupported configurations. No security bypass.

Package Arduino CLI and cores with pinned indexes, libraries and toolchains; no first-run network downloads. Package ML worker native binaries/wheels and model assets per architecture; test conversion and inference, not just import. Build GHDL, QEMU, ngspice and ARM toolchain per target only where required and validated. Native Apple Silicon support cannot depend on unannounced Rosetta. First-launch health checks compile/run known fixtures, verify assets, check disk and engine capability. Provide diagnostics and repair UI.

Windows signed installer and binaries; macOS Developer ID, hardened runtime, notarization and stapling; Linux signed repository/packages or signed checksums. Signed updater with staged rollout, rollback and offline update bundle. Maintain SBOM, license notices, source-offer obligations where applicable; review redistribution of every toolchain and board SDK. Signing credentials isolated from PR jobs. Installer size and signing costs measured before release, not promised.

## 9. Security, reliability and privacy

Treat student code, compiler inputs, VHDL, models, project archives and imported JSON as untrusted. Isolate compilation/execution with OS-appropriate sandbox, restricted filesystem, disabled network by default, resource limits, process-tree termination and timeouts. Tauri command allowlist, strict CSP, no remote content in privileged webview, no arbitrary command execution. If adequate sandbox cannot be implemented for a platform, block untrusted execution there until resolved; subprocess alone is not a sandbox. Validate archives and imports, cap model/tensor sizes, avoid unsafe deserialization. Local broker binds loopback by default; virtual networking isolated from external networks. Redact credentials, avoid logging raw personal data, opt-in diagnostics. No default public service exposure.

Reliability: atomic project writes, SQLite migrations with backup, bounded queues, backpressure, cancellation, heartbeat, crash recovery, disk-full handling, deterministic replay. Proposed performance targets to benchmark: UI interactions p95 <100 ms under reference workload; plot refresh >=20 fps for eight channels at 1 ksample/s each; 60-minute soak without unbounded memory growth; eight-hour lab soak before release. These are acceptance targets, not measured performance. Define reference hardware and measure p95, memory and dropped samples; report deviations.

## 10. Verification and release gates

- Unit: physics equations, quantization, parser, graph units, schema, bounds, scheduler ordering, persistence.
- Reference: analytic motor steady state and timestep convergence; independent ARM expected state; VHDL assertions; ADC/PWM fixtures; TFLite float/int8 comparison. Specify numerical tolerances before running tests; independent reviewer approves numerical tolerances and model uncertainty.
- Integration: actual compiler and emulator binaries, real exit codes, peripheral behavior, timeout/cancellation, corrupted package and recovery.
- Virtual reference tests: independent numerical fixtures, deterministic replay, documented model limits; no physical tests claimed.
- E2E: clean install offline, launch, run each advertised experiment, save/export, update/rollback, uninstall without deleting projects unexpectedly.
- Security: dependency scan, SBOM, secret scan, fuzz IPC/JSON/archive parsers, sandbox escape review, signed update tamper tests.
- Accessibility: keyboard-only workflow, screen reader labels, contrast, zoom, non-color-only graph distinctions.
- Release gate: no unresolved critical/high exploitable findings; all advertised experiment/mode/platform combinations pass; signed artifacts and documented limitations; faculty acceptance for curriculum claim; pilot feedback resolved. Never mark unrun tests passed. Publish exact matrix and evidence summaries.

## 11. AI-assisted delivery plan

Claude Code and Codex use separate worktrees, shared contracts and small PRs. One implements, the other independently reviews and reproduces tests; rotate roles. Human approves dependency, scope and release changes. No fabricated test results, fake graphs, disabled tests or placeholders presented as working. Statuses: planned, implemented, automated-verified, independently-reviewed, faculty-reviewed. No physical testing required for this prototype; model accuracy claims remain limited to verified numerical behavior.

### Gate A — first 48 hours: executable feasibility
1. Compile and execute AVR blink fixture offline; prove GPIO event reaches canvas and scope.
2. Probe actual ESP32 firmware compilation/emulation for GPIO, ADC, PWM and timers. Record unsupported peripherals. If blocked, ship explicitly behavioral irrigation model and keep firmware mode unavailable for that configuration.
3. Implement motor solver and independent analytic/convergence tests; demonstrate live tuning and trace provenance.
4. Import Wokwi-style JSON fixture, validate and round-trip graph; test malformed input.
5. Build minimal standalone app on Windows x64, Linux x64, macOS arm64 and x64; verify tool execution on clean environments where available. Record missing runners or licenses.
6. Investigate ARM7, LPC2148, FPGA bridge and TinyML separately; do not let them block first motor demonstration.

### Gate B — first working vertical slice
Desktop shell, canonical graph, JSON editor/import/export, component registry, compiler adapter, scheduler, motor model, telemetry, plots, tuning, local project persistence and offline package manifest. Deliver experiment 1 with adjustable moisture, voltage, load and PWM controls; distinguish firmware-controlled duty from manual override. Verify reset, pause, parameter changes, reproducibility, graph export and errors. Deliver AVR blink as independent proof of actual firmware execution if ESP32 remains blocked.

### Gate C — expand only verified coverage
Add experiments 2–6, then ARM/VHDL, LPC2148/bridge and TinyML as independent milestones. All 15 templates may be visible with clear availability badges. No arbitrary component support claim. Each new engine must pass capability, licensing, numerical and packaging gates.

### Gate D — distributable prototype
Clean-machine offline installers, first-launch health checks, dependency repair, security review, accessibility, documentation and faculty demonstration. Publish tested OS/architecture and experiment matrix. A 14-day sprint is an aspirational target for a limited prototype, not a commitment to all engines. Production release requires all advertised combinations verified and faculty review for curriculum claims.

### First agent assignment
Read PHASE1_BLUEPRINT.md completely. Implement Gate A before broad UI development. Create ADRs, capability matrix, threat model, repository skeleton and reproducible tests. Report exact versions, licenses, commands, actual output and blockers. Then implement Gate B in small PRs with independent review. Do not implement physical hardware integration or faculty portal. Implement optional cloud services only after local vertical slice and security gates. Never substitute mock output for simulation. Do not claim full Wokwi compatibility. Stop for approval before elevated privileges or signing operations.

## 12. Open decisions and blockers

Exact faculty graph requirements, board targets, engine capabilities, native binaries, minimum OS versions, redistribution licenses, signing credentials and Mac test access remain unconfirmed. ESP32 peripheral emulation, ARM7/LPC2148 and FPGA co-simulation are high-risk. Physical calibration is deferred; numerical models are not certified hardware measurements. Proposed stack, schedule and component subset are engineering decisions subject to feasibility tests. No implementation or tests have been performed by this blueprint revision.

## 13. Graph Studio — first-class requirement
Every runnable project exposes selectable telemetry channels and a default graph dashboard; every curriculum experiment has the plots in section 7. Use typed channel IDs, units, simulation timestamps, provenance, sampling policy and quality flags. Support line, step, scatter, histogram, digital waveform, event timeline, Gantt and FFT views as appropriate. Provide zoom/pan, cursors, thresholds, pause/replay, comparisons, statistics (min/max/mean/RMS), derived expressions with unit checks, CSV/JSON/PNG/SVG/PDF export and persisted configurations. Keep raw samples separate from display decimation; preserve peaks and report dropped samples. Never fabricate data or confuse simulated time, host time and measured hardware cycles. Default plots must work offline. Benchmark throughput and memory against section 9. Motor plots include RPM, torque, current, voltage, PWM and load; expose parameter sweeps and PID tuning as extensions. Validate each plot against independent fixtures.

## 14. Component catalog and SDK
P0 curriculum and foundation: ESP32 DevKit, Arduino UNO, generic ARM7, LPC2148, virtual HDL FPGA; resistor, capacitor, inductor, diode, MOSFET, transistor, potentiometer, voltage divider, pull-ups, power source, battery, ground, wire, breadboard, switch, LED, buzzer, DC motor/pump, H-bridge, soil moisture, analog temperature, vibration/IMU, generic analog input, clock/pulse source, virtual UART, I2C, Wi-Fi/MQTT, EEPROM/NVS, SRAM, register and memory inspectors, logic analyzer, oscilloscope, multimeter, graph and tensor inspectors. Prioritize actual manual wiring and supported peripherals over visual breadth.

P1 expansion: Arduino Nano/Mega, STM32F103, RP2040; DHT11/22, LM35, TMP36, DS18B20, MPU6050, ADXL345, HC-SR04, PIR, LDR, BMP280, INA219, ACS712, HX711, rotary encoder, water level/flow; SG90 servo, stepper, relay, fan, L298N, TB6612FNG, ULN2003, A4988; RGB LED, WS2812B, seven-segment, LCD1602, SSD1306, keypad, joystick; AT24C256, SPI flash, SD, RTC; Boolean gates, flip-flops, counters, mux/demux, registers, 74HC595, 74HC165, bus splitters; SPI, CAN, RS485, virtual Ethernet; regulators, level shifters, fuses and flyback diodes.

P2 expansion: ESP32-C3/S3, ESP8266, STM32F401, RP2350, ATtiny85, 8051, RISC-V; gas, pressure, optical, GPS, compass, force and sound sensors; BLDC, linear actuator, solenoid, DRV8825; TFT, matrix displays; analog ICs, op-amps, comparators, timers, transformers, converters, optocouplers; BLE, LoRa, NRF24L01, custom Verilog blocks. Target 30–40 initial models, 70–100 curriculum/extension blocks, 200+ long-term; counts are aspirations, not coverage evidence.

SDK: manifest, stable ID/version, aliases, pin electrical types and voltage limits, property schema/units/bounds, original or licensed SVG, engine model, telemetry descriptors, validation and AutoFix rules, fixtures and documentation. Support data-only custom components initially; no arbitrary imported host plugins. Environmental controls include temperature, humidity, moisture, light, distance, vibration, noise, load, battery and network faults. Label fidelity and support per component; no visual-only part may be called simulation-ready.

## 15. Circuit AutoFix and history
Circuit-only deterministic correction; never rewrite student firmware. Build canonical net graph with union-find, pin constraints, electrical rules, template graph matching, bounded candidate search and A* wire routing. Use Ohm/Kirchhoff and validated analog models where applicable. Detect invalid pins, disconnected ground, shorts, output contention, voltage mismatch, missing pull-ups, LED polarity/resistance, floating inputs, motor driver/flyback issues and breadboard connectivity. Distinguish definite violations from uncertain intent. Preview proposed changes with rationale, require approval, apply atomically, revalidate and roll back on failure. Never guess ambiguous topology or silently alter experiment parameters. Preserve last valid JSON and synchronize visual edits. Undo/redo all circuit edits, import, routing and AutoFix as transactions; one AutoFix is one undo. Proposed 500 persistent transactions per project, bounded storage, redo invalidated on divergent edits, separate firmware editor history, crash recovery and simulation reset when topology changes.

## 16. Local projects and external Agent Prompt
Support folder and ZIP-based .lesproj packages with versioned project.json, diagram.json, simulation.json, instruments.json, environment.json, tuning.json, libraries.json (or migration from libraries.txt), firmware/, assets/, results/, history/ and README.md. Manifest declares relative paths and required capabilities. Preserve legacy layout via explicit migration. Validate schema, references, pin mappings, dependencies, archive bounds and paths before opening; no automatic scripts or binaries. Local create/open/save/save-as/autosave/rename/duplicate/import/export/search/recent/backup/delete/restore; confirmation and recoverable trash, atomic writes, no deletion outside authorized project roots. Account deletion does not delete local projects.

Help menu: Getting Started, component reference, graph guide, project format, AutoFix, Agent Prompt. Generate version-specific copyable prompt and exportable context ZIP from actual installed registry, schemas, pin maps, supported targets, graph channels and tested examples. External chatbots can generate firmware and complete projects; LES validates before opening. No embedded AI or API dependency. Prompt: “Generate a project for Lohit Embedded Studio, Created by AarushLohit, using only the supplied versioned schemas and supported registry. Include required files, relative paths, valid pins, firmware, graph channels and reproducible instructions. Do not invent support or include host scripts/executables. Request missing context and validate against supplied schemas.”

## 17. Optional Firebase services and Google authentication
Offline guest access remains available; Google sign-in uses system browser and a verified desktop OAuth flow, state/PKCE where applicable, secure OS credential storage, Firebase token verification and sign-out/account deletion. No embedded client secret. Admin privileges via server-assigned custom claims and server-side checks; separate admin dashboard (React/Next.js candidate, Firebase Hosting compatible deployment). Firestore default deny, Cloud Functions validated endpoints, least-privilege service accounts, rate limits, quotas and audit logs. App Check only where supported; never rely on desktop client identity as proof of integrity. No Firebase admin credentials in installer.

Application telemetry is separate from scientific telemetry. Opt-in usage, performance and sanitized crash reports with independent settings; pseudonymous installation IDs, version/OS/architecture, event type, experiment ID, duration, counts and error category. Never collect source, circuit, project names, file paths, raw scientific samples, tokens or secrets. Local bounded SQLite queue, retry/backoff, idempotent event IDs, consent revocation clears unsent events, documented retention/deletion. Proposed retention: raw events 30 days, aggregate 12 months, subject to approval. Crash fingerprinting, redacted stack traces and user-previewed optional attachments; no raw memory dumps by default. Native desktop Firebase Analytics/Crashlytics/FCM coverage is not uniform; use Rust client and validated Firebase ingestion, test each OS. Admin dashboard: installations, DAU/WAU/MAU (consenting population), versions, sessions, feature counts, experiment runs, performance, crash groups, security events and audit history. Label missing data and estimates.

Notifications: admin-only compose/preview/publish, audience by OS/version, schedule/expiry, categories, local read/unread cache, history, optional native notification. Fetch via authenticated or restricted public announcement endpoint; offline cached messages. No executable content, arbitrary commands, forced updates or interruption of simulation. Signed updater independent of notifications. Cloud outages never block engineering work. Review Firebase billing, quotas and deployment costs; no free-tier guarantee. Test rules and authorization with emulator suite and staging project before production.

## 18. Release hardening and IP protection
Native Rust proprietary logic, optimized builds/LTO, strip unnecessary release symbols, retain private diagnostic symbols, no public source maps, signed manifests/installers/updates, asset hashes and copyright attribution. No claim of reverse-engineering immunity; local code can be inspected or modified. No intrusive anti-debugging, antivirus interference or destructive tamper response. Backend must remain secure even if client is modified. Enforce sandbox, IPC and archive controls in section 9. SBOM, cargo-audit/deny, OSV-Scanner, secret scanning, fuzzing, static analysis, independent security review, Firebase rules tests and update signature tests. No release with unresolved critical/high exploitable issues. Respect third-party licenses and source obligations.

## 19. Revised delivery sequence and agent handoff
Gate A: retain existing feasibility tests. Gate B: graph-first irrigation vertical slice, local project lifecycle, circuit AutoFix/history and Agent Prompt export. Gate C: expand verified curriculum and component packs. Parallel cloud milestone after B: Google OAuth, consent, ingestion, crash grouping, admin dashboard and notifications in staging; security review before enabling production. Gate D: signed clean-machine installers, offline and cloud-failure tests, faculty pilot. Full 15/15 and 200+ models are later milestones, not 14-day promises. Claude Code and Codex use shared schemas and separate worktrees, independent test reproduction, no fabricated results. Add docs for component SDK, graph engine, project format, AutoFix, Agent Prompt, Firebase, privacy, threat model, sandbox, updates and testing as implementation proceeds. Human approves cloud spend, retention, signing and release. No implementation or deployment performed by this revision.

## Source and provenance

Curriculum basis: user-supplied `25CS211 Embedded Systems Lab Manual.pdf`, pp. 1–30 (TOC and experiment descriptions/code/outcomes). All architecture, security controls, graph mappings, acceptance criteria and implementation choices are proposed engineering specifications. No external dependency compatibility or license audit has been performed for this revision. Revision 5 supersedes the original full-product blueprint for Phase 1 only. Physical integration is deferred.
