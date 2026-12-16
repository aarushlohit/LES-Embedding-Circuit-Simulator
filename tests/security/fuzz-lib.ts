// Deterministic fuzzing helpers for the security property tests (blueprint §18). No dependencies. Created by AarushLohit.
// Every run uses a fixed seed (override with LES_FUZZ_SEED) so a failure is reproducible from the printed seed + case index.

export const SEED = Number(process.env.LES_FUZZ_SEED ?? 0x1e5_2026) >>> 0;
/** Wall-clock budget per fuzz test, well under the 20 s per-file bound. */
export const BUDGET_MS = Number(process.env.LES_FUZZ_BUDGET_MS ?? 3000);

/** mulberry32: small, fast, deterministic. */
export function prng(seed: number) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T>(xs: readonly T[]): T => xs[int(xs.length)];
  return { next, int, pick, bool: (p = 0.5) => next() < p };
}
export type Rng = ReturnType<typeof prng>;

const INTERESTING = ['', '\u0000', '﻿', '\uD800', '\uDC00', '😀', 'é', '‮', '\\', '"', '\\u0000', '\r\n', '\t',
  '-', '0', '-0', '1e999', 'NaN', 'Infinity', '9'.repeat(40), '__proto__', 'constructor', '$end', '#', ':', '{', '[', ']', '}', ','];

/** Byte/char-level mutation of a seed text: flips, inserts, deletes, duplicates, splices and "interesting" tokens. */
export function mutate(r: Rng, text: string, rounds = 1 + r.int(6)): string {
  let s = text;
  for (let k = 0; k < rounds; k++) {
    const i = s.length ? r.int(s.length) : 0; const j = Math.min(s.length, i + 1 + r.int(16));
    switch (r.int(8)) {
      case 0: s = s.slice(0, i) + String.fromCharCode(r.int(r.bool(0.8) ? 128 : 0x10000)) + s.slice(i + 1); break;
      case 1: s = s.slice(0, i) + s.slice(j); break;
      case 2: s = s.slice(0, i) + r.pick(INTERESTING) + s.slice(i); break;
      case 3: s = s.slice(0, i) + s.slice(i, j).repeat(1 + r.int(4)) + s.slice(i); break;
      case 4: { const a = r.int(s.length + 1), b = r.int(s.length + 1); s = s.slice(0, a) + s.slice(Math.min(a, b), Math.max(a, b)) + s.slice(a); break; }
      case 5: s = s.slice(0, i) + String.fromCharCode(48 + r.int(10)) + s.slice(i + 1); break;
      case 6: s = s.slice(0, i) + s.slice(i, j).toUpperCase() + s.slice(j); break;
      default: s = s.slice(0, i); break; // truncate
    }
  }
  return s;
}

/** Run `fn(r, caseIndex)` until the case count or the time budget runs out. Returns how many cases ran. */
export function fuzz(name: string, cases: number, fn: (r: Rng, i: number) => void, budgetMs = BUDGET_MS): number {
  const r = prng(SEED ^ hash(name)); const t0 = performance.now(); let i = 0;
  for (; i < cases && performance.now() - t0 < budgetMs; i++) {
    try { fn(r, i); } catch (e) { (e as Error).message = `[fuzz ${name} seed=${SEED} case=${i}] ${(e as Error).message}`; throw e; }
  }
  return i;
}
function hash(s: string) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h; }

/** Time a single call; asserts nothing, returns elapsed ms (callers bound it). */
export function timed<T>(fn: () => T): { v?: T; e?: unknown; ms: number } {
  const t0 = performance.now(); try { const v = fn(); return { v, ms: performance.now() - t0 }; } catch (e) { return { e, ms: performance.now() - t0 }; }
}
