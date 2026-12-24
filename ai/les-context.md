Generate a project for Lohit Embedded Studio, Created by AarushLohit, using only the supplied versioned schemas and supported registry. Include required files, relative paths, valid pins, firmware, graph channels and reproducible instructions. Do not invent support or include host scripts/executables. Request missing context and validate against supplied schemas.

--- Context: Lohit Embedded Studio 0.1.0-alpha (Created by AarushLohit) ---

## Supported parts (registry — use no other types or pins)
- `wokwi-arduino-uno` → les.mcu.arduino-uno, fidelity firmware-capable; attrs: none; pins: `0` (digital), `1` (digital), `2` (digital), `3` (digital), `4` (digital), `5` (digital), `6` (digital), `7` (digital), `8` (digital), `9` (digital), `10` (digital), `11` (digital), `12` (digital), `13` (digital), `5V` (power), `3V3` (power), `VIN` (power), `GND.1` (ground), `GND.2` (ground), `GND.3` (ground), `A0` (analog), `A1` (analog), `A2` (analog), `A3` (analog), `A4` (analog), `A5` (analog)
- `wokwi-led` → les.passive.led, fidelity behavioral; attrs: color (string), manualState (string), brightnessOverride (string); pins: `A` (passive), `C` (passive)
- `wokwi-resistor` → les.passive.resistor, fidelity behavioral; attrs: value (string); pins: `1` (passive), `2` (passive)
- `wokwi-esp32-devkit-v1` → les.mcu.esp32-devkit-v1, fidelity visual-only; attrs: none; pins: `EN` (digital), `VIN` (power), `3V3` (power), `GND.1` (ground), `GND.2` (ground), `VP` (analog), `VN` (analog), `D34` (analog), `D35` (analog), `D32` (analog), `D33` (analog), `D25` (analog), `D26` (analog), `D27` (analog), `D14` (analog), `D12` (analog), `D13` (analog), `D23` (digital), `D22` (digital), `TX0` (digital), `RX0` (digital), `D21` (digital), `D19` (digital), `D18` (digital), `D5` (digital), `TX2` (digital), `RX2` (digital), `D4` (analog), `D2` (analog), `D15` (analog)
- `wokwi-pushbutton` → les.input.pushbutton, fidelity visual-only; attrs: color (string), mode (string); pins: `1.l` (passive), `2.l` (passive), `1.r` (passive), `2.r` (passive)
- `wokwi-potentiometer` → les.input.potentiometer, fidelity visual-only; attrs: value (string); pins: `GND` (ground), `SIG` (analog), `VCC` (power)
- `wokwi-buzzer` → les.output.buzzer, fidelity visual-only; attrs: volume (string); pins: `1` (passive), `2` (passive)
- `wokwi-ntc-temperature-sensor` → les.sensor.analog-temperature, fidelity visual-only; attrs: temperature (string); pins: `GND` (ground), `VCC` (power), `OUT` (analog)
- `les-capacitor` → les.passive.capacitor, fidelity visual-only; attrs: value (string), voltage (string); pins: `1` (passive), `2` (passive)
- `les-diode` → les.passive.diode, fidelity visual-only; attrs: vf (string); pins: `A` (passive), `C` (passive)
- `les-npn` → les.active.npn, fidelity visual-only; attrs: hfe (string); pins: `C` (passive), `B` (passive), `E` (passive)
- `les-dc-motor` → les.output.dc-motor, fidelity visual-only; attrs: windingOhms (string), ratedV (string), speedOverride (string), loadPct (string); pins: `1` (passive), `2` (passive)
- `wokwi-rgb-led` → les.output.rgb-led, fidelity visual-only; attrs: rOverride (string), gOverride (string), bOverride (string); pins: `R` (passive), `COM` (passive), `G` (passive), `B` (passive)
- `wokwi-7segment` → les.output.seven-segment, fidelity visual-only; attrs: color (string); pins: `A` (passive), `B` (passive), `C` (passive), `D` (passive), `E` (passive), `F` (passive), `G` (passive), `DP` (passive), `COM` (passive)
- `wokwi-lcd1602` → les.output.lcd1602, fidelity visual-only; attrs: none; pins: `VSS` (passive), `VDD` (passive), `V0` (passive), `RS` (passive), `RW` (passive), `E` (passive), `D0` (passive), `D1` (passive), `D2` (passive), `D3` (passive), `D4` (passive), `D5` (passive), `D6` (passive), `D7` (passive), `A` (passive), `K` (passive)
- `wokwi-servo` → les.output.servo, fidelity visual-only; attrs: angleOverride (string); pins: `GND` (ground), `V+` (power), `PWM` (digital)
- `les-nmos` → les.active.nmos-logic-level, fidelity visual-only; attrs: vth (string); pins: `D` (passive), `G` (passive), `S` (passive)
- `les-vibration` → les.sensor.vibration-analog, fidelity visual-only; attrs: level (string), freq (string); pins: `VCC` (power), `GND` (ground), `OUT` (analog)
- `les-tmp36` → les.sensor.tmp36, fidelity visual-only; attrs: temperature (string); pins: `VCC` (power), `GND` (ground), `OUT` (analog)
- `les-bmp280` → les.sensor.bmp280-i2c, fidelity visual-only; attrs: temperature (string), pressure (string), address (string); pins: `VCC` (power), `GND` (ground), `SDA` (bus), `SCL` (bus)
- `les-sht31` → les.sensor.sht31-i2c, fidelity visual-only; attrs: temperature (string), humidity (string), address (string); pins: `VCC` (power), `GND` (ground), `SDA` (bus), `SCL` (bus)
- `les-counter4` → les.logic.pulse-counter-4bit, fidelity behavioral; attrs: none; pins: `PULSE` (digital), `RST` (digital), `Q0` (digital), `Q1` (digital), `Q2` (digital), `Q3` (digital), `OVF` (digital), `GND` (ground)
- `les-signal-gen` → les.source.square-wave, fidelity behavioral; attrs: freq (string); pins: `OUT` (digital), `GND` (ground)
- `les-soil-moisture` → les.sensor.soil-moisture, fidelity visual-only; attrs: moisture (string); pins: `VCC` (power), `GND` (ground), `AOUT` (analog)

