// Language/library contract tests for the 25CS211 lab-manual sketches (printf, char arrays, Preferences, hardware timers, range-for, math f-variants, Serial input).
// Everything is simulated (source: behavioral). Created by AarushLohit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Interp, checkSketch, ESP32, UNO, type Host, type Board } from '../arduino.ts';

function rig(src: string, board: Board = ESP32, opts: { ana?: Record<number, number>; dig?: Record<number, number>; nvm?: Map<string, unknown> } = {}) {
  let out = ''; const ev: string[] = []; const it: { v: Interp | null } = { v: null };
  const host: Host = {
    pinMode: () => undefined, digitalWrite: (p, v) => { ev.push(`dw ${p} ${v}@${Math.round(it.v!.now)}`); }, digitalRead: (p) => opts.dig?.[p] ?? 0, analogRead: (p) => opts.ana?.[p] ?? 0, analogWrite: () => undefined,
    tone: () => undefined, noTone: () => undefined, servo: () => undefined, print: (s) => { out += s; },
  };
  const i = new Interp(src, host, board, { nvm: opts.nvm }); it.v = i; const g = i.run();
  const runUntil = (us: number) => { let n = 0; while (!i.done && i.now <= us && n++ < 1e6) { i.runDueTimers(us); g.next(); } i.runDueTimers(us); };
  return { i, ev, out: () => out, runUntil };
}

test('Serial.printf: %d %u %lu %ld %x %X %02X %c %s %% and float precision', () => {
  const r = rig(`void setup(){ Serial.printf("a=%d b=%u c=%lu d=%ld e=%x f=%X g=%02X h=%c i=%s j=%% k=%.2f l=%6.1f m=%-4d|\\n", -5, 7, 4000000000UL, -3L, 255, 255, 10, 65, "txt", 3.14159, 2.55, 9); } void loop(){ delay(1000); }`);
  r.runUntil(10); assert.equal(r.out(), 'a=-5 b=7 c=4000000000 d=-3 e=ff f=FF g=0A h=A i=txt j=% k=3.14 l=   2.5 m=9   |\n');
});

test('snprintf fills a char array; sizeof(array) is its length; Serial.println prints the C string', () => {
  const r = rig(`void setup(){ char msg[32]; int n = snprintf(msg, sizeof(msg), "{\\"bat\\":%d,\\"up\\":%lu}", 2048, millis() / 1000); Serial.println(msg); Serial.println(n); Serial.println(sizeof(msg)); } void loop(){ delay(1000); }`);
  r.runUntil(10); assert.equal(r.out(), '{"bat":2048,"up":0}\r\n19\r\n32\r\n');
});

test('snprintf truncates to size-1 and always terminates', () => {
  const r = rig(`void setup(){ char b[6]; snprintf(b, sizeof(b), "%s", "abcdefghij"); Serial.println(b); } void loop(){ delay(1000); }`);
  r.runUntil(10); assert.equal(r.out(), 'abcde\r\n');
});

test('IRAM_ATTR, volatile, NULL, const char* strings and &function all compile', () => {
  assert.equal(checkSketch(`const char* SSID = "x"; volatile bool f = false; void IRAM_ATTR isr(){ f = true; } hw_timer_t *t = NULL; void setup(){ attachInterrupt(digitalPinToInterrupt(4), isr, FALLING); } void loop(){}`, ESP32), null);
});

test('range-based for loop over an array', () => {
  const r = rig(`void setup(){ uint8_t p[] = {1, 2, 3, 0}; int s = 0; for (uint8_t x : p) { s = s * 10 + x; } Serial.println(s); } void loop(){ delay(1000); }`);
  r.runUntil(10); assert.equal(r.out(), '1230\r\n');
});

test('math f-variants: sqrtf expf powf fabsf floorf roundf logf', () => {
  const r = rig(`void setup(){ Serial.println(sqrtf(16.0f)); Serial.println(1.0f / (1.0f + expf(-0.0f))); Serial.println(powf(2.0f, 10.0f)); Serial.println(fabsf(-2.5f)); Serial.println(roundf(2.5f)); Serial.println(floorf(2.9f)); } void loop(){ delay(1000); }`);
  r.runUntil(10); assert.equal(r.out(), '4.00\r\n0.50\r\n1024.00\r\n2.50\r\n3.00\r\n2.00\r\n');
});

