// Release test gate (T18). Created by AarushLohit.
// Runs every TS/contract/engine test with NO skips allowed (a skipped engine test means the engine was not verified),
// the Rust suites, and the license check. Writes docs/validation/test-results.json (per test: file, name, outcome),
// which tools/probe-capabilities.mjs uses as the ONLY source for "verified" capabilities.
// usage: source tools/les-dev-env.sh && npm run test:release      (exit 0 only if everything ran and passed)
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { evidenceKey } from './test-evidence.mjs';
const initialKey = evidenceKey();
const ROOT = new URL('..', import.meta.url).pathname;
// One node process per test file: node's junit reporter has no per-test file attribute, and the probe maps
// capabilities by file. Files are discovered from the same locations as `npm test`.
import { readdirSync, existsSync } from 'node:fs';
const DIRS = [['packages', 'test'], ['engines', 'test'], ['tests', null], ['apps', 'test']];
const files = [];
for (const [top, sub] of DIRS) for (const d of readdirSync(join(ROOT, top), { withFileTypes: true })) {
  if (!d.isDirectory()) continue; const dir = sub ? join(top, d.name, sub) : join(top, d.name);
  if (!existsSync(join(ROOT, dir))) continue;
  for (const f of readdirSync(join(ROOT, dir))) if (f.endsWith('.test.ts')) files.push(join(dir, f));
}
files.sort();
const tmp = mkdtempSync(join(tmpdir(), 'les-release-'));
const t0 = Date.now();
const unesc1 = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const unesc = (s) => { let p; do { p = s; s = unesc1(s); } while (s !== p && /&(quot|apos|lt|gt|amp);/.test(s)); return s; }; // node double-escapes names
const tests = []; const fileRuns = []; let declaredTotal = 0;
for (const [i, file] of files.entries()) {
  const junit = join(tmp, `${i}.xml`);
  const r = spawnSync('node', ['--test', '--test-reporter=spec', '--test-reporter-destination=stdout', '--test-reporter=junit', `--test-reporter-destination=${junit}`, file],
    { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'inherit', 'inherit'] });
  fileRuns.push({ file, exit: r.status });
  const xml = (() => { try { return readFileSync(junit, 'utf8'); } catch { return ''; } })();
  declaredTotal += (xml.match(/<testcase\b/g) ?? []).length;
  // attribute values may contain an unescaped ">" (node's junit reporter writes "a -> b" literally): match quoted values whole
  for (const m of xml.matchAll(/<testcase\b((?:"[^"]*"|[^>"])*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const attr = (k) => { const a = new RegExp(`\\b${k}="([^"]*)"`).exec(m[1]); return a ? unesc(a[1]) : null; };
    const body = m[3] ?? '';
    const outcome = /<skipped\b/.test(body) ? 'skipped' : /<failure\b/.test(body) ? 'failed' : /<todo\b/i.test(body) ? 'todo' : 'passed';
    const skipMsg = /<skipped[^>]*message="([^"]*)"/.exec(body);
    tests.push({ file, name: attr('name'), outcome, ...(skipMsg ? { reason: unesc(skipMsg[1]) } : {}) });
  }
  if (!xml) tests.push({ file, name: '(file did not produce results)', outcome: 'failed' });
}
const ts = { status: fileRuns.every((f) => f.exit === 0) ? 0 : 1 };
const count = (o) => tests.filter((t) => t.outcome === o).length;
const step = (name, cmd, args) => { const r = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit' }); return { name, ok: r.status === 0, exit: r.status }; };
const rust = [
  step('cargo test les-motor (release)', 'cargo', ['test', '--release', '--manifest-path', 'engines/motor/Cargo.toml']),
  step('cargo test desktop host', 'cargo', ['test', '--manifest-path', 'apps/desktop/src-tauri/Cargo.toml']),
  step('license check', 'node', ['tools/license-inventory.mjs', '--check']),
];
const unchanged = initialKey === evidenceKey();
const summary = { evidenceKey: unchanged ? initialKey : null, generatedAt: new Date().toISOString(), commit: spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim(),
  dirty: spawnSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim().length > 0, durationS: Math.round((Date.now() - t0) / 1000),
  files: fileRuns.length, node: { exit: ts.status, total: tests.length, passed: count('passed'), failed: count('failed'), skipped: count('skipped'), todo: count('todo') },
  steps: rust, tests, note: 'Executed by the implementer; not independent verification.' };
writeFileSync(join(ROOT, 'docs/validation/test-results.json'), JSON.stringify(summary, null, 2) + '\n');
const problems = [];
if (!unchanged) problems.push('source changed during verification');
if (summary.node.failed) problems.push('failed Node cases');
for (const file of files) if (!tests.some(t => t.file === file)) problems.push(file + ' produced no test cases');
if (ts.status !== 0) problems.push(`node tests exited ${ts.status}`);
if (!tests.length) problems.push('no test results parsed (junit reporter output missing)');
if (declaredTotal !== tests.filter((t) => t.name !== '(file did not produce results)').length) problems.push(`parsed ${tests.length} of ${declaredTotal} junit test cases (parser defect)`);
for (const f of fileRuns) if (f.exit !== 0) problems.push(`${f.file} exited ${f.exit}`);
if (summary.node.skipped) problems.push(`${summary.node.skipped} test(s) SKIPPED — required engines missing: ${[...new Set(tests.filter((t) => t.outcome === 'skipped').map((t) => t.reason))].join('; ')}`);
if (summary.node.todo) problems.push(`${summary.node.todo} todo test(s)`);
for (const s of rust) if (!s.ok) problems.push(`${s.name} failed (exit ${s.exit})`);
console.log(`\nRELEASE GATE: node ${summary.node.passed}/${summary.node.total} passed, ${summary.node.skipped} skipped, ${summary.node.failed} failed; ` +
  rust.map((s) => `${s.name}: ${s.ok ? 'ok' : 'FAILED'}`).join('; '));
if (problems.length) { console.log('RELEASE GATE FAILED:\n- ' + problems.join('\n- ')); process.exitCode = 1; } else console.log('RELEASE GATE PASSED');
