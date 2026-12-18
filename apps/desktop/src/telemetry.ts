// Telemetry store: raw samples preserved per channel with per-sample quality and raw logic state (contract 1.1, ADR 0008).
// Display decimation is separate (min/max envelope). Missing observations are gaps, never numbers. Created by AarushLohit.
import type { Sample, Mode } from '../../../packages/protocol/index.ts';
import { validateSample, MAX_EXACT_FLOAT_NS } from '../../../packages/protocol/index.ts';

export type Quality = Sample['quality'];
const QUALITY: readonly Quality[] = ['valid', 'estimated', 'missing', 'overrange'];
const MISSING = 2;
export type ChannelMeta = { id: string; unit: string; source: Mode; quality: Quality; label: string; counts: Record<Quality, number> };
export const MAX_POINTS = 2_000_000;
const SEQ_TRACK_MAX = 1 << 26;

class Series {
  tNs = new Float64Array(4096); t = new Float64Array(4096); v = new Float64Array(4096); q = new Uint8Array(4096);
  raw = new Map<number, string>(); n = 0; dropped = 0; outOfOrder = 0; lastNs = -Infinity;
  /** Sequence numbers seen on this channel (bitmap; seq above SEQ_TRACK_MAX is not tracked). */
  private seen = new Uint32Array(1024); maxSeq = -1; seenCount = 0; untracked = 0;
  readonly originNs: number; constructor(originNs = 0) { this.originNs = originNs; }
  /** 'new' | 'duplicate'. Tracks which sequence numbers arrived so duplicates are refused and gaps (maxSeq+1-seenCount) are known. */
  noteSeq(seq: number): 'new' | 'duplicate' {
    if (seq > SEQ_TRACK_MAX) { this.untracked++; return 'new'; }
    const w = seq >>> 5, bit = 1 << (seq & 31);
    if (w >= this.seen.length) { const b = new Uint32Array(Math.max(w + 1, this.seen.length * 2)); b.set(this.seen); this.seen = b; }
    if (this.seen[w] & bit) return 'duplicate';
    this.seen[w] |= bit; this.seenCount++; if (seq > this.maxSeq) this.maxSeq = seq; return 'new';
  }
  get missingSeq() { return this.maxSeq + 1 - this.seenCount; }
  push(tNs: number, v: number, q: number, raw: string | undefined): boolean {
    if (tNs < this.lastNs) { this.dropped++; this.outOfOrder++; return false; } // out-of-order: refuse, never reorder silently
    if (this.n === MAX_POINTS) { this.dropped++; return false; }
    if (this.n === this.t.length) {
      const len = Math.min(this.t.length * 2, MAX_POINTS);
      const g = <A extends Float64Array | Uint8Array>(a: A): A => { const b = new (a.constructor as new (n: number) => A)(len); b.set(a); return b; };
      this.tNs = g(this.tNs); this.t = g(this.t); this.v = g(this.v); this.q = g(this.q);
    }
    const i = this.n; this.tNs[i] = tNs; this.t[i] = (tNs - this.originNs) / 1e9; this.v[i] = v; /* t is run-relative seconds: adjacent ns stay distinct far from t=0 */ this.q[i] = q; if (raw !== undefined) this.raw.set(i, raw);
    this.n++; this.lastNs = tNs; return true;
  }
  missingAt(i: number) { return this.q[i] === MISSING; }
}
export type Channel = { meta: ChannelMeta; s: Series };

