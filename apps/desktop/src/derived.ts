// Graph Studio derived quantities: safe expression evaluator (no eval/Function), derived channels, XY scatter pairing,
// log-axis validity and threshold crossings. Rules: no interpolation or resampling to align channels (samples are combined only
// at EXACTLY equal simulation timestamps), missing in any input gives a missing output (null, never 0), non-finite results
// are missing. Pure functions over RAW samples. Created by AarushLohit.
import { rawRange } from './analysis.ts';
import type { TelemetryRun } from './telemetry.ts';

export type Ast = { k: 'num'; v: number } | { k: 'var'; n: string } | { k: 'un'; a: Ast } | { k: 'bin'; op: string; a: Ast; b: Ast } | { k: 'call'; f: string; args: Ast[] };
const FUNCS: Record<string, { n: number; f: (...x: number[]) => number }> = {
  abs: { n: 1, f: Math.abs }, sqrt: { n: 1, f: Math.sqrt }, ln: { n: 1, f: Math.log }, log10: { n: 1, f: Math.log10 }, exp: { n: 1, f: Math.exp },
  sin: { n: 1, f: Math.sin }, cos: { n: 1, f: Math.cos }, min: { n: 2, f: Math.min }, max: { n: 2, f: Math.max }, pow: { n: 2, f: Math.pow },
};
const MAX_LEN = 500, MAX_DEPTH = 40;

export function parseExpression(src: string): Ast {
  if (src.length > MAX_LEN) throw new Error(`expression longer than ${MAX_LEN} characters`);
  const toks = src.match(/\s*(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?|[A-Za-z_][A-Za-z0-9_]*|[-+*/^(),]|\S)/g)?.map((t) => t.trim()) ?? [];
  let p = 0, depth = 0;
  const peek = () => toks[p], next = () => toks[p++];
  const expect = (t: string) => { if (next() !== t) throw new Error(`expected "${t}"`); };
  const enter = () => { if (++depth > MAX_DEPTH) throw new Error('expression nested too deeply'); };
  function expr(): Ast { enter(); let a = term(); while (peek() === '+' || peek() === '-') { const op = next(); a = { k: 'bin', op, a, b: term() }; } depth--; return a; }
  function term(): Ast { let a = unary(); while (peek() === '*' || peek() === '/') { const op = next(); a = { k: 'bin', op, a, b: unary() }; } return a; }
  function unary(): Ast { if (peek() === '-') { next(); return { k: 'un', a: unary() }; } if (peek() === '+') { next(); return unary(); } return power(); }
  function power(): Ast { const a = atom(); if (peek() === '^') { next(); return { k: 'bin', op: '^', a, b: unary() }; } return a; } // right-assoc, binds tighter than unary minus on the left
  function atom(): Ast {
    const t = next(); if (t === undefined) throw new Error('unexpected end of expression');
    if (/^[\d.]/.test(t)) { const v = Number(t); if (!Number.isFinite(v)) throw new Error(`bad number "${t}"`); return { k: 'num', v }; }
    if (t === '(') { const e = expr(); expect(')'); return e; }
    if (/^[A-Za-z_]/.test(t)) {
      if (peek() === '(') {
        const f = FUNCS[t]; if (!f) throw new Error(`unknown function "${t}"`);
        next(); const args: Ast[] = []; if (peek() !== ')') { args.push(expr()); while (peek() === ',') { next(); args.push(expr()); } } expect(')');
        if (args.length !== f.n) throw new Error(`${t} takes ${f.n} argument(s)`); return { k: 'call', f: t, args };
      }
      return { k: 'var', n: t };
    }
    throw new Error(`unexpected "${t}"`);
  }
  const ast = expr(); if (p !== toks.length) throw new Error(`unexpected "${toks[p]}"`); return ast;
}
export function variables(a: Ast, out = new Set<string>()): Set<string> {
  if (a.k === 'var') out.add(a.n); else if (a.k === 'un') variables(a.a, out); else if (a.k === 'bin') { variables(a.a, out); variables(a.b, out); } else if (a.k === 'call') a.args.forEach((x) => variables(x, out));
  return out;
}
/** Evaluates to a finite number or null (non-finite intermediate/final result, e.g. division by zero, log of ≤0). */
export function evaluate(a: Ast, env: Record<string, number>): number | null {
  const r = ((): number | null => {
    switch (a.k) {
      case 'num': return a.v;
      case 'var': { const v = env[a.n]; if (v === undefined) throw new Error(`unbound variable "${a.n}"`); return v; }
      case 'un': { const x = evaluate(a.a, env); return x === null ? null : -x; }
      case 'bin': { const x = evaluate(a.a, env), y = evaluate(a.b, env); if (x === null || y === null) return null;
        return a.op === '+' ? x + y : a.op === '-' ? x - y : a.op === '*' ? x * y : a.op === '/' ? x / y : Math.pow(x, y); }
      case 'call': { const xs = a.args.map((q) => evaluate(q, env)); if (xs.some((x) => x === null)) return null; return FUNCS[a.f].f(...(xs as number[])); }
    }
  })();
  return r !== null && Number.isFinite(r) ? r : null;
}

