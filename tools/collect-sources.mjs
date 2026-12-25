// The complete source of the GPL and LGPL programs packed in the Windows installer, as one folder to attach to a release. Created by AarushLohit.
// usage: node tools/collect-sources.mjs <output folder> [--qemu-sources <folder with the .src.rpm files of the QEMU build>]
// Every archive has a pinned checksum. arduino-cli is a Go program: its modules are linked in, so they are added with `go mod vendor`.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const T = fileURLToPath(new URL('.', import.meta.url)); const OUT = resolve(process.argv[2] ?? 'dist-sources'); mkdirSync(OUT, { recursive: true });
const vars = (f) => Object.fromEntries(readFileSync(join(T, f), 'utf8').split('\n').map((l) => /^([A-Z]+_(?:URL|SHA))=(\S+)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));
const pinned = (f, skip = []) => { const v = vars(f); return Object.keys(v).filter((k) => k.endsWith('_URL') && !skip.includes(k)).map((k) => ({ part: f.replace('.sources', ''), url: v[k], sha: v[k.replace('_URL', '_SHA')] })); };
const list = [...pinned('avr-win64.sources', ['REF_URL']), ...pinned('qemu-win64.sources'), ...pinned('other-programs.sources')];
const sha = (b) => createHash('sha256').update(b).digest('hex'); const lines = [];
const name = (u) => { const m = /github\.com\/[^/]+\/([^/]+)\/archive\/refs\/tags\/v?(.+)$/.exec(u); return m ? `${m[1]}-${m[2]}` : basename(u); };
for (const { part, url, sha: want } of list) {
  if (!url.startsWith('https://') || !/^[0-9a-f]{64}$/.test(want ?? '')) throw new Error(`${url}: needs https and a pinned checksum`);
  const f = join(OUT, name(url)); let data = existsSync(f) ? readFileSync(f) : null;
  if (!data || sha(data) !== want) { console.log('download', url); const r = await fetch(url); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); data = Buffer.from(await r.arrayBuffer()); }
  if (sha(data) !== want) throw new Error(`checksum mismatch for ${url}: got ${sha(data)}`); writeFileSync(f, data); lines.push(`${want}  ${basename(f)}  (${part})  ${url}`);
}
const run = (c, a, o) => { const r = spawnSync(c, a, { stdio: 'inherit', ...o }); if (r.status !== 0) throw new Error(`${c} ${a[0]} failed`); };
const cli = readdirSync(OUT).find((f) => /^arduino-cli-[\d.]+\.tar\.gz$/.test(f)); const tmp = join(OUT, 'tmp'); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp);
run('tar', ['-xzf', join(OUT, cli), '-C', tmp]); const src = join(tmp, readdirSync(tmp)[0]); run('go', ['mod', 'vendor'], { cwd: src, env: { ...process.env, GOFLAGS: '' } });
const vendored = cli.replace('.tar.gz', '-go-modules.tar.gz'); run('tar', ['-czf', join(OUT, vendored), '-C', src, 'vendor']); rmSync(tmp, { recursive: true, force: true }); lines.push(`${sha(readFileSync(join(OUT, vendored)))}  ${vendored}  (Go modules linked into arduino-cli)`);
const i = process.argv.indexOf('--qemu-sources'); if (i > 0) for (const f of readdirSync(process.argv[i + 1]).filter((x) => x.endsWith('.src.rpm'))) { cpSync(join(process.argv[i + 1], f), join(OUT, f)); lines.push(`${sha(readFileSync(join(OUT, f)))}  ${f}  (library beside QEMU, from Fedora)`); }
mkdirSync(join(OUT, 'les-build-scripts'), { recursive: true });
for (const f of readdirSync(T).filter((x) => /^(build-.*win64\.sh|.*win64.*\.(sources|patch)|other-programs\.sources|arduino-cli-nul\.patch)$/.test(x))) cpSync(join(T, f), join(OUT, 'les-build-scripts', f));
writeFileSync(join(OUT, 'README.txt'), `Source code of the GPL and LGPL programs packed with Lohit Embedded Studio for Windows - Created by AarushLohit\n\nles-build-scripts has our changes (.patch) and the scripts that build the programs we compile ourselves.\nThe Arduino core and libraries are packed as source in the installer itself.\n\n${lines.join('\n')}\n`);
console.log(`${lines.length} archives in ${OUT}`);
