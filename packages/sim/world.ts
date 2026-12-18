// Electrical solver for the simulator: DC nodal analysis over the REAL wired netlist (resistors, switches, pots, LEDs, MCU pins).
// Parts only work when they are actually connected. Behavioral model, not SPICE: no transients (capacitors are open). Created by AarushLohit.
import type { Circuit } from '../circuit/index.ts';
import { REGISTRY } from '../circuit/registry.ts';
import { parseOhms } from '../circuit/autofix.ts';

export type Drive = { mode: 'in' | 'out' | 'pullup' | 'unset'; level: 0 | 1; duty: number | null; tone: number; servo: number | null };
export type Controls = { pressed: Set<string>; values: Record<string, number>; /** virtual time for time-varying sensors (vibration, signal generator) */ timeUs?: number; /** state of sequential logic parts (4-bit counter value by component id) */ logic?: Record<string, number>; /** simulated network availability (Wi-Fi access point, MQTT broker); undefined = both up */ net?: { wifi: boolean; broker: boolean } };
export type PartState = {
  led?: { on: boolean; brightness: number; mA: number; manual?: boolean }; buzzer?: { on: boolean; hz: number }; motor?: { speed: number; volts: number; mA: number; manual?: boolean; load?: number };
  on?: boolean; powered?: boolean; servo?: { angle: number; powered: boolean; commanded: number | null; manual?: boolean }; rgb?: { r: number; g: number; b: number; manual?: boolean }; seg?: Record<string, boolean>; lcd?: { lines: string[]; rows: number; cols: number; powered: boolean; showing: boolean }; pressed?: boolean; value?: number;
};
export type Solution = { v: Map<string, number>; /** every pin key ("comp:pin") -> its net id; equal ids = wired together */ nets: Map<string, string>; parts: Record<string, PartState>; warnings: string[]; iterations: number };

export const BOARD_ELEC = { 'wokwi-arduino-uno': { logicV: 5, rOut: 25, vref: 5, adcMax: 1023 }, 'wokwi-esp32-devkit-v1': { logicV: 3.3, rOut: 30, vref: 3.3, adcMax: 4095 } } as const;
export const isMcu = (t: string): t is keyof typeof BOARD_ELEC => Object.hasOwn(BOARD_ELEC, t);
const ESP_NAMES: Record<number, string> = { 36: 'VP', 39: 'VN', 34: 'D34', 35: 'D35', 32: 'D32', 33: 'D33', 25: 'D25', 26: 'D26', 27: 'D27', 14: 'D14', 12: 'D12', 13: 'D13', 23: 'D23', 22: 'D22', 1: 'TX0', 3: 'RX0', 21: 'D21', 19: 'D19', 18: 'D18', 5: 'D5', 17: 'TX2', 16: 'RX2', 4: 'D4', 2: 'D2', 15: 'D15' };
/** Sketch pin number → registry pin name for the board, or null if the board has no such pin. */
export function pinName(board: 'uno' | 'esp32', n: number): string | null {
  if (board === 'uno') return n >= 0 && n <= 13 ? String(n) : n >= 14 && n <= 19 ? `A${n - 14}` : null;
  return ESP_NAMES[n] ?? null;
}
export const LED_VF: Record<string, number> = { red: 1.9, orange: 2.0, yellow: 2.1, green: 2.2, blue: 3.0, white: 3.1, purple: 3.0 };
const GMIN = 1e-9;

export const emptyDrive = (): Drive => ({ mode: 'unset', level: 0, duty: null, tone: 0, servo: null });
const num = (v: unknown, d: number) => { const n = typeof v === 'number' ? v : parseFloat(String(v)); return Number.isFinite(n) ? n : d; };

export type LcdState = { mcu: string; pins: string[]; lines: string[]; rows: number; cols: number };
/** Solve the circuit. A single PWM-driven pin is solved at its high and low levels and the results are duty-weighted, so a transistor-switched load
 *  sees real on/off switching (speed and brightness proportional to duty) instead of an averaged gate voltage. */
