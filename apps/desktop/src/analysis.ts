// Graph Studio analysis views: histogram and magnitude spectrum (FFT) of ONE channel, computed from RAW samples in the
// visible range (never from the decimated display view). Missing observations are excluded (histogram) or refuse the
// analysis (FFT); nothing is interpolated, resampled or gap-filled. Pure functions. Created by AarushLohit.
import { lowerBound, upperBound, type TelemetryRun } from './telemetry.ts';

/** Raw samples of one channel with t in [t0, t1] (same range rule as stats/CSV). Missing observations are null. */
export function rawRange(run: TelemetryRun, id: string, t0: number, t1: number): { tNs: number[]; v: (number | null)[] } | null {
  const c = run.channels.get(id); if (!c) return null;
  const a = lowerBound(c.s.t, c.s.n, t0), b = upperBound(c.s.t, c.s.n, t1);
  const tNs: number[] = [], v: (number | null)[] = [];
  for (let i = a; i < b; i++) { tNs.push(c.s.tNs[i]); v.push(c.s.missingAt(i) ? null : c.s.v[i]); }
  return { tNs, v };
}

export type Histogram = { edges: number[]; counts: number[]; n: number; missing: number };
/** Equal-width bins from min to max of the non-missing values; bins are [e_k, e_k+1) except the last, which is closed.
 *  Constant data → one degenerate bin [v, v]. null (missing) and non-finite values are excluded and counted as missing. */
export function histogram(values: readonly (number | null)[], bins: number): Histogram {
  if (!Number.isInteger(bins) || bins < 1) throw new Error('bins must be a positive integer');
  let mn = Infinity, mx = -Infinity, n = 0, missing = 0;
  for (const v of values) { if (v == null || !Number.isFinite(v)) { missing++; continue; } n++; if (v < mn) mn = v; if (v > mx) mx = v; }
  if (n === 0) return { edges: [], counts: [], n: 0, missing };
  if (mn === mx) return { edges: [mn, mx], counts: [n], n, missing };
  const w = (mx - mn) / bins;
  const edges = Array.from({ length: bins + 1 }, (_, k) => (k === bins ? mx : mn + k * w));
  const counts = new Array<number>(bins).fill(0);
  for (const v of values) {
    if (v == null || !Number.isFinite(v)) continue;
    let k = Math.min(bins - 1, Math.floor((v - mn) / w));
    while (k > 0 && v < edges[k]) k--; // bin by the stored edges, not by floating-point division alone
    while (k < bins - 1 && v >= edges[k + 1]) k++;
    counts[k]++;
  }
  return { edges, counts, n, missing };
}

/** In-place iterative radix-2 Cooley–Tukey FFT (forward, unscaled). Length must be a power of two. */
export function fft(re: Float64Array, im: Float64Array): void {
  const N = re.length;
  if (N !== im.length || N < 1 || (N & (N - 1)) !== 0) throw new Error(`FFT length must be a power of two (got ${N})`);
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const h = len >> 1, ang = (-2 * Math.PI) / len;
    for (let k = 0; k < h; k++) {
      const wr = Math.cos(ang * k), wi = Math.sin(ang * k); // per-twiddle values, no recurrence drift
      for (let i = k; i < N; i += len) {
        const j = i + h, xr = re[j] * wr - im[j] * wi, xi = re[j] * wi + im[j] * wr;
        re[j] = re[i] - xr; im[j] = im[i] - xi; re[i] += xr; im[i] += xi;
      }
    }
  }
}

export type WindowKind = 'rect' | 'hann';
export const MAX_FFT_N = 1 << 20;
export type Spectrum =
  | { ok: true; n: number; m: number; dtNs: number; fs: number; window: WindowKind; removedMean: number | null; windowSum: number; freq: number[]; mag: number[]; amp: number[] }
  | { ok: false; reason: string };

/** One-sided magnitude spectrum. Requires a gap-free, exactly uniformly sampled record (integer-ns timestamps with one
 *  constant interval); otherwise refuses with a reason — no resampling, no gap filling. The record (optionally mean-removed,
 *  then windowed) is zero-padded to the next power of two m ≥ n. freq[k] = k·fs/m Hz from the exact interval.
 *  mag[k] = |X[k]|; amp[k] = |X[k]|·c/Σw (c = 1 at DC and Nyquist, 2 otherwise): sinusoid amplitude estimate. */
