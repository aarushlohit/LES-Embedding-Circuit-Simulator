// Builds the desktop app for E2E with a freshly generated test code table. Created by AarushLohit.
// usage: source tools/les-dev-env.sh && node tests/e2e/build-e2e-app.mjs
// Output (all under the git-ignored src-tauri/target/e2e-build): the app, codes.json (plain TEST codes, mode 600), table.json (hashes).
// The production `dist` and the normal debug build are not touched: the frontend goes to dist-e2e and cargo uses its own target dir.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateE2eCodes } from './e2e-codes.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url)); const WIN = process.platform === 'win32';
const DESKTOP = join(ROOT, 'apps/desktop'), TARGET = join(DESKTOP, 'src-tauri/target/e2e-build');
export const E2E_APP = join(TARGET, WIN ? 'debug/lohit-studio.exe' : 'debug/lohit-studio'), E2E_CODES = join(TARGET, 'codes.json');
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(TARGET, { recursive: true });
  const { table, codes } = await generateE2eCodes();
  const tablePath = join(TARGET, 'table.json');
  writeFileSync(tablePath, JSON.stringify(table)); writeFileSync(E2E_CODES, JSON.stringify(codes), { mode: 0o600 }); chmodSync(E2E_CODES, 0o600);
  const run = (cmd, args, opts) => { const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts }); if (r.status !== 0) { console.error(`${cmd} ${args.join(' ')} failed (${r.status})`); process.exit(1); } };
  rmSync(join(DESKTOP, 'dist-e2e'), { recursive: true, force: true });
  run('npm', ['run', 'build'], { shell: WIN, cwd: DESKTOP, env: { ...process.env, LES_E2E_CODE_TABLE: tablePath } });
  const conf = join(TARGET, 'e2e.conf.json'); const cfg = { build: { frontendDist: '../dist-e2e', beforeBuildCommand: '' } };
  // WebView2 158 ignores the driver's WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS, so the TEST build asks for a debugging port itself (0 = any free one). The first two are wry's own defaults.
  if (WIN) cfg.app = { windows: JSON.parse(readFileSync(join(DESKTOP, 'src-tauri/tauri.conf.json'), 'utf8')).app.windows.map((w) => ({ ...w, additionalBrowserArgs: '--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required --remote-debugging-port=0' })) };
  writeFileSync(conf, JSON.stringify(cfg));
  run(process.execPath, [join(ROOT, 'node_modules/@tauri-apps/cli/tauri.js'), 'build', '--debug', '--no-bundle', '--config', conf],
    { cwd: DESKTOP, env: { ...process.env, CARGO_TARGET_DIR: TARGET } });
  console.log(`E2E app: ${E2E_APP}\nTest codes (generated for this build only): ${E2E_CODES}`);
}
