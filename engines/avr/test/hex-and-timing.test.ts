// T13 regression tests. Created by AarushLohit.
// Timing references are derived by hand from the firmware disassembly (avr-objdump -d blink.elf) and the cycle counts in
// the AVR Instruction Set Manual (ATmega328P, 16-bit PC: JMP 3, CALL 4, SBI 2, BRNE 2 taken / 1 not, RJMP 2, others 1),
// NOT from avr8js output:
//   reset: jmp(3) → __ctors_end: eor,out,ldi,ldi,out,out (6) → call main (4) → sbi DDRB starts at cycle 13
//   sbi(2), ldi(1), in(1), eor(1) → first `out PORTB` starts at cycle 18
//   loop: in,eor,out (3) + ldi×3 (3) + delay 0x1869FF = 1 599 999 iterations × (subi,sbci,sbci,brne=5) − 1 + rjmp(2) + nop(1) + rjmp(2)
//       = 3 + 3 + 7 999 994 + 5 = 8 000 005 cycles per toggle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runBlink, parseIntelHex, loadIntelHex, HexError } from '../index.ts';
import { validateSample } from '../../../packages/protocol/index.ts';

const hex = () => readFileSync(new URL('../../../firmware/reference/avr-blink/build/blink.hex', import.meta.url), 'utf8');
const F = 16_000_000;
// Contract stamps are integer ns = floor(cycles × 62.5 ns), so odd cycle counts lose 0.5 ns. That loss is < 0.016 cycles,
// so ceil(ns × 16 / 1000) recovers the exact cycle count.
const cyc = (timeNs: string) => (BigInt(timeNs) * 16n + 999n) / 1000n;

test('pin is unknown (Z) until DDRB is set; DDR write at cycle 13, first OUT at cycle 18 (pre-instruction stamps)', () => {
  const s = runBlink({ hex: hex(), runId: 't', seconds: 0.001 }).samples;
  assert.deepEqual(s.map((x) => [cyc(x.timeNs), x.raw, x.quality]), [[0n, 'Z', 'missing'], [13n, '0', 'valid'], [18n, '1', 'valid']]);
  for (const x of s) assert.equal(validateSample(x).ok, true);
});

test('every toggle is exactly 8 000 005 cycles apart (no tolerance)', () => {
  const s = runBlink({ hex: hex(), runId: 't', seconds: 2.6 }).samples.filter((x) => x.quality === 'valid').slice(1);
  assert.ok(s.length >= 6, `${s.length} toggles`);
  const c = s.map((x) => cyc(x.timeNs));
  assert.equal(c[0], 18n);
  for (let i = 1; i < c.length; i++) assert.equal(c[i] - c[i - 1], 8_000_005n, `interval ${i}`);
  assert.deepEqual(s.slice(0, 4).map((x) => x.value), [5, 0, 5, 0]);
});

const rec = (len: number, addr: number, type: number, data: number[]) => {
  const b = [len, addr >> 8, addr & 0xff, type, ...data]; const sum = (0x100 - (b.reduce((a, v) => a + v, 0) & 0xff)) & 0xff;
  return ':' + [...b, sum].map((v) => v.toString(16).padStart(2, '0').toUpperCase()).join('');
};
const EOF = ':00000001FF';

test('Intel HEX: valid I16/I32 records, start addresses and the bundled image', () => {
  const img = parseIntelHex(hex());
  assert.equal(img.written, 162); // avr-size blink.elf: text = 162, data = 0 (the manifest's 480 is the .hex text size)
  const seg = parseIntelHex([rec(2, 0, 2, [0x01, 0x00]), rec(2, 0x0010, 0, [0xaa, 0xbb]), rec(4, 0, 3, [0, 0, 0, 0]), EOF].join('\n'), 0x2000);
  assert.equal(seg.mem[0x1010], 0xaa); assert.deepEqual(seg.startSegment, { cs: 0, ip: 0 });
  const lin = parseIntelHex([rec(2, 0, 4, [0x00, 0x00]), rec(1, 4, 0, [7]), rec(4, 0, 5, [0x80, 0, 0, 1]), EOF].join('\r\n'));
  assert.equal(lin.mem[4], 7); assert.equal(lin.startAddress, 0x80000001); // unsigned, no sign-bit wrap
});

test('Intel HEX: malformed and unsupported input is rejected with a line number', () => {
  const bad: [string, RegExp][] = [
    [':10000000FF\n' + EOF, /byte count/],
    [rec(2, 0, 0, [0, 0]), /missing EOF/],
    ['garbage', /malformed/],
    [rec(1, 0, 0, [1]).slice(0, -2) + '00\n' + EOF, /checksum/],
    [EOF + '\n' + rec(1, 0, 0, [1]), /after the EOF/],
    [rec(1, 0, 0x06, [1]) + '\n' + EOF, /unsupported record type 06/],
    [rec(1, 0, 4, [1]) + '\n' + EOF, /must carry 2 bytes/],
    [rec(3, 0, 5, [1, 2, 3]) + '\n' + EOF, /must carry 4 bytes/],
    [rec(1, 5, 1, [0]).replace(/^:01/, ':01') + '\n', /must carry 0 bytes/],
    [rec(0, 5, 1, []), /address 0000/],
    [rec(2, 0xffff, 0, [1, 2]) + '\n' + EOF, /64 KiB segment/],
    [rec(2, 0, 4, [0, 1]) + '\n' + rec(1, 0, 0, [1]) + '\n' + EOF, /beyond 32768-byte flash/],
    [rec(1, 0, 0, [1]) + '\n' + rec(1, 0, 0, [2]) + '\n' + EOF, /written twice/],
  ];
  for (const [t, re] of bad) assert.throws(() => loadIntelHex(t), (e: unknown) => e instanceof HexError && re.test((e as Error).message) && /line \d+/.test((e as Error).message), t);
  assert.throws(() => parseIntelHex(EOF, 3), HexError);
  assert.throws(() => parseIntelHex('x'.repeat(4 * 1024 * 1024 + 1)), /larger than/);
});
