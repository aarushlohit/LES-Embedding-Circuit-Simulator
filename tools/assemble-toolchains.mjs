#!/usr/bin/env node
// Assembles the offline toolchain tree that ships INSIDE an installer, natively on the target OS (CI). Created by AarushLohit.
//   node tools/assemble-toolchains.mjs --platform linux-x86_64|windows-x86_64|macos-x86_64|macos-arm64 --out <dir> [--cache <dir>] [--print-hashes]
// Every archive is verified against tools/deps.lock.json (sha256) BEFORE it is unpacked. Entries still marked PENDING-CI-PIN are refused, except with
// --print-hashes, which only downloads and prints the sha256 of the exact bytes fetched so the owner can pin them (same trust model as the Linux pins).
// The result is read by the app through deps.rs `bundled_root()`; nothing needs the network or a terminal after installation.
import { readFileSync, writeFileSync, mkdirSync, existsSync, createWriteStream, rmSync, readdirSync, statSync, lstatSync, renameSync, copyFileSync, cpSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join, basename, dirname, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const PLATFORM = arg('--platform'), OUT = arg('--out'), CACHE = arg('--cache', join(OUT ?? '.', '..', 'toolchain-cache')), PRINT = process.argv.includes('--print-hashes');
if (!PLATFORM || !OUT) { console.error('usage: assemble-toolchains.mjs --platform <p> --out <dir> [--cache <dir>] [--print-hashes]'); process.exit(2); }
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const lockText = readFileSync(join(ROOT, 'tools/deps.lock.json'), 'utf8'); const lock = JSON.parse(lockText);
const WIN = PLATFORM.startsWith('windows'); const exe = (n) => (WIN ? `${n}.exe` : n);
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const run = (cmd, args, opts = {}) => { const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts }); if (r.status !== 0) throw new Error(`${cmd} ${args.slice(0, 3).join(' ')} failed (${r.status ?? r.error})`); };

async function download(a) {
  mkdirSync(CACHE, { recursive: true }); const dest = join(CACHE, a.file);
  if (existsSync(dest) && (PRINT || sha(dest) === a.sha256)) return dest;
  if (!a.url.startsWith('https://')) throw new Error('refusing non-https url');
  console.log('download', a.url); const r = await fetch(a.url, { redirect: 'follow' }); if (!r.ok) throw new Error(`${a.url}: HTTP ${r.status}`);
  await pipeline(Readable.fromWeb(r.body), createWriteStream(dest + '.part')); renameSync(dest + '.part', dest); return dest;
}
const TAR = process.platform === 'win32' ? `${process.env.SystemRoot ?? 'C:\\Windows'}\\System32\\tar.exe` : 'tar'; // bsdtar on Windows: Git-bash's GNU tar misreads C:\\ paths
function extract(archive, into, strip) {
  mkdirSync(into, { recursive: true });
  if (/\.(zip|whl)$/.test(archive)) { const t = spawnSync(TAR, ['-xf', archive, '-C', into]); if (t.status !== 0) run('unzip', ['-q', '-o', archive, '-d', into]); }
  else if (/\.(exe|7z)$/.test(archive)) run('7z', ['x', '-y', '-bso0', '-bsp0', `-o${into}`, archive]); // QEMU's Windows build is published as an installer only; unpacked, never run
  else run(TAR, ['-xzf', archive, '-C', into, `--strip-components=${strip}`]);
}
/** Keep only what compiling needs from the big WASI SDK (clang, wasm-ld, runtime libraries, wasm32-wasi sysroot): the full SDK is >1 GB on Windows. */
function pruneWasi(dir) {
  const keepBin = /^(clang|clang\+\+|clang-\d+|wasm-ld|lld|ld\.lld)(\.exe)?$|\.(dll|dylib|so[\d.]*)$/;
  const bin = join(dir, 'bin'); for (const f of existsSync(bin) ? readdirSync(bin) : []) if (!keepBin.test(f)) rmSync(join(bin, f), { recursive: true, force: true });
  const lib = join(dir, 'lib'); for (const f of existsSync(lib) ? readdirSync(lib) : []) if (f !== 'clang' && !/\.(dll|dylib|so[\d.\-a-z]*)$/.test(f) && !/^wasm32-wasi$/.test(f)) rmSync(join(lib, f), { recursive: true, force: true });
  const sys = join(dir, 'share/wasi-sysroot'); if (existsSync(sys)) { for (const g of ['include', 'lib']) { const d = join(sys, g); for (const f of existsSync(d) ? readdirSync(d) : []) if (f !== 'wasm32-wasi') rmSync(join(d, f), { recursive: true, force: true }); } }
  for (const f of existsSync(join(dir, 'share')) ? readdirSync(join(dir, 'share')) : []) if (f !== 'wasi-sysroot') rmSync(join(dir, 'share', f), { recursive: true, force: true });
}
/** The publisher's Windows and Linux archives hold differently built copies of the WebAssembly C/C++ libraries. They are not Windows files, so every platform gets the Linux copies:
 *  the same sketch then becomes exactly the same program everywhere (checked against tests/reference/practicum-builds.sha256). */
