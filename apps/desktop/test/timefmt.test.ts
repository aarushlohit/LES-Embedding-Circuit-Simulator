import test from 'node:test';
import assert from 'node:assert/strict';
import { timeTicks } from '../src/timefmt.ts';

test('time ticks choose a unit from the spacing, so nanosecond runs are not all "0"', () => {
  assert.deepEqual(timeTicks([0, 20e-9, 40e-9]), ['0 ns', '20 ns', '40 ns']);
  assert.deepEqual(timeTicks([0, 0.5e-6, 1e-6]), ['0.0 µs', '0.5 µs', '1.0 µs']);
  assert.deepEqual(timeTicks([0, 2e-6, 4e-6]), ['0 µs', '2 µs', '4 µs']);
  assert.deepEqual(timeTicks([0, 0.2, 0.4]), ['0.0 s', '0.2 s', '0.4 s']);
  assert.deepEqual(timeTicks([0, 0.02, 0.04]), ['0 ms', '20 ms', '40 ms']);
  assert.deepEqual(timeTicks([1, 1.5, 2]), ['1.0 s', '1.5 s', '2.0 s']);
  assert.deepEqual(timeTicks([0, 2, 4]), ['0 s', '2 s', '4 s']);
  const ticks = timeTicks([0, 1e-7, 2e-7, 3e-7]); assert.equal(new Set(ticks).size, 4, 'distinct ticks');
});
