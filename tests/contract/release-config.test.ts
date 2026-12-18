// The release configuration never fakes credentials: with nothing supplied it reports missing items and refuses. Created by AarushLohit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { releaseMissing } from '../../tools/check-release-config.mjs';
test('with no secrets every signing input is reported missing and --require fails', () => {
  const m = releaseMissing({}); assert.ok(m.some((x: string) => /updater public key/.test(x))); assert.ok(m.some((x: string) => /TAURI_SIGNING_PRIVATE_KEY/.test(x)));
  const r = spawnSync(process.execPath, ['tools/check-release-config.mjs', '--require'], { env: { PATH: process.env.PATH }, encoding: 'utf8' }); assert.equal(r.status, 1); assert.match(r.stdout, /UNSIGNED/);
});
test('no credential-looking material is committed and the example OAuth config holds only placeholders', () => {
  const ex = readFileSync('apps/desktop/src-tauri/oauth.config.example.json', 'utf8'); assert.match(ex, /<YOUR-DESKTOP-CLIENT-ID>/); assert.doesNotMatch(ex, /client_secret|GOCSPX/);
  assert.doesNotMatch(readFileSync('.github/workflows/release.yml', 'utf8'), /push:|tags:/);
  const ig = readFileSync('.gitignore', 'utf8'); for (const p of ['oauth.config.json', '*.key.pem', '*.pfx']) assert.ok(ig.includes(p));
});
