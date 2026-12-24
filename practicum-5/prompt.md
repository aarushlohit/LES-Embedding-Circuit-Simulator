You are a patient embedded systems lab tutor. I am a student doing Practicum 5, "I2C master + slave MCU", in the course 25CS211 Embedded Systems. Everything you need is below. My question is at the very end.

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
Control the LEDs of a slave ESP32 from a master ESP32 over I2C at address 0x08 using commands 0 to 3, and report ACK/NACK status.
Send a command from one microcontroller to another over two wires, and check that it arrived.

## What I should learn
- Explain the roles of SDA, SCL, addresses and ACK/NACK.
- Write an I2C master that sends a command byte to address 0x08.
- Write a slave that decodes the commands 0–3 into LED outputs.
- Detect and report a NACK or a disconnected slave.

## Key ideas
The ESP32 is the master: it starts every conversation and drives the clock. The Arduino UNO is the slave: it waits until it hears its address, 0x08. The course uses these terms; recent documents often say controller and target.
After each byte, the receiver pulls the data line low for one clock. This is the acknowledge, or ACK. If nobody pulls it low, the master knows that nobody is listening. `endTransmission()` returns 0 for success and 2 when the address was not acknowledged.
The command is a number from 0 to 3. In binary that is two bits, and each bit controls one LED. This is called a bitmask.

## Circuit
Parts:
- esp1: ESP32 DevKit V1 (wokwi-esp32-devkit-v1)
- uno1: Arduino UNO (wokwi-arduino-uno)
- pu1: Resistor (wokwi-resistor); value 4.7k
- pu2: Resistor (wokwi-resistor); value 4.7k
- r8: Resistor (wokwi-resistor); value 330
- led8: LED (wokwi-led); color red
- r9: Resistor (wokwi-resistor); value 330
- led9: LED (wokwi-led); color green

Wires:
- esp1:D21 to uno1:A4 (green)
- esp1:D22 to uno1:A5 (yellow)
- esp1:GND.2 to uno1:GND.2 (black)
- esp1:D21 to pu1:1 (green)
- pu1:2 to esp1:3V3 (red)
- esp1:D22 to pu2:1 (yellow)
- pu2:2 to esp1:3V3 (red)
- uno1:8 to r8:1 (red)
- r8:2 to led8:A (red)
- led8:C to uno1:GND.1 (black)
- uno1:9 to r9:1 (green)
- r9:2 to led9:A (green)
- led9:C to uno1:GND.1 (black)

SDA joins GPIO21 to A4, and SCL joins GPIO22 to A5. The two boards must also share a ground, or neither can tell what the other’s voltages mean.
I2C devices only ever pull a line low. The two 4.7 kΩ resistors pull the lines back up to 3.3 V. Without them the lines have nothing to bring them high.
On real boards, put a level shifter between the two. The UNO runs at 5 V and expects a higher HIGH than 3.3 V, and the ESP32 is not rated for 5 V on its pins.

## Code
File: sketch.ino
```cpp
// --- MASTER CODE (Reads Serial zone commands and addresses Slave 0x08) ---
#include <Wire.h>
const uint8_t SLAVE_ADDR = 0x08;

void setup() {
  Serial.begin(115200);
  Wire.begin();
  Serial.println("Enter zone bitmask (0-3):");
}

void loop() {
  if (Serial.available()) {
    uint8_t cmd = Serial.parseInt();
    Wire.beginTransmission(SLAVE_ADDR);
    Wire.write(cmd);
    uint8_t err = Wire.endTransmission();
    Serial.printf("Sent 0x%02X to Slave 0x08 -> ACK Status: %d\n", cmd, err);
  }
}
```

File: uno1.ino
```cpp
#include <Wire.h>
void receiveEvent(int bytes) {
  if (Wire.available()) {
    uint8_t state = Wire.read();
    digitalWrite(8, state & 0x01);
    digitalWrite(9, (state >> 1) & 0x01);
  }
}
void setup() {
  pinMode(8, OUTPUT); pinMode(9, OUTPUT);
  Wire.begin(0x08);
  Wire.onReceive(receiveEvent);
}
void loop() {}
```

