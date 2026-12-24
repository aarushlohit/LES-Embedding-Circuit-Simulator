You are a patient embedded systems lab tutor. I am a student doing Practicum 3, "Energy meter with NVM", in the course 25CS211 Embedded Systems. Everything you need is below. My question is at the very end.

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
Build an energy meter that accumulates kWh from a load reading, saves the total when the save button on GPIO5 is pressed and restores it after a reset or power cycle.
Add up energy as it is used, and keep the total when the power goes off.

## What I should learn
- Convert an ADC reading into power and accumulate energy in kWh.
- Save and restore a value with the Preferences library.
- Explain what is lost on reset and what survives a power cycle.
- Integrate power over the real elapsed time instead of assuming a fixed interval.

## Key ideas
Power is how fast energy is being used at this moment. Energy is power added up over time, and it is what an electricity bill charges for. A load of 3 kW running for one hour uses 3 kWh.
The program keeps the running total in a variable. Variables live in RAM, and RAM is wiped at every reset. A meter that forgets its reading at every power cut is useless.
The ESP32 can also store values in flash memory, which keeps them without power. The `Preferences` library stores each value under a name. Flash wears out after a large number of writes, so this sketch saves only when you press a button.

## Circuit
Parts:
- esp1: ESP32 DevKit V1 (wokwi-esp32-devkit-v1)
- pot1: Potentiometer (wokwi-potentiometer); value 600
- btn1: Push button (wokwi-pushbutton)
- r1: Resistor (wokwi-resistor); value 330
- led1: LED (wokwi-led); color green

Wires:
- pot1:VCC to esp1:3V3 (red)
- pot1:GND to esp1:GND.1 (black)
- pot1:SIG to esp1:D35 (blue)
- btn1:1.l to esp1:D5 (blue)
- btn1:2.l to esp1:GND.2 (black)
- esp1:D2 to r1:1 (green)
- r1:2 to led1:A (green)
- led1:C to esp1:GND.2 (black)

The potentiometer stands in for the current sensor of a real meter. Its two outer pins go to 3.3 V and ground, and the middle pin gives a voltage between them. GPIO35 is an input-only pin, which suits an analog input.
The save button joins GPIO5 to ground and uses the internal pull-up. The LED on GPIO2 confirms that a save happened.
This is a low-voltage model. Never connect mains voltage to a circuit like this one.

## Code
File: sketch.ino
```cpp
#include <Preferences.h>

Preferences nvm;
const int LOAD_PIN = 35;
const int SAVE_BTN = 5;
const int LED_PIN = 2;
float cumulativeEnergy = 0.0;

void setup() {
  Serial.begin(115200);
  pinMode(SAVE_BTN, INPUT_PULLUP);
  pinMode(LED_PIN, OUTPUT);

  nvm.begin("meter_cfg", false);
  cumulativeEnergy = nvm.getFloat("energy_kwh", 0.0);
  Serial.printf("Power-On Recovery -> Restored Energy: %.2f kWh\n", cumulativeEnergy);
}

void loop() {
  float instantPower = (analogRead(LOAD_PIN) / 4095.0) * 5.0;
  cumulativeEnergy += (instantPower / 3600.0);
  Serial.printf("Load: %.2f kW | Cumulative: %.4f kWh\n", instantPower, cumulativeEnergy);

  if (digitalRead(SAVE_BTN) == LOW) {
    nvm.putFloat("energy_kwh", cumulativeEnergy);
    digitalWrite(LED_PIN, HIGH);
    Serial.println("[NVM] Saved state to Flash!");
    delay(500);
    digitalWrite(LED_PIN, LOW);
  }
  delay(1000);
}
```

## What each important line does
- `nvm.begin("meter_cfg", false);`: Open a named area of flash. `false` means it can be written as well as read.
- `cumulativeEnergy = nvm.getFloat("energy_kwh", 0.0);`: Load the saved total. If nothing was ever saved, use 0.0. This line is what makes the meter remember.
- `float instantPower = (analogRead(LOAD_PIN) / 4095.0) * 5.0;`: Turn the reading into a load from 0 to 5 kW. Writing 4095.0 and not 4095 forces decimal division; whole-number division would give 0 almost every time.
- `cumulativeEnergy += (instantPower / 3600.0);`: One second is 1/3600 of an hour, so this adds one second of energy. It assumes that every pass takes exactly one second.
- `if (digitalRead(SAVE_BTN) == LOW) {`: The button is checked once per pass, about once a second. A quick tap can fall between two checks, so hold it down.
- `nvm.putFloat("energy_kwh", cumulativeEnergy);`: Write the total to flash under the same name that `setup()` reads.

## Worked example
- The potentiometer is at 600 out of 1023, which gives a load of 2.93 kW.
- Energy per second = 2.93 / 3600 = 0.000814 kWh
- After 3 seconds: 3 × 0.000814 = 0.0024 kWh, which matches the third line.

## Known good output (recorded from the LES simulator)
First start: nothing in flash yet:
```text
Power-On Recovery -> Restored Energy: 0.00 kWh
Load: 2.93 kW | Cumulative: 0.0008 kWh
Load: 2.93 kW | Cumulative: 0.0016 kWh
Load: 2.93 kW | Cumulative: 0.0024 kWh
```
Save button held for a moment:
```text
Load: 2.93 kW | Cumulative: 0.0081 kWh
[NVM] Saved state to Flash!
Load: 2.93 kW | Cumulative: 0.0090 kWh
Load: 2.93 kW | Cumulative: 0.0098 kWh
```
Power cycle: the same board starts again:
```text
Power-On Recovery -> Restored Energy: 0.01 kWh
Load: 2.93 kW | Cumulative: 0.0090 kWh
Load: 2.93 kW | Cumulative: 0.0098 kWh
```

## Common problems
- The save message never appears: Hold the button for more than a second, because the loop checks it only once per pass.
- The energy is always 0: Check the middle pin of the potentiometer and GPIO35. Also check that the code divides by 4095.0 with the decimal point.
- The restored value looks rounded: The start message prints two decimals, but the stored value is complete. Compare it with the next line, which prints four.
- The total drifts away from a real clock: Each pass takes slightly more than one second, and a save adds another half second. Use the real elapsed time from `millis()`.

## Ideas for extending it
- Replace the fixed 1/3600 with the time measured by `millis()`.
- Save automatically every 0.1 kWh, and work out how many writes a year that makes.
- Hold the button for five seconds to reset the total to zero.

## Circuit file (diagram.json)
```json
{"version":1,"parts":[{"type":"wokwi-esp32-devkit-v1","id":"esp1","top":0,"left":0,"attrs":{}},{"type":"wokwi-potentiometer","id":"pot1","top":-130,"left":70,"attrs":{"value":"600"}},{"type":"wokwi-pushbutton","id":"btn1","top":190,"left":215,"attrs":{}},{"type":"wokwi-resistor","id":"r1","top":160,"left":20,"attrs":{"value":"330"}},{"type":"wokwi-led","id":"led1","top":230,"left":60,"attrs":{"color":"green"}}],"connections":[["pot1:VCC","esp1:3V3","red",[]],["pot1:GND","esp1:GND.1","black",[]],["pot1:SIG","esp1:D35","blue",[]],["btn1:1.l","esp1:D5","blue",[]],["btn1:2.l","esp1:GND.2","black",[]],["esp1:D2","r1:1","green",[]],["r1:2","led1:A","green",[]],["led1:C","esp1:GND.2","black",[]]]}
```

## My question

