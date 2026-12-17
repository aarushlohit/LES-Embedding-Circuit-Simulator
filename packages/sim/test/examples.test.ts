// Every shipped example must import, compile, run without error and show its advertised behaviour. Created by AarushLohit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importWokwi } from '../../circuit/index.ts';
import { Simulation } from '../sim.ts';
import { EXAMPLES, exampleById } from '../../../apps/desktop/src/examples.ts';

const load = (id: string) => { const ex = exampleById(id); const r = importWokwi(JSON.stringify(ex.circuit)); assert.ok(r.ok, JSON.stringify(r.ok ? [] : r.diagnostics)); return { ex, sim: new Simulation(r.circuit, ex.sketch) }; };
const sample = (sim: Simulation, from: number, to: number, step: number, f: (sim: Simulation) => boolean) => { const seen = new Set<boolean>(); for (let t = from; t <= to; t += step) { sim.advance(t); seen.add(f(sim)); } return seen; };

test('all examples import, compile, run 10 s with no runtime error and no electrical warnings', () => {
  for (const ex of EXAMPLES) { const { sim } = load(ex.id); sim.advance(10_000_000); assert.equal(sim.error, null, `${ex.id}: ${sim.error?.message}`); assert.deepEqual(sim.solution().warnings, [], ex.id); }
});
test('blink: LED toggles on and off', () => { const { sim } = load('blink'); assert.deepEqual([...sample(sim, 100_000, 3_000_000, 100_000, (s) => s.solution().parts.led1.led!.on)].sort(), [false, true]); assert.match(sim.serial, /LED on\r\nLED off\r\n/); });
test('button: LED follows the button', () => { const { sim } = load('button'); sim.advance(200_000); assert.equal(sim.solution().parts.led1.led!.on, false); sim.setPressed('btn1', true); sim.advance(400_000); assert.equal(sim.solution().parts.led1.led!.on, true); assert.match(sim.serial, /pressed/); });
test('dimmer: pot sets brightness', () => { const { sim } = load('dimmer'); sim.setValue('pot1', 0); sim.advance(500_000); assert.equal(sim.solution().parts.led1.led!.on, false); sim.setValue('pot1', 1023); sim.advance(1_000_000); assert.ok(sim.solution().parts.led1.led!.brightness > 0.3); });
test('servo: angle follows pot', () => { const { sim } = load('servo'); sim.setValue('pot1', 1023); sim.advance(500_000); assert.equal(Math.round(sim.solution().parts.sv1.servo!.angle), 180); sim.setValue('pot1', 0); sim.advance(1_000_000); assert.equal(sim.solution().parts.sv1.servo!.angle, 0); assert.ok(sim.solution().parts.sv1.servo!.powered); });
test('traffic: exactly one phase pattern cycles through red, yellow, green', () => {
  const { sim } = load('traffic'); const seen = new Set<string>();
  for (let t = 100_000; t <= 9_000_000; t += 100_000) { sim.advance(t); const p = sim.solution().parts; seen.add(['red', 'yellow', 'green'].map((n) => (p[n].led!.on ? '1' : '0')).join('')); }
  assert.deepEqual([...seen].sort(), ['001', '010', '100', '110']);
});
test('buzzer: plays the melody frequencies on the wired buzzer', () => { const { sim } = load('buzzer'); const hz = new Set<number>(); for (let t = 100_000; t <= 3_000_000; t += 50_000) { sim.advance(t); hz.add(sim.solution().parts.bz1.buzzer!.hz); } assert.ok(hz.has(262) && hz.has(523), [...hz].join(',')); });
test('motor: speed ramps up with PWM duty', () => { const { sim } = load('motor'); let max = 0; for (let t = 100_000; t <= 4_000_000; t += 100_000) { sim.advance(t); max = Math.max(max, sim.solution().parts.m1.motor!.speed); } assert.ok(max > 0.7, `max ${max}`); });
test('esp32: threshold LED from ADC', () => { const { sim } = load('esp32'); sim.setValue('pot1', 100); sim.advance(300_000); assert.equal(sim.solution().parts.led1.led!.on, false); sim.setValue('pot1', 900); sim.advance(600_000); assert.equal(sim.solution().parts.led1.led!.on, true); });

