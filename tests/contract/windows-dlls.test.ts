// The packed Windows programs may only need DLLs that are packed or part of Windows. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { missingDlls, peImports } from '../../tools/check-windows-dlls.mjs';

/** Smallest 64-bit PE file whose import table names `dlls`. */
function pe(dlls: string[]): Buffer {
  const b = Buffer.alloc(0x800); b.write('MZ'); b.writeUInt32LE(0x80, 60); b.writeUInt32LE(0x4550, 0x80); b.writeUInt16LE(1, 0x86); b.writeUInt16LE(240, 0x94);
  const opt = 0x98; b.writeUInt16LE(0x20b, opt); b.writeUInt32LE(16, opt + 108); b.writeUInt32LE(0x1000, opt + 112 + 8);
  const sec = opt + 240; b.writeUInt32LE(0x600, sec + 8); b.writeUInt32LE(0x1000, sec + 12); b.writeUInt32LE(0x600, sec + 16); b.writeUInt32LE(0x200, sec + 20);
  dlls.forEach((d, i) => { b.writeUInt32LE(0x1200 + i * 64, 0x200 + i * 20 + 12); b.write(`${d}\0`, 0x400 + i * 64); }); return b;
}
test('a DLL that is neither packed nor part of Windows is reported', () => {
  const d = mkdtempSync(join(tmpdir(), 'les-dll-'));
  try {
    writeFileSync(join(d, 'tool.exe'), pe(['KERNEL32.dll', 'api-ms-win-crt-runtime-l1-1-0.dll', 'VCRUNTIME140.dll', 'libgood.dll'])); writeFileSync(join(d, 'libgood.dll'), pe(['ntdll.dll']));
    assert.deepEqual(missingDlls([d]).missing.map((m) => m.needs), ['vcruntime140.dll']);
    writeFileSync(join(d, 'vcruntime140.dll'), pe([])); assert.deepEqual(missingDlls([d]).missing, []);
    assert.deepEqual(peImports(Buffer.from('not a program')), []);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
