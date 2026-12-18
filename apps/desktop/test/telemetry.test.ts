// Regression tests for T03 (partial/delayed channels) and T06 (quality preserved downstream). Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../src/telemetry.ts';
import type { Sample } from '../../../packages/protocol/index.ts';

const s = (channelId: string, seq: number, timeNs: string, value: number, quality: Sample['quality'] = 'valid', extra: Record<string, unknown> = {}): Sample =>
  ({ runId: 'r1', channelId, seq, timeNs, clock: 'simulation', value, unit: 'bit', quality, source: 'hdl', ...extra } as Sample);

test('T03: view keeps one series per requested id, in order, even when a channel is absent', () => {
  const run = new T.TelemetryRun('r1', 'test');
  run.ingest([s('hdl.a', 0, '0', 1), s('hdl.a', 1, '10', 0)]);
  const v = T.view(run, ['hdl.missing', 'hdl.a'], 0, 1e-8, 1000);
  assert.equal(v.ys.length, 2, 'series count must equal requested ids');
  assert.ok(v.ys[0].every((y) => y === null), 'absent channel must be all-null, not shifted');
  assert.deepEqual(v.ys[1], [1, 0]);
});

test('T03: a channel appearing later bumps the structure counter so graphs rebuild axes/series', () => {
  const run = new T.TelemetryRun('r1', 'test');
  run.ingest([s('hdl.a', 0, '0', 1)]); const k1 = (run as any).structure;
  run.ingest([s('hdl.a', 1, '5', 0)]); assert.equal((run as any).structure, k1, 'no new channel, no structure change');
  run.ingest([s('hdl.b', 0, '5', 1)]); assert.ok((run as any).structure > k1);
});

test('T06: a missing observation is plotted as a gap, never as a valid 0', () => {
  const run = new T.TelemetryRun('r1', 'test');
  run.ingest([s('hdl.x', 0, '0', 1), s('hdl.x', 1, '10', 0, 'missing'), s('hdl.x', 2, '20', 1)]);
  const v = T.view(run, ['hdl.x'], 0, 3e-8, 1000);
  assert.deepEqual(v.ys[0], [1, null, 1]);
});

test('T06: statistics exclude missing observations and report how many were excluded', () => {
  const run = new T.TelemetryRun('r1', 'test');
  run.ingest([s('hdl.x', 0, '0', 1), s('hdl.x', 1, '10', 0, 'missing'), s('hdl.x', 2, '20', 1)]);
  const st = (T as any).stats(run, 'hdl.x', 0, 1);
  assert.deepEqual({ n: st.n, missing: st.missing, min: st.min, mean: st.mean }, { n: 2, missing: 1, min: 1, mean: 1 });
});

test('T06: CSV export carries per-row quality, exact ns time and raw logic state; missing value is blank', () => {
  const run = new T.TelemetryRun('r1', 'test');
  run.ingest([s('hdl.x', 0, '0', 1, 'valid', { raw: '1' }), s('hdl.x', 1, '10', 0, 'missing', { raw: 'U' })]);
  const rows = T.toCsv(run, ['hdl.x'], 0, 1).split('\n').filter((l) => l && !l.startsWith('#'));
  assert.equal(rows[0], 'channel,time_ns,time_s,value,unit,quality,raw');
  assert.equal(rows[2], 'hdl.x,10,1.00000000000e-8,,bit,missing,U');
});

test('T07: timestamps that cannot be represented exactly as float64 ns are rejected, not rounded', () => {
  const run = new T.TelemetryRun('r1', 'test');
  run.ingest([s('hdl.x', 0, String(2n ** 53n + 1n), 1)]);
  assert.equal(run.rejected, 1);
});

import { rawRange, spectrum } from '../src/analysis.ts';

test('inclusive 60 s endpoint in cursor, statistics, CSV and FFT input', () => {
  const run = new T.TelemetryRun('r1', 'test');
  run.ingest([s('a', 0, '0', 0), s('a', 1, '60000000000', 1)]);
  assert.equal(T.stats(run, 'a', 0, 60)?.n, 2);
  assert.equal(T.valueAt(run, 'a', 60)?.v, 1);
  assert.match(T.toCsv(run, ['a'], 0, 60), /a,60000000000,/);
  assert.deepEqual(rawRange(run, 'a', 60, 60)?.v, [1]);
});

