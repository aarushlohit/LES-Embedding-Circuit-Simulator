// Compiles reference firmware with the real avr-gcc. Fails loudly; no fallback.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const dir = 'firmware/reference/avr-blink', out = `${dir}/build`;
mkdirSync(out, { recursive: true });
const run = (c, a) => execFileSync(c, a, { encoding: 'utf8' });
const ver = run('avr-gcc', ['--version']).split(/\r?\n/)[0];
run('avr-gcc', ['-mmcu=atmega328p', '-DF_CPU=16000000UL', '-Os', '-Wall', '-Werror', '-o', `${out}/blink.elf`, `${dir}/blink.c`]);
run('avr-objcopy', ['-O', 'ihex', '-R', '.eeprom', `${out}/blink.elf`, `${out}/blink.hex`]);
const hex = readFileSync(`${out}/blink.hex`);
const manifest = { toolchain: ver, mcu: 'atmega328p', f_cpu: 16000000, sha256: createHash('sha256').update(hex).digest('hex'), bytes: hex.length };
writeFileSync(`${out}/blink.manifest.json`, JSON.stringify(manifest, null, 2));
console.log(manifest);
