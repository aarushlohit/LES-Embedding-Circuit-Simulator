// Practicum codes: one code per practicum per class (15 x 7). Only salted hashes ship in the app. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCode, hashCode, verifyCode, unlockToken, loadUnlocks, saveUnlock, practicumOfExample, practicumOfExperiment, practicumOfFixture, retryDelayMs, type CodeTable } from '../src/practicumLock.ts';

const CODES: Record<string, Record<string, string>> = { 3: { A: 'K7QM-2XF9-TR4D', B: 'AAAA-BBBB-CCCC' }, 4: { A: 'ZZZZ-YYYY-XXXX', B: '1111-2222-3333' } };
async function table(): Promise<CodeTable> {
  const salt = 'test-salt'; const hashes: CodeTable['hashes'] = {};
  for (const [p, byClass] of Object.entries(CODES)) { hashes[p] = {}; for (const [c, code] of Object.entries(byClass)) hashes[p][c] = await hashCode(salt, Number(p), code); }
  return { salt, classes: ['A', 'B'], hashes };
}
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };

test('codes are case-, space- and hyphen-insensitive; look-alike letters are folded (Crockford)', () => {
  assert.equal(normalizeCode(' k7qm 2xf9-tr4d '), 'K7QM2XF9TR4D'); assert.equal(normalizeCode('oOiIlL'), '001111'); assert.equal(normalizeCode(''), '');
});
test('the right class code for the right practicum unlocks and names the class', async () => {
  const t = await table();
  assert.deepEqual(await verifyCode(t, 3, 'k7qm-2xf9-tr4d'), { ok: true, cls: 'A' }); assert.deepEqual(await verifyCode(t, 3, 'AAAABBBBCCCC'), { ok: true, cls: 'B' });
});
test('a student onboarded in one class cannot unlock with another class\'s code, even for the right practicum', async () => {
  const t = await table();
  assert.deepEqual(await verifyCode(t, 3, 'K7QM-2XF9-TR4D', 'A'), { ok: true, cls: 'A' });
  assert.equal((await verifyCode(t, 3, 'K7QM-2XF9-TR4D', 'B')).ok, false); assert.equal((await verifyCode(t, 3, 'AAAA-BBBB-CCCC', 'A')).ok, false);
});
test('a code never works for another practicum, nor with a wrong or empty value', async () => {
  const t = await table();
  assert.equal((await verifyCode(t, 4, 'K7QM-2XF9-TR4D')).ok, false); assert.equal((await verifyCode(t, 3, 'ZZZZ-YYYY-XXXX')).ok, false);
  assert.equal((await verifyCode(t, 3, 'K7QM-2XF9-TR4E')).ok, false); assert.equal((await verifyCode(t, 3, '')).ok, false); assert.equal((await verifyCode(t, 99, 'K7QM-2XF9-TR4D')).ok, false);
});
test('unlocks persist per practicum with their class; tampered or foreign entries are ignored', async () => {
  const t = await table(); const s = mem();
  assert.deepEqual(await loadUnlocks(s, t), {}); await saveUnlock(s, t, 3, 'B');
  assert.deepEqual(await loadUnlocks(s, t), { 3: 'B' });
  const raw = JSON.parse(s.getItem('les.practicumUnlocks')!); raw['4'] = { c: 'A', t: 'forged' }; raw['3'].c = 'A'; s.setItem('les.practicumUnlocks', JSON.stringify(raw));
  assert.deepEqual(await loadUnlocks(s, t), {}); s.setItem('les.practicumUnlocks', '{not json'); assert.deepEqual(await loadUnlocks(s, t), {});
  assert.notEqual(await unlockToken(t, 3, 'A'), await unlockToken(t, 3, 'B'));
});
test('every practicum route maps to its number: lab examples, engine experiments, ARM programs', () => {
  assert.equal(practicumOfExample('lab1'), 1); assert.equal(practicumOfExample('lab4b'), 4); assert.equal(practicumOfExample('lab15'), 15); assert.equal(practicumOfExample('blink'), null);
  assert.equal(practicumOfExperiment('motor'), 1); assert.equal(practicumOfExperiment('traffic'), 10); assert.equal(practicumOfExperiment('counter'), 12); assert.equal(practicumOfExperiment('vibrms'), 13); assert.equal(practicumOfExperiment('vibalarm'), 15); assert.equal(practicumOfExperiment('sandbox'), null); assert.equal(practicumOfExperiment('rc'), null);
  assert.equal(practicumOfFixture('exp07'), 7); assert.equal(practicumOfFixture('exp07dot'), 7); assert.equal(practicumOfFixture('exp08'), 8); assert.equal(practicumOfFixture('exp09'), 9); assert.equal(practicumOfFixture('exp11'), 11);
});
test('wrong attempts slow down: free for 4, then 30 s doubling up to 10 minutes', () => {
  assert.equal(retryDelayMs(0), 0); assert.equal(retryDelayMs(4), 0); assert.equal(retryDelayMs(5), 30_000); assert.equal(retryDelayMs(6), 60_000); assert.equal(retryDelayMs(40), 600_000);
});

test('shipped table: 15 practicums x 7 classes, unique 64-hex hashes, and no plain code anywhere in the file', async () => {
  const { readFileSync } = await import('node:fs');
  const raw = readFileSync(new URL('../src/practicumCodes.json', import.meta.url), 'utf8'); const t = JSON.parse(raw) as CodeTable;
  assert.equal(t.classes.length, 7); assert.deepEqual(Object.keys(t.hashes).map(Number).sort((a, b) => a - b), Array.from({ length: 15 }, (_, i) => i + 1));
  const all = Object.values(t.hashes).flatMap((m) => Object.values(m)); assert.equal(all.length, 105); assert.equal(new Set(all).size, 105);
  for (const h of all) assert.match(h, /^[0-9a-f]{64}$/);
  for (const m of Object.values(t.hashes)) assert.deepEqual(Object.keys(m), t.classes);
  assert.doesNotMatch(raw, /[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/);
});
