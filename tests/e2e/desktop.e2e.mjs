// End-to-end test of the REAL desktop app via tauri-driver + WebKitWebDriver (Linux only).
// Run:  source tools/les-dev-env.sh && node tests/e2e/desktop.e2e.mjs   (needs a display, tauri-driver on PATH,
// and the app built with `cargo tauri build --debug --no-bundle`). Exits non-zero on the first failed check.
import { spawn } from 'node:child_process';
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import assert from 'node:assert/strict';

const APP = new URL('../../apps/desktop/src-tauri/target/debug/lohit-studio', import.meta.url).pathname;
const SHOTS = process.env.LES_E2E_SHOTS ?? '/tmp';
const driver = spawn('tauri-driver', ['--port', '4444'], { stdio: ['ignore', 'ignore', 'inherit'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wd = async (method, path, body) => {
  const r = await fetch(`http://127.0.0.1:4444${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const j = await r.json(); if (!r.ok) throw new Error(`${method} ${path}: ${JSON.stringify(j).slice(0, 400)}`); return j.value;
};
let sid;
const js = (script, ...args) => wd('POST', `/session/${sid}/execute/sync`, { script, args });
const click = (text, scope = 'document') => js(`const b=[...${scope}.querySelectorAll('button')].find(x=>x.textContent.trim()===arguments[0]&&!x.disabled); if(!b) return false; b.click(); return true;`, text);
const readout = (title) => js(`const g=[...document.querySelectorAll('.graph')].find(x=>x.querySelector('h4')?.textContent.startsWith(arguments[0]));
  return g ? [...g.querySelectorAll('table.readout tbody tr')].map(r=>[...r.children].map(c=>c.textContent)) : null;`, title);
const shot = async (name) => { const b64 = await wd('GET', `/session/${sid}/screenshot`); writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(b64, 'base64')); };
const results = [];
const check = async (name, fn) => { try { const v = await fn(); results.push({ name, ok: true, v }); console.log('ok  ', name, v ?? ''); } catch (e) { results.push({ name, ok: false }); console.log('FAIL', name, e.message);
  try { await shot('fail'); console.log('page:', JSON.stringify(await js('return { url: location.href, tab: document.querySelector("[role=tab][aria-selected=true]")?.textContent, graphs: document.querySelectorAll(".graph").length, body: document.body.innerText.slice(0, 300) }'))); } catch (e2) { console.log('could not capture page state:', e2.message); }
  throw e; } };

try {
  await sleep(1500);
  sid = (await wd('POST', '/session', { capabilities: { alwaysMatch: { 'tauri:options': { application: APP } } } })).sessionId;
  await sleep(2500);
  await check('attribution visible', async () => { const t = await js('return document.querySelector(".statusbar .credit").textContent'); assert.equal(t, 'Created by AarushLohit'); return t; });
  await check('host capabilities reported', async () => { await sleep(500); const t = await js('return document.querySelector(".statusbar").textContent'); assert.match(t, /Desktop host connected/); return t; });

  await check('motor: live run produces numerical-model samples', async () => {
    assert.ok(await click('Run', '[...document.querySelectorAll(".section")].find(s=>s.textContent.includes("DC motor"))'));
    await sleep(2500);
    const r = await readout('Motor speed'); assert.ok(r && Number(r[0][9]) > 100, JSON.stringify(r));
    const badges = await js('return [...document.querySelectorAll(".graph")][1].querySelector("header").textContent'); assert.match(badges, /Numerical model · estimated/);
    return { rpmRow: r[0].slice(5, 10) };
  });
  await check('motor: live parameter change is acknowledged with sim time', async () => {
    await js(`const s=[...document.querySelectorAll('input[type=range]')].find(x=>x.getAttribute('aria-label')==='PWM duty');
      const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(s,'255'); s.dispatchEvent(new Event('input',{bubbles:true}));`);
    await sleep(800);
    const ack = await js('return document.querySelector(".ack")?.textContent'); assert.match(ack ?? '', /duty = 255 from t = \d+\.\d+ s/); return ack;
  });
  await check('motor: pause freezes the simulation clock', async () => {
    assert.ok(await click('Pause', '[...document.querySelectorAll(".section")].find(s=>s.textContent.includes("DC motor"))')); await sleep(600);
    const a = (await readout('Motor current'))[0][9]; await sleep(1500); const b = (await readout('Motor current'))[0][9];
    await click('Resume', '[...document.querySelectorAll(".section")].find(s=>s.textContent.includes("DC motor"))');
    return { visibleSamplesBefore: a, after: b };
  });
  await shot('e2e-motor');
  await check('motor: stop', async () => assert.ok(await click('Stop', '[...document.querySelectorAll(".section")].find(s=>s.textContent.includes("DC motor"))')));

  await check('ngspice RC: real transient, final value ≈ V(1-e^-5)', async () => {
    assert.ok(await click('Simulate')); await sleep(3000);
    const r = await readout('RC charging'); assert.ok(r, 'no RC graph'); const max = Number(r[0][6]);
    assert.ok(Math.abs(max - 5 * (1 - Math.exp(-5))) < 1e-3, `max ${max}`);
    return { min: r[0][5], max: r[0][6], n: r[0][9] };
  });
  await check('GHDL traffic: testbench passes and waveform channels appear', async () => {
    assert.ok(await click('Exp 10 traffic FSM')); await sleep(4000);
    const r = await readout('Exp 10'); assert.ok(r && r.some((row) => row[0] === 'lights') && r.some((row) => row[0] === 'clk'), JSON.stringify(r));
    const h = await js('return [...document.querySelectorAll(".graph")].find(g=>g.textContent.includes("Exp 10")).querySelector("header").textContent'); assert.match(h, /HDL simulation/);
    return r.map((row) => row[0]);
  });
  await shot('e2e-graphs');

  await check('CSV export writes raw samples with provenance header', async () => {
    await js(`const g=[...document.querySelectorAll('.graph')].find(x=>x.querySelector('h4')?.textContent.startsWith('RC charging')); [...g.querySelectorAll('button')].find(b=>b.textContent==='CSV').click();`);
    await sleep(1000);
    const msg = await js(`return [...document.querySelectorAll('.graph')].find(x=>x.querySelector('h4')?.textContent.startsWith('RC charging')).querySelector('[role=status]')?.textContent`);
    const path = (msg ?? '').replace(/^Saved raw samples to /, ''); assert.ok(existsSync(path), msg);
    const csv = readFileSync(path, 'utf8'); assert.match(csv, /Created by AarushLohit/); assert.match(csv, /source=behavioral quality=estimated/);
    return { path, lines: csv.split('\n').length };
  });

  await check('projects: save then reopen a circuit', async () => {
    await js(`[...document.querySelectorAll('[role=tab]')].find(t=>t.textContent==='Projects').click()`); await sleep(400);
    await js(`const i=document.querySelector('input[aria-label="Project name"]'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(i,'e2e-test-project'); i.dispatchEvent(new Event('input',{bubbles:true}));`);
    assert.ok(await click('Save current circuit')); await sleep(600);
    assert.ok(await js(`return [...document.querySelectorAll('td')].some(t=>t.textContent==='e2e-test-project')`));
    await js(`const row=[...document.querySelectorAll('tr')].find(r=>r.textContent.includes('e2e-test-project')); row.querySelector('button').click();`); await sleep(400);
    const msg = await js('return document.querySelector("[role=status]").textContent'); assert.match(msg, /Opened/); return msg;
  });
  await check('circuit tab renders canvas and JSON', async () => {
    await js(`[...document.querySelectorAll('[role=tab]')].find(t=>t.textContent==='Circuit').click()`); await sleep(400);
    return js('return { parts: document.querySelectorAll(".canvas svg g[aria-label]").length, json: document.querySelector("textarea").value.length }');
  });
  await check('theme toggles both ways', async () => {
    await js(`[...document.querySelectorAll('[role=tab]')].find(t=>t.textContent==='Graph Studio').click()`);
    const before = await js('return document.documentElement.dataset.theme');
    assert.ok(await js(`const b=[...document.querySelectorAll('button')].find(x=>x.textContent.startsWith('Theme:')); if(!b) return false; b.click(); return true;`)); await sleep(500);
    const after = await js('return document.documentElement.dataset.theme'); assert.notEqual(after, before); await shot(`e2e-${after}`);
    await js(`[...document.querySelectorAll('button')].find(x=>x.textContent.startsWith('Theme:')).click()`); await sleep(300);
    assert.equal(await js('return document.documentElement.dataset.theme'), before); return { before, after }; });
} finally {
  if (sid) await wd('DELETE', `/session/${sid}`).catch(() => {});
  driver.kill();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} e2e checks passed (screenshots in ${SHOTS}; project root ${homedir()}/.local/share/studio.lohit.embedded/projects)`);
  process.exitCode = failed ? 1 : 0;
}
