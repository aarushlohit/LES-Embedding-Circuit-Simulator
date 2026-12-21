// Info tab content for practicum mode: the step-by-step procedure, never a premade circuit or code. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { practicumInfoSections, practicumByNumber } from '../src/practicum.ts';

test('sections for practicum 7 carry its procedure and title', () => {
  const s = practicumInfoSections(7)!; const heads = s.map((x) => x.heading);
  for (const h of ['Aim', 'Procedure (step by step)', 'Resources required', 'Safety precautions']) assert.ok(heads.includes(h), h);
  assert.deepEqual(s.find((x) => x.heading === 'Procedure (step by step)')!.items, practicumByNumber(7)!.procedure);
});
test('out-of-range numbers give null; no loaded-circuit sections and no ready-made code', () => {
  assert.equal(practicumInfoSections(0), null); assert.equal(practicumInfoSections(16), null);
  for (let n = 1; n <= 15; n++) { const txt = JSON.stringify(practicumInfoSections(n)); assert.doesNotMatch(txt, /as loaded|void setup/i); }
});
