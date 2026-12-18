import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { EXAMPLES } from '../src/examples.ts';
import { EXPERIMENT_INFO, infoKeyFor } from '../src/experimentInfo.ts';
import { LAB_LIST } from '../src/labs.ts';

const manifestIds = new Set(readdirSync(new URL('../../../packages/experiment-schema/manifests/', import.meta.url)).map((f) => JSON.parse(readFileSync(new URL(`../../../packages/experiment-schema/manifests/${f}`, import.meta.url), 'utf8')).id as number));

test('every shipped example has a detailed Info entry with every section filled', () => {
  for (const e of EXAMPLES) {
    const i = EXPERIMENT_INFO[e.id]; assert.ok(i, `no Info for example ${e.id}`);
    assert.ok(i.title && i.objective.length > 20, `${e.id}: title/objective`);
    for (const k of ['concepts', 'steps', 'expect', 'tryNext', 'watch'] as const) assert.ok(i[k].length > 0 && i[k].every((t) => t.trim().length > 5), `${e.id}: ${k} empty`);
  }
});

test('every Info entry is well formed and lab entries point at real manifests', () => {
  for (const [k, i] of Object.entries(EXPERIMENT_INFO)) {
    assert.ok(i.title && i.objective, k);
    if (i.manifest !== undefined) assert.ok(manifestIds.has(i.manifest), `${k}: manifest ${i.manifest} does not exist`);
    // honesty: never claim hardware measurement or silicon verification
    const all = JSON.stringify(i).toLowerCase(); assert.doesNotMatch(all, /measured on (real )?hardware|verified on silicon|flashed to/);
  }
});

test('lab manual numbers all have Info (the 15 practicals)', () => {
  for (const l of LAB_LIST) {
    const key = l.sim ?? (l.exp === 'arm' ? l.prog! : l.exp === 'traffic' ? 'exp10' : undefined);
    assert.ok(key && EXPERIMENT_INFO[key], `lab ${l.n} (${l.name}) has no Info entry (${key})`);
  }
});

test('infoKeyFor resolves every on-screen experiment to an existing entry', () => {
  for (const exp of ['blink', 'motor', 'rc', 'traffic', 'counter', 'vibrms', 'vibalarm', 'arm']) assert.ok(EXPERIMENT_INFO[infoKeyFor(exp, null)!], exp);
  for (const p of ['exp07', 'exp08', 'exp09', 'exp11', undefined, 'bogus']) assert.ok(EXPERIMENT_INFO[infoKeyFor('arm', null, p)!], String(p));
  assert.equal(infoKeyFor('sandbox', null), null);
  assert.equal(infoKeyFor('sandbox', 'lab5'), 'lab5');
});
