// Reports which release-signing inputs are still missing. Never prints a secret value. Created by AarushLohit.
import { readFileSync, existsSync } from 'node:fs';
export function releaseMissing(env = process.env, root = new URL('..', import.meta.url).pathname) {
  const m = [];
  const conf = JSON.parse(readFileSync(`${root}apps/desktop/src-tauri/tauri.conf.json`, 'utf8'));
  if (!env.TAURI_UPDATER_PUBKEY || /__SET|PLACEHOLDER|TODO|</i.test(env.TAURI_UPDATER_PUBKEY)) m.push('updater public key not provided (repository variable TAURI_UPDATER_PUBKEY)');
  if (conf.plugins?.updater?.pubkey) m.push('tauri.conf.json must not embed an updater pubkey; it is injected from TAURI_UPDATER_PUBKEY at build time');
  for (const k of ['TAURI_SIGNING_PRIVATE_KEY', 'TAURI_SIGNING_PRIVATE_KEY_PASSWORD', 'GPG_PRIVATE_KEY']) if (!env[k]) m.push(`secret ${k} not provided`);
  if (!existsSync(`${root}packaging/offline-bundle.pub`)) m.push('packaging/offline-bundle.pub missing');
  m.push(...['WINDOWS_CERTIFICATE', 'APPLE_CERTIFICATE'].filter((k) => !env[k]).map((k) => `${k} not provided (Windows/macOS signing unavailable)`));
  return m;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const m = releaseMissing(); for (const x of m) console.log(`MISSING: ${x}`);
  console.log(m.length ? `UNSIGNED: ${m.length} release input(s) missing` : 'release configuration complete');
  if (process.argv.includes('--require') && m.some((x) => !/Windows|macOS/.test(x))) process.exit(1);
}
