// Exp 13 / Exp 15 in-app pipeline: seeded synthetic ADC stream -> real packages/dsp code. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VibrationSim, SYNTHETIC_LABEL, SCORE_LABEL, DEFAULT_CONFIG, type VibConfig } from '../src/sources/vibration.ts';
import { normalize, centeredRms, WINDOW } from '../../../packages/dsp/index.ts';
import { validateSample } from '../../../packages/protocol/index.ts';

const cfg = (o: Partial<VibConfig> = {}): VibConfig => ({ ...DEFAULT_CONFIG, ...o });
const runN = (sim: VibrationSim, n: number) => Array.from({ length: n }, () => sim.step());

test('same seed and config produce an identical stream; a different seed differs', () => {
  const a = runN(new VibrationSim('r1', cfg({ seed: 7 })), 5), b = runN(new VibrationSim('r1', cfg({ seed: 7 })), 5);
  assert.deepEqual(a, b);
  const c = runN(new VibrationSim('r1', cfg({ seed: 8 })), 5);
  assert.notDeepEqual(a.map((w) => w.raw), c.map((w) => w.raw));
});

test('windows are 32 non-overlapping samples at 100 Hz (10 ms) and RMS equals dsp centeredRms(normalize(block)) exactly', () => {
  const sim = new VibrationSim('r1', cfg({ seed: 3, noise: 0.1 }));
  const ws = runN(sim, 4);
  ws.forEach((w, k) => {
    assert.equal(w.raw.length, WINDOW);
    assert.equal(w.index, k);
    assert.equal(w.rms, centeredRms(normalize(w.raw)));
    const adc = w.samples.filter((s) => s.channelId === 'vib.adc');
    assert.deepEqual(adc.map((s) => s.value), w.raw);
    assert.deepEqual(adc.map((s) => s.timeNs), w.raw.map((_, i) => String((k * WINDOW + i) * 10_000_000)));
    const norm = w.samples.filter((s) => s.channelId === 'vib.norm').map((s) => s.value);
    assert.deepEqual(norm, normalize(w.raw));
    const rms = w.samples.filter((s) => s.channelId === 'vib.rms');
    assert.equal(rms.length, 1); assert.equal(rms[0].value, w.rms);
  });
});

test('score is the RMS (documented substitute) and the latch fires on the 3rd consecutive window >= 0.80; ACK resets', () => {
  // full-scale square wave: normalized +-1 -> centered RMS 1.0 every window
  const sim = new VibrationSim('r1', cfg({ seed: 1, amplitude: 1, noise: 0, shape: 'square', freqHz: 12.5 }));
  const w = runN(sim, 4);
  assert.ok(w.every((x) => x.score === x.rms && x.score >= 0.8));
  assert.deepEqual(w.map((x) => x.streak), [1, 2, 3, 4]);
  assert.deepEqual(w.map((x) => x.alarm), [false, false, true, true]);
  sim.ack();
  assert.equal(sim.latched, false); assert.equal(sim.streak, 0);
  const after = runN(sim, 3);
  assert.deepEqual(after.map((x) => x.alarm), [false, false, true]);
  // below threshold: streak breaks, latch stays latched until ACK
  sim.setConfig(cfg({ seed: 1, amplitude: 0.1, noise: 0, shape: 'sine' }));
  const low = sim.step();
  assert.ok(low.score < 0.8); assert.equal(low.streak, 0); assert.equal(low.alarm, true);
});

test('every emitted sample passes validateSample, is behavioral (synthetic) and computed values are valid', () => {
  const sim = new VibrationSim('vib-run.1', cfg({ seed: 42, amplitude: 1, noise: 0.5 })); // clipping exercised
  const all = runN(sim, 6).flatMap((w) => w.samples);
  for (const s of all) {
    const v = validateSample(s); assert.ok(v.ok, JSON.stringify(v));
    assert.equal(s.source, 'behavioral'); assert.equal(s.clock, 'simulation'); assert.equal(s.runId, 'vib-run.1');
  }
  for (const id of ['vib.rms', 'vib.score', 'vib.streak', 'vib.alarm']) assert.ok(all.filter((s) => s.channelId === id).every((s) => s.quality === 'valid'), id);
  assert.ok(all.some((s) => s.channelId === 'vib.adc' && s.quality === 'overrange'), 'clipped ADC codes are flagged overrange');
  // seq is contiguous per (run, channel) (IV-04: the viewer detects duplicates and gaps per channel)
  for (const ch of new Set(all.map((s) => s.channelId))) { const q = all.filter((s) => s.channelId === ch).map((s) => s.seq); assert.deepEqual(q, q.map((_, i) => i), ch); }
});

test('provenance labels say synthetic input and that score is RMS, not the manual logistic model', () => {
  assert.match(SYNTHETIC_LABEL, /synthetic input \(seeded\), not a sensor measurement/);
  assert.match(SCORE_LABEL, /RMS/); assert.match(SCORE_LABEL, /not.*logistic/i);
  const sim = new VibrationSim('r1', cfg({ seed: 9 }));
  assert.match(sim.engine, /synthetic input \(seeded\), not a sensor measurement/);
  assert.match(sim.engine, /seed 9/);
});

test('config is validated: frequency above Nyquist (50 Hz) and bad amplitude are refused', () => {
  assert.throws(() => new VibrationSim('r1', cfg({ freqHz: 60 })), /Nyquist/);
  assert.throws(() => new VibrationSim('r1', cfg({ amplitude: 2 })), /amplitude/);
});
