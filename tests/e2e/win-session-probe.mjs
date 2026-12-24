// Windows only, diagnosis: how can Edge's driver get a session with the app? Prints what each way of starting does. Created by AarushLohit.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { APP } from './os.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const dir = mkdtempSync(join(tmpdir(), 'les-probe-'));
const ps = (c) => { try { return execFileSync('powershell', ['-NoProfile', '-Command', c], { encoding: 'utf8' }).trim(); } catch (e) { return `ps failed: ${e.message}`; } };
const show = () => console.log(ps(`Get-CimInstance Win32_Process | ? { $_.Name -match 'lohit|msedge' } | % { "$($_.ProcessId) parent $($_.ParentProcessId) $($_.Name) $($_.CommandLine)".Substring(0, [Math]::Min(700, "$($_.ProcessId) parent $($_.ParentProcessId) $($_.Name) $($_.CommandLine)".Length)) }; Get-Process lohit-studio -EA SilentlyContinue | % { "window: '$($_.MainWindowTitle)' responding $($_.Responding)" }`));
const killMine = (pids) => { for (const p of pids) if (p) try { execFileSync('taskkill', ['/F', '/T', '/PID', String(p)], { stdio: 'ignore' }); } catch { /* already gone */ } };
async function attempt(name, port, caps, before) {
  console.log(`\n===== ${name}`); const log = join(dir, `${port}.log`);
  const d = spawn(process.env.LES_EDGE_DRIVER, [`--port=${port}`, '--verbose', `--log-path=${log}`], { stdio: 'ignore' }); await sleep(1500);
  const app = before?.(); if (app) { await sleep(8000); try { console.log('devtools:', JSON.stringify(await (await fetch('http://127.0.0.1:9333/json/list', { signal: AbortSignal.timeout(3000) })).json()).slice(0, 500)); } catch (e) { console.log('devtools not reachable:', e.message); } }
  const t = Date.now(); let sid;
  const watch = setTimeout(show, 15_000);
  try {
    const r = await (await fetch(`http://127.0.0.1:${port}/session`, { method: 'POST', body: JSON.stringify({ capabilities: { alwaysMatch: caps } }), signal: AbortSignal.timeout(75_000) })).json(); sid = r.value?.sessionId; console.log(sid ? 'SESSION' : 'REFUSED', Date.now() - t, 'ms', JSON.stringify(r).slice(0, 700));
    if (sid) console.log('title:', JSON.stringify(await (await fetch(`http://127.0.0.1:${port}/session/${sid}/title`)).json()));
  } catch (e) { console.log('NO ANSWER', Date.now() - t, 'ms', e.message); }
  clearTimeout(watch); console.log('--- driver log'); if (existsSync(log)) console.log(readFileSync(log, 'utf8').split(/\r?\n/).map((l) => l.slice(0, 260)).slice(0, 70).join('\n'));
  killMine([app?.pid, d.pid]); await sleep(1500);
}
const opts = (o) => ({ browserName: 'webview2', 'ms:edgeOptions': o });
await attempt('A: the driver starts the app (what tauri-driver does)', 9511, { 'ms:edgeChromium': true, ...opts({ binary: APP, args: [] }) });
await attempt('B: the app starts by itself with a debugging port, the driver attaches', 9512, opts({ debuggerAddress: '127.0.0.1:9333' }), () => spawn(APP, [], { stdio: 'ignore', env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9333', WEBVIEW2_USER_DATA_FOLDER: join(dir, 'wv') } }));
process.exit(0);
