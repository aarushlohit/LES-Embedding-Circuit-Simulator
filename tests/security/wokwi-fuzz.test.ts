// Security fuzz/property tests: Wokwi diagram import (untrusted JSON; blueprint §9/§18, docs/threat-model.md).
// Properties: importWokwi never throws, stays within a time bound, rejects everything JSON.parse rejects, reports at least one
// error when it refuses, and anything it accepts is a well-formed circuit that round-trips through exportWokwi. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importWokwi, exportWokwi, LIMITS, type ImportResult } from '../../packages/circuit/index.ts';
import { REGISTRY } from '../../packages/circuit/registry.ts';
import { LED_FIXTURE } from '../../packages/circuit/test/fixture.ts';
import { fuzz, mutate, timed, type Rng } from './fuzz-lib.ts';

const PER_CALL_MS = 2000;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

function check(input: string): ImportResult {
  const t = timed(() => importWokwi(input));
  assert.equal(t.e, undefined, `importWokwi threw ${t.e}`);
  assert.ok(t.ms < PER_CALL_MS, `importWokwi took ${t.ms.toFixed(0)} ms`);
  const r = t.v!;
  assert.equal(typeof r.ok, 'boolean'); assert.ok(Array.isArray(r.diagnostics));
  assert.ok(r.diagnostics.length <= LIMITS.maxDiagnostics + 2, 'diagnostics are bounded');
  for (const d of r.diagnostics) { assert.ok(d.severity === 'error' || d.severity === 'warning'); assert.equal(typeof d.code, 'string'); assert.equal(typeof d.message, 'string'); }
  let parsed = true; try { JSON.parse(input.charCodeAt(0) === 0xfeff ? input.slice(1) : input); } catch { parsed = false; }
  if (!parsed) assert.equal(r.ok, false, 'input JSON.parse rejects must be refused');
  if (!r.ok) { assert.ok(r.diagnostics.some((d) => d.severity === 'error'), 'a refusal carries an error diagnostic'); return r; }
  assert.ok(!r.diagnostics.some((d) => d.severity === 'error'), 'ok result carries no error diagnostic');
  const ids = new Set<string>();
  for (const c of r.circuit.components) {
    assert.match(c.id, ID); assert.ok(!ids.has(c.id), 'unique ids'); ids.add(c.id);
    assert.ok(Object.hasOwn(REGISTRY, c.externalType), 'accepted parts are registry types');
    assert.ok(Number.isFinite(c.top) && Number.isFinite(c.left));
    assert.equal(Object.getPrototypeOf(c.attrs), Object.prototype);
  }
  for (const w of r.circuit.wires) { assert.ok(ids.has(w.from.component) && ids.has(w.to.component), 'wires reference known parts'); assert.ok(Object.hasOwn(REGISTRY[r.circuit.components.find((c) => c.id === w.from.component)!.externalType].pins, w.from.pin)); }
  assert.ok(!Object.hasOwn(r.circuit.meta, '__proto__'));
  const again = importWokwi(exportWokwi(r.circuit));
  assert.equal(again.ok, true, `accepted circuit must round-trip: ${JSON.stringify(again.diagnostics.slice(0, 2))}`);
  // compared as JSON: -0 legitimately serialises as 0 (found with LES_FUZZ_SEED=42), which is not a data change
  const j = (x: unknown) => JSON.parse(JSON.stringify(x));
  if (again.ok) assert.deepEqual(j(again.circuit), j(r.circuit));
  return r;
}

