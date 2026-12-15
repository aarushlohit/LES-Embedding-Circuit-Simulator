import test from 'node:test';
import assert from 'node:assert/strict';
import { importWokwi, exportWokwi, deriveNets, LIMITS } from '../index.ts';
import { LED_FIXTURE } from './fixture.ts';

const mustImport = (t: string) => { const r = importWokwi(t); assert.ok(r.ok, JSON.stringify(r.diagnostics)); return r.circuit; };

test('LED fixture: 3 components, 3 wires, 3 nets, all executable', () => {
  const c = mustImport(LED_FIXTURE);
  assert.equal(c.components.length, 3); assert.equal(c.wires.length, 3);
  assert.ok(c.components.every((x) => x.executable));
  assert.deepEqual(deriveNets(c), [['led1:A', 'r1:2'], ['led1:C', 'uno:GND.1'], ['r1:1', 'uno:13']]);
});
test('import -> export -> reimport preserves graph, positions, attrs, routes, unknown metadata', () => {
  const src = JSON.parse(LED_FIXTURE); src.editor = { zoom: 2 }; src.connections[0][3] = ['v10', 'h-20'];
  const a = mustImport(JSON.stringify(src));
  const b = mustImport(exportWokwi(a));
  assert.deepEqual(b, a);
  assert.deepEqual(JSON.parse(exportWokwi(a)), src);
});
test('malformed JSON gives line/column, no throw', () => {
  const r = importWokwi('{\n  "version": 1,\n  "parts": [,\n}');
  assert.ok(!r.ok); assert.equal(r.diagnostics[0].code, 'E_SYNTAX');
  assert.deepEqual([r.diagnostics[0].line, r.diagnostics[0].column], [3, 13]); // the stray comma
  const t = importWokwi('{"version": 1,\n "parts": [\n  {"id": "a"'); assert.ok(!t.ok); // truncated input still reports without crashing
});
test('duplicate ids, unknown pins/parts/types, bad version are rejected with actionable codes', () => {
  const m = (f: (d: any) => void) => { const d = JSON.parse(LED_FIXTURE); f(d); return importWokwi(JSON.stringify(d)); };
  const codes = (r: ReturnType<typeof importWokwi>) => r.diagnostics.map((x) => x.code);
  assert.ok(codes(m((d) => d.parts.push({ ...d.parts[1] }))).includes('E_DUP_ID'));
  assert.ok(codes(m((d) => (d.connections[0][0] = 'uno:99'))).includes('E_UNKNOWN_PIN'));
  assert.ok(codes(m((d) => (d.connections[0][0] = 'ghost:1'))).includes('E_UNKNOWN_PART'));
  assert.ok(codes(m((d) => (d.parts[1].type = 'wokwi-esp32-devkit-v1'))).includes('E_UNKNOWN_TYPE'));
  assert.ok(codes(m((d) => (d.version = 2))).includes('E_VERSION'));
  assert.ok(codes(m((d) => (d.parts[0].left = 1e12))).includes('E_COORD'));
  assert.ok(codes(m((d) => (d.connections[0][1] = 'uno:13'))).includes('E_SELF'));
});
test('oversized, too deep and prototype-pollution input are rejected', () => {
  assert.ok(!importWokwi(' '.repeat(LIMITS.maxBytes + 1)).ok);
  assert.ok(!importWokwi(`{"version":1,"parts":[],"connections":[],"x":${'['.repeat(40)}${']'.repeat(40)}}`).ok);
  const r = importWokwi('{"version":1,"parts":[],"connections":[],"__proto__":{"polluted":true}}');
  assert.ok(!r.ok); assert.equal(({} as any).polluted, undefined);
});
test('non-objects / wrong shapes do not crash', () => {
  for (const t of ['null', '[]', '42', '"s"', '{"version":1}', '{"version":1,"parts":{},"connections":[]}']) assert.ok(!importWokwi(t).ok, t);
});
test('wire crossing is not a junction: two wires crossing without shared pins stay separate nets', () => {
  const d = JSON.parse(LED_FIXTURE); d.connections.push(['uno:12', 'uno:11', 'blue', ['h10']]);
  assert.equal(deriveNets(mustImport(JSON.stringify(d))).length, 4);
});
