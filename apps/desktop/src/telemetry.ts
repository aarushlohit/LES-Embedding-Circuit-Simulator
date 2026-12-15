// Telemetry store: raw samples preserved per channel (bounded, drops counted and shown),
// display decimation is separate (min/max envelope). Created by AarushLohit.
import type { Sample, Mode } from '../../../packages/protocol/index.ts';
import { validateSample } from '../../../packages/protocol/index.ts';

export type ChannelMeta = { id: string; unit: string; source: Mode; quality: Sample['quality']; label: string };
export const MAX_POINTS = 2_000_000;

class Series {
  t = new Float64Array(4096); v = new Float64Array(4096); n = 0; dropped = 0; lastT = -Infinity;
  push(t: number, v: number) {
    if (t < this.lastT) { this.dropped++; return; } // out-of-order: refuse, never reorder silently
    if (this.n === MAX_POINTS) { this.dropped++; return; }
    if (this.n === this.t.length) { const g = (a: Float64Array) => { const b = new Float64Array(Math.min(a.length * 2, MAX_POINTS)); b.set(a); return b; }; this.t = g(this.t); this.v = g(this.v); }
    this.t[this.n] = t; this.v[this.n] = v; this.n++; this.lastT = t;
  }
}

export class TelemetryRun {
  readonly channels = new Map<string, { meta: ChannelMeta; s: Series }>();
  rejected = 0; version = 0;
  readonly runId: string; readonly engine: string; readonly startedAt: Date;
  constructor(runId: string, engine: string, startedAt = new Date()) { this.runId = runId; this.engine = engine; this.startedAt = startedAt; }
  ingest(samples: Sample[], label: (id: string) => string = (id) => id) {
    for (const x of samples) {
      if (!validateSample(x).ok || x.runId !== this.runId) { this.rejected++; continue; }
      let c = this.channels.get(x.channelId);
      if (!c) { c = { meta: { id: x.channelId, unit: x.unit, source: x.source, quality: x.quality, label: label(x.channelId) }, s: new Series() }; this.channels.set(x.channelId, c); }
      c.s.push(Number(BigInt(x.timeNs)) / 1e9, x.value);
    }
    this.version++;
  }
  get tMax() { let m = 0; for (const c of this.channels.values()) if (c.s.n) m = Math.max(m, c.s.t[c.s.n - 1]); return m; }
  get dropped() { let d = 0; for (const c of this.channels.values()) d += c.s.dropped; return d; }
}

const lowerBound = (a: Float64Array, n: number, x: number) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < x) lo = m + 1; else hi = m; } return lo; };

/** Aligned view for plotting. Channels of one run that share timestamps align directly; others are
 *  step-held (sample-and-hold of the last value), which is exact for digital/event channels. */
export function view(run: TelemetryRun, ids: string[], t0: number, t1: number, maxBuckets: number): { x: number[]; ys: (number | null)[][]; raw: number } {
  const cs = ids.map((id) => run.channels.get(id)).filter(Boolean) as { meta: ChannelMeta; s: Series }[];
  if (!cs.length) return { x: [], ys: [], raw: 0 };
  // union of timestamps within [t0, t1] (include one point before t0 for continuity)
  const xsSet: number[] = [];
  for (const c of cs) { const a = Math.max(0, lowerBound(c.s.t, c.s.n, t0) - 1), b = Math.min(c.s.n, lowerBound(c.s.t, c.s.n, t1) + 1); for (let i = a; i < b; i++) xsSet.push(c.s.t[i]); }
  xsSet.sort((p, q) => p - q);
  const xs: number[] = []; for (const x of xsSet) if (xs.length === 0 || x !== xs[xs.length - 1]) xs.push(x);
  const held = cs.map((c) => { const out: (number | null)[] = new Array(xs.length); let j = Math.max(0, lowerBound(c.s.t, c.s.n, xs[0] ?? 0) - 1);
    for (let i = 0; i < xs.length; i++) { while (j + 1 < c.s.n && c.s.t[j + 1] <= xs[i]) j++; out[i] = c.s.n && c.s.t[j] <= xs[i] ? c.s.v[j] : null; } return out; });
  if (xs.length <= maxBuckets * 2) return { x: xs, ys: held, raw: xs.length };
  // min/max envelope per bucket: preserves peaks; display-only
  const bx: number[] = [], bys: (number | null)[][] = held.map(() => []); const per = xs.length / maxBuckets;
  for (let b = 0; b < maxBuckets; b++) {
    const a = Math.floor(b * per), e = Math.min(xs.length, Math.floor((b + 1) * per)); if (a >= e) continue;
    bx.push(xs[a], xs[Math.min(e - 1, a + Math.max(1, (e - a) >> 1))]);
    held.forEach((ys, k) => { let mn = Infinity, mx = -Infinity; for (let i = a; i < e; i++) { const v = ys[i]; if (v != null) { if (v < mn) mn = v; if (v > mx) mx = v; } }
      bys[k].push(mn === Infinity ? null : mn, mx === -Infinity ? null : mx); });
  }
  return { x: bx, ys: bys, raw: xs.length };
}

export function provenance(src: Mode, quality: Sample['quality']): { label: string; kind: 'firmware' | 'hdl' | 'model' | 'replay' | 'mock' } {
  if (src === 'firmware') return { label: 'Firmware execution', kind: 'firmware' };
  if (src === 'hdl') return { label: 'HDL simulation', kind: 'hdl' };
  if (src === 'behavioral') return { label: quality === 'estimated' ? 'Numerical model · estimated' : 'Numerical model · set input', kind: 'model' };
  if (src === 'replay') return { label: 'Replay of recorded run', kind: 'replay' };
  return { label: 'MOCK — not a simulation result', kind: 'mock' };
}

/** CSV of RAW samples (not decimated) in [t0,t1], with provenance header. */
export function toCsv(run: TelemetryRun, ids: string[], t0: number, t1: number): string {
  const cs = ids.map((id) => run.channels.get(id)!).filter(Boolean);
  const head = ['# Lohit Embedded Studio 0.1.0-alpha — Created by AarushLohit', `# run: ${run.runId}`, `# engine: ${run.engine}`, '# clock: simulation time (s)',
    ...cs.map((c) => `# ${c.meta.id}: unit=${c.meta.unit} source=${c.meta.source} quality=${c.meta.quality} provenance="${provenance(c.meta.source, c.meta.quality).label}" dropped=${c.s.dropped}`),
    `# exported: ${new Date().toISOString()}`];
  const rows = ['channel,time_s,value,unit'];
  for (const c of cs) { const a = lowerBound(c.s.t, c.s.n, t0), b = lowerBound(c.s.t, c.s.n, t1 + 1e-15); for (let i = a; i < b; i++) rows.push(`${c.meta.id},${c.s.t[i].toPrecision(12)},${c.s.v[i]},${c.meta.unit}`); }
  return head.join('\n') + '\n' + rows.join('\n') + '\n';
}
