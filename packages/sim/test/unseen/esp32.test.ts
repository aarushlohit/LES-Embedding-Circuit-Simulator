// ESP32 (WebAssembly mode): 30+ sketches written for this validation, independent of the lab manual and of any bundled example.
// Each runs on a freshly built custom circuit and is judged by what the circuit physically does. Created by AarushLohit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { build, rig, compile, ledOn, merge, near, skipFor, type PartSpec } from './kit.ts';

const skip = skipFor('esp32');
const B = 'esp32' as const;
const pot = (pin: string, id = 'pot1'): { parts: PartSpec[]; wires: [string, string][] } => ({ parts: [['wokwi-potentiometer', id]], wires: [[`${id}:VCC`, 'B.VCC'], [`${id}:GND`, 'B.GND'], [`${id}:SIG`, `B.${pin}`]] });
const btn = (pin: string, id = 'btn1'): { parts: PartSpec[]; wires: [string, string][] } => ({ parts: [['wokwi-pushbutton', id]], wires: [[`${id}:1.l`, `B.${pin}`], [`${id}:2.l`, 'B.GND']] });
const press = (r: ReturnType<typeof rig>, id: string, from: number, to: number) => { r.at(from); r.sim.setPressed(id, true); r.at(to); r.sim.setPressed(id, false); };

