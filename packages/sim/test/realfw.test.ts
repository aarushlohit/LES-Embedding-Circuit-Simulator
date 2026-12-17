// Real firmware path (UNO): sketches the interpreter REJECTS are compiled by the real avr-gcc (via arduino-cli) and run on the
// AVR emulator wired into the same circuit. Needs arduino-cli + the arduino:avr core; reported as skipped (never passed) without them.
// Created by AarushLohit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importWokwi } from '../../circuit/index.ts';
import { Simulation } from '../sim.ts';
import { checkSketch, UNO } from '../arduino.ts';
import { exampleById } from '../../../apps/desktop/src/examples.ts';

const have = spawnSync('arduino-cli', ['version']).status === 0;
const skip = have ? false : 'arduino-cli not found (source tools/les-dev-env.sh)';
function compile(src: string): string {
  const d = mkdtempSync(join(tmpdir(), 'les-avr-')); mkdirSync(join(d, 'sk')); writeFileSync(join(d, 'sk', 'sk.ino'), src);
  execFileSync('arduino-cli', ['compile', '-b', 'arduino:avr:uno', '--build-path', join(d, 'b'), join(d, 'sk')], { encoding: 'utf8', stdio: 'pipe' });
  return readFileSync(join(d, 'b', 'sk.ino.hex'), 'utf8');
}
function circuitOf(id: string) { const ex = exampleById(id); const r = importWokwi(JSON.stringify(ex.circuit)); assert.ok(r.ok); return r.circuit; }
const run = (sim: Simulation, toUs: number, step = 40_000) => { for (let t = step; t < toUs; t += step) sim.advance(t); sim.advance(toUs); };
const id = (c: ReturnType<typeof circuitOf>) => c.components.find((x) => x.externalType === 'wokwi-arduino-uno')!.id;

const AI_SKETCH = `enum State {IDLE, RUN};
struct Sensor { int pin; float val; };
class Led { public: Led(int p):pin(p){ pinMode(pin,OUTPUT);} void on(){digitalWrite(pin,HIGH);} void off(){digitalWrite(pin,LOW);} private: int pin; };
template<typename T> T mx(T a, T b){ return a>b?a:b; }
Led led(13); Sensor s = {A0, 0}; State st = IDLE; int counter = 0;
void setup(){ Serial.begin(9600); }
void loop(){ led.on(); delay(500); Serial.print("n="); Serial.println(mx(counter, 3) + ++counter); led.off(); delay(500); }`;

test('the interpreter rejects this typical AI sketch (struct, enum, class, template) but avr-gcc compiles it and the real firmware runs', { skip }, () => {
  assert.notEqual(checkSketch(AI_SKETCH, UNO), null, 'premise: the interpreter cannot run it');
  const c = circuitOf('blink'); const hex = compile(AI_SKETCH);
  const sim = new Simulation(c, AI_SKETCH, { hex: { [id(c)]: hex } });
  run(sim, 3_300_000);
  assert.equal(sim.error, null, sim.error?.message);
  assert.match(sim.serial.replace(/\r/g, ''), /^n=4\nn=5\nn=6\n/, `serial: ${JSON.stringify(sim.serial)}`);
  // D13 toggles every 500 ms: edges at 0.0, 0.5, 1.0 ... s from real delay() on real Timer0 millis
  const edges = sim.trace.filter((t) => t.channel.endsWith(':13')).map((t) => [t.tUs / 1e6, t.volts > 2.5 ? 1 : 0] as const);
  const rises = edges.filter((e) => e[1] === 1).map((e) => e[0]); assert.ok(rises.length >= 3, JSON.stringify(edges));
  for (let i = 1; i < rises.length; i++) assert.ok(Math.abs(rises[i] - rises[i - 1] - 1.0) < 0.01, `rise spacing ${rises[i] - rises[i - 1]}`);
  assert.equal(sim.board, 'uno');
});

test('real firmware: a compile error from avr-gcc is a real error, not a silent run', { skip }, () => {
  assert.throws(() => compile('void setup(){ Serial.begin(9600) } void loop(){}'), /error|expected/i);
});

// Parity: the interpreter and the real firmware must agree on what the circuit sees, for every built-in UNO example.
// (lcd: the real LiquidCrystal library's pin traffic is decoded as HD44780 and compared line by line.)
for (const exid of ['blink', 'button', 'dimmer', 'servo', 'traffic', 'buzzer', 'motor', 'interrupt', 'rgb', 'seven', 'lcd']) {
  test(`parity (${exid}): real avr-gcc firmware and the interpreter drive the circuit the same way`, { skip }, () => {
    const ex = exampleById(exid); const c = circuitOf(exid); const uno = id(c);
    const hex = compile(ex.sketch);
    const a = new Simulation(c, ex.sketch); const b = new Simulation(c, ex.sketch, { hex: { [uno]: hex } });
    const btn = c.components.find((x) => x.externalType === 'wokwi-pushbutton')?.id; const pot = c.components.find((x) => x.externalType === 'wokwi-potentiometer')?.id;
    const cmp: string[] = [];
    for (const t of [0.3, 0.7, 1.1, 1.5, 2.1, 2.6, 3.2, 3.8, 4.4]) {
      if (btn && t > 1.0 && t < 3.0) { a.setPressed(btn, true); b.setPressed(btn, true); } else if (btn) { a.setPressed(btn, false); b.setPressed(btn, false); }
      if (pot && t > 2.0) { a.setValue(pot, 900); b.setValue(pot, 900); }
      run(a, t * 1e6); run(b, t * 1e6);
      assert.equal(b.error, null, `${exid}@${t}: ${b.error?.message}`);
      const va = a.solution().v, vb = b.solution().v;
      const pa = a.solution().parts as Record<string, Record<string, unknown>>, pb = b.solution().parts as Record<string, Record<string, unknown>>;
      for (const [pid, sa] of Object.entries(pa)) for (const [f, x] of Object.entries(sa)) { const y = pb[pid]?.[f]; if (typeof x === 'number' && typeof y === 'number' && Math.abs(x - y) > Math.max(0.08, Math.abs(x) * 0.12)) cmp.push(`t=${t} part ${pid}.${f}: interp ${x} vs real ${y}`); }
      for (const k of Object.keys(a.drives)) { if (!k.startsWith(uno)) continue; const x = va.get(k) ?? 0, y = vb.get(k) ?? 0; if (Math.abs(x - y) > 0.35) cmp.push(`t=${t} ${k}: interp ${x.toFixed(2)} V vs real ${y.toFixed(2)} V`); }
    }
    assert.equal(a.serial.replace(/\r/g, '').slice(0, 40), b.serial.replace(/\r/g, '').slice(0, 40), `${exid} serial`);
    const la = (a.solution().parts as any), lb = (b.solution().parts as any);
    for (const [pid, sa] of Object.entries<any>(la)) if (sa.lcd) assert.deepEqual(lb[pid].lcd.lines, sa.lcd.lines, `${exid}: LCD text differs between interpreter and real firmware`);
    assert.deepEqual(cmp, [], `${exid}: pin voltages differ between interpreter and real firmware`);
  });
}
