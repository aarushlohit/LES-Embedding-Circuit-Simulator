# Curriculum Acceptance Matrix

Lohit Embedded Studio — Created by AarushLohit

16 December 2026 · master · a332a35059229dda91cbbb66f80614aafb8eb36f plus explicitly identified working changes

All rows need faculty confirmation of variants, component assignments and graph choices. Objectives below come from §7. The full manual was unavailable for independent comparison. No complete practicum was established. See evidence/release.log for named engine tests and evidence/recovery.log for desktop observations.

|Exp|Objective and required behavior|Classification|Components and available workflow|Executed evidence and remaining gap|
|---|---|---|---|---|
|1 Smart irrigation pump (PWM motor control)|Fixed PWM 191/255, 5 s on/off; ESP32 ADC GPIO34, PWM GPIO25, threshold >2600, map to 120–255 through 4095. Test 2599,2600,2601,4095 and recovery.|Mathematical model only|Pump, moisture ADC and PWM. Motor controls and speed, current, terminal, duty and torque plots.|Motor and threshold tests, E2E live tuning. No ESP32 feedback loop or flow calibration.|
|2 Fault alarm with GPIO interrupt|Sequential baseline; GPIO4 fault, GPIO18 alarm, GPIO19 status. Inject faults at multiple phases; measure edge→ISR and edge→LED separately.|Unsupported|Fault switch, scheduler, status and alarm LEDs.|ESP32 GPIO negative fixture. No IRQ latency timeline.|
|3 Energy meter with flash save/restore|Volatile reset versus Preferences flash save/restore; GPIO35 load, GPIO5 save. Test save, reset, power cycle, unsaved changes.|Unsupported|Load, button and Preferences storage.|ADC negative fixture. No reset, power persistence or energy graph.|
|4 Timer-driven temperature monitor|1 Hz timer, ADC temperature conversion (raw/4095*3.3−0.5)*100, alert >8°C. Test JSON and boundary.|Unsupported|Temperature probe, ADC and timer.|Timer probe only. No alert boundary or jitter plot.|
|5 I2C master/slave control|I2C master/slave address 0x08, commands 0–3, LED bits, ACK status; test NACK and disconnected slave.|Unsupported|I2C bus, slave and actuator LEDs.|No dual board or ACK/NACK trace.|
|6 MQTT sensor telemetry|MQTT topic/payload, ADC/uptime every ~3 s when connected; reconnect and link LED.|Unsupported|Broker, ADC, link LED.|No integrated MQTT workflow or packet graph.|
|7 ARM arithmetic (MUL/MLA/SUBS, dot product)|ARM MUL/MLA/SUBS baseline R4=76, R5=0, Z=1; dynamic dot product expected 125. Compare independent arithmetic oracle.|Verified partial|ARM registers and flags in ARM panel.|Arm suite plus desktop R4=76, R5=0, Z=1. Dot=125 in engine suite. No verified instruction timeline.|
|8 ARM load/store addressing modes|Immediate/register/offset load-store examples; compare resulting memory and registers to independent reference; test alignment/bounds.|Verified partial|ARM register and memory fixture.|Address oracle and QEMU comparison. Desktop selector inspected. Unaligned behavior differs. No verified memory graph.|
|9 ARM processor modes and exceptions|ARM processor modes, IRQ/exception entry, CPSR/SPSR and context restoration.|Verified partial|ARM banked registers and stack.|QEMU SWI fixture passes, Unicorn stops. No desktop or complete IRQ workflow.|
|10 VHDL traffic light FSM|VHDL combinational lights and clocked traffic FSM; reset red 100, sensor-triggered green 001, yellow 010, red.|Verified partial|FPGA clock, reset, sensor and lights. Traffic waveform.|GHDL positive and broken FSM tests plus E2E. Combinational variant not independently assessed.|
|11 LPC2148 GPIO switches and LEDs|LPC2148 PINSEL0/IODIR0/IOPIN0/IOSET0/IOCLR0, active-low P0.0–3 switches to P0.8–11 LEDs.|Educational peripheral model|LPC2148 switches and LED readouts.|Scheduled active-low test and legacy register tests. No silicon, fast GPIO or verified desktop timing graph.|
|12 VHDL 4-bit counter (MCU reads the bus)|VHDL 4-bit counter, reset, flag high at 15, wraps to 0; MCU reads GPIO16–19 and 23.|Verified partial|FPGA bus and flag waveform.|GHDL counts to 15 and wraps. MCU sampling and synchronization absent.|
|13 Vibration signal preprocessing (normalize, RMS)|32 ADC samples, nominal 100 Hz, normalize [-1,1], mean-centered RMS. Compare independent vector calculation.|Verified partial|Synthetic ADC and vibration RMS view.|32 samples at nominal 100 Hz and NumPy agreement. No actual acquisition timing.|
|14 TinyML INT8 model conversion|Real INT8 conversion, representative dataset, scale/zero-point, size and inference comparison.|Verified partial|Host tensor converter and reference kernels.|INT8 worker test only. No desktop tensor graph or TFLM.|
|15 Anomaly alarm latch|Threshold >=0.80 for three consecutive windows; latch LED/buzzer, ACK resets. Static sequence triggers at frame 5.|Mathematical model only|Synthetic vibration score, streak, alarm and ACK.|Square-wave desktop latch and reset. No logistic or neural inference.|
