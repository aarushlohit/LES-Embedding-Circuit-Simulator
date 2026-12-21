// Practicum 1–15 content: complete, matches the manifests, no React leftovers, and never ships a premade circuit or code. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PRACTICUMS, practicumByNumber, BLANK_SKETCH } from '../src/practicum.ts';

const manifest = (n: number) => JSON.parse(readFileSync(new URL(`../../../packages/experiment-schema/manifests/exp${String(n).padStart(2, '0')}.json`, import.meta.url), 'utf8'));

test('15 practicums numbered 1..15 whose titles equal their manifests', () => {
  assert.deepEqual(PRACTICUMS.map((p) => p.n), Array.from({ length: 15 }, (_, i) => i + 1));
  for (const p of PRACTICUMS) { assert.equal(p.manifest, p.n); assert.equal(p.title, manifest(p.n).title); assert.equal(practicumByNumber(p.n), p); }
  assert.equal(practicumByNumber(0), undefined); assert.equal(practicumByNumber(16), undefined);
});

test('every field is filled and substantial', () => {
  for (const p of PRACTICUMS) {
    for (const k of ['significance', 'aim'] as const) assert.ok(p[k].length > 40, `${p.n} ${k}`);
    assert.ok(p.outcomes.length >= 3, `${p.n} outcomes`); assert.ok(p.theory.length >= 2, `${p.n} theory`);
    assert.ok(p.procedure.length >= 6, `${p.n} procedure`); assert.ok(p.viva.length >= 5, `${p.n} viva`);
    assert.ok(p.resources.length >= 3 && p.safety.length >= 3 && p.references.length >= 2, `${p.n} lists`);
    for (const v of p.viva) { assert.ok(v.q.length > 10 && v.a.length > 3); }
    for (const r of p.resources) assert.ok(r.name && r.spec && r.qty);
  }
});

test('no leftovers from the React sample template', () => {
  const all = JSON.stringify(PRACTICUMS);
  assert.doesNotMatch(all, /\breact(js)?\b|\bvite\b|bootstrap|useState|\bBMI\b|Student Registry/i);
});

test('procedure uses the manifest facts and gives no ready-made wiring or code', () => {
  assert.match(PRACTICUMS[0].procedure.join(' '), /2600/);
  assert.match(PRACTICUMS[6].procedure.join(' '), /MUL/);
  assert.match(PRACTICUMS[10].procedure.join(' '), /P0\.8/);
  for (const p of PRACTICUMS) assert.doesNotMatch(p.procedure.join('\n'), /void setup|#include|```/);
});

test('BLANK_SKETCH is the empty setup/loop stub', () => { assert.equal(BLANK_SKETCH, 'void setup() {\n  \n}\n\nvoid loop() {\n  \n}\n'); });
