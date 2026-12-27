// Repeated, isolated desktop E2E runs across Linux locale configurations (T05/T04). Created by AarushLohit.
// Each run: fresh Xvfb display (xvfb-run -a), fresh isolated HOME/XDG dirs, fresh random WebDriver ports.
// usage: source tools/les-dev-env.sh && node tests/e2e/run-matrix.mjs [runsPerConfig=13] [outDir]
// Writes <outDir>/matrix.json and prints a markdown summary (copy it into docs/validation/).
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, existsSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const PER = Number(process.argv[2] ?? 13);
const OUT = resolve(process.argv[3] ?? mkdtempSync(join(tmpdir(), 'les-e2e-matrix-')));
const E2E = fileURLToPath(new URL('./desktop.e2e.mjs', import.meta.url));
const CONFIGS = [
  { name: 'en_US.UTF-8', env: { LANG: 'en_US.UTF-8' }, unset: ['LC_ALL'] },
  { name: 'LANG=C', env: { LANG: 'C' }, unset: ['LC_ALL'] },
  { name: 'LC_ALL=C.UTF-8', env: { LC_ALL: 'C.UTF-8', LANG: 'C.UTF-8' }, unset: [] },
  { name: 'LC_ALL=C', env: { LC_ALL: 'C', LANG: 'C' }, unset: [] },
];
mkdirSync(OUT, { recursive: true });
const runs = [];
for (let i = 0; i < PER; i++) {
  for (const c of CONFIGS) { // interleaved, so drift over time is not confounded with locale
    const dir = join(OUT, `${String(runs.length + 1).padStart(3, '0')}-${c.name.replace(/[^\w.-]/g, '_')}`);
    const env = { ...process.env, ...c.env, LES_E2E_OUT: dir, GDK_BACKEND: 'x11' };
    for (const k of [...c.unset, 'WAYLAND_DISPLAY']) delete env[k];
    const t0 = Date.now();
    const p = spawnSync('xvfb-run', ['-a', '-s', '-screen 0 1600x1000x24', process.execPath, E2E], { env, encoding: 'utf8', timeout: 240_000 });
    const res = existsSync(join(dir, 'result.json')) ? JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8')) : null;
    const failed = res?.results.filter((r) => !r.ok) ?? [];
    const run = { n: runs.length + 1, config: c.name, exit: p.status, signal: p.signal, ms: Date.now() - t0, ok: p.status === 0 && !!res?.ok,
      passed: res?.passed ?? 0, total: res?.total ?? 0, navigatorLanguage: res?.results.find((r) => r.name.startsWith('locale'))?.v?.navigatorLanguage ?? null,
      failures: failed.map((f) => ({ name: f.name, error: f.error?.slice(0, 400), page: f.page })), dir, stderrTail: p.stderr?.slice(-800) };
    runs.push(run);
    console.log(`${run.ok ? 'PASS' : 'FAIL'} #${run.n} ${c.name} ${run.passed}/${run.total} ${run.ms} ms${failed.length ? ' — ' + failed.map((f) => f.name).join('; ') : ''}${res ? '' : ' (no result.json)'}`);
  }
}
const by = CONFIGS.map((c) => { const r = runs.filter((x) => x.config === c.name); return { config: c.name, runs: r.length, passed: r.filter((x) => x.ok).length, langs: [...new Set(r.map((x) => x.navigatorLanguage))] }; });
const summary = { when: new Date().toISOString(), app: process.env.LES_APP ?? 'apps/desktop/src-tauri/target/e2e-build/debug/lohit-studio', perConfig: PER, total: runs.length, passed: runs.filter((r) => r.ok).length, by, runs };
writeFileSync(join(OUT, 'matrix.json'), JSON.stringify(summary, null, 2));
console.log(`\n| locale config | runs | passed | navigator.language |\n|---|---|---|---|`);
for (const b of by) console.log(`| ${b.config} | ${b.runs} | ${b.passed} | ${b.langs.join(', ')} |`);
console.log(`\nTotal ${summary.passed}/${summary.total} runs passed. Details: ${join(OUT, 'matrix.json')}`);
process.exitCode = summary.passed === summary.total ? 0 : 1;
