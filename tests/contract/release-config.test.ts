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
  assert.equal(o.bundle.createUpdaterArtifacts, true); assert.match(o.plugins.updater.pubkey, /^__SET_BY_RELEASE_WORKFLOW/);
  const host = JSON.parse(readFileSync('apps/desktop/src-tauri/tauri.conf.json', 'utf8')).plugins.updater; assert.deepEqual(host.endpoints, [`${REPO}/releases/latest/download/latest.json`]); assert.equal(host.pubkey, ''); assert.equal(host.requireSignedVersion, true);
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

import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const haveTauri = spawnSync('cargo', ['tauri', '--version']).status === 0;
test('the Tauri CLI binds the app version into the signature (needed by requireSignedVersion); throwaway key', { skip: haveTauri ? false : 'cargo tauri not installed' }, () => {
  const d = mkdtempSync(join(tmpdir(), 'les-sign-')); try {
    const k = join(d, 'k.key'); assert.equal(spawnSync('cargo', ['tauri', 'signer', 'generate', '--ci', '-w', k]).status, 0);
    writeFileSync(join(d, 'p.bin'), 'payload'); const r = spawnSync('cargo', ['tauri', 'signer', 'sign', '-f', k, '-p', '', '--app-version', '0.2.0', join(d, 'p.bin')]); assert.equal(r.status, 0, String(r.stderr));
    const sig = Buffer.from(readFileSync(join(d, 'p.bin.sig'), 'utf8'), 'base64').toString(); assert.match(sig, /\tversion:0\.2\.0/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

import { distHasTestCodeTable } from '../../tools/check-release-config.mjs';
test('a frontend build containing the E2E test code table is detected; a clean one and a missing folder are not', () => {
  const d = mkdtempSync(join(tmpdir(), 'les-dist-')); try {
    assert.equal(distHasTestCodeTable(join(d, 'nope')), false);
    writeFileSync(join(d, 'index.js'), 'const t={salt:"0123456789abcdef"}'); assert.equal(distHasTestCodeTable(d), false);
    writeFileSync(join(d, 'index.js'), 'const t={salt:"e2e-test-salt-0123"}'); assert.equal(distHasTestCodeTable(d), true);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
test('the E2E build never writes into the production dist: gitignored, separate out dir', () => {
  assert.ok(readFileSync('.gitignore', 'utf8').includes('apps/desktop/dist-e2e/')); assert.ok(readFileSync('apps/desktop/vite.config.ts', 'utf8').includes('codeTableBuild'));
});
