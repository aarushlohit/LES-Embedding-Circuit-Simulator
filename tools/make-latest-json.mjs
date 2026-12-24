// Builds the Tauri updater manifest (latest.json) from locally built, locally signed assets. Never signs, never uploads. Created by AarushLohit.
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
export const REPO = 'https://github.com/aarushlohit/LES-Embedding-Circuit-Simulator';
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
/** assets: [{ platform: 'linux-x86_64', file: 'name.AppImage.tar.gz', signature: '<contents of .sig>' }] */
export function latestJson({ version, notes = '', assets, pubDate = new Date().toISOString() }) {
  if (!SEMVER.test(version)) throw new Error(`version "${version}" is not semver`);
  if (!assets?.length) throw new Error('no assets');
  const platforms = {};
  for (const a of assets) {
    if (!a.signature || !a.signature.trim()) throw new Error(`asset ${a.file} has no signature: refusing an unsigned update entry`);
    if (!/^[A-Za-z0-9._-]+$/.test(a.file)) throw new Error(`unsafe asset name ${a.file}`);
    if (platforms[a.platform]) throw new Error(`duplicate platform ${a.platform}`);
    platforms[a.platform] = { signature: a.signature.trim(), url: `${REPO}/releases/download/v${version}/${a.file}` };
  }
  return { version, notes, pub_date: pubDate, platforms };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [version, out, ...specs] = process.argv.slice(2); // spec: platform=assetFile (its .sig must sit next to it)
  const assets = specs.map((s) => { const [platform, file] = s.split('='); return { platform, file: file.split('/').pop(), signature: readFileSync(`${file}.sig`, 'utf8') }; });
  writeFileSync(out, JSON.stringify(latestJson({ version, notes: 'Lohit Embedded Studio — Created by AarushLohit', assets }), null, 2) + '\n'); console.log(`wrote ${out}`);
}
