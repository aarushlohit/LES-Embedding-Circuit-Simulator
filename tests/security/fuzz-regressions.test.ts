// Named regressions for defects found by the security fuzzers (tests/security/*-fuzz.test.ts). Failing inputs before the fix are
// recorded in docs/review/evidence/red/SEC-fuzz-before-fix.txt. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseVcd, vcdToTelemetry, VcdError } from '../../engines/vhdl/vcd.ts';
import { spiceTableToSamples } from '../../apps/desktop/src/sources/spiceTable.ts';
import { TimeResolutionError } from '../../engines/analog/timebase.ts';
import { validateSample } from '../../packages/protocol/index.ts';

const vcd = (ts: string, t: string) => `$timescale ${ts} $end\n$scope module tb $end\n$var reg 1 ! s $end\n$upscope $end\n$enddefinitions $end\n#${t}\n1!\n`;

test('SEC-01 VCD: times beyond 2^53 ns are refused with a VcdError instead of emitting contract-invalid or unplottable samples', () => {
  // before the fix: #9999999999999999999 at 1 s → timeNs with 28 digits (validateSample fails); #9007199254740993 at 1 ns → silently dropped by TelemetryRun
  for (const [ts, t] of [['1 s', '9999999999999999999'], ['1 s', '9007199254740993'], ['1 ns', '9007199254740993'], ['100 us', '214748365500']])
    assert.throws(() => vcdToTelemetry(parseVcd(vcd(ts, t)), 'r'), (e: unknown) => e instanceof VcdError && /2\^53/.test((e as Error).message), `${ts} #${t}`);
  const ok = vcdToTelemetry(parseVcd(vcd('1 ns', '9007199254740992')), 'r').samples; // exactly 2^53 ns is still exact
  assert.equal(ok[0].timeNs, '9007199254740992'); assert.equal(validateSample(ok[0]).ok, true);
});

test('SEC-02 SPICE: times beyond 2^53 ns (incl. float overflow to Infinity) are refused with TimeResolutionError, not RangeError or invalid samples', () => {
  for (const t of ['1e7', '1e12', '1e300']) assert.throws(() => spiceTableToSamples(`time v(a)\n0 1\n${t} 2`, 'r'), TimeResolutionError, t);
  const r = spiceTableToSamples('time v(a)\n0 1\n1e6 2', 'r'); // 1e15 ns < 2^53: still converts
  assert.deepEqual(r.samples.map((s) => s.timeNs), ['0', '1000000000000000']);
});

test('SEC-03 SPICE: duplicate column names are refused instead of merging two series into one channel with repeated seq', () => {
  assert.throws(() => spiceTableToSamples('time v(a) v(a)\n0 1 1\n1e-6 2 2', 'r'), /duplicate ngspice column/);
});
