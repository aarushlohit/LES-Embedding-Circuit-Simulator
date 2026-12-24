// Desktop E2E for the practicum lock and the Word record export, against the REAL app (tauri-driver). Created by AarushLohit.
// The app under test is built by tests/e2e/build-e2e-app.mjs with freshly generated TEST codes; the production lock code runs unchanged.
// Run: source tools/les-dev-env.sh && node tests/e2e/build-e2e-app.mjs && xvfb-run -a -s '-screen 0 1600x1000x24' env -u WAYLAND_DISPLAY GDK_BACKEND=x11 node tests/e2e/lock-export.e2e.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { createHarness, loadTestCodes, sleep } from './harness.mjs';

const codes = loadTestCodes(); // { '1': { A: '...', ... }, ... }  (test codes of this build only)
const h = await createHarness();
const { js, until, click, check, setInput, setSelect, shot } = h;
const GATE = (n) => `[aria-label="Unlock practicum ${n}"]`;
const REC = '[aria-label="Export practicum record"]';
const CODE_INPUT = 'input[aria-label="Practicum code"]';
const sleepMs = sleep;

// ---- navigation helpers (all through the real UI) ----
async function signIn(name, cls) {
  await until('start page', `return !!document.querySelector('main.welcome input')`);
  await setInput('main.welcome input', name); assert.ok(await click('Continue as guest (offline)'));
  await until('class question', `return !!document.querySelector('#class-title')`); assert.ok(await click(`Batch ${'ABCDEFG'.indexOf(cls) + 1}`)); assert.ok(await click('Continue'));
  await until('greeting', `return document.querySelector('.greeting')?.textContent`, (t) => t === `Welcome, ${name}!`);
}
const goHome = async () => { await js(`const c=[...document.querySelectorAll('.modal-head button')].find(x=>x.textContent.trim()==='Close'); if(c) c.click(); [...document.querySelectorAll('.topbar button')].find(b=>b.textContent.trim()==='Home')?.click()`); await until('home', `return !!document.querySelector('.greeting')`); };
const chooser = async () => { await goHome(); if (!(await js(`return !!document.querySelector('select[aria-label="Practicum"]')`))) assert.ok(await click('+ New project')); await until('chooser', `return !!document.querySelector('select[aria-label="Practicum"]')`); };
const options = async () => { await chooser(); return js(`return [...document.querySelectorAll('select[aria-label="Practicum"] option')].slice(1).map(o=>o.textContent)`); };
const CARD_CHIPS = '[aria-label="Lab manual practicals"] .wokwi-chip';
const lockedSet = async () => { await goHome(); return new Set((await js(`return [...document.querySelectorAll('${CARD_CHIPS}')].map(c=>c.textContent)`)).filter((t) => t.includes('🔒')).map((t) => parseInt(t.slice(4), 10))); };
/** The gate guards pre-filled content: open it from the practicum's EXP card (the blank practicum in New project needs no code). */
const openGate = async (n) => { await goHome(); assert.ok(await js(`const c=[...document.querySelectorAll('${CARD_CHIPS}')].find(x=>parseInt(x.textContent.slice(4),10)===arguments[0]); if(!c) return false; c.closest('button').click(); return true`, n), `EXP ${n} card`); await until(`gate ${n}`, `return !!document.querySelector('${GATE(n)}')`); };
const tryCode = async (n, code) => {
  await setInput(`${GATE(n)} ${CODE_INPUT}`, code);
  await until('Unlock enabled', `const b=[...document.querySelector('${GATE(n)}').querySelectorAll('button')].find(x=>x.textContent.trim()==='Unlock'); return !!b && !b.disabled`, Boolean, 3000);
  // the practicum-switch confirm() can fire right away, so WebDriver may report the click command itself as "unexpected alert open": the click landed
  try { await click('Unlock', `document.querySelector('${GATE(n)}')`); } catch (e) { if (!/unexpected alert open/.test(e.message)) throw e; }
};
/** Practicum switch confirm: the app asks before replacing a circuit/code that is already in the editor. Accept it (the real flow) and report that it appeared. */
const acceptSwitchConfirm = async (timeoutMs = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < timeoutMs) { try { const t = await h.wd('GET', `/session/${h.sid}/alert/text`); assert.match(t, /Switch practicum\?/); await h.wd('POST', `/session/${h.sid}/alert/accept`, {}); return true; } catch (e) { if (e.name === 'AssertionError') throw e; await sleepMs(100); } } return false; };
const gateAlert = (n) => until('gate alert', `return document.querySelector('${GATE(n)} [role=alert]')?.textContent`, (t) => /not valid/.test(t ?? ''), 5000);
const stillGated = async (n) => { assert.ok(await js(`return !!document.querySelector('${GATE(n)}')`), 'gate stays open'); assert.equal(await js(`return !!document.querySelector('.wokwi-split')`), false, 'workspace must not open'); };
const stored = () => js(`return JSON.parse(localStorage.getItem('les.practicumUnlocks')||'{}')`);
const unlockUi = async (n, code) => { await openGate(n); await tryCode(n, code); await until('unlocked', `return !document.querySelector('${GATE(n)}') && !!document.querySelector('.wokwi-split')`, Boolean, 8000); };

