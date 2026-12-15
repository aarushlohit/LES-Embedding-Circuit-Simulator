// Tolerances fixed in advance: with -icount, esp_timer within 0.1% of 1 s, timer ISR 1000 +/- 2, runs bit-identical.
// "Pinned" tests record CURRENTLY OBSERVED unsupported behavior; they fail if QEMU changes, forcing re-evaluation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileSketch, runImage, bins } from '../index.ts';

const have = !spawnSync(bins.cli(), ['version']).error && !spawnSync(bins.qemu(), ['--version']).error;
const skip = have ? false : 'arduino-cli/esp32 core or Espressif QEMU missing';
const sketch = new URL('../probe', import.meta.url).pathname;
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
