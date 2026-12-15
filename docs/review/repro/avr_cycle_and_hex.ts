import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module'; const { CPU, avrInstruction, AVRTimer, timer0Config, AVRIOPort, portBConfig } = createRequire('/home/aarush/Myoffice/Opensource/LES/package.json')('avr8js');
import { loadIntelHex, runBlink } from '/home/aarush/Myoffice/Opensource/LES/engines/avr/index.ts';
const hex = readFileSync('/home/aarush/Myoffice/Opensource/LES/firmware/reference/avr-blink/build/blink.hex', 'utf8');
const b = loadIntelHex(hex); const cpu = new CPU(new Uint16Array(b.buffer, 0, b.length / 2)); new AVRTimer(cpu, timer0Config);
const port = new AVRIOPort(cpu, portBConfig); const writes: number[] = [];
port.addListener(() => writes.push(cpu.cycles));
while (cpu.cycles < 16e6 * 2.2) { avrInstruction(cpu); cpu.tick(); }
const d = writes.slice(1).map((c, i) => c - writes[i]);
console.log('PORTB write cycles:', writes.slice(0, 6), '\ndeltas:', [...new Set(d)], 'oracle: 8000005');
const r = runBlink({ hex, runId: 'x', seconds: 2.2 });
console.log('runBlink timeNs:', r.samples.map((s) => s.timeNs).slice(0, 5));
console.log('ns rounding: 8000005 cycles =', 8000005 / 16, 'ns exact; integer division gives', (8000005n * 1000000000n) / 16000000n);
// Intel HEX type 02 (extended segment address) record is silently ignored by loadIntelHex:
const seg = ':020000021000EC\n:0100000055AA\n:00000001FF\n';
try { const m = loadIntelHex(seg, 0x20000); console.log('type02 ignored -> byte placed at 0x0:', m[0].toString(16), 'at 0x10000:', m[0x10000].toString(16), '(correct address is 0x10000)'); } catch (e) { console.log('type02 err', (e as Error).message); }
