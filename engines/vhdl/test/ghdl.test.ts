import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runGhdl, ghdlBinary } from '../index.ts';
import { vcdToSamples, parseVcd } from '../vcd.ts';
import { validateSample } from '../../../packages/protocol/index.ts';

const skip = spawnSync(ghdlBinary(), ['--version']).error ? 'ghdl not installed' : false;
const hdl = (f: string) => fileURLToPath(new URL(`../hdl/${f}`, import.meta.url));

test('Exp10 traffic FSM: self-checking testbench passes in GHDL', { skip }, () => {
  const r = runGhdl([hdl('traffic.vhd'), hdl('traffic_tb.vhd')], 'traffic_tb');
  assert.ok(r.ok, r.log); assert.match(r.log, /TRAFFIC_TB_PASS/);
});

test('Exp10 VCD -> telemetry: light sequence RED,GREEN,YELLOW,RED on rising edges', { skip }, () => {
  const r = runGhdl([hdl('traffic.vhd'), hdl('traffic_tb.vhd')], 'traffic_tb'); assert.ok(r.ok && r.vcd);
  const s = vcdToSamples(r.vcd!, 'exp10', (v) => v.scope === 'traffic_tb' && v.name === 'lights');
  assert.ok(s.length > 0 && s.every((x) => validateSample(x).ok && x.source === 'hdl'));
  const codes = s.filter((x) => x.quality === 'valid').map((x) => x.value.toString(2).padStart(3, '0'));
  assert.deepEqual(codes.slice(0, 5), ['100', '001', '010', '100', '001']);
  // GREEN lasted exactly 4 clock periods (40 ns): from first 001 to 010
  const t = (i: number) => Number(s.filter((x) => x.quality === 'valid')[i].timeNs);
  assert.equal(t(2) - t(1), 40); assert.equal(t(3) - t(2), 20);
});

test('Exp10 a broken design is caught: testbench fails if GREEN duration is wrong', { skip }, () => {
  // Same RTL, wrong generic via a mutated TB copy would be ideal; instead verify GHDL reports failure on assertion.
  const r = runGhdl([hdl('traffic.vhd'), hdl('broken_tb.vhd')], 'broken_tb');
  assert.equal(r.ok, false); assert.match(r.log, /GREEN holds|assertion/i);
});

test('Exp12 4-bit counter: wraps 15->0, flag only at 15, async reset; bus decoded from VCD', { skip }, () => {
  const r = runGhdl([hdl('counter4.vhd'), hdl('counter4_tb.vhd')], 'counter4_tb');
  assert.ok(r.ok, r.log); assert.match(r.log, /COUNTER4_TB_PASS/);
  const q = vcdToSamples(r.vcd!, 'exp12', (v) => v.scope === 'counter4_tb' && v.name === 'q').filter((x) => x.quality === 'valid');
  const f = vcdToSamples(r.vcd!, 'exp12', (v) => v.scope === 'counter4_tb' && v.name === 'flag').filter((x) => x.quality === 'valid');
  const seq = q.map((x) => x.value);
  assert.deepEqual(seq.slice(0, 18), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0, 1]);
  // flag rises exactly when q becomes 15 and falls exactly when q wraps to 0
  const t15 = q.find((x) => x.value === 15)!.timeNs, t0 = q.filter((x) => x.value === 0)[1].timeNs;
  assert.equal(f.find((x) => x.value === 1)!.timeNs, t15); assert.equal(f.filter((x) => x.value === 0)[1].timeNs, t0);
});

test('VCD parser: x values -> missing quality; sub-ns timing refused rather than rounded', () => {
  const v = parseVcd('$timescale 1 ns $end $scope module t $end $var wire 1 ! a $end $upscope $end $enddefinitions $end #0 x! #5 1!');
  const s = vcdToSamples(v, 'r'); assert.equal(s[0].quality, 'missing'); assert.equal(s[1].value, 1);
  const fine = parseVcd('$timescale 1 ps $end $var wire 1 ! a $end $enddefinitions $end #1500 1!');
  assert.throws(() => vcdToSamples(fine, 'r'), /finer than 1 ns/);
  assert.throws(() => parseVcd('#0 1!'), /timescale/);
});
