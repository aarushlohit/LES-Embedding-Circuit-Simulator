// The E2E code generator: random per call, never the production table, verified by the real gate. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateE2eCodes, CLASSES } from './e2e-codes.mjs';
import { verifyCode, type CodeTable } from '../../apps/desktop/src/practicumLock.ts';
import real from '../../apps/desktop/src/practicumCodes.json' with { type: 'json' };

test('15 x 7 unique codes; every one unlocks only its own practicum and class through the production verifier', async () => {
  const { table, codes } = await generateE2eCodes(); const t = table as CodeTable;
  const all = new Set<string>(); let n = 0;
  for (let p = 1; p <= 15; p++) for (const c of CLASSES) { const code = (codes as any)[p][c]; all.add(code); n++; assert.deepEqual(await verifyCode(t, p, code, c), { ok: true, cls: c }); assert.equal((await verifyCode(t, p, code, c === 'A' ? 'B' : 'A')).ok, false); assert.equal((await verifyCode(t, p === 1 ? 2 : 1, code)).ok, false); }
  assert.equal(n, 105); assert.equal(all.size, 105);
});
test('two generations differ, and none of the codes opens the shipped production table', async () => {
  const a = await generateE2eCodes(), b = await generateE2eCodes();
  assert.notEqual(a.table.salt, b.table.salt); assert.notEqual((a.codes as any)[1].A, (b.codes as any)[1].A);
  for (let p = 1; p <= 15; p++) for (const c of CLASSES) assert.equal((await verifyCode(real as CodeTable, p, (a.codes as any)[p][c])).ok, false);
});
