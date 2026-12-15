import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runBlink, loadIntelHex } from '../index.ts';
import { validateSample } from '../../../packages/protocol/index.ts';

const hex = () => readFileSync(new URL('../../../firmware/reference/avr-blink/build/blink.hex', import.meta.url), 'utf8');

test('real avr-gcc firmware toggles D13 every 500 ms of simulated time', () => {
  const r = runBlink({ hex: hex(), runId: 'gateA-avr', seconds: 2.6 });
  assert.ok(r.samples.length >= 5, `expected >=5 transitions, got ${r.samples.length}`);
  // T13: samples now start with the reset state (Z, unknown) and the DDRB write (0 V); the toggles follow
  assert.deepEqual(r.samples.slice(0, 2).map((s) => s.raw), ['Z', '0']);
  const t = r.samples.slice(2).map((s) => Number(BigInt(s.timeNs)) / 1e6); // ms
  for (let i = 1; i < t.length; i++) {
    const dt = t[i] - t[i - 1];
    assert.ok(Math.abs(dt - 500) < 0.5, `interval ${i} = ${dt} ms`); // 0.1% tolerance (loop overhead)
  }
  assert.deepEqual(r.samples.slice(2).map((s) => s.value).slice(0, 4), [5, 0, 5, 0]);
});
test('every emitted sample satisfies the telemetry contract and is firmware-sourced', () => {
  const r = runBlink({ hex: hex(), runId: 'gateA-avr', seconds: 1.2 });
  for (const s of r.samples) { assert.equal(validateSample(s).ok, true); assert.equal(s.source, 'firmware'); assert.equal(s.clock, 'simulation'); }
});
test('simulation is deterministic', () => {
  const a = runBlink({ hex: hex(), runId: 'x', seconds: 1.2 }), b = runBlink({ hex: hex(), runId: 'x', seconds: 1.2 });
  assert.deepEqual(a.samples, b.samples);
});
test('hex loader rejects corrupt input', () => {
  assert.throws(() => loadIntelHex(':10000000FF\n:00000001FF\n'));
  assert.throws(() => loadIntelHex(':020000000000FF\n')); // no EOF
  assert.throws(() => loadIntelHex('garbage'));
});
