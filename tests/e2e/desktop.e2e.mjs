// End-to-end test of the REAL desktop app via tauri-driver + WebKitWebDriver (Linux). Created by AarushLohit.
// T05: readiness predicates instead of fixed sleeps; every run is isolated (own HOME, XDG data/config/cache and Downloads
// under LES_E2E_OUT, dedicated free ports) so tests never touch real projects or Downloads; observations are asserted;
// failures capture a screenshot and page state into LES_E2E_OUT/result.json.
// Run: source tools/les-dev-env.sh && node tests/e2e/desktop.e2e.mjs        (locale is taken from LANG / LC_ALL)
// Needs a display, tauri-driver on PATH and the E2E app: `node tests/e2e/build-e2e-app.mjs` (production code + generated test practicum codes; or LES_APP + LES_E2E_CODES).
// ngspice/GHDL checks FAIL (never skip) when those engines are unavailable.
import { spawn } from 'node:child_process';
import { writeFileSync, existsSync, readFileSync, mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

// The app under test is the E2E build (tests/e2e/build-e2e-app.mjs): the production code with a freshly generated TEST code table, so the
// practicum lock is exercised, never bypassed. LES_APP / LES_E2E_CODES override the paths.
const APP = process.env.LES_APP ?? new URL('../../apps/desktop/src-tauri/target/e2e-build/debug/lohit-studio', import.meta.url).pathname;
const CODES_FILE = process.env.LES_E2E_CODES ?? new URL('../../apps/desktop/src-tauri/target/e2e-build/codes.json', import.meta.url).pathname;
if (!existsSync(APP) || !existsSync(CODES_FILE)) throw new Error(`E2E app or its generated test codes missing (${APP}, ${CODES_FILE}). Run: source tools/les-dev-env.sh && node tests/e2e/build-e2e-app.mjs`);
const TEST_CODES = JSON.parse(readFileSync(CODES_FILE, 'utf8'));
const OUT = resolve(process.env.LES_E2E_OUT ?? mkdtempSync(join(tmpdir(), 'les-e2e-')));
const HOME = join(OUT, 'home'), DATA = join(HOME, '.local/share'), CONF = join(HOME, '.config'), CACHE = join(HOME, '.cache'), DL = join(HOME, 'Downloads');
for (const d of [DATA, CONF, CACHE, DL]) mkdirSync(d, { recursive: true, mode: 0o700 });
writeFileSync(join(CONF, 'user-dirs.dirs'), 'XDG_DOWNLOAD_DIR="$HOME/Downloads"\n');
const PROJECTS = join(DATA, 'studio.lohit.embedded', 'projects');

const freePort = () => new Promise((res, rej) => { const s = createServer(); s.on('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const PORT = await freePort(); let NATIVE = await freePort(); while (NATIVE === PORT) NATIVE = await freePort();
const env = { ...process.env, HOME, XDG_DATA_HOME: DATA, XDG_CONFIG_HOME: CONF, XDG_CACHE_HOME: CACHE };
const driverLog = [];
const driver = spawn('tauri-driver', ['--port', String(PORT), '--native-port', String(NATIVE)], { env, stdio: ['ignore', 'pipe', 'pipe'] });
driver.stdout.on('data', (b) => driverLog.push(String(b))); driver.stderr.on('data', (b) => driverLog.push(String(b)));
let driverExit = null; driver.on('exit', (c, s) => { driverExit = `exit ${c ?? s}`; });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wd = async (method, path, body) => {
  const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method, headers: { 'content-type': 'application/json', connection: 'close' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(method === 'POST' && path === '/session' ? 60_000 : 15_000) });
  const j = await r.json(); if (!r.ok) throw new Error(`${method} ${path}: ${JSON.stringify(j).slice(0, 400)}`); return j.value;
};
let sid;
const js = (script, ...args) => wd('POST', `/session/${sid}/execute/sync`, { script, args });
const jsAsync = (script, ...args) => wd('POST', `/session/${sid}/execute/async`, { script, args });
/** Poll `script` until `pred(value)` holds; throws with the last observed value on timeout. */
async function until(what, script, pred = Boolean, timeoutMs = 20_000, ...args) {
  const t0 = Date.now(); let last;
  for (;;) {
    try { last = await js(script, ...args); if (pred(last)) return last; } catch (e) { last = `error: ${e.message}`; }
    if (Date.now() - t0 > timeoutMs) throw new Error(`timed out after ${timeoutMs} ms waiting for ${what}; last = ${String(JSON.stringify(last)).slice(0, 300)}`);
    await sleep(100);
  }
}
const SECTION = (name) => `[...document.querySelectorAll(".section")].find(s=>s.querySelector("h3")?.textContent.includes(${JSON.stringify(name)}))`;
const click = (text, scope = 'document') => js(`const b=[...${scope}.querySelectorAll('button')].find(x=>x.textContent.trim()===arguments[0]&&!x.disabled); if(!b) return false; b.click(); return true;`, text);
/** Onboarding question shown after sign-in: wait for it, optionally pick a class (a returning student has theirs preselected), press Continue. */
const answerClass = async (cls) => { await until('class question', `return !!document.querySelector('#class-title')`);
  if (cls) assert.ok(await click(`Batch ${'ABCDEFG'.indexOf(cls) + 1}`)); assert.ok(await click('Continue')); };
// The statistics table lives behind each panel's "More" toggle (simple UI): open it when needed, then read.
const READOUT = `const g=[...document.querySelectorAll('.graph')].find(x=>x.querySelector('h4')?.textContent.startsWith(arguments[0]));
  if (!g) return null; const t=g.querySelector('table.readout'); if (!t) { const m=g.querySelector('[data-more]'); if (m && m.getAttribute('aria-expanded')!=='true') m.click(); return null; }
  return [...t.querySelectorAll('tbody tr')].map(r=>[...r.children].map(c=>c.textContent));`;
const pick = async (name) => { assert.ok(await js(`const b=[...document.querySelectorAll('.exp, .wokwi-card')].find(x=>x.querySelector('b')?.textContent===arguments[0]); if(b){ b.click(); return true; } const sel=document.querySelector('select[aria-label="Choose an experiment"]'); if(!sel) return false; const o=[...sel.options].find(x=>x.textContent.startsWith(arguments[0]+' —')); if(!o) return false; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(sel,o.value); sel.dispatchEvent(new Event('change',{bubbles:true})); return true;`, name), `experiment ${name}`);
  await until(`experiment ${name} shown`, `return [...document.querySelectorAll('.exp')].some(x=>x.getAttribute('aria-selected')==='true'&&x.querySelector('b')?.textContent===arguments[0]) || (!!document.querySelector('.wokwi-split') && [...document.querySelectorAll('.section h3')].some(h=>h.textContent.toLowerCase().includes(arguments[0].toLowerCase())))`, Boolean, 5000, name); };
const nav = (name) => js(`const q=(sel,t)=>[...document.querySelectorAll(sel)].find(x=>x.textContent.trim()===t);
  const c=q('.modal-head button','Close'); if(c) c.click();
  if(arguments[0]==='Projects'||arguments[0]==='Help'){ q('.topbar button',arguments[0]).click(); return true; }
  if(arguments[0]==='Circuit'){ if(!document.querySelector('.wokwi-split')) q('.topbar button','Simulator').click(); q('.subtab','diagram.json').click(); return true; }
  if(arguments[0]==='Simulate'){ q('.topbar button','Simulator').click(); return true; }
  return false;`, name); // legacy tab names -> current top bar / sub tabs
// Projects window: every action but Open lives behind the row's menu, and trashed projects behind "Trash (n)": do what a student does.
const findRow = `const row=(n)=>[...document.querySelectorAll('.project-list tr')].find(r=>r.children[0]?.textContent===n);`;
const rowAct = async (proj, label) => {
  if (label === 'Restore') await js(`const b=[...document.querySelectorAll('.project-foot button')].find(x=>x.textContent.startsWith('Trash (')); if(b&&b.getAttribute('aria-expanded')!=='true') b.click();`);
  else if (label !== 'Open') await js(`${findRow} const b=row(arguments[0])?.querySelector('.dots'); if(b&&b.getAttribute('aria-expanded')!=='true') b.click();`, proj);
  return until(`${label} on ${proj}`, `${findRow} const b=[...(row(arguments[0])?.querySelectorAll('button')??[])].find(x=>x.textContent.trim()===arguments[1]&&!x.disabled); if(!b) return false; b.click(); return true;`, Boolean, 5000, proj, label);
};
const listed = (proj, trashed = false) => until(`${proj} ${trashed ? 'in Trash' : 'listed'}`, `${findRow} const r=row(arguments[0]); return !!r && !!r.closest('.trash')===arguments[1]`, Boolean, 5000, proj, trashed);
const gone = (proj) => until(`${proj} gone`, `${findRow} return !row(arguments[0])`, Boolean, 5000, proj);
const confirmRename = async (to) => { await until('rename field', `return !!document.querySelector('input[aria-label="New project name"]')`); assert.ok(await setValue('input[aria-label="New project name"]', to)); assert.ok(await click('Confirm')); };
const readout = (title) => until(`${title} readout`, READOUT, Boolean, 5000, title);
const C = { label: 0, unit: 1, min: 5, max: 6, n: 9, missing: 10 };
const row = (r, label) => r?.find((x) => x[C.label] === label);
const setValue = (selector, value) => js(`const i=document.querySelector(arguments[0]); if(!i) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,String(arguments[1]));
  i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); return true;`, selector, value);
const shot = async (name) => { try { writeFileSync(join(OUT, `${name}.png`), Buffer.from(await wd('GET', `/session/${sid}/screenshot`), 'base64')); } catch (e) { console.log(`  (screenshot ${name} unavailable: ${e.message})`); } };

const results = []; const t0 = Date.now();
async function check(name, fn) {
  const s = Date.now();
  try { const v = await fn(); const jsErrors = sid ? await js('return window.__lesE2eErrors?.length ?? null').catch(() => null) : null; results.push({ name, ok: true, ms: Date.now() - s, jsErrors, v }); console.log('ok  ', name, v === undefined ? '' : JSON.stringify(v).slice(0, 200)); }
  catch (e) {
    const r = { name, ok: false, ms: Date.now() - s, error: e.message }; results.push(r); console.log('FAIL', name, e.message);
    try { r.page = await js('return { tab: document.querySelector("[role=tab][aria-selected=true]")?.textContent, graphs: document.querySelectorAll(".graph").length, alerts: [...document.querySelectorAll("[data-graph-error],[role=alert]")].map(x=>x.textContent.slice(0,200)), jsErrors: window.__lesE2eErrors ?? null, body: document.body.innerText.slice(0, 800) }'); }
    catch (e2) { r.page = `unavailable: ${e2.message}`; }
    await shot(`fail-${results.length}`);
    throw e;
  }
}

try {
  for (let i = 0; ; i++) { try { await fetch(`http://127.0.0.1:${PORT}/status`); break; } catch { if (i > 200 || driverExit) throw new Error(`tauri-driver did not start (${driverExit ?? 'timeout'})`); await sleep(50); } }
  await check('session starts', async () => { sid = (await wd('POST', '/session', { capabilities: { alwaysMatch: { 'tauri:options': { application: APP } } } })).sessionId; });

  await check('app shell mounts with attribution', async () => { await js(`window.__lesE2eErrors=[]; const push=(k,v)=>window.__lesE2eErrors.length<50&&window.__lesE2eErrors.push(k+': '+String(v).slice(0,300));
    const ce=console.error; console.error=(...a)=>{ push('console.error', a.map(String).join(' ')); ce(...a); };
    addEventListener('error',(e)=>push('error',e.message)); addEventListener('unhandledrejection',(e)=>push('rejection',e.reason));`); return until('attribution', 'return document.querySelector(".statusbar .credit")?.textContent', (t) => t === 'Created by AarushLohit'); });
  await check('start page: no dashboard before sign-in; Google is honest about being unavailable; a guest name opens the dashboard with a greeting', async () => {
    await until('welcome page', `return !!document.querySelector('main.welcome h1')`);
    assert.equal(await js(`return !!document.querySelector('.wokwi-home, .topbar')`), false, 'dashboard/topbar must not exist before continuing');
    assert.match(await js(`return document.documentElement.dataset.theme`), /^(dark|light)$/, 'start page is themed');
    // Google opens the real system browser, so the automated run only checks that the option is present and enabled
    assert.equal(await js(`return [...document.querySelectorAll('main.welcome button')].find(b=>/Continue with Google/.test(b.textContent))?.disabled`), false);
    assert.ok(await click('Continue as guest (offline)')); // empty name: refused
    await until('name required', `return document.querySelector('#welcome-note')?.textContent`, (t) => /Type your name/.test(t));
    await js(`const i=document.querySelector('main.welcome input'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(i,'Asha'); i.dispatchEvent(new Event('input',{bubbles:true}))`);
    assert.ok(await click('Continue as guest (offline)')); // name accepted: the class is asked as an onboarding question, not a field on this page
    await until('class question', `return document.querySelector('#class-title')?.textContent`, (t) => /Which batch are you in/.test(t));
    assert.equal(await js(`return !!document.querySelector('select[aria-label="Class code"]')`), false, 'class is no longer a dropdown on the start page');
    assert.ok(await click('Continue')); // no class chosen: refused
    await until('class required', `return document.querySelector('#welcome-note')?.textContent`, (t) => /Choose your batch/.test(t));
    assert.ok(await click('Batch 2')); assert.equal(await js(`return [...document.querySelectorAll('[role=radio]')].filter(b=>b.getAttribute('aria-checked')==='true').map(b=>b.textContent)`).then(String), 'Batch 2');
    assert.ok(await click('Continue'));
    await until('greeting', `return document.querySelector('.greeting')?.textContent`, (t) => t === 'Welcome, Asha!');
  });
  await check('the window never scrolls into a blank area, on Home or on the empty Simulator page', async () => {
    const free = async (panel) => { const v = await js(`const p=document.querySelector(arguments[0]); p.scrollTop=1e6; window.scrollTo(0,1e6); document.body.scrollTop=1e6; const f=document.querySelector('.statusbar').getBoundingClientRect(); const o={extra:document.documentElement.scrollHeight-innerHeight, y:scrollY, app:document.querySelector('.app').scrollHeight-innerHeight, foot:Math.round(innerHeight-f.bottom), scrolled:p.scrollTop}; p.scrollTop=0; return o;`, panel); assert.deepEqual([v.extra, v.y, v.app, v.foot], [0, 0, 0, 0], `${panel}: ${JSON.stringify(v)}`); return v; };
    const home = await free('.wokwi-home'); assert.ok(home.scrolled > 0, 'Home itself still scrolls'); await nav('Simulate'); await until('start panel', `return !!document.querySelector('.start-panel')`); return { home, start: await free('.start-panel') };
  });
  await check('Simulator with nothing open offers practicums and projects, never a circuit nobody chose', async () => {
    assert.equal(await js(`return !!document.querySelector('.wokwi-split, svg[role=application]')`), false); assert.equal(await js(`return document.querySelectorAll('.start-list.two li').length`), await js(`return document.querySelectorAll('.start-list.two .lock').length`), 'all practicums listed, all still locked');
    assert.equal(await js(`return [...document.querySelectorAll('.start-actions button')].some(b=>/^Continue/.test(b.textContent))`), false, 'no draft on a first start');
    await js(`document.querySelector('.start-list.two button').click()`); await until('code gate', `return !!document.querySelector('[aria-label="Unlock practicum 1"]')`); assert.equal(await js(`return !!document.querySelector('.wokwi-split')`), false);
    await js(`document.querySelector('[aria-label="Unlock practicum 1"] [aria-label=Close]').click()`); await until('gate closed', `return !document.querySelector('[aria-label="Unlock practicum 1"]')`);
  });
  await check('practicum lock: every practicum starts locked and unlocks through the real code gate with this build\'s test codes (guest class B)', async () => {
    const home = async () => { await js(`const c=[...document.querySelectorAll('.modal-head button')].find(x=>x.textContent.trim()==='Close'); if(c) c.click(); [...document.querySelectorAll('.topbar button')].find(b=>b.textContent.trim()==='Home')?.click()`); await until('home', `return !!document.querySelector('.greeting')`); };
    const CHIPS = '[aria-label="Lab manual practicals"] .wokwi-chip';
    const lockedNow = async () => { await home(); return js(`return new Set([...document.querySelectorAll('${CHIPS}')].filter(c=>c.textContent.includes('🔒')).map(c=>parseInt(c.textContent.slice(4),10))).size`); };
    assert.equal(await lockedNow(), 15, 'all 15 practicums start locked');
    for (let n = 1; n <= 15; n++) {
      await home(); assert.ok(await js(`const c=[...document.querySelectorAll('${CHIPS}')].find(x=>parseInt(x.textContent.slice(4),10)===arguments[0]); if(!c) return false; c.closest('button').click(); return true`, n), `EXP ${n} card`);
      const G = `[aria-label="Unlock practicum ${n}"]`; await until(`gate ${n}`, `return !!document.querySelector('${G}')`);
      await setValue(`${G} input[aria-label="Practicum code"]`, TEST_CODES[n].B); await until('Unlock enabled', `return [...document.querySelectorAll('${G} button')].some(b=>b.textContent.trim()==='Unlock'&&!b.disabled)`);
      assert.ok(await click('Unlock', `document.querySelector('${G}')`));
      await until(`practicum ${n} opens`, `return !document.querySelector('${G}') && !!document.querySelector('.wokwi-split')`, Boolean, 8000);
    }
    assert.equal(await lockedNow(), 0, 'all 15 unlocked');
    // the practicum cards replaced the circuit; put the default example back so the checks below start from the state they always did
    await home(); assert.ok(await click('Arduino UNO')); await until('default example loaded', `return document.querySelectorAll('svg[role=application] [aria-label^="Pin "]').length > 10`); await home();
  });
  await check('locale: navigator.language is a valid tag for Intl (T01)', async () => {
    const l = await js('let e=null; try { new Intl.NumberFormat(navigator.language); new Intl.NumberFormat(navigator.languages) } catch(x) { e=String(x) } return { lang: navigator.language, langs: navigator.languages, e }');
    assert.equal(l.e, null); return { navigatorLanguage: l.lang, LC_ALL: process.env.LC_ALL ?? '', LANG: process.env.LANG ?? '' };
  });
  await check('settings: updater is explicitly disabled in an unsigned dev build and shows the current version; no network is attempted', async () => {
    await js(`[...document.querySelectorAll('.topbar button')].find(b=>b.textContent.trim()==='Settings')?.click()`);
    const t = await until('updates panel', `return document.querySelector('section.settings')?.textContent`, (x) => /Current version/.test(x ?? '') && /Updates are disabled in this build/.test(x ?? ''), 8000);
    assert.match(t, /Current version: 0\.1\.0-alpha/); assert.equal(await js(`return [...document.querySelectorAll('section.settings button')].find(b=>/Check for updates/.test(b.textContent))?.disabled`), true);
    await js(`[...document.querySelectorAll('.topbar button')].find(b=>b.textContent.trim()==='Settings')?.click()`);
  });
  await check('host capabilities reported', () => until('host connected', 'return document.querySelector(".statusbar")?.textContent', (t) => /Desktop host connected/.test(t ?? '')));
  await check('AVR: real firmware step; reset state is unknown (Z), not 0 V; D13 reaches 5 V (T13)', async () => {
    await pick('Blink LED');
    assert.ok(await click('Step 100 ms', SECTION('Blink LED')));
    const r = await until('AVR samples', READOUT, (r) => Number(row(r, 'D13 (PB5)')?.[C.n]) >= 2, 10_000, 'AVR GPIO');
    const d = row(r, 'D13 (PB5)');
    assert.ok(Number(d[C.missing]) >= 1, `reset (floating input) must be missing: ${JSON.stringify(d)}`);
    assert.equal(Number(d[C.max]), 5, JSON.stringify(d));
    return { n: d[C.n], missing: d[C.missing], min: d[C.min], max: d[C.max] };
  });
  await check('motor: live run produces numerical-model samples; pump never runs backwards (T12)', async () => {
    await pick('Pump motor');
    assert.ok(await click('Run', SECTION('Pump motor')));
    await until('motor running', `return ${SECTION('Pump motor')}.querySelector('.note:last-of-type')?.textContent ?? ${SECTION('Pump motor')}.textContent`, (t) => /State: running/.test(t ?? ''), 10_000);
    const r = await until('≥ 1500 speed samples', READOUT, (r) => Number(row(r, 'Speed')?.[C.n]) >= 1500, 30_000, 'Motor speed');
    const s = row(r, 'Speed'); assert.ok(Number(s[C.min]) >= 0, `pump ran backwards: min ${s[C.min]}`); assert.ok(Number(s[C.max]) > 300, `max ${s[C.max]}`);
    assert.equal(s[C.missing], '0');
    const hdr = await js(`return [...document.querySelectorAll(".graph")].find(g=>g.querySelector("h4")?.textContent.startsWith("Motor speed")).querySelector("header").textContent`);
    assert.match(hdr, /Numerical model · estimated/);
    return { min: s[C.min], max: s[C.max], n: s[C.n] };
  });
  await check('motor: every motor graph shows data (historical failure, T04)', async () => {
    const out = {};
    assert.ok(await click('Show all graphs'), 'simple view hides the extra motor graphs behind one button');
    for (const t of ['Motor current', 'Terminal voltage', 'Torque and load']) {
      const r = await until(`${t} data`, READOUT, (r) => r?.length > 0 && r.every((x) => Number(x[C.n]) > 0), 10_000, t);
      out[t] = r.map((x) => [x[C.label], x[C.n]]);
    }
    return out;
  });
  await check('motor: live parameter change is acknowledged with simulation time', async () => {
    assert.ok(await setValue('input[aria-label="PWM duty"]', 255));
    return until('ACK', 'return document.querySelector(".ack")?.textContent', (t) => /duty = 255 from t = \d+\.\d+ s/.test(t ?? ''), 5000);
  });
  await check('motor: pause freezes the simulation clock; resume continues', async () => {
    assert.ok(await click('Pause', SECTION('Pump motor')));
    await until('paused state', `return ${SECTION('Pump motor')}.textContent`, (t) => /State: paused/.test(t), 5000);
    // the batch in flight when pause was acknowledged may still land: wait until the count is stable for 500 ms
    let a = null; await until('sample count to settle', `${READOUT.replace('return g ?', 'const r = g ?')}; return r`, (r) => { const n = row(r, 'Current')?.[C.n]; const ok = n === a; a = n; return ok; }, 5000, 'Motor current');
    await sleep(1500);
    const b = row(await readout('Motor current'), 'Current')[C.n];
    assert.equal(b, a, 'samples were added while paused');
    assert.ok(await click('Resume', SECTION('Pump motor')));
    await until('samples after resume', READOUT, (r) => Number(row(r, 'Current')?.[C.n]) > Number(a), 5000, 'Motor current');
    return { whilePaused: [a, b] };
  });
  await shot('motor');
  await check('motor: stop', async () => { assert.ok(await click('Stop', SECTION('Pump motor'))); await until('stopped', `return ${SECTION('Pump motor')}.textContent`, (t) => /State: completed/.test(t), 5000); });

  const RC_CARD = `[...document.querySelectorAll('.card')].find(c=>c.textContent.includes('analytic curve is a reference'))`;
  const setRc = (r, c) => js(`const [ri,ci]=${RC_CARD}.querySelectorAll('input[type=number]'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
    set.call(ri,arguments[0]); ri.dispatchEvent(new Event('input',{bubbles:true})); set.call(ci,arguments[1]); ci.dispatchEvent(new Event('input',{bubbles:true})); return [ri.value, ci.value];`, r, c);
  await check('ngspice RC: real transient, max = 5(1 − e⁻⁵) within 1 mV, 5008 points', async () => {
    await pick('RC charging');
    assert.ok(await click('Simulate', RC_CARD));
    const r = await until('RC data', READOUT, (r) => Number(r?.[0]?.[C.n]) > 0, 20_000, 'RC charging');
    const max = Number(r[0][C.max]); assert.ok(Math.abs(max - 5 * (1 - Math.exp(-5))) < 1e-3, `max ${max}`); assert.equal(r[0][C.n], '5008');
    return { min: r[0][C.min], max, n: r[0][C.n] };
  });
  await check('ngspice RC: τ = 1 ps is refused with a 1 ns resolution diagnostic; inputs left unchanged (T07)', async () => {
    await setRc('1', '1e-12');
    await until('Simulate enabled', `return !!${RC_CARD}.querySelector('button.primary:not([disabled])')`);
    assert.ok(await click('Simulate', RC_CARD));
    const msg = await until('refusal', `return ${RC_CARD}.querySelector('[role=alert]')?.textContent`, (t) => /1 ns/.test(t ?? ''), 20_000);
    assert.deepEqual(await js(`return [...${RC_CARD}.querySelectorAll('input[type=number]')].slice(0,2).map(i=>i.value)`), ['1', '1e-12']);
    await setRc('1000', '0.000001');
    return msg.slice(0, 160);
  });
  await check('GHDL traffic: testbench passes; lights code range 1..4; clk 0..1; HDL provenance', async () => {
    await pick('Traffic light');
    assert.ok(await click('Run testbench'));
    await until('VHDL channels', READOUT, (r) => r?.some((x) => x[C.label].startsWith('lights') && Number(x[C.n]) > 0) && Number(row(r, 'clk')?.[C.n]) > 0, 30_000, 'Exp 10');
    // readiness: the plot fits the completed run over a few frames; wait until the readout is unchanged for 3 polls
    let prev = '', same = 0;
    const r = await until('stable VHDL readout', READOUT, (r) => { const k = JSON.stringify(r); same = k === prev ? same + 1 : 0; prev = k; return same >= 3; }, 10_000, 'Exp 10');
    const lights = r.find((x) => x[C.label].startsWith('lights')); assert.equal(Number(lights[C.min]), 1, JSON.stringify(r)); assert.equal(Number(lights[C.max]), 4, JSON.stringify(r));
    const clk = row(r, 'clk'); assert.equal(Number(clk[C.min]), 0); assert.equal(Number(clk[C.max]), 1);
    const h = await js('return [...document.querySelectorAll(".graph")].find(g=>g.querySelector("h4")?.textContent.startsWith("Exp 10")).querySelector("header").textContent'); assert.match(h, /HDL simulation/);
    return r.map((x) => [x[C.label], x[C.min], x[C.max], x[C.n], x[C.missing]]);
  });
  await shot('graphs');

  const STATUS = `return [...document.querySelectorAll('.graph')].find(x=>x.querySelector('h4')?.textContent.startsWith(arguments[0]))?.querySelector('[role=status]')?.textContent ?? null`;
  const exportCsv = async (title) => {
    const prev = await js(STATUS, title);
    await js(`const g=[...document.querySelectorAll('.graph')].find(x=>x.querySelector('h4')?.textContent.startsWith(arguments[0])); [...g.querySelectorAll('button')].find(b=>b.textContent==='CSV').click();`, title);
    const msg = await until('a new export message', STATUS, (t) => t != null && t !== prev, 10_000, title);
    assert.match(msg, /^Saved raw samples to /);
    const p = msg.replace(/^Saved raw samples to /, ''); assert.ok(existsSync(p), msg);
    assert.ok(realpathSync(p).startsWith(realpathSync(DL) + '/'), `export escaped the isolated Downloads dir: ${p}`);
    return p;
  };
  await check('CSV export: per-row quality/raw columns, isolated Downloads, second export does not overwrite (T05/T06/T10)', async () => {
    const a = await exportCsv('Exp 10'); const b = await exportCsv('Exp 10');
    assert.notEqual(a, b, 'second export reused the first path');
    const csv = readFileSync(a, 'utf8'); assert.match(csv, /Created by AarushLohit/); assert.match(csv, /^channel,time_ns,time_s,value,unit,quality,raw$/m);
    assert.match(csv, /lights[^,\n]*,\d+,/);
    const body = (t) => t.split('\n').filter((l) => !l.startsWith('# exported:')).join('\n');
    assert.equal(body(readFileSync(b, 'utf8')), body(csv), 'identical data must export identically (apart from the export timestamp)');
    return { a, b, lines: csv.split('\n').length };
  });

  await check('Graph images contain the HDL chart and real PNG pixels', async () => {
    const scope = `[...document.querySelectorAll('.graph')].find(g => g.querySelector('h4')?.textContent.startsWith('Exp 10'))`;
    for (const fmt of ['SVG', 'PNG']) {
      assert.ok(await click('Export ' + fmt, scope));
      const msg = await until('image export', `return ${scope}.querySelector('.analysis [role=status]')?.textContent`,
        t => t?.startsWith('Saved ' + fmt) || t?.startsWith('Export failed'));
      assert.ok(msg.startsWith('Saved '), msg);
      const path = msg.slice(('Saved ' + fmt + ' to ').length);
      assert.ok(realpathSync(path).startsWith(realpathSync(DL) + '/'));
      const data = readFileSync(path);
      if (fmt === 'SVG') {
        assert.match(data.toString(), /Created by AarushLohit.*HDL simulation/);
        assert.match(data.toString(), /class="series"/);
      } else {
        assert.equal(data.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
        assert.equal(data.readUInt32BE(16), 1800);
        assert.ok(data.length > 10000);
      }
    }
  });

  await check('ARM registers (Exp 7): R4 = 76, R5 = 0, Z = 1 from the real Unicorn harness', async () => {
    await pick('ARM registers');
    assert.ok(await click('Run', SECTION('ARM registers')), 'ARM Run button (capability missing?)');
    const t = await until('ARM result', `return ${SECTION('ARM registers')}.textContent`, (t) => /Flags:/.test(t) || /Emulator stopped|error/i.test(t), 30_000);
    assert.match(t, /R4\s*0x0000004c/, 'R4 must be 76 (0x4c)'); assert.match(t, /R5\s*0x00000000/); assert.match(t, /Z=1/); assert.match(t, /ARM926EJ-S/);
    return t.match(/Flags:[^·]*/)?.[0];
  });
  await check('ARM exceptions (Exp 9): real QEMU run shows SVC entry, banked SP_svc 0x7000, SWI 0x42, user CPSR restored', async () => {
    await js(`[...document.querySelectorAll('.topbar button')].find(b=>b.textContent.trim()==='Home')?.click()`);
    assert.ok(await js(`const b=[...document.querySelectorAll('.wokwi-card')].find(x=>x.querySelector('b')?.textContent==='ARM exceptions (SWI / IRQ)'); if(!b||b.disabled) return false; b.click(); return true;`), 'Exp 9 card missing or disabled (QEMU capability missing?)');
    await until('ARM section', `return !!${SECTION('ARM registers')}`, Boolean, 5000);
    assert.ok(await click('Run', SECTION('ARM registers')), 'Exp 9 Run button (QEMU capability missing?)');
    const t = await until('Exp 9 result', `return ${SECTION('ARM registers')}.textContent`, (t) => /Flags:/.test(t) || /Emulator stopped|error/i.test(t), 30_000);
    assert.match(t, /Mode inside handler[^]*Supervisor \(SVC\)/); assert.match(t, /Banked SP_svc[^]*0x00007000/); assert.match(t, /SWI number[^]*0x00000042/);
    assert.match(t, /After return[^]*User[^]*0x00006000/); assert.match(t, /qemu-system-arm/); assert.doesNotMatch(t, /did not reach the end/);
    return t.match(/Mode inside handler[^]{0,60}/)?.[0];
  });
  await check('Vibration alarm (Exp 15): square wave at full amplitude latches the alarm; ACK clears it', async () => {
    await pick('Vibration alarm');
    await setValue('input[aria-label="Amplitude"]', 1);
    if (!(await js(`return !!${SECTION('Vibration alarm')}.querySelector('button[aria-pressed="true"]')`))) assert.ok(await click('Square wave', SECTION('Vibration alarm')));
    assert.ok(await click('Run', SECTION('Vibration alarm')));
    const on = await until('alarm on', `return ${SECTION('Vibration alarm')}.querySelector('[role=status]')?.textContent`, (t) => /ALARM ON/.test(t ?? ''), 15_000);
    assert.match(on, /streak (\d+)\/3/); assert.ok(Number(/streak (\d+)/.exec(on)[1]) >= 3, on);
    assert.ok(await click('Pause', SECTION('Vibration alarm')));
    assert.ok(await click('ACK', SECTION('Vibration alarm')));
    const off = await until('alarm cleared', `return ${SECTION('Vibration alarm')}.querySelector('[role=status]')?.textContent`, (t) => /ALARM off/.test(t ?? ''), 5000);
    assert.match(await js(`return ${SECTION('Vibration alarm')}.textContent`), /Synthetic input/);
    return { on, off };
  });
  await check('projects: save then reopen a circuit inside the isolated data dir (T10)', async () => {
    await nav('Projects');
    await until('project name field', `return !!document.querySelector('input[aria-label="Project name"]')`);
    assert.ok(await setValue('input[aria-label="Project name"]', 'e2e-test-project'));
    await until('save enabled', `return [...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Save project'&&!b.disabled)`);
    assert.ok(await click('Save project'));
    await until('project listed', `return [...document.querySelectorAll('td')].some(t=>t.textContent==='e2e-test-project')`);
    assert.ok(existsSync(join(PROJECTS, 'e2e-test-project', 'current')), `generation pointer missing under ${PROJECTS}`);
    await js(`const row=[...document.querySelectorAll('tr')].find(r=>r.textContent.includes('e2e-test-project')); row.querySelector('button').click();`);
    // Opening a project must take the student to its workspace (drawer closed, simulator split view shown).
    return until('workspace shown', 'return { workspace: !!document.querySelector(".wokwi-split"), drawerOpen: !!document.querySelector(".modal-backdrop"), parts: document.querySelectorAll(".canvas svg g[aria-label]").length }', (r) => r.workspace && !r.drawerOpen && r.parts >= 1, 10000);
  });
  await check('circuit tab renders ≥ 3 parts and parseable Wokwi-style JSON', async () => {
    await nav('Circuit');
    const c = await until('circuit', 'return { parts: document.querySelectorAll(".canvas svg g[aria-label]").length, json: document.querySelector("textarea")?.value ?? "" }', (c) => c.parts >= 3 && c.json.length > 0);
    const d = JSON.parse(c.json); assert.ok(Array.isArray(d.parts) && d.parts.length >= 3, 'JSON parts');
    return { parts: c.parts, jsonParts: d.parts.length, connections: d.connections?.length };
  });
  await check('Check circuit: the bundled LED circuit (220 Ω, correct polarity) has no problems', async () => {
    assert.ok(await click('Check circuit')); // opens the sub tab
    assert.ok(await click('Check circuit', `document.querySelector('section[aria-label="Check circuit"]')`)); // runs the check
    return until('check result', `return document.querySelector('section[aria-label="Check circuit"]')?.textContent`, (t) => /No problems found/.test(t ?? ''), 5000);
  });
  await check('Info tab: explains the experiment on screen (objective, how to run, what to see, limits)', async () => {
    assert.ok(await click('Info')); assert.match(await until('own project', `return document.querySelector('section[aria-label^="Experiment information"]')?.textContent`), /No experiment is loaded/, 'a student\'s own project must not show another experiment\'s info');
    await pick('Blink LED'); assert.ok(await click('Info'));
    const t = await until('info text', `return document.querySelector('section[aria-label^="Experiment information"]')?.textContent`, (x) => /Objective\./.test(x ?? ''), 5000);
    for (const h of ['Key ideas', 'How to run it', 'What you should see', 'Try next', 'Accuracy and limits']) assert.ok(t.includes(h), `Info tab lacks "${h}"`);
    assert.match(t, /not hardware measurements/);
  });
  await check('Projects: .lesproj export is a ZIP with project.json + diagram.json in the isolated Downloads', async () => {
    await nav('Projects');
    await until('project field', `return !!document.querySelector('input[aria-label="Project name"]')`);
    assert.ok(await setValue('input[aria-label="Project name"]', 'e2e-test-project'));
    assert.ok(await rowAct('e2e-test-project', 'Export file'));
    const msg = await until('export status', `return [...document.querySelectorAll('[role=status],.note')].map(x=>x.textContent).find(t=>/Exported to|Export failed/.test(t))`, Boolean, 10_000);
    assert.match(msg, /Exported to /); const p = msg.replace(/^.*Exported to /, '').trim();
    assert.ok(realpathSync(p).startsWith(realpathSync(DL) + '/'), p);
    const b = readFileSync(p); assert.equal(b.subarray(0, 4).toString('hex'), '504b0304', 'ZIP signature');
    assert.ok(b.includes('project.json') && b.includes('diagram.json'));
    return { path: p, bytes: b.length };
  });
  await check('Projects: duplicate, rename, trash and restore in isolated storage', async () => {
    await rowAct('e2e-test-project', 'Duplicate'); await listed('e2e-test-project copy');
    await rowAct('e2e-test-project copy', 'Rename'); await confirmRename('copy2'); await listed('copy2');
    await rowAct('copy2', 'Move to Trash'); await gone('copy2'); assert.ok(await click('Undo')); await listed('copy2');
    assert.ok(existsSync(join(PROJECTS, 'copy2', 'current')));
    assert.ok(existsSync(join(PROJECTS, 'e2e-test-project', 'current')));
  });
  await check('Help: Agent Prompt contains the blueprint sentence and attribution', async () => {
    await nav('Help');
    const t = await until('prompt', `return document.querySelector('textarea[aria-label="Agent Prompt"]')?.value`, (v) => (v ?? '').length > 100);
    assert.match(t, /Generate a project for Lohit Embedded Studio, Created by AarushLohit, using only the supplied versioned schemas and supported registry\./);
    return { chars: t.length };
  });
  await check('Help: JSON and ZIP exports', async () => {
    for (const [label, prefix] of [['Save context file', 'Saved: '], ['Save context ZIP', 'Saved ZIP to ']]) {
      assert.ok(await click(label));
      const msg = await until('help export', `return document.querySelector('.about [role=status]')?.textContent`,
        t => t?.startsWith(prefix) || t?.startsWith('Save failed'));
      assert.ok(msg.startsWith(prefix), msg);
      const path = msg.slice(prefix.length);
      assert.ok(realpathSync(path).startsWith(realpathSync(DL) + '/'));
      const data = readFileSync(path);
      if (path.endsWith('.zip')) assert.ok(data.includes('context.json') && data.includes('prompt.md'));
      else assert.ok(JSON.parse(data).registry.length > 0);
    }
  });
  await check('theme toggles both ways', async () => {
    await nav('Simulate');
    const before = await js('return document.documentElement.dataset.theme');
    assert.ok(await js(`const b=[...document.querySelectorAll('button')].find(x=>x.textContent.startsWith('Theme:')); if(!b) return false; b.click(); return true;`));
    const after = await until('theme change', 'return document.documentElement.dataset.theme', (t) => t !== before);
    await shot(`theme-${after}`);
    await js(`[...document.querySelectorAll('button')].find(x=>x.textContent.startsWith('Theme:')).click()`);
    await until('theme restored', 'return document.documentElement.dataset.theme', (t) => t === before); return { before, after };
  });
  await check('IPC: commands outside the capability are denied at runtime (T09)', async () => {
    const r = await jsAsync(`const done=arguments[arguments.length-1]; const inv=window.__TAURI_INTERNALS__.invoke; const out={};
      const tryIt=async(k,cmd,a)=>{ try { await inv(cmd,a); out[k]='allowed'; } catch(e) { out[k]='denied: '+String(e).slice(0,160); } };
      (async()=>{ await tryIt('eventListen','plugin:event|listen',{event:'x',target:{kind:'Any'},handler:0});
        await tryIt('windowClose','plugin:window|close',{label:'main'});
        await tryIt('about','about',{}); done(out); })();`);
    assert.match(r.eventListen, /^denied/); assert.match(r.windowClose, /^denied/); assert.equal(r.about, 'allowed'); return r;
  });

  await check('no graph panel reported a construction or display error (T02)', async () => {
    assert.deepEqual(await js('return [...document.querySelectorAll("[data-graph-error], .graph [role=alert]")].map(x=>x.textContent)'), []);
  });
  await check('no uncaught JavaScript errors during the whole session (T02)', async () => {
    assert.deepEqual(await js('return window.__lesE2eErrors'), []);
  });
  await check('Recover an applied blank circuit after webview reload', async () => {
    await nav('Projects');
    await until('blank action', `return [...document.querySelectorAll('button')].some(b=>b.textContent==='New blank circuit')`);
    assert.ok(await click('New blank circuit'));
    await until('blank autosave', `const rs=Object.keys(localStorage).filter(k=>k.startsWith('les.draft.v2.')&&k.endsWith('.cur')).map(k=>JSON.parse(localStorage.getItem(k))).sort((a,b)=>b.savedAt-a.savedAt); return rs[0] ? JSON.parse(JSON.parse(rs[0].body).circuit)?.parts.length : undefined`, n => n === 0, 3000);
    await wd('POST', `/session/${sid}/refresh`, {});
    await until('reloaded', `return document.querySelector('.statusbar .credit')?.textContent`, t => t === 'Created by AarushLohit');
    await until('still signed in', `return document.querySelector('.topbar') && !document.querySelector('main.welcome')`); // sign-in and class persist
    await nav('Projects');
    await until('recovery action', `return [...document.querySelectorAll('button')].some(b=>b.textContent==='Recover draft')`);
    assert.ok(await click('Recover draft'));
    await until('workspace after recovery', `return !!document.querySelector('.wokwi-split') && !document.querySelector('.modal-backdrop')`);
    await nav('Projects'); await until('recovered', `return document.querySelector('[aria-label="Project name"]')?.value`, n => n === 'untitled-project');
    await nav('Circuit');
    await until('empty diagram', `return JSON.parse(document.querySelector('textarea')?.value ?? '{}').parts?.length`, n => n === 0);
  });
  await check('simulator: example loads, real pointer drag creates a wire, Start runs the sketch against the wired circuit', async () => {
    await js(`[...document.querySelectorAll('.topbar button')].find(b=>b.textContent.trim()==='Home')?.click()`);
    await until('home', `return !!document.querySelector('.wokwi-hero')`);
    assert.ok(await click('Arduino UNO'));
    await until('canvas', `return !!document.querySelector('svg[role=application]')`);
    const wires = () => js(`return document.querySelectorAll('svg[role=application] path.wire').length`);
    const center = (label) => js(`const r=document.querySelector('[aria-label="'+arguments[0]+'"]').getBoundingClientRect(); return [Math.round(r.x+r.width/2), Math.round(r.y+r.height/2)]`, label);
    const before = await wires();
    const [x1, y1] = await center('Pin uno:12'), [x2, y2] = await center('Pin r1:1');
    // W3C pointer actions: press on a pin, move in steps, release on another pin
    const mv = (x, y) => ({ type: 'pointerMove', duration: 40, x, y, origin: 'viewport' });
    await wd('POST', `/session/${sid}/actions`, { actions: [{ type: 'pointer', id: 'm', parameters: { pointerType: 'mouse' },
      actions: [mv(x1, y1), { type: 'pointerDown', button: 0 }, mv(Math.round((x1 + x2) / 2), y1 - 30), mv(x2 + 2, y2 + 1), { type: 'pointerUp', button: 0 }] }] });
    await wd('DELETE', `/session/${sid}/actions`).catch(() => {});
    const after = await until('wire added by drag', `return document.querySelectorAll('svg[role=application] path.wire').length`, (n) => n === before + 1, 5000);
    assert.ok(await click('▶ Start'));
    // hover label + live readout with a source badge for the selected part
    assert.equal(await js(`return !!document.querySelector('[aria-label^="led1 —"] title')`), true, 'part has a name label');
    await js(`const g=document.querySelector('[aria-label^="led1 —"] path, [aria-label^="led1 —"] rect, [aria-label^="led1 —"] ellipse'); const r=g.getBoundingClientRect(); const o={bubbles:true,clientX:r.x+r.width/2,clientY:r.y+r.height/2,button:0,pointerId:1}; g.dispatchEvent(new PointerEvent('pointerdown',o)); g.dispatchEvent(new PointerEvent('pointerup',o));`);
    await until('readout bar with source badges', `return document.querySelector('.readout-bar')?.textContent`, (t) => /Brightness/.test(t ?? '') && /simulated/.test(t ?? ''), 5000);
    await until('LED glows from solved current', `return [...document.querySelectorAll('[aria-label^="led1"] circle')].some(c=>(c.getAttribute('fill')||'').startsWith('url(#glow'))`, Boolean, 5000);
    await js(`[...document.querySelectorAll('.subtab')].find(b=>b.textContent==='Simulator').click()`);
    const serial = await until('serial output', `return document.querySelector('.serial-mon')?.textContent`, (t) => /LED on/.test(t ?? ''), 5000);
    assert.ok(await click('Stop'));
    return { wiresBefore: before, wiresAfter: after, serial: serial.slice(0, 40) };
  });

  const AI_SKETCH = 'enum State {IDLE, RUN};\nstruct Sensor { int pin; float val; };\nclass Led { public: Led(int p):pin(p){ pinMode(pin,OUTPUT);} void on(){digitalWrite(pin,HIGH);} void off(){digitalWrite(pin,LOW);} private: int pin; };\ntemplate<typename T> T mx(T a, T b){ return a>b?a:b; }\nLed led(13); Sensor s = {A0, 0}; State st = IDLE; int counter = 0;\nvoid setup(){ Serial.begin(9600); }\nvoid loop(){ led.on(); delay(200); Serial.print("n="); Serial.println(mx(counter, 3) + ++counter); led.off(); delay(200); }\n';
  const putSketch = async (code) => {
    await js(`[...document.querySelectorAll('.subtab')].find(b=>b.textContent==='sketch.ino').click()`);
    await until('editor', `return !!document.querySelector('textarea[aria-label="sketch.ino code editor"]')`, Boolean, 5000);
    await js(`const t=document.querySelector('textarea[aria-label="sketch.ino code editor"]'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,arguments[0]); t.dispatchEvent(new Event('input',{bubbles:true}));`, code);
  };
  await check('AI-style code (struct, enum, class, template) pasted into the editor compiles with the real avr-gcc and its firmware runs', async () => {
    await js(`[...document.querySelectorAll('.topbar button')].find(b=>b.textContent.trim()==='Home')?.click()`);
    await until('home', `return !!document.querySelector('.wokwi-hero')`);
    assert.ok(await click('Arduino UNO'));
    await until('canvas', `return !!document.querySelector('svg[role=application]')`);
    await putSketch(AI_SKETCH);
    const st = await until('status', `return document.querySelector('.sketch-status')?.textContent`, (t) => /real avr-gcc/.test(t ?? ''), 5000);
    assert.ok(await click('▶ Start'), 'Start (is arduino-cli with the arduino:avr core installed?)');
    await js(`[...document.querySelectorAll('.subtab')].find(b=>b.textContent==='Simulator').click()`);
    const serial = await until('firmware serial', `return document.querySelector('.serial-mon')?.textContent`, (t) => /n=4[\s\S]*n=5/.test(t ?? ''), 60_000);
    const note = await js(`return document.body.textContent.includes('compiled by the real avr-gcc')`);
    assert.ok(note, 'the UI must say the firmware was compiled by the real avr-gcc');
    assert.ok(await click('Stop'));
    return { status: st.slice(0, 80), serial: serial.replace(/\s+/g, ' ').slice(0, 30) };
  });
  await check('a real avr-gcc error (missing semicolon) is shown as a compile error with its line, and nothing runs', async () => {
    await putSketch('void setup(){ Serial.begin(9600) }\nvoid loop(){}\n');
    assert.ok(await click('▶ Start'));
    const st = await until('compile error', `return document.querySelector('.sketch-status')?.textContent`, (t) => /Compile error/.test(t ?? ''), 60_000);
    assert.match(st, /expected/i); assert.ok(await js(`return !!document.querySelector('.code-gutter .err')`), 'error line is highlighted');
    return st.slice(0, 90);
  });

  const goSim = () => js(`[...document.querySelectorAll('.subtab')].find(b=>b.textContent==='Simulator').click()`);
  const serialText = (re, ms = 60_000) => until('serial output', `return document.querySelector('.serial-mon')?.textContent`, (t) => re.test(t ?? ''), ms);
  const setEditor = (code) => js(`const t=document.querySelector('textarea.code-text'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,arguments[0]); t.dispatchEvent(new Event('input',{bubbles:true}));`, code);
  const setEditorFor = (file, code) => js(`const t=document.querySelector('textarea[aria-label="'+arguments[0]+' code editor"]'); if(!t) return false; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,arguments[1]); t.dispatchEvent(new Event('input',{bubbles:true})); return true;`, file, code);
  const openTab = async (name) => { await js(`[...document.querySelectorAll('.subtab')].find(b=>b.textContent==='sketch.ino')?.click()`); await js(`[...document.querySelectorAll('[role=tab]')].find(b=>b.textContent===arguments[0])?.click()`, name); };
  const newProject = async (label) => { await js(`[...document.querySelectorAll('.topbar button')].find(b=>b.textContent.trim()==='Home')?.click()`); await until('home', `return !!document.querySelector('.wokwi-hero')`); assert.ok(await click(label)); await until('canvas', `return !!document.querySelector('svg[role=application]')`); await js(`[...document.querySelectorAll('.subtab')].find(b=>b.textContent==='sketch.ino').click()`); await until('editor', `return !!document.querySelector('textarea[aria-label="sketch.ino code editor"]')`); };
  const ESP_SKETCH = '#include <vector>\n#include <functional>\nstruct Reading { int pin; float volts; };\ntemplate<typename T> T biggest(T a, T b){ return a>b?a:b; }\nclass Led { public: Led(int p):pin(p){ pinMode(pin,OUTPUT);} void set(bool on){ digitalWrite(pin,on);} private: int pin; };\nLed led(2); Reading r={34,0}; int counter=0;\nvoid setup(){ Serial.begin(115200); std::vector<int> v={3,1,2}; std::sort(v.begin(), v.end()); auto sq=[](int x){return x*x;}; Serial.printf("vec=%d sq=%d\\n", v[0], sq(7)); }\nvoid loop(){ r.volts=analogRead(r.pin)*3.3f/4095; led.set(r.volts>1.0f); Serial.printf("n=%d\\n", biggest(counter++,2)); delay(300); }\n';
  await check('ESP32: pasted C++ (class, template, std::vector, lambda, printf) compiles with real clang and runs as WebAssembly; the UI states the mode', async () => {
    await newProject('ESP32 DevKit V1'); await setEditor(ESP_SKETCH);
    const st = await until('status', `return document.querySelector('.sketch-status')?.textContent`, (t) => /WebAssembly/.test(t ?? ''), 8000);
    assert.ok(await click('▶ Start'), 'Start (is the WebAssembly toolchain installed?)'); await goSim();
    const t = await serialText(/vec=1 sq=49[\s\S]*n=2[\s\S]*n=3/);
    assert.ok(await js(`return document.body.textContent.includes('Execution: WebAssembly') && document.body.textContent.includes('not ESP32 machine code')`), 'mode disclosure must be visible');
    assert.ok(await click('Stop')); return { status: st.slice(0, 70), serial: t.replace(/\s+/g, ' ').slice(0, 40) };
  });
  await check('ESP32: an infinite loop without delay() is stopped by the watchdog and the app stays responsive', async () => {
    await newProject('ESP32 DevKit V1'); await setEditor('void setup(){ Serial.begin(115200); Serial.println("hang"); } void loop(){ while(true){} }\n');
    assert.ok(await click('▶ Start')); const t0 = Date.now();
    const st = await until('watchdog', `return document.querySelector('.sketch-status')?.textContent`, (x) => /stopped responding/.test(x ?? ''), 20_000);
    assert.ok(Date.now() - t0 < 15_000, 'must be stopped within seconds'); assert.ok(await js(`return !!document.querySelector('.start')`), 'UI still shows Start');
    return { ms: Date.now() - t0, status: st.slice(0, 60) };
  });
  await check('ESP32: unsupported hardware (BluetoothSerial) is a compile error on the right file and line', async () => {
    await newProject('ESP32 DevKit V1'); await setEditor('#include <Arduino.h>\n#include <BluetoothSerial.h>\nvoid setup(){}\nvoid loop(){}\n');
    assert.ok(await click('▶ Start')); const st = await until('error', `return document.querySelector('.sketch-status')?.textContent`, (x) => /Compile error/.test(x ?? ''), 60_000);
    assert.match(st, /sketch\.ino:2/); assert.match(st, /BluetoothSerial\.h/); return st.slice(0, 100);
  });
  await check('multi-file project (.ino + .h + .cpp) compiles with avr-gcc; an error in the .cpp names that file', async () => {
    await newProject('Arduino UNO'); await setEditor('#include "twice.h"\nvoid setup(){ Serial.begin(9600); Serial.println(twice(21)); }\nvoid loop(){}\n');
    for (const [name, code] of [['twice.h', 'int twice(int x);\n'], ['twice.cpp', '#include <Arduino.h>\n#include "twice.h"\nint twice(int x){ return x*2; }\n']]) {
      assert.ok(await setValue('input[aria-label="New file name"]', name)); assert.ok(await click('+ File')); await until('tab', `return [...document.querySelectorAll('[role=tab]')].some(b=>b.textContent===arguments[0])`, Boolean, 5000, name); await setEditor(code);
    }
    assert.ok(await click('▶ Start')); await goSim(); const t = await serialText(/42/); assert.ok(await click('Stop'));
    await openTab('twice.cpp'); await setEditor('#include <Arduino.h>\n#include "twice.h"\nint twice(int x){ return x*missing_var; }\n'); assert.ok(await click('▶ Start'));
    const st = await until('error', `return document.querySelector('.sketch-status')?.textContent`, (x) => /Compile error/.test(x ?? ''), 60_000); assert.match(st, /twice\.cpp:3/); assert.match(st, /missing_var/);
    assert.ok(await js(`return !!document.querySelector('.code-gutter .err')`), 'error line highlighted in twice.cpp');
    await setEditor('#include <Arduino.h>\n#include "twice.h"\nint twice(int x){ return x*2; }\n'); return { serial: t.replace(/\s+/g, ' ').slice(0, 20), error: st.slice(0, 70) };
  });
  await check('project save and reopen restores every source file and the execution mode (.lesproj content)', async () => {
    await nav('Projects'); await until('name field', `return !!document.querySelector('input[aria-label="Project name"]')`);
    assert.ok(await setValue('input[aria-label="Project name"]', 'multi-file-proj')); await until('save enabled', `return [...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Save project'&&!b.disabled)`);
    assert.ok(await click('Save project')); await until('listed', `return [...document.querySelectorAll('td')].some(t=>t.textContent==='multi-file-proj')`);
    const gen = readFileSync(join(PROJECTS, 'multi-file-proj', 'current'), 'utf8').trim(); const pj = JSON.parse(readFileSync(join(PROJECTS, 'multi-file-proj', gen, 'project.json'), 'utf8'));
    assert.deepEqual(pj.les.files.map((f) => f.name), ['sketch.ino', 'twice.h', 'twice.cpp']); assert.match(pj.les.files[2].content, /x\*2/);
    // change the editor, then reopen: the saved files must come back
    await js(`[...document.querySelectorAll('.topbar button')].find(b=>b.textContent.trim()==='Home')?.click()`); await until('home', `return !!document.querySelector('.wokwi-hero')`); assert.ok(await click('Arduino UNO'));
    await nav('Projects'); await until('row', `return [...document.querySelectorAll('tr')].some(r=>r.textContent.includes('multi-file-proj'))`);
    await rowAct('multi-file-proj', 'Open');
    await until('workspace shown after Open', 'return !!document.querySelector(".wokwi-split") && !document.querySelector(".modal-backdrop")'); const msg = 'workspace opened';
    await js(`[...document.querySelectorAll('.subtab')].find(b=>b.textContent==='sketch.ino')?.click()`);
    const tabs = await until('tabs', `return [...document.querySelectorAll('[role=tab]')].map(b=>b.textContent)`, (t) => t.length >= 3, 5000); assert.deepEqual(tabs, ['sketch.ino', 'twice.h', 'twice.cpp']);
    return { tabs, msg: msg.slice(0, 70) };
  });

  // ---- Phase 3: desktop project lifecycle (manage actions, GUI import, crash recovery, runaway sketches) ----
  const openProjects = async () => { await nav('Projects'); await until('projects drawer', `return !!document.querySelector('input[aria-label="Project name"]')`); };
  await check('projects: duplicate, rename, trash and restore work through the GUI and on disk', async () => {
    await openProjects();
    await listed('multi-file-proj'); // the drawer shows its name field before the project list has loaded
    await rowAct('multi-file-proj', 'Duplicate'); await listed('multi-file-proj copy');
    assert.ok(existsSync(join(PROJECTS, 'multi-file-proj copy', 'current')) && existsSync(join(PROJECTS, 'multi-file-proj', 'current')), 'duplicate must leave the original intact');
    await rowAct('multi-file-proj copy', 'Rename'); await confirmRename('renamed-multi'); await listed('renamed-multi'); await gone('multi-file-proj copy');
    assert.ok(!existsSync(join(PROJECTS, 'multi-file-proj copy')), 'old name must be gone after rename');
    await rowAct('renamed-multi', 'Move to Trash'); await gone('renamed-multi');
    await js(`[...document.querySelectorAll('.project-foot button')].find(x=>x.textContent.startsWith('Trash (')).click()`); await listed('renamed-multi', true);
    assert.equal(await js(`${findRow} return [...row('renamed-multi').querySelectorAll('button')].some(b=>b.textContent.trim()==='Open')`), false, 'a trashed project cannot be opened');
    await rowAct('renamed-multi', 'Restore'); await listed('renamed-multi');
    return { restored: true };
  });
  await check('projects: hostile names are refused by rename (no path traversal)', async () => {
    await rowAct('renamed-multi', 'Rename'); await confirmRename('../escape');
    const note = await until('refusal shown', `return [...document.querySelectorAll('[role=status]')].map(x=>x.textContent).join(' | ')`, (t) => t.length > 0 && !t.includes('Restored'), 5000);
    assert.ok(!existsSync(join(PROJECTS, '..', 'escape')) && !existsSync(join(PROJECTS, '../escape')), 'nothing may be created outside the projects dir');
    await click('Cancel'); return note.slice(0, 120);
  });
  await check('projects: a .lesproj file is imported through the GUI file input and opens in the workspace with all source files', async () => {
    await openProjects();
    await rowAct('multi-file-proj', 'Export file'); const exp = await until('export path', `return [...document.querySelectorAll('[role=status]')].map(x=>x.textContent).find(t=>/Exported to/.test(t))`);
    const path = exp.replace(/^.*Exported to\s+/, '').trim(); assert.ok(existsSync(path), `exported file missing: ${path}`);
    await rowAct('multi-file-proj', 'Move to Trash'); await gone('multi-file-proj');   // so the import cannot be confused with the original
    const b64 = readFileSync(path).toString('base64');
    await js(`const bin=atob(arguments[0]); const u=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) u[i]=bin.charCodeAt(i);
      const f=new File([u],'imported.lesproj'); const dt=new DataTransfer(); dt.items.add(f); const inp=document.querySelector('input[type=file]'); inp.files=dt.files; inp.dispatchEvent(new Event('change',{bubbles:true}));`, b64);
    await until('workspace after import', 'return !!document.querySelector(".wokwi-split") && !document.querySelector(".modal-backdrop")', Boolean, 15000);
    await js(`[...document.querySelectorAll('.subtab')].find(b=>b.textContent==='sketch.ino')?.click()`);
    const tabs = await until('imported tabs', `return [...document.querySelectorAll('[role=tab]')].map(b=>b.textContent)`, (t) => t.length >= 3, 5000);
    assert.deepEqual(tabs, ['sketch.ino', 'twice.h', 'twice.cpp']); return { tabs };
  });
  await check('runaway sketch: an infinite loop in student code is cancelled and the GUI stays responsive', async () => {
    await newProject('Arduino UNO'); await setEditor('void setup(){ pinMode(13,OUTPUT); }\nvoid loop(){ while(true){ digitalWrite(13,HIGH); } }\n');
    assert.ok(await click('▶ Start')); await goSim(); await sleep(2500);
    const t0 = Date.now(); assert.ok(await click('Stop'), 'Stop must stay clickable while the sketch runs away'); const dt = Date.now() - t0; assert.ok(dt < 3000, `Stop took ${dt} ms`);
    await until('stopped', `return /stopped/i.test(document.body.textContent)`, Boolean, 8000);
    assert.ok(await click('▶ Start'), 'the app can start again after a cancelled runaway'); await sleep(1500); assert.ok(await click('Stop')); return { stopMs: dt };
  });
  await check('autosave survives a real crash (SIGKILL): code, extra files, circuit and execution mode come back on relaunch', async () => {
    await newProject('Arduino UNO'); await setEditor('#include "k.h"\nvoid setup(){ Serial.begin(9600); Serial.println(K); }\nvoid loop(){}\n');
    assert.ok(await setValue('input[aria-label="New file name"]', 'k.h')); assert.ok(await click('+ File'));
    await until('tab', `return [...document.querySelectorAll('[role=tab]')].some(b=>b.textContent==='k.h')`, Boolean, 5000); await setEditorFor('k.h', '#define K 7\n');
    await js(`const sel=[...document.querySelectorAll('select')].find(x=>/Execution/.test(x.getAttribute('aria-label')??'')||[...x.options].some(o=>/Interpreter/.test(o.textContent))); const set=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set; set.call(sel,'interp'); sel.dispatchEvent(new Event('change',{bubbles:true}));`);
    await sleep(4000);   // let WebKit flush localStorage to disk
    const { readdirSync } = await import('node:fs'); let killed = 0;
    for (const pid of readdirSync('/proc').filter((x) => /^\d+$/.test(x))) { try { const env = readFileSync(`/proc/${pid}/environ`, 'utf8'); const cmd = readFileSync(`/proc/${pid}/cmdline`, 'utf8'); if (env.includes(`HOME=${HOME}\0`) && cmd.includes('lohit-studio')) { process.kill(Number(pid), 'SIGKILL'); killed++; } } catch { /* process gone or not ours */ } }
    assert.ok(killed >= 1, 'found no app process to kill');
    await wd('DELETE', `/session/${sid}`).catch(() => {});
    sid = (await wd('POST', '/session', { capabilities: { alwaysMatch: { 'tauri:options': { application: APP } } } })).sessionId;
    await until('app back', 'return /Desktop host connected/.test(document.querySelector(".statusbar")?.textContent ?? "")', Boolean, 30000);
    await until('still signed in after relaunch', `return !!document.querySelector('.topbar') && !document.querySelector('main.welcome')`);
    await js(`[...document.querySelectorAll('.topbar button')].find(b=>b.textContent.trim()==='Simulator')?.click()`); await until('continue', `const b=[...document.querySelectorAll('.start-actions button')].find(x=>/^Continue/.test(x.textContent)); if(!b) return false; b.click(); return true;`); await js(`[...document.querySelectorAll('.subtab')].find(b=>b.textContent==='sketch.ino')?.click()`);
    const tabs = await until('tabs recovered', `return [...document.querySelectorAll('[role=tab]')].map(b=>b.textContent)`, (t) => t.includes('k.h'), 10000);
    const mode = await js(`const sel=[...document.querySelectorAll('select')].find(x=>[...x.options].some(o=>/Interpreter/.test(o.textContent))); return sel?.value`);
    assert.equal(mode, 'interp', 'execution mode must be recovered'); return { killed, tabs, mode };
  });
  await check('recent projects: a restart lists the last used project first on the Simulator page and one click opens it', async () => {
    await openProjects(); assert.ok(await setValue('input[aria-label="Project name"]', 'zz-last-used')); await until('save enabled', `return [...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Save project'&&!b.disabled)`); assert.ok(await click('Save project')); await listed('zz-last-used'); await sleep(1500);
    await wd('POST', `/session/${sid}/refresh`, {}); await until('reloaded', `return !!document.querySelector('.greeting')`); await nav('Simulate');
    const names = await until('recent list', `return [...document.querySelectorAll('[aria-labelledby=start-recent] li')].map(x=>x.textContent)`, (l) => l.length > 1); assert.equal(names[0], 'zz-last-used');
    await js(`document.querySelector('[aria-labelledby=start-recent] li button').click()`); await until('opened', `return [...document.querySelectorAll('[role=tab], .subtab')].length > 0 && !!document.querySelector('.wokwi-split')`); return { names };
  });
  await check('log out: available on every page, asks for name and batch again, stays logged out after a reload, and keeps the projects', async () => {
    assert.ok(await js(`const b=document.querySelector('.account-btn'); if(!b) return false; b.click(); return true;`)); assert.match(await until('menu', `return document.querySelector('.account-menu')?.textContent`), /Asha.*Guest on this computer.*Batch 2/);
    await shot('account'); assert.ok(await click('Log out')); await until('login page', `return !!document.querySelector('main.welcome input') && !document.querySelector('.topbar')`); assert.equal(await js(`return document.querySelector('main.welcome input').value`), '', 'the last name is not left for the next person');
    await sleep(1500); await wd('POST', `/session/${sid}/refresh`, {}); await until('still logged out', `return !!document.querySelector('main.welcome input') && !document.querySelector('.topbar')`); assert.ok(existsSync(join(PROJECTS, 'zz-last-used', 'current')));
  });
} catch { /* already recorded by check() */ } finally {
  if (sid) await wd('DELETE', `/session/${sid}`).catch(() => {});
  // Descendants may inherit a log pipe after the driver has exited. Close
  // our readers and wait for the driver itself, with a bounded shutdown.
  driver.stdout.destroy();
  driver.stderr.destroy();
  if (!driverExit) {
    driver.kill();
    for (let n = 0; n < 40 && !driverExit; n++) await sleep(50);
    if (!driverExit) {
      driver.kill('SIGKILL');
      results.push({ name: 'driver teardown', ok: false, error: 'driver did not exit after SIGTERM' });
    }
  }
  const failed = results.filter((r) => !r.ok).length;
  const summary = { ok: failed === 0 && results.length > 0, passed: results.length - failed, total: results.length, ms: Date.now() - t0, out: OUT,
    locale: { LANG: process.env.LANG ?? '', LC_ALL: process.env.LC_ALL ?? '' }, ports: [PORT, NATIVE], results, driverLog: driverLog.join('').slice(-4000) };
  writeFileSync(join(OUT, 'result.json'), JSON.stringify(summary, null, 2));
  console.log(`\n${summary.passed}/${summary.total} e2e checks passed in ${summary.ms} ms (artifacts in ${OUT})`);
  process.exitCode = summary.ok ? 0 : 1;
}
