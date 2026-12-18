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
