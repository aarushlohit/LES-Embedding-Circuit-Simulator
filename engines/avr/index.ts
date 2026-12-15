// AVR firmware-emulation adapter (avr8js, MIT). Real instruction execution; no scripted outputs. Created by AarushLohit.
//
// TIMESTAMP CONVENTION (T13, measured and tested): avr8js invokes port listeners while an instruction executes, BEFORE that
// instruction's cycles are added. A pin sample is therefore stamped with the cycle count at the START of the instruction that
// wrote the I/O register. On hardware the pin changes at the end of that instruction, so stamps lead the physical edge by the
// instruction's duration (OUT/SBI/CBI: 1-2 cycles = 62.5-125 ns at 16 MHz). Intervals between edges are exact cycle counts.
//
// PIN QUALITY (T13, graph integrity): a pin configured as input is not driven by the MCU. Its level is unknown without a
// circuit model, so it is reported as quality 'missing' (raw 'Z'), never as a valid 0 V. With pull-up enabled, it is reported
// as 5 V 'estimated' (raw 'H'): a weak high that any external load could override.
import { CPU, avrInstruction, AVRTimer, timer0Config, AVRIOPort, portBConfig, PinState } from 'avr8js';
import type { Sample } from '../../packages/protocol/index.ts';

export class HexError extends Error {
  readonly line: number;
  constructor(line: number, msg: string) { super(`Intel HEX line ${line}: ${msg}`); this.name = 'HexError'; this.line = line; }
}
export type HexImage = { mem: Uint8Array; written: number; startAddress: number | null; startSegment: { cs: number; ip: number } | null };
export const HEX_MAX_TEXT_BYTES = 4 * 1024 * 1024;

/**
 * Strict Intel HEX loader (I8HEX/I16HEX/I32HEX). Accepted record types: 00 data, 01 EOF, 02 extended segment address,
 * 03 start segment address, 04 extended linear address, 05 start linear address. Anything else throws a HexError: unknown
 * types, malformed or over-long records, wrong lengths for fixed-size records, checksum failures, records after EOF, data
 * crossing a 64 KiB segment boundary, data beyond flash, overlapping (re-written) bytes, and a missing EOF.
 */
export function parseIntelHex(text: string, flashBytes = 32768): HexImage {
  if (text.length > HEX_MAX_TEXT_BYTES) throw new HexError(0, `input larger than ${HEX_MAX_TEXT_BYTES} characters`);
  if (!Number.isInteger(flashBytes) || flashBytes <= 0 || flashBytes % 2) throw new HexError(0, 'flash size must be a positive even integer');
  const mem = new Uint8Array(flashBytes); const seen = new Uint8Array(flashBytes);
  let base = 0, eofLine = 0, written = 0; let startAddress: number | null = null, startSegment: HexImage['startSegment'] = null;
  const lines = text.split(/\r?\n/);
  for (let ln = 1; ln <= lines.length; ln++) {
    const line = lines[ln - 1].trim();
    if (!line) continue;
    if (eofLine) throw new HexError(ln, `record after the EOF record on line ${eofLine}`);
    if (!/^:(?:[0-9A-Fa-f]{2}){5,260}$/.test(line)) throw new HexError(ln, `malformed record "${line.slice(0, 24)}"`);
    const b = line.slice(1).match(/../g)!.map((h) => parseInt(h, 16));
    const len = b[0], addr = (b[1] << 8) | b[2], type = b[3];
    if (b.length !== len + 5) throw new HexError(ln, `byte count ${len} does not match record length ${b.length - 5}`);
    if (b.reduce((a, v) => (a + v) & 0xff, 0) !== 0) throw new HexError(ln, 'checksum failure');
    const d = b.slice(4, 4 + len);
    const fixed = (n: number) => { if (len !== n) throw new HexError(ln, `type ${type.toString(16).padStart(2, '0')} record must carry ${n} bytes, has ${len}`); };
    switch (type) {
      case 0x00:
        if (addr + len > 0x10000) throw new HexError(ln, 'data record crosses a 64 KiB segment boundary');
        for (let i = 0; i < len; i++) {
          const a = base + addr + i;
          if (a >= flashBytes) throw new HexError(ln, `data at 0x${a.toString(16)} beyond ${flashBytes}-byte flash`);
          if (seen[a]) throw new HexError(ln, `byte 0x${a.toString(16)} written twice (overlapping records)`);
          seen[a] = 1; mem[a] = d[i]; written++;
        }
        break;
      case 0x01: fixed(0); if (addr !== 0) throw new HexError(ln, 'EOF record must have address 0000'); eofLine = ln; break;
      case 0x02: fixed(2); if (addr !== 0) throw new HexError(ln, 'type 02 record must have address 0000'); base = ((d[0] << 8) | d[1]) * 16; break;
      case 0x03: fixed(4); startSegment = { cs: (d[0] << 8) | d[1], ip: (d[2] << 8) | d[3] }; break;
      case 0x04: fixed(2); if (addr !== 0) throw new HexError(ln, 'type 04 record must have address 0000'); base = ((d[0] << 8) | d[1]) * 0x10000; break; // multiply: no sign bit
      case 0x05: fixed(4); startAddress = ((d[0] << 24) >>> 0) + ((d[1] << 16) | (d[2] << 8) | d[3]); break;
      default: throw new HexError(ln, `unsupported record type ${type.toString(16).padStart(2, '0')}`);
    }
  }
  if (!eofLine) throw new HexError(lines.length, 'missing EOF record');
  return { mem, written, startAddress, startSegment };
}
/** Backwards-compatible: flash image only. */
export const loadIntelHex = (text: string, flashBytes = 32768): Uint8Array => parseIntelHex(text, flashBytes).mem;

