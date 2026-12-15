// T01 regression: an invalid navigator.language such as "C" must not reach Intl. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidLocale, sanitizeNavigatorLocale } from '../src/locale-guard.ts';

test('"C", "C.UTF-8" and empty are invalid BCP 47 tags ("posix" is syntactically valid and harmless); normal tags are valid', () => {
  assert.throws(() => new Intl.NumberFormat('C'), RangeError); // the original failure mode, on this runtime too
  for (const bad of ['C', '', 'C.UTF-8', null, 42]) assert.equal(isValidLocale(bad), false, String(bad));
  for (const ok of ['en-US', 'hi-IN', 'ta', 'de']) assert.equal(isValidLocale(ok), true, ok);
});
test('invalid navigator.language is replaced by a valid locale that Intl accepts', () => {
  const nav: { language?: unknown; languages?: unknown } = { language: 'C', languages: ['C'] };
  const fix = sanitizeNavigatorLocale(nav);
  assert.equal(fix.replaced, true); assert.equal(fix.original, 'C');
  assert.doesNotThrow(() => new Intl.NumberFormat(nav.language as string));
  assert.deepEqual(nav.languages, [nav.language]);
});
test('a valid secondary language is preferred over the runtime default; valid primary is untouched', () => {
  const nav = { language: 'C', languages: ['C', 'hi-IN'] }; sanitizeNavigatorLocale(nav); assert.equal(nav.language, 'hi-IN');
  const ok = { language: 'en-GB', languages: ['en-GB'] }; assert.equal(sanitizeNavigatorLocale(ok).replaced, false); assert.equal(ok.language, 'en-GB');
});
