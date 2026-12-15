// Tolerances fixed BEFORE first run (blueprint §10): DC 1e-9 relative; RC transient 1e-4 V abs on a 5 V step
// with max step 1 us; diode KCL residual 1e-9 A; BJT Ic/Ib within 0.5% of BF in forward-active.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runSpice, toSamples, ngspiceBinary, render } from '../index.ts';
import { validateSample } from '../../../packages/protocol/index.ts';

const skip = spawnSync(ngspiceBinary(), ['-v']).error ? 'ngspice not installed (set LES_NGSPICE)' : false;
const col = (r: { columns: string[]; rows: number[][] }, name: string, row = 0) => r.rows[row][r.columns.indexOf(name)];

test('resistor divider and series current (DC op) match Ohm/Kirchhoff', { skip }, () => {
  const r = runSpice({ title: 'divider', analysis: { kind: 'op' }, probes: ['v(out)', 'i(Vs)'],
    elements: [{ kind: 'V', name: 's', a: 'in', b: '0', dc: 10 }, { kind: 'R', name: '1', a: 'in', b: 'out', value: 1000 }, { kind: 'R', name: '2', a: 'out', b: '0', value: 3000 }] });
  assert.ok(Math.abs(col(r, 'v(out)') - 7.5) / 7.5 < 1e-9, `v(out)=${col(r, 'v(out)')}`);
  assert.ok(Math.abs(col(r, 'i(Vs)') + 2.5e-3) / 2.5e-3 < 1e-9, `i=${col(r, 'i(Vs)')}`); // source current is negative when supplying
});

test('unbalanced Wheatstone bridge matches independent nodal solution', { skip }, () => {
  // Nodes a,b; R1 in-a 1k, R2 a-0 2k, R3 in-b 3k, R4 b-0 4k, R5 a-b 5k, Vin=12.
  const [R1, R2, R3, R4, R5, V] = [1e3, 2e3, 3e3, 4e3, 5e3, 12];
  // G * [va, vb] = I  (independent 2x2 solve)
  const g11 = 1 / R1 + 1 / R2 + 1 / R5, g12 = -1 / R5, g22 = 1 / R3 + 1 / R4 + 1 / R5, i1 = V / R1, i2 = V / R3;
  const det = g11 * g22 - g12 * g12, va = (i1 * g22 - g12 * i2) / det, vb = (g11 * i2 - g12 * i1) / det;
  const r = runSpice({ title: 'bridge', analysis: { kind: 'op' }, probes: ['v(a)', 'v(b)'], elements: [
    { kind: 'V', name: 's', a: 'in', b: '0', dc: V }, { kind: 'R', name: '1', a: 'in', b: 'a', value: R1 }, { kind: 'R', name: '2', a: 'a', b: '0', value: R2 },
    { kind: 'R', name: '3', a: 'in', b: 'b', value: R3 }, { kind: 'R', name: '4', a: 'b', b: '0', value: R4 }, { kind: 'R', name: '5', a: 'a', b: 'b', value: R5 }] });
  assert.ok(Math.abs(col(r, 'v(a)') - va) / va < 1e-9); assert.ok(Math.abs(col(r, 'v(b)') - vb) / vb < 1e-9);
});

test('RC charging matches V(1-exp(-t/RC)) and exports contract-valid telemetry', { skip }, () => {
  const R = 1000, C = 1e-6, V = 5, tau = R * C;
  const r = runSpice({ title: 'rc', analysis: { kind: 'tran', stepS: 1e-5, stopS: 5e-3, maxStepS: 1e-6, uic: true }, ics: { c: 0 }, probes: ['v(c)', 'i(Vs)'],
    elements: [{ kind: 'V', name: 's', a: 'in', b: '0', dc: V }, { kind: 'R', name: '1', a: 'in', b: 'c', value: R }, { kind: 'C', name: '1', a: 'c', b: '0', value: C }] });
  let worst = 0;
  for (const row of r.rows) { const t = row[0], vc = row[r.columns.indexOf('v(c)')]; worst = Math.max(worst, Math.abs(vc - V * (1 - Math.exp(-t / tau)))); }
  assert.ok(worst < 1e-4, `worst abs error ${worst} V`);
  assert.ok(r.rows.length > 100);
  const at = r.rows.reduce((b, row) => (Math.abs(row[0] - tau) < Math.abs(b[0] - tau) ? row : b));
  assert.ok(Math.abs(at[1] / V - (1 - Math.exp(-at[0] / tau))) < 1e-4); // ~63.2% at t = tau
  const s = toSamples(r, 'rc1'); assert.ok(s.every((x) => validateSample(x).ok && x.source === 'behavioral' && x.quality === 'estimated'));
});

