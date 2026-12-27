// Oracle = ARM Architecture Reference Manual semantics, hand-derived below, independent of both emulators.
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { runUnicorn, runQemu, symbols, toolchain } from '../index.ts';

const have = (c: string, a: string[]) => !spawnSync(c, a).error;
const skip = have(toolchain.gcc(), ['--version']) && spawnSync(toolchain.py(), ['-c', 'import unicorn']).status === 0 ? false : 'ARM toolchain or unicorn missing';
const skipQ = skip || (have(toolchain.qemu(), ['--version']) ? false : 'qemu-system-arm missing');
const fw = (f: string) => fileURLToPath(new URL(`../fw/build/${f}`, import.meta.url));
if (!skip) execFileSync('node', [fileURLToPath(new URL('../build.mjs', import.meta.url))]);
const Z = 1 << 30, C = 1 << 29, N = 1 << 31, V = 1 << 28;
const flags = (cpsr: number) => (cpsr >>> 0) & (N | Z | C | V) >>> 0;
const uc = (elf: string, start: string, until: string, extra = {}) => {
  const s = symbols(fw(elf + '.elf')); const base = elf === 'exp09' ? 0 : 0x10000;
  return runUnicorn({ bin: fw(elf + '.bin'), base, start: s[start], until: s[until] ?? 0x000ffff0 /* unreachable: run by step count */, ...extra });
};

