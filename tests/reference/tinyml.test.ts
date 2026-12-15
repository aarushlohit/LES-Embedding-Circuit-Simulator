// Tolerances fixed before running: RMS/normalize vs numpy 1e-12; INT8 kernels vs independent integer
// reference <= 1 LSB; float TFLite vs Keras 1e-4; INT8/float decision agreement >= 0.98.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { normalize, centeredRms, blocks } from '../../packages/dsp/index.ts';

const PY = process.env.LES_PY ?? 'python3';
const W = new URL('../../workers/ml/tinyml.py', import.meta.url).pathname;
const hasNumpy = spawnSync(PY, ['-c', 'import numpy']).status === 0;
const hasTf = spawnSync(PY, ['-c', 'import tensorflow']).status === 0;
const py = (mode: string, input = '') => { const r = spawnSync(PY, [W, mode], { input, encoding: 'utf8', timeout: 300_000 }); assert.equal(r.status, 0, r.stderr.slice(-800)); return JSON.parse(r.stdout); };

test('Exp13 normalize + centered RMS: TS == independent numpy oracle (1e-12)', { skip: hasNumpy ? false : 'numpy missing (set LES_PY)' }, () => {
  let s = 12345; const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const raw = Array.from({ length: 32 * 50 + 7 }, (_, i) => Math.round(2048 + 1500 * Math.sin(i / 3) * rnd()));
  const { windows, leftover } = blocks(raw); assert.equal(leftover, 7);
  windows.push(Array(32).fill(0), Array(32).fill(4095), Array.from({ length: 32 }, (_, i) => (i % 2 ? 4095 : 0)));
  const o = py('oracle', JSON.stringify({ windows }));
  windows.forEach((w, k) => {
    const n = normalize(w); n.forEach((v, i) => assert.ok(Math.abs(v - o.results[k].normalized[i]) <= 1e-12));
    assert.ok(Math.abs(centeredRms(n) - o.results[k].rms) <= 1e-12, `window ${k}`);
  });
  assert.equal(o.results[windows.length - 1].rms, 1); // full-swing square wave
});

test('Exp14 genuine INT8 conversion: int8 I/O, kernels match independent integer math, float parity', { skip: hasTf ? false : 'tensorflow missing (set LES_PY)', timeout: 300_000 }, () => {
  const r = py('int8');
  assert.match(r.runtime, /NOT TFLite Micro/); assert.match(r.data, /synthetic/);
  assert.equal(r.input_dtype, 'int8');
  for (const c of r.int8_kernel_checks) { assert.equal(c.dtype, 'int8'); assert.ok(c.max_lsb_diff <= 1, JSON.stringify(c)); assert.equal(c.samples, 400); }
  assert.ok(r.float_vs_keras_max_abs <= 1e-4);
  assert.ok(r.decision_agreement_int8_vs_float >= 0.98, String(r.decision_agreement_int8_vs_float));
  console.log('TINYML_REPORT', JSON.stringify({ sizes: r.sizes_bytes, acc: r.accuracy, err: r.int8_vs_float_logit_err, sat: r.input_values_saturating_int8 }));
});
