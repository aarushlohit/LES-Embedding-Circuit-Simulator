// Independent reference tests for derived graph quantities. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../src/telemetry.ts';
import * as D from '../src/derived.ts';
import type { Sample } from '../../../packages/protocol/index.ts';

const s = (channelId: string, seq: number, timeNs: string, value: number, quality: Sample['quality'] = 'valid'): Sample =>
  ({ runId: 'r1', channelId, seq, timeNs, clock: 'simulation', value, unit: 'V', quality, source: 'behavioral' } as Sample);
const ev = (src: string, env: Record<string, number> = {}) => D.evaluate(D.parseExpression(src), env);

test('expression precedence and associativity match standard arithmetic', () => {
  assert.equal(ev('2+3*4'), 14); assert.equal(ev('(2+3)*4'), 20); assert.equal(ev('2^3^2'), 512); assert.equal(ev('-2^2'), -4);
  assert.equal(ev('10-4-3'), 3); assert.equal(ev('8/4/2'), 1); assert.equal(ev('1.5e1+.5'), 15.5);
  assert.equal(ev('4.5*a+2.2*b-2.8', { a: 0.5, b: 1 }), 4.5 * 0.5 + 2.2 * 1 - 2.8);
});
test('functions evaluate; wrong arity, unknown names and junk are rejected, never eval-ed', () => {
  assert.equal(ev('sqrt(16)+max(2,5)'), 9);
  assert.throws(() => D.parseExpression('sqrt(1,2)'), /argument/); assert.throws(() => D.parseExpression('process(1)'), /unknown function/);
  assert.throws(() => D.parseExpression('1+'), /end/); assert.throws(() => D.parseExpression('1 2'), /unexpected/);
  assert.throws(() => D.parseExpression('constructor.constructor("x")()'), /unexpected/);
  assert.throws(() => D.parseExpression('('.repeat(100) + '1' + ')'.repeat(100)), /deeply/);
});
test('non-finite results are missing (null), never Infinity or 0', () => {
  assert.equal(ev('1/0'), null); assert.equal(ev('ln(0)'), null); assert.equal(ev('sqrt(-1)'), null); assert.equal(ev('1+1/0'), null);
});
test('derived channel: exact-timestamp pairing, no interpolation, missing propagates', () => {
  const run = new T.TelemetryRun('r1', 't');
  run.ingest([s('v', 0, '0', 2), s('v', 1, '10', 4), s('v', 2, '20', 6, 'missing'), s('v', 3, '30', 8),
              s('i', 0, '0', 0.5), s('i', 1, '10', 0.5), s('i', 2, '20', 0.5), s('i', 3, '35', 0.5)]);
  const d = D.deriveChannel(run, 'v*i', { v: 'v', i: 'i' }, 0, 1);
  assert.deepEqual(d.tNs, [0, 10, 20, 30]); assert.deepEqual(d.v, [1, 2, null, null]); assert.equal(d.unpaired, 1);
  assert.throws(() => D.deriveChannel(run, 'v*q', { v: 'v', q: 'nope' }, 0, 1), /does not exist/);
  assert.throws(() => D.deriveChannel(run, 'v*q', { v: 'v' }, 0, 1), /not bound/);
});
test('scatter pairs only equal timestamps and excludes missing', () => {
  const run = new T.TelemetryRun('r1', 't');
  run.ingest([s('a', 0, '0', 1), s('a', 1, '10', 2), s('a', 2, '20', 3), s('b', 0, '0', 10), s('b', 1, '10', 20, 'missing'), s('b', 2, '25', 30)]);
  const p = D.scatterPairs(run, 'a', 'b', 0, 1); assert.deepEqual(p.x, [1]); assert.deepEqual(p.y, [10]); assert.equal(p.excluded, 2);
});
test('log axis is valid only for strictly positive data; reports offenders', () => {
  assert.equal(D.logAxisCheck([1, 10, null, 100]).ok, true);
  const r = D.logAxisCheck([1, 0, -2, null]); assert.equal(r.ok, false); assert.equal(r.nonPositive, 2);
  assert.equal(D.logAxisCheck([null]).ok, false);
});
test('threshold crossings: interpolated, directional, never across a missing sample', () => {
  const c = D.thresholdCrossings([0, 10, 20, 30, 40], [0, 4, 8, 2, 6], 5);
  assert.deepEqual(c.map((x) => [x.direction, x.tNs]), [['rising', 12.5], ['falling', 20 + (5 - 8) / (2 - 8) * 10], ['rising', 30 + (3 / 4) * 10]]);
  assert.deepEqual(D.thresholdCrossings([0, 10, 20], [0, null, 10], 5), []);
});
test('summary: min/max/mean/RMS/population std against hand-computed values; missing excluded', () => {
  const r = D.summary([1, 2, 3, 4, null])!; assert.equal(r.n, 4); assert.equal(r.missing, 1); assert.equal(r.min, 1); assert.equal(r.max, 4);
  assert.equal(r.mean, 2.5); assert.ok(Math.abs(r.rms - Math.sqrt(7.5)) < 1e-12); assert.ok(Math.abs(r.std - Math.sqrt(1.25)) < 1e-12);
  assert.equal(D.summary([null, null]), null);
});