// ---- Word export helpers ----
const zipList = (f) => execFileSync('unzip', ['-Z1', f], { encoding: 'utf8' }).split('\n').filter(Boolean);
const zipRead = (f, p) => execFileSync('unzip', ['-p', f, p.replace(/[[\]*?]/g, '\\$&')], { maxBuffer: 64 << 20 }); // unzip globs: escape [Content_Types].xml
const textOf = (xml) => xml.replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, '\t').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
async function exportRecord(reg, name) {
  await click('Export record'); await until('record dialog', `return !!document.querySelector('${REC}')`);
  if (name !== undefined) await setInput(`${REC} input:not([placeholder])`, name);
  await setInput(`${REC} input[placeholder="URK25CS6024"]`, reg); assert.ok(await click('Export .docx'));
}
const recordResult = () => until('record result', `return document.querySelector('${REC} [role=status]')?.textContent`, (t) => /^Saved: |^Export failed/.test(t ?? ''), 20_000);
const recordAlert = () => js(`return document.querySelector('${REC} [role=alert]')?.textContent ?? null`);
const REC_BTN = `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Export record')`;
const exportDisabled = () => js(`return ${REC_BTN}?.disabled`);
const tab = (name) => js(`[...document.querySelectorAll('.subtab')].find(b=>b.textContent===arguments[0]).click()`, name);
// sections XI-XVI are written from the run: none left blank, and the record says where the numbers and the text come from
const filled = (t) => { assert.ok(!t.includes('To be filled by the student.'), 'blank section in the record'); for (const s of ['without an error', 'not from physical hardware', 'drafted by Lohit Embedded Studio']) if (s !== 'without an error' || /Pressed Start/.test(t)) assert.ok(t.includes(s), `missing: ${s}`); };
const setArea = async (label, value) => { await until(label, `return !!document.querySelector('textarea[aria-label="${label}"]')`); await js(`const t=document.querySelector('textarea[aria-label="${label}"]'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,arguments[0]); t.dispatchEvent(new Event('input',{bubbles:true}));`, value); };
const SMALL = JSON.stringify({ version: 1, parts: [{ type: 'wokwi-arduino-uno', id: 'uno1', top: 0, left: 0, attrs: {} }, { type: 'wokwi-led', id: 'led1', top: -120, left: 40, attrs: {} }], connections: [['uno1:13', 'led1:A', 'green', []], ['led1:C', 'uno1:GND.1', 'black', []]] });
/** A blank practicum can only be exported after its own circuit and code ran. */
const buildAndRun = async () => {
  await tab('diagram.json'); await setArea('diagram.json editor', SMALL); assert.ok(await click('Apply'));
  await tab('sketch.ino'); await setArea('sketch.ino code editor', 'void setup() { pinMode(13, OUTPUT); }\nvoid loop() { digitalWrite(13, HIGH); }\n');
  assert.equal(await exportDisabled(), true, 'not run yet'); assert.ok(await click('▶ Start'));
  await until('export allowed once it runs', `return ${REC_BTN}?.disabled === false`, Boolean, 60_000); assert.ok(await click('Stop'));
};
const closeRecord = () => js(`[...document.querySelectorAll('${REC} button')].find(b=>b.textContent.trim()==='Close')?.click()`);

