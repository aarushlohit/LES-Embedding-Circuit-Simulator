// The drafted record sections: every number comes from the run, exceptions are reported, and nothing unseen is claimed. Created by AarushLohit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { draftReport, fields, DRAFT_NOTE, type Evidence } from '../src/recordReport.ts';
import { buildRecordDocx, templateFromJson } from '../src/recordDoc.ts';
import { PRACTICUMS, practicumByNumber } from '../src/practicum.ts';
import { exampleById } from '../src/examples.ts';
import { importWokwi } from '../../../packages/circuit/index.ts';
import { Simulation } from '../../../packages/sim/sim.ts';

const sketch = (n: number, serial: string, over = {}): Evidence => ({ n, aim: practicumByNumber(n)!.aim, kind: 'sketch', prepared: false, engine: 'wasm', timeS: 3.2, serial, parts: [{ label: 'ESP32', count: 1 }, { label: 'LED', count: 2 }], wires: 6, files: [{ name: 'sketch.ino', content: 'a\nb\n' }], ...over });
const obs = (e: Evidence) => draftReport(e).observations.join('\n');
const arm: Evidence = { n: 7, aim: 'x', kind: 'arm', fixture: 'exp07.S', regs: [0, 5, 4, 20, 76, 0, 7, 8, 0, 0, 0, 0, 0, 0, 0, 0x1001c], cpsr: 0x600001d3, flags: { n: false, z: true, c: true, v: false }, steps: 7, leds: null };
const vhdl: Evidence = { n: 10, aim: 'x', kind: 'vhdl', endNs: 160, signals: [{ name: 'clk', values: [0, 1, 0, 1, 0] }, { name: 'rst', values: [1, 0, 1] }, { name: 'sensor', values: [0, 1, 0] }, { name: 'lights', values: [4, 1, 1, 2, 4] }] };

test('fields reads "label: number" and JSON pairs', () => { assert.deepEqual(fields('ADC: 3522 | Pump PWM: 203'), { ADC: 3522, 'Pump PWM': 203 }); assert.deepEqual(fields('{"node":"CS-01","temp_c":11.97,"alert":true}'), { temp_c: 11.97 }); });
test('every practicum gets at most 5 steps, at least 5 observations, and a result, interpretation and conclusion', () => {
  for (const p of PRACTICUMS) for (const e of [sketch(p.n, ''), sketch(p.n, 'v: 1\n'), { ...arm, n: p.n }, { ...vhdl, n: p.n }] as Evidence[]) { const r = draftReport(e);
    assert.ok(r.procedure.length <= 5 && r.procedure.length >= 3); assert.ok(r.observations.length >= 5, `${p.n} ${e.kind}: ${r.observations.length}`); assert.ok(r.results.length >= 2 && r.interpretation.length >= 2 && r.conclusion.length === 1);
    assert.match(r.results.join(' '), /not from physical hardware/); assert.doesNotMatch(JSON.stringify(r), /undefined|NaN|Infinity/); }
});
test('practicum 1: the threshold rule is stated only for ranges the run reached, and a broken rule is reported', () => {
  const dry = obs(sketch(1, 'ADC: 3522 | Pump PWM: 203\nADC: 2948 | Pump PWM: 151\n')); assert.match(dry, /driven in 2 of 2 printed readings above 2600; the PWM value ranged from 151 to 203/); assert.doesNotMatch(dry, /2600 or less/);
  assert.match(obs(sketch(1, 'ADC: 1802 | Pump PWM: 0\n')), /PWM value was 0, so the pump was off, in 1 of 1 printed readings of 2600 or less/);
  assert.match(obs(sketch(1, 'ADC: 1802 | Pump PWM: 90\nADC: 1000 | Pump PWM: 0\n')), /driven for some readings of 2600 or less \(1 of 2/);
});
test('practicums 4, 5, 12 and 15: alert, ACK, terminal count and alarm are counted from the printed lines', () => {
  assert.match(obs(sketch(4, '{"temp_c":3.99,"alert":false}\n{"temp_c":11.97,"alert":true}\n')), /true in 1 of 1 printed samples above 8/); assert.match(obs(sketch(4, '{"temp_c":3.99,"alert":true}\n')), /set for some samples at or below 8/);
  const i2c = obs(sketch(5, 'Sent 0x01 to Slave 0x08 -> ACK Status: 0\nSent 0x03 to Slave 0x08 -> ACK Status: 2\n')); assert.match(i2c, /1 command ended with status 0/); assert.match(i2c, /1 command ended with a non-zero status/);
  assert.match(obs(sketch(12, 'Count: 15 | Overflow Flag: 1\nCount: 0 | Overflow Flag: 0\n')), /only when the count was 15, in 2 of 2/); assert.match(obs(sketch(12, 'Count: 3 | Overflow Flag: 1\n')), /did not match/);
  assert.match(obs(sketch(15, 'RMS: 0.5 | Alarm: 0\nRMS: 0.5 | Alarm: 1\n')), /1 in 1 of 2/);
});
test('the numbers match a real simulator run of practicum 1', () => {
  const ex = exampleById('lab1'), r = importWokwi(JSON.stringify(ex.circuit)); assert.ok(r.ok); const sim = new Simulation(r.circuit, ex.sketch); for (let t = 40_000; t <= 1_500_000; t += 40_000) sim.advance(t);
  const o = obs(sketch(1, sim.serial)); assert.match(o, /“ADC” was printed \d+ times and stayed at 3522/); assert.match(o, /PWM value stayed at 203/);
});
test('ARM and VHDL drafts quote the registers, flags and waveform of the run', () => {
  const a = draftReport(arm); assert.match(a.observations.join(' '), /7 instructions/); assert.match(a.observations.join(' '), /R4 = 0x0000004C/); assert.match(a.results.join(' '), /N=0 Z=1 C=1 V=0/);
  const v = draftReport(vhdl); assert.match(v.observations.join(' '), /160 ns and 2 rising clock edges/); assert.match(v.results.join(' '), /lights: 100 → 001 → 010 → 100/); assert.doesNotMatch(v.results.join(' '), /sensor:/);
});
test('the drafted text reaches the Word file, says how it was made, and leaves no blank section', () => {
  const template = templateFromJson(JSON.parse(readFileSync(new URL('../src/record/template.json', import.meta.url), 'utf8')));
  const report = draftReport(sketch(1, 'ADC: 3522 | Pump PWM: 203\n')); const z = new TextDecoder().decode(buildRecordDocx({ practicum: practicumByNumber(1)!, name: 'A', reg: 'R', date: 'D', files: [], circuitPng: null, report }, template));
  for (const l of [...report.procedure, ...report.observations, ...report.results, ...report.interpretation, ...report.conclusion, DRAFT_NOTE]) assert.ok(z.includes(l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')), l);
  assert.doesNotMatch(z, /To be filled by the student\./);
});
