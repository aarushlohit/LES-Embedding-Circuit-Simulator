// AVR firmware-emulation adapter (avr8js, MIT). Real instruction execution; no scripted outputs.
import { CPU, avrInstruction, AVRTimer, timer0Config, AVRIOPort, portBConfig } from 'avr8js';
import type { Sample } from '../../packages/protocol/index.ts';

/** Minimal Intel HEX loader. Throws on malformed or checksum-failing records. */
export function loadIntelHex(text: string, flashBytes = 32768): Uint8Array {
  const mem = new Uint8Array(flashBytes);
  let high = 0, eof = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (!/^:([0-9A-Fa-f]{2})+$/.test(line)) throw new Error(`bad hex record: ${line.slice(0, 20)}`);
    const b = line.slice(1).match(/../g)!.map((h) => parseInt(h, 16));
    const len = b[0], type = b[3];
    if (b.length !== len + 5) throw new Error('hex record length mismatch');
    if (b.reduce((a, v) => (a + v) & 0xff, 0) !== 0) throw new Error('hex checksum failure');
    const addr = (b[1] << 8) | b[2];
    if (type === 0) {
      for (let i = 0; i < len; i++) {
        const a = high + addr + i;
        if (a >= flashBytes) throw new Error('hex data beyond flash');
        mem[a] = b[4 + i];
      }
    } else if (type === 1) eof = true;
    else if (type === 4) high = ((b[4] << 8) | b[5]) << 16;
  }
  if (!eof) throw new Error('hex missing EOF record');
  return mem;
}

export type RunOpts = { hex: string; runId: string; seconds: number; fCpu?: number };
export type AvrRun = { samples: Sample[]; cycles: number; fCpu: number };

/** Run firmware for `seconds` of SIMULATED time and record PB5 (Arduino D13) transitions. */
export function runBlink(o: RunOpts): AvrRun {
  const fCpu = o.fCpu ?? 16_000_000;
  const bytes = loadIntelHex(o.hex);
  const prog = new Uint16Array(bytes.buffer, 0, bytes.length / 2);
  const cpu = new CPU(prog);
  new AVRTimer(cpu, timer0Config);
  const portB = new AVRIOPort(cpu, portBConfig);
  const samples: Sample[] = [];
  let seq = 0;
  const emit = (v: number) => samples.push({
    runId: o.runId, channelId: 'gpio.D13', seq: seq++,
    timeNs: ((BigInt(cpu.cycles) * 1_000_000_000n) / BigInt(fCpu)).toString(),
    clock: 'simulation', value: v, unit: 'V', quality: 'valid', source: 'firmware',
  });
  let last = 0;
  portB.addListener(() => {
    const v = portB.pinState(5) === 1 /* High */ ? 5 : 0;
    if (v !== last) { last = v; emit(v); }
  });
  const limit = Math.floor(o.seconds * fCpu);
  while (cpu.cycles < limit) { avrInstruction(cpu); cpu.tick(); }
  return { samples, cycles: cpu.cycles, fCpu };
}
