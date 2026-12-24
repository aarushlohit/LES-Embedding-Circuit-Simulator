// Start page: guest name handling, honest Google status, lazy loading, dashboard only after continuing. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLASS_CODES, batchLabel, cleanName, greeting, googleAvailable, GOOGLE_UNAVAILABLE_MESSAGE, loadSession, saveSession, clearSession } from '../src/user.ts';
const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
test('names are trimmed, collapsed, stripped of control and markup characters and capped', () => {
  assert.equal(cleanName('  Asha   Rao '), 'Asha Rao'); assert.equal(cleanName('<b>Asha</b>\n'), 'bAsha/b'); assert.equal(cleanName('\u0000\t '), ''); assert.equal(cleanName('x'.repeat(100)).length, 40);
});
test('the greeting is exactly "Welcome, <name>!"', () => { assert.equal(greeting({ name: 'Asha', provider: 'guest' }), 'Welcome, Asha!'); });
test('Google sign-in is offered only in the desktop host, never faked, and no secret is in the UI source', () => {
  assert.equal(googleAvailable(false), false); assert.equal(googleAvailable(true), true); assert.match(GOOGLE_UNAVAILABLE_MESSAGE, /desktop app/);
  assert.doesNotMatch(src('Welcome.tsx') + src('App.tsx') + src('user.ts'), /client_secret|GOCSPX|GOOGLE_CLIENT_SECRET/);
  assert.match(src('Welcome.tsx'), /call<GoogleProfile>\('google_sign_in'\)/);
});
test('the sign-in page is lazy-loaded and the dashboard shell mounts only after a user exists', () => {
  const app = src('App.tsx');
  assert.match(app, /lazy\(\(\) => import\('\.\/Welcome\.tsx'\)\)/); assert.match(app, /if \(!user\) return \(/); assert.match(app, /return <Shell user=\{user\} onSignOut=/);
  assert.match(app, /greeting\(user\)/);
});
test('sign-in persists with the class until sign out; damaged or incomplete data means signing in again', () => {
  const m = new Map<string, string>(); const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
  assert.equal(loadSession(s), null);
  saveSession(s, { name: 'Asha', provider: 'google', email: 'a@example.invalid', cls: 'B' });
  assert.deepEqual(loadSession(s), { name: 'Asha', provider: 'google', email: 'a@example.invalid', cls: 'B' });
  for (const bad of ['{oops', 'null', '{"name":"Asha","provider":"guest"}', '{"name":"","provider":"guest","cls":"B"}', '{"name":"Asha","provider":"admin","cls":"B"}']) { m.set('les.session', bad); assert.equal(loadSession(s), null, bad); }
  m.set('les.userClass', 'B'); saveSession(s, { name: 'Asha', provider: 'guest', cls: 'B' }); clearSession(s); assert.equal(loadSession(s), null); assert.equal(m.has('les.userClass'), false);
});
test('classes A–G are shown as Batch 1–7; the stored key stays the letter so issued codes and saved unlocks keep working', () => {
  assert.deepEqual(CLASS_CODES.map(batchLabel), ['Batch 1', 'Batch 2', 'Batch 3', 'Batch 4', 'Batch 5', 'Batch 6', 'Batch 7']);
  assert.equal(batchLabel(''), ''); assert.equal(batchLabel(undefined), ''); assert.equal(batchLabel('Z'), '');
  for (const f of ['Welcome.tsx', 'App.tsx', 'CodeGate.tsx', 'AdminPanel.tsx', 'recordDoc.ts']) assert.doesNotMatch(src(f), /Class \$?\{|>Class<|your class\b/, f);
});
