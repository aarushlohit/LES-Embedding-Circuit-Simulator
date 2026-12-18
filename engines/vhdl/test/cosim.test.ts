// MCU <-> HDL co-simulation (Exp 12): the ESP32 sketch reads the 4-bit bus produced by the REAL VHDL counter in GHDL.
// Skipped (never passed) when GHDL is missing. Created by AarushLohit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { importWokwi } from '../../../packages/circuit/index.ts';
import { Simulation } from '../../../packages/sim/sim.ts';
import { exampleById } from '../../../apps/desktop/src/examples.ts';
import { ghdlBinary } from '../index.ts';
import { counterTrace, pulseEdgesNs } from '../cosim.ts';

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