export type Derived = { tNs: number[]; v: (number | null)[]; unpaired: number };
/** Derived channel over [t0,t1]. `vars` maps expression variable → channel id. The first variable's timestamps drive the result;
 *  every other channel must have a sample at EXACTLY that timestamp, else the result there is missing (counted in `unpaired`). */
export function deriveChannel(run: TelemetryRun, expression: string, vars: Record<string, string>, t0: number, t1: number): Derived {
  const ast = parseExpression(expression), names = [...variables(ast)];
  if (!names.length) throw new Error('expression references no channel');
  for (const n of names) { if (!vars[n]) throw new Error(`variable "${n}" is not bound to a channel`); if (!run.channels.has(vars[n])) throw new Error(`channel "${vars[n]}" does not exist`); }
  const raws = names.map((n) => rawRange(run, vars[n], t0, t1)!);
  const idx = raws.map(() => 0);
  const out: Derived = { tNs: [], v: [], unpaired: 0 };
  for (let i = 0; i < raws[0].tNs.length; i++) {
    const t = raws[0].tNs[i]; const env: Record<string, number> = {}; let ok = true;
    for (let k = 0; k < names.length; k++) {
      const r = raws[k]; while (idx[k] < r.tNs.length && r.tNs[idx[k]] < t) idx[k]++;
      if (idx[k] >= r.tNs.length || r.tNs[idx[k]] !== t) { ok = false; out.unpaired++; break; }
      const x = r.v[idx[k]]; if (x === null) { ok = false; break; } env[names[k]] = x;
    }
    out.tNs.push(t); out.v.push(ok ? evaluate(ast, env) : null);
  }
  return out;
}

/** XY scatter: pairs only at exactly equal timestamps; a missing value on either side excludes the pair. */
export function scatterPairs(run: TelemetryRun, xId: string, yId: string, t0: number, t1: number): { x: number[]; y: number[]; tNs: number[]; excluded: number } {
  const a = rawRange(run, xId, t0, t1), b = rawRange(run, yId, t0, t1);
  if (!a || !b) throw new Error('scatter needs two existing channels');
  const out = { x: [] as number[], y: [] as number[], tNs: [] as number[], excluded: 0 }; let j = 0;
  for (let i = 0; i < a.tNs.length; i++) {
    while (j < b.tNs.length && b.tNs[j] < a.tNs[i]) j++;
    if (j < b.tNs.length && b.tNs[j] === a.tNs[i] && a.v[i] !== null && b.v[j] !== null) { out.x.push(a.v[i]!); out.y.push(b.v[j]!); out.tNs.push(a.tNs[i]); } else out.excluded++;
  }
  return out;
}

/** A logarithmic axis is mathematically valid only if every plotted (non-missing) value is > 0. Never clamps or drops values. */
export function logAxisCheck(values: readonly (number | null)[]): { ok: boolean; nonPositive: number; reason?: string } {
  let bad = 0, n = 0; for (const v of values) { if (v === null) continue; n++; if (!(v > 0)) bad++; }
  if (n === 0) return { ok: false, nonPositive: 0, reason: 'no data' };
  return bad ? { ok: false, nonPositive: bad, reason: `${bad} value(s) ≤ 0 cannot be shown on a logarithmic axis` } : { ok: true, nonPositive: 0 };
}

export type Crossing = { tNs: number; direction: 'rising' | 'falling'; interpolated: true };
/** Level crossings between CONSECUTIVE valid samples (a crossing never spans a missing sample). tNs is the linear-interpolation
 *  estimate between the two bracketing raw samples, flagged interpolated. A sample exactly at the level counts as the crossing point. */
export function thresholdCrossings(tNs: readonly number[], v: readonly (number | null)[], level: number): Crossing[] {
  const out: Crossing[] = [];
  for (let i = 1; i < v.length; i++) {
    const a = v[i - 1], b = v[i]; if (a === null || b === null || a === b) continue;
    const rising = a < level && b >= level, falling = a > level && b <= level;
    if (rising || falling) out.push({ tNs: tNs[i - 1] + ((level - a) / (b - a)) * (tNs[i] - tNs[i - 1]), direction: rising ? 'rising' : 'falling', interpolated: true });
  }
  return out;
}

/** Summary statistics of non-missing values: population standard deviation (documented), RMS = sqrt(mean(x²)). */
export function summary(values: readonly (number | null)[]): { n: number; missing: number; min: number; max: number; mean: number; rms: number; std: number } | null {
  let n = 0, missing = 0, mn = Infinity, mx = -Infinity, s = 0, s2 = 0;
  for (const x of values) { if (x === null || !Number.isFinite(x)) { missing++; continue; } n++; s += x; s2 += x * x; if (x < mn) mn = x; if (x > mx) mx = x; }
  if (!n) return null; const mean = s / n;
  return { n, missing, min: mn, max: mx, mean, rms: Math.sqrt(s2 / n), std: Math.sqrt(Math.max(0, s2 / n - mean * mean)) };
}
