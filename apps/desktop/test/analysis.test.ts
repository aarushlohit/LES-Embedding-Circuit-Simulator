// Graph Studio analysis (histogram, FFT) verified against independent references. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/analysis.ts';
import * as T from '../src/telemetry.ts';
import type { Sample } from '../../../packages/protocol/index.ts';

const s = (channelId: string, seq: number, timeNs: string, value: number, quality: Sample['quality'] = 'valid'): Sample =>
  ({ runId: 'r1', channelId, seq, timeNs, clock: 'simulation', value, unit: 'V', quality, source: 'behavioral' } as Sample);

// Independent O(N^2) DFT (direct summation; shares no code with the FFT under test).
function dft(x: number[]): { re: number[]; im: number[] } {
  const N = x.length, re: number[] = [], im: number[] = [];
  for (let k = 0; k < N; k++) {
    let r = 0, i = 0;
    for (let n = 0; n < N; n++) { const a = (-2 * Math.PI * k * n) / N; r += x[n] * Math.cos(a); i += x[n] * Math.sin(a); }
    re.push(r); im.push(i);
  }
  return { re, im };
}
// Deterministic pseudo-random sequence (LCG) so failures are reproducible.
function lcg(seed: number) { let x = seed >>> 0; return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 2 ** 32 - 0.5; }; }
const uniformNs = (n: number, dtNs: number) => Array.from({ length: n }, (_, i) => i * dtNs);

test('fft matches an independent direct DFT (random complex-free input, N=128)', () => {
  const r = lcg(7), N = 128, x = Array.from({ length: N }, r);
  const re = Float64Array.from(x), im = new Float64Array(N);
  A.fft(re, im);
  const ref = dft(x);
  let maxErr = 0; for (let k = 0; k < N; k++) maxErr = Math.max(maxErr, Math.abs(re[k] - ref.re[k]), Math.abs(im[k] - ref.im[k]));
  assert.ok(maxErr < 1e-9, `max |FFT-DFT| = ${maxErr}`);
});

test('fft refuses a length that is not a power of two', () => {
  assert.throws(() => A.fft(new Float64Array(12), new Float64Array(12)), /power of two/);
});

test('Parseval holds within 1e-9 relative, both on the raw fft and on the one-sided spectrum', () => {
  const r = lcg(42), N = 256, x = Array.from({ length: N }, r);
  const re = Float64Array.from(x), im = new Float64Array(N); A.fft(re, im);
  const et = x.reduce((a, v) => a + v * v, 0);
  let ef = 0; for (let k = 0; k < N; k++) ef += re[k] * re[k] + im[k] * im[k]; ef /= N;
  assert.ok(Math.abs(ef - et) / et < 1e-9, `fft parseval rel err ${Math.abs(ef - et) / et}`);
  const sp = A.spectrum(uniformNs(N, 1000), x, { window: 'rect' });
  assert.ok(sp.ok);
  if (!sp.ok) return;
  const M = sp.m; let e1 = 0;
  for (let k = 0; k < sp.mag.length; k++) e1 += (k === 0 || k === M / 2 ? 1 : 2) * sp.mag[k] ** 2;
  e1 /= M;
  assert.ok(Math.abs(e1 - et) / et < 1e-9, `one-sided parseval rel err ${Math.abs(e1 - et) / et}`);
});

test('spectrum: bin-centred sinusoid lands in the expected bin with the expected amplitude and Hz axis', () => {
  const N = 64, dtNs = 1_000_000, A0 = 2.5, k0 = 5; // fs = 1000 Hz, f = 5 * 1000/64 Hz
  const x = Array.from({ length: N }, (_, n) => A0 * Math.sin((2 * Math.PI * k0 * n) / N));
  const sp = A.spectrum(uniformNs(N, dtNs), x, { window: 'rect' });
  assert.ok(sp.ok); if (!sp.ok) return;
  assert.equal(sp.n, 64); assert.equal(sp.m, 64); assert.equal(sp.dtNs, dtNs); assert.equal(sp.fs, 1000);
  assert.equal(sp.freq.length, N / 2 + 1);
  assert.equal(sp.freq[k0], (k0 * 1000) / 64);
  assert.equal(sp.freq[N / 2], 500);
  assert.ok(Math.abs(sp.amp[k0] - A0) < 1e-9, `amp ${sp.amp[k0]}`);
  assert.ok(Math.abs(sp.mag[k0] - (A0 * N) / 2) < 1e-9, `|X| ${sp.mag[k0]}`);
  for (let k = 0; k < sp.amp.length; k++) if (k !== k0) assert.ok(sp.amp[k] < 1e-9, `leak at ${k}: ${sp.amp[k]}`);
  const peak = sp.amp.indexOf(Math.max(...sp.amp)); assert.equal(peak, k0);
});

