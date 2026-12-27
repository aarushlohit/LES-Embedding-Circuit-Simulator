// WebAssembly compiler adapter (tests and tooling): clang (wasm32-wasi) + libc++ + the LES Arduino-ESP32 header, then binaryen asyncify.
// The desktop host performs the same steps in Rust (apps/desktop/src-tauri/src/wasm_compile.rs) inside its resource-limited runner.
// Toolchain root (private, offline after install): LES_WASM_ROOT, default ~/.local/share/les-dev/wasm/root. Created by AarushLohit.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSketchCpp, type ProjectFile } from '../../packages/sim/inopre.ts';

export const SHIM_DIR = join(dirname(fileURLToPath(import.meta.url)), 'shim');
export const toolchainRoot = () => process.env.LES_WASM_ROOT ?? join(homedir(), '.local/share/les-dev/wasm/root');
export const haveToolchain = () => existsSync(join(toolchainRoot(), 'usr/bin/wasm-ld-19')) && existsSync(join(toolchainRoot(), 'usr/bin/wasm-opt')) && spawnSync('clang++', ['--version']).status === 0;
/** Every host import the shim declares: all may suspend the program (asyncify) so the host can pace the virtual clock. */
export const SUSPENDING_IMPORTS = ['pin_mode', 'digital_write', 'digital_read', 'analog_read', 'analog_write', 'tone', 'no_tone', 'servo', 'millis', 'micros', 'delay_us', 'serial_write', 'serial_available', 'serial_read', 'i2c_write', 'i2c_read', 'lcd', 'nvm_set', 'nvm_get', 'spi_transfer', 'lib', 'lib_str'];

export type Diagnostic = { file: string; line: number; column: number; severity: 'error' | 'warning' | 'note'; message: string };
export type WasmBuild = { ok: boolean; wasm: Uint8Array | null; diagnostics: Diagnostic[]; raw: string };

/** Parse clang output (`sketch.ino:12:5: error: message`). */
export function parseClang(out: string): Diagnostic[] {
  const v: Diagnostic[] = [];
  for (const l of out.split(/\r?\n/)) { const m = /^(?:.*\/)?([^/:\s][^:]*):(\d+):(\d+): (error|warning|fatal error|note): (.*)$/.exec(l); if (m) v.push({ file: m[1], line: +m[2], column: +m[3], severity: m[4] === 'warning' ? 'warning' : m[4] === 'note' ? 'note' : 'error', message: m[5].slice(0, 300) }); }
  return v.slice(0, 40);
}

/** Approved header-only libraries usable in WebAssembly mode (mirrors apps/desktop/src-tauri/src/libs.rs): header -> folder under the Arduino user libraries directory. */
const WASM_LIBS: Record<string, string> = { 'ArduinoJson.h': 'ArduinoJson' };
function approvedIncludes(files: ProjectFile[]): string[] {
  const user = process.env.ARDUINO_DIRECTORIES_USER ?? join(homedir(), 'Arduino'); const out: string[] = [];
  for (const [h, dir] of Object.entries(WASM_LIBS)) if (files.some((f) => new RegExp(`#\\s*include\\s*[<"]${h.replace('.', '\\.')}[>"]`).test(f.content)) && existsSync(join(user, 'libraries', dir, 'src'))) out.push(join(user, 'libraries', dir, 'src'));
  return out;
}
export function compileWasm(files: ProjectFile[], extraIncludes: string[] = approvedIncludes(files)): WasmBuild {
  const R = toolchainRoot(), L = join(R, 'usr/lib/wasm32-wasi'); const dir = mkdtempSync(join(tmpdir(), 'les-wasm-')); mkdirSync(join(dir, 'src'));
  const inos = files.filter((f) => /\.ino$/i.test(f.name)); const others = files.filter((f) => !/\.ino$/i.test(f.name));
  writeFileSync(join(dir, 'src', 'sketch.ino.cpp'), buildSketchCpp(inos));
  for (const f of others) writeFileSync(join(dir, 'src', f.name.replace(/[^\w.\-]/g, '_')), f.content);
  const srcs = ['sketch.ino.cpp', ...others.filter((f) => /\.(cpp|cc|cxx)$/i.test(f.name)).map((f) => f.name.replace(/[^\w.\-]/g, '_'))].map((s) => join(dir, 'src', s));
  const exports = ['les_run', 'les_call_isr', 'les_call_timer', 'les_async_buf', 'les_wire_rxbuf', 'les_wire_deliver', 'les_wire_request', 'les_wire_replybuf', 'les_scratch', 'les_mqtt_deliver', '_initialize'];
  const args = ['--target=wasm32-wasi', '-std=gnu++17', '-O1', '-fno-exceptions', '-fno-rtti', '-Wall', '-Wno-unused-function', '-Wno-unused-variable', '-nostdlib', '-nostdlib++', '-I', SHIM_DIR, '-I', join(dir, 'src'), ...extraIncludes.flatMap((i) => ['-isystem', i]),
    '-isystem', join(R, 'usr/include/wasm32-wasi/c++/v1'), '-isystem', join(R, 'usr/include/wasm32-wasi'), `-fuse-ld=${join(R, 'usr/bin/wasm-ld-19')}`, '-Wl,--no-entry', '-Wl,--allow-undefined', ...exports.map((e) => `-Wl,--export=${e}`),
    join(L, 'crt1-reactor.o'), ...srcs, `-L${L}`, '-lc++', '-lc++abi', '-lc', join(R, 'usr/lib/llvm-19/lib/clang/19/lib/wasi/libclang_rt.builtins-wasm32.a'), '-o', join(dir, 'raw.wasm')];
  const c = spawnSync('clang++', args, { encoding: 'utf8', timeout: 120_000, maxBuffer: 8 << 20 });
  const raw = (c.stdout ?? '') + (c.stderr ?? ''); const diagnostics = parseClang(raw);
  if (c.status !== 0) return { ok: false, wasm: null, diagnostics, raw };
  const libdir = join(R, 'usr/lib/x86_64-linux-gnu');
  const o = spawnSync(join(R, 'usr/bin/wasm-opt'), ['-O1', '--asyncify', `--pass-arg=asyncify-imports@${SUSPENDING_IMPORTS.map((n) => `les.${n}`).join(',')}`, join(dir, 'raw.wasm'), '-o', join(dir, 'out.wasm')], { encoding: 'utf8', timeout: 120_000, env: { ...process.env, LD_LIBRARY_PATH: libdir } });
  if (o.status !== 0) return { ok: false, wasm: null, diagnostics, raw: raw + (o.stderr ?? '') };
  return { ok: true, wasm: new Uint8Array(readFileSync(join(dir, 'out.wasm'))), diagnostics: diagnostics.filter((d) => d.severity === 'warning'), raw };
}
