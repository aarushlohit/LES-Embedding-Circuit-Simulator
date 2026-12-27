// Tolerances fixed in advance: with -icount, esp_timer within 0.1% of 1 s, timer ISR 1000 +/- 2, runs bit-identical.
// Determinism (two runs agree) is a property of QEMU -icount, NOT evidence of ESP32 hardware timing accuracy.
// "Pinned" tests record CURRENTLY OBSERVED unsupported behavior; they fail if QEMU changes, forcing re-evaluation.
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileSketch, runImage as run, bins, type EspRun } from '../index.ts';
// T14: every run must have ended by the planned timeout; a QEMU exit or crash would make "no output" meaningless.
const runImage = (bin: string, s?: number): EspRun => { const r = run(bin, s); assert.equal(r.reason, 'timeout', `QEMU ended early (exit ${r.exit}, signal ${r.signal}): ${r.stderr}`); return r; };

const have = !spawnSync(bins.cli(), ['version']).error && !spawnSync(bins.qemu(), ['--version']).error;
const skip = have ? false : 'arduino-cli/esp32 core or Espressif QEMU missing';
const sketch = fileURLToPath(new URL('../probe', import.meta.url));
let noadc: string, full: string;
if (have) {
  const a = mkdtempSync(join(tmpdir(), 'les-espb-')), b = mkdtempSync(join(tmpdir(), 'les-espb-'));
  const r1 = compileSketch(sketch, a, ['LES_SKIP_ADC']); const r2 = compileSketch(sketch, b);
  if (!r1.ok || !r2.ok) throw new Error(r1.log + r2.log);
  noadc = join(a, 'probe.ino.merged.bin'); full = join(b, 'probe.ino.merged.bin');
}

test('ESP32 real firmware boots in QEMU and prints over UART', { skip, timeout: 120_000 }, () => {
  const r = runImage(noadc); assert.equal(r.kv.boot, '1'); assert.equal(r.kv.done, '1');
});
test('ESP32 timers: deterministic under -icount and within tolerance', { skip, timeout: 120_000 }, () => {
  const a = runImage(noadc).kv, b = runImage(noadc).kv;
  assert.deepEqual([a.esp_timer_us, a.timer_isr, a.millis], [b.esp_timer_us, b.timer_isr, b.millis]);
  assert.ok(Math.abs(+a.esp_timer_us - 1e6) <= 1000, a.esp_timer_us);
  assert.ok(Math.abs(+a.timer_isr - 1000) <= 2, a.timer_isr);
});
test('PINNED unsupported: GPIO output/enable registers do not retain state', { skip, timeout: 120_000 }, () => {
  const k = runImage(noadc).kv;
  assert.equal(k.gpio_out, '0x00000000'); assert.equal(k.gpio_enable, '0x00000000');
});
test('PINNED unsupported: LEDC PWM duty not retained (stub device)', { skip, timeout: 120_000 }, () => {
  const k = runImage(noadc).kv; assert.equal(k.ledc_attach, '1'); assert.equal(k.ledc_read, '0');
});
test('PINNED unsupported: analogRead(34) never returns (no SAR ADC model)', { skip, timeout: 120_000 }, () => {
  const k = runImage(full, 25).kv; assert.equal(k.timer_isr !== undefined, true); assert.equal(k.adc34_raw, undefined); assert.equal(k.done, undefined);
});
test('runner reports a QEMU that exits early instead of treating silence as a result', { skip, timeout: 60_000 }, () => {
  const r = run(fileURLToPath(new URL('../probe/probe.ino', import.meta.url)), 10); // not a flash image: QEMU must refuse or fail fast
  assert.notEqual(r.reason, 'timeout', 'a non-image must not look like a normal run'); assert.deepEqual(r.kv, {});
});
