# LES execution modes and supported APIs

Created by AarushLohit. This document is the contract for what student code can use. Every statement here is backed by a test named in
[capability-matrix.md](capability-matrix.md). An API that is not listed is **unsupported**: in the compiled modes it is a normal compiler error on the
student's own line (never a silent no-op).

## 1. Execution modes (always shown in the UI)

| Mode | Boards | What really happens | What is simulated |
|---|---|---|---|
| **AVR firmware** | Arduino UNO R3 | The sketch (`.ino` + `.cpp` + `.h`) is compiled by the **real avr-gcc** (`arduino-cli`, host command `avr_compile`); the resulting HEX runs instruction by instruction on an ATmega328P emulator (avr8js) inside a Web Worker. Timer0/1/2, interrupts, USART, ADC, TWI master, SPI, EEPROM are emulated by the CPU model. | The circuit: voltages, parts, sensors, I2C/SPI devices, the world around the pins. |
| **WebAssembly** | ESP32 DevKit V1 | The sketch is compiled by a **real C++ compiler (clang 19, wasm32, libc++)** against the **LES Arduino-ESP32 compatibility layer** (`engines/wasm/shim/Arduino.h`), prepared for suspension (binaryen asyncify) and run in the WebAssembly sandbox inside a Web Worker. **This is not ESP32 machine code**: ints and pointers are 32-bit like the ESP32, but the CPU is WebAssembly and every hardware call is an import into the simulator. | The ESP32 peripherals (GPIO, ADC, LEDC, timers, I2C, UART, NVS, Wi-Fi, MQTT) and the circuit. |
| **Interpreter** | both | The built-in interpreter runs a **subset** of C++ (no structs, classes, templates, pointers...). Single `.ino` only. Used only when the user selects it, or when the real toolchain is not installed (then the UI says so). | Everything. |

Rules enforced by the code: a failed compile is an error, **never** a fallback to another mode; mode names are shown next to Start, in the status line and in the
serial pane; student programs never run natively (only inside avr8js / WebAssembly in a Worker); the compiler runs in the host's resource-limited runner
(env cleared, CPU/file/process-group limits, `#include` outside the sketch and assembler file inclusion refused).

"Genuine ESP32 firmware execution" (Xtensa machine code in QEMU) was evaluated and **not implemented**: the Espressif QEMU on the dev machine has no ADC, LEDC
or I2C peripheral models that could be bridged to the circuit solver, and a 300 MB+ toolchain would have to ship with the app.

## 2. UNO (AVR firmware mode)

Everything avr-gcc and the Arduino AVR core 1.8.8 accept compiles: classes, templates, STL-free C++11/14, pointers, PROGMEM, direct register access
(`DDRB`, `PORTB`, `TCCR1B`, `ISR(TIMER1_COMPA_vect)`), `String`, EEPROM, SoftwareSerial, Wire, SPI, LiquidCrystal, Servo.

Hardware behaviour reaching the circuit (all derived from real pin/PORT/timer edges, never from source text):

