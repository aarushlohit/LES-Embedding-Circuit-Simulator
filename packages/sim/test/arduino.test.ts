// Interpreter contract tests. Created by AarushLohit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Interp, checkSketch, SketchError, UNO, ESP32, type Host, type Board } from '../arduino.ts';

type Ev = { t: number; what: string };
function rig(src: string, board: Board = UNO, inputs: { dig?: Record<number, number>; ana?: Record<number, number> } = {}) {
  const ev: Ev[] = []; let out = ''; const it: { v: Interp | null } = { v: null };
  const host: Host = {
    pinMode: (p, m) => ev.push({ t: it.v!.now, what: `mode ${p} ${m}` }), digitalWrite: (p, v) => ev.push({ t: it.v!.now, what: `dw ${p} ${v}` }),
    digitalRead: (p) => inputs.dig?.[p] ?? 0, analogRead: (p) => inputs.ana?.[p] ?? 0, analogWrite: (p, d) => ev.push({ t: it.v!.now, what: `aw ${p} ${Math.round(d)}` }),
    tone: (p, f) => ev.push({ t: it.v!.now, what: `tone ${p} ${f}` }), noTone: (p) => ev.push({ t: it.v!.now, what: `notone ${p}` }),
    servo: (p, a) => ev.push({ t: it.v!.now, what: `servo ${p} ${Math.round(a)}` }), print: (s) => { out += s; },
  };
  const i = new Interp(src, host, board); it.v = i; const g = i.run();
  const runUntil = (us: number) => { let n = 0; while (!i.done && i.now <= us && n++ < 1e6) g.next(); };
  return { i, ev, out: () => out, runUntil };
}

test('blink: toggles pin 13 every 1000 ms of virtual time', () => {
  const r = rig(`void setup(){ pinMode(13, OUTPUT); } void loop(){ digitalWrite(13, HIGH); delay(1000); digitalWrite(13, LOW); delay(1000); }`);
  r.runUntil(4_500_000);
  const w = r.ev.filter((e) => e.what.startsWith('dw'));
  assert.deepEqual(w.map((e) => e.what), ['dw 13 1', 'dw 13 0', 'dw 13 1', 'dw 13 0', 'dw 13 1']);
  for (let k = 1; k < w.length; k++) assert.ok(Math.abs(w[k].t - w[k - 1].t - 1_000_000) < 200, `spacing ${w[k].t - w[k - 1].t}`);
});

test('integer vs float division, int16 wrap on UNO, int32 on ESP32', () => {
  const src = `int a = 7/2; float b = 7/2.0; int c = 32767; void setup(){ c = c + 1; Serial.println(a); Serial.println(b); Serial.println(c); } void loop(){ delay(1000); }`;
  const u = rig(src); u.runUntil(10); assert.equal(u.out(), '3\r\n3.50\r\n-32768\r\n');
  const e = rig(src, ESP32); e.runUntil(10); assert.equal(e.out(), '3\r\n3.50\r\n32768\r\n');
});

test('control flow: for/while/do/switch/ternary/break/continue/user functions/recursion/arrays', () => {
  const r = rig(`
    int sq(int x){ return x*x; }
    int fib(int n){ if(n<2) return n; return fib(n-1)+fib(n-2); }
    int arr[4] = {1,2,3,4};
    void setup(){
      int s=0; for(int i=0;i<10;i++){ if(i==3) continue; if(i==7) break; s+=i; }
      Serial.println(s);
      int k=0; while(k<5){ k+=2; } Serial.println(k);
      do { k--; } while(k>3); Serial.println(k);
      switch(k){ case 3: Serial.println("three"); break; case 4: Serial.println("four"); break; default: Serial.println("other"); }
      Serial.println(sq(9)); Serial.println(fib(10)); Serial.println(arr[2] + arr[3]);
      Serial.println(k > 2 ? "big" : "small");
      Serial.println(map(512, 0, 1023, 0, 255)); Serial.println(constrain(300, 0, 255));
    }
    void loop(){ delay(1000); }`);
  r.runUntil(500_000);
  assert.equal(r.out(), '18\r\n6\r\n3\r\nthree\r\n81\r\n55\r\n7\r\nbig\r\n127\r\n255\r\n');
});

