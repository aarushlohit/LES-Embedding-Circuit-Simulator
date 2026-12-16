// Release test gate (T18). Created by AarushLohit.
// Runs every TS/contract/engine test with NO skips allowed (a skipped engine test means the engine was not verified),
// the Rust suites, and the license check. Writes docs/validation/test-results.json (per test: file, name, outcome),
// which tools/probe-capabilities.mjs uses as the ONLY source for "verified" capabilities.
// usage: source tools/les-dev-env.sh && npm run test:release      (exit 0 only if everything ran and passed)
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const GLOBS = ['packages/*/test/*.test.ts', 'engines/*/test/*.test.ts', 'tests/*/*.test.ts', 'apps/*/test/*.test.ts'];
const junit = join(mkdtempSync(join(tmpdir(), 'les-release-')), 'junit.xml');
const t0 = Date.now();
const ts = spawnSync('node', ['--test', '--test-concurrency=1', '--test-reporter=spec', '--test-reporter-destination=stdout',
  '--test-reporter=junit', `--test-reporter-destination=${junit}`, ...GLOBS], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'inherit', 'inherit'], shell: false });

// junit: <testcase name=".." classname=".." file=".."> with optional <skipped/> / <failure>
const xml = (() => { try { return readFileSync(junit, 'utf8'); } catch { return ''; } })();
const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const tests = [];
// attribute values may contain an unescaped ">" (node's junit reporter writes "a -> b" literally): match quoted values whole
for (const m of xml.matchAll(/<testcase\b((?:"[^"]*"|[^>"])*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) {
  const attr = (k) => { const a = new RegExp(`\\b${k}="([^"]*)"`).exec(m[1]); return a ? unesc(a[1]) : null; };
  const body = m[3] ?? '';
  const outcome = /<skipped\b/.test(body) ? 'skipped' : /<failure\b/.test(body) ? 'failed' : /<todo\b/i.test(body) ? 'todo' : 'passed';
  const skipMsg = /<skipped[^>]*message="([^"]*)"/.exec(body);
  tests.push({ file: (attr('file') ?? '').replace(ROOT, ''), name: attr('name'), outcome, ...(skipMsg ? { reason: unesc(skipMsg[1]) } : {}) });
}
const count = (o) => tests.filter((t) => t.outcome === o).length;
const step = (name, cmd, args) => { const r = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit' }); return { name, ok: r.status === 0, exit: r.status }; };
const rust = [
  step('cargo test les-motor (release)', 'cargo', ['test', '--release', '--manifest-path', 'engines/motor/Cargo.toml']),
  step('cargo test desktop host', 'cargo', ['test', '--manifest-path', 'apps/desktop/src-tauri/Cargo.toml']),
  step('license check', 'node', ['tools/license-inventory.mjs', '--check']),
];
const summary = { generatedAt: new Date().toISOString(), commit: spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim(),
  dirty: spawnSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim().length > 0, durationS: Math.round((Date.now() - t0) / 1000),
  node: { exit: ts.status, total: tests.length, passed: count('passed'), failed: count('failed'), skipped: count('skipped'), todo: count('todo') },
  steps: rust, tests, note: 'Executed by the implementer; not independent verification.' };
writeFileSync(join(ROOT, 'docs/validation/test-results.json'), JSON.stringify(summary, null, 2) + '\n');
const problems = [];
if (ts.status !== 0) problems.push(`node tests exited ${ts.status}`);
if (!tests.length) problems.push('no test results parsed (junit reporter output missing)');
const declared = (xml.match(/<testcase\b/g) ?? []).length;
if (declared !== tests.length) problems.push(`parsed ${tests.length} of ${declared} junit test cases (parser defect)`);
if (summary.node.skipped) problems.push(`${summary.node.skipped} test(s) SKIPPED — required engines missing: ${[...new Set(tests.filter((t) => t.outcome === 'skipped').map((t) => t.reason))].join('; ')}`);
if (summary.node.todo) problems.push(`${summary.node.todo} todo test(s)`);
for (const s of rust) if (!s.ok) problems.push(`${s.name} failed (exit ${s.exit})`);
console.log(`\nRELEASE GATE: node ${summary.node.passed}/${summary.node.total} passed, ${summary.node.skipped} skipped, ${summary.node.failed} failed; ` +
  rust.map((s) => `${s.name}: ${s.ok ? 'ok' : 'FAILED'}`).join('; '));
if (problems.length) { console.log('RELEASE GATE FAILED:\n- ' + problems.join('\n- ')); process.exitCode = 1; } else console.log('RELEASE GATE PASSED');