try {
  await h.waitDriver(); await check('session starts', async () => { await h.open(); });

  // ===================== A. practicum lock =====================
  await check('start page: no dashboard before sign-in; guest needs a name and a class', async () => {
    await until('welcome', `return !!document.querySelector('main.welcome h1')`);
    assert.equal(await js(`return !!document.querySelector('.topbar')`), false);
    assert.ok(await click('Continue as guest (offline)')); await until('name', `return document.querySelector('#welcome-note')?.textContent`, (t) => /Type your name/.test(t ?? ''));
    assert.equal(await js(`return !!document.querySelector('select[aria-label="Class code"]')`), false, 'class is asked as an onboarding question, not a start-page dropdown');
    await setInput('main.welcome input', 'Asha'); assert.ok(await click('Continue as guest (offline)')); await until('class question', `return document.querySelector('#class-title')?.textContent`, (t) => /Which batch are you in/.test(t ?? ''));
    assert.equal(await js(`return [...document.querySelectorAll('[role=radio]')].map(b=>b.textContent).join()`), 'Batch 1,Batch 2,Batch 3,Batch 4,Batch 5,Batch 6,Batch 7');
    assert.ok(await click('Continue')); await until('class required', `return document.querySelector('#welcome-note')?.textContent`, (t) => /Choose your batch/.test(t ?? ''));
    assert.ok(await click('Back')); await until('back at sign-in', `return !!document.querySelector('main.welcome h1#welcome-title')`);
  });
  await check('login: guest "Asha", class B opens the dashboard', async () => { await signIn('Asha', 'B'); await shot('01-dashboard'); });
  await check('all 15 practicums start locked: picker, home EXP cards, lab examples, engine experiments', async () => {
    const locked = await lockedSet(); assert.deepEqual([...locked].sort((a, b) => a - b), Array.from({ length: 15 }, (_, i) => i + 1));
    assert.equal((await options()).filter((t) => t.includes('🔒')).length, 0, 'blank practicums in New project are not locked');
    const chips = await js(`return [...document.querySelectorAll('.wokwi-chip')].map(c=>c.textContent.trim())`); await goHome();
    const chipsHome = await js(`return [...document.querySelectorAll('.wokwi-chip')].map(c=>c.textContent.trim())`);
    for (let n = 1; n <= 15; n++) assert.ok(chipsHome.includes(`EXP ${n} 🔒`), `EXP ${n} card is not marked locked: ${JSON.stringify(chipsHome)}`);
    // engine experiments are gated (opens a blank workspace first, which is not locked)
    assert.ok(await click('Blank project (empty circuit and code)')); await until('workspace', `return !!document.querySelector('.wokwi-split')`);
    const exps = await js(`return [...document.querySelectorAll('select[aria-label="Choose an experiment"] option')].map(o=>o.textContent)`);
    assert.equal(exps.filter((t) => t.startsWith('🔒')).length, 5, JSON.stringify(exps)); assert.ok(exps.some((t) => /^🔒 Pump motor/.test(t)));
    await setSelect('select[aria-label="Choose an experiment"]', 'motor'); await until('motor gate', `return !!document.querySelector('${GATE(1)}')`); assert.ok(await click('Cancel'));
    // a lab example is gated
    await chooser(); await setSelect('select[aria-label="Load an example"]', 'lab3'); await until('example gate', `return !!document.querySelector('${GATE(3)}')`); assert.ok(await click('Cancel')); await until('closed', `return !document.querySelector('${GATE(3)}')`);
    // (the app shows its workspace behind the dialog; what matters is that no lab content was loaded: the circuit is still empty)
    assert.equal(await js(`return document.querySelectorAll('svg[role=application] [aria-label^="Pin "]').length`), 0, 'a locked lab example must not load its circuit');
    assert.match(await js(`return document.querySelector('textarea[aria-label="sketch.ino code editor"]')?.value ?? ''`), /^void setup\(\) \{\s*\}\s*void loop\(\) \{\s*\}\s*$/, 'a locked lab example must not load its sketch');
    return { homeCards: 15, labExample: 'lab3 gated', engineExperiments: 5 };
  });
  await check('a blank practicum from New project opens with no code and unlocks nothing', async () => {
    await chooser(); await setSelect('select[aria-label="Practicum"]', 5); await until('workspace', `return !!document.querySelector('.wokwi-split')`);
    assert.equal(await js(`return !!document.querySelector('${GATE(5)}')`), false); assert.equal(await js(`return document.querySelectorAll('svg[role=application] [aria-label^="Pin "]').length`), 0, 'nothing pre-built');
    assert.deepEqual(await stored(), {}); assert.ok((await lockedSet()).has(5), 'the pre-filled practicum 5 stays locked');
  });
  await check('a wrong code is refused with a neutral message and nothing opens', async () => {
    await openGate(1); await tryCode(1, 'AAAA-BBBB-CCCC'); const m = await gateAlert(1);
    assert.match(m, /not valid for Practicum 1 \(Batch 2\)/); assert.doesNotMatch(m, /Batch [13-7]\b/); assert.doesNotMatch(m, /AAAA|[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}/);
    await stillGated(1); assert.deepEqual(await stored(), {});
  });
  await check("cross-class: another class's code for the same practicum is refused (guest is class B)", async () => {
    await tryCode(1, codes[1].C); await gateAlert(1); await stillGated(1); assert.deepEqual(await stored(), {});
  });
  await check("cross-practicum: this class's code for another practicum is refused", async () => {
    await tryCode(1, codes[2].B); await gateAlert(1); await stillGated(1); assert.deepEqual(await stored(), {});
  });
  await check('the right class and practicum code unlocks (typed lower case with spaces and padding); only that practicum opens; token stored', async () => {
    const typed = `  ${codes[1].B.toLowerCase().replace(/-/g, ' ')}  `;
    await tryCode(1, typed); await until('unlocked', `return !document.querySelector('${GATE(1)}') && !!document.querySelector('.wokwi-split')`, Boolean, 8000);
    const st = await stored(); assert.deepEqual(Object.keys(st), ['1']); assert.equal(st['1'].c, 'B'); assert.match(st['1'].t, /^[0-9a-f]{64}$/);
    const locked = await lockedSet(); assert.equal(locked.size, 14); assert.ok(!locked.has(1)); for (let n = 2; n <= 15; n++) assert.ok(locked.has(n), `practicum ${n} must stay locked`);
    const chips = await js(`return [...document.querySelectorAll('.wokwi-chip')].map(c=>c.textContent.trim())`); assert.ok(chips.includes('EXP 1') && chips.includes('EXP 2 🔒'), JSON.stringify(chips));
  });

  // ===================== B. circuit, code and Word export (practicum 1) =====================
  await check('circuit: tap a part to learn, drag UNO + resistor + LED from the sidebar, close it, wire them with real pointer drags', async () => {
    await chooser(); await setSelect('select[aria-label="Practicum"]', 1); await until('workspace', `return !!document.querySelector('.wokwi-split')`);
    await js(`[...document.querySelectorAll('.subtab')].find(b=>b.textContent==='Simulator')?.click()`); await until('canvas', `return !!document.querySelector('svg[role=application]')`);
    if (!(await js(`return !!document.querySelector('.parts-drawer')`))) await js(`document.querySelector('.parts-tab').click()`);
    // tap = learn (nothing is added); drag = add where it is released
    await js(`document.querySelector('.part-tile[data-part="wokwi-led"]').click()`); await until('how to use', `return document.querySelector('.part-learn')?.textContent`, (t) => /anode/.test(t ?? '')); await shot('02-learn');
    assert.equal(await js(`return document.querySelectorAll('svg[role=application] [aria-label^="Pin "]').length`), 0); assert.ok(await click('← All parts'));
    const box = await js(`const r=document.querySelector('svg[role=application]').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]`);
    for (const [type, fx, fy] of [['wokwi-arduino-uno', 0.4, 0.62], ['wokwi-resistor', 0.3, 0.35], ['wokwi-led', 0.65, 0.35]]) {
      const from = await js(`const t=document.querySelector('.part-tile[data-part="'+arguments[0]+'"]'); t.scrollIntoView({block:'center'}); const r=t.getBoundingClientRect(); return [Math.round(r.x+r.width/2), Math.round(r.y+r.height/2)]`, type);
      const to = [Math.round(box[0] + box[2] * fx), Math.round(box[1] + box[3] * fy)]; const mv = ([x, y]) => ({ type: 'pointerMove', duration: 120, x, y, origin: 'viewport' });
      await h.wd('POST', `/session/${h.sid}/actions`, { actions: [{ type: 'pointer', id: 'm', parameters: { pointerType: 'mouse' }, actions: [mv(from), { type: 'pointerDown', button: 0 }, mv(to), { type: 'pointerUp', button: 0 }] }] });
      await h.wd('DELETE', `/session/${h.sid}/actions`).catch(() => {}); await sleepMs(400);
    }
    await shot('02a-dragged'); await js(`document.querySelector('.parts-tab').click()`); await until('drawer closed', `return !document.querySelector('.parts-drawer')`);
    await click('Fit'); await sleepMs(300);
    await click('Fit'); await sleepMs(300);
    const names = await js(`return [...document.querySelectorAll('[aria-label^="Pin "]')].map(e=>e.getAttribute('aria-label'))`);
    const led = names.filter((n) => /^Pin led1:/.test(n)), res = names.filter((n) => /^Pin r1:/.test(n)); assert.equal(led.length, 2); assert.equal(res.length, 2); assert.ok(names.includes('Pin uno1:13'));
    const drag = async (a, b) => {
      const c = (l) => js(`const r=document.querySelector('[aria-label="'+arguments[0]+'"]').getBoundingClientRect(); return [Math.round(r.x+r.width/2), Math.round(r.y+r.height/2)]`, l);
      const [x1, y1] = await c(a), [x2, y2] = await c(b); const mv = (x, y) => ({ type: 'pointerMove', duration: 40, x, y, origin: 'viewport' });
      await h.wd('POST', `/session/${h.sid}/actions`, { actions: [{ type: 'pointer', id: 'm', parameters: { pointerType: 'mouse' }, actions: [mv(x1, y1), { type: 'pointerDown', button: 0 }, mv(Math.round((x1 + x2) / 2), y1 - 30), mv(x2 + 2, y2 + 1), { type: 'pointerUp', button: 0 }] }] });
      await h.wd('DELETE', `/session/${h.sid}/actions`).catch(() => {});
    };
    await drag('Pin uno1:13', res[0]); await drag(res[1], led[0]); await drag(led[1], 'Pin uno1:GND.1');
    await until('three wires', `return document.querySelectorAll('svg[role=application] path.wire').length`, (n) => n === 3, 6000); await shot('02-wired');
  });
  const SKETCH = 'const int LED_PIN = 13; // test: a<b && c>d, "quoted", \'single\', R&D\nvoid setup() { pinMode(LED_PIN, OUTPUT); Serial.begin(9600); }\nvoid loop() { digitalWrite(LED_PIN, HIGH); Serial.println("LED on"); delay(250); digitalWrite(LED_PIN, LOW); delay(250); }\n';
  await check('code: sketch edited, compiled by real avr-gcc, runs against the wired circuit (serial + glowing LED), Stop', async () => {
    await js(`[...document.querySelectorAll('.subtab')].find(b=>b.textContent==='sketch.ino').click()`); await until('editor', `return !!document.querySelector('textarea[aria-label="sketch.ino code editor"]')`);
    await js(`const t=document.querySelector('textarea[aria-label="sketch.ino code editor"]'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,arguments[0]); t.dispatchEvent(new Event('input',{bubbles:true}));`, SKETCH);
    assert.ok(await click('▶ Start'), 'Start'); await js(`[...document.querySelectorAll('.subtab')].find(b=>b.textContent==='Simulator').click()`);
    const serial = await until('serial', `return document.querySelector('.serial-mon')?.textContent`, (t) => /LED on/.test(t ?? ''), 60_000);
    assert.ok(await js(`return document.body.textContent.includes('real avr-gcc')`)); await shot('03-running'); assert.ok(await click('Stop')); return serial.replace(/\s+/g, ' ').slice(0, 20);
  });
  await check('circuit: "Check circuit" on the built circuit reports no problems', async () => {
    await js(`[...document.querySelectorAll('.subtab')].find(b=>b.textContent==='Check circuit')?.click()`); await sleepMs(300);
    await js(`const bs=[...document.querySelectorAll('button')].filter(x=>x.textContent.trim()==='Check circuit'); bs[bs.length-1].click()`);
    await until('result', `return document.querySelector('main')?.innerText`, (t) => /No problems found\./.test(t ?? ''), 8000);
  });
  await check('Export record is disabled after any edit until the new code has run', async () => {
    assert.equal(await exportDisabled(), false, 'the circuit and sketch ran above');
    await tab('sketch.ino'); await setArea('sketch.ino code editor', SKETCH + '// edited\n'); assert.equal(await exportDisabled(), true);
    await setArea('sketch.ino code editor', SKETCH); assert.equal(await exportDisabled(), false, 'back to exactly what ran');
  });
  await check('Word export: register number validation (empty, wrong prefix, lower case, too short, too long, markup) is refused with a message; nothing is written', async () => {
    const before = existsSync(h.DL) ? execFileSync('find', [h.DL, '-name', '*.docx'], { encoding: 'utf8' }).trim() : '';
    for (const bad of ['', 'abc', 'urk25cs6024', 'URK1', 'URK25CS6024XXXXXXXXXX', 'URK25<b>CS', 'XYZ25CS6024', 'URK 25CS6024']) {
      await exportRecord(bad); await until('alert', `return document.querySelector('${REC} [role=alert]')?.textContent`, (t) => /URK/.test(t ?? ''), 4000, bad);
      assert.equal(await js(`return !!document.querySelector('${REC} [role=status]')?.textContent`), false, `status shown for ${JSON.stringify(bad)}`); await closeRecord(); await until('closed', `return !document.querySelector('${REC}')`);
    }
    await click('Export record'); await until('dlg', `return !!document.querySelector('${REC}')`); await setInput(`${REC} input:not([placeholder])`, '   '); await setInput(`${REC} input[placeholder="URK25CS6024"]`, 'URK25CS6024'); assert.ok(await click('Export .docx'));
    assert.match(await until('name alert', `return document.querySelector('${REC} [role=alert]')?.textContent`, Boolean, 4000), /name/i); await closeRecord();
    const after = execFileSync('find', [h.DL, '-name', '*.docx'], { encoding: 'utf8' }).trim(); assert.equal(after, before, 'a refused export must not write a file');
  });
  let docx;
  await check('Word export: a valid student writes practicum-record.docx into the isolated Downloads; a second export does not overwrite it', async () => {
    await exportRecord('URK25CS6024', 'Asha'); const m = await recordResult(); assert.match(m, /^Saved: /, m); docx = m.replace(/^Saved:\s*/, '').trim();
    assert.ok(existsSync(docx)); assert.ok(realpathSync(docx).startsWith(realpathSync(h.DL) + '/')); assert.match(docx, /practicum-record.*\.docx$/);
    await closeRecord(); await exportRecord('URK25CS6024', 'Asha'); const m2 = (await recordResult()).replace(/^Saved:\s*/, '').trim(); assert.notEqual(m2, docx, 'second export reused the first path'); await closeRecord();
    assert.equal(readFileSync(docx).subarray(0, 2).toString(), 'PK'); return docx;
  });
  await check('DOCX package is valid: ZIP integrity, required OOXML parts, every XML part well-formed, relationships and content types resolve', async () => {
    execFileSync('unzip', ['-tq', docx]); const parts = zipList(docx);
    for (const p of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels', 'word/media/circuit.png']) assert.ok(parts.includes(p), `missing part ${p}`);
    assert.equal(new Set(parts).size, parts.length, 'duplicate zip entries');
    for (const p of parts.filter((x) => /\.(xml|rels)$/.test(x))) { try { execFileSync('xmllint', ['--noout', '-'], { input: zipRead(docx, p), stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { throw new Error(`part ${p} is not well-formed XML: ${e.stderr?.toString().slice(0, 200)}`); } }
    const ct = zipRead(docx, '[Content_Types].xml').toString(); assert.match(ct, /Extension="png"|PartName="\/word\/media\/circuit\.png"/); assert.match(ct, /wordprocessingml\.document\.main\+xml/);
    const rels = zipRead(docx, 'word/_rels/document.xml.rels').toString(); const rid = /Id="([^"]+)"[^>]*Target="media\/circuit\.png"|Target="media\/circuit\.png"[^>]*Id="([^"]+)"/.exec(rels); assert.ok(rid, 'document.xml.rels does not reference circuit.png');
    const doc = zipRead(docx, 'word/document.xml').toString(); assert.ok(doc.includes(`r:embed="${rid[1] ?? rid[2]}"`), 'document.xml does not embed the circuit image'); assert.match(doc, /<w:drawing>/);
    for (const rel of [...rels.matchAll(/Target="([^"]+)"/g)].map((m) => m[1]).filter((t) => !/^https?:/.test(t))) assert.ok(parts.includes(`word/${rel}`), `relationship target missing: ${rel}`);
    return { parts: parts.length };
  });
  await check('DOCX content: student name, register number, class B, date, practicum, circuit picture and the exact sketch code', async () => {
    const text = textOf(zipRead(docx, 'word/document.xml').toString());
    assert.match(text, /Practicum No\.1 \(Batch 2\)/); assert.ok(text.includes('Asha')); assert.ok(text.includes('URK25CS6024'));
    const d = new Date(); const p = (n) => String(n).padStart(2, '0'); assert.ok(text.includes(`${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`), 'date');
    for (const s of ['Smart irrigation pump', 'Practical Significance', 'Competency and Industry-Specific Practical Skills', 'Relevant CO(s)', 'Practical Outcome (PrO)', 'Circuit diagram', 'Fig. 1', 'Source code', 'sketch.ino']) assert.ok(text.includes(s), `missing: ${s}`);
    for (const line of SKETCH.trim().split('\n')) assert.ok(text.replace(/\s+/g, ' ').includes(line.replace(/\s+/g, ' ')), `sketch line missing or altered: ${line}`);
    const png = zipRead(docx, 'word/media/circuit.png'); assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a'); const w = png.readUInt32BE(16), ht = png.readUInt32BE(20); assert.ok(w >= 200 && ht >= 100, `circuit image ${w}x${ht}`);
    assert.ok(text.indexOf('Circuit diagram') < text.indexOf('Source code'), 'section order');
    filled(text); assert.match(text, /compiled with avr-gcc and run on an emulated ATmega328P/); assert.match(text, /Serial Monitor held/); return { circuitPng: `${w}x${ht}` };
  });

  await check('switching from a built practicum to another blank one asks first, and needs no code', async () => {
    await chooser();
    try { await setSelect('select[aria-label="Practicum"]', 4); } catch (e) { if (!/unexpected alert open/.test(e.message)) throw e; }
    assert.ok(await acceptSwitchConfirm(), 'confirmation shown'); await until('workspace', `return !!document.querySelector('.wokwi-split') && !document.querySelector('${GATE(4)}')`);
  });

  // ===================== A (cont.). delay, persistence, class change =====================
  await check('5 wrong codes in a row impose a delay: no delay before the 5th, then Unlock is disabled with a countdown, the right code is not accepted, the delay survives closing the dialog, and it ends', async () => {
    await openGate(2); // the successful unlock above reset the counter
    for (let i = 1; i <= 4; i++) { await tryCode(2, `ZZZ${i}-ZZZ${i}-ZZZ${i}`); await gateAlert(2); await sleepMs(250); assert.equal(await js(`return !!document.querySelector('${GATE(2)} [role=status]')`), false, `delay shown after only ${i} wrong codes`); }
    await tryCode(2, 'ZZZ5-ZZZ5-ZZZ5'); const wait = await until('countdown', `return document.querySelector('${GATE(2)} [role=status]')?.textContent`, (t) => /Try again in \d+ s/.test(t ?? ''), 5000);
    const secs = Number(/in (\d+) s/.exec(wait)[1]); assert.ok(secs >= 25 && secs <= 31, `first delay should be 30 s (countdown rounds up on a 500 ms tick), saw ${secs}`);
    await setInput(`${GATE(2)} ${CODE_INPUT}`, codes[2].B); assert.equal(await js(`return [...document.querySelectorAll('${GATE(2)} button')].find(b=>b.textContent.trim()==='Unlock').disabled`), true, 'Unlock must be disabled during the delay');
    await js(`document.querySelector('${GATE(2)} input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`); await sleepMs(400); await stillGated(2); assert.equal((await stored())['2'], undefined, 'the right code must not unlock during the delay');
    await js(`[...document.querySelectorAll('${GATE(2)} button')].find(b=>b.textContent.trim()==='Cancel').click()`); await openGate(2);
    await until('delay persists after reopening', `return document.querySelector('${GATE(2)} [role=status]')?.textContent`, (t) => /Try again in \d+ s/.test(t ?? ''), 3000);
    await until('delay ends', `return document.querySelector('${GATE(2)} [role=status]')?.textContent ?? ''`, (t) => t === '', 40_000);
    await tryCode(2, codes[2].B); await until('unlocked after the delay', `return !document.querySelector('${GATE(2)}') && !!document.querySelector('.wokwi-split')`, Boolean, 8000); return { firstDelayS: secs };
  });
  await check('restart: unlocks persist (1 and 2 open), the class and name are remembered, the 13 others stay locked', async () => {
    await h.relaunch(); await until('still signed in', `return document.querySelector('.greeting')?.textContent`, (t) => t === 'Welcome, Asha!');
    assert.equal(await js(`return !!document.querySelector('main.welcome') || !!document.querySelector('#class-title')`), false, 'neither sign-in nor class is asked again');
    const locked = await lockedSet(); assert.equal(locked.size, 13); assert.ok(!locked.has(1) && !locked.has(2) && locked.has(13)); assert.equal(Object.keys(await stored()).sort().join(), '1,2');
  });
  await check('class change on the same computer: the new class must use its own code for new practicums; earlier unlocks stay (they belong to the computer, not the guest) and records print the current student\'s class', async () => {
    await js(`window.confirm = () => true`); // accepts "Switch practicum?" further down
    await goHome(); await js(`document.querySelector('.account-btn').click()`); await until('menu', `return !!document.querySelector('.account-menu')`); assert.ok(await click('Log out')); await signIn('Ravi', 'C');
    const locked = await lockedSet(); assert.ok(!locked.has(1) && !locked.has(2) && locked.has(3), 'practicums unlocked by class B stay unlocked for the next guest on this computer');
    await openGate(3); await tryCode(3, codes[3].B); await gateAlert(3); await stillGated(3); // class B's code is refused for a class C student
    assert.match(await js(`return document.querySelector('${GATE(3)} [role=alert]').textContent`), /\(Batch 3\)/);
    await tryCode(3, codes[3].C); await until('unlocked', `return !document.querySelector('${GATE(3)}') && !!document.querySelector('.wokwi-split')`, Boolean, 8000);
    assert.deepEqual(Object.fromEntries(Object.entries(await stored()).map(([k, v]) => [k, v.c])), { 1: 'B', 2: 'B', 3: 'C' });
    const recs = {};
    for (const n of [3, 1]) { await chooser(); await setSelect('select[aria-label="Practicum"]', n); await until('ws', `return !!document.querySelector('.wokwi-split')`); assert.equal(await exportDisabled(), true, 'an empty practicum cannot be exported'); await buildAndRun(); await exportRecord('URK25CS6024'); const m = await recordResult(); recs[n] = m.replace(/^Saved:\s*/, '').trim(); await closeRecord(); }
    const t3 = textOf(zipRead(recs[3], 'word/document.xml').toString()), t1 = textOf(zipRead(recs[1], 'word/document.xml').toString());
    assert.match(t3, /Practicum No\.3 \(Batch 3\)/); assert.match(t1, /Practicum No\.1 \(Batch 3\)/); assert.ok(t3.includes('Ravi') && t1.includes('Ravi') && !t1.includes('Asha'), 'each record carries the current guest\'s name');
    const after = await lockedSet(); assert.equal(after.size, 12); for (const n of [1, 2, 3]) assert.ok(!after.has(n)); for (let n = 4; n <= 15; n++) assert.ok(after.has(n), `practicum ${n} must stay locked`);
  });
  await check('practicums opened with a code have Export record: locked until run, then the record holds that practicum\'s own code (1 simulator, 7 ARM, 10 VHDL)', async () => {
    const card = async (n) => { await goHome(); await js(`[...document.querySelectorAll('${CARD_CHIPS}')].find(x=>parseInt(x.textContent.slice(4),10)===arguments[0]).closest('button').click()`, n); };
    const save = async () => { await exportRecord('URK25CS6024'); const f = (await recordResult()).replace(/^Saved:\s*/, '').trim(); await closeRecord(); return { f, text: textOf(zipRead(f, 'word/document.xml').toString()) }; };
    const allowed = () => until('export allowed', `return ${REC_BTN}?.disabled === false`, Boolean, 90_000);
    await card(1); await until('export button', `return !!${REC_BTN}`); assert.equal(await exportDisabled(), true, 'locked before a run');
    assert.ok(await click('▶ Start')); await allowed(); assert.ok(await click('Stop')); const r1 = await save();
    assert.match(r1.text, /Practicum No\.1 \(Batch 3\)/); filled(r1.text); assert.match(r1.text, /printed readings above 2600/); assert.match(r1.text, /sketch\.ino/); assert.ok(zipList(r1.f).includes('word/media/circuit.png'));
    for (const [n, run, file, other] of [[7, 'Run', 'exp07.S', 'traffic.vhd'], [10, 'Run testbench', 'traffic.vhd', 'exp07.S']]) {
      await unlockUi(n, codes[n].C); await until('export button', `return !!${REC_BTN}`); assert.equal(await exportDisabled(), true, `practicum ${n} locked before a run`);
      assert.ok(await click(run)); await allowed(); const r = await save(); filled(r.text); assert.match(r.text, n === 7 ? /R4 = 0x0000004C/ : /lights: 100 → 001 → 010 → 100/);
      assert.ok(r.text.includes(`Practicum No.${n} (Batch 3)`)); assert.ok(r.text.includes(file)); assert.ok(!r.text.includes(other) && !r.text.includes('sketch.ino')); assert.ok(!zipList(r.f).includes('word/media/circuit.png'), 'no unrelated circuit picture');
    }
    await goHome(); await chooser(); assert.ok(await click('Blank project (empty circuit and code)')); await until('workspace', `return !!document.querySelector('.wokwi-split')`);
    assert.equal(await js(`return !!${REC_BTN}`), false, 'a plain blank project is not a practicum');
  });
  await check('no uncaught JavaScript errors during the whole session', async () => { const e = await js('return window.__lesE2eErrors ?? null'); assert.deepEqual(e, []); });
} catch { /* recorded by check() */ } finally { await h.finish('lock/export e2e'); }
