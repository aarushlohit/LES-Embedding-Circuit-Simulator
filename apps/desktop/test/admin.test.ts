// Admin panel: local activity log + admin sign-in. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appendEvent, readEvents, summarize, eventsToCsv, clearEvents, MAX_EVENTS, type ActivityEvent } from '../src/activityLog.ts';
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), raw: m }; };
const ev = (o: Partial<ActivityEvent>): ActivityEvent => ({ t: 1000, type: 'signin', name: 'Asha', cls: 'B', ...o });

test('events persist, survive corrupt storage, and are capped', () => {
  const s = mem(); assert.deepEqual(readEvents(s), []); appendEvent(s, ev({})); assert.equal(readEvents(s).length, 1);
  s.setItem('les.activity', '{oops'); assert.deepEqual(readEvents(s), []); s.setItem('les.activity', '[1,{"t":1,"type":"signin"}]'); assert.equal(readEvents(s).length, 1);
  clearEvents(s); for (let i = 0; i < MAX_EVENTS + 5; i++) appendEvent(s, ev({ t: i })); const all = readEvents(s); assert.equal(all.length, MAX_EVENTS); assert.equal(all[0].t, 5);
});
test('per-student summary counts sign-ins, unlocks (unique, sorted), exports and wrong codes', () => {
  const rows = summarize([ev({ t: 1 }), ev({ t: 2, type: 'unlock', practicum: 5 }), ev({ t: 3, type: 'unlock', practicum: 2 }), ev({ t: 4, type: 'unlock', practicum: 5 }), ev({ t: 5, type: 'wrong-code', practicum: 3 }), ev({ t: 6, type: 'record-export', practicum: 2 }), ev({ t: 7, name: 'Ravi', cls: 'A' })]);
  assert.equal(rows.length, 2); assert.equal(rows[0].name, 'Ravi'); const a = rows[1];
  assert.deepEqual([a.signins, a.unlocked, a.exports, a.wrong, a.lastSeen], [1, [2, 5], 1, 1, 6]);
});
test('CSV escapes quotes/commas and neutralises spreadsheet formulas', () => {
  const csv = eventsToCsv([ev({ name: '=HYPERLINK("x")', detail: 'a,b' })]);
  assert.match(csv, /'=HYPERLINK\(""x""\)/); assert.match(csv, /"a,b"/); assert.match(csv.split('\n')[0], /^time,type,name,batch,practicum,detail$/);
});
test('the admin panel signs in through the host and cannot create admins', () => {
  const panel = readFileSync(new URL('../src/AdminPanel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /call<string>\('admin_sign_in'/);
  assert.doesNotMatch(panel, /createAdmin|Create admin|adminAuth|les\.admin/);
});
test('no credentials are built into the source, and the log never takes source code or circuits', () => {
  const src = readFileSync(new URL('../src/AdminPanel.tsx', import.meta.url), 'utf8') + readFileSync(new URL('../src/activityLog.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /password\s*[:=]\s*['"][^'"]{4,}['"]/i); assert.doesNotMatch(src, /fetch\(|XMLHttpRequest|sendBeacon|WebSocket/);
});
