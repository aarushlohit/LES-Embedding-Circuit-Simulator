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

import { latestJson, REPO } from '../../tools/make-latest-json.mjs';
test('updater: endpoint is the GitHub Releases latest.json of this repository and the pubkey is never embedded', () => {
  const o = JSON.parse(readFileSync('apps/desktop/src-tauri/tauri.updater.conf.json', 'utf8'));
  assert.deepEqual(o.plugins.updater.endpoints, [`${REPO}/releases/latest/download/latest.json`]); assert.equal(o.bundle.createUpdaterArtifacts, true); assert.match(o.plugins.updater.pubkey, /^__SET_BY_RELEASE_WORKFLOW/);
  assert.equal(JSON.parse(readFileSync('apps/desktop/src-tauri/tauri.conf.json', 'utf8')).plugins?.updater, undefined);
});
test('latest.json: versioned URLs, refuses unsigned or unsafe entries (inputs below are test strings, not real signatures)', () => {
  const j = latestJson({ version: '0.1.0-alpha', assets: [{ platform: 'linux-x86_64', file: 'Lohit_Embedded_Studio.AppImage.tar.gz', signature: 'TEST-SIGNATURE-STRING' }], pubDate: '2026-12-18T00:00:00Z' });
  assert.equal(j.platforms['linux-x86_64'].url, `${REPO}/releases/download/v0.1.0-alpha/Lohit_Embedded_Studio.AppImage.tar.gz`);
  assert.throws(() => latestJson({ version: '0.1.0', assets: [{ platform: 'p', file: 'a.tar.gz', signature: ' ' }] }), /unsigned/);
  assert.throws(() => latestJson({ version: 'v1', assets: [{ platform: 'p', file: 'a', signature: 'x' }] }), /semver/);
  assert.throws(() => latestJson({ version: '1.0.0', assets: [{ platform: 'p', file: '../a', signature: 'x' }] }), /unsafe/);
});
test('release workflow never publishes: no release action, no tag trigger, no gh release', () => {
  const w = readFileSync('.github/workflows/release.yml', 'utf8'); assert.doesNotMatch(w, /action-gh-release|gh release|create-release|\bpush:|tags:/); assert.match(w, /upload-artifact/);
});
