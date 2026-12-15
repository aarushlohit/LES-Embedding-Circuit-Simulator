import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSample, parseSampleLine, isGenuine } from '../index.ts';

const good = { runId: 'r1', channelId: 'gpio.D13', seq: 0, timeNs: '500000000', clock: 'simulation', value: 1, unit: 'V', quality: 'valid', source: 'firmware' };
test('accepts a valid sample', () => assert.equal(validateSample(good).ok, true));
test('rejects NaN / Infinity values', () => {
  assert.equal(validateSample({ ...good, value: NaN }).ok, false);
  assert.equal(validateSample({ ...good, value: Infinity }).ok, false);
});
test('rejects unknown keys, bad enums, bad time', () => {
  assert.equal(validateSample({ ...good, extra: 1 }).ok, false);
  assert.equal(validateSample({ ...good, source: 'magic' }).ok, false);
  assert.equal(validateSample({ ...good, timeNs: '-5' }).ok, false);
  assert.equal(validateSample({ ...good, seq: -1 }).ok, false);
});
test('parseSampleLine bounds size and survives garbage', () => {
  assert.equal(parseSampleLine('{not json').ok, false);
  assert.equal(parseSampleLine('x'.repeat(5000)).ok, false);
  assert.equal(parseSampleLine(JSON.stringify(good)).ok, true);
});
test('mock source is never genuine', () => {
  const s = validateSample({ ...good, source: 'mock' });
  assert.ok(s.ok && !isGenuine(s.value));
});
test('1.1: optional raw logic state is validated (ADR 0008)', () => {
  assert.equal(validateSample({ ...good, raw: 'U' }).ok, true);
  assert.equal(validateSample({ ...good, raw: '10XZWLH-u' }).ok, true);
  assert.equal(validateSample({ ...good, raw: '' }).ok, false);
  assert.equal(validateSample({ ...good, raw: '2' }).ok, false);
  assert.equal(validateSample({ ...good, raw: 'x'.repeat(65) }).ok, false);
});
