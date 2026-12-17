// Static-code sketches copied from the 25CS211 lab manual (PDF line-wrap artifacts repaired). Fixture for the lab test. Created by AarushLohit.
export const STATIC_SKETCHES: Record<string, string> = {
  exp01: `const int PUMP_PIN = 25;

void setup() {
  pinMode(PUMP_PIN, OUTPUT);
}

void loop() {
  // Static 75% PWM duty cycle (191/255) for 5s ON, 5s OFF
  analogWrite(PUMP_PIN, 191);
  delay(5000);
  analogWrite(PUMP_PIN, 0);
  delay(5000);
}
`,
  exp02: `const int ALARM_LED = 18;
const int STATUS_LED = 19;

void setup() {
  Serial.begin(115200);
  pinMode(ALARM_LED, OUTPUT);
  pinMode(STATUS_LED, OUTPUT);
}

void loop() {
  digitalWrite(STATUS_LED, HIGH);
  Serial.println("[LOG] Normal telemetry cycle...");
  delay(1000);
  digitalWrite(STATUS_LED, LOW);

  digitalWrite(ALARM_LED, HIGH);
  Serial.println("[TEST] Simulated alarm check...");
  delay(500);
  digitalWrite(ALARM_LED, LOW);
}
`,
  exp03: `int volatileEnergyUnits = 100; // Stored in SRAM; resets on power loss

void setup() {
  Serial.begin(115200);
  Serial.printf("Booted. Initial RAM Energy Value: %d\\n", volatileEnergyUnits);
}

void loop() {
  volatileEnergyUnits += 10;
  Serial.printf("Updated RAM Energy Value: %d\\n", volatileEnergyUnits);
  delay(2000);
}
`,
  exp04: `void setup() {
  Serial.begin(115200);
}

void loop() {
  float fixedTemp = 4.5;
  float fixedHumidity = 82.0;
  Serial.printf("{\\"node\\":\\"CS-01\\",\\"temp_c\\":%.2f,\\"hum_pct\\":%.2f,\\"status\\":\\"OK\\"}\\n",
  fixedTemp, fixedHumidity);
  delay(1000);
}
`,
  exp06: `void setup() {
  Serial.begin(115200);
}

void loop() {
  const char* topic = "fleet/asset_01/telemetry";
  const char* payload = "{\\"lat\\":11.0168,\\"lon\\":76.9558,\\"bat\\":98}";
  Serial.printf("[MOCK MQTT PUB] Topic: %s | Payload: %s\\n", topic, payload);
  delay(2000);
}
`,
  exp13: `#include <Arduino.h>

const int WIN_SIZE = 8;
float rawBuffer[WIN_SIZE] = {102.0, 105.0, 110.0, 98.0, 120.0, 115.0, 101.0, 108.0};

void setup() {
  Serial.begin(115200);
  float sum = 0;
  for (int i = 0; i < WIN_SIZE; i++) sum += rawBuffer[i];
  float mean = sum / WIN_SIZE;

  Serial.print("Normalized Feature Window: [");
  for (int i = 0; i < WIN_SIZE; i++) {
    float norm = (rawBuffer[i] - mean) / 20.0;
    Serial.printf("%.3f%s", norm, (i < WIN_SIZE - 1) ? ", " : "]\\n");
  }
}

void loop() {}
`,
  exp15: `#include <Arduino.h>

const float THRESHOLD = 0.80;
const int REQUIRED_CONSECUTIVE = 3;

void setup() {
  Serial.begin(115200);
  float testScores[] = {0.20, 0.85, 0.30, 0.82, 0.88, 0.91};
  int streak = 0;

  for (int i = 0; i < 6; i++) {
    streak = (testScores[i] >= THRESHOLD) ? streak + 1 : 0;
    bool alarm = (streak >= REQUIRED_CONSECUTIVE);
    Serial.printf("Frame %d | Conf: %.2f | Streak: %d | Alarm: %s\\n",
    i, testScores[i], streak, alarm ? "TRIGGERED" : "IDLE");
  }
}

void loop() {}
`,
};
