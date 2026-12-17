// The 15 practicals of the 25CS211 Embedded Systems Lab Manual that run in the simulator (Exp 1-6, 12-15), each as a wired circuit plus the manual's own sketch.
// Exp 7/8/9/11 (ARM assembly / LPC2148) and Exp 10/12 VHDL cores run in their own engines (Unicorn, GHDL) on the Home screen. Created by AarushLohit.
// Everything here is simulated (source: behavioral): the sketch is interpreted, not compiled firmware.
import type { Example } from './examples.ts';
const P = (type: string, id: string, left: number, top: number, attrs: Record<string, string | number> = {}) => ({ type, id, top, left, attrs });
const W = (a: string, b: string, color = 'green') => [a, b, color, []];
const ESP = P('wokwi-esp32-devkit-v1', 'esp1', 0, 0);
const LED = (id: string, left: number, top: number, color = 'red') => P('wokwi-led', id, left, top, { color });
const R = (id: string, left: number, top: number, value = '330') => P('wokwi-resistor', id, left, top, { value });

export const LABS: Example[] = [
  { id: 'lab1', name: 'Exp 1 · Smart irrigation pump', sub: 'ESP32 · soil sensor → PWM → MOSFET → pump motor',
    circuit: { version: 1, parts: [ESP, P('les-soil-moisture', 's1', 20, -170, { moisture: '20' }), R('rg', 175, -45, '220'), P('les-nmos', 'q1', 245, -135, { vth: '1.8' }), P('les-dc-motor', 'm1', 330, -215, { windingOhms: '10', ratedV: '5' }), P('les-diode', 'd1', 320, -95, { vf: '0.7' })],
      connections: [W('s1:VCC', 'esp1:3V3', 'red'), W('s1:GND', 'esp1:GND.1', 'black'), W('s1:AOUT', 'esp1:D34', 'blue'), W('esp1:D25', 'rg:1', 'green'), W('rg:2', 'q1:G', 'green'), W('q1:S', 'esp1:GND.1', 'black'), W('q1:D', 'm1:2', 'orange'), W('m1:1', 'esp1:VIN', 'red'), W('d1:A', 'q1:D', 'orange'), W('d1:C', 'esp1:VIN', 'red')] },
    sketch: `const int SENSOR_PIN = 34;
const int PUMP_PIN = 25;
const int DRY_THRESHOLD = 2600; // 12-bit ADC threshold

void setup() {
  Serial.begin(115200);
  pinMode(PUMP_PIN, OUTPUT);
}

void loop() {
  int moistureRaw = analogRead(SENSOR_PIN);
  int dutyCycle = 0;

  if (moistureRaw > DRY_THRESHOLD) {
    dutyCycle = map(moistureRaw, DRY_THRESHOLD, 4095, 120, 255);
    dutyCycle = constrain(dutyCycle, 0, 255);
  }

  analogWrite(PUMP_PIN, dutyCycle);
  Serial.printf("ADC: %d | Pump PWM: %d\\n", moistureRaw, dutyCycle);
  delay(200);
}
` },
  { id: 'lab2', name: 'Exp 2 · Hard real-time fault ISR', sub: 'ESP32 · button interrupt on GPIO4 → alarm LED, latency in µs',
    circuit: { version: 1, parts: [ESP, P('wokwi-pushbutton', 'btn1', 215, 190), R('r1', -10, 190, '330'), LED('led1', 40, 250, 'red'), R('r2', -10, 160, '330'), LED('led2', 100, 250, 'green')],
      connections: [W('btn1:1.l', 'esp1:D4', 'blue'), W('btn1:2.l', 'esp1:GND.2', 'black'), W('esp1:D18', 'r1:1', 'red'), W('r1:2', 'led1:A', 'red'), W('led1:C', 'esp1:GND.2', 'black'), W('esp1:D19', 'r2:1', 'green'), W('r2:2', 'led2:A', 'green'), W('led2:C', 'esp1:GND.2', 'black')] },
    sketch: `const int FAULT_BTN = 4;
const int ALARM_LED = 18;
const int STATUS_LED = 19;

volatile bool faultTriggered = false;
volatile unsigned long triggerTimeMicros = 0;

void IRAM_ATTR handleFaultISR() {
  faultTriggered = true;
  triggerTimeMicros = micros();
}

void setup() {
  Serial.begin(115200);
  pinMode(FAULT_BTN, INPUT_PULLUP);
  pinMode(ALARM_LED, OUTPUT);
  pinMode(STATUS_LED, OUTPUT);
  attachInterrupt(digitalPinToInterrupt(FAULT_BTN), handleFaultISR, FALLING);
}

void loop() {
  if (faultTriggered) {
    unsigned long latency = micros() - triggerTimeMicros;
    digitalWrite(ALARM_LED, HIGH);
    Serial.printf("[HARD RT] Fault handled! Latency: %lu us\\n", latency);
    delay(2000);
    digitalWrite(ALARM_LED, LOW);
    faultTriggered = false;
  }

  digitalWrite(STATUS_LED, !digitalRead(STATUS_LED));
  Serial.println("[SOFT RT] Background telemetry logged.");
  delay(1000);
}
` },
  { id: 'lab3', name: 'Exp 3 · Energy meter with NVM (Preferences)', sub: 'ESP32 · pot = load, button saves to flash, reboot restores',
    circuit: { version: 1, parts: [ESP, P('wokwi-potentiometer', 'pot1', 70, -130, { value: '600' }), P('wokwi-pushbutton', 'btn1', 215, 190), R('r1', 20, 160, '330'), LED('led1', 60, 230, 'green')],
      connections: [W('pot1:VCC', 'esp1:3V3', 'red'), W('pot1:GND', 'esp1:GND.1', 'black'), W('pot1:SIG', 'esp1:D35', 'blue'), W('btn1:1.l', 'esp1:D5', 'blue'), W('btn1:2.l', 'esp1:GND.2', 'black'), W('esp1:D2', 'r1:1', 'green'), W('r1:2', 'led1:A', 'green'), W('led1:C', 'esp1:GND.2', 'black')] },
    sketch: `#include <Preferences.h>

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
  Serial.printf("Power-On Recovery -> Restored Energy: %.2f kWh\\n", cumulativeEnergy);
}

void loop() {
  float instantPower = (analogRead(LOAD_PIN) / 4095.0) * 5.0;
  cumulativeEnergy += (instantPower / 3600.0);
  Serial.printf("Load: %.2f kW | Cumulative: %.4f kWh\\n", instantPower, cumulativeEnergy);

  if (digitalRead(SAVE_BTN) == LOW) {
    nvm.putFloat("energy_kwh", cumulativeEnergy);
    digitalWrite(LED_PIN, HIGH);
    Serial.println("[NVM] Saved state to Flash!");
    delay(500);
    digitalWrite(LED_PIN, LOW);
  }
  delay(1000);
}
` },
  { id: 'lab4', name: 'Exp 4 · Cold-chain node (timer + TMP36 + I2C)', sub: 'ESP32 · hardware timer samples TMP36; BMP280 on I2C',
    circuit: { version: 1, parts: [ESP, P('les-tmp36', 't1', 70, -120, { temperature: '4' }), R('r1', 175, -40, '330'), LED('led1', 265, -125, 'red'), P('les-bmp280', 'b1', 20, 200, { temperature: '24', pressure: '1013', address: '0x76' })],
      connections: [W('t1:VCC', 'esp1:3V3', 'red'), W('t1:GND', 'esp1:GND.1', 'black'), W('t1:OUT', 'esp1:D34', 'blue'), W('esp1:D13', 'r1:1', 'red'), W('r1:2', 'led1:A', 'red'), W('led1:C', 'esp1:GND.1', 'black'),
        W('b1:VCC', 'esp1:3V3', 'red'), W('b1:GND', 'esp1:GND.2', 'black'), W('b1:SDA', 'esp1:D21', 'green'), W('b1:SCL', 'esp1:D22', 'yellow')] },
    sketch: `#include <Wire.h>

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

    Serial.printf("{\\"node\\":\\"CS-01\\",\\"temp_c\\":%.2f,\\"alert\\":%s}\\n",
    tempC, alert ? "true" : "false");
  }
}
` },
  { id: 'lab4b', name: 'Exp 4 · I2C sensors (BMP280 + SHT31 library)', sub: 'ESP32 · Adafruit-style readTemperature / readHumidity over I2C',
    circuit: { version: 1, parts: [ESP, P('les-bmp280', 'b1', 20, 200, { temperature: '24', pressure: '1013', address: '0x76' }), P('les-sht31', 'h1', 120, 200, { temperature: '24', humidity: '55', address: '0x44' })],
      connections: [W('b1:VCC', 'esp1:3V3', 'red'), W('b1:GND', 'esp1:GND.2', 'black'), W('b1:SDA', 'esp1:D21', 'green'), W('b1:SCL', 'esp1:D22', 'yellow'),
        W('h1:VCC', 'esp1:3V3', 'red'), W('h1:GND', 'esp1:GND.2', 'black'), W('h1:SDA', 'esp1:D21', 'green'), W('h1:SCL', 'esp1:D22', 'yellow')] },
    sketch: `// Reads two I2C sensors on one bus (BMP280 at 0x76, SHT31 at 0x44) the way the Adafruit libraries do.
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
  Serial.printf("BMP280: %.2f C  %.1f hPa | SHT31: %.2f C  %.1f %%RH\\n", bmp.readTemperature(), bmp.readPressure() / 100.0, sht31.readTemperature(), sht31.readHumidity());
  delay(1000);
}
` },
  { id: 'lab5', name: 'Exp 5 · I2C master + slave MCU', sub: 'ESP32 master → Arduino UNO slave 0x08 · type 0-3 in the Serial Monitor',
    circuit: { version: 1, parts: [ESP, P('wokwi-arduino-uno', 'uno1', 400, -30), R('pu1', 150, 175, '4.7k'), R('pu2', 150, 205, '4.7k'), R('r8', 395, -95, '330'), LED('led8', 415, -220, 'red'), R('r9', 495, -95, '330'), LED('led9', 515, -220, 'green')],
      connections: [W('esp1:D21', 'uno1:A4', 'green'), W('esp1:D22', 'uno1:A5', 'yellow'), W('esp1:GND.2', 'uno1:GND.2', 'black'), W('esp1:D21', 'pu1:1', 'green'), W('pu1:2', 'esp1:3V3', 'red'), W('esp1:D22', 'pu2:1', 'yellow'), W('pu2:2', 'esp1:3V3', 'red'),
        W('uno1:8', 'r8:1', 'red'), W('r8:2', 'led8:A', 'red'), W('led8:C', 'uno1:GND.1', 'black'), W('uno1:9', 'r9:1', 'green'), W('r9:2', 'led9:A', 'green'), W('led9:C', 'uno1:GND.1', 'black')] },
    sketch: `// --- MASTER CODE (Reads Serial zone commands and addresses Slave 0x08) ---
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
    Serial.printf("Sent 0x%02X to Slave 0x08 -> ACK Status: %d\\n", cmd, err);
  }
}
`, extraModes: { uno1: 'interp' }, sketches: { uno1: `#include <Wire.h>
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
` } },
  { id: 'lab6', name: 'Exp 6 · MQTT asset tracker', sub: 'ESP32 · Wi-Fi + MQTT telemetry (simulated broker) · battery divider on GPIO34',
    circuit: { version: 1, parts: [ESP, P('wokwi-potentiometer', 'pot1', 70, -130, { value: '800' }), R('r1', 20, 190, '330'), LED('led1', 60, 250, 'green')],
      connections: [W('pot1:VCC', 'esp1:3V3', 'red'), W('pot1:GND', 'esp1:GND.1', 'black'), W('pot1:SIG', 'esp1:D34', 'blue'), W('esp1:D2', 'r1:1', 'green'), W('r1:2', 'led1:A', 'green'), W('led1:C', 'esp1:GND.2', 'black')] },
    sketch: `#include <WiFi.h>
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
  snprintf(msg, sizeof(msg), "{\\"bat_adc\\":%d,\\"uptime_s\\":%lu}", batRaw, millis() /
  1000);
  mqtt.publish("fleet/asset_01/telemetry", msg);
  Serial.println(msg);
  delay(3000);
}
` },
  { id: 'lab12', name: 'Exp 12 · FPGA counter → MCU bus', sub: 'ESP32 reads a 4-bit hardware pulse counter on GPIO16-19 + overflow on GPIO23',
    circuit: { version: 1, parts: [ESP, P('les-counter4', 'fpga1', 40, 220), P('les-signal-gen', 'gen1', 250, 240, { freq: '2' })],
      connections: [W('fpga1:Q0', 'esp1:RX2', 'green'), W('fpga1:Q1', 'esp1:TX2', 'green'), W('fpga1:Q2', 'esp1:D18', 'green'), W('fpga1:Q3', 'esp1:D19', 'green'), W('fpga1:OVF', 'esp1:D23', 'orange'), W('fpga1:GND', 'esp1:GND.2', 'black'), W('gen1:OUT', 'fpga1:PULSE', 'blue'), W('gen1:GND', 'esp1:GND.2', 'black')] },
    sketch: `const int BUS_PINS[4] = {16, 17, 18, 19};
const int OVF_PIN = 23;

void setup() {
  Serial.begin(115200);
  for (int i = 0; i < 4; i++) pinMode(BUS_PINS[i], INPUT);
  pinMode(OVF_PIN, INPUT);
}

void loop() {
  uint8_t fpgaCount = 0;
  for (int i = 0; i < 4; i++) {
    fpgaCount |= (digitalRead(BUS_PINS[i]) << i);
  }
  bool overflow = digitalRead(OVF_PIN);

  Serial.printf("FPGA Hardware Count: %u | Overflow Flag: %d\\n", fpgaCount, overflow);
  delay(250);
}
` },
  { id: 'lab13', name: 'Exp 13 · Vibration feature extraction (RMS)', sub: 'ESP32 · 100 Hz sampling, 32-sample window, mean + dynamic RMS',
    circuit: { version: 1, parts: [ESP, P('les-vibration', 'v1', 70, -120, { level: '30', freq: '12.5' })],
      connections: [W('v1:VCC', 'esp1:3V3', 'red'), W('v1:GND', 'esp1:GND.1', 'black'), W('v1:OUT', 'esp1:D34', 'blue')] },
    sketch: `#include <Arduino.h>
#include <math.h>

const int VIB_PIN = 34;
const int WIN_SIZE = 32;
float window[WIN_SIZE];

void setup() {
  Serial.begin(115200);
}

void loop() {
  float sum = 0.0;
  for (int i = 0; i < WIN_SIZE; i++) {
    window[i] = (analogRead(VIB_PIN) / 4095.0) * 2.0 - 1.0;
    sum += window[i];
    delay(10); // 100 Hz sampling rate
  }

  float mean = sum / WIN_SIZE;
  float sqSum = 0.0;
  for (int i = 0; i < WIN_SIZE; i++) {
    float centered = window[i] - mean;
    sqSum += centered * centered;
  }
  float rms = sqrt(sqSum / WIN_SIZE);

  Serial.printf("Window Complete -> Mean: %.4f | Dynamic RMS Feature: %.4f\\n", mean, rms);
}
` },
  { id: 'lab14', name: 'Exp 14 · Quantized inference (int8)', sub: 'ESP32 · two analog features → int8 → score and latency',
    circuit: { version: 1, parts: [ESP, P('wokwi-potentiometer', 'pot1', 40, -130, { value: '800' }), P('wokwi-potentiometer', 'pot2', 160, -130, { value: '300' })],
      connections: [W('pot1:VCC', 'esp1:3V3', 'red'), W('pot1:GND', 'esp1:GND.1', 'black'), W('pot1:SIG', 'esp1:D34', 'blue'), W('pot2:VCC', 'esp1:3V3', 'red'), W('pot2:GND', 'esp1:GND.1', 'black'), W('pot2:SIG', 'esp1:D35', 'purple')] },
    sketch: `#include <Arduino.h>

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

  Serial.printf("Quantized Input: [%d, %d] | Output Score: %d | Latency: %lu us\\n",
  q_in[0], q_in[1], q_score, inferTime);
  delay(500);
}
` },
  { id: 'lab15', name: 'Exp 15 · Predictive-maintenance alarm', sub: 'ESP32 · vibration → inference → latched LED + buzzer, button acknowledges',
    circuit: { version: 1, parts: [ESP, P('les-vibration', 'v1', 70, -120, { level: '80', freq: '12.5' }), P('wokwi-pushbutton', 'btn1', 330, 215), R('r1', 20, 160, '330'), LED('led1', 60, 230, 'red'), P('wokwi-buzzer', 'bz1', 100, 200)],
      connections: [W('v1:VCC', 'esp1:3V3', 'red'), W('v1:GND', 'esp1:GND.1', 'black'), W('v1:OUT', 'esp1:D34', 'blue'), W('btn1:1.l', 'esp1:D4', 'blue'), W('btn1:2.l', 'esp1:GND.2', 'black'),
        W('esp1:D18', 'r1:1', 'red'), W('r1:2', 'led1:A', 'red'), W('led1:C', 'esp1:GND.2', 'black'), W('esp1:D19', 'bz1:1', 'orange'), W('bz1:2', 'esp1:GND.2', 'black')] },
    sketch: `#include <Arduino.h>
#include <math.h>

const int SENSOR_PIN = 34;
const int ALARM_LED = 18;
const int BUZZER_PIN = 19;
const int ACK_BTN = 4;

int faultStreak = 0;
bool latchedAlarm = false;

float runEmbeddedInference(float rmsVib, float peakVib) {
  float logit = (4.5f * rmsVib) + (2.2f * peakVib) - 2.8f;
  return 1.0f / (1.0f + expf(-logit));
}

void setup() {
  Serial.begin(115200);
  pinMode(ALARM_LED, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(ACK_BTN, INPUT_PULLUP);
}

void loop() {
  float sumSq = 0.0, peak = 0.0;
  for (int i = 0; i < 32; i++) {
    float val = abs((analogRead(SENSOR_PIN) / 4095.0f) * 2.0f - 1.0f);
    sumSq += val * val;
    if (val > peak) peak = val;
    delay(5);
  }
  float rms = sqrtf(sumSq / 32.0f);
  float confidence = runEmbeddedInference(rms, peak);

  if (confidence >= 0.80f) {
    faultStreak++;
    if (faultStreak >= 3) latchedAlarm = true;
  } else {
    faultStreak = 0;
  }

  if (digitalRead(ACK_BTN) == LOW) {
    latchedAlarm = false;
    faultStreak = 0;
  }

  digitalWrite(ALARM_LED, latchedAlarm ? HIGH : LOW);
  digitalWrite(BUZZER_PIN, latchedAlarm ? HIGH : LOW);

  Serial.printf("RMS: %.3f | Peak: %.3f | Fault Conf: %.2f | Alarm: %d\\n",
  rms, peak, confidence, latchedAlarm);
}
` },
];

