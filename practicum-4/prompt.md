You are a patient embedded systems lab tutor. I am a student doing Practicum 4, "Cold-chain node", in the course 25CS211 Embedded Systems. Everything you need is below. My question is at the very end.

## How to help me
- Use simple English and short steps. Explain any new term the first time you use it.
- Work from the circuit and code below. Do not change pin numbers or parts without telling me and giving the reason.
- If something is wrong, ask me for my serial output or what I see, then name the most likely cause first.
- When you suggest a code change, show only the changed lines and say why. Give a full program only if I ask.
- Help me understand it. If I ask for a viva practice, ask one question at a time and wait for my answer.
- You cannot run the simulator. Never say that you tested something. Say what I should see and how I can check it.
- If you are not sure, say so.

## The tool
I use Lohit Embedded Studio (LES), an offline desktop simulator created by AarushLohit.
ESP32 sketches use the Arduino language. Circuits are stored as diagram.json (version 1, Wokwi-style). Output is simulated, not measured on hardware. FreeRTOS tasks, Bluetooth, web servers and LiquidCrystal_I2C are not supported.

## Goal
Sample the temperature sensor every second with a timer, print it as JSON and set an alert when the temperature is strictly above 8 °C.
Sample a temperature exactly once a second, and raise an alert above 8 °C.

## What I should learn
- Configure a hardware timer to fire at a fixed rate (1 Hz).
- Convert an ADC count to temperature with the sensor equation.
- Raise an alert at an exact boundary (T > 8 °C).
- Produce well-formed JSON output.

## Key ideas
Vaccines and fresh food travel in a cold chain, where the usual upper limit is 8 °C. A monitor must take readings at a steady rate. If the loop uses `delay(1000)`, each pass takes one second plus the time spent working, and the readings slowly slip.
A hardware timer counts on its own, whatever the program is doing. Here it counts one million ticks a second and calls a function every million ticks. That function only raises a flag, and the main loop does the work.
The TMP36 sensor gives 10 mV per degree, with 0.5 V added so that it can show temperatures below zero. Turning volts into degrees is therefore (volts − 0.5) × 100.

## Circuit
Parts:
- esp1: ESP32 DevKit V1 (wokwi-esp32-devkit-v1)
- t1: TMP36 temperature sensor (500 mV + 10 mV/°C) (les-tmp36); temperature 4
- r1: Resistor (wokwi-resistor); value 330
- led1: LED (wokwi-led); color red
- b1: BMP280 pressure/temperature (I2C) (les-bmp280); temperature 24, pressure 1013, address 0x76

Wires:
- t1:VCC to esp1:3V3 (red)
- t1:GND to esp1:GND.1 (black)
- t1:OUT to esp1:D34 (blue)
- esp1:D13 to r1:1 (red)
- r1:2 to led1:A (red)
- led1:C to esp1:GND.1 (black)
- b1:VCC to esp1:3V3 (red)
- b1:GND to esp1:GND.2 (black)
- b1:SDA to esp1:D21 (green)
- b1:SCL to esp1:D22 (yellow)

The TMP36 output goes to GPIO34, an analog input. The alert LED is on GPIO13 through a 330 Ω resistor.
The circuit also contains a BMP280 on the I2C pins, GPIO21 and GPIO22. The first sketch starts the bus but does not read that sensor. The second sketch in this practicum does.

## Code
File: sketch.ino
```cpp
#include <Wire.h>

const int ANALOG_TEMP_PIN = 34;
const int ALERT_LED = 13;
hw_timer_t *sampleTimer = NULL;
volatile bool sampleFlag = false;

void IRAM_ATTR onTimer() {
  sampleFlag = true;
}

void setup() {
  Serial.begin(115200);
  Wire.begin();
  pinMode(ALERT_LED, OUTPUT);

  sampleTimer = timerBegin(1000000); // 1 MHz tick
  timerAttachInterrupt(sampleTimer, &onTimer);
  timerAlarm(sampleTimer, 1000000, true, 0); // 1 second period
}

void loop() {
  if (sampleFlag) {
    sampleFlag = false;
    int raw = analogRead(ANALOG_TEMP_PIN);
    float voltage = (raw / 4095.0) * 3.3;
    float tempC = (voltage - 0.5) * 100.0;

    bool alert = (tempC > 8.0);
    digitalWrite(ALERT_LED, alert ? HIGH : LOW);

    Serial.printf("{\"node\":\"CS-01\",\"temp_c\":%.2f,\"alert\":%s}\n",
    tempC, alert ? "true" : "false");
  }
}
```

## What each important line does
- `volatile bool sampleFlag = false;`: The message from the timer to the loop. It is `volatile` because an interrupt changes it.
- `sampleTimer = timerBegin(1000000); // 1 MHz tick`: Start a timer that ticks a million times a second. This is the form used by version 3 of the ESP32 Arduino core; version 2 takes different arguments.
- `timerAlarm(sampleTimer, 1000000, true, 0); // 1 second period`: Fire after 1 000 000 ticks, which is one second, and repeat for ever.
- `sampleFlag = false;`: Clear the flag first, then do the work. If the work ran long, the next tick would still be noticed.
- `float voltage = (raw / 4095.0) * 3.3;`: Convert the count back to volts at the pin.
- `bool alert = (tempC > 8.0);`: Strictly above 8 °C. Exactly 8 °C is still acceptable.
- `tempC, alert ? "true" : "false");`: Print one line of JSON per sample. `true` and `false` have no quotes, so other programs read them as real true/false values.

