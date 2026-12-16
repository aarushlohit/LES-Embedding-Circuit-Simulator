// Security fuzz/property tests: VCD parser and VCD → telemetry conversion (GHDL output is untrusted text; blueprint §18, T06).
// Properties: only VcdError escapes; bounded time; every emitted sample passes validateSample and stays float64-exact (ADR 0008 §3);
// unknown logic states are never marked valid; valid samples carry finite values. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseVcd, vcdToTelemetry, VcdError } from '../../engines/vhdl/vcd.ts';
import { validateSample, MAX_EXACT_FLOAT_NS } from '../../packages/protocol/index.ts';
import { fuzz, mutate, timed, type Rng } from './fuzz-lib.ts';

const PER_CALL_MS = 2000;
// Shape of a GHDL --vcd dump (header, nested scopes, scalar + vector + integer vars, $dumpvars, all nine std_logic states).
export const GHDL_LIKE = `$date
  Tue Dec 16 10:00:00 2026
$end
$version
  GHDL v0
$end
$timescale
  1 fs
$end
$scope module standard $end
$upscope $end
$scope module tb $end
$var reg 1 ! clk $end
$var reg 4 " count[3:0] $end
$var integer 32 # n $end
$scope module dut $end
$var reg 1 $ q $end
$var reg 8 % bus [7:0] $end
$upscope $end
$upscope $end
$enddefinitions $end
#0
$dumpvars
U!
bUUUU "
b0 #
X$
bZZZZZZZZ %
$end
#5000000
1!
b0001 "
b11111111111111111111111111111111 #
L$
b1010HLWX %
#10000000
0!
b001- "
H$
b10100101 %
#15000000
1!
b1111 "
b101 #
0$
bz %
`;

function convert(text: string, signed?: string[]) {
  const t = timed(() => { const v = parseVcd(text); return vcdToTelemetry(v, 'fuzz-run', undefined, signed ? { signed } : {}); });
  assert.ok(t.ms < PER_CALL_MS, `VCD conversion took ${t.ms.toFixed(0)} ms`);
  if (t.e !== undefined) { assert.ok(t.e instanceof VcdError, `only VcdError may escape, got ${(t.e as Error)?.name}: ${(t.e as Error)?.message}`); return undefined; }
  const { samples, channels } = t.v!;
  assert.equal(new Set(channels.map((c) => c.id)).size, channels.length, 'unique channel ids');
  for (const s of samples) {
    const ok = validateSample(s); assert.ok(ok.ok, `emitted sample fails the contract: ${JSON.stringify(s)} ${ok.ok ? '' : ok.errors}`);
    assert.ok(BigInt(s.timeNs) <= MAX_EXACT_FLOAT_NS, `timeNs ${s.timeNs} is beyond 2^53 ns and would be dropped by every consumer`);
    const unknown = !/^[01lh]+$/i.test(s.raw!);
    assert.equal(s.quality, unknown ? 'missing' : 'valid', `raw ${s.raw} → quality ${s.quality}`);
    if (s.quality === 'valid') assert.ok(Number.isFinite(s.value) && Number.isSafeInteger(s.value));
  }
  return samples;
}

test('baseline: the GHDL-shaped fixture converts and satisfies every property', () => {
  const ss = convert(GHDL_LIKE)!; assert.ok(ss.length > 10);
  assert.ok(ss.some((s) => s.quality === 'missing') && ss.some((s) => s.quality === 'valid'));
});

test('fuzz: mutated VCD only ever raises VcdError and never emits an invalid sample', () => {
  let accepted = 0;
  const n = fuzz('vcd-mutate', 30000, (r) => { if (convert(mutate(r, GHDL_LIKE))) accepted++; });
  assert.ok(n > 100, `ran ${n}`); assert.ok(accepted > 0, 'mutations reach the conversion path');
});

function randomVcd(r: Rng) {
  const ids = ['!', '"', '#', 'a', 'zz', '%%'];
  const vars = ids.slice(0, 1 + r.int(ids.length)).map((id, i) => ({ id, w: r.pick([1, 1, 4, 8, 32, 53, 54, 0]), type: r.pick(['reg', 'wire', 'integer', 'logic', 'real', 'event']), name: `s${i}${r.bool(0.1) ? '[3:0]' : ''}` }));
  let s = `$timescale ${r.pick(['1', '10', '100', '1000'])} ${r.pick(['s', 'ms', 'us', 'ns', 'ps', 'fs'])} $end\n`;
  const depth = r.int(r.bool(0.05) ? 40 : 4);
  for (let d = 0; d < depth; d++) s += `$scope module m${d} $end\n`;
  for (const v of vars) s += `$var ${v.type} ${v.w} ${v.id} ${v.name} $end\n`;
  for (let d = 0; d < depth; d++) s += '$upscope $end\n';
  s += '$enddefinitions $end\n';
  let t = 0n;
  for (let k = r.int(30); k > 0; k--) {
    t += BigInt(r.pick([0, 1, 7, 1000, 1_000_000, 999_999_999, 2 ** 31])) * (r.bool(0.02) ? 10n ** 15n : 1n);
    if (r.bool(0.01)) t = BigInt('9'.repeat(1 + r.int(19)));
    s += `#${t}\n`;
    for (const v of vars) if (r.bool(0.6)) {
      const bits = Array.from({ length: 1 + r.int(Math.max(1, v.w)) }, () => r.pick('01xzuwlh-XZUWLH'.split(''))).join('');
      s += v.w === 1 && bits.length === 1 && r.bool() ? `${bits}${v.id}\n` : `b${bits} ${v.id}\n`;
    }
  }
  return s;
}

test('fuzz: generated VCD (random widths, types, timescales, huge times, deep scopes) obeys the properties', () => {
  let accepted = 0;
  const n = fuzz('vcd-generated', 20000, (r) => { const text = randomVcd(r); if (convert(r.bool(0.2) ? mutate(r, text, 1) : text, r.bool(0.05) ? ['m0.s0'] : undefined)) accepted++; });
  assert.ok(n > 100); assert.ok(accepted > 0);
});

test('adversarial: size bound, non-ASCII, unterminated blocks, many tokens', () => {
  convert('$comment ' + 'x '.repeat(100) + '$end');
  convert('$timescale 1 ns $end $enddefinitions $end ' + '#1 '.repeat(200_000));
  convert('x'.repeat(16_000_001));
  convert('$timescale 1 ns $endé');
  convert('$scope module a $end\n'.repeat(1000));
});
