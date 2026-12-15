import test from 'node:test';
import assert from 'node:assert/strict';
import { History } from '../history.ts';
import { importWokwi, exportWokwi, deriveNets, type Circuit } from '../index.ts';
import { moveComponent, addWire, removeWire } from '../edit.ts';
import { LED_FIXTURE } from './fixture.ts';

const base = () => { const r = importWokwi(LED_FIXTURE); assert.ok(r.ok); return r.circuit; };

test('undo/redo across visual edits and JSON apply share one history', () => {
  const h = new History<Circuit>(base());
  h.apply('move led1', (c) => moveComponent(c, 'led1', 300, -90));
  // JSON edit path: user edits exported JSON text, which is re-imported as one transaction
  const j = JSON.parse(exportWokwi(h.state)); j.parts[2].attrs.value = '330';
  h.apply('apply JSON', () => { const r = importWokwi(JSON.stringify(j)); if (!r.ok) throw new Error('invalid'); return r.circuit; });
  assert.equal(h.state.components[2].attrs.value, '330'); assert.equal(h.state.components[1].left, 300);
  h.undo(); assert.equal(h.state.components[2].attrs.value, '220'); assert.equal(h.state.components[1].left, 300);
  h.undo(); assert.equal(h.state.components[1].left, 250);
  h.redo(); h.redo(); assert.equal(h.state.components[2].attrs.value, '330');
});
test('failed transaction leaves state and history untouched (atomic)', () => {
  const h = new History<Circuit>(base()); const s = h.state;
  assert.throws(() => h.apply('bad wire', (c) => addWire(c, { component: 'uno', pin: '99' }, { component: 'r1', pin: '1' })));
  assert.equal(h.state, s); assert.equal(h.canUndo, false);
});
test('divergent edit clears redo; limit bounds stored transactions', () => {
  const h = new History<number>(0, 3);
  for (let i = 1; i <= 5; i++) h.apply(`+${i}`, (x) => x + 1);
  assert.equal(h.size, 3); h.undo(); assert.ok(h.canRedo);
  h.apply('diverge', (x) => x + 10); assert.equal(h.canRedo, false);
  h.apply('no-op', (x) => x); assert.equal(h.undoLabel, 'diverge');
});
test('edit ops: add/remove wire updates nets; invalid edits rejected', () => {
  let c = base();
  c = addWire(c, { component: 'uno', pin: '12' }, { component: 'led1', pin: 'A' });
  assert.ok(deriveNets(c).some((n) => n.includes('uno:12') && n.includes('led1:A') && n.includes('r1:2')));
  assert.throws(() => addWire(c, { component: 'led1', pin: 'A' }, { component: 'uno', pin: '12' }), /exists/);
  assert.throws(() => addWire(c, { component: 'uno', pin: '5V' }, { component: 'uno', pin: '5V' }), /itself/);
  assert.throws(() => moveComponent(c, 'led1', NaN, 0));
  c = removeWire(c, c.wires.at(-1)!.id); assert.equal(c.wires.length, 3);
  assert.ok(importWokwi(exportWokwi(c)).ok); // edited graph still round-trips
});