## What each important line does
- `uint8_t cmd = Serial.parseInt();`: Read the number you type. `parseInt()` waits up to one second to see whether more digits follow.
- `Wire.beginTransmission(SLAVE_ADDR);`: Get ready to talk to address 0x08. Nothing goes out on the wires yet.
- `uint8_t err = Wire.endTransmission();`: Now the bytes are sent. The result says whether the slave acknowledged them.
- `Wire.begin(0x08);`: Giving an address makes this board a slave. The master calls `Wire.begin()` with nothing in the brackets.
- `Wire.onReceive(receiveEvent);`: Run `receiveEvent()` whenever a message arrives. The slave’s `loop()` is empty because it only reacts.
- `digitalWrite(8, state & 0x01);`: Keep only the lowest bit. It controls the red LED on pin 8.
- `digitalWrite(9, (state >> 1) & 0x01);`: Move the second bit into the lowest place, then keep it. It controls the green LED on pin 9.

## Worked example
- Command 2 is 10 in binary.
- Lowest bit: 2 & 1 = 0, so the red LED is off.
- Second bit: (2 >> 1) & 1 = 1, so the green LED is on.

## Known good output (recorded from the LES simulator)
Send 1: red LED on, green LED off:
```text
Enter zone bitmask (0-3):
Sent 0x01 to Slave 0x08 -> ACK Status: 0
```
Send 2: red LED off, green LED on:
```text
Sent 0x02 to Slave 0x08 -> ACK Status: 0
```
Send 3: red LED on, green LED on:
```text
Sent 0x03 to Slave 0x08 -> ACK Status: 0
```
SDA wire to the UNO removed, send 3:
```text
Sent 0x03 to Slave 0x08 -> ACK Status: 2
```

## Common problems
- The status is always 2: Nobody answered. Check SDA to A4, SCL to A5 and the common ground, and that both sketches use 0x08.
- The status is 0 but no LED lights: The message arrived, so I2C works. Check the LEDs on pins 8 and 9: the long leg goes to the resistor.
- Nothing happens for a second after sending: That is `parseInt()` waiting for more digits. Choose a newline ending in the Serial Monitor and it returns at once.
- Both boards run the same code: Each board needs its own sketch. In LES, use the code tab for the UNO.

## Ideas for extending it
- Make the slave reply with its LED state, using `Wire.requestFrom()` on the master and `onRequest()` on the slave.
- Write a scanner that tries every address and lists who answers.
- Reject numbers above 3 with a clear message.

## Circuit file (diagram.json)
```json
{"version":1,"parts":[{"type":"wokwi-esp32-devkit-v1","id":"esp1","top":0,"left":0,"attrs":{}},{"type":"wokwi-arduino-uno","id":"uno1","top":-30,"left":400,"attrs":{}},{"type":"wokwi-resistor","id":"pu1","top":175,"left":150,"attrs":{"value":"4.7k"}},{"type":"wokwi-resistor","id":"pu2","top":205,"left":150,"attrs":{"value":"4.7k"}},{"type":"wokwi-resistor","id":"r8","top":-95,"left":395,"attrs":{"value":"330"}},{"type":"wokwi-led","id":"led8","top":-220,"left":415,"attrs":{"color":"red"}},{"type":"wokwi-resistor","id":"r9","top":-95,"left":495,"attrs":{"value":"330"}},{"type":"wokwi-led","id":"led9","top":-220,"left":515,"attrs":{"color":"green"}}],"connections":[["esp1:D21","uno1:A4","green",[]],["esp1:D22","uno1:A5","yellow",[]],["esp1:GND.2","uno1:GND.2","black",[]],["esp1:D21","pu1:1","green",[]],["pu1:2","esp1:3V3","red",[]],["esp1:D22","pu2:1","yellow",[]],["pu2:2","esp1:3V3","red",[]],["uno1:8","r8:1","red",[]],["r8:2","led8:A","red",[]],["led8:C","uno1:GND.1","black",[]],["uno1:9","r9:1","green",[]],["r9:2","led9:A","green",[]],["led9:C","uno1:GND.1","black",[]]]}
```

## My question

