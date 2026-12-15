import test from 'node:test';
import assert from 'node:assert/strict';
import { importWokwi } from '../index.ts';
import { ledDrivenBy } from '../topology.ts';
import { removeWire, addWire } from '../edit.ts';
import { LED_FIXTURE } from './fixture.ts';

const c0 = () => { const r = importWokwi(LED_FIXTURE); assert.ok(r.ok); return r.circuit; };
test('fixture: D13 -> r1 -> LED, cathode GND', () => { const r = ledDrivenBy(c0(), 'led1', 'uno', '13'); assert.ok(r.ok, r.reason); });
test('wrong pin, missing ground, reversed path are not driven', () => {
  assert.equal(ledDrivenBy(c0(), 'led1', 'uno', '12').ok, false);
  assert.match(ledDrivenBy(removeWire(c0(), 'w3'), 'led1', 'uno', '13').reason, /GND/);
  assert.equal(ledDrivenBy(removeWire(c0(), 'w2'), 'led1', 'uno', '13').ok, false);
});
test('shorted LED is reported', () => {
  const c = addWire(c0(), { component: 'led1', pin: 'A' }, { component: 'led1', pin: 'C' });
  assert.match(ledDrivenBy(c, 'led1', 'uno', '13').reason, /shorted/);
});
