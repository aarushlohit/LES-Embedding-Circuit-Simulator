// Firestore rules for the central dashboard: roles, class-scoped faculty access, forged writes, consent, deletion. LOCAL EMULATOR only. Created by AarushLohit.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
const HOST = process.env.FIRESTORE_EMULATOR_HOST;
if (!HOST) { console.error('FIRESTORE_EMULATOR_HOST not set: run through `firebase emulators:exec`'); process.exit(1); }
const P = 'demo-les'; const base = `http://${HOST}/v1/projects/${P}/databases/(default)/documents`;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (uid, claims = {}) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ iss: `https://securetoken.google.com/${P}`, aud: P, sub: uid, user_id: uid, auth_time: 1, iat: 1, exp: 4e9, email_verified: true, firebase: { sign_in_provider: 'google.com' }, ...claims })}.`;
const V = (v) => Array.isArray(v) ? { arrayValue: { values: v.map(V) } } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : { integerValue: String(v) };
const doc = (o) => ({ fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === 'NOW' ? { timestampValue: '2099-01-01T00:00:00Z' } : V(v)])) });
async function req(method, path, auth, body) { const r = await fetch(`${base}/${path}`, { method, headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) }, body: body ? JSON.stringify(body) : undefined }); return r.status; }
// writes with `ts` = server REQUEST_TIME (how the real client must write it)
async function putConsent(auth, uid, fields) {
  const body = { writes: [{ update: { name: `projects/${P}/databases/(default)/documents/consent/${uid}`, fields: doc(fields).fields }, updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }] }] };
  return (await fetch(`http://${HOST}/v1/projects/${P}/databases/(default)/documents:commit`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${auth}` }, body: JSON.stringify(body) })).status;
}
const OWNER = 'owner'; // the emulator's rules bypass: stands in for the server-side API (Admin SDK)
const seed = (path, o) => req('PATCH', path, OWNER, doc(o));
const student = (u) => tok(u, { role: 'student' }), fac = (u) => tok(u, { role: 'faculty' }), adm = tok('root', { role: 'admin' });

before(async () => {
  await seed('classes/B', { name: 'Class B', facultyUids: ['fB'] }); await seed('classes/C', { name: 'Class C', facultyUids: ['fC'] });
  await seed('enrollments/s1', { cls: 'B' }); await seed('enrollments/s2', { cls: 'C' });
  await seed('activity/e1', { uid: 's1', cls: 'B', type: 'unlock', practicum: 3, verified: false }); await seed('activity/e2', { uid: 's2', cls: 'C', type: 'unlock', practicum: 3, verified: false });
  await seed('installs/i1', { os: 'linux', appVersion: '0.1.0' }); await seed('crashes/c1', { category: 'panic' }); await seed('audit/a1', { action: 'export' });
});

