// Regression tests for review finding IV-02 (release gate omitted nested test files; unrun Rust tests counted as passed). Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { testFiles, PATTERNS, ROOT } from '../../tools/test-files.mjs';

const rootsOf = (dir: string): string[] => readdirSync(join(ROOT, dir), { withFileTypes: true, recursive: true }).filter((e) => e.isFile() && e.name.endsWith('.test.ts') && !e.parentPath.includes('node_modules')).map((e) => join(e.parentPath, e.name).slice(ROOT.length).replaceAll('\\', '/'));

test('IV-02 discovery includes the nested simulator tests that the old gate dropped', () => {
  const f = testFiles();
  const nested = f.filter((x) => /^packages\/[^/]+\/test\/[^/]+\/[^/]+\.test\.ts$/.test(x));
  assert.ok(nested.length >= 3, `nested test files found: ${nested.join(', ')}`);
});

test('IV-02 every *.test.ts under the test roots is discovered (nothing silently unreachable)', () => {
  const all = new Set<string>();
  for (const d of ['packages', 'engines', 'tests', 'apps']) if (existsSync(join(ROOT, d))) rootsOf(d).forEach((x) => all.add(x));
  const found = new Set(testFiles());
  const missing = [...all].filter((x) => !found.has(x));
  assert.deepEqual(missing, [], `test files outside every pattern: ${missing.join(', ')}`);
});

test('IV-02 `npm test` and the gate use the same discovery module, and the gate has no private directory walk', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.match(pkg.scripts.test, /run-node-tests\.mjs/);
  assert.match(readFileSync(join(ROOT, 'tools/run-node-tests.mjs'), 'utf8'), /from '\.\/test-files\.mjs'/);
  const gate = readFileSync(join(ROOT, 'tools/test-release.mjs'), 'utf8');
  assert.match(gate, /from '\.\/test-files\.mjs'/);
  assert.doesNotMatch(gate, /readdirSync\(join\(ROOT, top\)/);
  assert.ok(PATTERNS.length >= 5);
});

test('IV-02 the gate treats LES-UNRUN output from Rust tests as unrun, fails the local lane, and keeps network tests in a separate lane', () => {
  const gate = readFileSync(join(ROOT, 'tools/test-release.mjs'), 'utf8');
  assert.match(gate, /LES-UNRUN\(-NETWORK\)\?/);
  assert.match(gate, /problems\.push\(`UNRUN/);
  assert.match(gate, /releaseEligible = false/);
});

test('IV-02 no Rust test returns early with a plain success on a missing prerequisite: each prints an LES-UNRUN marker', () => {
  const rs: string[] = [];
  const walk = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) { if (e.name !== 'target' && e.name !== 'node_modules') walk(p); } else if (e.name.endsWith('.rs')) rs.push(p); } };
  walk(join(ROOT, 'apps/desktop/src-tauri/src')); walk(join(ROOT, 'apps/desktop/src-tauri/tests'));
  for (const f of rs) { const t = readFileSync(f, 'utf8'); assert.doesNotMatch(t, /NOT RUN:/, `${f} still uses an unmarked NOT RUN`); }
  assert.ok(rs.some((f) => /LES-UNRUN/.test(readFileSync(f, 'utf8'))));
  assert.ok(statSync(join(ROOT, 'tools/test-files.mjs')).isFile());
});

test('IV-10 the Tauri bundle ships the generated notices, SBOM, license texts and the exact credit', () => {
  const conf = JSON.parse(readFileSync(join(ROOT, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8'));
  const res = Object.entries(conf.bundle.resources as Record<string, string>);
  for (const want of ['legal/THIRD_PARTY_NOTICES.txt', 'legal/sbom.cdx.json', 'legal/license-texts', 'legal/CREDIT.txt']) assert.ok(res.some(([, d]) => d === want), `bundle resource ${want} missing`);
  for (const [src] of res) assert.ok(existsSync(join(ROOT, 'apps/desktop/src-tauri', src)), `${src} does not exist`);
  assert.match(readFileSync(join(ROOT, 'packaging/CREDIT.txt'), 'utf8'), /Created by AarushLohit/);
});
