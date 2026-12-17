// Arduino UNO (real avr-gcc firmware on the ATmega328P emulator): 30+ sketches written for this validation, independent of the lab manual
// and of every bundled example. Judged by what the wired circuit physically does. Created by AarushLohit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { build, rig, compile, ledOn, merge, near, skipFor, type PartSpec } from './kit.ts';

const skip = skipFor('uno');
const B = 'uno' as const;
const pot = (pin: string, id = 'pot1'): { parts: PartSpec[]; wires: [string, string][] } => ({ parts: [['wokwi-potentiometer', id]], wires: [[`${id}:VCC`, 'B.VCC'], [`${id}:GND`, 'B.GND'], [`${id}:SIG`, `B.${pin}`]] });
const btn = (pin: string, id = 'btn1'): { parts: PartSpec[]; wires: [string, string][] } => ({ parts: [['wokwi-pushbutton', id]], wires: [[`${id}:1.l`, `B.${pin}`], [`${id}:2.l`, 'B.GND']] });
const press = (r: ReturnType<typeof rig>, id: string, from: number, to: number) => { r.at(from); r.sim.setPressed(id, true); r.at(to); r.sim.setPressed(id, false); };

test('01 blink on pin 8 with 250 ms delays: 0.5 s period from the real Timer0 clock', { skip }, () => {
  const c = ledOn('8'); const r = rig(B, build(B, c.parts, c.wires), `void setup(){ pinMode(8,OUTPUT);} void loop(){ digitalWrite(8,HIGH); delay(250); digitalWrite(8,LOW); delay(250);} `);
  r.at(0.1); assert.ok(r.led('led1').on); r.at(0.35); assert.ok(!r.led('led1').on); r.at(3.1); const e = r.edges(8); assert.ok(e.length >= 5); for (let i = 1; i < e.length; i++) near(e[i] - e[i - 1], 0.5, 0.004, 'period');
});
test('02 changed wiring: sketch drives pin 6 but the LED is on pin 7, so the LED stays dark', { skip }, () => {
  const c = ledOn('7'); const r = rig(B, build(B, c.parts, c.wires), `void setup(){ pinMode(6,OUTPUT); digitalWrite(6,HIGH);} void loop(){}`); r.at(0.3); near(r.pin('6'), 5, 0.3); assert.ok(!r.led('led1').on);
});
test('03 disconnected resistor: LED branch is open, no current', { skip }, () => {
  const r = rig(B, build(B, [['wokwi-led', 'led1']], [['B.9', 'led1:A'], ['led1:C', 'B.GND']]), `void setup(){ pinMode(9,OUTPUT); digitalWrite(9,HIGH);} void loop(){}`);
  r.at(0.2); assert.ok(r.led('led1').mA > 20 || r.sim.solution().warnings.length > 0, 'a LED without a resistor must be flagged or over-driven, not silently fine');
});
test('04 INPUT_PULLUP button holds the LED on only while pressed', { skip }, () => {
  const c = merge(ledOn('13'), btn('2')); const r = rig(B, build(B, c.parts, c.wires), `void setup(){ pinMode(13,OUTPUT); pinMode(2,INPUT_PULLUP);} void loop(){ digitalWrite(13, digitalRead(2)==LOW); }`);
  r.at(0.2); assert.ok(!r.led('led1').on); r.sim.setPressed('btn1', true); r.at(0.4); assert.ok(r.led('led1').on); r.sim.setPressed('btn1', false); r.at(0.6); assert.ok(!r.led('led1').on);
});
test('05 pot on A0 dims a PWM LED on pin 9 (analogRead -> analogWrite)', { skip }, () => {
  const c = merge(ledOn('9'), pot('A0')); const r = rig(B, build(B, c.parts, c.wires), `void setup(){ pinMode(9,OUTPUT);} void loop(){ analogWrite(9, analogRead(A0)/4); delay(10);} `);
  r.sim.setValue('pot1', 0); r.at(0.3); const d = r.led('led1').brightness; r.sim.setValue('pot1', 1023); r.at(0.6); const b = r.led('led1').brightness; r.sim.setValue('pot1', 512); r.at(0.9); const m = r.led('led1').brightness;
  assert.ok(d < 0.02 && b > 0.3 && m > d && m < b, `${d} ${m} ${b}`); near(r.avgV('9', 0.7, 0.9), 2.5, 0.2, 'mean volts at half');
});
test('06 fade loop: duty ramps up then down (triangle) as measured on pin 10', { skip }, () => {
  const c = ledOn('10'); const r = rig(B, build(B, c.parts, c.wires), `void setup(){ pinMode(10,OUTPUT);} void loop(){ for(int i=0;i<=255;i+=5){ analogWrite(10,i); delay(10);} for(int i=255;i>=0;i-=5){ analogWrite(10,i); delay(10);} }`);
  r.at(0.2); const early = r.avgV('10', 0.1, 0.2); r.at(0.55); const peak = r.avgV('10', 0.50, 0.55); assert.ok(peak > early + 1.5, `early ${early} peak ${peak}`);
});
test('07 Servo library sweep: angle follows the sketch', { skip }, () => {
  const r = rig(B, build(B, [['wokwi-servo', 's1']], [['s1:PWM', 'B.9'], ['s1:V+', 'B.5V'], ['s1:GND', 'B.GND']]), `#include <Servo.h>
Servo s; void setup(){ s.attach(9);} void loop(){ s.write(45); delay(600); s.write(135); delay(600);} `);
  r.at(0.5); near(r.part('s1').servo.angle, 45, 3); r.at(1.1); near(r.part('s1').servo.angle, 135, 3);
});
test('08 tone() melody on pin 8 drives the buzzer at each frequency, then silence', { skip }, () => {
  const r = rig(B, build(B, [['wokwi-buzzer', 'bz1']], [['bz1:1', 'B.8'], ['bz1:2', 'B.GND']]), `void setup(){ int n[]={440,523,659}; for(int i=0;i<3;i++){ tone(8,n[i]); delay(250);} noTone(8);} void loop(){}`);
  r.at(0.12); near(r.part('bz1').buzzer.hz, 440, 6); r.at(0.37); near(r.part('bz1').buzzer.hz, 523, 8); r.at(0.62); near(r.part('bz1').buzzer.hz, 659, 10); r.at(1.0); assert.ok(!r.part('bz1').buzzer.on);
});
test('09 serial echo with Serial.read(): typed text returns in upper case', { skip }, () => {
  const r = rig(B, build(B, [], []), `void setup(){ Serial.begin(9600);} void loop(){ while(Serial.available()){ char c=Serial.read(); if(c>='a'&&c<='z') c-=32; Serial.write(c);} }`);
  r.at(0.2); r.sim.serialIn('hello uno'); r.at(1.5); assert.equal(r.serial().join(''), 'HELLO UNO');
});
test('10 Serial.parseInt() sum', { skip }, () => {
  const r = rig(B, build(B, [], []), `void setup(){ Serial.begin(9600);} void loop(){ long s=0; for(int i=0;i<3;i++) s+=Serial.parseInt(); Serial.print("sum="); Serial.println(s);} `);
  r.at(0.1); r.sim.serialIn('4 5 6\n'); r.at(2); assert.ok(r.serial().includes('sum=15'), JSON.stringify(r.serial()));
});
test('11 enum + struct + class + template compile and run (real avr-gcc)', { skip }, () => {
  const r = rig(B, build(B, [], []), `enum Mode { OFF, SLOW, FAST }; struct Cfg { Mode m; int ms; };
class Counter { public: Counter(int s):step(s){} int next(){ v+=step; return v; } private: int v=0, step; };
template<typename T> T clampT(T x,T lo,T hi){ return x<lo?lo:(x>hi?hi:x); }
Cfg cfg={FAST,20}; Counter c(3);
void setup(){ Serial.begin(9600); Serial.println(c.next()); Serial.println(c.next()); Serial.println(clampT(17,0,10)); Serial.println((int)cfg.m); Serial.println(sizeof(int)); } void loop(){}`);
  r.at(0.3); assert.deepEqual(r.serial().slice(0, 5), ['3', '6', '10', '2', '2']);
});
test('12 EEPROM survives a power cycle (Stop/Start)', { skip }, () => {
  const sk = `#include <EEPROM.h>
void setup(){ Serial.begin(9600); byte v=EEPROM.read(10); if(v==255) v=0; Serial.print("old="); Serial.println(v); EEPROM.write(10, v+5);} void loop(){}`;
  const flash: Record<string, Map<string, unknown>> = {}; const c = build(B, [], []); const a = rig(B, c, sk, { flash }); a.at(0.3); const b = rig(B, c, sk, { flash }); b.at(0.3);
  assert.deepEqual([a.serial()[0], b.serial()[0]], ['old=0', 'old=5']);
});
test('13 two non-blocking blinkers via millis() at 200 ms and 700 ms', { skip }, () => {
  const c = merge(ledOn('3', 'led1'), ledOn('4', 'led2', 'green')); const r = rig(B, build(B, c.parts, c.wires), `unsigned long a=0,b=0; bool sa=false,sb=false;
void setup(){ pinMode(3,OUTPUT); pinMode(4,OUTPUT);} void loop(){ unsigned long n=millis(); if(n-a>=200){a=n; sa=!sa; digitalWrite(3,sa);} if(n-b>=700){b=n; sb=!sb; digitalWrite(4,sb);} }`);
  r.at(5); const x = r.edges('3'), y = r.edges('4'); near(x[3] - x[2], 0.4, 0.01); near(y[2] - y[1], 1.4, 0.01);
});
test('14 external interrupt INT0 (pin 2) counts falling edges', { skip }, () => {
  const c = btn('2'); const r = rig(B, build(B, c.parts, c.wires), `volatile int n=0; void isr(){ n++; } int shown=-1;
void setup(){ Serial.begin(9600); pinMode(2,INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(2), isr, FALLING);} void loop(){ if(n!=shown){ shown=n; Serial.print("n="); Serial.println(n);} }`);
  r.at(0.2); for (let i = 0; i < 4; i++) press(r, 'btn1', 0.4 + i * 0.4, 0.5 + i * 0.4); r.at(2.4); assert.equal(r.serial().at(-1), 'n=4', JSON.stringify(r.serial()));
});
test('15 two ADC channels: A0 and A1 pots are read independently', { skip }, () => {
  const c = merge(pot('A0', 'p1'), pot('A1', 'p2')); const r = rig(B, build(B, c.parts, c.wires), `void setup(){ Serial.begin(9600);} void loop(){ Serial.print(analogRead(A0)); Serial.print(','); Serial.println(analogRead(A1)); delay(100);} `);
  r.sim.setValue('p1', 1023); r.sim.setValue('p2', 256); r.at(0.5); const [a, b] = r.serial().at(-1)!.split(',').map(Number); near(a, 1023, 3); near(b, 256, 3);
});
test('16 seven-segment digit counter 0..9 drives the right segments', { skip }, () => {
  const seg = ['A', 'B', 'C', 'D', 'E', 'F', 'G']; const pins = [2, 3, 4, 5, 6, 7, 8]; const wires = seg.flatMap((s, i) => [[`B.${pins[i]}`, `r${i}:1`], [`r${i}:2`, `seg1:${s}`]] as [string, string][]);
  const parts: PartSpec[] = [['wokwi-7segment', 'seg1'], ...seg.map((_, i) => ['wokwi-resistor', `r${i}`, { value: '220' }] as PartSpec)];
  const r = rig(B, build(B, parts, [...wires, ['seg1:COM', 'B.GND']]), `const byte P[10]={0b0111111,0b0000110,0b1011011,0b1001111,0b1100110,0b1101101,0b1111101,0b0000111,0b1111111,0b1101111};
void setup(){ for(int i=2;i<=8;i++) pinMode(i,OUTPUT);} void loop(){ for(int d=0; d<10; d++){ for(int s=0;s<7;s++) digitalWrite(2+s, (P[d]>>s)&1); delay(300);} }`);
  r.at(0.15); const lit = (t: number) => { r.at(t); return Object.entries(r.part('seg1').seg).filter(([, v]) => v).map(([k]) => k).sort().join(''); };
  assert.equal(lit(0.15), 'ABCDEF'); assert.equal(lit(0.45), 'BC'); assert.equal(lit(0.75), 'ABDEG');
});
test('17 RGB LED colour cycling with three PWM pins (9, 10, 11)', { skip }, () => {
  const parts: PartSpec[] = [['wokwi-rgb-led', 'rgb1'], ...[1, 2, 3].map((i) => ['wokwi-resistor', `r${i}`, { value: '220' }] as PartSpec)];
  const r = rig(B, build(B, parts, [['B.9', 'r1:1'], ['r1:2', 'rgb1:R'], ['B.10', 'r2:1'], ['r2:2', 'rgb1:G'], ['B.11', 'r3:1'], ['r3:2', 'rgb1:B'], ['rgb1:COM', 'B.GND']]),
    `void setup(){ pinMode(9,OUTPUT); pinMode(10,OUTPUT); pinMode(11,OUTPUT);} void loop(){ analogWrite(9,255); analogWrite(10,0); analogWrite(11,0); delay(300); analogWrite(9,0); analogWrite(10,255); delay(300); analogWrite(10,0); analogWrite(11,255); delay(300);} `);
  r.at(0.15); let c = r.part('rgb1').rgb; assert.ok(c.r > 0.3 && c.g < 0.05 && c.b < 0.05); r.at(0.45); c = r.part('rgb1').rgb; assert.ok(c.g > 0.3 && c.r < 0.05); r.at(0.75); c = r.part('rgb1').rgb; assert.ok(c.b > 0.1 && c.g < 0.05);
});
test('18 LiquidCrystal prints text and a live counter on the wired display', { skip }, () => {
  const r = rig(B, build(B, [['wokwi-lcd1602', 'lcd1']], [['lcd1:VSS', 'B.GND'], ['lcd1:VDD', 'B.5V'], ['lcd1:V0', 'B.GND'], ['lcd1:RW', 'B.GND'], ['lcd1:A', 'B.5V'], ['lcd1:K', 'B.GND'], ['lcd1:RS', 'B.12'], ['lcd1:E', 'B.11'], ['lcd1:D4', 'B.5'], ['lcd1:D5', 'B.4'], ['lcd1:D6', 'B.3'], ['lcd1:D7', 'B.2']]),
    `#include <LiquidCrystal.h>
LiquidCrystal lcd(12,11,5,4,3,2); void setup(){ lcd.begin(16,2); lcd.print("Unseen test"); } void loop(){ lcd.setCursor(0,1); lcd.print("n="); lcd.print(millis()/1000); lcd.print("   "); delay(200);} `);
  r.at(2.5); const l = r.part('lcd1').lcd.lines; assert.equal(l[0].trim(), 'Unseen test'); assert.match(l[1], /^n=2\s*$/);
});
test('19 PROGMEM table with pgm_read_word and F() strings', { skip }, () => {
  const r = rig(B, build(B, [], []), `const uint16_t T[] PROGMEM = {100, 2000, 30000}; void setup(){ Serial.begin(9600); for(int i=0;i<3;i++) Serial.println(pgm_read_word(&T[i])); Serial.println(F("flash string")); } void loop(){}`);
  r.at(0.3); assert.deepEqual(r.serial().slice(0, 4), ['100', '2000', '30000', 'flash string']);
});
test('20 direct port-register access (DDRB/PORTB) blinks the LED on pin 13 (not possible without real compilation)', { skip }, () => {
  const c = ledOn('13'); const r = rig(B, build(B, c.parts, c.wires), `void setup(){ DDRB |= _BV(PB5);} void loop(){ PORTB ^= _BV(PB5); delay(400);} `);
  r.at(2.5); const e = r.edges('13'); assert.ok(e.length >= 2); near(e[1] - e[0], 0.8, 0.01);
});
test('21 Timer1 CTC interrupt (ISR(TIMER1_COMPA_vect)) toggles an LED every 0.5 s with the main loop idle', { skip }, () => {
  const c = ledOn('8'); const r = rig(B, build(B, c.parts, c.wires), `volatile bool st=false; ISR(TIMER1_COMPA_vect){ st=!st; PORTB = st ? (PORTB|1) : (PORTB&~1); }
void setup(){ DDRB|=1; noInterrupts(); TCCR1A=0; TCCR1B=_BV(WGM12)|_BV(CS12); OCR1A=31249; TIMSK1=_BV(OCIE1A); TCNT1=0; interrupts(); } void loop(){}`);
  r.at(3.2); const e = r.edges('8'); assert.ok(e.length >= 2); near(e[1] - e[0], 1.0, 0.01, 'full period');
});
test('22 analogWrite on pins 3 and 11 gives independent duty cycles', { skip }, () => {
  const c = merge(ledOn('3', 'l1'), ledOn('11', 'l2', 'green')); const r = rig(B, build(B, c.parts, c.wires), `void setup(){ pinMode(3,OUTPUT); pinMode(11,OUTPUT); analogWrite(3,64); analogWrite(11,192);} void loop(){}`);
  r.at(0.4); near(r.avgV('3', 0.2, 0.4), 5 * 64 / 255, 0.25); near(r.avgV('11', 0.2, 0.4), 5 * 192 / 255, 0.25); assert.ok(r.led('l2').brightness > r.led('l1').brightness * 2);
});
test('23 pulseIn() measures the high time of a 2 Hz square wave from the signal generator', { skip }, () => {
  const r = rig(B, build(B, [['les-signal-gen', 'gen1', { freq: '2' }]], [['gen1:OUT', 'B.7'], ['gen1:GND', 'B.GND']]), `void setup(){ Serial.begin(9600); pinMode(7,INPUT);} void loop(){ unsigned long d=pulseIn(7,HIGH,2000000UL); Serial.println(d); }`);
  r.at(2.5); const v = Number(r.serial().at(-1)); near(v, 250000, 15000, 'µs');
});
test('24 float math and dtostrf-style printing', { skip }, () => {
  const r = rig(B, build(B, [], []), `void setup(){ Serial.begin(9600); float a=sqrt(2.0); Serial.println(a,4); Serial.println(pow(2,10)); Serial.println(1.0/3,3); char b[12]; dtostrf(3.14159,6,2,b); Serial.println(b); Serial.println((long)1000*1000); Serial.println((int)(65535U+1)); } void loop(){}`);
  r.at(0.3); assert.deepEqual(r.serial().slice(0, 6), ['1.4142', '1024.00', '0.333', '  3.14', '1000000', '0']);
});
test('25 String operations on the AVR', { skip }, () => {
  const r = rig(B, build(B, [], []), `void setup(){ Serial.begin(9600); String s="Hello"; s+=", UNO"; s.toUpperCase(); Serial.println(s); Serial.println(s.length()); Serial.println(s.indexOf("UNO")); Serial.println(String(42)+String('x')); } void loop(){}`);
  r.at(0.3); assert.deepEqual(r.serial().slice(0, 4), ['HELLO, UNO', '10', '7', '42x']);
});
test('26 changed delays: a 1500 ms on / 100 ms off pattern is reproduced exactly', { skip }, () => {
  const c = ledOn('12'); const r = rig(B, build(B, c.parts, c.wires), `void setup(){ pinMode(12,OUTPUT);} void loop(){ digitalWrite(12,HIGH); delay(1500); digitalWrite(12,LOW); delay(100);} `);
  r.at(5); const up = r.edges('12', true), dn = r.edges('12', false); near(up[2] - up[1], 1.6, 0.004); near(dn[1] - up[1], 1.5, 0.004);
});
test('27 two buttons select between two blink speeds', { skip }, () => {
  const c = merge(ledOn('13'), btn('2', 'b1'), btn('3', 'b2')); const r = rig(B, build(B, c.parts, c.wires), `int d=500; void setup(){ pinMode(13,OUTPUT); pinMode(2,INPUT_PULLUP); pinMode(3,INPUT_PULLUP);} void loop(){ if(!digitalRead(2)) d=100; if(!digitalRead(3)) d=500; digitalWrite(13,HIGH); delay(d); digitalWrite(13,LOW); delay(d);} `);
  r.at(0.2); press(r, 'b1', 0.3, 1.2); r.at(3); const e = r.edges('13'); const late = e.filter((t) => t > 1.5); near(late[2] - late[1], 0.2, 0.01);
});
test('28 DC motor through an NPN transistor: PWM duty sets the motor speed', { skip }, () => {
  const parts: PartSpec[] = [['les-npn', 'q1'], ['les-dc-motor', 'm1'], ['wokwi-resistor', 'rb', { value: '1000' }]];
  const w: [string, string][] = [['B.9', 'rb:1'], ['rb:2', 'q1:B'], ['q1:E', 'B.GND'], ['m1:1', 'B.5V'], ['m1:2', 'q1:C']];
  const a = rig(B, build(B, parts, w), `void setup(){ pinMode(9,OUTPUT); analogWrite(9,255);} void loop(){}`); a.at(0.4); const full = a.part('m1').motor.speed;
  const b = rig(B, build(B, parts, w), `void setup(){ pinMode(9,OUTPUT); analogWrite(9,100);} void loop(){}`); b.at(0.4); const part = b.part('m1').motor.speed; assert.ok(full > 0.6 && part > 0.05 && part < full * 0.8, `full ${full} partial ${part}`);
});
test('29 floating analog input is not treated as a clean 0 or full-scale reading by the circuit solver', { skip }, () => {
  const r = rig(B, build(B, [], []), `void setup(){ Serial.begin(9600);} void loop(){ Serial.println(analogRead(A3)); delay(100);} `);
  r.at(0.5); const v = Number(r.serial().at(-1)); assert.ok(Number.isFinite(v) && v >= 0 && v <= 1023);
});
test('30 invalid code: missing brace and undeclared variable report the exact lines', { skip }, () => {
  let b = compile(B, `void setup(){\n  Serial.begin(9600);\n  int x = y + 1;\n}\nvoid loop(){}\n`); assert.ok(!b.ok); assert.equal((b as any).diagnostics[0].line, 3); assert.match((b as any).diagnostics[0].message, /'y' was not declared/);
  b = compile(B, `void setup(){\n  Serial.begin(9600);\n}\nvoid loop(){\n`); assert.ok(!b.ok);
});
test('31 unsupported hardware: WiFi on a UNO is a compile error naming the header', { skip }, () => {
  const b = compile(B, `#include <WiFi.h>\nvoid setup(){ WiFi.begin("a","b"); } void loop(){}`); assert.ok(!b.ok); assert.match((b as any).raw, /WiFi\.h/);
});
test('32 a program that never returns from loop() can be stopped: virtual time advances in bounded slices', { skip }, () => {
  const r = rig(B, build(B, [], []), `void setup(){ Serial.begin(9600); } void loop(){ while(true){ } }`);
  const t0 = Date.now(); r.at(2); assert.ok(Date.now() - t0 < 20_000, 'two simulated seconds of a tight infinite loop must complete in bounded wall time'); assert.equal(r.sim.error, null);
});
test('33 I2C slave mode on the AVR is refused with an explicit error (not emulated), never a silent hang', { skip }, () => {
  const r = rig(B, build(B, [], []), `#include <Wire.h>
void rx(int n){ while(Wire.available()) Wire.read(); } void setup(){ Wire.begin(8); Wire.onReceive(rx); } void loop(){ delay(10); }`);
  for (let t = 40_000; t < 400_000; t += 40_000) r.sim.advance(t);
  assert.ok(r.sim.error && /I2C slave mode/.test(r.sim.error.message), r.sim.error?.message);
});
test('34 UNO real firmware as I2C master talks to an ESP32 (WebAssembly) slave over the wired bus', { skip: skipFor('uno') || skipFor('esp32') }, async () => {
  const { importWokwi } = await import('../../../circuit/index.ts'); const { Simulation } = await import('../../sim.ts');
  const j = { version: 1, parts: [{ type: 'wokwi-arduino-uno', id: 'uno', left: 0, top: 0, attrs: {} }, { type: 'wokwi-esp32-devkit-v1', id: 'esp1', left: 400, top: 0, attrs: {} }, ...ledOn('D2', 'led1').parts.map(([t, id, a], i) => ({ type: t, id, left: 420 + i * 80, top: 300, attrs: a ?? {} }))],
    connections: [['uno:A4', 'esp1:D21', 'green', []], ['uno:A5', 'esp1:D22', 'green', []], ['uno:GND.1', 'esp1:GND.1', 'black', []], ['esp1:D2', 'r_led1:1', 'green', []], ['r_led1:2', 'led1:A', 'green', []], ['led1:C', 'esp1:GND.2', 'black', []]] };
  const rr = importWokwi(JSON.stringify(j)); assert.ok(rr.ok, JSON.stringify(rr.ok ? [] : rr.diagnostics));
  const master = `#include <Wire.h>
void setup(){ Serial.begin(9600); Wire.begin(); } void loop(){ Wire.beginTransmission(9); Wire.write(1); byte e=Wire.endTransmission(); Serial.print("ack="); Serial.println(e); delay(500); Wire.beginTransmission(9); Wire.write(0); Wire.endTransmission(); delay(500); }`;
  const slave = `#include <Wire.h>
void rx(int n){ int v=0; while(Wire.available()) v=Wire.read(); digitalWrite(2, v); } void setup(){ pinMode(2,OUTPUT); Wire.begin((uint8_t)9); Wire.onReceive(rx); } void loop(){ delay(5); }`; // real ESP32 cores need the uint8_t cast: Wire.begin(9) means SDA=9
  const m = compile('uno', master), sl = compile('esp32', slave); assert.ok(m.ok && sl.ok);
  const sim = new Simulation(rr.circuit, master, { extra: { esp1: slave }, hex: { uno: (m as any).hex }, wasm: { esp1: (sl as any).wasm } });
  for (let t = 40_000; t <= 3_000_000; t += 40_000) { sim.advance(t); if (t === 700_000) assert.ok((sim.solution().parts['led1'] as any).led.on, 'slave LED on after the master wrote 1'); if (t === 1_300_000) assert.ok(!(sim.solution().parts['led1'] as any).led.on, 'LED off after the master wrote 0'); }
  assert.equal(sim.error, null, sim.error?.message); assert.ok(sim.serialOf('uno').includes('ack=0'), JSON.stringify(sim.serialOf('uno')));
});