test('digitalRead/analogRead come from the host; button-controlled output', () => {
  const r = rig(`const int BTN=2; const int LED=8; void setup(){ pinMode(BTN, INPUT_PULLUP); pinMode(LED, OUTPUT); } void loop(){ if(digitalRead(BTN)==LOW) digitalWrite(LED,HIGH); else digitalWrite(LED,LOW); delay(10); }`, UNO, { dig: { 2: 0 } });
  r.runUntil(100_000); assert.ok(r.ev.some((e) => e.what === 'dw 8 1')); assert.ok(r.ev.some((e) => e.what === 'mode 2 pullup'));
  const r2 = rig(`void setup(){ Serial.begin(9600); } void loop(){ int v = analogRead(A0); Serial.println(v); delay(100); }`, UNO, { ana: { 14: 512 } });
  r2.runUntil(150_000); assert.match(r2.out(), /^512\r\n512\r\n/);
});

test('analogWrite, tone, Servo, ledc', () => {
  const r = rig(`#include <Servo.h>\nServo s; void setup(){ s.attach(9); s.write(90); analogWrite(5, 128); tone(8, 440); } void loop(){ s.write(180); delay(500); }`);
  r.runUntil(10); assert.deepEqual(r.ev.map((e) => e.what), ['servo 9 90', 'aw 5 128', 'tone 8 440', 'servo 9 180']);
  const e = rig(`void setup(){ ledcSetup(0, 5000, 8); ledcAttachPin(25, 0); ledcWrite(0, 191); } void loop(){ delay(10); }`, ESP32);
  e.runUntil(10); assert.ok(e.ev.some((x) => x.what === 'aw 25 191'));
});

test('#define, hex/binary literals, char printing, String concat, millis', () => {
  const r = rig(`#define LED 13\n#define N 3\nvoid setup(){ pinMode(LED,OUTPUT); Serial.println(0xFF); Serial.println(0b101); Serial.println('A'); String s = "n="; s += N; Serial.println(s + "!"); delay(250); Serial.println(millis()); } void loop(){ delay(1000); }`);
  r.runUntil(300_000); assert.ok(r.ev.some((e) => e.what === 'mode 13 out'));
  assert.match(r.out(), /^255\r\n5\r\nA\r\nn=3!\r\n25\d\r\n/);
});

test('compile errors carry line numbers', () => {
  assert.match(checkSketch('void setup(){ pinMode(13, OUTPUT) }\nvoid loop(){}')!.message, /^line 1: expected ';'/);
  assert.match(checkSketch('void setup(){}\nvoid loop(){ foo(1); }')!.message, /^line 2: 'foo' was not declared/);
  assert.match(checkSketch('void loop(){}')!.message, /setup/);
  assert.match(checkSketch('void setup(){ int x = ; }\nvoid loop(){}')!.message, /expected primary-expression/);
  assert.equal(checkSketch('void setup(){}\nvoid loop(){}'), null);
});

test('runtime errors stop the sketch with a line number, no hang on busy loops', () => {
  const r = rig(`void setup(){ int z = 0; int y = 5 / z; } void loop(){}`); r.runUntil(100); assert.ok(r.i.error instanceof SketchError); assert.match(r.i.error!.message, /division by zero/);
  const b = rig(`void setup(){} void loop(){ while(true){ } }`); b.runUntil(5_000); assert.ok(b.i.now > 5_000, 'virtual time advances in an empty busy loop'); assert.equal(b.i.error, null);
  const u = rig(`void setup(){ Serial.println(undefinedVar); } void loop(){}`); u.runUntil(100); assert.match(u.i.error!.message, /undefinedVar.*not declared/);
});

test('attachInterrupt registers a named handler; bad handlers are compile-time/attach errors', () => {
  const r = rig(`volatile int n = 0; void isr(){ n++; } void setup(){ attachInterrupt(digitalPinToInterrupt(2), isr, FALLING); } void loop(){ delay(10); }`);
  r.runUntil(1000); assert.deepEqual([...r.i.isrs.entries()], [[2, { fn: 'isr', mode: 2 }]]);
  const bad = rig(`void setup(){ attachInterrupt(2, nothere, RISING); } void loop(){}`); bad.runUntil(1000); assert.match(bad.i.error!.message, /handler must be the name/);
});
