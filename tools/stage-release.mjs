#!/usr/bin/env node
// Collects the installers Tauri built into one website-ready folder: release-safe names, SHA256SUMS, downloads.json and SIGNING-STATUS.md. Created by AarushLohit.
//   node tools/stage-release.mjs <bundle-dir> <out-dir> <platform-name> [--version X]
// Signature status is taken ONLY from evidence: an updater `.sig` next to the file, a `.asc` GPG signature, and the explicit flags
// LES_WINDOWS_CODE_SIGNED / LES_MACOS_CODE_SIGNED = "true" (set by a workflow step that really signed). Anything else is reported as NOT signed.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, basename } from 'node:path';
import { pathToFileURL } from 'node:url';

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
// Tauri writes every installer to <bundle>/<kind>/<file>. Deeper folders are unpacked packages (they hold all the compilers) and links are never followed.
const dir = (d) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }) : []);
const installers = (b) => dir(b).filter((k) => k.isDirectory()).flatMap((k) => dir(join(b, k.name)).filter((e) => e.isFile()).map((e) => join(b, k.name, e.name)));

/** Release-safe download name for one built bundle, or null when it is not a user-facing installer. */
export function releaseName(file, version, platform) {
  const base = basename(file);
  if (/\.(deb)$/.test(base)) return { name: `LES-${version}-linux-amd64.deb`, os: 'linux', arch: 'x64', kind: 'deb' };
  if (/\.AppImage$/.test(base)) return { name: `LES-${version}-linux-x86_64.AppImage`, os: 'linux', arch: 'x64', kind: 'appimage' };
  if (/\.exe$/.test(base) && /setup/i.test(base)) return { name: `LES-${version}-windows-x64-setup.exe`, os: 'windows', arch: 'x64', kind: 'nsis' };
  if (/\.msi$/.test(base)) return { name: `LES-${version}-windows-x64.msi`, os: 'windows', arch: 'x64', kind: 'msi' };
  if (/\.dmg$/.test(base)) { const arm = /arm64|aarch64/.test(platform); return { name: `LES-${version}-macos-${arm ? 'arm64' : 'x64'}.dmg`, os: 'macos', arch: arm ? 'arm64' : 'x64', kind: 'dmg' }; }
  return null;
}

export function stage(bundleDir, outDir, platform, version, env = process.env) {
  mkdirSync(outDir, { recursive: true }); const files = []; const from = new Map();
  for (const f of installers(bundleDir)) {
    const r = releaseName(f, version, platform); if (!r) continue;
    // two bundle files with one release name means a stale build is still in the folder: never let one silently replace the other
    if (from.has(r.name)) throw new Error(`two bundle files would both be released as ${r.name}: ${from.get(r.name)} and ${f}; clean the bundle folder and build again`);
    from.set(r.name, f);
    copyFileSync(f, join(outDir, r.name)); let updaterSig = false;
    if (existsSync(f + '.sig')) { copyFileSync(f + '.sig', join(outDir, r.name + '.sig')); updaterSig = true; }
    const codeSigned = (r.os === 'windows' && env.LES_WINDOWS_CODE_SIGNED === 'true') || (r.os === 'macos' && env.LES_MACOS_CODE_SIGNED === 'true');
    files.push({ ...r, size: statSync(join(outDir, r.name)).size, sha256: sha(join(outDir, r.name)), signatures: { updater: updaterSig, gpg: false, codeSigned }, platform });
  }
  if (!files.length) throw new Error(`no installers found under ${bundleDir}`);
  return files;
}
export const signingNote = (f) => `${f.name}: SHA-256 ${f.signatures.updater ? '+ updater signature' : ''}${f.signatures.gpg ? ' + GPG' : ''} · ${f.signatures.codeSigned ? 'OS code-signed' : f.os === 'linux' ? 'no OS code signing applies' : 'NOT code-signed (the OS will warn on first run)'}`.replace(/ +/g, ' ');

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [bundle, out, platform] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const vi = process.argv.indexOf('--version'); const version = vi > 0 ? process.argv[vi + 1] : JSON.parse(readFileSync(new URL('../apps/desktop/src-tauri/tauri.conf.json', import.meta.url), 'utf8')).version;
  if (!bundle || !out || !platform) { console.error('usage: stage-release.mjs <bundle-dir> <out-dir> <platform-name> [--version X]'); process.exit(2); }
  let files; try { files = stage(bundle, out, platform, version); } catch (e) { if (process.env.GITHUB_ACTIONS) console.log(`::error title=stage-release::${String(e.message).replace(/\s+/g, ' ').slice(0, 600)}`); throw e; }
  // GPG: record signatures that the workflow created next to the files
  for (const f of files) if (existsSync(join(out, f.name + '.asc'))) f.signatures.gpg = true;
  writeFileSync(join(out, `downloads-${platform}.json`), JSON.stringify({ product: 'Lohit Embedded Studio', creditedTo: 'AarushLohit', version, files }, null, 2));
  writeFileSync(join(out, `SHA256SUMS-${platform}`), files.map((f) => `${f.sha256}  ${f.name}`).join('\n') + '\n');
  writeFileSync(join(out, `SIGNING-STATUS-${platform}.txt`), files.map(signingNote).join('\n') + '\n');
  for (const f of files) console.log(`${f.name}  ${(f.size / 1e6).toFixed(1)} MB  ${f.sha256}`);
}
