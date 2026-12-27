// Exp 14 deployment step: the INT8 TFLite network is exported as a C header, compiled by the REAL compilers (avr-gcc for the UNO, clang/WebAssembly
// for the ESP32) and run on the simulated boards. The printed outputs must equal the independent chained fixed-point reference EXACTLY.
// The header is a hand-written integer C port of the TFLite reference kernels - NOT TensorFlow Lite Micro. Synthetic seeded data. Created by AarushLohit.
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { build, rig, skipFor, type Board } from '../../packages/sim/test/unseen/kit.ts';

const PY = process.env.LES_PY ?? 'python3';
const W = fileURLToPath(new URL('../../workers/ml/tinyml.py', import.meta.url));
const hasTf = spawnSync(PY, ['-c', 'import tensorflow']).status === 0;
type Vec = { features: number[]; xq: number[]; expected: number[] };
let cached: { header: string; vectors: Vec[] } | undefined;
const exported = () => cached ??= (() => { const r = spawnSync(PY, [W, 'export'], { encoding: 'utf8', timeout: 300_000 }); assert.equal(r.status, 0, r.stderr.slice(-600)); return JSON.parse(r.stdout.trim().split('\n').pop()!); })();

for (const board of ['uno', 'esp32'] as Board[]) {
  test(`Exp14 deploy: exported INT8 model on the ${board} (real ${board === 'uno' ? 'avr-gcc' : 'clang/wasm'}) reproduces the reference outputs exactly`, { skip: !hasTf ? 'tensorflow missing (set LES_PY)' : skipFor(board) }, () => {
    const { header, vectors } = exported();
    const table = vectors.map((v) => `{${v.features.map((f) => `${Number.isInteger(f) ? f.toFixed(1) : f}f`).join(',')}}`).join(',');
    const src = `${board === 'esp32' ? '#include <Arduino.h>\n' : ''}#include "model.h"
static const float F[${vectors.length}][2] = {${table}};
void setup(){ Serial.begin(115200);
  for (int i = 0; i < ${vectors.length}; i++) { int8_t x[2], y[1]; x[0] = les_quantize(F[i][0]); x[1] = les_quantize(F[i][1]); les_infer(x, y);
    Serial.print(i); Serial.print(','); Serial.print((int)x[0]); Serial.print(','); Serial.print((int)x[1]); Serial.print(','); Serial.println((int)y[0]); } }
void loop(){}
`;
    const r = rig(board, build(board, [], []), src, {}, [{ name: 'model.h', content: header }]);
    r.at(3);
    const lines = r.serial(); assert.equal(lines.length, vectors.length, JSON.stringify(lines));
    lines.forEach((l, i) => { const [idx, x0, x1, y] = l.split(',').map(Number); assert.equal(idx, i);
      assert.deepEqual([x0, x1], vectors[i].xq, `on-device quantisation of vector ${i}`); assert.equal(y, vectors[i].expected[0], `INT8 output of vector ${i}`); });
    assert.ok(vectors.some((v) => v.xq.includes(-128) || v.xq.includes(127)), 'the set includes saturating inputs');
  });
}
