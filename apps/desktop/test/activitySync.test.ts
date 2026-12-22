// Client side of the class-activity sync: consent, cursor, batch body. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasConsent, setConsent, deviceId, pending, batchBody, CURSOR_KEY } from '../src/activitySync.ts';
import type { ActivityEvent } from '../src/activityLog.ts';
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const ev = (t: number, o: Partial<ActivityEvent> = {}): ActivityEvent => ({ t, type: 'unlock', name: 'Asha', cls: 'B', practicum: 3, ...o });

test('nothing is shared until the student agrees; consent can be withdrawn', () => { const s = mem(); assert.equal(hasConsent(s), false); setConsent(s, true); assert.equal(hasConsent(s), true); setConsent(s, false); assert.equal(hasConsent(s), false); });
test('device id is random, stable and hex', () => { const s = mem(); const a = deviceId(s); assert.match(a, /^[0-9a-f]{32}$/); assert.equal(deviceId(s), a); assert.notEqual(deviceId(mem()), a); });
test('only events newer than the cursor are pending, capped at 100', () => {
  const s = mem(); const all = Array.from({ length: 150 }, (_, i) => ev(i + 1)); assert.equal(pending(s, all).length, 100); s.setItem(CURSOR_KEY, '140'); assert.deepEqual(pending(s, all).map((e) => e.t), [141, 142, 143, 144, 145, 146, 147, 148, 149, 150]);
  assert.equal(pending(s, [ev(5, { name: '' })]).length, 0);
});
test('the batch carries only whitelisted fields: no source, circuits or measurements', () => {
  const body = JSON.parse(batchBody(mem(), [{ ...ev(1), source: 'void setup(){}', circuit: '{}' } as ActivityEvent]));
  assert.deepEqual(Object.keys(body.events[0]).sort(), ['cls', 'name', 'practicum', 't', 'type']); assert.doesNotMatch(JSON.stringify(body), /setup|circuit/);
});
test('the web view cannot choose where data goes: the upload is a host command with a packaged endpoint, and CSP stays closed', () => {
  const src = readFileSync(new URL('../src/activitySync.ts', import.meta.url), 'utf8'); assert.doesNotMatch(src, /fetch\(|XMLHttpRequest|sendBeacon|WebSocket|https?:\/\//);
  assert.match(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'), /connect-src ipc: http:\/\/ipc\.localhost;/);
  assert.deepEqual(JSON.parse(readFileSync(new URL('../../../packaging/telemetry.json', import.meta.url), 'utf8')), { url: '', key: '' }); // off by default: no server or key committed
});
