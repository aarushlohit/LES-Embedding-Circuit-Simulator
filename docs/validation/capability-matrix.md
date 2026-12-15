# Capability matrix (host: Linux x64, Parrot 7.5 / Debian 13; updated 2026-12-16)
Status vocabulary: planned < implemented < automated-verified < independently-reviewed < faculty-reviewed.
**Nothing is independently-reviewed or faculty-reviewed yet.** Windows and macOS: **untested, no claims.**
Tolerances were chosen by the implementer before running and are recorded in each test file header; an independent reviewer has not approved them.

## Engines
| Capability | Status | Evidence | Limits / blockers |
|---|---|---|---|
| AVR firmware (avr-gcc 14.2 + avr8js 0.21.1) | automated-verified | engines/avr (4 tests): 500 ms D13 toggles ±0.5 ms sim time, deterministic | ATmega328P subset of avr8js only |
| DC motor numerical model | automated-verified | engines/motor (8) + desktop host (2) | uncalibrated parameters; averaged PWM only |
| Exp 1 irrigation rule | automated-verified (behavioral) | boundaries 2599/2600/2601/4095 | map range is an assumption pending faculty |
| **ESP32 firmware (Espressif QEMU 9.2.2, esp32 core 4.0.0)** | automated-verified **for boot, UART, timers only** | engines/esp32 (5): real compiled firmware; `-icount` runs bit-identical; esp_timer 999 759 µs per 1 s; timer ISR 999/1000 | **GPIO output: not retained (unsupported). LEDC PWM: stub, duty reads 0 (unsupported). ADC: no device, `analogRead` hangs (unsupported).** ⇒ **Exp 1 cannot run in ESP32 firmware mode**; it stays behavioral. GPIO input injection not investigated. |
| ARM instruction execution (Unicorn 2.1.4, ARM926 core) | automated-verified for Exp 7/8 fixtures | engines/arm: MUL/MLA/SUBS R4=76 R5=0 Z=1 C=1; dot product 125; load/store modes vs ARM-ARM oracle; QEMU agrees register-for-register | **No ARM7TDMI model exists in Unicorn or QEMU.** Unaligned LDR: ARM7 rotates (0x11443322); Unicorn returns v6-style 0x00443322; QEMU arm926 takes a data abort. Unicorn does **not** vector exceptions (SWI stops emulation). Steps ≠ cycles. |
| ARM exceptions/modes (Exp 9) on QEMU arm926 | automated-verified (SWI path) | SVC entry, IRQ mask, SPSR=user CPSR, banked SP_svc/SP_usr, LR, return restores CPSR | hardware IRQ (VIC/timer) not exercised; ARMv5 core, not ARM7TDMI |
| LPC2148 GPIO (Exp 11) | implemented: **LES behavioral MMIO model** on Unicorn | firmware drives P0.8–11 from active-low P0.0–3 incl. input changes | register addresses per UM10139 from memory; **not verified against datasheet or silicon**; IOSET read-back not modeled; no other LPC2148 peripherals; CPU is ARM926 not ARM7TDMI-S |
| VHDL (GHDL 5.0.1 mcode) | automated-verified | engines/vhdl (5): Exp 10 FSM self-checking TB, negative fixture fails, VCD→telemetry sequence/timing; Exp 12 counter wrap + terminal-count flag | VCD sub-ns times refused (contract resolution 1 ns); **MCU↔FPGA bus co-simulation (Exp 12 GPIO16–19/23) not implemented** |
| Analog (ngspice 44.2) | automated-verified | engines/analog (6): divider + bridge 1e-9 rel; RC vs analytic < 1e-4 V; diode vs independent Shockley/Newton < 1e-6 V; BJT Ic/Ib = BF within 0.5% | only LES-generated netlists (SPICE `.control` can run shell commands) |
| Exp 13 preprocessing | automated-verified | packages/dsp (5) + TS vs NumPy oracle ≤ 1e-12 | normalization/RMS definitions are assumptions pending manual check |
| Exp 14 INT8 conversion | automated-verified on host | real full-INT8 TFLite (int8 I/O), kernels bit-exact (0 LSB) vs independent integer math on 400×2 layers; float/INT8 decision agreement 99.5% | host `tf.lite.Interpreter` (TF 2.22), **not TFLite Micro**; synthetic seeded data; INT8 file larger than float for this tiny model (1992 vs 1644 B) |
| Exp 15 alarm latch | automated-verified (logic) | ≥0.80 ×3 consecutive latches, ACK resets | manual's static sequence not available to test "trigger at frame 5" |
| MQTT (Exp 6) | not investigated | mosquitto 2.0.21 present | — |
| TFLite Micro | not built | — | — |

## Desktop / product
| Capability | Status | Notes |
|---|---|---|
| Tauri 2 host (Linux x64) | implemented, host unit tests | builds against WebKitGTK 2.54.3 via dev sysroot; Windows/macOS **untested** |
| Graph Studio, circuit canvas, JSON editor, undo/redo, projects | see docs/validation/desktop.md | |
| Installers, signing, updater, sandbox, Firebase, AutoFix, Agent Prompt, .lesproj ZIP | **not implemented** | |
