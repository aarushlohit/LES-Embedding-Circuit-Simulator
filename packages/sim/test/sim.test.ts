// Simulation contract tests: the sketch drives the pins, the WIRED circuit decides what happens. Created by AarushLohit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importWokwi, type Circuit } from '../../circuit/index.ts';
import { Simulation } from '../sim.ts';
import { solve, emptyDrive, type Drive } from '../world.ts';

const P = (type: string, id: string, left = 0, top = 0, attrs: Record<string, string | number> = {}) => ({ type, id, top, left, attrs });
const mk = (parts: unknown[], conns: [string, string][]): Circuit => {
  const r = importWokwi(JSON.stringify({ version: 1, parts, connections: conns.map(([a, b]) => [a, b, 'green', []]) })); assert.ok(r.ok, JSON.stringify(r.diagnostics)); return r.circuit;
};
const UNO = P('wokwi-arduino-uno', 'uno');
const blink = `void setup(){ pinMode(13, OUTPUT);} void loop(){ digitalWrite(13,HIGH); delay(500); digitalWrite(13,LOW); delay(500);}`;
const ledCircuit = (r = '220') => mk([UNO, P('wokwi-led', 'led1', 250), P('wokwi-resistor', 'r1', 180, 0, { value: r })], [['uno:13', 'r1:1'], ['r1:2', 'led1:A'], ['led1:C', 'uno:GND.1']]);
const near = (a: number, b: number, tol: number, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m} ${a} not within ${tol} of ${b}`);

test('wired LED blinks with sketch, current ≈ (5-1.9)/(220+25+5)', () => {
  const s = new Simulation(ledCircuit(), blink);
  s.advance(100_000); const on = s.solution().parts.led1.led!; assert.ok(on.on); near(on.mA, 12.4, 0.6, 'mA');
  s.advance(700_000); assert.equal(s.solution().parts.led1.led!.on, false);
  s.advance(1_100_000); assert.equal(s.solution().parts.led1.led!.on, true);
});

test('UNWIRED / miswired circuits do nothing (no fake lighting)', () => {
  const noWire = mk([UNO, P('wokwi-led', 'led1', 250)], []); const a = new Simulation(noWire, blink); a.advance(100_000); assert.equal(a.solution().parts.led1.led!.on, false);
  const noGnd = mk([UNO, P('wokwi-led', 'led1', 250), P('wokwi-resistor', 'r1', 180, 0, { value: '220' })], [['uno:13', 'r1:1'], ['r1:2', 'led1:A']]);
  const b = new Simulation(noGnd, blink); b.advance(100_000); assert.equal(b.solution().parts.led1.led!.on, false);
  const reversed = mk([UNO, P('wokwi-led', 'led1', 250), P('wokwi-resistor', 'r1', 180, 0, { value: '220' })], [['uno:13', 'r1:1'], ['r1:2', 'led1:C'], ['led1:A', 'uno:GND.1']]);
  const c = new Simulation(reversed, blink); c.advance(100_000); assert.equal(c.solution().parts.led1.led!.on, false, 'reverse-biased LED stays dark');
  const wrongPin = mk([UNO, P('wokwi-led', 'led1', 250), P('wokwi-resistor', 'r1', 180, 0, { value: '220' })], [['uno:12', 'r1:1'], ['r1:2', 'led1:A'], ['led1:C', 'uno:GND.1']]);
  const d = new Simulation(wrongPin, blink); d.advance(100_000); assert.equal(d.solution().parts.led1.led!.on, false, 'sketch drives 13, LED is on 12');
});

test('no resistor → overcurrent warning; small resistor warns, 220 does not', () => {
  const direct = mk([UNO, P('wokwi-led', 'led1', 250)], [['uno:13', 'led1:A'], ['led1:C', 'uno:GND.1']]);
  const s = new Simulation(direct, blink); s.advance(100_000); assert.ok(s.solution().parts.led1.led!.mA > 80); assert.ok(s.solution().warnings.some((w) => /led1.*series resistor/.test(w)), s.solution().warnings.join('|'));
  const ok = new Simulation(ledCircuit(), blink); ok.advance(100_000); assert.deepEqual(ok.solution().warnings, []);
});

test('button + pull-up: pressed reads LOW and lights LED; released reads HIGH', () => {
  const c = mk([UNO, P('wokwi-pushbutton', 'btn', 0, 200), P('wokwi-led', 'led1', 250), P('wokwi-resistor', 'r1', 180, 0, { value: '220' })],
    [['uno:2', 'btn:1.l'], ['btn:2.l', 'uno:GND.2'], ['uno:8', 'r1:1'], ['r1:2', 'led1:A'], ['led1:C', 'uno:GND.1']]);
  const s = new Simulation(c, `void setup(){ pinMode(2, INPUT_PULLUP); pinMode(8, OUTPUT);} void loop(){ digitalWrite(8, digitalRead(2)==LOW); delay(5);}`);
  s.advance(50_000); assert.equal(s.solution().parts.led1.led!.on, false);
  s.setPressed('btn', true); s.advance(100_000); assert.equal(s.solution().parts.led1.led!.on, true);
  s.setPressed('btn', false); s.advance(150_000); assert.equal(s.solution().parts.led1.led!.on, false);
});

test('potentiometer wiper → analogRead → Serial and PWM-dimmed LED', () => {
  const c = mk([UNO, P('wokwi-potentiometer', 'pot', 0, 200, { value: '0' }), P('wokwi-led', 'led1', 250), P('wokwi-resistor', 'r1', 180, 0, { value: '220' })],
    [['pot:VCC', 'uno:5V'], ['pot:GND', 'uno:GND.2'], ['pot:SIG', 'uno:A0'], ['uno:9', 'r1:1'], ['r1:2', 'led1:A'], ['led1:C', 'uno:GND.1']]);
  const s = new Simulation(c, `void setup(){ Serial.begin(9600); pinMode(9,OUTPUT);} void loop(){ int v = analogRead(A0); analogWrite(9, map(v,0,1023,0,255)); Serial.println(v); delay(20);}`);
  s.setValue('pot', 512); s.advance(60_000); const last = s.serial.trim().split('\n').pop()!.trim(); near(Number(last), 512, 3, 'adc');
  s.setValue('pot', 1023); s.advance(200_000); near(Number(s.serial.trim().split('\n').pop()!), 1023, 3, 'adc full');
  const full = s.solution().parts.led1.led!; assert.ok(full.on && full.brightness > 0.2);
  s.setValue('pot', 100); s.advance(400_000); assert.ok(s.solution().parts.led1.led!.mA < full.mA, 'dimmer at lower pot');
});

test('servo follows Servo.write only when powered and wired', () => {
  const c = mk([UNO, P('wokwi-servo', 'sv', 0, 200)], [['sv:PWM', 'uno:9'], ['sv:V+', 'uno:5V'], ['sv:GND', 'uno:GND.2']]);
  const src = `#include <Servo.h>\nServo s; void setup(){ s.attach(9); } void loop(){ s.write(30); delay(100); s.write(150); delay(100); }`;
  const sim = new Simulation(c, src); sim.advance(50_000); assert.deepEqual(sim.solution().parts.sv.servo, { angle: 30, powered: true, commanded: 30 });
  sim.advance(150_000); assert.equal(sim.solution().parts.sv.servo!.angle, 150);
  const unpowered = mk([UNO, P('wokwi-servo', 'sv', 0, 200)], [['sv:PWM', 'uno:9'], ['sv:GND', 'uno:GND.2']]); const u = new Simulation(unpowered, src); u.advance(50_000); assert.equal(u.solution().parts.sv.servo!.powered, false);
});

