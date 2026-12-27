// Release test gate (T18). Created by AarushLohit.
// Runs every TS/contract/engine test with NO skips allowed (a skipped engine test means the engine was not verified),
// the Rust suites, and the license check. Writes docs/validation/test-results.json (per test: file, name, outcome),
// which tools/probe-capabilities.mjs uses as the ONLY source for "verified" capabilities.
// usage: source tools/les-dev-env.sh && npm run test:release      (exit 0 only if everything ran and passed)
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { evidenceKey } from './test-evidence.mjs';
import { distHasTestCodeTable } from './check-release-config.mjs';
const initialKey = evidenceKey();
const ROOT = fileURLToPath(new URL('..', import.meta.url));
// One node process per test file: node's junit reporter has no per-test file attribute, and the probe maps
// capabilities by file. Discovery is shared with `npm test` (tools/test-files.mjs): the gate cannot drop a directory.
import { testFiles } from './test-files.mjs';
const FULL = process.argv.includes('--full'); // also run desktop E2E and the locale matrix (final integration)
const files = testFiles();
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
// Rust suites run with --nocapture; tests whose prerequisite is missing print `LES-UNRUN: <why>` (or LES-UNRUN-NETWORK for the
// excluded online lane). A test that returned early is therefore counted as UNRUN here, never as passed.
const unrun = [];
const rustStep = (name, args) => {
  const r = spawnSync('cargo', [...args, '--', '--nocapture', '--test-threads=2'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 << 20 });
  const text = (r.stdout ?? '') + (r.stderr ?? '');
  const tail = text.split('\n').filter((l) => /^test result:|FAILED|panicked/.test(l)).slice(-12).join('\n');
  process.stdout.write(tail + '\n');
  for (const m of text.matchAll(/LES-UNRUN(-NETWORK)?: ([^\n]*)/g)) unrun.push({ suite: name, lane: m[1] ? 'network' : 'local', reason: m[2] });
  const ran = [...text.matchAll(/test result: ok\. (\d+) passed/g)].reduce((n, m) => n + Number(m[1]), 0);
  return { name, ok: r.status === 0, exit: r.status, passed: ran };
};
const rust = [
  rustStep('cargo test les-motor (release)', ['test', '--release', '--manifest-path', 'engines/motor/Cargo.toml']),
  rustStep('cargo test desktop host', ['test', '--release', '--manifest-path', 'apps/desktop/src-tauri/Cargo.toml']),
  step('license check', 'node', ['tools/license-inventory.mjs', '--check']),
];
const e2e = [];
if (FULL) {
  e2e.push(step('build desktop (production config, debug, no bundle)', 'bash', ['-c', 'cd apps/desktop && npm run build && cargo tauri build --debug --no-bundle']));
  e2e.push({ name: 'production dist has no E2E test code table', ok: !distHasTestCodeTable(join(ROOT, 'apps/desktop/dist')) });
  e2e.push(step('build E2E app (generated test codes, separate target)', 'node', ['tests/e2e/build-e2e-app.mjs']));
  const out = mkdtempSync(join(tmpdir(), 'les-e2e-gate-'));
  e2e.push(step('desktop E2E (Xvfb)', 'node', ['tests/e2e/run-matrix.mjs', '1', out]));
  e2e.push(step('desktop lock + Word export E2E (Xvfb)', 'xvfb-run', ['-a', '-s', '-screen 0 1600x1000x24', 'env', '-u', 'WAYLAND_DISPLAY', 'GDK_BACKEND=x11', `LES_E2E_OUT=${join(out, 'lock-export')}`, 'node', 'tests/e2e/lock-export.e2e.mjs']));
  e2e.push(step('every practicum in the app E2E (Xvfb)', 'xvfb-run', ['-a', '-s', '-screen 0 1600x1000x24', 'env', '-u', 'WAYLAND_DISPLAY', 'GDK_BACKEND=x11', `LES_E2E_OUT=${join(out, 'practicums')}`, 'node', 'tests/e2e/practicums.e2e.mjs']));
  e2e.push({ ...step('locale matrix x3', 'node', ['tests/e2e/run-matrix.mjs', '3']), locale: true });
}
const unchanged = initialKey === evidenceKey();
const summary = { evidenceKey: unchanged ? initialKey : null, generatedAt: new Date().toISOString(), commit: spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim(),
  dirty: spawnSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim().length > 0, durationS: Math.round((Date.now() - t0) / 1000),
  files: fileRuns.length, node: { exit: ts.status, total: tests.length, passed: count('passed'), failed: count('failed'), skipped: count('skipped'), todo: count('todo') },
  steps: [...rust, ...e2e], unrun, full: FULL, tests, note: 'Executed by the implementer; not independent verification.' };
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
for (const u of unrun.filter((u) => u.lane === 'local')) problems.push(`UNRUN (${u.suite}): ${u.reason}`);
for (const s of [...rust, ...e2e]) if (!s.ok) problems.push(`${s.name} failed (exit ${s.exit})`);
const networkUnrun = unrun.filter((u) => u.lane === 'network');
const releaseMissing = [];
if (!FULL) releaseMissing.push('desktop E2E and locale matrix for this revision (run `npm run test:release -- --full`)');
if (networkUnrun.length) releaseMissing.push(`${networkUnrun.length} online-provisioning test(s) not run (LES_TEST_NETWORK=1 lane)`);
releaseMissing.push('signed installer / updater evidence (not produced locally)');
summary.releaseEligible = false; summary.releaseMissing = releaseMissing; summary.problems = problems;
writeFileSync(join(ROOT, 'docs/validation/test-results.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(`\nLOCAL GATE: node ${summary.node.passed}/${summary.node.total} passed, ${summary.node.skipped} skipped, ${summary.node.failed} failed across ${files.length} files; ` +
  [...rust, ...e2e].map((s) => `${s.name}: ${s.ok ? 'ok' : 'FAILED'}${s.passed ? ` (${s.passed})` : ''}`).join('; ') + `; unrun local: ${unrun.length - networkUnrun.length}, network lane: ${networkUnrun.length}`);
console.log('NOT RELEASE-ELIGIBLE until: ' + releaseMissing.join('; '));
if (problems.length) { console.log('GATE FAILED:\n- ' + problems.join('\n- ')); process.exitCode = 1; } else console.log('LOCAL GATE PASSED (this is not a release approval)');
