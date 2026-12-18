// Start page: guest name handling, honest Google status, lazy loading, dashboard only after continuing. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanName, greeting, googleAvailable, GOOGLE_UNAVAILABLE_MESSAGE } from '../src/user.ts';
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
  assert.match(app, /lazy\(\(\) => import\('\.\/Welcome\.tsx'\)\)/); assert.match(app, /if \(!user\) return \(/); assert.match(app, /return <Shell user=\{user\} \/>/);
  assert.match(app, /greeting\(user\)/);
});
