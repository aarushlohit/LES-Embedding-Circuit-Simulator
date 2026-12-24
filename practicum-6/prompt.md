You are a patient embedded systems lab tutor. I am a student doing Practicum 6, "MQTT asset tracker", in the course 25CS211 Embedded Systems. Everything you need is below. My question is at the very end.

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
Publish the ADC reading and uptime to an MQTT topic about every 3 s while connected, reconnect after a link loss and drive a link LED.
Send sensor readings to an MQTT broker every three seconds, and reconnect when the link drops.

## What I should learn
- Explain the publish/subscribe model, topics and payloads.
- Publish ADC and uptime values about every 3 seconds.
- Reconnect automatically after the link is lost.
- Indicate the link state with an LED.

## Key ideas
MQTT works like a noticeboard. Your device publishes a message under a topic such as `fleet/asset_01/telemetry`. Any program that subscribed to that topic receives it. A server in the middle, called the broker, passes the messages along.
The sender does not need to know who is listening, or how many are. That is why MQTT suits large groups of small devices.
Radio links fail. The program must notice, show it, and try again. Here the LED shows the state of the link: on when connected, off when not.

## Circuit
Parts:
- esp1: ESP32 DevKit V1 (wokwi-esp32-devkit-v1)
- pot1: Potentiometer (wokwi-potentiometer); value 800
- r1: Resistor (wokwi-resistor); value 330
- led1: LED (wokwi-led); color green

Wires:
- pot1:VCC to esp1:3V3 (red)
- pot1:GND to esp1:GND.1 (black)
- pot1:SIG to esp1:D34 (blue)
- esp1:D2 to r1:1 (green)
- r1:2 to led1:A (green)
- led1:C to esp1:GND.2 (black)

The potentiometer stands in for a battery voltage divider and feeds GPIO34. That pin belongs to ADC1. Use an ADC1 pin whenever Wi-Fi is on, because the ESP32’s other converter, ADC2, is shared with the radio.
The link LED is on GPIO2 through a 330 Ω resistor.
In LES the Wi-Fi and the broker are simulated, and nothing leaves your computer. On a real ESP32 this sketch would contact the public broker named in the code, where anyone can read your messages.

## Code
File: sketch.ino
```cpp
#include <WiFi.h>
#include <PubSubClient.h>

const char* SSID = "LAB_WIFI";
const char* PASS = "LAB_PASSWORD";
const char* BROKER = "broker.hivemq.com";

WiFiClient espClient;
PubSubClient mqtt(espClient);
const int LINK_LED = 2;

void reconnectMQTT() {
  while (!mqtt.connected()) {
    digitalWrite(LINK_LED, LOW);
    if (mqtt.connect("ESP32_AssetTracker_01")) {
      digitalWrite(LINK_LED, HIGH);
      mqtt.subscribe("fleet/asset_01/cmd");
    } else {
      delay(2000);
    }
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(LINK_LED, OUTPUT);
  WiFi.begin(SSID, PASS);
  while (WiFi.status() != WL_CONNECTED) delay(500);
  mqtt.setServer(BROKER, 1883);
}

void loop() {
  if (!mqtt.connected()) reconnectMQTT();
  mqtt.loop();

  int batRaw = analogRead(34);
  char msg[64];
  snprintf(msg, sizeof(msg), "{\"bat_adc\":%d,\"uptime_s\":%lu}", batRaw, millis() /
  1000);
  mqtt.publish("fleet/asset_01/telemetry", msg);
  Serial.println(msg);
  delay(3000);
}
```

## What each important line does
- `PubSubClient mqtt(espClient);`: The MQTT client sits on top of a Wi-Fi client, because MQTT needs a TCP connection underneath it.
- `while (WiFi.status() != WL_CONNECTED) delay(500);`: Wait for Wi-Fi. If the network name is wrong this waits for ever, so a real product needs a time limit.
- `if (mqtt.connect("ESP32_AssetTracker_01")) {`: Connect with a client name. Names must be unique: if two boards use the same one, the broker keeps disconnecting the older connection.
- `mqtt.subscribe("fleet/asset_01/cmd");`: Ask for commands. This is repeated after every reconnect because the broker does not remember it here.
- `mqtt.loop();`: Lets the library handle incoming messages and tell the broker that the device is still alive. Leave it out and the broker drops the link.
- `mqtt.publish("fleet/asset_01/telemetry", msg);`: Send the reading. By default this is “at most once” delivery: if the link fails at that moment, the message is lost.

## Worked example
- The potentiometer is at 800 out of 1023.
- ADC count = 800 / 1023 × 4095 = 3202, which is the `bat_adc` value.
- The simulated Wi-Fi takes 2 s to join, so the messages carry uptimes of 2, 5 and 8 seconds.

## Known good output (recorded from the LES simulator)
Connected to the simulated broker:
```text
{"bat_adc":3202,"uptime_s":2}
{"bat_adc":3202,"uptime_s":5}
{"bat_adc":3202,"uptime_s":8}
```

## Common problems
- No messages and the LED stays off: The program is still waiting for Wi-Fi or the broker. Check the network controls in LES, or the name and password on a real board.
- It connects and drops again and again: Another device is using the same client name, or `mqtt.loop()` is not called often enough.
- The message is cut short: `msg` holds 64 characters, including the hidden end marker. Make the buffer larger when you add fields.
- Commands are ignored: The sketch subscribes but never sets a handler. Add `mqtt.setCallback()` with a function that reads the message.

## Ideas for extending it
- Add a command handler that switches the LED when it receives `on` or `off`.
- Set a last will, so the broker announces when the device disappears.
- Replace the three-second delay with `millis()` so that commands are handled at once.

## Circuit file (diagram.json)
```json
{"version":1,"parts":[{"type":"wokwi-esp32-devkit-v1","id":"esp1","top":0,"left":0,"attrs":{}},{"type":"wokwi-potentiometer","id":"pot1","top":-130,"left":70,"attrs":{"value":"800"}},{"type":"wokwi-resistor","id":"r1","top":190,"left":20,"attrs":{"value":"330"}},{"type":"wokwi-led","id":"led1","top":250,"left":60,"attrs":{"color":"green"}}],"connections":[["pot1:VCC","esp1:3V3","red",[]],["pot1:GND","esp1:GND.1","black",[]],["pot1:SIG","esp1:D34","blue",[]],["esp1:D2","r1:1","green",[]],["r1:2","led1:A","green",[]],["led1:C","esp1:GND.2","black",[]]]}
```

## My question

