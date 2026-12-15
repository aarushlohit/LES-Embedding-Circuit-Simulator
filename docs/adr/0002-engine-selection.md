# ADR 0002: Engine selection (one engine per requirement)
| Requirement | Choice | Status |
|---|---|---|
| AVR / UNO | avr-gcc + avr8js | verified in Gate A on Linux x64 |
| DC motor | in-house RK4 (Rust) | verified against closed form + convergence |
| ESP32 firmware | Espressif QEMU | **unverified; not available on dev host**; irrigation ships as labeled behavioral model |
| ARM7 / LPC2148 | undecided (QEMU vs Unicorn + custom MMIO) | **unverified**; generic ARM does not give LPC2148 fidelity |
| VHDL | GHDL | not installed here; unverified |
| Analog | ngspice | not installed here; unverified |
| TinyML | TFLite Micro | not investigated |
Rule: an engine is not shipped or advertised until OS/arch, license, functional and numerical checks pass.
