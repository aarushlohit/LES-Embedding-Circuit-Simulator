// Export record unlocks only after the student's own code and circuit ran. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runKey, exportBlocker, recordTarget } from '../src/exportGate.ts';
import { LAB_LIST } from '../src/labs.ts';
import { PRACTICUMS } from '../src/practicum.ts';
import { buildRecordDocx, templateFromJson } from '../src/recordDoc.ts';
const tpl = JSON.parse(readFileSync(new URL('../src/record/template.json', import.meta.url), 'utf8'));

const files = [{ name: 'sketch.ino', content: 'void setup() { pinMode(13, OUTPUT); }\nvoid loop() {}\n' }];
const circuit = { components: [{ id: 'uno1', externalType: 'wokwi-arduino-uno', attrs: {}, left: 0, top: 0 }], wires: [{ from: { component: 'uno1', pin: '13' }, to: { component: 'led1', pin: 'A' } }] };
const key = runKey(files, {}, circuit);
const ok = { files, extra: {}, circuit, ranKey: key };

test('allowed only when exactly this code and circuit ran', () => {
  assert.equal(exportBlocker(ok), null);
  assert.match(exportBlocker({ ...ok, ranKey: null })!, /Start/);
  assert.match(exportBlocker({ ...ok, files: [{ name: 'sketch.ino', content: files[0].content + '// changed\n' }] })!, /changed/);
  assert.match(exportBlocker({ ...ok, circuit: { ...circuit, wires: [...circuit.wires, circuit.wires[0]] } })!, /changed/);
});

test('moving a part on the canvas does not require another run', () => {
  assert.equal(exportBlocker({ ...ok, circuit: { ...circuit, components: [{ ...circuit.components[0], left: 300 }] } }), null);
});

test('an empty sketch or an unwired circuit never counts, even if it ran', () => {
  const blank = [{ name: 'sketch.ino', content: '// mine\nvoid setup() {\n  \n}\n\nvoid loop() {\n}\n' }];
  assert.match(exportBlocker({ ...ok, files: blank, ranKey: runKey(blank, {}, circuit) })!, /code/i);
  const bare = { ...circuit, wires: [] };
  assert.match(exportBlocker({ ...ok, circuit: bare, ranKey: runKey(files, {}, bare) })!, /circuit|wire/i);
});

test('every practicum 1–15 has a record to export, and starts with export locked', () => {
  assert.deepEqual(PRACTICUMS.map((p) => p.n), Array.from({ length: 15 }, (_, i) => i + 1));
  for (const p of PRACTICUMS) {
    const bytes = buildRecordDocx({ practicum: p, name: 'Asha', reg: 'URK25CS6024', date: '25.12.2026', cls: 'G', files, circuitPng: null }, templateFromJson(tpl));
    assert.ok(bytes.length > 1000, `practicum ${p.n}`);
    assert.ok(exportBlocker({ ...ok, ranKey: null }), `practicum ${p.n} must be locked before a run`);
  }
});

const none = { practicum: null, exp: 'sandbox', loadedExample: null, armFixture: null };
test('every practicum opened with its code (Home EXP cards) can be exported under its own number', () => {
  const seen = new Set<number>();
  for (const l of LAB_LIST) {
    const n = parseInt(String(l.n), 10); const t = recordTarget({ ...none, exp: l.sim ? 'sandbox' : l.exp!, loadedExample: l.sim ?? null, armFixture: l.prog ?? null });
    assert.equal(t?.n, n, `EXP ${l.n}`); assert.equal(t?.kind, l.sim ? 'sketch' : 'program', `EXP ${l.n}`); seen.add(n);
  }
  assert.deepEqual([...seen].sort((a, b) => a - b), Array.from({ length: 15 }, (_, i) => i + 1));
});
test('work that is not a practicum has no record; a blank practicum keeps its number; engine models have no code to export', () => {
  assert.equal(recordTarget(none), null); assert.equal(recordTarget({ ...none, loadedExample: 'blink' }), null); assert.equal(recordTarget({ ...none, exp: 'rc', loadedExample: 'lab1' }), null);
  assert.deepEqual(recordTarget({ ...none, practicum: 7 }), { n: 7, kind: 'sketch' }); assert.deepEqual(recordTarget({ ...none, exp: 'motor' }), { n: 1, kind: 'model' });
});