test('a student reads only their own activity and enrollment', async () => {
  assert.equal(await req('GET', 'activity/e1', student('s1')), 200); assert.equal(await req('GET', 'activity/e2', student('s1')), 403);
  assert.equal(await req('GET', 'enrollments/s1', student('s1')), 200); assert.equal(await req('GET', 'enrollments/s2', student('s1')), 403);
});
test('cross-class denial: faculty read their own class only; a faculty member not listed in any class sees nothing', async () => {
  assert.equal(await req('GET', 'activity/e1', fac('fB')), 200); assert.equal(await req('GET', 'activity/e2', fac('fB')), 403);
  assert.equal(await req('GET', 'enrollments/s2', fac('fB')), 403); assert.equal(await req('GET', 'classes/C', fac('fB')), 403); assert.equal(await req('GET', 'classes/B', fac('fB')), 200);
  assert.equal(await req('GET', 'activity/e1', fac('nobody')), 403);
});
test('roles come from server-assigned claims only: a student, a string claim, a missing claim or an unsigned-in caller are not faculty or admin', async () => {
  assert.equal(await req('GET', 'activity/e1', tok('fB', { role: 'student' })), 403, 'faculty uid with student role');
  assert.equal(await req('GET', 'activity/e1', tok('fB', { role: 'Faculty' })), 403); assert.equal(await req('GET', 'activity/e1', tok('fB')), 403); assert.equal(await req('GET', 'activity/e1'), 403);
  assert.equal(await req('GET', 'installs/i1', student('s1')), 403); assert.equal(await req('GET', 'installs/i1', fac('fB')), 403);
});
test('admins read everything the dashboard shows; faculty and students cannot read installs, crashes or the audit log', async () => {
  for (const p of ['activity/e1', 'activity/e2', 'enrollments/s2', 'classes/C', 'installs/i1', 'crashes/c1', 'audit/a1']) assert.equal(await req('GET', p, adm), 200, p);
  for (const p of ['crashes/c1', 'audit/a1']) for (const a of [student('s1'), fac('fB')]) assert.equal(await req('GET', p, a), 403, p);
});
test('forged events and completion claims: no client, whatever its role, can create or edit activity, enrollments, installs, crashes or audit entries', async () => {
  const ev = doc({ uid: 's1', cls: 'B', type: 'record-export', practicum: 3, verified: true });
  for (const a of [student('s1'), fac('fB'), adm, undefined]) {
    for (const p of ['activity/forged', 'enrollments/s1', 'installs/x', 'crashes/x', 'audit/x', 'adminNotices/x']) assert.equal(await req('PATCH', p, a, ev), 403, p);
  }
  assert.equal(await req('PATCH', 'activity/e1', student('s1'), doc({ uid: 's1', cls: 'C', type: 'unlock', verified: true })), 403, 'cannot move own event to another class or mark it verified');
});
test('class lists: only admins write them, with a strict shape', async () => {
  assert.equal(await req('PATCH', 'classes/D', adm, doc({ name: 'Class D', facultyUids: ['f1'] })), 200);
  assert.equal(await req('PATCH', 'classes/D', fac('fB'), doc({ name: 'x', facultyUids: ['fB'] })), 403); assert.equal(await req('PATCH', 'classes/D', student('s1'), doc({ name: 'x', facultyUids: ['s1'] })), 403);
  assert.equal(await req('PATCH', 'classes/E', adm, doc({ name: 'Class E', facultyUids: [], extra: 'x' })), 403);
});
test('consent: a verified student writes only their own record (withdrawal included); nobody else can', async () => {
  const c = (g, x = {}) => ({ granted: g, version: 1, ts: 'NOW', ...x });
  assert.equal(await putConsent(student('s1'), 's1', c(true)), 200); assert.equal(await putConsent(student('s1'), 's1', c(false)), 200, 'withdrawal');
  assert.equal(await putConsent(student('s2'), 's1', c(true)), 403); assert.equal(await putConsent(fac('fB'), 's1', c(true)), 403); assert.equal(await putConsent(adm, 's1', c(true)), 403, 'admins cannot consent for a student');
  assert.equal(await putConsent(tok('s1', { role: 'student', email_verified: false }), 's1', c(true)), 403, 'unverified email');
  assert.equal(await putConsent(student('s1'), 's1', c(true, { role: 'admin' })), 403, 'no extra fields');
  assert.equal(await req('PATCH', 'consent/s1', student('s1'), doc({ granted: true, version: 1, ts: 'NOW' })), 403, 'client-chosen time is refused');
  assert.equal(await req('GET', 'consent/s1', fac('fB')), 403); assert.equal(await req('GET', 'consent/s1', student('s1')), 200);
});
test('deletion: a student can erase their own events and consent; others cannot; faculty cannot delete student data', async () => {
  await seed('activity/del1', { uid: 's1', cls: 'B', type: 'signin' }); await seed('activity/del2', { uid: 's2', cls: 'C', type: 'signin' });
  assert.equal(await req('DELETE', 'activity/del2', student('s1')), 403); assert.equal(await req('DELETE', 'activity/del1', fac('fB')), 403);
  assert.equal(await req('DELETE', 'activity/del1', student('s1')), 200); assert.equal(await req('DELETE', 'activity/del2', adm), 200);
  assert.equal(await req('DELETE', 'consent/s1', student('s1')), 200);
});
