# ADR 0007: ESP32 and ARM engine decisions after feasibility
**ESP32.** Espressif QEMU executes real compiled Arduino-ESP32 firmware (boot, UART, timers; deterministic with `-icount shift=3,sleep=off`)
but GPIO, LEDC and ADC are unusable for curriculum peripherals. Decision: ESP32 firmware mode is advertised only for UART/timer
experiments; Exp 1–4 remain behavioral. Options to evaluate (not decided): (a) contribute/maintain QEMU device models for
GPIO/LEDC/SAR-ADC (C, GPL-2.0 — licensing review needed); (b) compile sketches for the host against an LES Arduino-API HAL
("host-compiled firmware logic" — a distinct, labelled mode, not ESP32 emulation).
**ARM.** Unicorn for instruction-level labs (Exp 7/8) with LES MMIO models; QEMU arm926 for exception/mode labs (Exp 9).
Neither is ARM7TDMI: unaligned-access and exception differences are pinned by tests and must be shown to students.
LPC2148 peripherals are LES behavioral models until verified against UM10139 by a reviewer.
