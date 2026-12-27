// Firestore rules for student activity written by the app itself: exact shape, own account, create-only, admins read. LOCAL EMULATOR only. Created by AarushLohit.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
const HOST = process.env.FIRESTORE_EMULATOR_HOST; if (!HOST) { console.error('FIRESTORE_EMULATOR_HOST not set: run through `firebase emulators:exec`'); process.exit(1); }
const P = 'demo-les', root = `projects/${P}/databases/(default)/documents`, base = `http://${HOST}/v1/${root}`;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (uid, claims = {}) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ iss: `https://securetoken.google.com/${P}`, aud: P, sub: uid, user_id: uid, auth_time: 1, iat: 1, exp: 4e9, firebase: { sign_in_provider: 'anonymous' }, ...claims })}.`;
const V = (v) => typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : { integerValue: String(v) };
const post = async (path, auth, body) => { const r = await fetch(`http://${HOST}/v1/${root}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) }, body: JSON.stringify(body) }); return { s: r.status, j: await r.json().catch(() => null) }; };
const get = async (p, auth) => (await fetch(`${base}/${p}`, { headers: auth ? { authorization: `Bearer ${auth}` } : {} })).status;
const NOW = Date.now(); let n = 0;
const ev = (uid, o = {}, drop = []) => { const f = { uid, device: 'a'.repeat(32), t: NOW, type: 'unlock', name: 'Asha', cls: 'B', practicum: 3, detail: '', verified: false, ...o }; for (const k of drop) delete f[k]; return f; };
/** The same request the app sends (src-tauri/src/activity_store.rs). */
const write = (fields, id = `app-${++n}`, serverTime = true) => ({ update: { name: `${root}/activity/${id}`, fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, V(v)])) }, currentDocument: { exists: false }, ...(serverTime ? { updateTransforms: [{ fieldPath: 'received', setToServerValue: 'REQUEST_TIME' }] } : {}) });
const add = async (auth, ...w) => (await post(':commit', auth, { writes: w })).s;
before(async () => { await fetch(`${base}/admins/teacher1`, { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' }, body: JSON.stringify({ fields: { note: V('added in the console') } }) }); });

test('an anonymous copy of LES can add well-formed events, ten at a time', async () => {
  assert.equal(await add(tok('u1'), write(ev('u1'))), 200); assert.equal(await add(tok('u1'), ...Array.from({ length: 10 }, (_, i) => write(ev('u1', { t: NOW - i })))), 200);
  for (const type of ['signin', 'unlock', 'wrong-code', 'practicum-start', 'record-export', 'example-open', 'exam-start', 'exam-report', 'exam-finish']) assert.equal(await add(tok('u1'), write(ev('u1', { type, practicum: 0, cls: '' }))), 200, type);
});
test('malformed, oversized, extra or incomplete events are refused', async () => {
  for (const o of [{ type: 'hack' }, { name: '' }, { name: 'x'.repeat(41) }, { detail: 'x'.repeat(121) }, { cls: 'Z' }, { practicum: 16 }, { practicum: -1 }, { t: 5 }, { t: NOW + 2 * 864e5 }, { t: 'now' }, { device: 'x' }, { source: 'void setup(){}' }]) assert.notEqual(await add(tok('u1'), write(ev('u1', o))), 200, JSON.stringify(o));
  for (const k of ['uid', 'device', 't', 'type', 'name', 'cls', 'practicum', 'detail', 'verified']) assert.notEqual(await add(tok('u1'), write(ev('u1', {}, [k]))), 200, `without ${k}`);
  assert.notEqual(await add(tok('u1'), write(ev('u1'), undefined, false)), 200, 'without the server time');
});
test('nobody writes for another account, marks an event verified, or writes without an account', async () => {
  assert.notEqual(await add(tok('u1'), write(ev('u2'))), 200); assert.notEqual(await add(tok('u1'), write(ev('u1', { verified: true }))), 200); assert.notEqual(await add(undefined, write(ev('u1'))), 200);
});
test('an event cannot be changed or sent twice', async () => {
  assert.equal(await add(tok('u1'), write(ev('u1'), 'app-once')), 200); assert.notEqual(await add(tok('u1'), write(ev('u1', { name: 'Ravi' }), 'app-once')), 200);
  const w = write(ev('u1', { name: 'Ravi' }), 'app-once'); delete w.currentDocument; assert.notEqual(await add(tok('u1'), w), 200); assert.equal(await get('activity/app-once', tok('u1')), 200, 'the app uses this to see that an event arrived');
});
const query = (auth) => post(':runQuery', auth, { structuredQuery: { from: [{ collectionId: 'activity' }], orderBy: [{ field: { fieldPath: 'received' }, direction: 'DESCENDING' }], limit: 3000 } });
test('the class list opens for admins only: by claim or by the owner listing them in the console', async () => {
  for (const a of [tok('teacher1'), tok('x', { admin: true }), tok('y', { role: 'admin' })]) { const r = await query(a); assert.equal(r.s, 200, JSON.stringify(r.j)?.slice(0, 200)); assert.ok(r.j.filter((d) => d.document).length >= 12); }
  for (const a of [tok('u1'), tok('teacher2'), tok('z', { admin: 'true' }), undefined]) assert.notEqual((await query(a)).s, 200);
});
test('nobody can make themselves an admin, and each account sees only its own admin entry', async () => {
  for (const a of [tok('u1'), tok('teacher1'), tok('x', { admin: true })]) assert.notEqual((await post(':commit', a, { writes: [{ update: { name: `${root}/admins/u1`, fields: { note: V('me') } } }] })).s, 200);
  assert.equal(await get('admins/teacher1', tok('teacher1')), 200); assert.equal(await get('admins/teacher1', tok('u1')), 403);
});
