// Export asks only for name and register number; the register number must look like URK25CS6024. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateStudent } from '../src/studentId.ts';

test('valid student', () => { assert.deepEqual(validateStudent('  Lohit   A ', 'URK25CS6024'), { ok: true, name: 'Lohit A', reg: 'URK25CS6024' }); });
test('register number must start with upper-case URK, no spaces, enough characters', () => {
  for (const bad of ['urk25cs6024', 'URK', 'URK25 CS6024', 'ABC25CS6024', '', 'URK25CS6024!', 'URK25CS6024XYZ99']) {
    const r = validateStudent('Asha', bad); assert.equal(r.ok, false, bad); if (!r.ok) assert.match(r.error, /URK/);
  }
});
test('name is required and cleaned', () => {
  for (const bad of ['', '   ', '<>']) assert.equal(validateStudent(bad, 'URK25CS6024').ok, false, bad);
  const r = validateStudent('<b>Asha', 'URK25CS6024'); assert.ok(r.ok && r.name === 'bAsha');
});
