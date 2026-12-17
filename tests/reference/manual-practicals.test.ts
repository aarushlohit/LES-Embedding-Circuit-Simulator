// 25CS211 lab manual, "6. Expected Outcome" -> executable checks. The manual's own static sketches run UNMODIFIED on the ESP32 board (real clang/wasm).
// Each assertion cites the manual sentence it checks. Where the manual contradicts itself that is asserted AS A DISCREPANCY, not smoothed over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { build, rig, near, skipFor } from '../../packages/sim/test/unseen/kit.ts';
import { STATIC_SKETCHES } from '../../packages/sim/test/fixtures/manual-static.ts';

const skip = skipFor('esp32');
const run = (k: string, sec: number) => { const s = STATIC_SKETCHES[k]; const r = rig('esp32', build('esp32', [], []), (s.includes('Arduino.h') ? '' : '#include <Arduino.h>\n') + s); r.at(sec); return r; };

test('Exp 1 static: "pump runs at a constant 75% speed for 5 s and stops for 5 s"', { skip }, () => {
  const r = run('exp01', 4.5); near(r.avgV(25, 0.5, 4.5), 0.75 * 3.3, 0.1, 'mean pin voltage during ON'); r.at(7); near(r.avgV(25, 5.5, 7), 0, 0.05, 'OFF window');
});
test('Exp 3 static: "every reset reinitializes volatileEnergyUnits back to 100"', { skip }, () => {
  assert.equal(run('exp03', 1).serial()[0], 'Booted. Initial RAM Energy Value: 100'); assert.equal(run('exp03', 1).serial()[0], 'Booted. Initial RAM Energy Value: 100'); // two fresh boots
});
test('Exp 4 static: "well-formed JSON telemetry strings at 1-second intervals"', { skip }, () => {
  const r = run('exp04', 4.5); const l = r.serial(); assert.ok(l.length >= 4 && l.length <= 5, `${l.length} lines in 4.5 s`); for (const x of l) { const j = JSON.parse(x); assert.equal(j.node, 'CS-01'); assert.equal(typeof j.temp_c, 'number'); }
});
test('Exp 6 static: "valid MQTT topic-payload pairs over Serial"', { skip }, () => {
  const l = run('exp06', 4).serial(); assert.ok(l.length >= 1); for (const x of l) { const m = /Topic: (\S+) \| Payload: (.*)$/.exec(x); assert.ok(m, x); JSON.parse(m![2]); }
});
test('Exp 15 static: "ignores the isolated spike (0.85 at Frame 1) and triggers only at Frame 5 after three consecutive frames above 0.80"', { skip }, () => {
  const l = run('exp15', 2).serial(); assert.equal(l.length, 6); l.forEach((x, i) => assert.equal(/Alarm: (\w+)/.exec(x)![1], i === 5 ? 'TRIGGERED' : 'IDLE', x));
});
test('Exp 13 static: DISCREPANCY - the manual text quotes [-0.369, -0.219, ...] but its own sketch computes (x - 107.375) / 20 = [-0.269, -0.119, ...]', { skip }, () => {
  const l = run('exp13', 1).serial()[0]; assert.match(l, /^Normalized Feature Window: \[-0\.269, -0\.119, /);
  const mean = (102 + 105 + 110 + 98 + 120 + 115 + 101 + 108) / 8; near((102 - mean) / 20, -0.26875, 1e-12); // independent arithmetic; the manual's -0.369 is not reproducible from its code
});
