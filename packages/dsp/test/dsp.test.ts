import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize, centeredRms, mean, blocks, AlarmLatch, intervalStats } from '../index.ts';

test('normalize endpoints and rejects out-of-range ADC', () => {
  assert.deepEqual(normalize([0, 4095]), [-1, 1]);
  assert.throws(() => normalize([4096])); assert.throws(() => normalize([-1])); assert.throws(() => normalize([1.5]));
});
test('centered RMS analytic cases', () => {
  assert.equal(centeredRms([0.3, 0.3, 0.3]), 0);                       // DC removed
  assert.ok(Math.abs(centeredRms([1, -1, 1, -1]) - 1) < 1e-15);         // square wave
  const n = 3200, sine = Array.from({ length: n }, (_, k) => 0.5 + 0.4 * Math.sin((2 * Math.PI * k) / 32));
  assert.ok(Math.abs(centeredRms(sine) - 0.4 / Math.SQRT2) < 1e-12);   // A/sqrt(2), offset removed
});
test('non-overlapping blocks report leftovers instead of padding', () => {
  const b = blocks(Array.from({ length: 70 }, (_, i) => i));
  assert.equal(b.windows.length, 2); assert.equal(b.leftover, 6); assert.equal(b.windows[1][0], 32);
  assert.throws(() => mean([]));
});
test('interval stats on 100 Hz timestamps with jitter', () => {
  const s = intervalStats([0n, 10_000_000n, 20_000_100n, 30_000_000n]);
  assert.equal(s.minNs, 9_999_900); assert.equal(s.maxNs, 10_000_100); assert.equal(s.jitterNs, 200);
});
test('alarm latches on 3rd consecutive >=0.80 window, holds, ACK resets', () => {
  const a = new AlarmLatch(); const seq = [0.5, 0.9, 0.79, 0.8, 0.85, 0.95, 0.1, 0.2];
  const out = seq.map((s) => a.push(s));
  assert.deepEqual(out, [false, false, false, false, false, true, true, true]); // 0.80 counts (>=)
  a.ack(); assert.equal(a.latched, false); assert.equal(a.push(0.9), false);
  assert.throws(() => a.push(NaN));
});