| Peripheral | Support |
|---|---|
| GPIO, `pinMode`, INPUT_PULLUP, direct PORT/DDR writes | yes; inputs fed from the solved circuit every 250 µs of virtual time |
| `analogWrite`, `tone`, `Servo` | yes: measured from edges (period + duty) and reported as PWM duty, tone frequency or servo angle |
| `analogRead` (10-bit, 5 V) | yes (first conversion already sees the wired voltage) |
| Timers 0/1/2, `millis`, `micros`, `delay`, timer ISRs, `attachInterrupt` INT0/INT1 | yes (the CPU model) |
| Serial (USART0), Serial Monitor input | yes |
| I2C master (`Wire`) to sensors and to other boards | yes; slave mode **no**: refused with an explicit error |
| SPI | peripheral present, **no virtual SPI devices** exist (transfers return 0xFF) |
| EEPROM | yes, kept across Stop/Start |
| HD44780 `LiquidCrystal` (4-bit) | yes (decoded from the real library's pin traffic) except custom characters and display shift |
| Watchdog timer, sleep power modes, pin-change interrupts on PCINT pins other than those avr8js models | not emulated |

Approved libraries are installed once from the Arduino library index (`libs.rs`): Servo, LiquidCrystal, DHT sensor library, ArduinoJson,
Adafruit BMP280, Adafruit SHT31. Others are normal "file not found" errors.

## 3. ESP32 (WebAssembly mode): API of the compatibility layer

Supported (declared in `engines/wasm/shim/Arduino.h`):

- **Core**: all constants (`HIGH LOW INPUT OUTPUT INPUT_PULLUP INPUT_PULLDOWN RISING FALLING CHANGE ONLOW ONHIGH LSBFIRST MSBFIRST DEC HEX OCT BIN PI ...`), pin
  names for the DevKit V1 (`A0 A3 A4 A5 A6 A7 A10..A19 T0..T9 DAC1 DAC2 TX RX SDA SCL SS MOSI MISO SCK LED_BUILTIN`), `min max abs constrain map round sq radians degrees
  bit* lowByte highByte random randomSeed esp_random`, `F() PSTR() PROGMEM FPSTR pgm_read_* strlen_P memcpy_P ...`, `IRAM_ATTR`, all libc/libm and **libc++ (STL)**:
  `std::vector std::map std::string std::function std::sort ...` (exceptions and RTTI are off).
- **Time**: `millis micros delay delayMicroseconds yield vTaskDelay xTaskGetTickCount esp_timer_get_time` on the **virtual clock**.
- **GPIO / ADC**: `pinMode digitalWrite digitalRead analogRead analogReadResolution(1-16 bit) analogSetAttenuation (no-op) pulseIn pulseInLong shiftIn shiftOut`.
- **PWM**: `analogWrite (8-bit)`, LEDC 2.x (`ledcSetup ledcAttachPin ledcDetachPin ledcWrite ledcWriteTone`) and 3.x (`ledcAttach ledcWrite`), `tone noTone`.
- **Interrupts and timers**: `attachInterrupt attachInterruptArg detachInterrupt`, hardware timers (3.x `timerBegin(freq) timerAttachInterrupt timerAlarm` and 2.x
  `timerBegin(n,div,up) timerAlarmWrite timerAlarmEnable`), handlers run between program steps and cannot block.
- **Serial**: `Serial Serial1 Serial2` with the full `Print`/`Stream` API: `print println printf write available read peek parseInt parseFloat readString
  readStringUntil readBytes find setTimeout flush`; only `Serial` (UART0) is connected to the Serial Monitor/Plotter, UART1/2 output is discarded.
- **String**: the Arduino `String` API (concat, `+`, `substring indexOf replace trim toInt toFloat toUpperCase ...`).
- **I2C** (`Wire`, `Wire1` object exists, bus 0 is wired): `begin(sda,scl) begin((uint8_t)addr) beginTransmission write endTransmission requestFrom available read
  setClock onReceive onRequest` as master **and slave**. Note: as on the real core, `Wire.begin(9)` means SDA=9; slaves use `Wire.begin((uint8_t)9)`.
- **Servo / ESP32Servo**, **LiquidCrystal** (parallel 4-bit), **Preferences** (NVS, kept across Stop/Start), **EEPROM** (emulated on NVS).
- **Wi-Fi / MQTT (behavioural)**: `WiFi.begin status isConnected localIP SSID RSSI macAddress disconnect mode`, `IPAddress`, `WiFiClient`, `PubSubClient` (`setServer
  setCallback connect connected state publish subscribe unsubscribe loop disconnect`): no packet leaves this computer, any credentials are accepted, the broker is virtual.
- **Sensors**: `Adafruit_BMP280` (`begin(addr=0x77) readTemperature readPressure readAltitude`), `Adafruit_SHT31` (`begin(0x44) readTemperature readHumidity`): the chip must
  be wired to the board's SDA/SCL nets, powered and at the right address (as with the real library).
- **Approved external library**: ArduinoJson 7 (compiled from the official library).
- `ESP.getFreeHeap() getChipModel() getCpuFreqMHz() restart()`.

**Unsupported (compile error naming the line):** `BluetoothSerial`/BLE, `WebServer`/`HTTPClient`/`WiFiClientSecure`/`WiFiUdp`, `xTaskCreate`/FreeRTOS tasks, queues, mutexes,
semaphores, `Ticker`, touch/hall/DAC/I2S/RMT/CAN/Ethernet peripherals, `LiquidCrystal_I2C`, `Update`/OTA, SD, `FS`/SPIFFS/LittleFS, deep sleep, C++ exceptions, inline assembly.
`SPI` exists but has no virtual devices (transfers return 0xFF). `INPUT_PULLDOWN` behaves as a floating input in the solver.

## 4. Remaining limitations (honest list)

- The compilers and libraries are **not bundled with the app**. Linux: `tools/provision-wasm.sh` (WebAssembly toolchain, hash-verified, no root) and `arduino-cli` with the
  `arduino:avr` core; approved libraries are fetched on first use and work offline afterwards. Windows/macOS: the architecture is portable (host commands, `wasm-ld`,
  wasi sysroot, binaryen) but the toolchains are not packaged or tested there.
- WebAssembly mode runs one program per ESP32 board; tasks (`xTaskCreate`) are unsupported. A program that never calls an Arduino function in a loop cannot be preempted
  inside WebAssembly: a watchdog stops it after 4 s and the app stays responsive (worker terminated).
- Timing of ESP32 programs is modelled (fixed virtual cost per hardware call), not cycle-accurate. UNO timing is cycle-accurate (16 MHz).
- Extra boards in a project are single-file sketches; the main board supports multiple `.ino`, `.cpp`, `.h` files.
- I2C slave mode works on WebAssembly boards and on the interpreter, not on the AVR emulator.
