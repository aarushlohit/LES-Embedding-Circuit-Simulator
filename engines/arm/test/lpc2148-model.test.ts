// T15: LPC2148 legacy GPIO + memory-map model checked against NXP UM10139 Rev. 4. The expected values come from the manual's rules, not from the model.
// Created by AarushLohit.
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { runUnicorn, symbols, toolchain } from '../index.ts';

const have = (c: string, a: string[]) => !spawnSync(c, a).error;
const skip = have(toolchain.gcc(), ['--version']) && spawnSync(toolchain.py(), ['-c', 'import unicorn']).status === 0 ? false : 'ARM toolchain or unicorn missing';
const fw = (f: string) => fileURLToPath(new URL(`../fw/build/${f}`, import.meta.url));
if (!skip) execFileSync('node', [fileURLToPath(new URL('../build.mjs', import.meta.url))]);
const run = (start: string, until: string, extra = {}) => {
  const s = symbols(fw('lpcmodel.elf'));
  return runUnicorn({ bin: fw('lpcmodel.bin'), base: 0, start: s[start], until: s[until] ?? 0x7fff0, max_steps: 200, lpc2148: { inputs: 0xffffffff }, ...extra });
};
const word = (hex: string, i: number) => parseInt(hex.slice(i * 8, i * 8 + 8).match(/../g)!.reverse().join(''), 16) >>> 0;

test('UM10139 §8.4: IOSET reads the latch; IOSET/IOCLR ignore inputs and secondary functions; IOPIN write sets the latch; port 1', { skip }, () => {
  const r = run('gm_start', 'gm_done', { dump: [[0x40000000, 24]] });
  assert.ok(r.reached_until, r.fault ?? 'did not reach gm_done');
  const m = r.mem['0x40000000'];
  assert.equal(word(m, 0), 0x00000100, 'IOSET read = latch; IOSET to input pin P0.0 has no effect');
  assert.equal(word(m, 1), 0x00000300, 'IOCLR on secondary-function pin P0.8 has no effect');
  assert.equal(word(m, 2), 0xfffff3ff, 'IOPIN read: GPIO outputs from latch, other pins external level');
  assert.equal(word(m, 3), 0x00000c00, 'IOPIN write stores into the output register');
  assert.equal(word(m, 4), 0x00030000, 'port 1 IOSET1 via 0xE0028014');
  assert.equal(word(m, 5), 0x00000c00, 'non-word write ignored');
  assert.deepEqual(r.gpio!.violations.map((v) => [v.kind, v.addr >>> 0, v.size]), [
    ['non-word access', 0xe0028004, 1], ['read of write-only register', 0xe002800c, 4], ['reserved offset', 0xe0028040, 4]]);
  assert.equal(r.gpio!.port1.dir, 0x00ff0000);
});

test('UM10139 memory map: stores to flash fault; nothing is mapped past 512 kB flash', { skip }, () => {
  const w = run('flashw_start', 'NEVER'); assert.match(w.fault ?? '', /WRITE_PROT/, JSON.stringify(w.fault));
  const b = run('beyond_start', 'NEVER'); assert.match(b.fault ?? '', /READ_UNMAPPED/, JSON.stringify(b.fault));
});

test('fast GPIO (SCS GPIO0M) and MEMMAP remap are reported as not modelled, not silently emulated', { skip }, () => {
  const r = run('fast_start', 'fast_done');
  assert.ok(r.reached_until);
  assert.equal(r.gpio!.scs, 1);
  assert.match(r.gpio!.violations[0].detail, /fast GPIO/);
});

test('all fixtures are built for ARMv4T (ARM7TDMI ISA): ELF attribute and rejection of a v5 instruction', { skip }, () => {
  const readelf = toolchain.gcc().replace(/gcc$/, 'readelf');
  for (const f of ['exp07', 'exp08', 'exp09', 'exp11', 'lpcmodel']) {
    assert.match(execFileSync(readelf, ['-A', fw(`${f}.elf`)], { encoding: 'utf8' }), /Tag_CPU_arch: v4T/, f);
  }
  const r = spawnSync(toolchain.gcc(), ['-mcpu=arm7tdmi', '-marm', '-c', '-x', 'assembler', '-', '-o', process.platform === 'win32' ? 'NUL' : '/dev/null'], { input: '.syntax unified\n.arm\nclz r0, r1\n', encoding: 'utf8' });
  assert.notEqual(r.status, 0, 'CLZ (ARMv5) must not assemble for arm7tdmi'); assert.match(r.stderr, /clz|selected processor does not support/i);
});
