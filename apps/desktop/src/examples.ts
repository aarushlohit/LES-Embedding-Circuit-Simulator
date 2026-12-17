// Ready-made circuit + sketch pairs (LES-authored). Each loads wired and runnable. Created by AarushLohit.
import { LABS } from './labs.ts';
export type Example = { id: string; name: string; sub: string; circuit: object; sketch: string; /** sketches for additional MCU boards, keyed by component id */ sketches?: Record<string, string>; /** execution mode per extra board (e.g. the UNO I2C slave must use the interpreter: the AVR emulator has no slave mode) */ extraModes?: Record<string, 'avr' | 'wasm' | 'interp' | 'auto'> };
const P = (type: string, id: string, left: number, top: number, attrs: Record<string, string | number> = {}) => ({ type, id, top, left, attrs });
const W = (a: string, b: string, color = 'green') => [a, b, color, []];
const UNO = P('wokwi-arduino-uno', 'uno', 0, 0), ESP = P('wokwi-esp32-devkit-v1', 'esp1', 0, 0);

const BASIC: Example[] = [
  { id: 'blink', name: 'Blink', sub: 'Arduino UNO · LED on pin 13', circuit: { version: 1, parts: [UNO, P('wokwi-led', 'led1', 250, -80, { color: 'red' }), P('wokwi-resistor', 'r1', 160, -30, { value: '220' })],
    connections: [W('uno:13', 'r1:1'), W('r1:2', 'led1:A'), W('led1:C', 'uno:GND.1', 'black')] },
  sketch: `// Blink: the LED on pin 13 turns on and off every half second.
const int LED = 13;

void setup() {
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  digitalWrite(LED, HIGH);
  Serial.println("LED on");
  delay(500);
  digitalWrite(LED, LOW);
  Serial.println("LED off");
  delay(500);
}
` },
  { id: 'button', name: 'Button + LED', sub: 'Arduino UNO · press & hold the button', circuit: { version: 1, parts: [UNO, P('wokwi-pushbutton', 'btn1', 20, -110), P('wokwi-led', 'led1', 270, -90, { color: 'green' }), P('wokwi-resistor', 'r1', 170, -40, { value: '330' })],
    connections: [W('btn1:1.l', 'uno:2', 'blue'), W('btn1:2.l', 'uno:GND.1', 'black'), W('uno:8', 'r1:1'), W('r1:2', 'led1:A'), W('led1:C', 'uno:GND.1', 'black')] },
  sketch: `// The button connects pin 2 to GND, so INPUT_PULLUP reads LOW while pressed.
const int BUTTON = 2;
const int LED = 8;

void setup() {
  pinMode(BUTTON, INPUT_PULLUP);
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  bool pressed = digitalRead(BUTTON) == LOW;
  digitalWrite(LED, pressed ? HIGH : LOW);
  if (pressed) {
    Serial.println("pressed");
  }
  delay(50);
}
` },
  { id: 'dimmer', name: 'Potentiometer dimmer', sub: 'Arduino UNO · turn the knob', circuit: { version: 1, parts: [UNO, P('wokwi-potentiometer', 'pot1', 40, 210, { value: '300' }), P('wokwi-led', 'led1', 250, -90, { color: 'yellow' }), P('wokwi-resistor', 'r1', 150, -40, { value: '220' })],
    connections: [W('pot1:VCC', 'uno:5V', 'red'), W('pot1:GND', 'uno:GND.2', 'black'), W('pot1:SIG', 'uno:A0', 'blue'), W('uno:9', 'r1:1'), W('r1:2', 'led1:A'), W('led1:C', 'uno:GND.1', 'black')] },
  sketch: `// Reads the potentiometer on A0 and dims the LED on pin 9 with PWM.
const int POT = A0;
const int LED = 9;

void setup() {
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(POT);            // 0..1023
  int brightness = map(raw, 0, 1023, 0, 255);
  analogWrite(LED, brightness);
  Serial.print("pot=");
  Serial.print(raw);
  Serial.print("  pwm=");
  Serial.println(brightness);
  delay(100);
}
` },
  { id: 'servo', name: 'Servo + potentiometer', sub: 'Arduino UNO · knob steers the servo', circuit: { version: 1, parts: [UNO, P('wokwi-potentiometer', 'pot1', 20, 210, { value: '512' }), P('wokwi-servo', 'sv1', 200, 215)],
    connections: [W('pot1:VCC', 'uno:5V', 'red'), W('pot1:GND', 'uno:GND.2', 'black'), W('pot1:SIG', 'uno:A0', 'blue'), W('sv1:V+', 'uno:VIN', 'red'), W('sv1:GND', 'uno:GND.3', 'black'), W('sv1:PWM', 'uno:A1', 'yellow')] },
  sketch: `#include <Servo.h>

Servo arm;

void setup() {
  arm.attach(A1);
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(A0);
  int angle = map(raw, 0, 1023, 0, 180);
  arm.write(angle);
  Serial.print("angle: ");
  Serial.println(angle);
  delay(50);
}
` },
  { id: 'traffic', name: 'Traffic light', sub: 'Arduino UNO · 3 LEDs', circuit: { version: 1, parts: [UNO, P('wokwi-led', 'red', 250, -120, { color: 'red' }), P('wokwi-led', 'yellow', 310, -120, { color: 'yellow' }), P('wokwi-led', 'green', 370, -120, { color: 'green' }),
    P('wokwi-resistor', 'r1', 140, -130, { value: '220' }), P('wokwi-resistor', 'r2', 140, -90, { value: '220' }), P('wokwi-resistor', 'r3', 140, -50, { value: '220' })],
    connections: [W('uno:12', 'r1:1'), W('r1:2', 'red:A', 'red'), W('uno:11', 'r2:1'), W('r2:2', 'yellow:A', 'yellow'), W('uno:10', 'r3:1'), W('r3:2', 'green:A', 'green'),
      W('red:C', 'uno:GND.1', 'black'), W('yellow:C', 'uno:GND.1', 'black'), W('green:C', 'uno:GND.1', 'black')] },
  sketch: `const int RED = 12;
const int YELLOW = 11;
const int GREEN = 10;

void setup() {
  pinMode(RED, OUTPUT);
  pinMode(YELLOW, OUTPUT);
  pinMode(GREEN, OUTPUT);
}

void light(int r, int y, int g, int ms) {
  digitalWrite(RED, r);
  digitalWrite(YELLOW, y);
  digitalWrite(GREEN, g);
  delay(ms);
}

void loop() {
  light(1, 0, 0, 3000);   // stop
  light(1, 1, 0, 1000);   // get ready
  light(0, 0, 1, 3000);   // go
  light(0, 1, 0, 1000);   // slow down
}
` },
  { id: 'buzzer', name: 'Buzzer melody', sub: 'Arduino UNO · tone()', circuit: { version: 1, parts: [UNO, P('wokwi-buzzer', 'bz1', 150, 215)],
    connections: [W('bz1:1', 'uno:A2', 'red'), W('bz1:2', 'uno:GND.2', 'black')] },
  sketch: `const int BUZZER = A2;
int melody[] = {262, 294, 330, 349, 392, 440, 494, 523};

void setup() {
  Serial.begin(9600);
}

void loop() {
  for (int i = 0; i < 8; i++) {
    tone(BUZZER, melody[i]);
    Serial.println(melody[i]);
    delay(300);
  }
  noTone(BUZZER);
  delay(1000);
}
` },
  { id: 'motor', name: 'Motor + transistor', sub: 'Arduino UNO · PWM speed ramp', circuit: { version: 1, parts: [UNO, P('les-npn', 'q1', 160, 215), P('les-dc-motor', 'm1', 260, 205, { windingOhms: '10', ratedV: '5' }), P('wokwi-resistor', 'rb', 20, 235, { value: '1k' })],
    connections: [W('uno:5', 'rb:1', 'blue'), W('rb:2', 'q1:B', 'blue'), W('q1:E', 'uno:GND.2', 'black'), W('q1:C', 'm1:2', 'green'), W('m1:1', 'uno:5V', 'red')] },
  sketch: `// A GPIO pin cannot drive a motor directly: it switches an NPN transistor instead.
const int MOTOR = 5;

void setup() {
  pinMode(MOTOR, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  for (int duty = 0; duty <= 255; duty += 15) {
    analogWrite(MOTOR, duty);
    Serial.print("duty ");
    Serial.println(duty);
    delay(200);
  }
  analogWrite(MOTOR, 0);
  delay(1000);
}
` },
  { id: 'interrupt', name: 'Button interrupt', sub: 'Arduino UNO · attachInterrupt(FALLING)', circuit: { version: 1, parts: [UNO, P('wokwi-pushbutton', 'btn1', 20, -110), P('wokwi-led', 'led1', 270, -90, { color: 'blue' }), P('wokwi-resistor', 'r1', 170, -40, { value: '330' })],
    connections: [W('btn1:1.l', 'uno:2', 'blue'), W('btn1:2.l', 'uno:GND.1', 'black'), W('uno:8', 'r1:1'), W('r1:2', 'led1:A'), W('led1:C', 'uno:GND.1', 'black')] },
  sketch: `// The interrupt handler runs the moment the button is pressed, even while loop() is inside delay().
const int BUTTON = 2;
const int LED = 8;
volatile bool ledOn = false;
volatile int presses = 0;

void onPress() {
  ledOn = !ledOn;
  presses++;
  digitalWrite(LED, ledOn);
}

void setup() {
  pinMode(BUTTON, INPUT_PULLUP);
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
  attachInterrupt(digitalPinToInterrupt(BUTTON), onPress, FALLING);
}

void loop() {
  Serial.print("presses: ");
  Serial.println(presses);
  delay(1000);
}
` },
  { id: 'rgb', name: 'RGB LED colour fade', sub: 'Arduino UNO · 3 PWM channels', circuit: { version: 1, parts: [UNO, P('wokwi-rgb-led', 'rgb1', 230, -120), P('wokwi-resistor', 'r1', 60, -130, { value: '220' }), P('wokwi-resistor', 'r2', 60, -90, { value: '220' }), P('wokwi-resistor', 'r3', 60, -50, { value: '220' })],
    connections: [W('uno:9', 'r1:1', 'red'), W('r1:2', 'rgb1:R', 'red'), W('uno:10', 'r2:1', 'green'), W('r2:2', 'rgb1:G', 'green'), W('uno:11', 'r3:1', 'blue'), W('r3:2', 'rgb1:B', 'blue'), W('rgb1:COM', 'uno:GND.1', 'black')] },
  sketch: `const int RED = 9;
const int GREEN = 10;
const int BLUE = 11;

void setup() {
  pinMode(RED, OUTPUT);
  pinMode(GREEN, OUTPUT);
  pinMode(BLUE, OUTPUT);
}

void color(int r, int g, int b) {
  analogWrite(RED, r);
  analogWrite(GREEN, g);
  analogWrite(BLUE, b);
}

void loop() {
  for (int i = 0; i <= 255; i += 5) { color(255 - i, i, 0); delay(30); }   // red -> green
  for (int i = 0; i <= 255; i += 5) { color(0, 255 - i, i); delay(30); }   // green -> blue
  for (int i = 0; i <= 255; i += 5) { color(i, 0, 255 - i); delay(30); }   // blue -> red
}
` },
  { id: 'seven', name: '7-segment counter', sub: 'Arduino UNO · counts 0 to 9', circuit: { version: 1, parts: [UNO, P('wokwi-7segment', 'seg1', 150, -190, { color: 'red' }), P('wokwi-resistor', 'r1', 20, -50, { value: '220' })],
    connections: [W('seg1:A', 'uno:2', 'red'), W('seg1:B', 'uno:3', 'red'), W('seg1:C', 'uno:4', 'red'), W('seg1:D', 'uno:5', 'red'), W('seg1:E', 'uno:6', 'red'), W('seg1:F', 'uno:7', 'red'), W('seg1:G', 'uno:8', 'red'),
      W('seg1:COM', 'r1:2', 'black'), W('r1:1', 'uno:GND.1', 'black')] },
  sketch: `// Common-cathode display: segment pins 2..8 are A..G, the shared cathode goes through one resistor to GND.
const int segPins[7] = {2, 3, 4, 5, 6, 7, 8};
const int digits[10] = {0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F};

void show(int d) {
  for (int i = 0; i < 7; i++) {
    digitalWrite(segPins[i], bitRead(digits[d], i));
  }
}

void setup() {
  for (int i = 0; i < 7; i++) pinMode(segPins[i], OUTPUT);
  Serial.begin(9600);
}

void loop() {
  for (int d = 0; d < 10; d++) {
    show(d);
    Serial.println(d);
    delay(700);
  }
}
` },
  { id: 'lcd', name: 'LCD 16x2 display', sub: 'Arduino UNO · LiquidCrystal, 4-bit mode', circuit: { version: 1, parts: [UNO, P('wokwi-lcd1602', 'lcd1', 15, 215)],
    connections: [W('lcd1:VSS', 'uno:GND.2', 'black'), W('lcd1:VDD', 'uno:5V', 'red'), W('lcd1:V0', 'uno:GND.3', 'black'), W('lcd1:RW', 'uno:GND.3', 'black'), W('lcd1:K', 'uno:GND.2', 'black'), W('lcd1:A', 'uno:5V', 'red'),
      W('lcd1:RS', 'uno:A0', 'blue'), W('lcd1:E', 'uno:A1', 'green'), W('lcd1:D4', 'uno:A2', 'yellow'), W('lcd1:D5', 'uno:A3', 'yellow'), W('lcd1:D6', 'uno:A4', 'yellow'), W('lcd1:D7', 'uno:A5', 'yellow')] },
  sketch: `#include <LiquidCrystal.h>

// rs, en, d4, d5, d6, d7
LiquidCrystal lcd(A0, A1, A2, A3, A4, A5);

void setup() {
  lcd.begin(16, 2);
  lcd.print("Lohit Studio");
}

void loop() {
  lcd.setCursor(0, 1);
  lcd.print("uptime: ");
  lcd.print(millis() / 1000);
  lcd.print(" s   ");
  delay(250);
}
` },
  { id: 'esp32', name: 'ESP32 sensor LED', sub: 'ESP32 · ADC on GPIO34 → LED on GPIO2', circuit: { version: 1, parts: [ESP, P('wokwi-potentiometer', 'pot1', 90, -110, { value: '1200' }), P('wokwi-led', 'led1', 260, 175, { color: 'blue' }), P('wokwi-resistor', 'r1', 150, 190, { value: '150' })],
    connections: [W('pot1:VCC', 'esp1:3V3', 'red'), W('pot1:GND', 'esp1:GND.1', 'black'), W('pot1:SIG', 'esp1:D34', 'blue'), W('esp1:D2', 'r1:1'), W('r1:2', 'led1:A'), W('led1:C', 'esp1:GND.2', 'black')] },
  sketch: `// ESP32: 12-bit ADC (0..4095). The LED turns on when the input passes the threshold.
const int SENSOR = 34;
const int LED = 2;
const int THRESHOLD = 2048;

void setup() {
  Serial.begin(115200);
  pinMode(LED, OUTPUT);
}

void loop() {
  int value = analogRead(SENSOR);
  digitalWrite(LED, value > THRESHOLD);
  Serial.print("ADC = ");
  Serial.println(value);
  delay(100);
}
` },
];
export const EXAMPLES: Example[] = [...BASIC, ...LABS];
export const exampleById = (id: string) => EXAMPLES.find((e) => e.id === id)!;