test('decimation retains actual extrema times, their order and unknown gaps', () => {
  const run = new T.TelemetryRun('r1', 'test');
  run.ingest([1, 9, 3, 0, -4, 2].map((v, i) => s('a', i, String(i), v, i === 3 ? 'missing' : 'valid')));
  const v = T.view(run, ['a'], 0, 1, 1);
  assert.deepEqual(v.x.map((x,i) => [x * 1e9, v.ys[0][i]]), [[0,1],[1,9],[2,3],[3,null],[4,-4],[5,2]]);
});

test('channel cannot silently change source or units mid-run', () => {
  const run = new T.TelemetryRun('r1', 'test');
  run.ingest([s('a',0,'0',1), s('a',1,'1',2,'valid',{unit:'V'}), s('a',2,'2',3,'valid',{source:'behavioral'})]);
  assert.equal(run.rejected, 2);
  assert.equal(T.stats(run,'a',0,1)?.n, 1);
});

test('two-point Hann has zero gain, rectangular Nyquist remains measurable', () => {
  assert.equal(spectrum([0,1], [2,-2], {window:'hann'}).ok, false);
  const sp = spectrum([0,1], [2,-2], {window:'rect'});
  assert.ok(sp.ok);
  assert.deepEqual(sp.amp,[0,2]);
});

// IV-04 (independent review). Two samples 1 ns apart at 9007199254740990/…991 ns became ONE plot point (float seconds collide), and the
// sequence 0,3,3 was accepted without any gap or duplicate being noticed.
test('IV-04 adjacent nanosecond samples at a long offset stay distinct in the plot view, stats and CSV', () => {
  const run = new T.TelemetryRun('r1', 'test');
  run.ingest([s('hdl.a', 0, '9007199254740990', 0), s('hdl.a', 1, '9007199254740991', 1)]);
  assert.equal(run.rejected, 0);
  const v = T.view(run, ['hdl.a'], 0, 1e12, 1000);
  assert.equal(v.x.length, 2, `two samples must give two plot points, got ${JSON.stringify(v.x)}`);
  assert.ok(v.x[1] > v.x[0], 'x strictly increasing');
  assert.deepEqual(v.ys[0], [0, 1]);
  const csv = T.toCsv(run, ['hdl.a'], 0, 1e12).split('\n').filter((l) => l.startsWith('hdl.a,'));
  assert.deepEqual(csv.map((l) => l.split(',')[1]), ['9007199254740990', '9007199254740991']);
  const st = T.stats(run, 'hdl.a', 0, 1e12)!; assert.equal(st.n, 2);
  assert.equal(T.valueAt(run, 'hdl.a', v.x[0])!.v, 0); assert.equal(T.valueAt(run, 'hdl.a', v.x[1])!.v, 1);
});

test('IV-04 a range ending exactly at the first of two adjacent-ns samples excludes the second', () => {
  const run = new T.TelemetryRun('r1', 'test');
  run.ingest([s('hdl.a', 0, '9007199254740990', 0), s('hdl.a', 1, '9007199254740991', 1)]);
  const v = T.view(run, ['hdl.a'], 0, 1e12, 1000);
  assert.equal(T.stats(run, 'hdl.a', v.x[0], v.x[0])!.n, 1, 'closed interval [t,t] holds exactly the first sample');
});

test('IV-04 sequence duplicates are rejected and counted; gaps are counted and visible, never silent', () => {
  const run = new T.TelemetryRun('r1', 'test');
  run.ingest([s('hdl.a', 0, '0', 0), s('hdl.a', 3, '10', 1), s('hdl.a', 3, '20', 1)]);
  assert.equal(run.duplicates, 1, 'second seq 3 is a duplicate');
  assert.equal(run.rejected, 1);
  assert.equal(run.channels.get('hdl.a')!.s.n, 2, 'the duplicate is not stored');
  assert.equal(run.seqGaps, 2, 'seq 1 and 2 are missing');
  run.ingest([s('hdl.a', 1, '15', 0.5)]); // a late arrival fills part of the gap
  assert.equal(run.seqGaps, 1);
  const q = run.dataQuality(); assert.match(q.join(' '), /1 duplicate/); assert.match(q.join(' '), /1 missing sequence/);
});

test('IV-04 sequence tracking is per channel: independent channels each counting from 0 do not look like gaps', () => {
  const run = new T.TelemetryRun('r1', 'test');
  run.ingest([s('a', 0, '0', 0), s('b', 0, '0', 0), s('a', 1, '1', 0), s('b', 1, '1', 0)]);
  assert.equal(run.seqGaps, 0); assert.equal(run.duplicates, 0);
});
