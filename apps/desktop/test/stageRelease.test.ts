// Release staging: names, checksums, and honest signing status. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
// @ts-ignore plain ESM tool
import { releaseName, stage, signingNote } from '../../../tools/stage-release.mjs';

test('download names are release-safe and identify OS and architecture', () => {
  assert.equal(releaseName('x/Lohit Embedded Studio_0.1.0_amd64.deb', '0.1.0', 'linux-x64').name, 'LES-0.1.0-linux-amd64.deb');
  assert.equal(releaseName('x/Lohit Embedded Studio_0.1.0_amd64.AppImage', '0.1.0', 'linux-x64').name, 'LES-0.1.0-linux-x86_64.AppImage');
  assert.equal(releaseName('x/Lohit Embedded Studio_0.1.0_x64-setup.exe', '0.1.0', 'windows-x64').name, 'LES-0.1.0-windows-x64-setup.exe');
  assert.equal(releaseName('x/Lohit Embedded Studio_0.1.0_x64_en-US.msi', '0.1.0-alpha', 'windows-x64').name, 'LES-0.1.0-alpha-windows-x64.msi');
  assert.equal(releaseName('x/Lohit Embedded Studio_0.1.0_aarch64.dmg', '0.1.0', 'macos-arm64').name, 'LES-0.1.0-macos-arm64.dmg');
  assert.equal(releaseName('x/Lohit Embedded Studio_0.1.0_x64.dmg', '0.1.0', 'macos-x64').name, 'LES-0.1.0-macos-x64.dmg');
  assert.equal(releaseName('x/uninstall.exe', '0.1.0', 'windows-x64'), null);
});
test('stage copies, hashes and never claims a signature that does not exist', () => {
  const b = mkdtempSync(join(tmpdir(), 'b-')), o = mkdtempSync(join(tmpdir(), 'o-')); mkdirSync(join(b, 'nsis'));
  writeFileSync(join(b, 'nsis', 'LES_0.1.0_x64-setup.exe'), 'installer-bytes'); writeFileSync(join(b, 'nsis', 'LES_0.1.0_x64-setup.exe.sig'), 'sig');
  const [f] = stage(b, o, 'windows-x64', '0.1.0', {});
  assert.equal(f.sha256, createHash('sha256').update('installer-bytes').digest('hex')); assert.equal(readFileSync(join(o, f.name), 'utf8'), 'installer-bytes');
  assert.deepEqual(f.signatures, { updater: true, gpg: false, codeSigned: false }); assert.match(signingNote(f), /NOT code-signed/);
  assert.equal(stage(b, o, 'windows-x64', '0.1.0', { LES_WINDOWS_CODE_SIGNED: 'true' })[0].signatures.codeSigned, true);
  assert.equal(stage(b, o, 'windows-x64', '0.1.0', { LES_MACOS_CODE_SIGNED: 'true' })[0].signatures.codeSigned, false, 'a macOS flag never marks a Windows file signed');
  assert.throws(() => stage(mkdtempSync(join(tmpdir(), 'e-')), o, 'windows-x64', '0.1.0', {}));
});

test('a stale build next to a fresh one is refused instead of silently replacing it', () => {
  const b = mkdtempSync(join(tmpdir(), 'b-')), o = mkdtempSync(join(tmpdir(), 'o-'));
  mkdirSync(join(b, 'old'), { recursive: true }); mkdirSync(join(b, 'new'), { recursive: true });
  writeFileSync(join(b, 'old', 'LES_0.1.0_amd64.AppImage'), 'old'); writeFileSync(join(b, 'old', 'LES_0.1.0_amd64.AppImage.sig'), 'old-sig');
  writeFileSync(join(b, 'new', 'Lohit Embedded Studio_0.1.0_amd64.AppImage'), 'new');
  assert.throws(() => stage(b, o, 'linux-x86_64', '0.1.0', {}), /would both be released as LES-0\.1\.0-linux-x86_64\.AppImage/);
});

test('unpacked app folders and dead links inside the bundle folder are ignored', () => {
  const b = mkdtempSync(join(tmpdir(), 'b-')), o = mkdtempSync(join(tmpdir(), 'o-')); mkdirSync(join(b, 'appimage', 'LES.AppDir', 'usr'), { recursive: true });
  writeFileSync(join(b, 'appimage', 'LES.AppImage'), 'x'); writeFileSync(join(b, 'appimage', 'LES.AppDir', 'usr', 'inner.AppImage'), 'y');
  mkdirSync(join(b, 'deb', 'LES_amd64', 'data', 'usr'), { recursive: true }); for (const n of ['a-setup.exe', 'b-setup.exe', 'x.deb']) writeFileSync(join(b, 'deb', 'LES_amd64', 'data', 'usr', n), 'z'); // files of a packed tool are not our installers
  symlinkSync(join(b, 'gone'), join(b, 'appimage', 'LES.AppDir', 'usr', 'dead'), 'junction'); symlinkSync(join(b, 'gone'), join(b, 'appimage', 'dead'), 'junction');
  assert.deepEqual(stage(b, o, 'linux-x64', '0.1.0', {}).map((f: { name: string }) => f.name), ['LES-0.1.0-linux-x86_64.AppImage']);
});
