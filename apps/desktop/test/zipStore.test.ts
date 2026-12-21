// Store-only ZIP writer (no dependency): valid central directory, correct CRC-32, readable by the system unzip. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipStore, crc32 } from '../src/zipStore.ts';

const enc = new TextEncoder();
test('crc32 of "hello" is 0x3610a686 and of empty is 0', () => { assert.equal(crc32(enc.encode('hello')), 0x3610a686); assert.equal(crc32(new Uint8Array()), 0); });

test('zip has the entries, signature and end record; unzip -t accepts it and contents round-trip', () => {
  const z = zipStore([{ name: 'a.txt', data: enc.encode('hello') }, { name: 'dir/b.bin', data: new Uint8Array([0, 1, 2, 255]) }, { name: 'ü.txt', data: enc.encode('x') }]);
  assert.equal(String.fromCharCode(z[0], z[1], z[2], z[3]), 'PK\x03\x04');
  const dv = new DataView(z.buffer, z.byteOffset, z.byteLength); assert.equal(dv.getUint32(z.length - 22, true), 0x06054b50); assert.equal(dv.getUint16(z.length - 22 + 10, true), 3);
  const dir = mkdtempSync(join(tmpdir(), 'zs-')); const f = join(dir, 't.zip'); writeFileSync(f, z);
  const t = spawnSync('unzip', ['-tq', f]); if (t.error) return; // unzip not installed: structural checks above still ran
  assert.equal(t.status, 0, String(t.stdout) + String(t.stderr));
  assert.equal(spawnSync('unzip', ['-p', f, 'a.txt']).stdout.toString(), 'hello');
});
