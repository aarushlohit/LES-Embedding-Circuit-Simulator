// Tolerances fixed before running: RMS/normalize vs numpy 1e-12; INT8 network vs independent chained fixed-point
// reference: exact (T17; was <= 1 LSB per layer with interpreter intermediates); float TFLite vs Keras 1e-4; INT8/float decision agreement >= 0.98.
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { normalize, centeredRms, blocks } from '../../packages/dsp/index.ts';

const PY = process.env.LES_PY ?? 'python3';
const W = fileURLToPath(new URL('../../workers/ml/tinyml.py', import.meta.url));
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

test('Exp14 genuine INT8 conversion: whole network equals an independent chained fixed-point reference; quant params per spec', { skip: hasTf ? false : 'tensorflow missing (set LES_PY)', timeout: 300_000 }, () => {
  const r = py('int8');
  assert.match(r.runtime, /NOT TFLite Micro/); assert.match(r.data, /synthetic/);
  assert.equal(r.input_dtype, 'int8'); assert.equal(r.output_dtype, 'int8');
  assert.deepEqual(r.ops, ['FULLY_CONNECTED', 'FULLY_CONNECTED'], 'exactly two integer FC ops, no float fallbacks or (de)quantize ops');
  assert.equal(r.requant_self_test, 'ok');
  for (const c of r.int8_layer_checks) {
    assert.equal(c.weight_dtype, 'int8'); assert.equal(c.bias_dtype, 'int32'); assert.equal(c.out_dtype, 'int8');
    assert.equal(c.weight_zero_points_all_zero, true, 'int8 weights are symmetric (zero point 0)');
    assert.equal(c.bias_zero_points_all_zero, true);
    assert.ok(c.bias_scale_rel_err <= 1e-6, `bias scale must equal input_scale*weight_scale: ${c.bias_scale_rel_err}`);
  }
  // T17: chained reference from the quantised input only, 400 test samples + 5 saturating probes, EXACT equality
  assert.equal(r.chained_reference.samples, 405); assert.ok(r.chained_reference.saturating_probes >= 3);
  assert.equal(r.chained_reference.mismatches, 0, JSON.stringify(r.chained_reference.first_mismatch));
  assert.match(r.chained_reference.kernels, /BUILTIN_REF/);
  console.log('TINYML_ROUNDING', JSON.stringify(r.rounding_variants), 'DEFAULT_PATH', JSON.stringify(r.default_interpreter_path));
  assert.ok(r.float_vs_keras_max_abs <= 1e-4);
  assert.ok(r.decision_agreement_int8_vs_float >= 0.98, String(r.decision_agreement_int8_vs_float));
  assert.match(r.synthetic_fixture_accuracy.note, /SYNTHETIC/); assert.equal(r.accuracy, undefined, 'never report unlabelled accuracy');
  console.log('TINYML_REPORT', JSON.stringify({ sizes: r.sizes_bytes, synthetic_acc: r.synthetic_fixture_accuracy, err: r.int8_vs_float_logit_err, sat: r.input_values_saturating_int8 }));
});
