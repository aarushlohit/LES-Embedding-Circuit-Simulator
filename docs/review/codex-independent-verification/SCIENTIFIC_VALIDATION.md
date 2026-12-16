# Scientific Validation

Lohit Embedded Studio — Created by AarushLohit

16 December 2026 · master · a332a35059229dda91cbbb66f80614aafb8eb36f plus explicitly identified working changes

## Motor and electrical references

Run motor.py after building the release CLI. For 12 V full duty the supplied parameters give ω″ + 200.1ω′ + 270ω = 60000 − 200000T, ω(0)=0 and ω′(0)=−1000T. The two real roots and current reconstructed from angular acceleration give an independent reference. At 0, 0.05, 0.30 and 0.35 N·m external load, 201 instants per case over 2 s, maximum absolute errors were 2.21e−13 A and 4.04e−12 rad/s or less against a preselected 1e−8 bound. The steady stall torque is 0.30 N·m at 6 A. Larger external load can reverse motion. With Ke=Kt, coupling cancels in the stored-energy derivative, leaving Vi − Ri² − bω² − ωT. Passive friction and quadratic pump loads dissipate energy. Constant signed torque can supply it. This does not establish conservation for independently chosen unequal constants or certify a physical pump.

The 14 motor tests cover underdamping, convergence, steady states, invalid and singular inputs, step limits, Coulomb transitions, stiction, reversal and pump passivity. Only the smooth constant-load cases have a new independent solution here. No calibration, switching or flow validation. The ngspice suite checks divider, bridge, RC, diode and transistor cases. RC error bound 1e−4 V, desktop endpoint 4.966 V at five time constants over 5008 points. The 1 ms case converts. The 1 µs and 1 ps fixtures are refused. At 0.1% maximum absolute timestamp shift relative to minimum spacing, adjacent interval error is bounded by 0.2% by the triangle inequality. This is a policy choice without a signal bandwidth guarantee. Contract 1.1 uses integer ns. No sub-ns claim.

## Signal and processor evidence

Independent GHDL process in independent.mjs changes at 3 ns intervals. U, X, Z, W and dash remain missing, L/H resolve to 0/1 with raw retained. Signed handling relies on metadata or integer type. VCD subset limits in engines/vhdl/vcd.ts:12 include 53 bits, 4096 variables and 16 MB. FFT of 1024 points at 1 kHz gave 62.5 Hz amplitude 3, square fundamental 1.281457724, DC 4. Histogram, missing observations and irregular sampling tests passed. See science.log and green.log.

Rebuilt blink disassembly at 0x80–0x9c gives DDR at 13 and first PORTB write at 18 pre-instruction cycles. Per toggle, 3 + 3 + 5×1599999 − 1 + 2 + 1 + 2 = 8000005. Odd-cycle timestamps floor by 0.5 ns. See [Microchip instruction summary](https://onlinedocs.microchip.com/oxy/GUID-06C36746-0136-4691-8940-69BFD41FCC56-en-US-1/GUID-64F3D141-2594-4755-9103-550108045801.html). Floating D13 is unknown. No additional peripheral claim. Espressif QEMU 9.2.2 with core 4.0.0 ran UART and repeatable timer fixtures. Negative tests pin lost GPIO/LEDC values and incomplete ADC. Deterministic icount gives no silicon timing guarantee.

ARM fixtures target ARMv4T, execute on ARM926EJ-S, and test mismatched unaligned and exception behavior. The educational model maps 512 KiB flash at zero, 32 KiB SRAM at 0x40000000, PINSEL0 at 0xE002C000 and legacy P0 registers at 0xE0028000 + 0/4/8/12. Direction starts as input, writes to SET/CLR affect GPIO outputs, latch differs from pin readback. Reviewed selected [NXP UM10139 Rev. 4 chapter 8](https://www.nxp.com/docs/en/user-guide/UM10139.pdf) material with local excerpts. Legacy non-word access refusal is a model choice. Fast GPIO, remap, complete reset and exception fidelity and exhaustive architecture manual comparison remain unverified.

## DSP and TinyML

Synthetic 32-point windows at nominal 100 Hz use normalization and centered RMS checked against NumPy at 1e−12. Alarm is an RMS substitute, three windows ≥0.8 and ACK reset. No learned inference in this view. workers/ml/tinyml.py:42–93 uses integer accumulation with zero-point adjustment, scaled bias, requantization, activation and clipping. The host test checks INT8 I/O, two fully connected operations and quantization relationships. Re-executed worker in ml.json gave output scale 0.178398788, zero point −86, 0/405 single-rounding mismatches versus 6/405 double. INT8 size 1992 bytes exceeded float 1644 bytes. Decisions agreed on 99.5% of the synthetic fixture, maximum absolute logit difference 4.33. No new independent kernel implementation, real-world accuracy, MCU latency or TFLite Micro result.
