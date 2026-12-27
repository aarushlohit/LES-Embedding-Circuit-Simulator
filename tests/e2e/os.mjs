// What differs between Linux and Windows for the desktop E2E suites. Created by AarushLohit.
// Linux: every run gets its own HOME and XDG folders. Windows finds a user's folders through the system, not the environment, so there the suites use the
// real profile and are meant for a throw-away CI machine (LES_E2E_REAL_PROFILE=1 says so); they refuse to run without it.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

export const WIN = process.platform === 'win32';
const target = (f) => fileURLToPath(new URL(`../../apps/desktop/src-tauri/target/e2e-build/${f}`, import.meta.url));
export const APP = process.env.LES_APP ?? target(WIN ? 'debug/lohit-studio.exe' : 'debug/lohit-studio');
export const CODES = process.env.LES_E2E_CODES ?? target('codes.json');

export function folders(OUT) {
  mkdirSync(OUT, { recursive: true });
  if (WIN) {
    if (process.env.LES_E2E_REAL_PROFILE !== '1') throw new Error('On Windows this suite writes to your real LES projects and Downloads. Run it on a throw-away machine with LES_E2E_REAL_PROFILE=1.');
    const HOME = process.env.USERPROFILE, DL = join(HOME, 'Downloads'); mkdirSync(DL, { recursive: true });
    return { HOME, DL, DATA: process.env.APPDATA, env: { ...process.env } };
  }
  const HOME = join(OUT, 'home'), DATA = join(HOME, '.local/share'), CONF = join(HOME, '.config'), CACHE = join(HOME, '.cache'), DL = join(HOME, 'Downloads');
  for (const d of [DATA, CONF, CACHE, DL]) mkdirSync(d, { recursive: true, mode: 0o700 });
  writeFileSync(join(CONF, 'user-dirs.dirs'), 'XDG_DOWNLOAD_DIR="$HOME/Downloads"\n');
  return { HOME, DL, DATA, env: { ...process.env, HOME, XDG_DATA_HOME: DATA, XDG_CONFIG_HOME: CONF, XDG_CACHE_HOME: CACHE } };
}
/** tauri-driver arguments; on Windows it drives WebView2 through Edge's driver (LES_EDGE_DRIVER). */
export const driverArgs = (port, native) => ['--port', String(port), '--native-port', String(native), ...(WIN && process.env.LES_EDGE_DRIVER ? ['--native-driver', process.env.LES_EDGE_DRIVER] : [])];
/** Session options. On Windows Edge's driver gives the app a new empty profile at every start; a fixed one lets the suites check that LES remembers the student after a restart. */
export const session = (OUT) => ({ capabilities: { alwaysMatch: { 'tauri:options': { application: APP, ...(WIN ? { webviewOptions: { userDataFolder: join(OUT, 'webview') } } : {}) } } } });
export const inside = (p, dir) => { const r = relative(realpathSync(dir), realpathSync(p)); return !!r && !r.startsWith('..') && !isAbsolute(r); };
export const findFiles = (dir, ext) => readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith(ext)).sort().join('\n');
/** Kill the app under test without warning; returns how many processes died. */
export function killApp(HOME) {
  if (WIN) { // only the program under test: an installed LES that somebody is using has another path
    const r = spawnSync('powershell', ['-NoProfile', '-Command', `Get-Process lohit-studio -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${resolve(APP)}' } | ForEach-Object { Stop-Process -Id $_.Id -Force; $_.Id }`], { encoding: 'utf8' }); return r.stdout.split(/\s+/).filter(Boolean).length;
  }
  let killed = 0;
  for (const pid of readdirSync('/proc').filter((x) => /^\d+$/.test(x))) { try { const env = readFileSync(`/proc/${pid}/environ`, 'utf8'); const cmd = readFileSync(`/proc/${pid}/cmdline`, 'utf8'); if (env.includes(`HOME=${HOME}\0`) && cmd.includes('lohit-studio')) { process.kill(Number(pid), 'SIGKILL'); killed++; } } catch { /* process gone or not ours */ } }
  return killed;
}
// ZIP and XML checks with tools that are not LES code: unzip and xmllint on Linux, Windows' own tar.exe and .NET XML parser on Windows
const TAR = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'); const unpacked = new Map();
const unpack = (f) => { if (!unpacked.has(f)) { const d = mkdtempSync(join(tmpdir(), 'les-zip-')); execFileSync(TAR, ['-xf', f, '-C', d]); unpacked.set(f, d); } return unpacked.get(f); };
export const zipTest = (f) => (WIN ? void unpack(f) : void execFileSync('unzip', ['-tq', f]));
export const zipList = (f) => (WIN ? execFileSync(TAR, ['-tf', f], { encoding: 'utf8' }) : execFileSync('unzip', ['-Z1', f], { encoding: 'utf8' })).split(/\r?\n/).filter(Boolean);
export const zipRead = (f, p) => (WIN ? readFileSync(join(unpack(f), p)) : execFileSync('unzip', ['-p', f, p.replace(/[[\]*?]/g, '\\$&')], { maxBuffer: 64 << 20 })); // unzip globs: escape [Content_Types].xml
export function xmlCheck(xml) {
  if (!WIN) { execFileSync('xmllint', ['--noout', '-'], { input: xml, stdio: ['pipe', 'pipe', 'pipe'] }); return; }
  const f = join(mkdtempSync(join(tmpdir(), 'les-xml-')), 'x.xml'); writeFileSync(f, xml);
  execFileSync('powershell', ['-NoProfile', '-Command', `$ErrorActionPreference='Stop'; $d = New-Object System.Xml.XmlDocument; $d.Load('${f}')`], { stdio: ['ignore', 'pipe', 'pipe'] });
}