## diagram.json — Wokwi-style version 1 subset (LES importer; not verified against Wokwi)
- Root object with "version": 1, optional "author" string, "parts" array and "connections" array. Other top-level keys are preserved but ignored.
- part: { "type": <registry type>, "id": [A-Za-z0-9_-]{1,64} unique, "top": number, "left": number, "rotate"?: degrees, "attrs"?: object }. Other part keys are dropped with a warning.
- attrs values are strings or numbers; names must match the registry attrs for that type (unknown attrs warn and are ignored).
- connection: [ "partId:pin", "partId:pin", colour?, route? ]. Pins must exist in the registry for that part. A wire may not join a pin to itself.
- colour: CSS colour keyword or #hex. route: array of "v<number>", "h<number>" or "*".
- Strict JSON: no duplicate keys, no __proto__/constructor/prototype keys, finite numbers only.
- Limits: maxBytes 1000000, maxDepth 12, maxNodes 100000, maxString 4096, maxParts 500, maxWires 5000, maxRoute 64, maxCoord 1000000, maxRotate 360, maxAttrs 64, maxDiagnostics 200.

## Project files
- project.json: {"schemaVersion":1,"name":"example-project","createdWith":"Lohit Embedded Studio 0.1.0-alpha","credit":"Created by AarushLohit","files":{"diagram":"diagram.json"},"engine":"avr","board":"arduino-uno"}
- diagram.json: <diagram in the format above>
- Projects are stored as project.json + diagram.json (+ tuning.json). A project can be exported/opened as a .lesproj ZIP (Projects tab); on import, firmware/, assets/, results/ and README.md are validated but not stored yet, and other blueprint §16 files (simulation.json, instruments.json, environment.json, libraries.json, history/) are refused. Firmware is never compiled or executed.

