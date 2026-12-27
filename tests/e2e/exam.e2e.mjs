// Exam mode in the real app, as a candidate uses it: no login, no codes, nothing ready-made, crash recovery, report, clean exit. Also: class activity
// waits while the server is unreachable and is sent when it is back. Created by AarushLohit.
// usage: node tests/e2e/exam.e2e.mjs     (needs the app from build-e2e-app.mjs)
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp, openDb } from '../../server/index.mjs';
import { createHarness, loadTestCodes, sleep } from './harness.mjs';
import { zipList, zipRead, xmlCheck, killApp } from './os.mjs';

const KEY = 'e2e-only-key-0123456789'; const db = openDb(':memory:'); const app = createApp({ db, ingestKey: KEY }); let up = false;
const srv = http.createServer((q, r) => (up ? app(q, r) : r.destroy())); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const DIR = process.env.LES_E2E_OUT ?? '.'; mkdirSync(DIR, { recursive: true }); const CFG = join(DIR, 'telemetry-e2e.json'); writeFileSync(CFG, JSON.stringify({ url: `http://127.0.0.1:${srv.address().port}`, key: KEY })); process.env.LES_TELEMETRY_CONFIG = CFG;
loadTestCodes(); const h = await createHarness(); const { js, until, click, setInput, check } = h;
const noConfirm = () => js('window.confirm=()=>true');
const sub = (t) => js(`const b=[...document.querySelectorAll('.subtab')].find(b=>b.textContent.trim()===arguments[0]); if(!b) return false; b.click(); return true;`, t);
const code = async (c) => { assert.ok(await sub('sketch.ino')); await until('editor', `return !!document.querySelector('textarea[aria-label="sketch.ino code editor"]')`); await js(`const t=document.querySelector('textarea[aria-label="sketch.ino code editor"]'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,arguments[0]); t.dispatchEvent(new Event('input',{bubbles:true}));`, c); };
const choose = (n) => js(`const b=[...document.querySelectorAll('.exam-home .wokwi-card')].find(x=>x.querySelector('b').textContent==='Practicum '+arguments[0]); if(!b) return false; b.click(); return true;`, n);
const enterExam = () => until('exam button', `const b=document.querySelector('.exam-enter'); if(!b) return false; b.click(); return true;`); // the login page loads lazily
const rows = () => db.prepare('SELECT type, name, practicum, detail FROM events ORDER BY t').all();
const report = async (name, reg, inference) => {
  assert.ok(await click('Exam report')); await until('dialog', `return !!document.querySelector('[aria-label="Exam report"] input')`);
  await js(`const s=(e,v,p)=>{Object.getOwnPropertyDescriptor(p.prototype,'value').set.call(e,v); e.dispatchEvent(new Event('input',{bubbles:true}));}; const d=document.querySelector('[aria-label="Exam report"]'); const i=d.querySelectorAll('input'); s(i[0],arguments[0],HTMLInputElement); s(i[1],arguments[1],HTMLInputElement); s(d.querySelector('textarea'),arguments[2],HTMLTextAreaElement);`, name, reg, inference);
  assert.ok(await click('Save report (.docx)')); return (await until('saved', `return document.querySelector('[aria-label="Exam report"] [role=status]')?.textContent`, (t) => /^(Saved|Export failed)/.test(t ?? ''), 20000));
};
const body = (f) => zipRead(f, 'word/document.xml').toString('utf8').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '');
try {
  await h.waitDriver(); await check('session starts', async () => { await h.open(); });
  await check('the login page offers exam mode, asks before sharing anything, and is honest about Google', async () => {
    await until('welcome', `return !!document.querySelector('main.welcome .exam-enter')`); const t = await until('sharing notice', `return document.querySelector('main.welcome').textContent`, (x) => /shares class activity/.test(x));
    assert.equal(await js(`return document.querySelector('main.welcome input[type=checkbox]').checked`), false); assert.match(t, /Continue with Google|not set up in this copy/); await h.shot('login');
    await js(`document.querySelector('main.welcome input[type=checkbox]').click()`); await enterExam(); await until('exam home', `return !!document.querySelector('.exam-home')`);
  });
  await check('exam mode lists all 15 practicums and has no locks, projects, help, examples or account', async () => {
    assert.equal(await js(`return document.querySelectorAll('.exam-home .wokwi-card').length`), 15); await h.shot('exam-home');
    const t = await js(`return document.querySelector('.app').textContent`); for (const x of ['🔒', 'Projects', 'Help', 'Admin', 'Load an example']) assert.ok(!t.includes(x), x);
  });
  await check('a practicum opens as an empty board with only the question', async () => {
    await noConfirm(); assert.ok(await choose(1)); const t = await until('question', `return document.querySelector('[aria-label="Practicum 1 information"]')?.textContent`);
    assert.match(t, /Question/); assert.doesNotMatch(t, /Procedure|theory|Practical significance/i); assert.equal(await js(`return document.querySelectorAll('svg[role=application] path.wire').length`), 0);
    for (const x of ['diagram.json', 'Check circuit']) assert.equal(await sub(x), false, x); await sub('sketch.ino'); assert.equal(await js(`return !!document.querySelector('select[aria-label="Load an example"], select[aria-label="Choose an experiment"]')`), false);
    assert.equal(await js(`return !!document.querySelector('.code-gate, [aria-label^="Unlock practicum"]')`), false);
  });
  await check('unfinished work can still be submitted and the report says so', async () => {
    await code('void setup(){ /* only started */ int x=1; }\nvoid loop(){}\n'); const m = await report('Asha K', 'URK25CS6024', ''); assert.match(m, /^Saved: /); const f = m.slice(7).trim(); assert.ok(existsSync(f));
    for (const p of zipList(f).filter((x) => /\.(xml|rels)$/.test(x))) xmlCheck(zipRead(f, p)); const t = body(f); assert.match(t, /PRACTICAL EXAMINATION REPORT/); assert.match(t, /Not completed/); assert.match(t, /only started/); await h.shot('report-dialog'); await click('Close');
    return f;
  });
  await check('the exam survives a crash: same practicum, same code, still in exam mode', async () => {
    await code('// after-crash-marker\nvoid setup(){ Serial.begin(115200); }\nvoid loop(){}\n'); await sleep(4000); assert.ok(killApp(h.HOME) >= 1); await h.wd('DELETE', `/session/${h.sid}`).catch(() => {}); h.sid = null; await sleep(2500); await h.open();
    await until('exam home again', `return !!document.querySelector('.exam-home')`); assert.ok(await click('Continue Practicum 1')); await until('workspace', `return !!document.querySelector('.wokwi-split')`); await sub('sketch.ino');
    assert.match(await until('code', `return document.querySelector('textarea[aria-label="sketch.ino code editor"]')?.value`), /after-crash-marker/);
  });
  await check('class activity waits while the server is unreachable, then is sent when the network is back', async () => {
    assert.equal(rows().length, 0); up = true; await js(`window.dispatchEvent(new Event('online'))`); const t0 = Date.now(); while (!rows().some((r) => r.type === 'exam-report') && Date.now() - t0 < 70000) await sleep(500);
    const r = rows(); assert.ok(r.some((x) => x.type === 'exam-start' && x.practicum === 1), JSON.stringify(r)); assert.ok(r.some((x) => x.type === 'exam-report' && x.name === 'Asha K' && x.detail === 'URK25CS6024')); assert.ok(!JSON.stringify(r).includes('marker'), 'no source code is sent'); return r.length;
  });
  await check('finishing erases the work and returns to the login page; the next candidate starts empty', async () => {
    await noConfirm(); assert.ok(await click('Finish exam')); await until('login page', `return !!document.querySelector('main.welcome')`); const left = await js(`return JSON.stringify({...localStorage})`); assert.ok(!left.includes('after-crash-marker'), 'the code must be gone'); assert.ok(!left.includes('exam-1'), 'no exam draft left');
    await enterExam(); await until('exam home', `return !!document.querySelector('.exam-home')`); await noConfirm(); assert.equal(await click('Continue Practicum 1'), false); assert.ok(await choose(7)); await until('practicum 7', `return !!document.querySelector('[aria-label="Practicum 7 information"]')`); await sub('sketch.ino');
    assert.doesNotMatch(await until('blank code', `return document.querySelector('textarea[aria-label="sketch.ino code editor"]')?.value`), /marker/); await click('Finish exam'); await until('login page', `return !!document.querySelector('main.welcome')`);
  });
  await check('an examiner\'s own question: typed in, shown, survives a reload and is printed in the report', async () => {
    await enterExam(); await until('exam home', `return !!document.querySelector('.exam-home')`); await noConfirm(); assert.ok(await click('+ New project (custom question)')); await until('form', `return !!document.querySelector('form[aria-label="Custom question"]')`);
    assert.equal(await click('Start this question'), false, 'an empty question cannot start');
    await js(`const s=(e,v,p)=>{Object.getOwnPropertyDescriptor(p.prototype,'value').set.call(e,v); e.dispatchEvent(new Event('input',{bubbles:true}));}; const f=document.querySelector('form[aria-label="Custom question"]'); s(f.querySelector('input'),'Night lamp <1>',HTMLInputElement); s(f.querySelector('textarea'),'Blink an LED.\\nPrint the state & time.',HTMLTextAreaElement);`); await until('start enabled', `return [...document.querySelectorAll('button')].some(b=>b.textContent==='Start this question'&&!b.disabled)`); await h.shot('custom-question');
    assert.ok(await click('Start this question')); assert.match(await until('question', `return document.querySelector('section[aria-label="Custom question"]')?.textContent`), /Night lamp <1>.*Blink an LED/s); await code('// custom-marker\nvoid setup(){}\nvoid loop(){}\n'); await sleep(1500);
    await h.wd('POST', `/session/${h.sid}/refresh`, {}); await js(`window.__lesE2eErrors=[]; addEventListener('error',(e)=>window.__lesE2eErrors.push(String(e.message))); addEventListener('unhandledrejection',(e)=>window.__lesE2eErrors.push(String(e.reason)));`); await until('exam home', `return !!document.querySelector('.exam-home')`); await noConfirm(); assert.ok(await click('Continue Custom question')); await until('question again', `return !!document.querySelector('.wokwi-split')`); await sub('sketch.ino'); assert.match(await until('code', `return document.querySelector('textarea[aria-label="sketch.ino code editor"]')?.value`), /custom-marker/);
    // the candidate's whole job: place parts, wire them with the mouse, compile, run
    await sub('Simulator'); await until('canvas', `return !!document.querySelector('svg[role=application]')`); if (!(await js(`return !!document.querySelector('.parts-drawer')`))) await js(`document.querySelector('.parts-tab').click()`); await until('drawer', `return !!document.querySelector('.part-tile')`);
    const box = await js(`const r=document.querySelector('svg[role=application]').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]`); const mid = (sel) => js(`const t=document.querySelector(arguments[0]); t.scrollIntoView({block:'center'}); const r=t.getBoundingClientRect(); return [Math.round(r.x+r.width/2), Math.round(r.y+r.height/2)]`, sel);
    const drag = async (from, to, via) => { const mv = ([x, y]) => ({ type: 'pointerMove', duration: 100, x, y, origin: 'viewport' }); await h.wd('POST', `/session/${h.sid}/actions`, { actions: [{ type: 'pointer', id: 'm', parameters: { pointerType: 'mouse' }, actions: [mv(from), { type: 'pointerDown', button: 0 }, ...(via ? [mv(via)] : []), mv(to), { type: 'pointerUp', button: 0 }] }] }); await h.wd('DELETE', `/session/${h.sid}/actions`).catch(() => {}); await sleep(400); };
    for (const [type, fx, fy] of [['wokwi-arduino-uno', 0.4, 0.62], ['wokwi-resistor', 0.3, 0.35], ['wokwi-led', 0.65, 0.35]]) await drag(await mid(`.part-tile[data-part="${type}"]`), [Math.round(box[0] + box[2] * fx), Math.round(box[1] + box[3] * fy)]);
    await js(`document.querySelector('.parts-tab').click()`); await until('drawer closed', `return !document.querySelector('.parts-drawer')`); for (let i = 0; i < 2; i++) { await click('Fit'); await sleep(300); }
    const pins = await js(`return [...document.querySelectorAll('[aria-label^="Pin "]')].map(e=>e.getAttribute('aria-label'))`); const r = pins.filter((x) => /^Pin r1:/.test(x)), led = pins.filter((x) => /^Pin led1:/.test(x));
    for (const [x, y] of [['Pin uno1:13', r[0]], [r[1], led[0]], [led[1], 'Pin uno1:GND.1']]) { const A = await mid(`[aria-label="${x}"]`), B = await mid(`[aria-label="${y}"]`); await drag(A, [B[0] + 2, B[1] + 1], [Math.round((A[0] + B[0]) / 2), A[1] - 30]); }
    await until('three wires', `return document.querySelectorAll('svg[role=application] path.wire').length`, (n) => n === 3, 6000);
    await code('// custom-marker\nconst int LED = 13;\nvoid setup(){ pinMode(LED, OUTPUT); Serial.begin(9600); }\nvoid loop(){ digitalWrite(LED, HIGH); Serial.println("LED on"); delay(500); digitalWrite(LED, LOW); Serial.println("LED off"); delay(500); }\n'); assert.ok(await click('▶ Start')); await sub('Simulator');
    await until('serial', `return document.querySelector('.serial-mon')?.textContent`, (t) => /LED off/.test(t ?? ''), 60000); assert.match(await js('return document.body.textContent'), /compiled by the real avr-gcc/); await click('Stop'); await h.shot('exam-circuit');
    const m = await report('Ravi', 'URK25CS6025', 'It blinks.'); assert.match(m, /^Saved: /); const t = body(m.slice(7).trim()); for (const x of ['Set by the examiner', 'Night lamp &lt;1&gt;', 'Blink an LED.', 'Print the state &amp; time.', 'custom-marker', 'It blinks.', 'ran without errors', 'Compiled with avr-gcc', 'LED off', 'Connections made: 3', 'Fig. 1']) assert.ok(t.includes(x), x); const f = m.slice(7).trim(); assert.ok(zipList(f).includes('word/media/circuit.png')); assert.match(zipRead(f, 'word/header2.xml').toString('utf8'), /Practical Examination/); for (const q of zipList(f).filter((x) => /\.(xml|rels)$/.test(x))) xmlCheck(zipRead(f, q)); await click('Close'); await click('Finish exam'); await until('login page', `return !!document.querySelector('main.welcome')`);
  });
  await check('exam mode from the dashboard keeps the student signed in afterwards', async () => {
    await until('login form', `return !!document.querySelector('main.welcome input.field')`); await setInput('main.welcome input.field', 'Asha'); await click('Continue as guest (offline)'); await until('batch', `return !!document.querySelector('#class-title')`); await click('Batch 2'); await click('Continue'); await until('home', `return !!document.querySelector('.greeting')`);
    await noConfirm(); assert.ok(await click('Exam mode')); await until('exam home', `return !!document.querySelector('.exam-home')`); await noConfirm(); await click('Finish exam'); assert.equal(await until('back home', `return document.querySelector('.wokwi-home:not(.exam-home) .greeting')?.textContent`), 'Welcome, Asha!');
  });
  await check('no uncaught JavaScript errors', async () => assert.deepEqual(await js('return window.__lesE2eErrors ?? null'), []));
} catch { /* recorded by check() */ } finally { srv.closeAllConnections(); srv.close(); await h.finish('exam mode'); }