test('Exp7 MUL/MLA/SUBS: R4=76, R5=0, Z=1 (Unicorn)', { skip }, () => {
  const r = uc('exp07', 'exp07_start', 'exp07_done');
  assert.ok(r.reached_until && !r.fault);
  assert.equal(r.regs[3], 20); assert.equal(r.regs[4], 76); assert.equal(r.regs[5], 0);
  assert.equal(flags(r.cpsr) >>> 0, (Z | C) >>> 0); // SUBS 76-76: Z=1, C=1 (no borrow), N=0, V=0
  assert.equal(r.steps, 7);                       // 7 instructions executed (steps, not cycles)
});
test('Exp7 dot product = 125 (Unicorn) and agrees with QEMU', { skip: skipQ }, () => {
  const r = uc('exp07dot', 'dot_start', 'dot_done');
  assert.equal(r.regs[3], [3, 4, 5, 6, 3].reduce((a, x, i) => a + x * [5, 10, 5, 5, 5][i], 0));
  assert.equal(r.regs[3], 125);
  const q = runQemu(fw('exp07dot.elf'));
  for (const i of [0, 1, 2, 3, 4, 5]) assert.equal(q.regs[i] >>> 0, r.regs[i] >>> 0, `R${i} unicorn vs qemu`);
  assert.equal(flags(q.cpsr) >>> 0, flags(r.cpsr) >>> 0);
});
test('Exp8 load/store addressing modes: memory and registers match oracle; QEMU agrees', { skip: skipQ }, () => {
  const r = uc('exp08', 'ld_start', 'ld_done', { dump: [[0x20000, 20]] });
  assert.ok(r.reached_until, r.fault ?? '');
  assert.equal(r.mem['0x20000'], '11000000' + '22000000' + '44000000' + '00000000' + 'd4c30000'); // little-endian words
  assert.equal(r.regs[0], 0x2000c);       // pre-index writeback then post-index +4
  assert.equal(r.regs[7], 0x22); assert.equal(r.regs[8], 0x44); assert.equal(r.regs[10], 0xc3d4);
  assert.equal(r.regs[11] >>> 0, 0xffffffd4);
  const q = runQemu(fw('exp08.elf'));
  for (let i = 0; i <= 11; i++) assert.equal(q.regs[i] >>> 0, r.regs[i] >>> 0, `R${i}`);
});
test('Exp8 unaligned LDR: ARM7TDMI rotates; record what each emulator actually does', { skip: skipQ }, () => {
  // ARMv4T (ARM7TDMI, no MMU): LDR from addr+1 returns ROR(word, 8) = 0x11443322. This is the ORACLE.
  const r = uc('exp08u', 'unaligned_start', 'unaligned_done');
  const q = runQemu(fw('exp08u.elf'));
  const finding = { unicorn: r.fault ?? `r2=0x${(r.regs[2] >>> 0).toString(16)}`, qemu: `mode=${q.mode}` };
  // Documented divergence: neither engine is asserted to match ARM7 here; we assert the OBSERVED behavior so regressions are caught.
  assert.equal(q.mode, 'abt32', `QEMU arm926 aborts on unaligned LDR (observed). Got ${JSON.stringify(finding)}`);
  // Unicorn (observed): ARMv6-style unaligned access bytes[a..a+3] = 0x00443322, NOT the ARM7 rotate 0x11443322.
  assert.equal(r.regs[2] >>> 0, 0x00443322, `Unicorn unaligned behavior changed: ${JSON.stringify(finding)}`);
  assert.notEqual(r.regs[2] >>> 0, 0x11443322); // => neither engine has ARM7TDMI unaligned semantics (capability matrix)
  console.log('UNALIGNED_FINDING', JSON.stringify(finding));
});
test('Exp9 limitation pinned: Unicorn does not vector ARM exceptions (SWI stops emulation)', { skip }, () => {
  const r = uc('exp09', 'ex9_start', 'ex9_done');
  assert.equal(r.reached_until, false); assert.match(r.fault ?? '', /EXCEPTION/);
});
test('Exp9 SWI exception entry/return, banked SP, SPSR restore on QEMU arm926 (oracle = ARM ARM)', { skip: skipQ }, () => {
  const q = runQemu(fw('exp09.elf')); const r = q.regs; const mode = (x: number) => x & 0x1f;
  assert.equal(r[15], symbols(fw('exp09.elf')).ex9_done, 'reached ex9_done');
  assert.equal(r[0], 0x5b);                 // handler side effect
  assert.equal(mode(r[2]), 0x13);           // in handler: SVC mode
  assert.ok(r[2] & 0x80);                   // IRQ masked on exception entry
  assert.equal(mode(r[3]), 0x10);           // SPSR_svc = user CPSR
  assert.ok(r[3] & Z);                      // ...with Z preserved
  assert.equal(r[4], 0x7000);               // banked SP_svc
  assert.equal(r[5], symbols(fw('exp09.elf')).ex9_start + 9 * 4); // LR_svc = address after SWI
  assert.equal(r[6], 0x42);                 // SWI comment field
  assert.equal(r[9], 0x6000);               // SP_usr after return
  assert.equal(mode(q.cpsr), 0x10); assert.ok(q.cpsr & Z); assert.equal(r[10] >>> 0, q.cpsr >>> 0);
});
test('Exp11 LPC2148 GPIO (LES MMIO model): active-low switches drive P0.8-11; follows input changes', { skip }, () => {
  const ALL_HIGH = 0xffffffff, P01_PRESSED = ALL_HIGH & ~(1 << 1), P0_3_0_PRESSED = ALL_HIGH & ~0b1001;
  const r = uc('exp11', 'ex11_start', 'NEVER', { max_steps: 400, lpc2148: { inputs: ALL_HIGH, schedule: [[100, P01_PRESSED], [250, P0_3_0_PRESSED]] } });
  assert.equal(r.gpio!.dir, 0xf00); assert.equal(r.gpio!.pinsel0, 0);
  const tr = r.gpio!.trace; const ledsAt = (step: number) => { const t = tr.filter((x) => x.step <= step).pop()!; return (t.pins >>> 8) & 0xf; };
  assert.equal(ledsAt(99), 0b0000);   // nothing pressed
  assert.equal(ledsAt(240), 0b0010);  // P0.1 pressed -> P0.9 on
  assert.equal(ledsAt(400), 0b1001);  // P0.0+P0.3 pressed -> P0.8 + P0.11 on
});
