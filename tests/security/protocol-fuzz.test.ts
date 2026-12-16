// Security fuzz/property tests: telemetry contract validator (every sample crossing IPC/worker boundaries goes through it).
// Properties: validateSample/parseSampleLine never throw on any input; ok ⇒ every field independently satisfies the contract
// (finite value, known enums, bounded ids/unit/raw, no extra keys). Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSample, parseSampleLine, MODES, CLOCKS, QUALITIES, RAW_LOGIC, MAX_SAMPLE_BYTES } from '../../packages/protocol/index.ts';
import { fuzz, mutate, type Rng } from './fuzz-lib.ts';

const GOOD = { runId: 'r1', channelId: 'avr.portb.5', seq: 0, timeNs: '1000', clock: 'simulation', value: 5, unit: 'V', quality: 'valid', source: 'firmware' };
const ID = /^[A-Za-z0-9_.:-]{1,64}$/;

function independentCheck(o: Record<string, unknown>) {
  assert.ok(Object.keys(o).every((k) => ['runId', 'channelId', 'seq', 'timeNs', 'clock', 'value', 'unit', 'quality', 'source', 'raw'].includes(k)));
  assert.ok(typeof o.runId === 'string' && ID.test(o.runId) && typeof o.channelId === 'string' && ID.test(o.channelId));
  assert.ok(typeof o.seq === 'number' && Number.isSafeInteger(o.seq) && o.seq >= 0);
  assert.ok(typeof o.timeNs === 'string' && /^\d{1,20}$/.test(o.timeNs));
  assert.ok(typeof o.value === 'number' && Number.isFinite(o.value), `value ${String(o.value)} accepted`);
  assert.ok(typeof o.unit === 'string' && o.unit.length <= 16);
  assert.ok((CLOCKS as readonly unknown[]).includes(o.clock) && (QUALITIES as readonly unknown[]).includes(o.quality) && (MODES as readonly unknown[]).includes(o.source));
  if (o.raw !== undefined) assert.ok(typeof o.raw === 'string' && RAW_LOGIC.test(o.raw));
}

const WEIRD: unknown[] = [undefined, null, true, 0, -0, -1, 1.5, NaN, Infinity, -Infinity, 2 ** 53, '', ' ', '0', '-1', '1e3', '1'.repeat(21), 'x'.repeat(65),
  'U', 'X1', 'Q', '\u0000', 'valid', 'mock', 'firmware', 'simulation', [], {}, [1], { toString: () => '1' }, 10n];
function randomSample(r: Rng): unknown {
  if (r.bool(0.05)) return r.pick(WEIRD);
  const o: Record<string, unknown> = { ...GOOD };
  for (let k = r.int(4); k > 0; k--) {
    const key = r.pick([...Object.keys(GOOD), 'raw', 'raw', '__proto__', 'extra', 'constructor']);
    if (r.bool(0.15)) delete o[key]; else o[key] = r.bool(0.4) ? r.pick(WEIRD) : r.pick(['r', 'a.b', 'avr:x', 'é', 'v'.repeat(64), 7, 0, 1e300, '99999999999999999999', 'host_monotonic', 'missing', 'hdl', 'mock', 'UXZ01', 'l'.repeat(65)]);
  }
  return o;
}

test('fuzz: validateSample never throws and its ok verdict implies every contract field is valid', () => {
  let accepted = 0;
  const n = fuzz('protocol-validate', 50000, (r) => {
    const s = randomSample(r); const v = validateSample(s);
    if (v.ok) { accepted++; independentCheck(v.value as unknown as Record<string, unknown>); }
    else assert.ok(Array.isArray(v.errors) && v.errors.length > 0);
  });
  assert.ok(n > 100); assert.ok(accepted > 0);
});

test('fuzz: parseSampleLine never throws on mutated JSONL and enforces the size bound', () => {
  const line = JSON.stringify({ ...GOOD, raw: '1' });
  fuzz('protocol-line', 50000, (r) => {
    const l = mutate(r, line); const v = parseSampleLine(l);
    if (l.length > MAX_SAMPLE_BYTES) assert.equal(v.ok, false);
    if (v.ok) independentCheck(v.value as unknown as Record<string, unknown>);
  });
  for (const l of ['', 'null', '[]', '"x"', '{"__proto__":{"runId":"r"}}', '{'.repeat(1000), 'x'.repeat(MAX_SAMPLE_BYTES + 1), JSON.stringify({ ...GOOD, value: 1e999 }).replace('null', '1e999')]) {
    const v = parseSampleLine(l); assert.equal(v.ok, false, l.slice(0, 40));
  }
});

test('validateSample handles null-prototype, frozen and array inputs', () => {
  const nullProto = Object.assign(Object.create(null), GOOD); assert.equal(validateSample(nullProto).ok, true, 'null-prototype objects from structured clone are fine');
  const frozen = Object.freeze({ ...GOOD }); assert.equal(validateSample(frozen).ok, true);
  const arr = Object.assign([], GOOD); assert.equal(validateSample(arr).ok, false);
});
