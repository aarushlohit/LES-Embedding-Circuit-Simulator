// GPG artifact signing script, exercised with a THROWAWAY key in a temporary keyring (never a release key). Created by AarushLohit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
const have = spawnSync('gpg', ['--version']).status === 0; const skip = process.platform === 'win32' ? 'release files are signed on Linux only' : have ? false : 'gpg not installed';
test('signs artifacts, verifies them, and a modified artifact fails verification', { skip }, () => {
  const home = mkdtempSync(join(tmpdir(), 'les-gpg-')); const out = mkdtempSync(join(tmpdir(), 'les-art-')); const env = { ...process.env, GNUPGHOME: home };
  try {
    const g = spawnSync('gpg', ['--batch', '--passphrase', '', '--quick-gen-key', 'LES test key <test@example.invalid>', 'ed25519', 'sign', '1d'], { env }); assert.equal(g.status, 0, String(g.stderr));
    writeFileSync(join(out, 'a.deb'), 'deb-bytes'); writeFileSync(join(out, 'a.AppImage.tar.gz'), 'tar-bytes'); writeFileSync(join(out, 'a.AppImage.tar.gz.sig'), 'minisign-sig'); writeFileSync(join(out, 'latest.json'), '{}');
    const r = spawnSync('bash', ['tools/sign-artifacts.sh', out], { env, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /signed and verified 4 artifact/);
    for (const f of ['a.deb', 'a.AppImage.tar.gz', 'latest.json', 'SHA256SUMS']) assert.match(readFileSync(join(out, `${f}.asc`), 'utf8'), /BEGIN PGP SIGNATURE/);
    writeFileSync(join(out, 'a.deb'), 'tampered'); assert.notEqual(spawnSync('gpg', ['--batch', '--verify', join(out, 'a.deb.asc'), join(out, 'a.deb')], { env }).status, 0);
    assert.notEqual(spawnSync('sha256sum', ['--check', '--quiet', 'SHA256SUMS'], { cwd: out }).status, 0);
  } finally { rmSync(home, { recursive: true, force: true }); rmSync(out, { recursive: true, force: true }); }
});
test('the script refuses an empty directory', () => { const d = mkdtempSync(join(tmpdir(), 'les-empty-')); try { assert.equal(spawnSync('bash', ['tools/sign-artifacts.sh', d]).status, 2); } finally { rmSync(d, { recursive: true }); } });
