// Shared kit for the "unseen sketches" validation: build a custom circuit, compile a sketch with the board's REAL compiler path
// (UNO: avr-gcc via arduino-cli -> AVR emulator; ESP32: clang -> WebAssembly), run it on the simulator and measure the circuit.
// Nothing here knows about the lab manual or any example id. Created by AarushLohit.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importWokwi, type Circuit } from '../../../circuit/index.ts';
import { Simulation, type SimOptions } from '../../sim.ts';
import { pinName } from '../../world.ts';
import { compileWasm, haveToolchain } from '../../../../engines/wasm/index.ts';

export type Board = 'uno' | 'esp32';
export type PartSpec = [type: string, id: string, attrs?: Record<string, string | number>];
export const haveAvr = () => spawnSync('arduino-cli', ['version']).status === 0;
export const haveWasm = () => haveToolchain();
export const skipFor = (b: Board) => (b === 'uno' ? (haveAvr() ? false : 'arduino-cli not found (source tools/les-dev-env.sh)') : (haveWasm() ? false : 'WebAssembly toolchain not installed'));

const BOARD = { uno: { type: 'wokwi-arduino-uno', id: 'uno', gnd: 'GND.1', vcc: '5V' }, esp32: { type: 'wokwi-esp32-devkit-v1', id: 'esp1', gnd: 'GND.1', vcc: '3V3' } } as const;
/** Wires use `B.<pin>` for the board: `B.13`, `B.D2`, `B.GND`, `B.VCC`. */
export function build(board: Board, parts: PartSpec[], wires: [string, string][]): Circuit {
  const b = BOARD[board]; const ref = (s: string) => { if (!s.startsWith('B.')) return s; const p = s.slice(2); return `${b.id}:${p === 'GND' ? b.gnd : p === 'VCC' ? b.vcc : p}`; };
  const j = { version: 1, parts: [{ type: b.type, id: b.id, top: 0, left: 0, attrs: {} }, ...parts.map(([type, id, attrs], i) => ({ type, id, left: 20 + (i % 5) * 120, top: 320 + Math.floor(i / 5) * 110, attrs: attrs ?? {} }))], connections: wires.map(([a, c]) => [ref(a), ref(c), 'green', []]) };
  const r = importWokwi(JSON.stringify(j)); assert.ok(r.ok, JSON.stringify(r.ok ? [] : r.diagnostics)); return r.circuit;
}
export const boardId = (b: Board) => BOARD[b].id;
/** Standard LED branch: board pin -> 220 ohm -> LED -> GND. */
export const ledOn = (pin: string, id = 'led1', color = 'red'): { parts: PartSpec[]; wires: [string, string][] } => ({ parts: [['wokwi-led', id, { color }], ['wokwi-resistor', `r_${id}`, { value: '220' }]], wires: [[`B.${pin}`, `r_${id}:1`], [`r_${id}:2`, `${id}:A`], [`${id}:C`, 'B.GND']] });
export const merge = (...xs: { parts: PartSpec[]; wires: [string, string][] }[]) => ({ parts: xs.flatMap((x) => x.parts), wires: xs.flatMap((x) => x.wires) });

const cache = new Map<string, unknown>();
export type Built = { ok: true; hex?: string; wasm?: WebAssembly.Module } | { ok: false; diagnostics: { line: number; message: string; severity?: string }[]; raw: string };
export function compile(board: Board, src: string, extra: { name: string; content: string }[] = []): Built {
  const key = `${board}|${src}|${extra.map((e) => e.name + e.content).join('')}`; const hit = cache.get(key) as Built | undefined; if (hit) return hit; let out: Built;
  if (board === 'esp32') { const b = compileWasm([{ name: 'sketch.ino', content: src }, ...extra]); out = b.ok ? { ok: true, wasm: new WebAssembly.Module(b.wasm!) } : { ok: false, diagnostics: b.diagnostics.filter((d) => d.severity === 'error'), raw: b.raw }; }
  else {
    const d = mkdtempSync(join(tmpdir(), 'les-avr-')); mkdirSync(join(d, 'sk')); writeFileSync(join(d, 'sk', 'sk.ino'), src); for (const e of extra) writeFileSync(join(d, 'sk', e.name), e.content);
    const r = spawnSync('arduino-cli', ['compile', '-b', 'arduino:avr:uno', '--build-path', join(d, 'b'), join(d, 'sk')], { encoding: 'utf8' });
    if (r.status === 0) out = { ok: true, hex: readFileSync(join(d, 'b', 'sk.ino.hex'), 'utf8') };
    else { const raw = (r.stdout ?? '') + (r.stderr ?? ''); out = { ok: false, raw, diagnostics: [...raw.matchAll(/sk\.ino:(\d+):\d+: (?:fatal )?error: (.*)/g)].map((m) => ({ line: +m[1], message: m[2] })) }; }
  }
  cache.set(key, out); return out;
}
void execFileSync;

export type Rig = { sim: Simulation; board: Board; mcu: string; circuit: Circuit; at: (sec: number) => void; pin: (p: string | number) => number; led: (id: string) => { on: boolean; brightness: number; mA: number }; part: (id: string) => any;
  serial: () => string[]; edges: (p: string | number, rising?: boolean) => number[]; avgV: (p: string | number, t0: number, t1: number) => number };
export function rig(board: Board, circuit: Circuit, src: string, opts: Partial<SimOptions> = {}, extra: { name: string; content: string }[] = []): Rig {
  const b = compile(board, src, extra); assert.ok(b.ok, `compile failed: ${(b as { raw?: string }).raw?.slice(0, 600)}`);
  const mcu = boardId(board); const sim = new Simulation(circuit, src, { ...opts, ...(board === 'uno' ? { hex: { [mcu]: (b as { hex: string }).hex } } : { wasm: { [mcu]: (b as { wasm: WebAssembly.Module }).wasm } }) });
  const key = (p: string | number) => { const n = typeof p === 'number' ? pinName(board, p)! : p; return `${mcu}:${n}`; };
  const at = (sec: number) => { const to = sec * 1e6; for (let t = Math.floor(sim.timeUs / 40_000) * 40_000 + 40_000; t < to; t += 40_000) sim.advance(t); sim.advance(to); assert.equal(sim.error, null, `runtime error: ${sim.error?.message}`); };
  return { sim, board, mcu, circuit, at, pin: (p) => sim.solution().v.get(key(p)) ?? 0, led: (id) => (sim.solution().parts[id] as any).led, part: (id) => sim.solution().parts[id], serial: () => sim.serial.replace(/\r/g, '').split('\n').filter(Boolean),
    edges: (p, rising = true) => { const k = key(p); const th = board === 'uno' ? 2.5 : 1.65; const ev = sim.trace.filter((e) => e.channel === k); const out: number[] = []; let prev = ev.length ? (ev[0].volts > th ? 1 : 0) : 0; for (const e of ev) { const l = e.volts > th ? 1 : 0; if (l !== prev && (l === 1) === rising) out.push(e.tUs / 1e6); prev = l; } return out; },
    avgV: (p, t0, t1) => { const k = key(p); const ev = sim.trace.filter((e) => e.channel === k); let acc = 0, last = 0, lt = t0 * 1e6; for (const e of ev) { if (e.tUs < t0 * 1e6) { last = e.volts; continue; } if (e.tUs > t1 * 1e6) break; acc += last * (e.tUs - lt); lt = e.tUs; last = e.volts; } acc += last * (t1 * 1e6 - lt); return acc / ((t1 - t0) * 1e6); } };
}
export const near = (a: number, b: number, tol: number, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b} ± ${tol}, got ${a}`);
