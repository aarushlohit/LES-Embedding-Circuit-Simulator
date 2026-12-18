// Firestore rules tests against the LOCAL EMULATOR (no cloud project, no credentials). Run: npm run test:firebase. Created by AarushLohit.
// The emulator accepts unsigned ID tokens, so identities (anonymous, user, admin claim) are minted here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
const HOST = process.env.FIRESTORE_EMULATOR_HOST;
if (!HOST) { console.error('FIRESTORE_EMULATOR_HOST not set: run through `firebase emulators:exec`'); process.exit(1); }
const P = 'demo-les'; const base = `http://${HOST}/v1/projects/${P}/databases/(default)/documents`;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (uid, claims = {}) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ iss: `https://securetoken.google.com/${P}`, aud: P, sub: uid, user_id: uid, auth_time: 1, iat: 1, exp: 4e9, firebase: { sign_in_provider: 'google.com' }, ...claims })}.`;
const F = (v) => typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : { integerValue: String(v) };
const doc = (o) => ({ fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v instanceof Date ? { timestampValue: v.toISOString() } : v === 'SERVER' ? { timestampValue: '2099-01-01T00:00:00Z' } : F(v)])) });
async function req(method, path, auth, body) {
  const r = await fetch(`${base}/${path}`, { method, headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return r.status;
}
const admin = tok('adm', { admin: true }), user = tok('u1'), other = tok('u2');
const future = new Date(Date.now() + 864e5), past = new Date(Date.now() - 864e5);
const ann = (o = {}) => doc({ title: 'Release', body: 'text', category: 'release', published: true, expiresAt: future, ...o });

test('default deny: unknown collections cannot be read or written, signed in or not', async () => {
  for (const a of [undefined, user, admin]) { assert.equal(await req('GET', 'projects/x', a), 403); assert.equal(await req('PATCH', 'projects/x', a, doc({ name: 'secret circuit' })), 403); }
});
test('announcements: only admins write; nobody else, including signed-in users', async () => {
  assert.equal(await req('PATCH', 'announcements/a1', admin, ann()), 200);
  assert.equal(await req('PATCH', 'announcements/a2', user, ann()), 403);
  assert.equal(await req('PATCH', 'announcements/a2', undefined, ann()), 403);
  assert.equal(await req('PATCH', 'announcements/a3', tok('adm2', { admin: 'true' }), ann()), 403, 'a string claim is not the admin claim');
});
test('announcements: anonymous clients read published unexpired messages only', async () => {
  await req('PATCH', 'announcements/pub', admin, ann()); await req('PATCH', 'announcements/draft', admin, ann({ published: false })); await req('PATCH', 'announcements/old', admin, ann({ expiresAt: past }));
  assert.equal(await req('GET', 'announcements/pub', undefined), 200);
  assert.equal(await req('GET', 'announcements/draft', undefined), 403);
  assert.equal(await req('GET', 'announcements/old', undefined), 403);
});
test('announcements: executable or unknown fields and oversized text are refused even for admins', async () => {
  assert.equal(await req('PATCH', 'announcements/x1', admin, ann({ command: 'rm -rf /' })), 403);
  assert.equal(await req('PATCH', 'announcements/x2', admin, ann({ title: 'x'.repeat(121) })), 403);
  assert.equal(await req('PATCH', 'announcements/x3', admin, ann({ category: 'force-update' })), 403);
});
const ev = (o = {}) => doc({ installationId: 'u1', event: 'run_started', appVersion: '0.1.0', ts: 'SERVER', ...o });
test('telemetry: create-only for the own installation id; never readable, editable or deletable, even by admins', async () => {
  // the emulator evaluates request.time as the real server time; the rules compare against it, so use a server timestamp transform
  const body = { writes: [{ update: { name: `projects/${P}/databases/(default)/documents/telemetry/e1`, fields: ev().fields }, updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }], currentDocument: { exists: false } }] };
  const commit = async (a, b) => (await fetch(`http://${HOST}/v1/projects/${P}/databases/(default)/documents:commit`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${a}` }, body: JSON.stringify(b) })).status;
  assert.equal(await commit(user, body), 200, 'own event with server time is accepted');
  const forged = structuredClone(body); forged.writes[0].update.name = forged.writes[0].update.name.replace('e1', 'e2'); forged.writes[0].update.fields.installationId = { stringValue: 'u2' };
  assert.equal(await commit(user, forged), 403, 'another installation id is refused');
  assert.equal(await req('GET', 'telemetry/e1', user), 403); assert.equal(await req('GET', 'telemetry/e1', admin), 403);
  assert.equal(await req('DELETE', 'telemetry/e1', admin), 403);
  const anon = structuredClone(body); anon.writes[0].update.name = anon.writes[0].update.name.replace('e1', 'e3');
  assert.ok([401, 403].includes(await (async () => (await fetch(`http://${HOST}/v1/projects/${P}/databases/(default)/documents:commit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(anon) })).status)()), 'unauthenticated create is refused');
});
test('telemetry: forbidden payload fields (source code, paths, project names) are refused', async () => {
  const commit = async (fields) => (await fetch(`http://${HOST}/v1/projects/${P}/databases/(default)/documents:commit`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${user}` }, body: JSON.stringify({ writes: [{ update: { name: `projects/${P}/databases/(default)/documents/telemetry/f${Math.random().toString(36).slice(2)}`, fields }, updateTransforms: [{ fieldPath: 'ts', setToServerValue: 'REQUEST_TIME' }] }] }) })).status;
  for (const bad of ['source', 'circuit', 'projectName', 'path', 'token']) assert.equal(await commit({ ...ev().fields, [bad]: { stringValue: 'x' } }), 403, bad);
  assert.equal(await commit(ev().fields), 200);
});
