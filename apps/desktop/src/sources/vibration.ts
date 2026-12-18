// Exp 13 (vibration RMS) / Exp 15 (vibration alarm): seeded SYNTHETIC ADC stream processed by the real packages/dsp code.
// Pure module (no React). The input is generated, not measured: samples carry source 'behavioral' and every run is
// labelled SYNTHETIC_LABEL. Created by AarushLohit.
import { normalize, centeredRms, AlarmLatch, WINDOW, ADC_FULL } from '../../../../packages/dsp/index.ts';
import type { Sample } from '../../../../packages/protocol/index.ts';

export const SAMPLE_RATE_HZ = 100; // nominal manual rate
export const DT_NS = 1_000_000_000 / SAMPLE_RATE_HZ; // 10 ms
export const WINDOW_MS = (WINDOW * 1000) / SAMPLE_RATE_HZ; // 320 ms of signal per window
export const SYNTHETIC_LABEL = 'synthetic input (seeded), not a sensor measurement';
/** The manual's Exp 15 logistic score formula is not in the repository, so the score is the window RMS itself. */
export const SCORE_LABEL = 'score = window RMS (the manual\'s logistic formula is not available in the repo; not the logistic model)';

export type Shape = 'sine' | 'square';
/** amplitude and noise are fractions of ADC half-scale (normalized units); offset is mid-scale. */
export type VibConfig = { seed: number; amplitude: number; noise: number; freqHz: number; shape: Shape };
export const DEFAULT_CONFIG: VibConfig = { seed: 1, amplitude: 0.5, noise: 0.05, freqHz: 5, shape: 'sine' };

export type Window = { index: number; raw: number[]; rms: number; score: number; streak: number; alarm: boolean; samples: Sample[] };

/** mulberry32: small deterministic 32-bit PRNG (same seed -> same stream on every platform). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function check(c: VibConfig): VibConfig {
  if (!Number.isInteger(c.seed)) throw new RangeError('seed must be an integer');
  if (!(c.amplitude >= 0 && c.amplitude <= 1)) throw new RangeError('amplitude must be in [0, 1] of half-scale');
  if (!(c.noise >= 0 && c.noise <= 1)) throw new RangeError('noise must be in [0, 1] of half-scale');
  if (!(c.freqHz > 0 && c.freqHz < SAMPLE_RATE_HZ / 2)) throw new RangeError(`frequency must be in (0, ${SAMPLE_RATE_HZ / 2}) Hz (Nyquist)`);
  if (c.shape !== 'sine' && c.shape !== 'square') throw new RangeError('shape must be sine|square');
  return { ...c };
}

export const engineLabel = (c: VibConfig) =>
  `Exp 13/15 pipeline · packages/dsp normalize + centeredRms, ${WINDOW}-sample non-overlapping blocks @ ${SAMPLE_RATE_HZ} Hz · ${SYNTHETIC_LABEL} · seed ${c.seed} · ${SCORE_LABEL}`;

export class VibrationSim {
  readonly runId: string; readonly engine: string;
  private cfg: VibConfig; private rnd: () => number; private n = 0; private seqs = new Map<string, number>(); private win = 0;
  private latch = new AlarmLatch(0.8, 3);
  constructor(runId: string, config: VibConfig) {
    this.runId = runId; this.cfg = check(config); this.rnd = mulberry32(this.cfg.seed);
    this.engine = engineLabel(this.cfg);
  }
  get latched() { return this.latch.latched; }
  get streak() { return this.latch.streak; }
  get config(): VibConfig { return { ...this.cfg }; }
  /** Changes waveform parameters for later samples; the PRNG stream, time base and latch continue. Seed is fixed per run. */
  setConfig(c: VibConfig) { this.cfg = check({ ...c, seed: this.cfg.seed }); }
  ack() { this.latch.ack(); }

  private gauss(): number { // Box–Muller, always consumes two draws
    const u = 1 - this.rnd(), v = this.rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  private nextSeq(ch: string): number { const n = this.seqs.get(ch) ?? 0; this.seqs.set(ch, n + 1); return n; }
  private sample(channelId: string, i: number, value: number, unit: string, quality: Sample['quality'] = 'valid'): Sample {
    return { runId: this.runId, channelId, seq: this.nextSeq(channelId), timeNs: String(i * DT_NS), clock: 'simulation', value, unit, quality, source: 'behavioral' };
  }

  /** Generates one 32-sample window and runs it through the real DSP + alarm latch. */
  step(): Window {
    const half = ADC_FULL / 2, { amplitude, noise, freqHz, shape } = this.cfg, i0 = this.n;
    const raw: number[] = [], over: boolean[] = [];
    for (let k = 0; k < WINDOW; k++) {
      const t = (i0 + k) / SAMPLE_RATE_HZ, ph = freqHz * t;
      const w = shape === 'sine' ? Math.sin(2 * Math.PI * ph) : (ph - Math.floor(ph) < 0.5 ? 1 : -1);
      const v = half + amplitude * half * w + noise * half * this.gauss();
      over.push(v < -0.5 || v > ADC_FULL + 0.5);
      raw.push(Math.min(ADC_FULL, Math.max(0, Math.round(v))));
    }
    this.n += WINDOW;
    const norm = normalize(raw), rms = centeredRms(norm), score = rms;
    const alarm = this.latch.push(score), streak = this.latch.streak, iEnd = i0 + WINDOW - 1;
    const samples: Sample[] = [];
    raw.forEach((r, k) => samples.push(this.sample('vib.adc', i0 + k, r, 'count', over[k] ? 'overrange' : 'valid')));
    norm.forEach((x, k) => samples.push(this.sample('vib.norm', i0 + k, x, 'norm', over[k] ? 'overrange' : 'valid')));
    samples.push(this.sample('vib.rms', iEnd, rms, 'norm'), this.sample('vib.score', iEnd, score, 'score'),
      this.sample('vib.streak', iEnd, streak, 'windows'), this.sample('vib.alarm', iEnd, alarm ? 1 : 0, 'state'));
    return { index: this.win++, raw, rms, score, streak, alarm, samples };
  }
}
