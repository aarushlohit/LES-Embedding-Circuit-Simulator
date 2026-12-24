// The tutorial site builds from the app's own labs, every link resolves, and every prompt carries the full context. Created by AarushLohit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { build } from '../../website/build.mjs';
import { exampleById } from '../../apps/desktop/src/examples.ts';
import { importWokwi } from '../../packages/circuit/index.ts';
import { Simulation } from '../../packages/sim/sim.ts';

const out = mkdtempSync(join(tmpdir(), 'les-site-')); test.after(() => rmSync(out, { recursive: true, force: true }));
const { prompts } = await build(out) as { prompts: Record<string, string> };
const read = (p: string) => readFileSync(join(out, p), 'utf8');
const files = (d = out): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? files(p) : [p]; });
const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

test('all 15 practicums have a full page: circuit or figure, code, output, prompt and credit', () => {
  for (let n = 1; n <= 15; n++) { const h = read(`practicum-${n}/index.html`);
    for (const id of ['learn', 'idea', 'circuit', 'code', 'walk', 'try', 'output', 'wrong', 'viva', 'safety']) assert.ok(h.includes(`<section id="${id}">`), `${n}: ${id}`);
    assert.match(h, /<svg class="(circuit|fig)"/); assert.match(h, /Created by AarushLohit/); assert.doesNotMatch(h, /[>:,(] ?undefined[<,)"]|NaN|\[object/); }
});
test('the prompt on the page is the prompt.md file, with goal, code, output and a place for the question', () => {
  for (let n = 1; n <= 15; n++) { const shown = unesc(/id="agent-prompt">([\s\S]*?)<\/pre>/.exec(read(`practicum-${n}/index.html`))![1]); assert.equal(shown, prompts[n]); assert.equal(read(`practicum-${n}/prompt.md`), `${prompts[n]}\n`);
    for (const h of ['## How to help me', '## Goal', '## Code', '## Known good output', '## Common problems', '## My question']) assert.ok(shown.includes(h), `${n}: ${h}`); assert.doesNotMatch(shown, /: undefined$|\(undefined\)|\[object/m); }
});
test('sketches and circuits are the app’s own: the prompt holds the exact code, and the circuit file imports with no warnings', () => {
  for (const n of [1, 2, 3, 4, 5, 6, 12, 13, 14, 15]) { const ex = exampleById(`lab${n}`); assert.ok(prompts[n].includes(ex.sketch.trimEnd()), `${n} sketch`);
    const json = /```json\n([\s\S]*?)\n```/.exec(prompts[n])![1]; assert.deepEqual(JSON.parse(json), ex.circuit); const r = importWokwi(json); assert.ok(r.ok && r.diagnostics.length === 0, `${n} circuit`); }
});
test('recorded output still matches the simulator (Practicums 1, 4 and 13)', () => {
  const cap = JSON.parse(readFileSync(new URL('../../website/captured.json', import.meta.url), 'utf8'));
  for (const n of [1, 4, 13]) { const ex = exampleById(`lab${n}`); const r = importWokwi(JSON.stringify(ex.circuit)); assert.ok(r.ok); const s = new Simulation(r.circuit, ex.sketch); for (let t = 40_000; t <= 1_500_000; t += 40_000) s.advance(t); assert.ok(s.serial.includes(cap[n].run[0].lines[0]), `${n}: ${cap[n].run[0].lines[0]}`); }
});
test('every internal link and anchor resolves; nothing is loaded from another site', () => {
  for (const f of files().filter((x) => x.endsWith('.html') && !x.endsWith('404.html'))) { const h = readFileSync(f, 'utf8');
    for (const [, url] of h.matchAll(/(?:href|src)="([^"]+)"/g)) { if (/^https?:/.test(url)) continue; const [p, hash] = url.split('#'); let t = p ? join(dirname(f), p) : f; if (statSync(t, { throwIfNoEntry: false })?.isDirectory()) t = join(t, 'index.html'); assert.ok(existsSync(t), `${f}: ${url}`); if (hash) assert.ok(readFileSync(t, 'utf8').includes(`id="${hash}"`), `${f}: ${url}`); }
    assert.doesNotMatch(h, /<(?:script|img|iframe)[^>]+src="https?:/); assert.doesNotMatch(h, /<link rel="stylesheet" href="https?:/);
    const ids = [...h.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]); assert.equal(new Set(ids).size, ids.length, `${f}: duplicate ids ${ids.filter((x, i) => ids.indexOf(x) !== i)}`); }
});
test('nothing private is published: no practicum codes, emails or local paths', () => {
  for (const f of files()) assert.doesNotMatch(readFileSync(f, 'utf8'), /[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}|\/home\/|@gmail|AIza|GOCSPX/, f);
});
test('every page ends with the author, and the chalk fonts ship with their licences', () => {
  for (const f of files().filter((x) => x.endsWith('.html') && !x.endsWith('404.html'))) { const h = readFileSync(f, 'utf8'); const a = h.slice(h.indexOf('<section id="author"')); assert.match(a, /class="author-name">Lohit</, f); assert.match(a, /<img class="author-photo" src="[.\/]*author\.jpg"/, f);
    assert.deepEqual([...a.matchAll(/<li>([^<]+)<\/li>/g)].map((m) => m[1]), ['Ethical Hacker', 'FDE', 'Opensource Dev', '2nd year Student @ Karunya', 'Aspiring CEO!'], f); }
  for (const [, url] of read('style.css').matchAll(/url\('([^']+)'\)/g)) assert.ok(existsSync(join(out, url)), url); assert.equal((read('font-licenses.txt').match(/SIL OPEN FONT LICENSE Version 1\.1/g) ?? []).length, 2);
});
test('every page has the theme button, and Paper is applied before the first paint', () => {
  for (const f of files().filter((x) => x.endsWith('.html') && !x.endsWith('404.html'))) { const h = readFileSync(f, 'utf8'); assert.equal((h.match(/id="theme"/g) ?? []).length, 1, f); assert.ok(h.indexOf("les-site-theme") > 0 && h.indexOf("les-site-theme") < h.indexOf('rel="stylesheet"'), f); }
  assert.match(read('style.css'), /\[data-theme='paper'\] \{ --page/);
});
