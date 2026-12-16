// Security fuzz/property tests: ngspice `wrdata` table → telemetry (host subprocess output is untrusted text; blueprint §18, T07).
// Properties: only Error / TimeResolutionError with a diagnostic escape (no RangeError/TypeError); bounded time; every emitted sample
// passes validateSample, stays float64-exact (ADR 0008 §3) and has a unique (channelId, seq). Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spiceTableToSamples } from '../../apps/desktop/src/sources/spiceTable.ts';
import { TimeResolutionError } from '../../engines/analog/timebase.ts';
import { validateSample, MAX_EXACT_FLOAT_NS } from '../../packages/protocol/index.ts';
import { fuzz, mutate, timed, type Rng } from './fuzz-lib.ts';

const PER_CALL_MS = 2000;
const REAL = `time v(out) v(in) i(v1)
0.000000000000000e+00 0.000000000000000e+00 0.000000000000000e+00 0.000000000000000e+00
1.000000000000000e-06 6.321205588285577e-01 1.000000000000000e+00 -3.678794411714423e-04
2.000000000000000e-06 8.646647167633873e-01 1.000000000000000e+00 -1.353352832366127e-04
3.000000000000000e-06 9.502129316321360e-01 1.000000000000000e+00 -4.978706836786394e-05
`;

export function convert(table: string) {
  const t = timed(() => spiceTableToSamples(table, 'fuzz-run'));
  assert.ok(t.ms < PER_CALL_MS, `conversion took ${t.ms.toFixed(0)} ms`);
  if (t.e !== undefined) {
    const e = t.e as Error;
    assert.ok(e.constructor === Error || e instanceof TimeResolutionError, `only Error/TimeResolutionError may escape, got ${e?.constructor?.name}: ${e?.message}`);
    return undefined;
  }
  const seen = new Set<string>();
  for (const s of t.v!.samples) {
    const ok = validateSample(s); assert.ok(ok.ok, `emitted sample fails the contract: ${JSON.stringify(s)} ${ok.ok ? '' : ok.errors}`);
    assert.ok(BigInt(s.timeNs) <= MAX_EXACT_FLOAT_NS, `timeNs ${s.timeNs} is beyond 2^53 ns and would be dropped by every consumer`);
    const key = `${s.channelId}#${s.seq}`; assert.ok(!seen.has(key), `duplicate sample ${key} (two columns merged into one channel)`); seen.add(key);
    assert.notEqual(s.source, 'firmware'); assert.notEqual(s.quality, 'valid');
  }
  return t.v!;
}

const NUM = ['0', '1', '-1', '1e-9', '1e-6', '1e3', '1e7', '1e10', '1e12', '1e300', '-0', 'NaN', 'inf', '0x10', '1e-320', '5e-324', '9007199254.740993', ''];
function randomTable(r: Rng) {
  const cols = ['time', ...Array.from({ length: 1 + r.int(4) }, () => `${r.pick(['v', 'i'])}(${r.pick(['out', 'in', 'a', 'a_', 'n1', 'x'.repeat(31)])})`)];
  let t = r.pick([0, 0, 1e-9, 5]); const rows: string[] = [];
  for (let k = 1 + r.int(20); k > 0; k--) {
    rows.push([String(t), ...cols.slice(1).map(() => (r.bool(0.9) ? String(r.next() * 10 - 5) : r.pick(NUM)))].join(' '));
    t += r.pick([1e-9, 1e-6, 1.5e-9, 3e-12, 1, 1e6, 1e8, 1e12, 1e299]);
  }
  return cols.join(' ') + '\n' + rows.join('\n');
}

test('baseline: an ngspice-shaped table converts and satisfies every property', () => {
  const r = convert(REAL)!; assert.equal(r.samples.length, 12);
});

test('fuzz: mutated ngspice table only raises diagnostics and never emits an invalid sample', () => {
  let accepted = 0;
  const n = fuzz('spice-mutate', 30000, (r) => { if (convert(mutate(r, REAL))) accepted++; });
  assert.ok(n > 100); assert.ok(accepted > 0);
});

test('fuzz: generated tables (huge/odd times, duplicate and edge column names, odd numerics) obey the properties', () => {
  let accepted = 0;
  const n = fuzz('spice-generated', 20000, (r) => { if (convert(randomTable(r))) accepted++; });
  assert.ok(n > 100); assert.ok(accepted > 0);
});

test('adversarial: row bound, wide rows, empty and whitespace-only input', () => {
  convert(''); convert('   \n  \n'); convert('time\n0'); convert('time v(a)\n' + '0 1 '.repeat(100_000));
  convert('time v(a)\n' + Array.from({ length: 200_001 }, (_, i) => `${i * 1e-6} 0`).join('\n'));
});