test('diode operating point satisfies Shockley equation + KCL (independent Newton solve)', { skip }, () => {
  const Is = 2.52e-9, N = 1.752, R = 1000, V = 5, Vt = 1.380649e-23 * 300.15 / 1.602176634e-19;
  const r = runSpice({ title: 'diode', analysis: { kind: 'op' }, probes: ['v(a)', 'i(Vs)'], options: { temp: 27, tnom: 27 },
    models: [{ name: 'DX', type: 'D', params: { IS: Is, N, RS: 0 } }],
    elements: [{ kind: 'V', name: 's', a: 'in', b: '0', dc: V }, { kind: 'R', name: '1', a: 'in', b: 'a', value: R }, { kind: 'D', name: '1', anode: 'a', cathode: '0', model: 'DX' }] });
  let vd = 0.6; for (let k = 0; k < 100; k++) { const f = (V - vd) / R - Is * (Math.exp(vd / (N * Vt)) - 1); const df = -1 / R - (Is / (N * Vt)) * Math.exp(vd / (N * Vt)); vd -= f / df; }
  const vaSpice = col(r, 'v(a)');
  assert.ok(Math.abs(vaSpice - vd) < 1e-6, `spice ${vaSpice} vs newton ${vd}`); // ngspice adds GMIN(1e-12 S) in parallel: ~1 pA, negligible at 1e-6 V
});

test('BJT forward-active: Ic/Ib = BF for ideal Gummel-Poon parameters', { skip }, () => {
  const r = runSpice({ title: 'bjt', analysis: { kind: 'op' }, probes: ['i(Vc)', 'i(Vb)'],
    models: [{ name: 'QX', type: 'NPN', params: { IS: 1e-14, BF: 100 } }],
    elements: [{ kind: 'V', name: 'cc', a: 'vcc', b: '0', dc: 10 }, { kind: 'V', name: 'c', a: 'vcc', b: 'cm', dc: 0 }, { kind: 'R', name: 'c', a: 'cm', b: 'col', value: 1000 },
      { kind: 'V', name: 'bb', a: 'vbb', b: '0', dc: 2 }, { kind: 'V', name: 'b', a: 'vbb', b: 'bm', dc: 0 }, { kind: 'R', name: 'b', a: 'bm', b: 'base', value: 100e3 },
      { kind: 'Q', name: '1', c: 'col', b: 'base', e: '0', model: 'QX' }] });
  const ic = col(r, 'i(Vc)'), ib = col(r, 'i(Vb)'); // ngspice: + current flows from + node through the source to - node, i.e. toward the device here
  assert.ok(ib > 0 && ic > 0, `ib=${ib} ic=${ic}`);
  assert.ok(Math.abs(ic / ib - 100) / 100 < 0.005, `beta ${ic / ib}`);
});

test('netlist renderer rejects injection attempts', () => {
  assert.throws(() => render({ title: 't', analysis: { kind: 'op' }, probes: ['v(a)'], elements: [{ kind: 'R', name: '1', a: 'a\n.control', b: '0', value: 1 }] }));
  assert.throws(() => render({ title: 't', analysis: { kind: 'op' }, probes: ['v(a); shell rm'], elements: [] }));
  assert.throws(() => render({ title: 't', analysis: { kind: 'op' }, probes: [], elements: [{ kind: 'R', name: '1', a: 'a', b: '0', value: NaN }] }));
  assert.throws(() => render({ title: 't', analysis: { kind: 'op' }, probes: [], elements: [{ kind: 'R', name: '1', a: 'a', b: '0', value: -5 }] }));
});
