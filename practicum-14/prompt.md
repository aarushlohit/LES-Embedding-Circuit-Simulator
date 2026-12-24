You are a patient embedded systems lab tutor. I am a student doing Practicum 14, "Quantized inference", in the course 25CS211 Embedded Systems. Everything you need is below. My question is at the very end.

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
Limits: No trained neural network runs in this sketch, and the TensorFlow Lite conversion on the PC is not part of the simulation.

## Goal
Convert a small neural network to a full-INT8 model and compare its size, latency, accuracy and quantisation error with the float model.
Run a tiny decision in 8-bit whole numbers, the way neural networks run on microcontrollers.

## What I should learn
- Explain what scale and zero-point mean.
- Convert a decimal value to int8 and back.
- Predict the size of the rounding error.
- Tell the difference between a fixed rule and a trained model.

## Key ideas
Neural networks are trained with 32-bit decimal numbers. A microcontroller has little memory, and it is faster with small whole numbers. Quantisation stores each value in 8 bits, which cuts the size to a quarter.
The rule is: whole number = value / scale + zero-point, rounded. The scale is the size of one step. Here it is 0.007843, which is 2 / 255, so the range from −1 to +1 fits into 255 steps.
Be clear about what this sketch is. It quantises two real inputs correctly, but the “network” is one fixed comparison, not a trained model. It teaches the number format and how to time the calculation. Training and converting a real model happens on a PC with TensorFlow Lite.

## Circuit
Parts:
- esp1: ESP32 DevKit V1 (wokwi-esp32-devkit-v1)
- pot1: Potentiometer (wokwi-potentiometer); value 800
- pot2: Potentiometer (wokwi-potentiometer); value 300

Wires:
- pot1:VCC to esp1:3V3 (red)
- pot1:GND to esp1:GND.1 (black)
- pot1:SIG to esp1:D34 (blue)
- pot2:VCC to esp1:3V3 (red)
- pot2:GND to esp1:GND.1 (black)
- pot2:SIG to esp1:D35 (purple)

Two potentiometers act as the two inputs of the model, on GPIO34 and GPIO35. Each one connects between 3.3 V and ground, with its middle pin going to the ESP32.

## Code
File: sketch.ino
```cpp
#include <Arduino.h>

const float INPUT_SCALE = 0.007843f;
const int8_t INPUT_ZERO_POINT = 0;

int8_t quantizeFloat(float val) {
  int32_t q = round(val / INPUT_SCALE) + INPUT_ZERO_POINT;
  return (int8_t)constrain(q, -128, 127);
}

void setup() {
  Serial.begin(115200);
}

void loop() {
  float feat1 = (analogRead(34) / 4095.0) * 2.0 - 1.0;
  float feat2 = (analogRead(35) / 4095.0) * 2.0 - 1.0;

  unsigned long t0 = micros();
  int8_t q_in[2] = {quantizeFloat(feat1), quantizeFloat(feat2)};
  int8_t q_score = (abs(q_in[0]) + abs(q_in[1])) > 90 ? 110 : -100;
  unsigned long inferTime = micros() - t0;

  Serial.printf("Quantized Input: [%d, %d] | Output Score: %d | Latency: %lu us\n",
  q_in[0], q_in[1], q_score, inferTime);
  delay(500);
}
```

## What each important line does
- `const float INPUT_SCALE = 0.007843f;`: The real value of one step. A smaller scale gives finer steps but covers a smaller range.
- `int32_t q = round(val / INPUT_SCALE) + INPUT_ZERO_POINT;`: Divide by the step size and round to the nearest whole number. It uses 32 bits here, so an over-large result is not lost yet.
- `return (int8_t)constrain(q, -128, 127);`: Clamp to the int8 range before converting. Without this, 128 would wrap round to −128.
- `float feat1 = (analogRead(34) / 4095.0) * 2.0 - 1.0;`: Rescale the reading to the range −1 to +1 that the model expects.
- `int8_t q_score = (abs(q_in[0]) + abs(q_in[1])) > 90 ? 110 : -100;`: The stand-in for the network: if the two inputs are large enough together, give a high score, otherwise a low one.
- `unsigned long inferTime = micros() - t0;`: Measure how long the calculation took. In LES this is simulator time, not the speed of a real chip.

## Worked example
- The first potentiometer is at 800: value = 800 / 1023 × 2 − 1 = 0.564
- 0.564 / 0.007843 = 71.9, which rounds to 72.
- Back again: 72 × 0.007843 = 0.565, an error of 0.001.
- The error can never be more than half a step, about 0.004.
- 72 + 53 = 125, which is above 90, so the score is 110.

## Known good output (recorded from the LES simulator)
Potentiometers at 800 and 300:
```text
Quantized Input: [72, -53] | Output Score: 110 | Latency: 15 us
```
Both potentiometers centred at 512:
```text
Quantized Input: [0, 0] | Output Score: -100 | Latency: 15 us
```
First potentiometer turned to 0:
```text
Quantized Input: [-128, 0] | Output Score: 110 | Latency: 15 us
```

## Common problems
- A large positive input turns negative: The value was not clamped before it was converted to int8.
- Both inputs are always −128: The pins read 0. Check the potentiometers’ middle pins and their 3.3 V supply.
- The latency differs from a friend’s: It is measured in simulator time and depends on the engine. Do not report it as a hardware result.
- The score has only two values: That is correct for this sketch. The rule can only answer 110 or −100.

## Ideas for extending it
- Convert the int8 value back to a decimal and print the error.
- Make the scale ten times larger and see how coarse the steps become.
- Replace the rule with two weights and a bias in int8, and add up the products in an int32.

## Circuit file (diagram.json)
```json
{"version":1,"parts":[{"type":"wokwi-esp32-devkit-v1","id":"esp1","top":0,"left":0,"attrs":{}},{"type":"wokwi-potentiometer","id":"pot1","top":-130,"left":40,"attrs":{"value":"800"}},{"type":"wokwi-potentiometer","id":"pot2","top":-130,"left":160,"attrs":{"value":"300"}}],"connections":[["pot1:VCC","esp1:3V3","red",[]],["pot1:GND","esp1:GND.1","black",[]],["pot1:SIG","esp1:D34","blue",[]],["pot2:VCC","esp1:3V3","red",[]],["pot2:GND","esp1:GND.1","black",[]],["pot2:SIG","esp1:D35","purple",[]]]}
```

## My question

