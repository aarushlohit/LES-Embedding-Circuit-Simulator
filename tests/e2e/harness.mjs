// Shared WebDriver harness for the focused desktop E2E files (lock-export.e2e.mjs). Created by AarushLohit.
// Same isolation as desktop.e2e.mjs: own HOME, XDG dirs and Downloads under LES_E2E_OUT, free ports, readiness predicates instead of sleeps.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, mkdtempSync, existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const here = new URL('.', import.meta.url).pathname;
export const E2E_APP = process.env.LES_APP ?? join(here, '../../apps/desktop/src-tauri/target/e2e-build/debug/lohit-studio');
export const E2E_CODES = process.env.LES_E2E_CODES ?? join(here, '../../apps/desktop/src-tauri/target/e2e-build/codes.json');

/** The generated TEST codes for this build. Fails loudly (never skips) when the E2E app has not been built. */
export function loadTestCodes() {
  if (!existsSync(E2E_APP) || !existsSync(E2E_CODES)) throw new Error(`E2E app or its generated test codes are missing (${E2E_APP}, ${E2E_CODES}). Run: source tools/les-dev-env.sh && node tests/e2e/build-e2e-app.mjs`);
  return JSON.parse(readFileSync(E2E_CODES, 'utf8'));
}
const freePort = () => new Promise((res, rej) => { const s = createServer(); s.on('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function createHarness() {
  const OUT = resolve(process.env.LES_E2E_OUT ?? mkdtempSync(join(tmpdir(), 'les-e2e-')));
  const HOME = join(OUT, 'home'), DATA = join(HOME, '.local/share'), CONF = join(HOME, '.config'), CACHE = join(HOME, '.cache'), DL = join(HOME, 'Downloads');
  for (const d of [DATA, CONF, CACHE, DL]) mkdirSync(d, { recursive: true, mode: 0o700 });
  writeFileSync(join(CONF, 'user-dirs.dirs'), 'XDG_DOWNLOAD_DIR="$HOME/Downloads"\n');
  const PORT = await freePort(); let NATIVE = await freePort(); while (NATIVE === PORT) NATIVE = await freePort();
  const env = { ...process.env, HOME, XDG_DATA_HOME: DATA, XDG_CONFIG_HOME: CONF, XDG_CACHE_HOME: CACHE };
  const driverLog = [];
  const driver = spawn('tauri-driver', ['--port', String(PORT), '--native-port', String(NATIVE)], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  driver.stdout.on('data', (b) => driverLog.push(String(b))); driver.stderr.on('data', (b) => driverLog.push(String(b)));
  let driverExit = null; driver.on('exit', (c, s) => { driverExit = `exit ${c ?? s}`; });

  const h = { OUT, HOME, DL, DATA, PORT, sid: null, results: [], t0: Date.now() };
  h.wd = async (method, path, body) => {
    const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method, headers: { 'content-type': 'application/json', connection: 'close' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(method === 'POST' && path === '/session' ? 60_000 : 15_000) });
    const j = await r.json(); if (!r.ok) throw new Error(`${method} ${path}: ${JSON.stringify(j).slice(0, 400)}`); return j.value;
  };
  h.js = (script, ...args) => h.wd('POST', `/session/${h.sid}/execute/sync`, { script, args });
  h.until = async (what, script, pred = Boolean, timeoutMs = 20_000, ...args) => {
    const t0 = Date.now(); let last;
    for (;;) {
      try { last = await h.js(script, ...args); if (pred(last)) return last; } catch (e) { last = `error: ${e.message}`; }
      if (Date.now() - t0 > timeoutMs) throw new Error(`timed out after ${timeoutMs} ms waiting for ${what}; last = ${String(JSON.stringify(last)).slice(0, 300)}`);
      await sleep(100);
    }
  };
  h.click = (text, scope = 'document') => h.js(`const b=[...${scope}.querySelectorAll('button')].find(x=>x.textContent.trim()===arguments[0]&&!x.disabled); if(!b) return false; b.click(); return true;`, text);
  h.setInput = (selector, value) => h.js(`const i=document.querySelector(arguments[0]); if(!i) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,String(arguments[1]));
    i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); return true;`, selector, value);
  h.setSelect = (selector, value) => h.js(`const s=document.querySelector(arguments[0]); if(!s) return false; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,String(arguments[1])); s.dispatchEvent(new Event('change',{bubbles:true})); return true;`, selector, value);
  h.shot = async (name) => { try { writeFileSync(join(OUT, `${name}.png`), Buffer.from(await h.wd('GET', `/session/${h.sid}/screenshot`), 'base64')); } catch (e) { console.log(`  (screenshot ${name} unavailable: ${e.message})`); } };
  h.waitDriver = async () => { for (let i = 0; ; i++) { try { await fetch(`http://127.0.0.1:${PORT}/status`); return; } catch { if (i > 200 || driverExit) throw new Error(`tauri-driver did not start (${driverExit ?? 'timeout'})`); await sleep(50); } } };
  h.open = async () => { h.sid = (await h.wd('POST', '/session', { capabilities: { alwaysMatch: { 'tauri:options': { application: E2E_APP } } } })).sessionId;
    await h.js(`window.__lesE2eErrors=[]; const push=(k,v)=>window.__lesE2eErrors.length<50&&window.__lesE2eErrors.push(k+': '+String(v).slice(0,300)); const ce=console.error; console.error=(...a)=>{ push('console.error', a.map(String).join(' ')); ce(...a); };
      addEventListener('error',(e)=>push('error',e.message)); addEventListener('unhandledrejection',(e)=>push('rejection',e.reason));`); };
  /** Closes the app window and starts it again on the same HOME (what a student does when restarting LES). */
  h.relaunch = async () => { await h.wd('DELETE', `/session/${h.sid}`).catch(() => {}); h.sid = null; await sleep(1500); await h.open(); };
  h.check = async (name, fn) => {
    const s = Date.now();
    try { const v = await fn(); h.results.push({ name, ok: true, ms: Date.now() - s, v }); console.log('ok  ', name, v === undefined ? '' : JSON.stringify(v).slice(0, 200)); }
    catch (e) {
      const r = { name, ok: false, ms: Date.now() - s, error: e.message, stack: String(e.stack).split('\n').slice(0, 6).join('\n') }; h.results.push(r); console.log('FAIL', name, e.message);
      try { r.page = await h.js('return { alerts: [...document.querySelectorAll("[role=alert]")].map(x=>x.textContent.slice(0,200)), jsErrors: window.__lesE2eErrors ?? null, body: document.body.innerText.slice(0, 800) }'); } catch (e2) { r.page = `unavailable: ${e2.message}`; }
      await h.shot(`fail-${h.results.length}`); throw e;
    }
  };
  /** Always call (finally): ends the session and the driver, writes result.json, sets the exit code. */
  h.finish = async (title) => {
    if (h.sid) await h.wd('DELETE', `/session/${h.sid}`).catch(() => {});
    driver.stdout.destroy(); driver.stderr.destroy();
    if (!driverExit) { driver.kill(); for (let n = 0; n < 40 && !driverExit; n++) await sleep(50); if (!driverExit) { driver.kill('SIGKILL'); h.results.push({ name: 'driver teardown', ok: false, error: 'driver did not exit after SIGTERM' }); } }
    const failed = h.results.filter((r) => !r.ok).length;
    const summary = { title, ok: failed === 0 && h.results.length > 0, passed: h.results.length - failed, total: h.results.length, ms: Date.now() - h.t0, out: OUT, results: h.results, driverLog: driverLog.join('').slice(-2000) };
    writeFileSync(join(OUT, 'result.json'), JSON.stringify(summary, null, 2));
    console.log(`\n${summary.passed}/${summary.total} ${title} checks passed in ${summary.ms} ms (artifacts in ${OUT})`); process.exitCode = summary.ok ? 0 : 1;
  };
  return h;
}