/** The 15 practicals of the manual and where each one runs. `sim` = an example in the circuit simulator; `exp` = an engine experiment on the Home screen. */
export type LabEntry = { n: number | string; name: string; sub: string; sim?: string; exp?: string; prog?: string; needs?: string };
export const LAB_LIST: LabEntry[] = [
  { n: 1, name: 'Smart irrigation pump', sub: 'ESP32 · MOSFET + PWM · simulator', sim: 'lab1' },
  { n: 2, name: 'Hard real-time fault ISR', sub: 'ESP32 · interrupt latency · simulator', sim: 'lab2' },
  { n: 3, name: 'Energy meter with NVM', sub: 'ESP32 · Preferences flash · simulator', sim: 'lab3' },
  { n: 4, name: 'Cold-chain node', sub: 'ESP32 · hw timer, TMP36, I2C · simulator', sim: 'lab4' },
  { n: '4b', name: 'I2C sensor library', sub: 'ESP32 · BMP280 + SHT31 over I2C · simulator', sim: 'lab4b' },
  { n: 5, name: 'I2C master + slave MCU', sub: 'ESP32 + UNO · Wire · simulator', sim: 'lab5' },
  { n: 6, name: 'MQTT asset tracker', sub: 'ESP32 · Wi-Fi + MQTT (simulated broker)', sim: 'lab6' },
  { n: 7, name: 'ARM data processing', sub: 'MUL / MLA / SUBS · Unicorn engine', exp: 'arm', prog: 'exp07' },
  { n: 8, name: 'ARM load / store modes', sub: 'LDR / STR addressing · Unicorn engine', exp: 'arm', prog: 'exp08' },
  { n: 9, name: 'ARM exceptions (SWI / IRQ)', sub: 'SWI + CPSR/SPSR · QEMU (needs qemu-system-arm; hardware IRQ not exercised)', exp: 'arm', prog: 'exp09', needs: 'arm-qemu' },
  { n: 10, name: 'Traffic-light FSM', sub: 'VHDL · GHDL engine', exp: 'traffic' },
  { n: 11, name: 'LPC2148 GPIO + switch array', sub: 'Registers · Unicorn behavioral model', exp: 'arm', prog: 'exp11' },
  { n: 12, name: 'FPGA counter → MCU bus', sub: 'ESP32 reads pulse counter · simulator (VHDL core: 4-bit counter card)', sim: 'lab12' },
  { n: 13, name: 'Vibration feature (RMS)', sub: 'ESP32 · 32-sample window · simulator', sim: 'lab13' },
  { n: 14, name: 'Quantized inference', sub: 'ESP32 · int8 pipeline · simulator (host TFLite step not simulated)', sim: 'lab14' },
  { n: 15, name: 'Predictive-maintenance alarm', sub: 'ESP32 · latched LED + buzzer · simulator', sim: 'lab15' },
];