## Worked example
- At 12 °C the TMP36 gives 0.5 + 12 × 0.01 = 0.62 V.
- Count = 0.62 / 3.3 × 4095 = 769
- Back again: (769 / 4095 × 3.3 − 0.5) × 100 = 11.97 °C
- One count is worth 0.08 °C, so 11.97 instead of 12.00 is as close as this converter gets.

## Known good output (recorded from the LES simulator)
Sensor at 4 °C:
```text
{"node":"CS-01","temp_c":3.99,"alert":false}
{"node":"CS-01","temp_c":3.99,"alert":false}
{"node":"CS-01","temp_c":3.99,"alert":false}
```
Sensor raised to 12 °C: alert:
```text
{"node":"CS-01","temp_c":11.97,"alert":true}
```

## Second build: two sensors on one I2C bus
I2C lets many chips share two wires: SDA carries the data and SCL carries the clock. Each chip has an address, and it answers only when it hears its own. The BMP280 (temperature and pressure) is at 0x76 and the SHT31 (temperature and humidity) is at 0x44.
Both sensors connect to the same two pins. You do not need a separate wire for each chip.
Parts:
- esp1: ESP32 DevKit V1 (wokwi-esp32-devkit-v1)
- b1: BMP280 pressure/temperature (I2C) (les-bmp280); temperature 24, pressure 1013, address 0x76
- h1: SHT31 temperature/humidity (I2C) (les-sht31); temperature 24, humidity 55, address 0x44

Wires:
- b1:VCC to esp1:3V3 (red)
- b1:GND to esp1:GND.2 (black)
- b1:SDA to esp1:D21 (green)
- b1:SCL to esp1:D22 (yellow)
- h1:VCC to esp1:3V3 (red)
- h1:GND to esp1:GND.2 (black)
- h1:SDA to esp1:D21 (green)
- h1:SCL to esp1:D22 (yellow)

```cpp
// Reads two I2C sensors on one bus (BMP280 at 0x76, SHT31 at 0x44) the way the Adafruit libraries do.
// Change the temperature/humidity in the part's properties, or unplug SDA/SCL: begin() then fails, like real hardware.
#include <Wire.h>
#include <Adafruit_BMP280.h>
#include <Adafruit_SHT31.h>

Adafruit_BMP280 bmp;
Adafruit_SHT31 sht31 = Adafruit_SHT31();

void setup() {
  Serial.begin(115200);
  Wire.begin();
  if (!bmp.begin(0x76)) Serial.println("BMP280 not found - check SDA/SCL wiring");
  if (!sht31.begin(0x44)) Serial.println("SHT31 not found - check SDA/SCL wiring");
}

void loop() {
  Serial.printf("BMP280: %.2f C  %.1f hPa | SHT31: %.2f C  %.1f %%RH\n", bmp.readTemperature(), bmp.readPressure() / 100.0, sht31.readTemperature(), sht31.readHumidity());
  delay(1000);
}
```
Both sensors wired:
```text
BMP280: 24.00 C  1013.0 hPa | SHT31: 24.00 C  55.0 %RH
BMP280: 24.00 C  1013.0 hPa | SHT31: 24.00 C  55.0 %RH
```
BMP280 data wire (SDA) removed:
```text
BMP280 not found - check SDA/SCL wiring
```

## Common problems
- The temperature reads about −50 °C: The pin is reading 0 V. The TMP36 output is not on GPIO34, or the sensor has no power.
- The sketch does not compile on a real ESP32: You probably have version 2 of the ESP32 core. The calls `timerBegin(1000000)` and `timerAlarm()` need version 3.
- The readings jump about on real hardware: The ESP32 converter is noisy. Average 16 readings per sample.
- The alert flickers near 8 °C: Switch on above 8.0 °C and off below 7.5 °C.

## Ideas for extending it
- Add hysteresis to the alert.
- Raise the alert only after the temperature has been high for five samples in a row.
- Combine both sketches and print the TMP36 and BMP280 readings side by side.

## Circuit file (diagram.json)
```json
{"version":1,"parts":[{"type":"wokwi-esp32-devkit-v1","id":"esp1","top":0,"left":0,"attrs":{}},{"type":"les-tmp36","id":"t1","top":-120,"left":70,"attrs":{"temperature":"4"}},{"type":"wokwi-resistor","id":"r1","top":-40,"left":175,"attrs":{"value":"330"}},{"type":"wokwi-led","id":"led1","top":-125,"left":265,"attrs":{"color":"red"}},{"type":"les-bmp280","id":"b1","top":200,"left":20,"attrs":{"temperature":"24","pressure":"1013","address":"0x76"}}],"connections":[["t1:VCC","esp1:3V3","red",[]],["t1:GND","esp1:GND.1","black",[]],["t1:OUT","esp1:D34","blue",[]],["esp1:D13","r1:1","red",[]],["r1:2","led1:A","red",[]],["led1:C","esp1:GND.1","black",[]],["b1:VCC","esp1:3V3","red",[]],["b1:GND","esp1:GND.2","black",[]],["b1:SDA","esp1:D21","green",[]],["b1:SCL","esp1:D22","yellow",[]]]}
```

## My question

