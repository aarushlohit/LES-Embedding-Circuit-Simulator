// Class-activity server: validation, ingest auth, dedupe, admin login and dashboard. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
// @ts-ignore plain ESM server file
import { openDb, cleanBatch, createApp, insertRows, hashPassword, checkPassword, esc } from '../../../server/index.mjs';

const DEV = 'a'.repeat(32), KEY = 'k'.repeat(24);
const NOW = 1_800_000_000_000;
const ev = (o: object = {}) => ({ t: NOW, type: 'unlock', name: 'Asha', cls: 'B', practicum: 3, ...o });
async function boot() {
  const db = openDb(':memory:'); db.prepare('INSERT INTO admins VALUES (?,?)').run('teacher', hashPassword('lab-secret-2026'));
  const srv = http.createServer(createApp({ db, ingestKey: KEY, now: () => NOW })); await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(srv.address() as any).port}`; return { db, srv, base };
}

test('cleanBatch keeps valid events, drops bad ones and unknown fields, and rejects a bad device id', () => {
  const rows = cleanBatch({ device: DEV, events: [ev(), ev({ type: 'hack' }), ev({ name: '' }), ev({ cls: 'Z' }), ev({ practicum: 99 }), ev({ t: 5 }), ev({ extra: 'x', source: 'int main(){}' })] }, NOW);
  assert.equal(rows.length, 4); assert.equal(rows[1].cls, ''); assert.equal(rows[2].practicum, null); assert.ok(!('source' in rows[3]) && !('extra' in rows[3]));
  assert.throws(() => cleanBatch({ device: 'nope', events: [] }, NOW)); assert.throws(() => cleanBatch({ device: DEV, events: Array(101).fill(ev()) }, NOW));
});
test('password hashing verifies only the right password', () => { const h = hashPassword('abc-def-ghi-1'); assert.ok(checkPassword('abc-def-ghi-1', h)); assert.ok(!checkPassword('abc-def-ghi-2', h)); assert.ok(!checkPassword('x', 'garbage')); });
test('duplicate uploads of the same event are ignored', () => { const db = openDb(':memory:'); const rows = cleanBatch({ device: DEV, events: [ev()] }, NOW); assert.equal(insertRows(db, rows), 1); assert.equal(insertRows(db, rows), 0); });
test('ingest needs the key; the dashboard needs a login; wrong passwords are refused; names are HTML-escaped', async () => {
  const { srv, base } = await boot();
  try {
    const post = (key: string | null, body: unknown) => fetch(`${base}/v1/events`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { 'X-LES-Key': key } : {}) }, body: JSON.stringify(body) });
    assert.equal((await post(null, { device: DEV, events: [] })).status, 401); assert.equal((await post('wrong-key-wrong-key-xx', { device: DEV, events: [] })).status, 401);
    const ok = await post(KEY, { device: DEV, events: [ev(), ev({ name: '<script>alert(1)</script>', type: 'signin', practicum: undefined })] });
    assert.deepEqual(await ok.json(), { accepted: 2, received: 2 }); assert.equal((await post(KEY, { nope: 1 })).status, 400);
    assert.match(await (await fetch(`${base}/`)).text(), /Sign in/); assert.equal((await fetch(`${base}/export.csv`)).headers.get('content-type')?.startsWith('text/csv'), false);
    const bad = await fetch(`${base}/login`, { method: 'POST', body: 'u=teacher&p=wrong', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }); assert.equal(bad.status, 401);
    const good = await fetch(`${base}/login`, { method: 'POST', body: 'u=teacher&p=lab-secret-2026', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, redirect: 'manual' });
    assert.equal(good.status, 303); const cookie = good.headers.get('set-cookie')!; assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Strict/);
    const html = await (await fetch(`${base}/`, { headers: { cookie: cookie.split(';')[0] } })).text();
    assert.match(html, /Asha/); assert.doesNotMatch(html, /<script>alert/); assert.match(html, /&lt;script&gt;/);
    const csv = await fetch(`${base}/export.csv?cls=B`, { headers: { cookie: cookie.split(';')[0] } }); assert.match(await csv.text(), /time,type,name,batch,practicum,detail,device/);
    assert.equal(esc(`<>&"'`), '&lt;&gt;&amp;&quot;&#39;');
  } finally { srv.close(); }
});
