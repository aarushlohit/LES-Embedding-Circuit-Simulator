// Circuit <-> code integration proof, run on BOTH boards with the same scenario code (real avr-gcc on the ATmega328P emulator;
// real clang -> WebAssembly for ESP32). Every expectation is derived from physics / arithmetic stated in the test, never from a
// lab id or a sketch pattern. Protocol: run the original circuit; change the output pin in SOURCE and see the old component stop;
// rewire LIVE (Simulation.setCircuit, as the GUI does) and see operation resume; change timing and see the frequency follow;
// change a sensor and see the program respond; disconnect parts and see the consequence; talk to the sketch over serial.
// Created by AarushLohit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { build, rig, ledOn, merge, near, skipFor, type Board, type PartSpec } from './kit.ts';

type Pins = { a: string; b: string; pot: string; potSk: string; potMax: number; btn: string };
const PINS: Record<Board, Pins> = {
  uno: { a: '8', b: '9', pot: 'A0', potSk: 'A0', potMax: 1023, btn: '2' },
  esp32: { a: 'D4', b: 'D5', pot: 'D34', potSk: '34', potMax: 4095, btn: 'D13' },
};
const num = (p: string) => p.replace(/^D/, '');
type Rg = ReturnType<typeof rig>;
const led = (pin: string, id = 'led1', withWire = true) => { const c = ledOn(pin, id); return withWire ? c : { parts: c.parts, wires: c.wires.filter((w) => !w.includes(`B.${pin}`)) }; };
const pot = (pin: string): { parts: PartSpec[]; wires: [string, string][] } => ({ parts: [['wokwi-potentiometer', 'pot1']], wires: [['pot1:VCC', 'B.VCC'], ['pot1:GND', 'B.GND'], ['pot1:SIG', `B.${pin}`]] });
const btn = (pin: string, withWire = true): { parts: PartSpec[]; wires: [string, string][] } => ({ parts: [['wokwi-pushbutton', 'btn1']], wires: [...(withWire ? [[`btn1:1.l`, `B.${pin}`] as [string, string]] : []), ['btn1:2.l', 'B.GND']] });
/** Sample the LED every 20 ms across [t0, t1] of simulated time (advance in small steps) and report what it did. */
function watch(r: Rg, id: string, t0: number, t1: number) {
  let onSamples = 0, n = 0, trans = 0, prev: boolean | null = null;
  for (let t = t0; t <= t1 + 1e-9; t += 0.02) { r.at(t); const on = r.led(id).on; n++; if (on) onSamples++; if (prev !== null && on !== prev) trans++; prev = on; }
  return { onSamples, n, trans };
}

