// T08 (X-H3): the netlist renderer validates every runtime field; TypeScript unions are not trusted at runtime.
// A newline in a model reference or type would otherwise let a caller append a `.control ... shell` block. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render, type Netlist } from '../index.ts';

const base = (over: Partial<Netlist> & { elements?: unknown[] }): Netlist => ({ title: 't', analysis: { kind: 'op' }, probes: ['v(a)'], elements: [{ kind: 'V', name: 's', a: 'a', b: '0', dc: 1 }], ...over } as Netlist);
const inject = '\n.control\nshell touch /tmp/les-pwned\n.endc\n';

test('model reference on D/Q elements is validated', () => {
  assert.throws(() => render(base({ elements: [{ kind: 'D', name: '1', anode: 'a', cathode: '0', model: 'dm' + inject }] })));
  assert.throws(() => render(base({ elements: [{ kind: 'Q', name: '1', c: 'a', b: 'b', e: '0', model: 'q x' }] })));
});
test('model type is validated at runtime', () => {
  assert.throws(() => render(base({ models: [{ name: 'dm', type: ('D' + inject) as 'D', params: {} }] })));
});
test('unknown element kinds and missing fields are rejected, not rendered', () => {
  assert.throws(() => render(base({ elements: [{ kind: 'X', name: '1', a: 'a', b: '0', value: 1 }] })));
  assert.throws(() => render(base({ elements: [{ kind: 'R', name: '1', a: 'a', b: '0' }] })));
  assert.throws(() => render(base({ elements: [{ kind: 'V', name: '1', a: 'a', b: '0', dc: '1' }] })));
});
test('analysis kind and numbers are validated at runtime', () => {
  assert.throws(() => render(base({ analysis: { kind: 'dc' } as never })));
});
test('a valid netlist still renders', () => {
  assert.match(render(base({ elements: [{ kind: 'D', name: '1', anode: 'a', cathode: '0', model: 'dm' }], models: [{ name: 'dm', type: 'D', params: { is: 1e-14 } }] })), /D1 a 0 dm/);
});
