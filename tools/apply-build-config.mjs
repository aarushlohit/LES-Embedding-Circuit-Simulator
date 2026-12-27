// Release builds only: writes the class-activity server into packaging/telemetry.json from LES_TELEMETRY_URL and LES_TELEMETRY_KEY, and reports whether the
// Google client secret (LES_GOOGLE_CLIENT_SECRET, compiled into the app) is present. Never prints a value. Without them the build still works, with
// class activity off and Google sign-in shown as "not set up". Created by AarushLohit.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
export function telemetryConfig(env) {
  const url = (env.LES_TELEMETRY_URL ?? '').trim(), key = (env.LES_TELEMETRY_KEY ?? '').trim();
  if (!url && !key) return null;
  const u = URL.canParse(url) ? new URL(url) : null;
  if (u?.protocol !== 'https:' || u.username || u.password) throw new Error('LES_TELEMETRY_URL must be an https:// address without a user name');
  if (key.length < 16) throw new Error('LES_TELEMETRY_KEY must have at least 16 characters (node server/index.mjs --init prints one)');
  return { url, key };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const c = telemetryConfig(process.env); if (c) writeFileSync(fileURLToPath(new URL('../packaging/telemetry.json', import.meta.url)), JSON.stringify(c, null, 2) + '\n');
  console.log(`class activity: ${c ? 'ON' : 'off (LES_TELEMETRY_URL and LES_TELEMETRY_KEY are not set)'}`); console.log(`Google sign-in: ${process.env.LES_GOOGLE_CLIENT_SECRET?.trim() ? 'ON' : 'off (LES_GOOGLE_CLIENT_SECRET is not set)'}`);
}