for (const board of ['uno', 'esp32'] as Board[]) {
  const skip = skipFor(board); const P = PINS[board]; const T = (s: string) => `${board}: ${s}`;
  const blink = (pin: string, ms: number) => `void setup(){ pinMode(${num(pin)}, OUTPUT); } void loop(){ digitalWrite(${num(pin)}, HIGH); delay(${ms}); digitalWrite(${num(pin)}, LOW); delay(${ms}); }`;

  test(T('1-5 original circuit works; moving the output pin in SOURCE stops the LED; live rewire and re-attach restore it'), { skip }, () => {
    const wired = (pin: string, w = true) => { const c = led(pin, 'led1', w); return build(board, c.parts, c.wires); };
    const orig = rig(board, wired(P.a), blink(P.a, 100)); const w0 = watch(orig, 'led1', 0.1, 1.1);
    assert.ok(w0.trans >= 4 && w0.onSamples > 10 && w0.onSamples < w0.n - 10, `original circuit must blink: ${JSON.stringify(w0)}`);
    // change the output pin in the source only: the LED on pin A must now stay dark while pin B toggles
    const moved = rig(board, wired(P.a), blink(P.b, 100)); const w1 = watch(moved, 'led1', 0.1, 1.1);
    assert.equal(w1.onSamples, 0, `LED on ${P.a} must not respond to a sketch driving ${P.b}`); assert.ok(moved.edges(P.b).length >= 4, 'the sketch really is toggling the new pin');
    // live rewire to the new pin (what the GUI does while running): the same running firmware now lights the LED
    moved.sim.setCircuit(wired(P.b)); const w2 = watch(moved, 'led1', 1.2, 2.2); assert.ok(w2.trans >= 4, `rewired LED must blink: ${JSON.stringify(w2)}`);
    // cut the wire to the pin: LED dark although the pin keeps toggling
    const eBefore = moved.edges(P.b).length; moved.sim.setCircuit(wired(P.b, false)); const w3 = watch(moved, 'led1', 2.3, 3.3);
    assert.equal(w3.onSamples, 0, `disconnected LED must be dark: ${JSON.stringify(w3)}`); assert.ok(moved.edges(P.b).length > eBefore, 'firmware keeps running after the wire is cut');
    // reconnect: operation resumes
    moved.sim.setCircuit(wired(P.b)); const w4 = watch(moved, 'led1', 3.4, 4.4); assert.ok(w4.trans >= 4, `reconnected LED must blink again: ${JSON.stringify(w4)}`);
  });

  test(T('6 timing in source sets the measured edge frequency (T = 2 x delay)'), { skip }, () => {
    for (const ms of [200, 100, 40]) {
      const c = led(P.a); const r = rig(board, build(board, c.parts, c.wires), blink(P.a, ms)); r.at(2.4); const e = r.edges(P.a);
      assert.ok(e.length >= 3, `edges at ${ms} ms: ${e.length}`); const periods = e.slice(1).map((t, i) => t - e[i]); const mean = periods.reduce((a, b) => a + b, 0) / periods.length;
      near(mean, 2 * ms / 1000, 2 * ms / 1000 * 0.03, `period for delay(${ms})`);
    }
  });

  test(T('7 sensor input: the printed ADC value tracks the pot as fraction x full scale, and a threshold drives the LED'), { skip }, () => {
    const c = merge(led(P.a), pot(P.pot)); const r = rig(board, build(board, c.parts, c.wires),
      `void setup(){ Serial.begin(9600); pinMode(${num(P.a)}, OUTPUT); } void loop(){ int v = analogRead(${P.potSk}); Serial.println(v); digitalWrite(${num(P.a)}, v > ${Math.round(P.potMax / 2)}); delay(50); }`);
    let t = 0;
    for (const f of [0, 0.25, 0.5, 0.75, 1]) {
      r.sim.setValue('pot1', Math.round(f * 1023)); t += 0.5; r.at(t);   // the pot control is always a 0..1023 knob
      const last = Number(r.serial().filter((l) => /^\d+$/.test(l.trim())).pop()); near(last, f * P.potMax, P.potMax * 0.03, `reading at ${f}`);
      if (f <= 0.25) assert.ok(!r.led('led1').on, `LED must be off at ${f}`); if (f >= 0.75) assert.ok(r.led('led1').on, `LED must be on at ${f}`);
    }
  });

  test(T('8 disconnecting the pot signal wire changes what the program reads (floating, not the old value)'), { skip }, () => {
    const c = merge(led(P.a), pot(P.pot)); const full = build(board, c.parts, c.wires); const cut = build(board, c.parts, c.wires.filter((w) => !w.includes(`pot1:SIG`)));
    const r = rig(board, full, `void setup(){ Serial.begin(9600); } void loop(){ Serial.println(analogRead(${P.potSk})); delay(50); }`);
    r.sim.setValue('pot1', 1023); r.at(0.6); const high = Number(r.serial().filter((l) => /^\d+$/.test(l.trim())).pop()); assert.ok(high > P.potMax * 0.95, `wired pot at full scale reads ${high}`);
    r.sim.setCircuit(cut); r.at(1.6); const after = Number(r.serial().filter((l) => /^\d+$/.test(l.trim())).pop());
    assert.ok(after < P.potMax * 0.8, `after cutting SIG the pin must no longer read the knob (got ${after})`);
  });

  test(T('9 bidirectional: serial commands drive the pin; a button press is reported; a cut button wire is not'), { skip }, () => {
    const mk = (w: boolean) => { const c = merge(led(P.a), btn(P.btn, w)); return build(board, c.parts, c.wires); };
    const r = rig(board, mk(true), `int last = HIGH; void setup(){ Serial.begin(9600); pinMode(${num(P.a)}, OUTPUT); pinMode(${num(P.btn)}, INPUT_PULLUP); }
void loop(){ while (Serial.available()) { char c = Serial.read(); if (c=='H'){ digitalWrite(${num(P.a)}, HIGH); Serial.println("ack H"); } if (c=='L'){ digitalWrite(${num(P.a)}, LOW); Serial.println("ack L"); } }
  int s = digitalRead(${num(P.btn)}); if (s != last){ last = s; Serial.println(s==LOW ? "PRESSED" : "RELEASED"); } delay(5); }`);
    r.at(0.3); assert.ok(!r.led('led1').on);
    r.sim.serialIn('H'); r.at(0.6); assert.ok(r.led('led1').on, 'serial H must light the LED'); assert.ok(r.serial().some((l) => l.includes('ack H')));
    r.sim.serialIn('L'); r.at(0.9); assert.ok(!r.led('led1').on, 'serial L must clear it'); assert.ok(r.serial().some((l) => l.includes('ack L')));
    r.sim.setPressed('btn1', true); r.at(1.2); r.sim.setPressed('btn1', false); r.at(1.5); assert.ok(r.serial().some((l) => l.includes('PRESSED')) && r.serial().some((l) => l.includes('RELEASED')));
    const n = r.serial().filter((l) => l.includes('PRESSED')).length;
    r.sim.setCircuit(mk(false)); r.sim.setPressed('btn1', true); r.at(1.8); r.sim.setPressed('btn1', false); r.at(2.1);
    assert.equal(r.serial().filter((l) => l.includes('PRESSED')).length, n, 'a button whose wire is cut must not reach the pin');
  });
}