test('spectrum: zero-padding and Hann window match an independent windowed, padded DFT', () => {
  const N = 50, dtNs = 250_000, r = lcg(3); // fs = 4000 Hz, padded to 64
  const x = Array.from({ length: N }, (_, n) => Math.cos(2 * Math.PI * 300 * n * dtNs * 1e-9) + 0.3 * r());
  const sp = A.spectrum(uniformNs(N, dtNs), x, { window: 'hann' });
  assert.ok(sp.ok); if (!sp.ok) return;
  assert.equal(sp.n, 50); assert.equal(sp.m, 64); assert.equal(sp.fs, 4000);
  const w = Array.from({ length: N }, (_, n) => 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / (N - 1)));
  const padded = [...x.map((v, n) => v * w[n]), ...new Array(64 - N).fill(0)];
  const ref = dft(padded);
  let maxErr = 0, maxMag = 0;
  for (let k = 0; k <= 32; k++) { const m = Math.hypot(ref.re[k], ref.im[k]); maxMag = Math.max(maxMag, m); maxErr = Math.max(maxErr, Math.abs(sp.mag[k] - m)); }
  assert.ok(maxErr / maxMag < 1e-9, `rel err ${maxErr / maxMag}`);
  assert.equal(sp.freq[1], 4000 / 64);
  const wsum = w.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sp.windowSum - wsum) < 1e-12);
  assert.ok(Math.abs(sp.amp[3] - (2 * sp.mag[3]) / wsum) < 1e-12, 'amplitude scaling uses the window coherent gain');
});

test('spectrum refuses non-uniform timestamps (no resampling)', () => {
  const sp = A.spectrum([0, 1000, 2000, 3500, 4500], [1, 2, 3, 4, 5], { window: 'rect' });
  assert.equal(sp.ok, false);
  if (!sp.ok) assert.match(sp.reason, /non-uniform/i);
});

test('spectrum refuses records containing missing observations (no gap filling) and too-short or zero-interval records', () => {
  const m = A.spectrum(uniformNs(8, 10), [1, 2, null, 4, 5, 6, 7, 8], { window: 'rect' });
  assert.equal(m.ok, false); if (!m.ok) assert.match(m.reason, /missing/i);
  const short = A.spectrum([0], [1], { window: 'rect' });
  assert.equal(short.ok, false);
  const dup = A.spectrum([0, 0, 0, 0], [1, 2, 3, 4], { window: 'rect' });
  assert.equal(dup.ok, false);
});

test('histogram: equal-width edges, last bin closed, missing excluded and counted', () => {
  const h = A.histogram([0, 1, 2, 3, 4, null, null, 1.5], 4);
  assert.deepEqual(h.edges, [0, 1, 2, 3, 4]);
  assert.deepEqual(h.counts, [1, 2, 1, 2]);
  assert.equal(h.n, 6); assert.equal(h.missing, 2);
  assert.equal(h.counts.reduce((a, b) => a + b, 0), h.n);
});

test('histogram: constant data gives one degenerate bin, all-missing gives no bins', () => {
  const c = A.histogram([3, 3, 3], 10);
  assert.deepEqual(c.edges, [3, 3]); assert.deepEqual(c.counts, [3]); assert.equal(c.n, 3);
  const e = A.histogram([null, null], 10);
  assert.deepEqual(e.counts, []); assert.equal(e.n, 0); assert.equal(e.missing, 2);
  assert.throws(() => A.histogram([1, 2], 0));
});

test('rawRange reads raw (undecimated) samples in range with missing as null, feeding histogram/spectrum', () => {
  const run = new T.TelemetryRun('r1', 'test');
  run.ingest([s('v', 0, '0', 1), s('v', 1, '10', 5, 'missing'), s('v', 2, '20', 3), s('v', 3, '30', 4), s('v', 4, '40', 9)]);
  const r = A.rawRange(run, 'v', 0, 3e-8);
  assert.ok(r);
  assert.deepEqual(r!.tNs, [0, 10, 20, 30]);
  assert.deepEqual(r!.v, [1, null, 3, 4]);
  const h = A.histogram(r!.v, 3);
  assert.equal(h.n, 3); assert.equal(h.missing, 1);
  const sp = A.spectrum(r!.tNs, r!.v, { window: 'rect' });
  assert.equal(sp.ok, false, 'a gap inside the range must refuse the FFT');
  assert.equal(A.rawRange(run, 'nope', 0, 1), null);
});

test('panel config persists through storage and rejects malformed or throwing storage', () => {
  const mem = new Map<string, string>();
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } };
  const cfg = { view: 'scatter' as const, channel: 'motor.rpm', channelY: 'motor.current', bins: 32, window: 'hann' as const, removeMean: true, logY: true };
  assert.equal(A.saveConfig(store, 'Motor speed', cfg), true);
  assert.deepEqual(A.loadConfig(store, 'Motor speed'), cfg);
  mem.set(A.configKey('bad'), '{"view":"pie","bins":-3}');
  assert.deepEqual(A.loadConfig(store, 'bad'), A.DEFAULT_CONFIG);
  mem.set(A.configKey('legacy'), '{"view":"fft","channel":null,"bins":32,"window":"hann","removeMean":false}'); // saved before scatter/log existed
  assert.equal(A.loadConfig(store, 'legacy').view, 'fft'); assert.equal(A.loadConfig(store, 'legacy').logY, false);
  mem.set(A.configKey('junk'), 'not json');
  assert.deepEqual(A.loadConfig(store, 'junk'), A.DEFAULT_CONFIG);
  const boom = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
  assert.deepEqual(A.loadConfig(boom, 'x'), A.DEFAULT_CONFIG);
  assert.equal(A.saveConfig(boom, 'x', cfg), false);
  assert.deepEqual(A.loadConfig(null, 'x'), A.DEFAULT_CONFIG);
});
