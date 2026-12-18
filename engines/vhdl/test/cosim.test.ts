// MCU <-> HDL co-simulation (Exp 12): the ESP32 sketch reads the 4-bit bus produced by the REAL VHDL counter in GHDL.
// Skipped (never passed) when GHDL is missing. Created by AarushLohit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { importWokwi } from '../../../packages/circuit/index.ts';
import { Simulation } from '../../../packages/sim/sim.ts';
import { exampleById } from '../../../apps/desktop/src/examples.ts';
import { ghdlBinary } from '../index.ts';
import { counterTrace, pulseEdgesNs, closedLoopRun } from '../cosim.ts';

const have = spawnSync(ghdlBinary(), ['--version']).status === 0;
const skip = have ? false : 'GHDL not installed';
const lab = () => { const ex = exampleById('lab12'); const r = importWokwi(JSON.stringify(ex.circuit)); assert.ok(r.ok); return { ex, circuit: r.circuit }; };
const printed = (s: Simulation) => s.serial.split(/\r?\n/).filter(Boolean).map((l) => { const m = /Count: (\d+) \| Overflow Flag: (\d)/.exec(l); return m ? [Number(m[1]), Number(m[2])] : null; }).filter(Boolean) as number[][];
const run = (s: Simulation, to: number) => { for (let t = 40_000; t < to; t += 40_000) s.advance(t); s.advance(to); };

test('pulse edge schedule matches floor(f*t)', () => { assert.deepEqual(pulseEdgesNs(2, 1.6e9), [5e8, 1e9, 1.5e9]); assert.throws(() => pulseEdgesNs(0, 1)); });

test('co-simulation: the ESP32 bus reads the real GHDL counter, wrapping 15 -> 0 with the flag only at 15', { skip }, () => {
  const { ex, circuit } = lab(); const horizon = 11e9; const edges = pulseEdgesNs(2, horizon); // 2 Hz -> 22 edges: crosses the wrap
  const tr = counterTrace(edges, horizon);
  assert.equal(tr.source, 'hdl'); assert.match(tr.version, /GHDL/);
  const hdlAt = (tNs: number) => { let v = 0; for (let i = 0; i < tr.tNs.length && tr.tNs[i] <= tNs; i++) v = tr.q[i]; return v; };
  assert.equal(Math.max(...tr.q), 15); assert.ok(tr.q.includes(0));
  const sim = new Simulation(circuit, ex.sketch, { extra: ex.sketches }); sim.hdlCounters = { fpga1: tr };
  run(sim, 11_000_000);
  const rows = printed(sim); assert.ok(rows.length >= 40, `${rows.length} rows`);
  assert.ok(rows.some(([c, f]) => c === 15 && f === 1), 'the terminal count sets the flag');
  assert.ok(rows.every(([c, f]) => (f === 1) === (c === 15)), 'flag is high exactly at 15');
  const counts = rows.map((r) => r[0]); assert.ok(counts.some((c, i) => i && counts[i - 1] === 15 && c === 0), 'wrap 15 -> 0 observed on the MCU');
  // every value the MCU printed equals the GHDL trace at the print time (prints every 250 ms from t=0)
  // (loop overhead shifts each read by well under 2 ms, so the value must match the trace somewhere within +-2 ms of the nominal time)
  rows.forEach(([c], i) => assert.ok([-2e6, -1e6, 0, 1e6, 2e6].some((d) => hdlAt(i * 250_000_000 + d) === c), `row ${i}: printed ${c}, trace ${hdlAt(i * 250_000_000)}`));
});

test('co-simulation cross-check: the real HDL and the behavioral counter agree on the 2 Hz Exp 12 scenario', { skip }, () => {
  const { ex, circuit } = lab(); const edges = pulseEdgesNs(2, 8e9); const tr = counterTrace(edges, 8e9);
  const a = new Simulation(circuit, ex.sketch, { extra: ex.sketches }); const b = new Simulation(circuit, ex.sketch, { extra: ex.sketches }); b.hdlCounters = { fpga1: tr };
  run(a, 7_500_000); run(b, 7_500_000);
  assert.deepEqual(printed(a), printed(b));
});

test('CLOSED-LOOP: the ESP32 clocks the real GHDL counter and resets it when it reads 9 (decade counter via feedback)', { skip }, () => {
  const circuit = importWokwi(JSON.stringify({ version: 1, parts: [{ type: 'wokwi-esp32-devkit-v1', id: 'esp1', top: 0, left: 0, attrs: {} }, { type: 'les-counter4', id: 'fpga1', top: 220, left: 40, attrs: {} }],
    connections: [['esp1:D25', 'fpga1:PULSE', 'blue', []], ['esp1:D26', 'fpga1:RST', 'red', []], ['fpga1:Q0', 'esp1:RX2', 'green', []], ['fpga1:Q1', 'esp1:TX2', 'green', []], ['fpga1:Q2', 'esp1:D18', 'green', []], ['fpga1:Q3', 'esp1:D19', 'green', []], ['fpga1:GND', 'esp1:GND.2', 'black', []]] }));
  assert.ok(circuit.ok);
  const sketch = `const int BUS[4] = {16, 17, 18, 19};
void setup() { Serial.begin(115200); pinMode(25, OUTPUT); pinMode(26, OUTPUT); digitalWrite(26, LOW); for (int i = 0; i < 4; i++) pinMode(BUS[i], INPUT); }
void loop() {
  int q = 0; for (int i = 0; i < 4; i++) q |= digitalRead(BUS[i]) << i;
  if (q >= 9) { digitalWrite(26, HIGH); delay(2); digitalWrite(26, LOW); }   // feedback: reset when the HDL counter reaches 9
  digitalWrite(25, HIGH); delay(1); digitalWrite(25, LOW); delay(1);          // one clock pulse per 2 ms
  Serial.println(q);
}`;
  const sim = new Simulation(circuit.circuit, sketch, {});
  const r = closedLoopRun(sim as never, 'fpga1', 400_000, 10_000);
  assert.equal(r.trace.source, 'hdl'); assert.ok(r.clockEdges > 50, `${r.clockEdges} clock edges`); assert.ok(r.resets >= 3, `${r.resets} feedback resets`);
  assert.ok(r.ghdlRuns >= 30);
  const seen = sim.serial.split(/\r?\n/).filter(Boolean).map(Number);
  assert.ok(seen.includes(9), 'firmware saw the HDL count reach 9'); // feedback latency is one epoch (10 ms = 5 clock pulses at 2 ms), so the count may overshoot 9 by at most 5 and never reaches the free-running wrap at 15
  assert.ok(Math.max(...seen) <= 9 + 5 && Math.max(...seen) < 15, `max ${Math.max(...seen)}`); assert.ok(Math.max(...r.trace.q) < 15); assert.ok(r.trace.q.filter((q) => q === 0).length >= 4, 'counter was reset to 0 repeatedly');
});
test('open loop for contrast: without feedback the same counter free-runs to 15 (so the closed-loop limit is caused by the firmware)', { skip }, () => {
  const tr = counterTrace(pulseEdgesNs(500, 100e6), 100e6); assert.equal(Math.max(...tr.q), 15);
});