test('interrupt: handler runs on the button edge even while loop() sits in delay()', () => {
  const { sim } = load('interrupt'); sim.advance(300_000); assert.equal(sim.solution().parts.led1.led!.on, false);
  sim.setPressed('btn1', true); sim.advance(340_000); assert.equal(sim.solution().parts.led1.led!.on, true, 'LED toggled immediately, loop is mid-delay(1000)');
  sim.setPressed('btn1', false); sim.advance(380_000); sim.setPressed('btn1', true); sim.advance(420_000); assert.equal(sim.solution().parts.led1.led!.on, false, 'second press toggles back');
  sim.setPressed('btn1', false); sim.advance(1_500_000); assert.match(sim.serial, /presses: 2/);
});
test('rgb: colour fades red -> green -> blue through three wired PWM channels', () => {
  const { sim } = load('rgb'); const seen: string[] = [];
  for (let t = 50_000; t <= 6_000_000; t += 250_000) { sim.advance(t); const c = sim.solution().parts.rgb1.rgb!; seen.push(c.r > c.g && c.r > c.b ? 'r' : c.g > c.b && c.g >= c.r ? 'g' : c.b > 0 ? 'b' : '-'); }
  assert.ok(seen.includes('r') && seen.includes('g') && seen.includes('b'), seen.join(''));
});
test('7-segment: shows the right segments for each digit; unwired COM shows nothing', () => {
  const { ex, sim } = load('seven'); const want = ['ABCDEF', 'BC', 'ABDEG', 'ABCDG', 'BCFG', 'ACDFG', 'ACDEFG', 'ABC', 'ABCDEFG', 'ABCDFG'];
  for (let d = 0; d < 10; d++) { sim.advance(d * 700_000 + 350_000); const seg = sim.solution().parts.seg1.seg!; const on = Object.entries(seg).filter(([, v]) => v).map(([k]) => k).join(''); assert.equal(on, want[d], `digit ${d}`); }
  const r = importWokwi(JSON.stringify({ ...ex.circuit, connections: (ex.circuit as { connections: unknown[][] }).connections.filter((c) => c[0] !== 'seg1:COM') })); assert.ok(r.ok);
  const dead = new Simulation(r.circuit, ex.sketch); dead.advance(350_000); assert.ok(Object.values(dead.solution().parts.seg1.seg!).every((v) => !v));
});

test('lcd: shows text only when RS/E/D4-D7 are wired to the sketch pins, RW grounded and powered', () => {
  const { ex, sim } = load('lcd'); sim.advance(1_300_000); const l = sim.solution().parts.lcd1.lcd!;
  assert.ok(l.showing && l.powered); assert.equal(l.lines[0].trimEnd(), 'Lohit Studio'); assert.match(l.lines[1], /^uptime: 1 s/);
  const conns = (ex.circuit as { connections: string[][] }).connections;
  const without = (drop: (c: string[]) => boolean) => { const r = importWokwi(JSON.stringify({ ...ex.circuit, connections: conns.filter((c) => !drop(c)) })); assert.ok(r.ok); const s = new Simulation(r.circuit, ex.sketch); s.advance(500_000); return s.solution().parts.lcd1.lcd!; };
  assert.equal(without((c) => c[0] === 'lcd1:E').showing, false, 'enable pin unwired');
  assert.equal(without((c) => c[0] === 'lcd1:D6').showing, false, 'data pin unwired');
  assert.equal(without((c) => c[0] === 'lcd1:VDD').powered, false, 'unpowered');
  assert.equal(without((c) => c[0] === 'lcd1:RW').showing, false, 'RW floating is refused (must be tied to GND)');
});
