// T16 regression tests: circuit import hardening (Codex X-M9, Claude C-L3). Created by AarushLohit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importWokwi, exportWokwi, LIMITS } from '../index.ts';

const part = (o: Record<string, unknown> = {}) => ({ type: 'wokwi-led', id: 'led1', top: 0, left: 0, attrs: { color: 'red' }, ...o });
const doc = (parts: unknown[] = [part()], connections: unknown[] = [], extra: Record<string, unknown> = {}) => JSON.stringify({ version: 1, parts, connections, ...extra });
const codes = (t: string) => { const r = importWokwi(t); return { ok: r.ok, codes: r.diagnostics.map((d) => d.code), r }; };

test('size limit counts UTF-8 bytes, not UTF-16 code units', () => {
  const pad = 'é'.repeat(Math.floor(LIMITS.maxBytes / 2) + 10); // < maxBytes code units, > maxBytes bytes
  const t = doc([part()], [], { note: pad });
  assert.ok(t.length < LIMITS.maxBytes);
  assert.deepEqual(codes(t).codes, ['E_TOO_LARGE']);
});

test('UTF-8 BOM is stripped with a warning, not a syntax error', () => {
  const r = codes('﻿' + doc());
  assert.equal(r.ok, true); assert.ok(r.codes.includes('W_BOM'));
});

test('duplicate keys are rejected with position, including escaped spellings', () => {
  const r = codes('{"version":1,"parts":[],"connections":[],"parts":[]}');
  assert.equal(r.ok, false); assert.equal(r.codes[0], 'E_DUP_KEY'); assert.equal(r.r.diagnostics[0].line, 1);
  assert.equal(codes('{"version":1,"parts":[{"id":"a","\\u0069d":"b"}],"connections":[]}').codes[0], 'E_DUP_KEY');
});

test('depth and node budgets are enforced before JSON.parse allocates', () => {
  const deep = '{"version":1,"parts":[],"connections":[],"x":' + '['.repeat(5000) + ']'.repeat(5000) + '}';
  assert.equal(codes(deep).codes[0], 'E_DEPTH');
  const many = '{"version":1,"parts":[],"connections":[],"x":[' + '0,'.repeat(LIMITS.maxNodes) + '0]}';
  assert.equal(codes(many).codes[0], 'E_TOO_MANY_NODES');
});

test('registry, pin and attribute lookups use own properties only', () => {
  assert.deepEqual(codes(doc([part({ type: 'toString' })])).codes, ['E_UNKNOWN_TYPE']);
  assert.deepEqual(codes(doc([part(), { type: 'wokwi-resistor', id: 'r1', top: 0, left: 0, attrs: {} }], [['led1:constructor', 'r1:1']])).codes, ['E_UNKNOWN_PIN']);
  const a = codes(doc([part({ attrs: { hasOwnProperty: 'x' } })]));
  assert.ok(a.codes.includes('W_ATTR'), a.codes.join());
});

test('attrs, rotation, colour, route and connection arity are validated', () => {
  assert.ok(codes(doc([part({ attrs: { color: { nested: true } } })])).codes.includes('E_ATTR_TYPE'));
  assert.ok(codes(doc([part({ attrs: [1] })])).codes.includes('E_ATTRS'));
  assert.ok(codes(doc([part({ rotate: '90' })])).codes.includes('E_ROTATE'));
  assert.ok(codes(doc([part({ rotate: 1e9 })])).codes.includes('E_ROTATE'));
  const two = [part(), { type: 'wokwi-resistor', id: 'r1', top: 0, left: 0, attrs: {} }];
  assert.ok(codes(doc(two, [['led1:A', 'r1:1', 'red;background:url(x)', []]])).codes.includes('E_COLOR'));
  assert.ok(codes(doc(two, [['led1:A', 'r1:1', 'green', [{ x: 1 }]]])).codes.includes('E_ROUTE'));
  assert.ok(codes(doc(two, [['led1:A', 'r1:1', 'green', ['v-10', 'h20', '*', 'v']]])).codes.includes('E_ROUTE'));
  assert.ok(codes(doc(two, [['led1:A', 'r1:1', 'green', [], 'extra']])).codes.includes('E_SCHEMA'));
  const ok = codes(doc(two, [['led1:A', 'r1:1', '#ff00aa', ['v-10', 'h20.5', '*']]]));
  assert.equal(ok.ok, true, ok.codes.join());
});

test('unknown part keys are reported, never dropped silently', () => {
  const r = codes(doc([part({ hide: true })]));
  assert.equal(r.ok, true); assert.ok(r.codes.includes('W_PART_KEY'));
  if (r.r.ok) assert.ok(!exportWokwi(r.r.circuit).includes('"hide"')); // and the warning says it is not preserved
});

test('diagnostic output is bounded', () => {
  const parts = Array.from({ length: LIMITS.maxParts }, (_, i) => ({ type: 'nope', id: `p${i}`, top: 'x', left: 'y' }));
  const r = codes(doc(parts));
  assert.equal(r.ok, false); assert.ok(r.codes.length <= LIMITS.maxDiagnostics + 1); assert.equal(r.codes.at(-1), 'E_TOO_MANY_DIAGNOSTICS');
});
