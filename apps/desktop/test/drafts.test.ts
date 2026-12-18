// IV-06: recovery drafts are keyed per project, keep a previous generation and survive a torn write. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DraftStore, type StorageLike } from '../src/drafts.ts';
const mem = (): StorageLike & { m: Map<string, string> } => { const m = new Map<string, string>(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null }; };

test('IV-06 two projects keep separate drafts: saving B never overwrites A', () => {
  const s = new DraftStore(mem()); s.write('A', { circuit: 'cA', sketch: 'sa' }, 1); s.write('B', { circuit: 'cB', sketch: 'sb' }, 2);
  assert.equal(s.read('A')!.body.sketch, 'sa'); assert.equal(s.read('B')!.body.sketch, 'sb');
  assert.deepEqual(s.list().map((d) => d.project), ['B', 'A']);
});
test('IV-06 the previous generation is kept and used when the current record is torn', () => {
  const m = mem(); const s = new DraftStore(m); s.write('A', { circuit: 'v1' }, 1); s.write('A', { circuit: 'v2' }, 2);
  assert.equal(s.read('A')!.body.circuit, 'v2');
  const k = [...m.m.keys()].find((x) => x.endsWith('.cur'))!; m.m.set(k, m.m.get(k)!.slice(0, 30)); // power cut mid-write
  const d = s.read('A')!; assert.equal(d.body.circuit, 'v1'); assert.equal(d.generation, 'previous');
});
test('IV-06 a corrupt current record is never rotated over a good previous one', () => {
  const m = mem(); const s = new DraftStore(m); s.write('A', { circuit: 'v1' }, 1); s.write('A', { circuit: 'v2' }, 2);
  const k = [...m.m.keys()].find((x) => x.endsWith('.cur'))!; m.m.set(k, 'garbage'); s.write('A', { circuit: 'v3' }, 3);
  assert.equal(s.read('A')!.body.circuit, 'v3'); assert.equal(decodePrev(m), 'v1');
});
const decodePrev = (m: ReturnType<typeof mem>) => JSON.parse(JSON.parse(m.m.get([...m.m.keys()].find((x) => x.endsWith('.prev'))!)!).body).circuit;
test('IV-06 tampered or foreign records are ignored, clear removes both generations, the unsaved project has its own slot', () => {
  const m = mem(); const s = new DraftStore(m); s.write('', { circuit: 'u' }, 1); assert.equal(s.read('')!.body.circuit, 'u');
  const k = [...m.m.keys()][0]; const o = JSON.parse(m.m.get(k)!); o.body = o.body.replace('"u"', '"x"'); m.m.set(k, JSON.stringify(o)); assert.equal(s.read(''), null);
  s.write('P', { circuit: 'a' }, 1); s.write('P', { circuit: 'b' }, 2); s.clear('P'); assert.equal(s.read('P'), null);
});