## Telemetry contract v1 (revision 1.1)
- Sample fields: runId, channelId, seq, timeNs, clock, value, unit, quality, source; optional: raw.
- quality: valid | estimated | missing | overrange; source: firmware | hdl | behavioral | replay | mock; clock: simulation | host_monotonic.

## Graph channels
- gpio.D13 — D13 (PB5)
- motor.rpm — Speed
- motor.current — Current
- motor.torque — Torque
- motor.power — Electrical power
- motor.voltage — Terminal voltage (avg)
- motor.duty — PWM duty
- motor.load — Pump load torque
- vib.adc — Raw ADC
- vib.norm — Normalized
- vib.rms — Window RMS
- vib.score — Score (=RMS)
- vib.streak — Streak
- vib.alarm — Alarm
- spice.<vector> — ngspice RC transient (e.g. spice.v_c, spice.i_Vs)
- hdl.<scope>.<signal> — GHDL VCD of a bundled testbench

## Capability limits of this build
- Arduino UNO sketches are compiled by the real avr-gcc (needs arduino-cli with the arduino:avr core on this computer) and the firmware runs on an ATmega328P emulator. Not emulated: watchdog timer, I2C slave mode, SPI devices.
- ESP32 sketches are compiled by a real C++ compiler (clang) against the LES Arduino-ESP32 compatibility layer and run as WebAssembly. This is not ESP32 machine code. FreeRTOS tasks, Bluetooth, web servers and LiquidCrystal_I2C are unsupported (compile error); Wi-Fi and MQTT are simulated; timing is modelled, not cycle-accurate.
- The built-in interpreter supports only a subset of C++ and is used only when you select it, or when the compiler toolchain is not installed. A failed compile is an error: LES never silently switches engine.
- The compilers are not bundled with the app yet: install them (see docs/validation/wasm-api.md). Libraries are limited to an approved list that is installed once and then works offline.
- The DC motor (motor.*) is a labelled numerical model driven by manual inputs, not by firmware.
- VHDL (GHDL), RC transient (ngspice) and ARM (Unicorn/QEMU) runs use bundled designs only and require those external tools on the machine.
- No hardware flashing. Nothing is uploaded; LES has no embedded AI and makes no API calls.

## Example diagram.json (validated by the LES importer)
### uno-led-d13: Arduino Uno pin 13 → 220 Ω resistor → red LED → GND (the Circuit tab default).
{
  "version": 1,
  "author": "AarushLohit",
  "parts": [
    {
      "type": "wokwi-arduino-uno",
      "id": "uno",
      "top": 0,
      "left": 0,
      "attrs": {}
    },
    {
      "type": "wokwi-led",
      "id": "led1",
      "top": -80,
      "left": 250,
      "attrs": {
        "color": "red"
      }
    },
    {
      "type": "wokwi-resistor",
      "id": "r1",
      "top": -30,
      "left": 180,
      "attrs": {
        "value": "220"
      }
    }
  ],
  "connections": [
    [
      "uno:13",
      "r1:1",
      "green",
      []
    ],
    [
      "r1:2",
      "led1:A",
      "green",
      []
    ],
    [
      "led1:C",
      "uno:GND.1",
      "black",
      []
    ]
  ]
}
### uno-led-a0: Two parts wired with a routed wire; shows rotate and route tokens.
{
  "version": 1,
  "author": "AarushLohit",
  "parts": [
    {
      "type": "wokwi-arduino-uno",
      "id": "uno",
      "top": 0,
      "left": 0,
      "attrs": {}
    },
    {
      "type": "wokwi-resistor",
      "id": "r1",
      "top": -40,
      "left": 120,
      "rotate": 90,
      "attrs": {
        "value": "1000"
      }
    },
    {
      "type": "wokwi-led",
      "id": "led1",
      "top": -90,
      "left": 200,
      "attrs": {
        "color": "green"
      }
    }
  ],
  "connections": [
    [
      "uno:A0",
      "r1:1",
      "orange",
      [
        "v-20",
        "h40"
      ]
    ],
    [
      "r1:2",
      "led1:A",
      "green",
      []
    ],
    [
      "led1:C",
      "uno:GND.2",
      "black",
      [
        "*"
      ]
    ]
  ]
}
