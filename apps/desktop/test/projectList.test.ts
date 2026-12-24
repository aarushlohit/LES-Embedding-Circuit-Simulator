import test from 'node:test';
import assert from 'node:assert/strict';
import { copyName, recentFirst, visible, withRecent, MAX_NAME } from '../src/projectList.ts';
import { AUTHOR } from '../src/author.ts';
const P = (name: string, trashed = false) => ({ name, trashed });
test('a duplicate gets the first free name, counting trashed ones, and never exceeds the limit', () => {
  assert.equal(copyName('a', [P('a')]), 'a copy'); assert.equal(copyName('a', [P('a'), P('A copy')]), 'a copy 2'); assert.equal(copyName('a', [P('a'), P('a copy', true), P('a copy 2')]), 'a copy 3');
  const long = 'x'.repeat(MAX_NAME); const n = copyName(long, [P(long)]); assert.equal(n.length, MAX_NAME); assert.match(n, / copy$/); assert.notEqual(copyName(long, [P(long), P(n)]), n);
});
test('the list hides trashed projects, the trash hides live ones, and search ignores case', () => {
  const l = [P('Pump'), P('blink'), P('old pump', true)]; assert.deepEqual(visible(l, '', false).map((p) => p.name), ['Pump', 'blink']); assert.deepEqual(visible(l, ' PUMP', false).map((p) => p.name), ['Pump']); assert.deepEqual(visible(l, '', true).map((p) => p.name), ['old pump']);
});
test('the author card says exactly what the author asked for', () => assert.deepEqual([AUTHOR.name, ...AUTHOR.roles], ['Lohit', 'Ethical Hacker', 'FDE', 'Opensource Dev', '2nd year Student @ Karunya', 'Aspiring CEO!']));
test('recent projects: last used first, no duplicates, trashed or deleted names never offered', () => {
  assert.deepEqual(withRecent(['a', 'b'], 'b'), ['b', 'a']); assert.equal(withRecent(Array.from({ length: 20 }, (_, i) => `p${i}`), 'x').length, 12);
  assert.deepEqual(recentFirst([P('a'), P('b'), P('c'), P('t', true)], ['c', 'gone', 't', 'a']), ['c', 'a', 'b']);
});