test('motor via NPN transistor spins; direct from a GPIO pin is weak and flagged-free', () => {
  const c = mk([UNO, P('les-npn', 'q1', 0, 200), P('les-dc-motor', 'm1', 200, 200), P('wokwi-resistor', 'rb', 100, 200, { value: '1k' })],
    [['uno:5', 'rb:1'], ['rb:2', 'q1:B'], ['q1:E', 'uno:GND.2'], ['m1:1', 'uno:5V'], ['m1:2', 'q1:C']]);
  const s = new Simulation(c, `void setup(){ pinMode(5,OUTPUT);} void loop(){ digitalWrite(5,HIGH); delay(200); digitalWrite(5,LOW); delay(200);}`);
  s.advance(100_000); assert.ok(s.solution().parts.m1.motor!.speed > 0.7, `speed ${s.solution().parts.m1.motor!.speed}`);
  s.advance(300_000); assert.equal(s.solution().parts.m1.motor!.speed, 0);
  const direct = mk([UNO, P('les-dc-motor', 'm1', 200, 200)], [['m1:1', 'uno:5'], ['m1:2', 'uno:GND.2']]);
  const d = new Simulation(direct, `void setup(){ pinMode(5,OUTPUT); digitalWrite(5,HIGH);} void loop(){ delay(10);}`); d.advance(10_000); assert.ok(d.solution().parts.m1.motor!.speed < 0.7);
});

