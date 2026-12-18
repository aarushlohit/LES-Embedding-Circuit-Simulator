// Settings → Updates state machine. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initial, reduce, percent, fmtBytes, type Check } from '../src/updaterState.ts';
const avail: Check = { state: 'available', current: '0.1.0', version: '0.2.0', notes: 'n' };
test('check -> available -> download -> progress -> ready; versions and notes are kept', () => {
  let s = reduce(initial, { t: 'checking' }); assert.equal(s.phase, 'checking'); s = reduce(s, { t: 'checked', c: avail }); assert.equal(s.phase, 'available'); assert.equal(s.check?.version, '0.2.0');
  s = reduce(s, { t: 'download-start' }); s = reduce(s, { t: 'progress', downloaded: 50, total: 200 }); assert.equal(percent(s), 25); s = reduce(s, { t: 'ready' }); assert.equal(s.phase, 'ready');
});
test('progress outside a download is ignored; cancel returns to available', () => {
  assert.equal(reduce({ ...initial, phase: 'idle' }, { t: 'progress', downloaded: 9, total: 10 }).downloaded, 0);
  let s = reduce(reduce({ ...initial, check: avail, phase: 'available' }, { t: 'download-start' }), { t: 'progress', downloaded: 5, total: null }); assert.equal(percent(s), null); s = reduce(s, { t: 'cancelled' }); assert.equal(s.phase, 'available'); assert.equal(s.downloaded, 0);
});
test('offline and error results are failures with the message; disabled and up-to-date are not', () => {
  assert.equal(reduce(initial, { t: 'checked', c: { state: 'offline', current: '0.1.0', message: 'offline' } }).phase, 'failed');
  assert.equal(reduce(initial, { t: 'checked', c: { state: 'error', current: '0.1.0', message: 'bad sig' } }).error, 'bad sig');
  assert.equal(reduce(initial, { t: 'checked', c: { state: 'disabled', current: '0.1.0', message: 'dev build' } }).phase, 'idle');
  assert.equal(reduce(initial, { t: 'checked', c: { state: 'up-to-date', current: '0.1.0' } }).phase, 'idle');
});
test('byte formatting; wiring: install needs a confirmation dialog and the host demands confirmed=true', async () => {
  assert.equal(fmtBytes(2048), '2 KiB'); assert.equal(fmtBytes(5 * 1048576), '5.0 MiB');
  const { readFileSync } = await import('node:fs'); const ui = readFileSync(new URL('../src/Settings.tsx', import.meta.url), 'utf8');
  assert.match(ui, /window\.confirm\(`Install version/); assert.match(ui, /window\.confirm\(`Download/); assert.match(ui, /confirmed: true/); assert.doesNotMatch(ui, /tauri-apps\/api\/event/);
});
