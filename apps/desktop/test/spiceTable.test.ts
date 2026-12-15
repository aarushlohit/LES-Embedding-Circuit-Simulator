// T07 desktop path: the RC table conversion must refuse unrepresentable times and malformed tables. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spiceTableToSamples } from '../src/sources/spiceTable.ts';

const table = (times: number[]) => 'time v(c) i(Vs)\n' + times.map((t, i) => `${t} ${i * 0.1} ${-0.001}`).join('\n');
test('1 ps time constant: collapsing timestamps are refused with a diagnostic', () => {
  assert.throws(() => spiceTableToSamples(table([0, 5e-17, 1e-16, 2e-12]), 'r'), /1 ns resolution/);
});
test('sub-ns shifts beyond 0.1% of the step are refused', () => {
  assert.throws(() => spiceTableToSamples(table([0, 5e-9, 1.05e-8, 1.5e-8]), 'r'), /rounding to 1 ns/);
});
test('representable table converts with exact ns and keeps all rows', () => {
  const r = spiceTableToSamples(table([0, 5e-8, 1e-7, 2e-7]), 'r');
  assert.deepEqual(r.samples.filter((s) => s.channelId === 'spice.v_c').map((s) => s.timeNs), ['0', '50', '100', '200']);
  assert.equal(r.samples.length, 8);
});
test('malformed tables are rejected', () => {
  assert.throws(() => spiceTableToSamples('time v(c)\n0 1 2', 'r'), /malformed/);
  assert.throws(() => spiceTableToSamples('foo bar\n0 1', 'r'), /unexpected ngspice header/);
  assert.throws(() => spiceTableToSamples('time v(c)\n0 NaN', 'r'), /malformed/);
  assert.throws(() => spiceTableToSamples('time v(c)\n1e-3 1\n0 1', 'r'), /strictly increasing/);
});
