// Security fuzz/property tests: Intel HEX loader (firmware images are untrusted files; blueprint §18).
// Properties: only HexError escapes; bounded time; an accepted image has exactly flashBytes of memory and `written` equals the
// number of distinct data bytes; generated valid images load byte-exactly. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIntelHex, HexError, HEX_MAX_TEXT_BYTES } from '../../engines/avr/index.ts';
import { fuzz, mutate, timed, type Rng } from './fuzz-lib.ts';

const PER_CALL_MS = 2000;
const hex2 = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');
export function record(type: number, addr: number, data: number[]): string {
  const b = [data.length, (addr >> 8) & 0xff, addr & 0xff, type, ...data];
  const sum = (0x100 - (b.reduce((a, v) => a + v, 0) & 0xff)) & 0xff;
  return ':' + [...b, sum].map(hex2).join('');
}

function load(text: string, flash = 32768) {
  const t = timed(() => parseIntelHex(text, flash));
  assert.ok(t.ms < PER_CALL_MS, `parseIntelHex took ${t.ms.toFixed(0)} ms`);
  if (t.e !== undefined) { assert.ok(t.e instanceof HexError, `only HexError may escape, got ${(t.e as Error)?.name}: ${(t.e as Error)?.message}`); assert.ok(Number.isInteger((t.e as HexError).line)); return undefined; }
  const img = t.v!;
  assert.equal(img.mem.length, flash); assert.ok(img.written >= 0 && img.written <= flash);
  if (img.startAddress !== null) assert.ok(Number.isInteger(img.startAddress) && img.startAddress >= 0 && img.startAddress <= 0xffffffff);
  return img;
}

function randomImage(r: Rng, flash: number) {
  const expect = new Map<number, number>(); const lines: string[] = [];
  let off = 0;
  for (let k = r.int(20); k > 0 && off < flash; k++) {
    const len = 1 + r.int(32); const data = Array.from({ length: Math.min(len, flash - off) }, () => r.int(256));
    if (off >> 16 !== (off + data.length - 1) >> 16) { off = ((off >> 16) + 1) << 16; continue; }
    if (r.bool(0.3) || (off >> 16) > 0) lines.push(record(0x04, 0, [0, off >> 16]));
    lines.push(record(0x00, off & 0xffff, data)); data.forEach((v, i) => expect.set(off + i, v));
    off += data.length + r.int(64);
  }
  if (r.bool(0.2)) lines.push(record(0x05, 0, [0, 0, 1, 2]));
  lines.push(record(0x01, 0, []));
  return { text: lines.join(r.bool() ? '\r\n' : '\n') + (r.bool() ? '\n' : ''), expect };
}

test('fuzz: generated valid images load byte-exactly', () => {
  const n = fuzz('hex-valid', 5000, (r) => {
    const flash = r.pick([256, 1024, 32768, 131072]); const { text, expect } = randomImage(r, flash);
    const img = load(text, flash); assert.ok(img, 'a well-formed image must load');
    assert.equal(img!.written, expect.size);
    for (const [a, v] of expect) assert.equal(img!.mem[a], v);
  });
  assert.ok(n > 100);
});

test('fuzz: mutated images only ever raise HexError, and accepted ones are consistent', () => {
  let accepted = 0;
  const n = fuzz('hex-mutate', 30000, (r) => { const { text } = randomImage(r, 32768); if (load(mutate(r, text), r.pick([32768, 32768, 2, 1, 0, 3, -2, 1.5]))) accepted++; });
  assert.ok(n > 100); assert.ok(accepted > 0, 'some mutations survive (e.g. whitespace/case)');
});

test('fuzz: random records with valid checksums (any type, length, address) only raise HexError', () => {
  fuzz('hex-records', 30000, (r) => {
    const lines = Array.from({ length: 1 + r.int(6) }, () => record(r.int(8), r.int(0x10000), Array.from({ length: r.pick([0, 1, 2, 4, 16, 255]) }, () => r.int(256))));
    if (r.bool()) lines.push(record(1, 0, []));
    load(lines.join('\n'));
  });
});

test('adversarial: oversize text, overlapping bytes, segment crossing, huge line, records after EOF', () => {
  assert.equal(load('x'.repeat(HEX_MAX_TEXT_BYTES + 1)), undefined);
  assert.equal(load(':' + '00'.repeat(1_000_000)), undefined);
  assert.equal(load(record(0, 0, [1, 2]) + '\n' + record(0, 1, [3]) + '\n' + record(1, 0, [])), undefined, 'overlap');
  assert.equal(load(record(0, 0xffff, [1, 2]) + '\n' + record(1, 0, [])), undefined, 'segment crossing');
  assert.equal(load(record(4, 0, [0xff, 0xff]) + '\n' + record(0, 0, [1]) + '\n' + record(1, 0, [])), undefined, 'beyond flash');
  assert.equal(load(record(1, 0, []) + '\n' + record(0, 0, [1])), undefined, 'after EOF');
  assert.equal(load('\n'.repeat(1_000_000)), undefined, 'blank file has no EOF');
});