async function useLinuxWasmLibraries(into, a) {
  const p = await download(a); if (sha(p) !== a.sha256) throw new Error(`checksum mismatch for ${a.file}`);
  const tmp = `${into}-linux`, top = a.file.replace(/\.tar\.gz$/, ''), parts = ['share/wasi-sysroot', 'lib/clang/19/lib']; mkdirSync(tmp, { recursive: true });
  run(TAR, ['-xzf', p, '-C', tmp, `--strip-components=${a.strip}`, ...parts.map((x) => `${top}/${x}`)]);
  for (const x of parts) { rmSync(join(into, x), { recursive: true, force: true }); cpSync(join(tmp, x), join(into, x), { recursive: true }); } rmSync(tmp, { recursive: true, force: true });
}
/** clang for Windows needs the Visual C++ runtime, which many laptops lack. Microsoft lets programs ship these files beside themselves; they come from Visual Studio's own Redist folder. */
function addVcRuntime(bin) {
  if (process.platform !== 'win32') { console.log('NOT ADDED: the Visual C++ runtime (assemble on Windows for a release)'); return; }
  const vs = spawnSync(join(process.env['ProgramFiles(x86)'], 'Microsoft Visual Studio/Installer/vswhere.exe'), ['-latest', '-products', '*', '-property', 'installationPath'], { encoding: 'utf8' }).stdout.trim();
  const base = join(vs, 'VC/Redist/MSVC'); const crt = readdirSync(base).sort().reverse().flatMap((v) => { const x = join(base, v, 'x64'); return existsSync(x) ? readdirSync(x).filter((d) => /^Microsoft\.VC\d+\.CRT$/.test(d)).map((d) => join(x, d)) : []; })[0];
  if (!crt) throw new Error(`no Visual C++ redistributable files under ${base}`);
  for (const f of ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll']) copyFileSync(join(crt, f), join(bin, f)); console.log(`Visual C++ runtime from ${crt}`);
}
/** Delete every file under `dir` whose relative path matches none of the patterns in `keep`; then the folders that became empty. */
export function keepOnly(dir, keep) {
  const res = keep.map((k) => new RegExp(`^(?:${k})$`));
  const walk = (d, rel) => { for (const f of readdirSync(d)) { const p = join(d, f), r = rel ? `${rel}/${f}` : f; if (lstatSync(p).isDirectory()) { walk(p, r); if (!readdirSync(p).length) rmSync(p, { recursive: true }); } else if (!res.some((x) => x.test(r))) rmSync(p, { force: true }); } };
  walk(dir, '');
}
/** Swap every Windows program below `dir` for the one at the same place in `from`; the originals (and their 32-bit DLLs) all go. */
export function replacePrograms(dir, from) {
  const list = (d, rel = '') => readdirSync(d).flatMap((f) => { const r = rel ? `${rel}/${f}` : f; return lstatSync(join(d, f)).isDirectory() ? list(join(d, f), r) : [r]; }).filter((f) => /\.(exe|dll)$/i.test(f) && !f.startsWith('cli/'));
  const ours = list(from); for (const need of ['bin/avr-gcc.exe', 'bin/avr-g++.exe', 'bin/avr-objcopy.exe', 'avr/bin/ld.exe', 'avr/bin/as.exe']) if (!ours.includes(need)) throw new Error(`${need} is missing from ${from}`);
  for (const f of list(dir)) rmSync(join(dir, f)); for (const f of ours) { mkdirSync(dirname(join(dir, f)), { recursive: true }); copyFileSync(join(from, f), join(dir, f)); }
}
/** The Arduino core and avr-gcc support every AVR chip; LES compiles for the UNO (ATmega328P, "avr5") only. */
export function pruneAvr(data) {
  for (const f of ['library_index.json.sig', 'package_esp32_index.json']) rmSync(join(data, f), { force: true });
  writeFileSync(join(data, 'library_index.json'), '{"libraries":[]}'); // 63 MB, only for searching and installing; when it is missing arduino-cli tries to download it on every compile
  const sub = (d) => (existsSync(d) ? readdirSync(d).map((f) => join(d, f)) : []); const a = join(data, 'packages/arduino');
  for (const hw of sub(join(a, 'hardware/avr'))) for (const f of ['bootloaders', 'firmwares', 'drivers', 'extras']) rmSync(join(hw, f), { recursive: true, force: true });
  for (const g of sub(join(a, 'tools/avr-gcc'))) {
    const chip = /^(avr\d+|avrxmega\d+|avrtiny|tiny-stack)$/;
    for (const lib of [join(g, 'avr/lib'), ...sub(join(g, 'lib/gcc/avr'))]) for (const p of sub(lib)) if (chip.test(basename(p)) && basename(p) !== 'avr5') rmSync(p, { recursive: true, force: true });
    for (const v of sub(join(g, 'lib/gcc/avr'))) { rmSync(join(v, 'plugin'), { recursive: true, force: true }); for (const p of sub(join(v, 'device-specs'))) if (!/^specs-(atmega328p|avr5)$/.test(basename(p))) rmSync(p, { force: true }); }
    for (const p of sub(join(g, 'bin'))) if (/(gdb|lto-dump|gcov|gprof|gfortran)/.test(basename(p))) rmSync(p, { force: true });
    for (const f of ['share/doc', 'share/info', 'share/man', 'x86_64-pc-linux-gnu', 'i686-w64-mingw32', 'x86_64-w64-mingw32', 'include']) rmSync(join(g, f), { recursive: true, force: true });
  }
}
const du = (p) => { let n = 0; for (const f of readdirSync(p)) { const q = join(p, f); const s = statSync(q); n += s.isDirectory() ? du(q) : s.size; } return n; };

const SKIP = (arg('--skip', '') ?? '').split(',').filter(Boolean); // local development only: leaves the named components out (the self-test then reports the bundle as incomplete)
const comps = lock.components.filter((c) => c.artifacts?.[PLATFORM] && !SKIP.includes(c.id));
if (PRINT) {
  for (const c of comps) { const a = c.artifacts[PLATFORM]; const p = await download(a); console.log(`PIN ${c.id} ${PLATFORM} ${a.file} sha256=${sha(p)} size=${statSync(p).size} lock=${a.sha256 === sha(p) ? 'OK' : a.sha256}`); }
  process.exit(0);
}
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
const done = [];
for (const c of comps) {
  const a = c.artifacts[PLATFORM];
  if (/^PENDING/.test(a.sha256)) throw new Error(`${c.id} (${PLATFORM}) has no pinned sha256 yet: run with --print-hashes, review, and pin it in tools/deps.lock.json`);
  const p = await download(a); const got = sha(p); if (got !== a.sha256) throw new Error(`checksum mismatch for ${a.file}: expected ${a.sha256}, got ${got}`);
  const into = join(OUT, c.id === 'wasi-sdk' ? 'wasi-sdk' : c.id); extract(p, into, a.strip ?? 0);
  if (c.id === 'wasi-sdk' && PLATFORM === 'windows-x86_64') await useLinuxWasmLibraries(into, c.artifacts['linux-x86_64']);
  if (c.id === 'wasi-sdk') pruneWasi(into);
  if (a.keep) keepOnly(into, a.keep);
  if (c.id === 'wasi-sdk' && PLATFORM === 'windows-x86_64') addVcRuntime(join(into, 'bin'));
  if (a.primary && !existsSync(join(into, a.primary))) throw new Error(`${c.id}: ${a.primary} missing after unpacking`);
  done.push({ id: c.id, version: c.version, file: a.file, sha256: a.sha256 });
}
// QEMU: the ARM emulator only, from tools/build-qemu-win64.sh
const qemu = lock.components.find((c) => c.id === 'qemu' && c.built?.[PLATFORM]);
if (qemu && !SKIP.includes('qemu')) {
  const from = arg('--qemu-programs', null); if (!from) throw new Error('--qemu-programs <folder from tools/build-qemu-win64.sh> is required for Windows');
  const into = join(OUT, 'qemu'); mkdirSync(into, { recursive: true }); for (const f of readdirSync(from)) if (/\.(exe|dll)$|^COPYING/.test(f)) copyFileSync(join(from, f), join(into, f));
  if (!existsSync(join(into, 'qemu-system-arm.exe'))) throw new Error(`qemu-system-arm.exe is missing from ${from}`); done.push({ id: 'qemu', version: qemu.version });
}
// AVR core + approved libraries through the pinned arduino-cli, into the bundled data folders
const cli = join(OUT, 'arduino-cli', exe('arduino-cli')); const env = { ...process.env, ARDUINO_DIRECTORIES_DATA: join(OUT, 'arduino15'), ARDUINO_DIRECTORIES_USER: join(OUT, 'arduino-user'), ARDUINO_DIRECTORIES_DOWNLOADS: join(CACHE, 'arduino-staging') };
const core = lock.components.find((c) => c.installer === 'arduino-core'), libs = lock.components.find((c) => c.installer === 'arduino-libs');
if (existsSync(cli) && core) {
  run(cli, ['core', 'update-index'], { env }); run(cli, ['core', 'install', core.core], { env }); run(cli, ['lib', 'update-index'], { env });
  for (const l of libs?.libs ?? []) run(cli, ['lib', 'install', l], { env });
  // Prove the tree works and pull in arduino-cli's own helper tools (ctags etc.) now, so the installed app never needs the network:
  // compile a trivial sketch for the UNO with the bundled data folders.
  const sk = join(CACHE, 'selftest-sketch'); mkdirSync(sk, { recursive: true }); writeFileSync(join(sk, 'selftest-sketch.ino'), '#include <Servo.h>\n#include <Wire.h>\nServo s; void setup(){Serial.begin(9600);s.attach(9);Wire.begin();}\nvoid loop(){Serial.println(analogRead(0)*1.5);s.write(20);}\n');
  const test = (clean) => { rmSync(join(CACHE, 'selftest-build'), { recursive: true, force: true }); run(cli, ['compile', ...(clean ? ['--clean'] : []), '--fqbn', 'arduino:avr:uno', '--build-path', join(CACHE, 'selftest-build'), sk], { env }); return sha(join(CACHE, 'selftest-build/selftest-sketch.ino.hex')); };
  const full = test(true);
  if (PLATFORM === 'windows-x86_64') { // see tools/build-avr-win64.sh: Arduino's own programs cannot start inside the Windows sandbox
    const o = arg('--avr-programs', null); if (!o) throw new Error('--avr-programs <folder from tools/build-avr-win64.sh> is required for Windows');
    const g0 = join(OUT, 'arduino15/packages/arduino/tools/avr-gcc'); replacePrograms(join(g0, readdirSync(g0)[0]), resolve(o)); copyFileSync(join(resolve(o), 'cli/arduino-cli.exe'), cli);
    if (test(true) !== full) throw new Error("the 64-bit AVR compiler produced different firmware from Arduino's own"); console.log('the 64-bit AVR compiler builds the same firmware as the original');
  }
  pruneAvr(join(OUT, 'arduino15')); if (test(true) !== full) throw new Error('the trimmed AVR compiler produced different firmware'); rmSync(join(CACHE, 'selftest-build'), { recursive: true, force: true });
  rmSync(join(CACHE, 'arduino-staging'), { recursive: true, force: true }); done.push({ id: core.id, version: core.version }, { id: libs?.id, version: libs?.version });
}
// Licence texts and an exact list of what is packed. These tools are separate programs that LES starts; LES itself is MIT.
cpSync(join(ROOT, 'docs/legal/tool-licenses'), join(OUT, 'licenses'), { recursive: true });
writeFileSync(join(OUT, 'licenses/README.txt'), ['Programs packed with Lohit Embedded Studio - Created by AarushLohit', '',
  'Lohit Embedded Studio is MIT licensed. It starts the programs below as separate programs; each keeps its own licence (texts in this folder).',
  'The complete source of the GPL and LGPL programs is offered with each release at https://github.com/aarushlohit/LES-Embedding-Circuit-Simulator/releases', '',
  ...lock.components.filter((c) => done.some((d) => d.id === c.id)).flatMap((c) => { const a = c.artifacts?.[PLATFORM]; return [`${c.name} ${c.version}`, `  licence: ${c.license}`, ...(a ? [`  from:    ${a.url}`, `  sha256:  ${a.sha256}`] : []), ...(c.built?.[PLATFORM] ? [`  built by ${c.built[PLATFORM]} in the LES source`] : []), ...(c.libs ? [`  ${c.libs.join(', ')}`] : []), '']; }),
  ...(PLATFORM === 'windows-x86_64' ? ['The AVR compiler programs are a 64-bit build of the source Arduino publishes, with one change (tools/avr-win64-nul.patch in the LES source);', 'the source addresses and checksums are in tools/avr-win64.sources, the build script is tools/build-avr-win64.sh.',
    'arduino-cli is the published version built with one change to how it starts programs (tools/arduino-cli-nul.patch, tools/build-arduino-cli-win64.sh).',
    'The Visual C++ runtime files beside clang are Microsoft redistributables.', ''] : [])].join('\r\n'));
writeFileSync(join(OUT, '.les-bundle.json'), JSON.stringify({ schema: 1, platform: PLATFORM, lockSha256: createHash('sha256').update(lockText).digest('hex'), components: done, builtAt: new Date().toISOString() }, null, 1));
console.log(`assembled ${done.length} components for ${PLATFORM} into ${OUT} (${Math.round(du(OUT) / 1e6)} MB)`);