export function pinLevel(s: PinState): { value: number; quality: Sample['quality']; raw: string } {
  switch (s) {
    case PinState.High: return { value: 5, quality: 'valid', raw: '1' };
    case PinState.Low: return { value: 0, quality: 'valid', raw: '0' };
    case PinState.InputPullUp: return { value: 5, quality: 'estimated', raw: 'H' };
    default: return { value: 0, quality: 'missing', raw: 'Z' }; // floating input: unknown, plotted as a gap
  }
}

/** ATmega328P running a flash image with Timer0 and PORTB. D13 = PB5. Shared by tests (runBlink) and the desktop worker. */
export class BlinkMachine {
  readonly cpu: CPU; readonly port: AVRIOPort; readonly runId: string; readonly fCpu: number;
  private readonly onSample: (s: Sample) => void; private seq = 0; private lastRaw = '';
  constructor(hex: string, runId: string, fCpu: number, onSample: (s: Sample) => void) {
    this.runId = runId; this.fCpu = fCpu; this.onSample = onSample;
    const bytes = loadIntelHex(hex);
    this.cpu = new CPU(new Uint16Array(bytes.buffer, 0, bytes.length / 2));
    new AVRTimer(this.cpu, timer0Config);
    this.port = new AVRIOPort(this.cpu, portBConfig);
    this.port.addListener(() => this.sample(false));
    this.sample(true); // state at reset (t = 0): PB5 is an input
  }
  timeNs() { return ((BigInt(this.cpu.cycles) * 1_000_000_000n) / BigInt(this.fCpu)).toString(); }
  /** Emit the current D13 level; on listener calls only when it changed. `force` re-reads the real pin state (heartbeat). */
  sample(force: boolean) {
    const p = pinLevel(this.port.pinState(5));
    if (!force && p.raw === this.lastRaw) return;
    this.lastRaw = p.raw;
    this.onSample({ runId: this.runId, channelId: 'gpio.D13', seq: this.seq++, timeNs: this.timeNs(), clock: 'simulation',
      value: p.value, unit: 'V', quality: p.quality, source: 'firmware', raw: p.raw });
  }
  advanceTo(cycles: number) { while (this.cpu.cycles < cycles) { avrInstruction(this.cpu); this.cpu.tick(); } }
}

export type RunOpts = { hex: string; runId: string; seconds: number; fCpu?: number };
export type AvrRun = { samples: Sample[]; cycles: number; fCpu: number };

/** Run firmware for `seconds` of SIMULATED time and record PB5 (Arduino D13) level changes. */
export function runBlink(o: RunOpts): AvrRun {
  const fCpu = o.fCpu ?? 16_000_000; const samples: Sample[] = [];
  const m = new BlinkMachine(o.hex, o.runId, fCpu, (s) => samples.push(s));
  m.advanceTo(Math.floor(o.seconds * fCpu));
  return { samples, cycles: m.cpu.cycles, fCpu };
}