test('buzzer: tone() frequency reaches the wired buzzer; shorted 5V→GND is reported', () => {
  const c = mk([UNO, P('wokwi-buzzer', 'bz', 0, 200)], [['bz:1', 'uno:8'], ['bz:2', 'uno:GND.2']]);
  const s = new Simulation(c, `void setup(){ tone(8, 880); } void loop(){ delay(10);}`); s.advance(5_000); assert.deepEqual(s.solution().parts.bz.buzzer, { on: true, hz: 880 });
  const bad = mk([UNO], [['uno:5V', 'uno:GND.1']]); const b = new Simulation(bad, `void setup(){} void loop(){}`); b.advance(1000); assert.ok(b.solution().warnings.some((w) => /short/i.test(w)), b.solution().warnings.join('|'));
});

test('ESP32: GPIO2 LED and 12-bit ADC; unknown GPIO is an error, missing board is an error', () => {
  const c = mk([P('wokwi-esp32-devkit-v1', 'esp1'), P('wokwi-led', 'led1', 250), P('wokwi-resistor', 'r1', 180, 0, { value: '150' }), P('wokwi-potentiometer', 'pot', 0, 200, { value: '0' })],
    [['esp1:D2', 'r1:1'], ['r1:2', 'led1:A'], ['led1:C', 'esp1:GND.1'], ['pot:VCC', 'esp1:3V3'], ['pot:GND', 'esp1:GND.2'], ['pot:SIG', 'esp1:D34']]);
  const s = new Simulation(c, `void setup(){ pinMode(2,OUTPUT); Serial.begin(115200);} void loop(){ digitalWrite(2, analogRead(34) > 2048); Serial.println(analogRead(34)); delay(10);}`);
  s.setValue('pot', 1023); s.advance(50_000); assert.equal(s.solution().parts.led1.led!.on, true); near(Number(s.serial.trim().split('\n').pop()), 4095, 5);
  s.setValue('pot', 100); s.advance(100_000); assert.equal(s.solution().parts.led1.led!.on, false);
  assert.throws(() => new Simulation(mk([], []), blink), /No microcontroller/);
  const bad = new Simulation(c, `void setup(){ pinMode(99, OUTPUT);} void loop(){}`); bad.advance(1000); assert.match(bad.error!.message, /GPIO 99/);
});

test('solver is pure and deterministic', () => {
  const c = ledCircuit(); const d: Record<string, Drive> = { 'uno:13': { ...emptyDrive(), mode: 'out', level: 1 } }; const ctl = { pressed: new Set<string>(), values: {} };
  const a = solve(c, d, ctl), b = solve(c, d, ctl); assert.deepEqual(a.parts, b.parts); assert.ok(a.iterations < 10);
});

test('manual intensity overrides: LED % and RGB channels are labelled manual; blank follows the circuit', () => {
  const idle = mk([UNO, P('wokwi-led', 'd1', 200, 100), P('wokwi-rgb-led', 'r1', 200, 200)], []);
  const base = new Simulation(idle, `void setup(){} void loop(){ delay(10);}`).solution().parts;
  assert.equal(base.d1.led!.manual, undefined); assert.equal(base.r1.rgb!.manual, undefined);
  const set = mk([UNO, P('wokwi-led', 'd1', 200, 100, { brightnessOverride: '40' }), P('wokwi-rgb-led', 'r1', 200, 200, { rOverride: '100', bOverride: '25' })], []);
  const p = new Simulation(set, `void setup(){} void loop(){ delay(10);}`).solution().parts;
  assert.deepEqual([p.d1.led!.on, p.d1.led!.brightness, p.d1.led!.manual], [true, 0.4, true]);
  assert.deepEqual([p.r1.rgb!.r, p.r1.rgb!.g, p.r1.rgb!.b, p.r1.rgb!.manual], [1, 0, 0.25, true]);
});
