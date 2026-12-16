import test from 'node:test';
import assert from 'node:assert/strict';
import { missingEvidence } from '../../tools/test-evidence.mjs';

test('probe needs current evidence for every required file group', () => {
  const run = { evidenceKey: 'a', node: {exit: 0}, tests: [{file: 'one/example.test.ts'}] };
  assert.equal(missingEvidence(run, 'a', ['one/']), null);
  assert.ok(missingEvidence(run, 'b', ['one/']));
  assert.ok(missingEvidence(run, 'a', ['one/', 'two/']));
  assert.ok(missingEvidence({...run, node: {exit: 1}}, 'a', ['one/']));
});