function randJson(r: Rng, depth: number): unknown {
  const k = r.int(depth > 14 ? 5 : 8);
  switch (k) {
    case 0: return null;
    case 1: return r.bool();
    case 2: return r.pick([0, -0, 1, -1, 1e308, 5e-324, 2 ** 53 + 1, r.next() * 1e7 - 5e6, 360, 361, 1e6, -1e6 - 1]);
    case 3: return r.pick(['', 'uno', 'led1', 'wokwi-led', 'wokwi-arduino-uno', 'uno:13', 'led1:A', 'r1:1', 'red', '#fff', 'v10', '*', '__proto__', 'é\u0000\uD800', 'x'.repeat(r.int(5000))]);
    case 4: return r.int(3) ? r.pick(Object.keys(REGISTRY)) : 'x:y';
    case 5: return Array.from({ length: r.int(5) }, () => randJson(r, depth + 1));
    default: { const o: Record<string, unknown> = {}; for (let i = r.int(5); i > 0; i--) o[r.pick(['type', 'id', 'top', 'left', 'rotate', 'attrs', 'color', 'value', 'version', 'parts', 'connections', 'author', '__proto__', 'constructor', 'x'])] = randJson(r, depth + 1); return o; }
  }
}
const randDiagram = (r: Rng) => {
  const types = Object.keys(REGISTRY);
  const parts = Array.from({ length: r.int(6) }, (_, i) => ({ type: r.int(8) ? r.pick(types) : randJson(r, 3), id: r.int(8) ? `p${i}` : randJson(r, 3), top: r.int(10) ? r.next() * 400 : randJson(r, 3), left: r.next() * 400, ...(r.bool(0.2) ? { attrs: randJson(r, 3) } : {}) }));
  const pins = (t: unknown) => (typeof t === 'string' && Object.hasOwn(REGISTRY, t) ? Object.keys(REGISTRY[t].pins) : ['1']);
  const ref = () => { const p = r.pick(parts.length ? parts : [{ id: 'none', type: 'x' }]); return `${typeof p.id === "string" ? p.id : "bad"}:${r.pick(pins(p.type))}`; };
  const connections = Array.from({ length: r.int(6) }, () => (r.int(6) ? [ref(), ref(), r.pick(['green', 'black', '#f00', 'red;x']), r.bool() ? ['v10', 'h-5', '*'] : []] : randJson(r, 3)));
  return { version: r.int(10) ? 1 : randJson(r, 3), ...(r.bool() ? { author: 'AarushLohit' } : {}), parts, connections, ...(r.bool(0.2) ? { extra: randJson(r, 2) } : {}) };
};

test('fuzz: mutated real diagram never throws, never hangs, never accepts invalid JSON', () => {
  const n = fuzz('wokwi-mutate', 30000, (r) => { check(mutate(r, LED_FIXTURE)); });
  assert.ok(n > 100, `ran ${n} cases`);
});

test('fuzz: structured random diagrams (valid and invalid schemas) obey the accept/refuse properties', () => {
  let accepted = 0;
  const n = fuzz('wokwi-structured', 20000, (r) => { const s = JSON.stringify(randDiagram(r)); if (check(r.bool(0.3) ? mutate(r, s, 1) : s).ok) accepted++; });
  assert.ok(n > 100, `ran ${n} cases`); assert.ok(accepted > 0, 'generator reaches the accept path');
});

test('fuzz: random JSON values of every shape are refused or accepted without throwing', () => {
  fuzz('wokwi-random-json', 20000, (r) => { check(JSON.stringify(randJson(r, 0)) ?? 'null'); });
});

test('adversarial: deep nesting, huge strings, unicode, duplicate keys, forbidden keys, size limit', () => {
  const deep = (n: number, o: string, c: string) => o.repeat(n) + c.repeat(n);
  for (const n of [12, 13, 14, 100, 10_000, 200_000]) { check(deep(n, '[', ']')); check(deep(n, '{"a":', '}').replace(/:}/, ':1}')); }
  check('['.repeat(400_000)); // unterminated, very deep
  const r = check(`{"version":1,"parts":[],"connections":[],"s":"${'x'.repeat(LIMITS.maxString + 1)}"}`); assert.equal(r.ok, false);
  assert.equal(check(`{"version":1,"parts":[],"connections":[],"s":"${'é'.repeat(LIMITS.maxString)}"}`).ok, true);
  assert.equal(check('{"version":1,"parts":[],"connections":[],"a":1,"a":2}').ok, false);
  assert.equal(check('{"version":1,"parts":[],"connections":[],"\\u0061":1,"a":2}').ok, false, 'duplicate after escape decoding');
  assert.equal(check('{"version":1,"parts":[],"connections":[],"__proto__":{"polluted":1}}').ok, false);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(check('{"version":1,"parts":[],"connections":[],"x":1e999}').ok, false);
  check('{"version":1,"parts":[],"connections":[],"x":"𐏿\uDFFF‮\u0000"}');
  check('"\\');
  check('﻿﻿{}');
  check(' '.repeat(LIMITS.maxBytes) + '1');
  assert.equal(check('{"a":"' + 'é'.repeat(LIMITS.maxBytes / 2) + '"}').diagnostics[0].code, 'E_TOO_LARGE', 'UTF-8 byte bound, not UTF-16 length');
  const many = `{"version":1,"parts":[],"connections":[],"x":[${Array(LIMITS.maxNodes + 1).fill(0).join(',')}]}`; assert.equal(check(many).ok, false);
});
