// Builds ARM fixtures for ARMv4T (ARM7TDMI ISA) with arm-none-eabi-gcc. Fails loudly.
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const d = fileURLToPath(new URL('./fw/', import.meta.url)), gcc = process.env.LES_ARM_GCC ?? 'arm-none-eabi-gcc', oc = gcc.replace(/gcc$/, 'objcopy');
mkdirSync(d + 'build', { recursive: true });
const B = [['exp07', 'exp07.S', 'link.ld', 'exp07_start'], ['exp07dot', 'exp07.S', 'link.ld', 'dot_start'], ['exp08', 'exp08.S', 'link.ld', 'ld_start'],
  ['exp08u', 'exp08.S', 'link.ld', 'unaligned_start'], ['exp09', 'exp09.S', 'link09.ld', '_vectors'], ['exp11', 'exp11.S', 'link.ld', 'ex11_start'], ['lpcmodel', 'lpcmodel.S', 'link_lpc.ld', 'gm_start']];
for (const [o, s, l, e] of B) {
  execFileSync(gcc, ['-mcpu=arm7tdmi', '-marm', '-nostdlib', '-T', d + l, `-Wl,-e,${e}`, '-o', `${d}build/${o}.elf`, d + s]);
  execFileSync(oc, ['-O', 'binary', `${d}build/${o}.elf`, `${d}build/${o}.bin`]);
}
console.log('built', B.map((b) => b[0]).join(' '));
