// Increase/decrease buttons for numeric part attributes. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasStep, nudged, stepSize } from '../src/attrStep.ts';
const speed = { numeric: true, min: 0, max: 100, default: '' }; const volts = { numeric: true, min: 1, max: 48, default: '5' };
test('only bounded numeric attributes get +/- buttons', () => {
  assert.ok(hasStep(speed)); assert.ok(hasStep(volts));
  assert.ok(!hasStep({ options: ['a', 'b'] })); assert.ok(!hasStep({ numeric: true })); assert.ok(!hasStep({ numeric: false, min: 0, max: 5 }));
});
test('steps are 1/2/5 x 10^n and values clamp to the bounds', () => {
  assert.equal(stepSize(0, 100), 5); assert.equal(stepSize(1, 48), 2);
  assert.equal(nudged('50', speed, 1), '55'); assert.equal(nudged('50', speed, -1), '45');
  assert.equal(nudged('100', speed, 1), '100'); assert.equal(nudged('0', speed, -1), '0');
});
test('a blank value lands on the minimum with either button', () => {
  assert.equal(nudged('', speed, 1), '0'); assert.equal(nudged('', speed, -1), '0');
  assert.equal(nudged('abc', volts, 1), '1');
});
test('wiring: the properties bar renders the buttons and every part shows its name on hover', async () => {
  const { readFileSync } = await import('node:fs'); const cv = readFileSync(new URL('../src/CircuitView.tsx', import.meta.url), 'utf8');
  assert.match(cv, /aria-label=\{`Increase \$\{k\}`\}/); assert.match(cv, /aria-label=\{`Decrease \$\{k\}`\}/);
  assert.match(cv, /<title>\{`\$\{REGISTRY\[k\.externalType\]\?\.label/); assert.match(cv, /className="part-hover"/);
});

test('live quantities: every slider/knob part maps its properties-bar attribute to the runtime control the simulator reads', async () => {
  const { liveAttr } = await import('../src/attrStep.ts'); const { readFileSync } = await import('node:fs');
  const SLIDER = { ranges: Object.fromEntries([...(/SLIDER = \{[^}]*ranges: \{([^}]*)\}/.exec(readFileSync(new URL('../src/parts.tsx', import.meta.url), 'utf8'))![1]).matchAll(/'([a-z0-9-]+)':/g)].map((m) => [m[1], 1])) };
  for (const t of [...Object.keys(SLIDER.ranges), 'wokwi-potentiometer']) assert.ok(liveAttr(t), `${t} has no live attribute`);
  const { REGISTRY } = await import('../../../packages/circuit/registry.ts');
  for (const t of [...Object.keys(SLIDER.ranges), 'wokwi-potentiometer']) assert.ok(REGISTRY[t].attrSchema?.[liveAttr(t)!], `${t}.${liveAttr(t)} is not in its attrSchema`);
});
test('the simulator follows a runtime value over the attribute (why the bar must also update the live value)', async () => {
  const { importWokwi } = await import('../../../packages/circuit/index.ts'); const { Simulation } = await import('../../../packages/sim/sim.ts'); const { exampleById } = await import('../src/examples.ts');
  const ex = exampleById('lab1'); const r = importWokwi(JSON.stringify(ex.circuit)); assert.ok(r.ok);
  const sim = new Simulation(r.circuit, ex.sketch, { extra: ex.sketches }); sim.setValue('s1', 0); sim.advance(1_000_000); const dry = sim.solution().parts.m1.motor!.speed;
  sim.setValue('s1', 100); sim.advance(2_000_000); assert.ok(dry > 0.5 && sim.solution().parts.m1.motor!.speed === 0);
});

test('resistors step through the E12 series in both directions and stay bounded', async () => {
  const { nextE12, parseOhms, formatOhms } = await import('../src/attrStep.ts');
  assert.equal(nextE12('220', 1), '270'); assert.equal(nextE12('220', -1), '180'); assert.equal(nextE12('1k', 1), '1.2k'); assert.equal(nextE12('4.7k', 1), '5.6k');
  assert.equal(nextE12('10k', -1), '8.2k'); assert.equal(nextE12('330', 1), '390'); assert.equal(nextE12('abc', 1), null); assert.equal(nextE12('1', -1), null);
  assert.equal(parseOhms('4.7k'), 4700); assert.equal(parseOhms('1M'), 1e6); assert.equal(formatOhms(4700), '4.7k'); assert.equal(formatOhms(1e6), '1M');
});
