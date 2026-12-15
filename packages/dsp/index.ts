// Exp 13 / Exp 15 signal preprocessing. Created by AarushLohit.
// ASSUMPTIONS pending faculty confirmation against the 25CS211 manual (not available in repo):
//  - 12-bit ADC, normalization x = raw/4095*2 - 1, mapping [0,4095] -> [-1,1].
//  - "mean-centered RMS" = sqrt(mean((x - mean(x))^2)) (population, N divisor).
//  - Windows are NON-overlapping blocks of 32 (the manual's acquisition loop), despite "sliding" wording.
export const WINDOW = 32;
export const ADC_FULL = 4095;

export function normalize(raw: readonly number[]): number[] {
  return raw.map((r) => {
    if (!Number.isInteger(r) || r < 0 || r > ADC_FULL) throw new RangeError(`ADC value out of range: ${r}`);
    return (r / ADC_FULL) * 2 - 1;
  });
}
export function mean(x: readonly number[]): number {
  if (x.length === 0) throw new RangeError('empty window');
  // Kahan summation: deterministic and accurate for long windows
  let s = 0, c = 0; for (const v of x) { const y = v - c; const t = s + y; c = t - s - y; s = t; } return s / x.length;
}
export function centeredRms(x: readonly number[]): number { const m = mean(x); return Math.sqrt(mean(x.map((v) => (v - m) ** 2))); }
export function peakAbs(x: readonly number[]): number { return x.reduce((a, v) => Math.max(a, Math.abs(v)), 0); }

/** Non-overlapping blocks; a trailing partial block is reported, not silently padded. */
export function blocks(raw: readonly number[], n = WINDOW): { windows: number[][]; leftover: number } {
  const windows: number[][] = []; let i = 0;
  for (; i + n <= raw.length; i += n) windows.push(raw.slice(i, i + n) as number[]);
  return { windows, leftover: raw.length - i };
}

/** Measured sample intervals (ns) from simulation timestamps; nominal 100 Hz = 10 ms. */
export function intervalStats(timesNs: readonly bigint[]) {
  const d = timesNs.slice(1).map((t, i) => Number(t - timesNs[i]));
  if (!d.length) return { meanNs: NaN, minNs: NaN, maxNs: NaN, jitterNs: NaN };
  const m = mean(d); return { meanNs: m, minNs: Math.min(...d), maxNs: Math.max(...d), jitterNs: Math.max(...d) - Math.min(...d) };
}

/** Exp 15 alarm: score >= threshold for `need` consecutive windows latches until ACK. */
export class AlarmLatch {
  streak = 0; latched = false;
  readonly threshold: number; readonly need: number;
  constructor(threshold = 0.8, need = 3) { this.threshold = threshold; this.need = need; }
  /** returns latched state after this frame */
  push(score: number): boolean {
    if (!Number.isFinite(score)) throw new RangeError('non-finite score');
    this.streak = score >= this.threshold ? this.streak + 1 : 0;
    if (this.streak >= this.need) this.latched = true;
    return this.latched;
  }
  ack(): void { this.latched = false; this.streak = 0; }
}