export function spectrum(tNs: ArrayLike<number>, v: readonly (number | null)[], opts: { window: WindowKind; removeMean?: boolean; maxN?: number }): Spectrum {
  const n = v.length;
  if (n !== tNs.length) return { ok: false, reason: 'internal: time and value lengths differ' };
  if (n < 2) return { ok: false, reason: `need at least 2 samples in the visible range (have ${n})` };
  if (n === 2 && opts.window === 'hann') return { ok: false, reason: 'Hann window needs at least 3 samples. Select No window or widen the range.' };
  const maxN = opts.maxN ?? MAX_FFT_N;
  if (n > maxN) return { ok: false, reason: `${n} samples in the visible range exceeds the FFT limit of ${maxN}; zoom in` };
  let missing = 0; for (const x of v) if (x == null || !Number.isFinite(x)) missing++;
  if (missing) return { ok: false, reason: `${missing} missing observation(s) in the visible range; the spectrum needs a gap-free record and LES does not fill gaps. Zoom to a range without gaps.` };
  const dtNs = tNs[1] - tNs[0];
  if (!(dtNs > 0) || !Number.isInteger(dtNs)) return { ok: false, reason: `sample interval is not a positive whole number of ns (${dtNs} ns)` };
  for (let i = 2; i < n; i++) {
    if (tNs[i] - tNs[i - 1] !== dtNs) return { ok: false, reason: `non-uniform sampling: interval ${tNs[i] - tNs[i - 1]} ns at sample ${i} differs from ${dtNs} ns. The spectrum requires uniformly sampled data; LES does not resample.` };
  }
  let m = 1; while (m < n) m <<= 1;
  const re = new Float64Array(m), im = new Float64Array(m);
  let mean = 0; if (opts.removeMean) { for (const x of v) mean += x as number; mean /= n; }
  let windowSum = 0;
  for (let i = 0; i < n; i++) {
    const w = opts.window === 'hann' ? 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)) : 1;
    windowSum += w; re[i] = ((v[i] as number) - mean) * w;
  }
  fft(re, im);
  const fs = 1e9 / dtNs, half = m >> 1;
  const freq: number[] = [], mag: number[] = [], amp: number[] = [];
  for (let k = 0; k <= half; k++) {
    const a = Math.hypot(re[k], im[k]);
    freq.push((k * fs) / m); mag.push(a); amp.push(windowSum > 0 ? (a * (k === 0 || k === half ? 1 : 2)) / windowSum : 0);
  }
  return { ok: true, n, m, dtNs, fs, window: opts.window, removedMean: opts.removeMean ? mean : null, windowSum, freq, mag, amp };
}

// ---- persisted panel configuration (theme-independent) ----
export type PanelView = 'time' | 'histogram' | 'fft' | 'scatter';
export type PanelConfig = { view: PanelView; channel: string | null; channelY: string | null; bins: number; window: WindowKind; removeMean: boolean; logY: boolean };
export const DEFAULT_CONFIG: PanelConfig = { view: 'time', channel: null, channelY: null, bins: 32, window: 'hann', removeMean: false, logY: false };
type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void };
export const configKey = (panel: string) => `les.graph.v1.${panel}`;

export function loadConfig(store: Store | null | undefined, panel: string): PanelConfig {
  try {
    const raw = store?.getItem(configKey(panel)); if (!raw) return { ...DEFAULT_CONFIG };
    const o = JSON.parse(raw) as Partial<PanelConfig>;
    const ok = !!o && typeof o === 'object' && ['time', 'histogram', 'fft', 'scatter'].includes(o.view as string)
      && (o.channel === null || typeof o.channel === 'string') && (o.channelY === undefined || o.channelY === null || typeof o.channelY === 'string') && (o.logY === undefined || typeof o.logY === 'boolean')
      && Number.isInteger(o.bins) && (o.bins as number) >= 1 && (o.bins as number) <= 1024
      && (o.window === 'rect' || o.window === 'hann') && typeof o.removeMean === 'boolean';
    return ok ? { view: o.view!, channel: o.channel!, channelY: o.channelY ?? null, logY: o.logY ?? false, bins: o.bins!, window: o.window!, removeMean: o.removeMean! } : { ...DEFAULT_CONFIG };
  } catch { return { ...DEFAULT_CONFIG }; }
}
export function saveConfig(store: Store | null | undefined, panel: string, cfg: PanelConfig): boolean {
  try { if (!store) return false; store.setItem(configKey(panel), JSON.stringify(cfg)); return true; } catch { return false; }
}