export function solve(c: Circuit, drives: Record<string, Drive>, ctl: Controls, lcds: LcdState[] = []): Solution {
  const pwm = Object.entries(drives).filter(([, d]) => d.mode === 'out' && d.duty !== null && d.duty > 0 && d.duty < 1 && d.servo === null && d.tone === 0);
  if (pwm.length !== 1) return solveOnce(c, drives, ctl, lcds);
  const [key, d] = pwm[0]; const a = d.duty as number;
  const hi = solveOnce(c, { ...drives, [key]: { ...d, duty: null, level: 1 } }, ctl, lcds); const lo = solveOnce(c, { ...drives, [key]: { ...d, duty: null, level: 0 } }, ctl, lcds);
  const mix = (h: unknown, l: unknown): unknown => {
    if (typeof h === 'number' && typeof l === 'number') return a * h + (1 - a) * l;
    if (h && l && typeof h === 'object' && typeof l === 'object' && !Array.isArray(h)) { const o: Record<string, unknown> = {}; for (const k of Object.keys(h)) o[k] = mix((h as Record<string, unknown>)[k], (l as Record<string, unknown>)[k]); return o; }
    return a >= 0.5 ? h : l;
  };
  const v = new Map<string, number>(); for (const [k, x] of hi.v) v.set(k, a * x + (1 - a) * (lo.v.get(k) ?? 0));
  const parts = mix(hi.parts, lo.parts) as Record<string, PartState>;
  for (const st of Object.values(parts)) { if (st.led) st.led.on = st.led.mA > 0.05; }
  return { v, nets: hi.nets, parts, warnings: [...new Set([...hi.warnings, ...lo.warnings])], iterations: Math.max(hi.iterations, lo.iterations) };
}
function solveOnce(c: Circuit, drives: Record<string, Drive>, ctl: Controls, lcds: LcdState[] = []): Solution {
  // ---- nodes: union-find over every registry pin
  const parent = new Map<string, string>();
  const find = (x: string): string => { if (!parent.has(x)) parent.set(x, x); let r = x; while (parent.get(r) !== r) r = parent.get(r)!; let y = x; while (parent.get(y) !== r) { const nx = parent.get(y)!; parent.set(y, r); y = nx; } return r; };
  const union = (a: string, b: string) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  for (const comp of c.components) { const def = REGISTRY[comp.externalType]; if (!def) continue; for (const p of Object.keys(def.pins)) find(`${comp.id}:${p}`); for (const g of def.internal ?? []) for (let i = 1; i < g.length; i++) union(`${comp.id}:${g[0]}`, `${comp.id}:${g[i]}`); }
  for (const w of c.wires) union(`${w.from.component}:${w.from.pin}`, `${w.to.component}:${w.to.pin}`);
  const mcus = c.components.filter((x) => isMcu(x.externalType));
  const gndRoot = '#gnd'; for (const m of mcus) for (const [p, t] of Object.entries(REGISTRY[m.externalType].pins)) if (t === 'ground') union(`${m.id}:${p}`, gndRoot);
  const gnd = find(gndRoot);
  const idx = new Map<string, number>(); let N = 0;
  for (const k of parent.keys()) { const r = find(k); if (r !== gnd && !idx.has(r)) idx.set(r, N++); }
  const node = (comp: string, pin: string): number => { const r = find(`${comp}:${pin}`); return r === gnd ? -1 : idx.get(r)!; };

  const warnings: string[] = [];
  type Elem = { kind: 'res'; a: number; b: number; r: number } | { kind: 'vsrc'; a: number; v: number; r: number; tag: string }
    | { kind: 'led'; id: string; a: number; c: number; vf: number } | { kind: 'npn'; id: string; c: number; b: number; e: number } | { kind: 'nmos'; id: string; d: number; g: number; s: number; vth: number }
    | { kind: 'sens'; id: string; out: number; vcc: number; gnd: number; frac: number; r: number; abs?: number };
  const els: Elem[] = [];
  const mcuInfo = new Map<string, (typeof BOARD_ELEC)[keyof typeof BOARD_ELEC]>();
  for (const m of mcus) {
    const info = BOARD_ELEC[m.externalType as keyof typeof BOARD_ELEC]; mcuInfo.set(m.id, info);
    for (const p of Object.keys(REGISTRY[m.externalType].pins)) {
      const n = node(m.id, p);
      if (n < 0) { // pin shares the ground node: a driven-high pin or a supply pin is shorted straight to GND
        const d = drives[`${m.id}:${p}`]; const v = p === '5V' || p === 'VIN' ? 5 : p === '3V3' ? 3.3 : d?.mode === 'out' ? (d.duty ?? d.level) * info.logicV : 0;
        const isGnd = REGISTRY[m.externalType].pins[p] === 'ground';
        if (!isGnd && v > 0) warnings.push(`${m.id}:${p}: ${p === '5V' || p === 'VIN' || p === '3V3' ? 'supply pin' : 'output driven HIGH'} is shorted directly to GND (short circuit)`);
        continue;
      }
      if (p === '5V' || p === 'VIN') els.push({ kind: 'vsrc', a: n, v: 5, r: 0.5, tag: `${m.id}:${p}` });
      else if (p === '3V3') els.push({ kind: 'vsrc', a: n, v: 3.3, r: 0.5, tag: `${m.id}:${p}` });
      else { const d = drives[`${m.id}:${p}`]; if (!d) continue;
        if (d.mode === 'out') els.push({ kind: 'vsrc', a: n, v: (d.duty ?? (d.tone > 0 ? 0.5 : d.level)) * info.logicV, r: info.rOut, tag: `${m.id}:${p}` });
        else if (d.mode === 'pullup') els.push({ kind: 'vsrc', a: n, v: info.logicV, r: 20000, tag: `${m.id}:${p}` }); }
    }
  }
  for (const comp of c.components) {
    const t = comp.externalType, id = comp.id; const n = (p: string) => node(id, p);
    const val = (k: string, d: number) => (Object.hasOwn(ctl.values, id) ? ctl.values[id] : num(comp.attrs[k], d));
    switch (t) {
      case 'wokwi-resistor': { const r = parseOhms(comp.attrs.value); if (r === null || r <= 0) warnings.push(`${id}: resistor value "${String(comp.attrs.value)}" is not a valid resistance`); els.push({ kind: 'res', a: n('1'), b: n('2'), r: Math.max(r ?? 1e6, 0.01) }); break; }
      case 'wokwi-pushbutton': if (ctl.pressed.has(id)) els.push({ kind: 'res', a: n('1.l'), b: n('2.l'), r: 0.05 }); break;
      case 'wokwi-potentiometer': { const f = Math.min(1, Math.max(0, val('value', 0) / 1023)); els.push({ kind: 'res', a: n('VCC'), b: n('SIG'), r: Math.max(1, 10000 * (1 - f)) }, { kind: 'res', a: n('SIG'), b: n('GND'), r: Math.max(1, 10000 * f) }); break; }
      case 'wokwi-led': els.push({ kind: 'led', id, a: n('A'), c: n('C'), vf: LED_VF[String(comp.attrs.color ?? 'red')] ?? 2 }); break;
      case 'wokwi-rgb-led': for (const [k, pin, vf] of [['r', 'R', 1.9], ['g', 'G', 2.2], ['b', 'B', 3.0]] as const) els.push({ kind: 'led', id: `${id}:${k}`, a: n(pin), c: n('COM'), vf }); break;
      case 'wokwi-7segment': for (const sg of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP']) els.push({ kind: 'led', id: `${id}:${sg}`, a: n(sg), c: n('COM'), vf: 2.0 }); break;
      case 'les-diode': els.push({ kind: 'led', id, a: n('A'), c: n('C'), vf: num(comp.attrs.vf, 0.7) }); break;
      case 'les-signal-gen': { const f = Math.max(0.1, num(comp.attrs.freq, 2)); const hi = ((ctl.timeUs ?? 0) * f) / 1e6 % 1 < 0.5; els.push({ kind: 'vsrc', a: n('OUT'), v: hi ? 3.3 : 0, r: 50, tag: `${id}:OUT` }); break; }
      case 'les-counter4': { const cnt = (ctl.logic?.[id] ?? 0) & 15; if (find(`${id}:GND`) !== gnd) break; // outputs are referenced to the FPGA ground: it must be wired to the MCU ground
        for (let b = 0; b < 4; b++) els.push({ kind: 'vsrc', a: n(`Q${b}`), v: (cnt >> b) & 1 ? 3.3 : 0, r: 50, tag: `${id}:Q${b}` }); els.push({ kind: 'vsrc', a: n('OVF'), v: cnt === 15 ? 3.3 : 0, r: 50, tag: `${id}:OVF` }); break; }
      case 'les-npn': els.push({ kind: 'npn', id, c: n('C'), b: n('B'), e: n('E') }); break;
      case 'les-nmos': els.push({ kind: 'nmos', id, d: n('D'), g: n('G'), s: n('S'), vth: Math.max(0.3, num(comp.attrs.vth, 1.8)) }); break;
      case 'les-tmp36': els.push({ kind: 'sens', id, out: n('OUT'), vcc: n('VCC'), gnd: n('GND'), frac: 0, r: 1000, abs: 0.5 + 0.01 * val('temperature', 25) }); break;
      case 'les-vibration': { const A = Math.min(1, Math.max(0, val('level', 30) / 100)); const f = Math.max(0.1, num(comp.attrs.freq, 12.5));
        els.push({ kind: 'sens', id, out: n('OUT'), vcc: n('VCC'), gnd: n('GND'), frac: 0.5 + 0.5 * A * Math.sin((2 * Math.PI * f * (ctl.timeUs ?? 0)) / 1e6), r: 1000 }); break; }
      case 'wokwi-buzzer': els.push({ kind: 'res', a: n('1'), b: n('2'), r: 100 }); break;
      case 'les-dc-motor': els.push({ kind: 'res', a: n('1'), b: n('2'), r: Math.max(0.1, num(comp.attrs.windingOhms, 10)) }); break;
      case 'wokwi-servo': els.push({ kind: 'res', a: n('V+'), b: n('GND'), r: 100 }); break; // idle current of a small hobby servo (~50 mA at 5 V)
      case 'wokwi-ntc-temperature-sensor': els.push({ kind: 'sens', id, out: n('OUT'), vcc: n('VCC'), gnd: n('GND'), frac: Math.min(1, Math.max(0, (val('temperature', 24) + 40) / 165)), r: 1000 }); break;
      case 'les-soil-moisture': els.push({ kind: 'sens', id, out: n('AOUT'), vcc: n('VCC'), gnd: n('GND'), frac: 1 - 0.7 * Math.min(1, Math.max(0, val('moisture', 50) / 100)), r: 1000 }); break;
      default: break; // capacitors are open at DC; boards handled above
    }
  }

  const ledOn = new Map<string, boolean>(); const sensV = new Map<string, number>();
  let V = new Float64Array(N); let iterations = 0; let srcI = new Map<string, number>(); let ledI = new Map<string, number>();
  const vAt = (n: number, vec: Float64Array) => (n < 0 ? 0 : vec[n]);
  for (iterations = 1; iterations <= 30; iterations++) {
    const A = Array.from({ length: N }, () => new Float64Array(N + 1)); // last column = RHS
    const G = (a: number, b: number, g: number) => { if (a >= 0) A[a][a] += g; if (b >= 0) A[b][b] += g; if (a >= 0 && b >= 0) { A[a][b] -= g; A[b][a] -= g; } };
    const I = (a: number, i: number) => { if (a >= 0) A[a][N] += i; };
    for (let k = 0; k < N; k++) A[k][k] += GMIN;
    for (const e of els) {
      if (e.kind === 'res') G(e.a, e.b, 1 / e.r);
      else if (e.kind === 'vsrc') { G(e.a, -1, 1 / e.r); I(e.a, e.v / e.r); }
      else if (e.kind === 'led') { if (ledOn.get(e.id)) { const g = 1 / 5; G(e.a, e.c, g); I(e.a, g * e.vf); I(e.c, -g * e.vf); } }
      else if (e.kind === 'npn') { if (ledOn.get(e.id)) { G(e.b, e.e, 1 / 20); I(e.b, 0.7 / 20); I(e.e, -0.7 / 20); G(e.c, e.e, 1 / 2); } }
      else if (e.kind === 'nmos') { if (ledOn.get(e.id)) G(e.d, e.s, 1 / 0.05); } // Rds(on) ~ 50 mOhm at logic-level gate drive; gate draws no DC current
      else if (e.kind === 'sens') { const vcc = sensV.get(e.id) ?? 0; G(e.out, -1, 1 / e.r); I(e.out, (e.abs !== undefined ? (vcc > 2.7 ? e.abs : 0) : vcc * e.frac) / e.r); }
    }
    // Gaussian elimination, partial pivoting
    for (let col = 0; col < N; col++) {
      let piv = col; for (let r = col + 1; r < N; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
      [A[col], A[piv]] = [A[piv], A[col]]; const d = A[col][col]; if (Math.abs(d) < 1e-18) continue;
      for (let r = col + 1; r < N; r++) { const f = A[r][col] / d; if (f !== 0) for (let k = col; k <= N; k++) A[r][k] -= f * A[col][k]; }
    }
    const nv = new Float64Array(N);
    for (let r = N - 1; r >= 0; r--) { let s = A[r][N]; for (let k = r + 1; k < N; k++) s -= A[r][k] * nv[k]; nv[r] = Math.abs(A[r][r]) < 1e-18 ? 0 : s / A[r][r]; }
    V = nv;
    let changed = false;
    srcI = new Map(); ledI = new Map();
    for (const e of els) {
      if (e.kind === 'vsrc') srcI.set(e.tag, (e.v - vAt(e.a, V)) / e.r);
      else if (e.kind === 'led') { const vd = vAt(e.a, V) - vAt(e.c, V); const was = ledOn.get(e.id) ?? false; const now = was ? vd > e.vf - 0.02 : vd > e.vf + 0.02; if (now !== was) { ledOn.set(e.id, now); changed = true; } ledI.set(e.id, now ? Math.max(0, (vd - e.vf) / 5) : 0); }
      else if (e.kind === 'npn') { const vbe = vAt(e.b, V) - vAt(e.e, V); const was = ledOn.get(e.id) ?? false; const now = was ? vbe > 0.68 : vbe > 0.72; if (now !== was) { ledOn.set(e.id, now); changed = true; } }
      else if (e.kind === 'nmos') { const vgs = vAt(e.g, V) - vAt(e.s, V); const was = ledOn.get(e.id) ?? false; const now = was ? vgs > e.vth - 0.05 : vgs > e.vth + 0.05; if (now !== was) { ledOn.set(e.id, now); changed = true; } }
      else if (e.kind === 'sens') { const nvcc = Math.max(0, vAt(e.vcc, V) - vAt(e.gnd, V)); if (Math.abs(nvcc - (sensV.get(e.id) ?? 0)) > 1e-3) { sensV.set(e.id, nvcc); changed = true; } }
    }
    if (!changed) break;
  }

  const volts = new Map<string, number>(); for (const k of parent.keys()) { if (k.startsWith('#')) continue; const r = find(k); volts.set(k, r === gnd ? 0 : V[idx.get(r)!]); }
  const vp = (comp: string, pin: string) => volts.get(`${comp}:${pin}`) ?? 0;
  const parts: Record<string, PartState> = {};
  for (const comp of c.components) {
    const id = comp.id, t = comp.externalType;
    if (t === 'wokwi-led') { const on = !!ledOn.get(id); const mA = (ledI.get(id) ?? 0) * 1000; parts[id] = { led: { on: on && mA > 0.05, mA, brightness: on ? Math.min(1, Math.max(0.04, mA / 15)) : 0 } }; { const ms = String(comp.attrs.manualState ?? 'circuit'); if (ms === 'force on' || ms === 'force off') parts[id] = { led: { on: ms === 'force on', mA: 0, brightness: ms === 'force on' ? 1 : 0, manual: true } }; } { const bo = String(comp.attrs.brightnessOverride ?? '').trim(); if (bo !== '' && Number.isFinite(Number(bo))) { const b = Math.max(0, Math.min(100, Number(bo))) / 100; parts[id] = { led: { on: b > 0, mA: 0, brightness: b, manual: true } }; } } if (mA > 30) warnings.push(`${id}: LED draws ${mA.toFixed(0)} mA (limit ~20 mA) — add a series resistor`); }
    else if (t === 'wokwi-buzzer') {
      const dv = Math.abs(vp(id, '1') - vp(id, '2')); let hz = 0;
      for (const m of mcus) for (const p of Object.keys(REGISTRY[m.externalType].pins)) { const d = drives[`${m.id}:${p}`]; if (d?.tone && (find(`${m.id}:${p}`) === find(`${id}:1`) || find(`${m.id}:${p}`) === find(`${id}:2`))) hz = d.tone; }
      parts[id] = { buzzer: { on: dv > 1.2, hz: dv > 1.2 ? hz || 2300 : 0 } };
    } else if (t === 'les-dc-motor') { const dv = vp(id, '1') - vp(id, '2'); const rated = Math.max(1, num(comp.attrs.ratedV, 5)); const load = Math.max(0, Math.min(100, num(comp.attrs.loadPct, 0))) / 100; const mA = (Math.abs(dv) / Math.max(0.1, num(comp.attrs.windingOhms, 10))) * 1000 * (1 + 0.8 * load); /* load: assumed linear model */
      const ov = String(comp.attrs.speedOverride ?? '').trim(); const manual = ov !== '' && Number.isFinite(Number(ov));
      const circuitSpeed = Math.abs(dv) < 0.5 ? 0 : Math.max(-1, Math.min(1, dv / rated)) * (1 - 0.6 * load);
      parts[id] = { motor: { volts: dv, speed: manual ? Math.max(0, Math.min(100, Number(ov))) / 100 : circuitSpeed, mA, load: load * 100, ...(manual ? { manual: true } : {}) } }; }
    else if (t === 'wokwi-servo') {
      const supply = vp(id, 'V+') - vp(id, 'GND'); let angle: number | null = null;
      for (const m of mcus) for (const p of Object.keys(REGISTRY[m.externalType].pins)) { const d = drives[`${m.id}:${p}`]; if (d?.servo !== null && d?.servo !== undefined && find(`${m.id}:${p}`) === find(`${id}:PWM`)) angle = d.servo; }
      { const ao = String(comp.attrs.angleOverride ?? '').trim(); const man = ao !== '' && Number.isFinite(Number(ao)); parts[id] = { servo: { angle: man ? Math.max(0, Math.min(180, Number(ao))) : angle ?? 90, powered: supply > 3 && (man || angle !== null), commanded: angle, ...(man ? { manual: true } : {}) } }; }
    } else if (t === 'wokwi-rgb-led') {
      const lv = (k: string) => { const mA = (ledI.get(`${id}:${k}`) ?? 0) * 1000; if (mA > 30) warnings.push(`${id}: ${k.toUpperCase()} channel draws ${mA.toFixed(0)} mA (limit ~20 mA) — add a series resistor`); return ledOn.get(`${id}:${k}`) && mA > 0.05 ? Math.min(1, Math.max(0.05, mA / 15)) : 0; };
      const ch = (k: 'r' | 'g' | 'b') => { const o = String(comp.attrs[`${k}Override`] ?? '').trim(); return o !== '' && Number.isFinite(Number(o)) ? Math.max(0, Math.min(100, Number(o))) / 100 : null; };
      const ov = { r: ch('r'), g: ch('g'), b: ch('b') };
      parts[id] = { rgb: { r: ov.r ?? lv('r'), g: ov.g ?? lv('g'), b: ov.b ?? lv('b'), ...(ov.r !== null || ov.g !== null || ov.b !== null ? { manual: true } : {}) } };
    } else if (t === 'wokwi-7segment') {
      const seg: Record<string, boolean> = {}; for (const sg of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP']) { const mA = (ledI.get(`${id}:${sg}`) ?? 0) * 1000; seg[sg] = !!ledOn.get(`${id}:${sg}`) && mA > 0.05; if (mA > 30) warnings.push(`${id}: segment ${sg} draws ${mA.toFixed(0)} mA (limit ~20 mA) — add a series resistor`); }
      parts[id] = { seg };
    } else if (t === 'wokwi-lcd1602') {
      // The sketch's LiquidCrystal instance is shown only if its 6 pins reach this part's RS, E, D4..D7 through the wiring, RW is grounded and the part is powered.
      const lcdPins = ['RS', 'E', 'D4', 'D5', 'D6', 'D7']; const powered = vp(id, 'VDD') - vp(id, 'VSS') > 3 && find(`${id}:RW`) === gnd; // RW must be wired to GND (a floating pin is not "low")
      const hit = lcds.find((l) => l.pins.every((nm, i) => nm !== '' && find(`${l.mcu}:${nm}`) === find(`${id}:${lcdPins[i]}`)));
      parts[id] = { lcd: { lines: hit?.lines ?? [], rows: hit?.rows ?? 2, cols: hit?.cols ?? 16, powered, showing: powered && !!hit } };
    } else if (t === 'wokwi-pushbutton') parts[id] = { pressed: ctl.pressed.has(id) };
    else if (t === 'les-nmos') parts[id] = { on: !!ledOn.get(id) };
    else if (t === 'les-counter4') parts[id] = { value: (ctl.logic?.[id] ?? 0) & 15 };
    else if (t === 'wokwi-potentiometer' || t === 'wokwi-ntc-temperature-sensor' || t === 'les-soil-moisture' || t === 'les-tmp36' || t === 'les-vibration' || t === 'les-bmp280' || t === 'les-sht31') {
      const key = t === 'wokwi-potentiometer' ? 'value' : t === 'les-soil-moisture' ? 'moisture' : t === 'les-vibration' ? 'level' : 'temperature';
      parts[id] = { value: Object.hasOwn(ctl.values, id) ? ctl.values[id] : num(comp.attrs[key], t === 'les-vibration' ? 30 : 0), powered: t === 'wokwi-potentiometer' ? undefined : vp(id, 'VCC') - vp(id, 'GND') > 1.7 };
    }
  }
  for (const m of mcus) { const info = BOARD_ELEC[m.externalType as keyof typeof BOARD_ELEC]; const pin = m.externalType === 'wokwi-arduino-uno' ? '13' : 'D2'; const d = drives[`${m.id}:${pin}`];
    parts[m.id] = { led: { on: d?.mode === 'out' && (d.duty ?? d.level) * info.logicV > info.logicV * 0.4, brightness: d?.mode === 'out' ? (d.duty ?? d.level) : 0, mA: 0 } }; }
  for (const [tag, i] of srcI) {
    const [m, p] = tag.split(':'); const info = mcuInfo.get(m); if (!info) continue;
    if ((p === '5V' || p === '3V3' || p === 'VIN') && Math.abs(i) > 0.5) warnings.push(`${tag}: supply pin carries ${(i * 1000).toFixed(0)} mA — likely a short circuit to GND`);
    else if (p !== '5V' && p !== '3V3' && p !== 'VIN' && Math.abs(i) > 0.04) warnings.push(`${tag}: GPIO sourcing ${(Math.abs(i) * 1000).toFixed(0)} mA exceeds the 40 mA absolute maximum`);
  }
  const nets = new Map<string, string>(); for (const k of parent.keys()) if (!k.startsWith('#')) nets.set(k, find(k));
  return { v: volts, nets, parts, warnings, iterations };
}
