import { spawn } from 'node:child_process';
// Locale probe for T01 (Created by AarushLohit). Usage: env LC_ALL=C.UTF-8 node tests/e2e/locale-probe.mjs
// Launches the real app and prints navigator.language, #root child count and any Intl error.
const APP = process.env.LES_APP ?? new URL('../../apps/desktop/src-tauri/target/debug/lohit-studio', import.meta.url).pathname;
const port = 4500 + Math.floor(Math.random() * 300);
const driver = spawn('tauri-driver', ['--port', String(port), '--native-port', String(port + 400)], { stdio: ['ignore', 'ignore', 'ignore'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wd = async (m, p, b) => { const r = await fetch(`http://127.0.0.1:${port}${p}`, { method: m, headers: { 'content-type': 'application/json' }, body: b && JSON.stringify(b) }); return (await r.json()).value; };
try { await sleep(1200); const s = await wd('POST', '/session', { capabilities: { alwaysMatch: { 'tauri:options': { application: APP } } } }); await sleep(3000);
  console.log(JSON.stringify(await wd('POST', `/session/${s.sessionId}/execute/sync`, { script: 'let e=null; try{new Intl.NumberFormat(navigator.language)}catch(x){e=String(x)} return {lang:navigator.language, langs:navigator.languages, root:document.getElementById("root").children.length, e}', args: [] })));
  await wd('DELETE', `/session/${s.sessionId}`); } finally { driver.kill(); }
