// The E2E code-table switch must never let a non-test table replace the production codes. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { codeTableBuild, E2E_SALT_PREFIX } from '../codeTableAlias.ts';

test('no environment switch: production table, production output directory', () => {
  assert.deepEqual(codeTableBuild({}), { alias: [], outDir: 'dist' });
  assert.deepEqual(codeTableBuild({ LES_E2E_CODE_TABLE: '' }), { alias: [], outDir: 'dist' });
});
test('a generated test table is aliased over practicumCodes.json and forces the dist-e2e output', () => {
  const r = codeTableBuild({ LES_E2E_CODE_TABLE: '/x/table.json' }, () => JSON.stringify({ salt: `${E2E_SALT_PREFIX}abc`, hashes: {} }));
  assert.equal(r.outDir, 'dist-e2e'); assert.equal(r.alias.length, 1);
  assert.ok(r.alias[0].find.test('./practicumCodes.json')); assert.ok(!r.alias[0].find.test('./other.json')); assert.equal(r.alias[0].replacement, resolve('/x/table.json'));
});
test('the real shipped table (or any table without the marker) is refused', async () => {
  const real = (await import('../src/practicumCodes.json', { with: { type: 'json' } })).default;
  assert.ok(!real.salt.startsWith(E2E_SALT_PREFIX));
  assert.throws(() => codeTableBuild({ LES_E2E_CODE_TABLE: 'real.json' }, () => JSON.stringify(real)), /must start with/);
  assert.throws(() => codeTableBuild({ LES_E2E_CODE_TABLE: 'x' }, () => '{}'), /must start with/);
  assert.throws(() => codeTableBuild({ LES_E2E_CODE_TABLE: 'x' }, () => 'not json'), /not a readable/);
});