export class TelemetryRun {
  readonly channels = new Map<string, Channel>();
  /** rejected: failed validation, wrong run, or time not exactly representable. version: any data change. structure: channel set change. */
  rejected = 0; version = 0; structure = 0; duplicates = 0;
  /** Absolute simulation time (ns) of t = 0 on every time axis of this run: 0 unless the run starts late (then whole seconds, so plotted seconds keep ns resolution). */
  originNs: number | undefined;
  /** Sequence numbers missing on any channel (seen out of order and still absent). Not a rejection: the samples that did arrive are kept. */
  get seqGaps() { let g = 0; for (const c of this.channels.values()) g += c.s.missingSeq; return g; }
  dataQuality(): string[] {
    const q: string[] = [];
    if (this.duplicates) q.push(`${this.duplicates} duplicate sample(s) refused`);
    if (this.seqGaps) q.push(`${this.seqGaps} missing sequence number(s): samples were lost before reaching the viewer`);
    if (this.dropped) q.push(`${this.dropped} sample(s) dropped (out of order or over the limit)`);
    return q;
  }
  readonly runId: string; readonly engine: string; readonly startedAt: Date;
  constructor(runId: string, engine: string, startedAt = new Date()) { this.runId = runId; this.engine = engine; this.startedAt = startedAt; }
  ingest(samples: Sample[], label: (id: string) => string = (id) => id) {
    for (const x of samples) {
      if (x?.clock !== 'simulation' || !validateSample(x).ok || x.runId !== this.runId) { this.rejected++; continue; }
      const ns = BigInt(x.timeNs);
      if (ns > MAX_EXACT_FLOAT_NS) { this.rejected++; continue; } // would round in float64 (ADR 0008 §3)
      if (this.originNs === undefined) this.originNs = Number(ns) >= 1e12 ? Math.floor(Number(ns) / 1e9) * 1e9 : 0;
      let c = this.channels.get(x.channelId);
      if (!c) {
        c = { meta: { id: x.channelId, unit: x.unit, source: x.source, quality: x.quality, label: label(x.channelId), counts: { valid: 0, estimated: 0, missing: 0, overrange: 0 } }, s: new Series(this.originNs) };
        this.channels.set(x.channelId, c); this.structure++;
      }
      if (c.meta.source !== x.source || c.meta.unit !== x.unit) {
        this.rejected++;
        continue;
      }
      if (c.s.noteSeq(x.seq) === 'duplicate') { this.duplicates++; this.rejected++; continue; }
      const q = QUALITY.indexOf(x.quality);
      if (c.s.push(Number(ns), x.quality === 'missing' ? NaN : x.value, q, x.raw)) {
        c.meta.counts[x.quality]++;
        if (c.meta.quality === 'missing' && x.quality !== 'missing') c.meta.quality = x.quality; // representative quality = first non-missing
      }
    }
    this.version++;
  }
  get tMax() { let m = 0; for (const c of this.channels.values()) if (c.s.n) m = Math.max(m, c.s.t[c.s.n - 1]); return m; }
  get dropped() { let d = 0; for (const c of this.channels.values()) d += c.s.dropped; return d; }
}

export const lowerBound = (a: Float64Array, n: number, x: number) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < x) lo = m + 1; else hi = m; } return lo; };