test('Preferences: values persist across a simulated power cycle through the shared NVM map', () => {
  const nvm = new Map<string, unknown>();
  const src = `Preferences nvm; float e = 0; void setup(){ nvm.begin("cfg", false); e = nvm.getFloat("kwh", 1.5); Serial.printf("boot %.2f\\n", e); nvm.putFloat("kwh", e + 1.0); nvm.putInt("n", 7); Serial.println(nvm.getInt("n", 0)); Serial.println(nvm.isKey("zz") ? 1 : 0); } void loop(){ delay(1000); }`;
  const a = rig(src, ESP32, { nvm }); a.runUntil(10); assert.equal(a.out(), 'boot 1.50\n7\r\n0\r\n');
  const b = rig(src, ESP32, { nvm }); b.runUntil(10); assert.equal(b.out(), 'boot 2.50\n7\r\n0\r\n', 'second boot reads what the first saved');
  assert.equal(nvm.has('cfg/kwh'), true);
});

test('ESP32 hardware timer (core 3.x API): ISR fires at the programmed period while loop() is busy-waiting', () => {
  const r = rig(`hw_timer_t *tm = NULL; volatile int ticks = 0; int seen = 0;
    void IRAM_ATTR onT(){ ticks++; }
    void setup(){ tm = timerBegin(1000000); timerAttachInterrupt(tm, &onT); timerAlarm(tm, 1000000, true, 0); }
    void loop(){ if (ticks != seen) { seen = ticks; Serial.printf("t=%lu ticks=%d\\n", millis() / 100, ticks); } }`);
  r.runUntil(3_500_000); assert.equal(r.out(), 't=10 ticks=1\nt=20 ticks=2\nt=30 ticks=3\n');
});

test('ESP32 hardware timer (core 2.x API): timerBegin(num,div,up) + timerAlarmWrite + timerAlarmEnable', () => {
  const r = rig(`hw_timer_t *tm = NULL; volatile int n = 0; void IRAM_ATTR f(){ n++; }
    void setup(){ tm = timerBegin(0, 80, true); timerAttachInterrupt(tm, &f, true); timerAlarmWrite(tm, 500000, true); timerAlarmEnable(tm); }
    void loop(){ delay(1); }`);
  r.runUntil(2_100_000); assert.equal(r.i.timers.length, 1); assert.equal(r.out(), ''); const cell = r.i.peek('n'); assert.equal(cell, 4);
});

test('one-shot timer fires once', () => {
  const r = rig(`hw_timer_t *tm = NULL; volatile int n = 0; void IRAM_ATTR f(){ n++; } void setup(){ tm = timerBegin(1000000); timerAttachInterrupt(tm, &f); timerAlarm(tm, 100000, false, 0); } void loop(){ delay(1); }`);
  r.runUntil(2_000_000); assert.equal(r.i.peek('n'), 1);
});

test('Serial input: available, read, parseInt (with its 1 s timeout when no terminator follows), readStringUntil', () => {
  const r = rig(`void setup(){ Serial.begin(115200); } void loop(){ if (Serial.available()) { int v = Serial.parseInt(); Serial.printf("got %d at %lu\\n", v, millis()); } delay(10); }`);
  r.runUntil(100_000); r.i.serialIn('3'); r.runUntil(1_300_000);
  assert.match(r.out(), /^got 3 at 1\d\d\d\n$/, 'parseInt waited the 1000 ms Serial timeout for a terminator, like real hardware');
  const r2 = rig(`void setup(){ Serial.begin(115200); } void loop(){ if (Serial.available()) { String s = Serial.readStringUntil('\\n'); Serial.println(s.length()); } delay(10); }`);
  r2.runUntil(50_000); r2.i.serialIn('hello\n'); r2.runUntil(200_000); assert.equal(r2.out(), '5\r\n');
});

test('unknown library calls are compile errors, not silently ignored', () => {
  const e = checkSketch(`void setup(){ nonexistentFn(1); } void loop(){}`, ESP32); assert.ok(e); assert.match(e!.message, /not declared/);
  const e2 = checkSketch(`void setup(){} void loop(){ Wire.begin() }`, ESP32); assert.ok(e2);
});

test('UNO: Wire / slave sketch from the manual compiles on UNO', () => {
  assert.equal(checkSketch(`#include <Wire.h>\nvoid receiveEvent(int bytes) { if (Wire.available()) { uint8_t state = Wire.read(); digitalWrite(8, state & 0x01); digitalWrite(9, (state >> 1) & 0x01); } }\nvoid setup() { pinMode(8, OUTPUT); pinMode(9, OUTPUT); Wire.begin(0x08); Wire.onReceive(receiveEvent); }\nvoid loop() {}`, UNO), null);
});
