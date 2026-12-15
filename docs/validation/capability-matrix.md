# Capability matrix (host: Linux x64, Parrot 7.5 / Debian 13; updated 2026-12-16)
Status vocabulary: planned < implemented < automated-verified < independently-reviewed < faculty-reviewed.
An [independent engineering review](independent-engineering-review.md) assessed commits `2f03872`, `0e7f3be`, and `3ee4b4c`. Verified results are limited to the fixtures and host described in that report. No faculty review was performed. Windows and macOS remain untested. The original tolerances are recorded in the test headers.

## Engines
| Capability | Status | Evidence | Limits / blockers |
|---|---|---|---|
| AVR firmware (avr-gcc 14.2 + avr8js 0.21.1) | automated-verified | engines/avr (4 tests): 500 ms D13 toggles ±0.5 ms sim time, deterministic | ATmega328P subset of avr8js only |
| DC motor numerical model | automated-verified | engines/motor (8) + desktop host (2) | uncalibrated parameters; averaged PWM only |
| Exp 1 irrigation rule | automated-verified (behavioral) | boundaries 2599/2600/2601/4095 | map range is an assumption pending faculty |
| **ESP32 firmware (Espressif QEMU 9.2.2, esp32 core 4.0.0)** | automated-verified **for boot, UART, timers only** | engines/esp32 (5): real compiled firmware; `-icount` timer tuple matches across two runs; esp_timer 999 759 µs per 1 s; timer ISR 999/1000 | **On the pinned build and probe path, GPIO output and enable read back zero, LEDC duty reads zero, and no ADC result is emitted within the 25 s host window.** ⇒ **Exp 1 cannot run in ESP32 firmware mode**; it stays behavioral. GPIO input injection not investigated. |
| ARM instruction execution (Unicorn 2.1.4, ARM926 core) | automated-verified for Exp 7/8 fixtures | engines/arm: MUL/MLA/SUBS R4=76 R5=0 Z=1 C=1; dot product 125; load/store modes vs ARM-ARM oracle; QEMU agrees register-for-register | **No ARM7TDMI model exists in Unicorn or QEMU.** Unaligned LDR: ARM7 rotates (0x11443322); Unicorn returns v6-style 0x00443322; QEMU arm926 takes a data abort. Unicorn does **not** vector exceptions (SWI stops emulation). Steps ≠ cycles. |
| ARM exceptions/modes (Exp 9) on QEMU arm926 | automated-verified (SWI path) | SVC entry, IRQ mask, SPSR=user CPSR, banked SP_svc/SP_usr, LR, return restores CPSR | hardware IRQ (VIC/timer) not exercised; ARMv5 core, not ARM7TDMI |
| LPC2148 GPIO (Exp 11) | implemented: **LES behavioral MMIO model** on Unicorn | firmware drives P0.8–11 from active-low P0.0–3 incl. input changes | legacy port 0 and PINSEL0 addresses checked against UM10139; IOSET read-back and direction/mux gating are incomplete; silicon untested; no other LPC2148 peripherals; CPU is ARM926 not ARM7TDMI-S |
| VHDL (GHDL 5.0.1 mcode) | automated-verified | engines/vhdl (5): Exp 10 FSM self-checking TB, negative fixture fails, VCD→telemetry sequence/timing; Exp 12 counter wrap + terminal-count flag | VCD sub-ns times refused (contract resolution 1 ns); independent GHDL fixture verified timestamps and missing quality; desktop numeric views lose per-sample missing quality; **MCU↔FPGA bus co-simulation (Exp 12 GPIO16–19/23) not implemented** |
| Analog (ngspice 44.2) | automated-verified | engines/analog (6): divider + bridge 1e-9 rel; RC vs analytic < 1e-4 V; diode vs independent Shockley/Newton < 1e-6 V; BJT Ic/Ib = BF within 0.5% | independent RL transient maximum error 1.28e-9 A; trusted LES-generated netlists only |
| Exp 13 preprocessing | automated-verified | packages/dsp (5) + TS vs NumPy oracle ≤ 1e-12 | normalization/RMS definitions are assumptions pending manual check |
| Exp 14 INT8 conversion | automated-verified on host | real full-INT8 TFLite (int8 I/O), kernels bit-exact (0 LSB) vs independent integer math on 400×2 layers; float/INT8 decision agreement 99.5% | host `tf.lite.Interpreter` (TF 2.22), **not TFLite Micro**; synthetic seeded data; INT8 file larger than float for this tiny model (1992 vs 1644 B) |
| Exp 15 alarm latch | automated-verified (logic) | ≥0.80 ×3 consecutive latches, ACK resets | manual's static sequence not available to test "trigger at frame 5" |
| MQTT (Exp 6) | not investigated | mosquitto 2.0.21 present | — |
| TFLite Micro | not built | — | — |

## Desktop / product
| Capability | Status | Notes |
|---|---|---|
| Tauri 2 desktop slice (Linux x64) | 7 host unit tests passed; real-app e2e 12/12 reported checks on each of 3 valid-locale launches, 0/3 launches completed under reviewer’s inherited locale | C locale fails at uPlot import; the earlier motor-stage flake remains unexplained; Windows/macOS **untested** |
| Installers, signing, updater, sandbox, Firebase, AutoFix, Agent Prompt, .lesproj ZIP | **not implemented** | |

## Independent review run (16 December 2026)

`npm test`: 55 passed, 0 failed, 0 skipped. Motor release tests: 8 passed. Desktop host tests: 7 passed. AVR reference firmware build passed. The capability probe completed as a tool inventory. The [review](independent-engineering-review.md#verified-scope-and-execution-record) records independent references, limitations, and release blockers.