// First index strictly after x. An epsilon can vanish at large times or admit a later sample.
export function upperBound(a: Float64Array, n: number, x: number): number {
  let lo = 0, hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Aligned view for plotting: exactly one y-series per requested id, in request order (absent channel → all null).
 *  Channels are step-held (sample-and-hold of the last value) on the union of timestamps; a missing sample holds a gap (null)
 *  until the next observation. Display-only: min/max envelope when there are more points than buckets. */
export function view(run: TelemetryRun, ids: string[], t0: number, t1: number, maxBuckets: number): { x: number[]; ys: (number | null)[][]; raw: number } {
  const cs = ids.map((id) => run.channels.get(id));
  const xsSet: number[] = [];
  for (const c of cs) { if (!c) continue; const a = Math.max(0, lowerBound(c.s.t, c.s.n, t0) - 1), b = Math.min(c.s.n, lowerBound(c.s.t, c.s.n, t1) + 1); for (let i = a; i < b; i++) xsSet.push(c.s.t[i]); }
  xsSet.sort((p, q) => p - q);
  const xs: number[] = []; for (const x of xsSet) if (xs.length === 0 || x !== xs[xs.length - 1]) xs.push(x);
  const held = cs.map((c) => {
    const out: (number | null)[] = new Array(xs.length).fill(null); if (!c || !c.s.n) return out;
    let j = Math.max(0, lowerBound(c.s.t, c.s.n, xs[0] ?? 0) - 1);
    for (let i = 0; i < xs.length; i++) { while (j + 1 < c.s.n && c.s.t[j + 1] <= xs[i]) j++; out[i] = c.s.t[j] <= xs[i] && !c.s.missingAt(j) ? c.s.v[j] : null; }
    return out;
  });
  if (xs.length <= maxBuckets * 2) return { x: xs, ys: held, raw: xs.length };
  // Select shared indices, never assign a bucket's extrema to synthetic times.
  // Preserve both sides of every gap, even when that exceeds the display budget.
  const keep = new Uint8Array(xs.length);
  keep[0] = keep[xs.length - 1] = 1;
  for (let b = 0; b < maxBuckets; b++) {
    const start = Math.floor(b * xs.length / maxBuckets);
    const end = Math.floor((b + 1) * xs.length / maxBuckets);
    for (const ys of held) {
      let min = -1, max = -1;
      for (let i = start; i < end; i++) {
        const v = ys[i];
        if (i && (v === null) !== (ys[i - 1] === null)) keep[i - 1] = keep[i] = 1;
        if (v === null) continue;
        if (min < 0 || v < ys[min]!) min = i;
        if (max < 0 || v > ys[max]!) max = i;
      }
      if (min >= 0) keep[min] = keep[max] = 1;
    }
  }
  const selected = (_: unknown, i: number) => !!keep[i];
  return { x: xs.filter(selected), ys: held.map(ys => ys.filter(selected)), raw: xs.length };
}

/** Statistics over RAW samples in [t0, t1]; missing observations are excluded and counted. */
export function stats(run: TelemetryRun, id: string, t0: number, t1: number) {
  const c = run.channels.get(id); if (!c) return null; const a = lowerBound(c.s.t, c.s.n, t0), b = upperBound(c.s.t, c.s.n, t1);
  let n = 0, missing = 0, mn = Infinity, mx = -Infinity, s = 0, s2 = 0;
  for (let i = a; i < b; i++) { if (c.s.missingAt(i)) { missing++; continue; } const v = c.s.v[i]; n++; if (v < mn) mn = v; if (v > mx) mx = v; s += v; s2 += v * v; }
  if (n === 0 && missing === 0) return null;
  return n ? { n, missing, min: mn, max: mx, mean: s / n, rms: Math.sqrt(s2 / n) } : { n, missing, min: null, max: null, mean: null, rms: null };
}

/** Held observation at time t: value is null when missing; raw logic state kept for display. */
export function valueAt(run: TelemetryRun, id: string, t: number): { v: number | null; quality: Quality; raw?: string } | null {
  const c = run.channels.get(id); if (!c || !c.s.n) return null; const i = upperBound(c.s.t, c.s.n, t) - 1; if (i < 0) return null;
  return { v: c.s.missingAt(i) ? null : c.s.v[i], quality: QUALITY[c.s.q[i]], raw: c.s.raw.get(i) };
}

export function provenance(src: Mode, quality: Quality): { label: string; kind: 'firmware' | 'hdl' | 'model' | 'replay' | 'mock' } {
  if (src === 'firmware') return { label: 'Firmware execution', kind: 'firmware' };
  if (src === 'hdl') return { label: 'HDL simulation', kind: 'hdl' };
  if (src === 'behavioral') return { label: quality === 'estimated' ? 'Numerical model · estimated' : 'Numerical model · set input', kind: 'model' };
  if (src === 'replay') return { label: 'Replay of recorded run', kind: 'replay' };
  return { label: 'MOCK — not a simulation result', kind: 'mock' };
}

const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
/** CSV of RAW samples (not decimated) in [t0,t1], with provenance header; per-row exact ns time, quality and raw state. */
export function toCsv(run: TelemetryRun, ids: string[], t0: number, t1: number): string {
  const cs = ids.map((id) => run.channels.get(id)).filter(Boolean) as Channel[];
  const head = ['# Lohit Embedded Studio 0.1.0-alpha — Created by AarushLohit', '# telemetry contract 1.1', `# run: ${run.runId}`, `# engine: ${run.engine}`,
    '# clock: simulation time; time_ns is exact, time_s is derived', '# quality=missing rows have an empty value: the observation was unknown (e.g. HDL U/X/Z), not zero',
    ...cs.map((c) => `# ${c.meta.id}: unit=${c.meta.unit} source=${c.meta.source} provenance="${provenance(c.meta.source, c.meta.quality).label}" valid=${c.meta.counts.valid} estimated=${c.meta.counts.estimated} missing=${c.meta.counts.missing} overrange=${c.meta.counts.overrange} dropped=${c.s.dropped}`),
    `# exported: ${new Date().toISOString()}`];
  const rows = ['channel,time_ns,time_s,value,unit,quality,raw'];
  for (const c of cs) {
    const a = lowerBound(c.s.t, c.s.n, t0), b = upperBound(c.s.t, c.s.n, t1);
    for (let i = a; i < b; i++) rows.push([c.meta.id, String(c.s.tNs[i]), (c.s.tNs[i] / 1e9).toExponential(11), c.s.missingAt(i) ? '' : String(c.s.v[i]), c.meta.unit, QUALITY[c.s.q[i]], c.s.raw.get(i) ?? ''].map(csvCell).join(','));
  }
  return head.join('\n') + '\n' + rows.join('\n') + '\n';
}