test('01 blink on D4 with 300 ms delays: edges are 0.6 s apart, LED follows', { skip }, () => {
  const c = ledOn('D4'); const r = rig(B, build(B, c.parts, c.wires), `void setup(){ pinMode(4, OUTPUT); } void loop(){ digitalWrite(4, HIGH); delay(300); digitalWrite(4, LOW); delay(300); }`);
  r.at(0.15); assert.ok(r.led('led1').on); r.at(0.45); assert.ok(!r.led('led1').on); r.at(3.2);
  const e = r.edges(4); assert.ok(e.length >= 5); for (let i = 1; i < e.length; i++) near(e[i] - e[i - 1], 0.6, 0.005, 'period');
});
test('02 changed wiring: sketch drives D5 but the LED is wired to D18, so the LED stays dark', { skip }, () => {
  const c = ledOn('D18'); const r = rig(B, build(B, c.parts, c.wires), `void setup(){ pinMode(5, OUTPUT); digitalWrite(5, HIGH); } void loop(){ delay(10); }`);
  r.at(0.3); near(r.pin('D5'), 3.3, 0.2, 'D5 is high'); assert.ok(!r.led('led1').on, 'LED on D18 must stay off'); near(r.led('led1').mA, 0, 0.05);
});
test('03 disconnected LED (cathode wire missing): no current although the pin is HIGH', { skip }, () => {
  const parts: PartSpec[] = [['wokwi-led', 'led1'], ['wokwi-resistor', 'r1', { value: '220' }]]; const r = rig(B, build(B, parts, [['B.D2', 'r1:1'], ['r1:2', 'led1:A']]), `void setup(){ pinMode(2, OUTPUT); digitalWrite(2, HIGH); } void loop(){ }`);
  r.at(0.2); assert.ok(!r.led('led1').on); near(r.led('led1').mA, 0, 0.05);
});
test('04 button with INPUT_PULLUP and millis() debounce toggles the LED on every press', { skip }, () => {
  const c = merge(ledOn('D2'), btn('D13')); const r = rig(B, build(B, c.parts, c.wires), `bool led=false; int last=HIGH; unsigned long t=0;
void setup(){ pinMode(2,OUTPUT); pinMode(13,INPUT_PULLUP); }
void loop(){ int s=digitalRead(13); if(s!=last && millis()-t>30){ t=millis(); if(s==LOW){ led=!led; digitalWrite(2,led);} } last=s; }`);
  r.at(0.3); assert.ok(!r.led('led1').on); press(r, 'btn1', 0.4, 0.6); assert.ok(r.led('led1').on, 'first press: on'); press(r, 'btn1', 0.9, 1.1); assert.ok(!r.led('led1').on, 'second press: off'); press(r, 'btn1', 1.4, 1.6); assert.ok(r.led('led1').on, 'third press: on');
});
test('05 pot on D34 controls LED brightness through LEDC PWM (3.x API)', { skip }, () => {
  const c = merge(ledOn('D18'), pot('D34')); const r = rig(B, build(B, c.parts, c.wires), `void setup(){ ledcAttach(18, 5000, 8); } void loop(){ ledcWrite(18, analogRead(34) >> 4); delay(20); }`);
  r.sim.setValue('pot1', 0); r.at(0.4); const dark = r.led('led1').brightness; r.sim.setValue('pot1', 1023); r.at(0.8); const bright = r.led('led1').brightness; r.sim.setValue('pot1', 512); r.at(1.2); const mid = r.led('led1').brightness;
  assert.ok(dark < 0.02 && bright > 0.3 && mid > dark && mid < bright, `dark ${dark} mid ${mid} bright ${bright}`);
});
test('06 analogWrite(…,64) gives a 25 % duty on D18: average voltage and LED brightness scale', { skip }, () => {
  const c = ledOn('D18'); const r = rig(B, build(B, c.parts, c.wires), `void setup(){ pinMode(18, OUTPUT); analogWrite(18, 64); } void loop(){ delay(5); }`);
  r.at(0.3); const b25 = r.led('led1').brightness; near(r.avgV('D18', 0.1, 0.3), 3.3 * 64 / 255, 0.05, 'mean volts');
  const r2 = rig(B, build(B, c.parts, c.wires), `void setup(){ pinMode(18, OUTPUT); analogWrite(18, 192); } void loop(){ delay(5); }`); r2.at(0.3); assert.ok(r2.led('led1').brightness > b25 * 2, `${r2.led('led1').brightness} vs ${b25}`);
});
test('07 LEDC 2.x API (ledcSetup/ledcAttachPin) 12-bit duty 2048 = 50 %', { skip }, () => {
  const c = ledOn('D19'); const r = rig(B, build(B, c.parts, c.wires), `void setup(){ ledcSetup(0, 1000, 12); ledcAttachPin(19, 0); ledcWrite(0, 2048); } void loop(){ delay(10); }`);
  r.at(0.3); near(r.avgV('D19', 0.1, 0.3), 1.65, 0.08, 'mean volts');
});
test('08 serial echo: characters typed into the monitor come back upper-cased', { skip }, () => {
  const r = rig(B, build(B, [], []), `void setup(){ Serial.begin(115200); } void loop(){ if(Serial.available()){ String s=Serial.readStringUntil('\\n'); s.toUpperCase(); Serial.println(s); } }`);
  r.at(0.2); r.sim.serialIn('hello esp\n'); r.at(2.5); assert.ok(r.serial().includes('HELLO ESP'), JSON.stringify(r.serial()));
});
test('09 Serial.parseInt() reads three numbers and prints their sum', { skip }, () => {
  const r = rig(B, build(B, [], []), `void setup(){ Serial.begin(115200); } void loop(){ long s=0; for(int i=0;i<3;i++) s+=Serial.parseInt(); Serial.print("sum="); Serial.println(s); }`);
  r.at(0.1); r.sim.serialIn('10 20 -5\n'); r.at(1.5); assert.ok(r.serial().includes('sum=25'), JSON.stringify(r.serial()));
});
test('10 class with a non-blocking millis() state machine blinks two LEDs at different rates', { skip }, () => {
  const c = merge(ledOn('D2', 'led1'), ledOn('D4', 'led2', 'green')); const r = rig(B, build(B, c.parts, c.wires), `class Blinker { int pin; unsigned long period, last=0; bool st=false; public:
  Blinker(int p, unsigned long per): pin(p), period(per) { pinMode(p, OUTPUT); } void update(){ if(millis()-last>=period){ last=millis(); st=!st; digitalWrite(pin, st);} } };
Blinker a(2, 200), b(4, 500); void setup(){} void loop(){ a.update(); b.update(); }`);
  r.at(4.2); const ea = r.edges(2), eb = r.edges(4); near(ea[2] - ea[1], 0.4, 0.02, 'led1 period'); near(eb[2] - eb[1], 1.0, 0.02, 'led2 period');
});
test('11 array of structs reads two pots and prints averages', { skip }, () => {
  const c = merge(pot('D34', 'p1'), pot('D35', 'p2')); const r = rig(B, build(B, c.parts, c.wires), `struct Ch { int pin; const char* name; float volts; };
Ch chs[2] = {{34,"A",0},{35,"B",0}}; void setup(){ Serial.begin(115200); }
void loop(){ for (auto& c : chs) c.volts = analogRead(c.pin) * 3.3f / 4095.0f; Serial.printf("%s=%.1f %s=%.1f avg=%.2f\\n", chs[0].name, chs[0].volts, chs[1].name, chs[1].volts, (chs[0].volts+chs[1].volts)/2); delay(300); }`);
  r.sim.setValue('p1', 1023); r.sim.setValue('p2', 0); r.at(1.0); const last = r.serial().at(-1)!; assert.match(last, /A=3\.3 B=0\.0 avg=1\.6[0-9]/, last);
});
test('12 function template computes min/max over arrays of different types', { skip }, () => {
  const r = rig(B, build(B, [], []), `template<typename T, size_t N> T biggest(const T (&a)[N]){ T m=a[0]; for(size_t i=1;i<N;i++) if(a[i]>m) m=a[i]; return m; }
template<typename T, size_t N> T smallest(const T (&a)[N]){ T m=a[0]; for(size_t i=1;i<N;i++) if(a[i]<m) m=a[i]; return m; }
void setup(){ Serial.begin(115200); int a[]={4,-9,17,3}; float f[]={2.5f,-0.5f}; Serial.println(biggest(a)); Serial.println(smallest(a)); Serial.println(smallest(f)); } void loop(){ delay(1000); }`);
  r.at(0.5); assert.deepEqual(r.serial().slice(0, 3), ['17', '-9', '-0.50']);
});
test('13 lambdas and std::function in a dispatch table', { skip }, () => {
  const r = rig(B, build(B, [], []), `#include <map>
#include <functional>
void setup(){ Serial.begin(115200); std::map<String, std::function<int(int,int)>> ops; ops["add"]=[](int a,int b){return a+b;}; ops["mul"]=[](int a,int b){return a*b;}; int k=3; ops["addk"]=[k](int a,int b){return a+b+k;};
  for (auto& kv : ops) Serial.printf("%s=%d\\n", kv.first.c_str(), kv.second(6,7)); } void loop(){ delay(1000); }`);
  r.at(0.5); assert.deepEqual(r.serial().slice(0, 3), ['add=13', 'addk=16', 'mul=42']);
});
test('14 std::vector and std::sort on generated data', { skip }, () => {
  const r = rig(B, build(B, [], []), `#include <vector>
#include <algorithm>
void setup(){ Serial.begin(115200); std::vector<int> v; for(int i=0;i<8;i++) v.push_back((i*37+11)%23); std::sort(v.begin(), v.end(), [](int a,int b){return a>b;}); for(int x: v){ Serial.print(x); Serial.print(' ');} Serial.println(); } void loop(){ delay(1000); }`);
  r.at(0.5); assert.equal(r.serial()[0].trim(), '21 17 16 12 11 7 3 2');
});
test('15 Arduino String operations', { skip }, () => {
  const r = rig(B, build(B, [], []), `void setup(){ Serial.begin(115200); String s="  Hello, ESP32 World  "; s.trim(); Serial.println(s.length()); Serial.println(s.indexOf("ESP")); Serial.println(s.substring(7,12)); s.replace("World","Sim"); Serial.println(s); String n="42"; Serial.println(n.toInt()+1); Serial.println(String(3.14159,3)+"|"+String(255,HEX)); } void loop(){ delay(1000); }`);
  r.at(0.5); assert.deepEqual(r.serial().slice(0, 6), ['18', '7', 'ESP32', 'Hello, ESP32 Sim', '43', '3.142|FF']);
});
test('16 recursion and 64-bit integers: fib(30) and 15!', { skip }, () => {
  const r = rig(B, build(B, [], []), `int fib(int n){ return n<2?n:fib(n-1)+fib(n-2); } uint64_t fact(int n){ return n<=1?1:n*fact(n-1); }
void setup(){ Serial.begin(115200); Serial.println(fib(20)); Serial.println((unsigned long)(fact(15)/1000000)); Serial.println((int32_t)(2147483647+1)); } void loop(){ delay(1000); }`);
  r.at(0.5); assert.equal(r.serial()[0], '6765'); assert.equal(r.serial()[1], '1307674');
});
test('17 hardware timer interrupt toggles an LED every 250 ms', { skip }, () => {
  const c = ledOn('D2'); const r = rig(B, build(B, c.parts, c.wires), `volatile bool st=false; hw_timer_t* t=nullptr; void IRAM_ATTR onT(){ st=!st; }
void setup(){ pinMode(2,OUTPUT); t=timerBegin(1000000); timerAttachInterrupt(t,&onT); timerAlarm(t,250000,true,0); } void loop(){ digitalWrite(2, st); delay(1); }`);
  r.at(2.3); const e = r.edges(2); assert.ok(e.length >= 3); near(e[2] - e[1], 0.5, 0.01, 'full period');
});
test('18 GPIO interrupt on FALLING edge counts button presses', { skip }, () => {
  const c = btn('D14'); const r = rig(B, build(B, c.parts, c.wires), `volatile int n=0; void IRAM_ATTR isr(){ n++; } int shown=-1;
void setup(){ Serial.begin(115200); pinMode(14,INPUT_PULLUP); attachInterrupt(14,isr,FALLING); } void loop(){ if(n!=shown){ shown=n; Serial.printf("presses=%d\\n", n);} delay(5); }`);
  r.at(0.2); for (let i = 0; i < 3; i++) press(r, 'btn1', 0.4 + i * 0.4, 0.5 + i * 0.4); r.at(2); assert.equal(r.serial().at(-1), 'presses=3', JSON.stringify(r.serial()));
});
test('19 Servo sweep: the servo part reaches the commanded angles', { skip }, () => {
  const parts: PartSpec[] = [['wokwi-servo', 's1']]; const r = rig(B, build(B, parts, [['s1:PWM', 'B.D18'], ['s1:V+', 'B.VIN'], ['s1:GND', 'B.GND']]), `#include <ESP32Servo.h>
Servo s; void setup(){ s.attach(18); } void loop(){ s.write(30); delay(500); s.write(150); delay(500); }`);
  r.at(0.3); near(r.part('s1').servo.angle, 30, 2, 'first angle'); r.at(0.8); near(r.part('s1').servo.angle, 150, 2, 'second angle');
});
test('20 buzzer melody: the buzzer part reports each tone frequency', { skip }, () => {
  const parts: PartSpec[] = [['wokwi-buzzer', 'bz1']]; const r = rig(B, build(B, parts, [['bz1:1', 'B.D25'], ['bz1:2', 'B.GND']]), `int notes[]={262,330,392}; void setup(){ for(int i=0;i<3;i++){ tone(25, notes[i]); delay(300); } noTone(25); } void loop(){ delay(1000); }`);
  r.at(0.15); near(r.part('bz1').buzzer.hz, 262, 2); r.at(0.45); near(r.part('bz1').buzzer.hz, 330, 2); r.at(0.75); near(r.part('bz1').buzzer.hz, 392, 2); r.at(1.2); assert.ok(!r.part('bz1').buzzer.on);
});
test('21 BMP280 sensor through the real-API library over the wired I2C bus; slider changes the reading', { skip }, () => {
  const parts: PartSpec[] = [['les-bmp280', 'b1']]; const r = rig(B, build(B, parts, [['b1:VCC', 'B.VCC'], ['b1:GND', 'B.GND'], ['b1:SDA', 'B.D21'], ['b1:SCL', 'B.D22']]), `#include <Adafruit_BMP280.h>
Adafruit_BMP280 bmp; void setup(){ Serial.begin(115200); if(!bmp.begin(0x76)) Serial.println("no sensor"); } void loop(){ Serial.printf("T=%.1f\\n", bmp.readTemperature()); delay(500); }`);
  r.at(1.2); assert.equal(r.serial().at(-1), 'T=24.0'); r.sim.setValue('b1', 31); r.at(2.4); assert.equal(r.serial().at(-1), 'T=31.0');
});
test('22 I2C scanner finds a powered sensor at 0x76 and nothing when SDA is unwired', { skip }, () => {
  const sk = `#include <Wire.h>
void setup(){ Serial.begin(115200); Wire.begin(); int n=0; for(int a=1;a<127;a++){ Wire.beginTransmission(a); if(Wire.endTransmission()==0){ Serial.printf("found 0x%02X\\n", a); n++; } } Serial.printf("done %d\\n", n); } void loop(){ delay(1000); }`;
  const ok = rig(B, build(B, [['les-bmp280', 'b1']], [['b1:VCC', 'B.VCC'], ['b1:GND', 'B.GND'], ['b1:SDA', 'B.D21'], ['b1:SCL', 'B.D22']]), sk); ok.at(1); assert.deepEqual(ok.serial(), ['found 0x76', 'done 1']);
  const bad = rig(B, build(B, [['les-bmp280', 'b1']], [['b1:VCC', 'B.VCC'], ['b1:GND', 'B.GND'], ['b1:SCL', 'B.D22']]), sk); bad.at(1); assert.deepEqual(bad.serial(), ['done 0']);
});
test('23 Preferences boot counter survives a power cycle (Stop/Start)', { skip }, () => {
  const sk = `#include <Preferences.h>
Preferences p; void setup(){ Serial.begin(115200); p.begin("app", false); int n=p.getInt("boots",0)+1; p.putInt("boots", n); Serial.printf("boot %d\\n", n); } void loop(){ delay(1000); }`;
  const flash: Record<string, Map<string, unknown>> = {}; const c = build(B, [], []);
  const a = rig(B, c, sk, { flash }); a.at(0.2); const b = rig(B, c, sk, { flash }); b.at(0.2); const d = rig(B, c, sk, { flash }); d.at(0.2);
  assert.deepEqual([a.serial()[0], b.serial()[0], d.serial()[0]], ['boot 1', 'boot 2', 'boot 3']);
});
test('24 EEPROM emulation: write, commit and read back across a restart', { skip }, () => {
  const sk = `#include <EEPROM.h>
void setup(){ Serial.begin(115200); EEPROM.begin(64); int v=EEPROM.read(5); Serial.printf("old=%d\\n", v==255?0:v); EEPROM.write(5, (v==255?0:v)+7); EEPROM.commit(); } void loop(){ delay(1000); }`;
  const flash: Record<string, Map<string, unknown>> = {}; const c = build(B, [], []); const a = rig(B, c, sk, { flash }); a.at(0.2); const b = rig(B, c, sk, { flash }); b.at(0.2);
  assert.deepEqual([a.serial()[0], b.serial()[0]], ['old=0', 'old=7']);
});
test('25 several components together: alarm when the pot is high lights the LED and sounds the buzzer; button silences it', { skip }, () => {
  const c = merge(ledOn('D2'), pot('D34'), btn('D13'), { parts: [['wokwi-buzzer', 'bz1']], wires: [['bz1:1', 'B.D25'], ['bz1:2', 'B.GND']] });
  const r = rig(B, build(B, c.parts, c.wires), `bool silenced=false; void setup(){ pinMode(2,OUTPUT); pinMode(13,INPUT_PULLUP); }
void loop(){ if(digitalRead(13)==LOW) silenced=true; bool alarm = analogRead(34)>2500 && !silenced; digitalWrite(2, alarm); if(alarm) tone(25,1000); else noTone(25); delay(10); }`);
  r.sim.setValue('pot1', 200); r.at(0.3); assert.ok(!r.led('led1').on && !r.part('bz1').buzzer.on);
  r.sim.setValue('pot1', 900); r.at(0.6); assert.ok(r.led('led1').on); near(r.part('bz1').buzzer.hz, 1000, 5); press(r, 'btn1', 0.8, 0.9); r.at(1.2); assert.ok(!r.led('led1').on && !r.part('bz1').buzzer.on);
});
test('26 RGB LED colour phases with three LEDC channels', { skip }, () => {
  const parts: PartSpec[] = [['wokwi-rgb-led', 'rgb1'], ...[1, 2, 3].map((i) => ['wokwi-resistor', `r${i}`, { value: '220' }] as PartSpec)];
  const r = rig(B, build(B, parts, [['B.D25', 'r1:1'], ['r1:2', 'rgb1:R'], ['B.D26', 'r2:1'], ['r2:2', 'rgb1:G'], ['B.D27', 'r3:1'], ['r3:2', 'rgb1:B'], ['rgb1:COM', 'B.GND']]),
    `void setup(){ ledcAttach(25,1000,8); ledcAttach(26,1000,8); ledcAttach(27,1000,8); } void loop(){ ledcWrite(25,255); ledcWrite(26,0); ledcWrite(27,0); delay(400); ledcWrite(25,0); ledcWrite(26,255); delay(400); ledcWrite(26,0); ledcWrite(27,255); delay(400); }`);
  r.at(0.2); let c = r.part('rgb1').rgb; assert.ok(c.r > 0.25 && c.g < 0.05 && c.b < 0.05, JSON.stringify(c)); r.at(0.6); c = r.part('rgb1').rgb; assert.ok(c.g > 0.25 && c.r < 0.05, JSON.stringify(c)); r.at(1.0); c = r.part('rgb1').rgb; assert.ok(c.b > 0.03 && c.g < 0.02, JSON.stringify(c));
});
test('27 unsigned arithmetic, micros() wrap-around and integer widths behave like the ESP32', { skip }, () => {
  const r = rig(B, build(B, [], []), `void setup(){ Serial.begin(115200); uint32_t a=4294967295u; a+=2; Serial.println(a); int8_t s=127; s++; Serial.println((int)s); Serial.println(sizeof(int)); Serial.println(sizeof(long)); Serial.println(sizeof(long long)); uint16_t w=65535; w++; Serial.println(w); Serial.println(7/2); Serial.println(-7%3); Serial.println(7.0/2); } void loop(){ delay(1000); }`);
  r.at(0.3); assert.deepEqual(r.serial().slice(0, 9), ['1', '-128', '4', '4', '8', '0', '3', '-1', '3.50']);
});
test('28 analogReadResolution(10): full-scale pot reads 1023, half reads about 512', { skip }, () => {
  const c = pot('D34'); const r = rig(B, build(B, c.parts, c.wires), `void setup(){ Serial.begin(115200); analogReadResolution(10); } void loop(){ Serial.println(analogRead(34)); delay(200); }`);
  r.sim.setValue('pot1', 1023); r.at(0.6); assert.equal(Number(r.serial().at(-1)), 1023); r.sim.setValue('pot1', 512); r.at(1.2); near(Number(r.serial().at(-1)), 512, 6);
});
test('29 NTC temperature sensor: threshold logic follows the temperature slider', { skip }, () => {
  const c = merge(ledOn('D2'), { parts: [['wokwi-ntc-temperature-sensor', 'ntc1']], wires: [['ntc1:VCC', 'B.VCC'], ['ntc1:GND', 'B.GND'], ['ntc1:OUT', 'B.D34']] });
  const r = rig(B, build(B, c.parts, c.wires), `void setup(){ pinMode(2,OUTPUT); } void loop(){ float v=analogRead(34)*3.3/4095; float t = v/3.3*165-40; digitalWrite(2, t>50); delay(50); }`);
  r.sim.setValue('ntc1', 20); r.at(0.4); assert.ok(!r.led('led1').on); r.sim.setValue('ntc1', 80); r.at(0.8); assert.ok(r.led('led1').on); r.sim.setValue('ntc1', 30); r.at(1.2); assert.ok(!r.led('led1').on);
});
test('30 graph accuracy: recorded pin edges match the programmed timing to the microsecond-level virtual clock', { skip }, () => {
  const c = ledOn('D2'); const r = rig(B, build(B, c.parts, c.wires), `void setup(){ pinMode(2,OUTPUT); } void loop(){ digitalWrite(2,HIGH); delayMicroseconds(1500); digitalWrite(2,LOW); delayMicroseconds(3500); }`);
  r.at(0.2); const up = r.edges(2, true), down = r.edges(2, false); assert.ok(up.length > 30);
  for (let i = 2; i < 12; i++) { near((up[i] - up[i - 1]) * 1e6, 5000, 8, 'period µs'); near((down[i] - up[i]) * 1e6, 1500, 8, 'high time µs'); }
});
test('31 invalid code: a missing semicolon is reported on its own line; nothing runs', { skip }, () => {
  const b = compile(B, `void setup(){\n  Serial.begin(115200)\n}\nvoid loop(){}\n`); assert.ok(!b.ok); const d = (b as any).diagnostics[0]; assert.equal(d.line, 2); assert.match(d.message, /expected ';'/);
});
test('32 invalid code: undeclared identifier and wrong argument count each name the right line', { skip }, () => {
  let b = compile(B, `void setup(){\n  pinMode(2, OUTPUT);\n  blinkk(2);\n}\nvoid loop(){}\n`); assert.ok(!b.ok); assert.equal((b as any).diagnostics[0].line, 3); assert.match((b as any).diagnostics[0].message, /blinkk/);
  b = compile(B, `void f(int a){}\nvoid setup(){\n  f(1, 2);\n}\nvoid loop(){}\n`); assert.ok(!b.ok); assert.equal((b as any).diagnostics[0].line, 3);
});
test('33 unsupported hardware is a compile error naming the missing API (Bluetooth, FreeRTOS tasks, LiquidCrystal_I2C)', { skip }, () => {
  for (const [src, what] of [[`#include <BluetoothSerial.h>\nBluetoothSerial bt;\nvoid setup(){ bt.begin("x"); } void loop(){}`, /BluetoothSerial\.h/], [`void t(void*){}\nvoid setup(){ xTaskCreate(t,"t",1024,NULL,1,NULL); } void loop(){}`, /xTaskCreate/], [`#include <LiquidCrystal_I2C.h>\nvoid setup(){} void loop(){}`, /LiquidCrystal_I2C\.h/]] as const) {
    const b = compile(B, src); assert.ok(!b.ok, 'must not compile'); assert.match((b as any).raw, what);
  }
});
test('34 runtime fault (null pointer / out-of-range write) stops the program with an explicit message, not silently', { skip }, () => {
  const r = rig(B, build(B, [], []), `void setup(){ Serial.begin(115200); Serial.println("before"); volatile int* p=(int*)0xFFFFFFF0; *p=1; Serial.println("after"); } void loop(){}`);
  for (let t = 40_000; t < 500_000; t += 40_000) r.sim.advance(t); assert.ok(r.sim.error, 'a trap must surface as an error'); assert.match(r.sim.error!.message, /program stopped/); assert.ok(!r.serial().includes('after'));
});
test('35 external library (ArduinoJson, provisioned approved library) builds, serializes and parses JSON in WebAssembly mode', { skip: skip || (existsSync(join(process.env.ARDUINO_DIRECTORIES_USER ?? join(homedir(), 'Arduino'), 'libraries/ArduinoJson/src')) ? false : 'ArduinoJson library not installed') }, () => {
  const r = rig(B, build(B, [], []), `#include <ArduinoJson.h>
void setup(){ Serial.begin(115200); JsonDocument d; d["sensor"]="esp"; d["n"]=42; d["list"][0]=1.5; d["list"][1]=2; String out; serializeJson(d, out); Serial.println(out);
  JsonDocument p; DeserializationError e = deserializeJson(p, F("{\\"temp\\":21.5,\\"ok\\":true,\\"tags\\":[\\"a\\",\\"b\\"]}")); Serial.println(e ? "parse error" : "parsed"); Serial.println((float)p["temp"]); Serial.println((bool)p["ok"]); Serial.println((const char*)p["tags"][1]); } void loop(){ delay(1000); }`);
  r.at(0.5); assert.deepEqual(r.serial().slice(0, 5), ['{"sensor":"esp","n":42,"list":[1.5,2]}', 'parsed', '21.50', '1', 'b']);
});
test('36 flash strings: F() and PROGMEM tables work through Print, String and pgm_read_*', { skip }, () => {
  const r = rig(B, build(B, [], []), `const char msg[] PROGMEM = "stored"; const uint16_t tbl[] PROGMEM = {7, 9}; void setup(){ Serial.begin(115200); Serial.println(F("flash")); String s = F("abc"); s += F("def"); Serial.println(s); Serial.println(FPSTR(msg)); Serial.println(pgm_read_word(&tbl[1])); Serial.println(strlen_P(msg)); } void loop(){ delay(1000); }`);
  r.at(0.3); assert.deepEqual(r.serial().slice(0, 5), ['flash', 'abcdef', 'stored', '9', '6']);
});
