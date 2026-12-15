# Capability matrix (Gate A, host: Linux x64, Parrot, 2026-12-15)
Raw probe: `docs/validation/capability-probe.json` (`npm run probe`). Status vocabulary: planned < implemented < automated-verified < independently-reviewed < faculty-reviewed.

| Capability | Status | Evidence / blocker |
|---|---|---|
| AVR blink via real avr-gcc 14.2.0 + avr8js 0.21.1 | automated-verified (Linux x64 only) | engines/avr tests: 500 ms toggles ±0.5 ms in simulated time, deterministic |
| GPIO event → telemetry (scope data) | automated-verified | contract-valid `Sample`s, source=firmware. **Canvas/scope UI not built.** |
| DC motor solver | automated-verified | 8 Rust tests: steady state, closed-form transient (1e-6), 4th-order step-halving, invalid params, stall, duty≠rpm. Parameters uncalibrated. **No independent reviewer yet; tolerances self-chosen.** |
| Exp 1 irrigation rule (behavioral) | automated-verified for boundaries 2599/2600/2601/4095 | Rule interpretation (map range) is an ASSUMPTION pending faculty/manual check. Behavioral only. |
| Live tuning | **not implemented** | needs UI + scheduler |
| Wokwi-subset import/export/validate | automated-verified | 7 circuit tests. Registry has UNO, LED, resistor only; pin names unchecked against Wokwi. |
| ESP32 firmware (GPIO/ADC/PWM/timer) | **BLOCKED** | no qemu-system-xtensa / Xtensa gcc / arduino-cli on host. Not even attempted beyond probe. Firmware mode unavailable. |
| ARM7 / LPC2148 | **BLOCKED** | no ARM toolchain or QEMU; not investigated further |
| VHDL / GHDL, FPGA bridge | **BLOCKED** | ghdl absent |
| ngspice analog | **BLOCKED** | ngspice absent |
| TinyML | not investigated | |
| Desktop app on Win x64 / Linux / macOS arm64+x64 | **BLOCKED / not started** | no tauri-cli; no Windows or macOS runners |
| AutoFix, undo/redo, .lesproj, Agent Prompt, Graph Studio, Firebase, sandbox, signing, installers | **not implemented** | |
