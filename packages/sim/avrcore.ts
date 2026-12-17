// Real-firmware UNO backend: runs the avr-gcc-compiled program (Intel HEX) on avr8js (ATmega328P at 16 MHz) and presents it to
// the Simulation exactly like the interpreter does (same Host calls), so the wired circuit reacts to what the REAL firmware does.
// Any valid C++ that avr-gcc accepts runs here. Pins are derived from the actual PORT/DDR/timer-compare edges, never from the
// source text: a fast-toggling pin is classified from measured period/duty as PWM, tone or servo pulses. Created by AarushLohit.
//
// Still simulated (and said so in the UI): the 5 V electrical world, ADC input voltages, I2C slaves and sensors. Not modelled:
// watchdog timer, sleep modes' power effects, HD44780 LCD decoding from raw pins (use the interpreter path for LiquidCrystal).
import { CPU, avrInstruction, AVRTimer, timer0Config, timer1Config, timer2Config, AVRIOPort, portBConfig, portCConfig, portDConfig, PinState, AVRUSART, usart0Config, AVRADC, adcConfig, AVRTWI, twiConfig, AVREEPROM, EEPROMMemoryBackend, eepromConfig, AVRSPI, spiConfig } from 'avr8js';
import { parseIntelHex } from '../../engines/avr/index.ts';
import { SketchError, type Host } from './arduino.ts';

export const F_CPU = 16_000_000;
const SLICE = 4000; // cycles per generator step (250 µs of virtual time): input sampling granularity
const FAST_PERIOD_CYC = 21 * (F_CPU / 1000); // a pin that repeats faster than ~48 Hz is treated as PWM / tone / servo
const QUIET_CYC = 60 * (F_CPU / 1000); // a periodic pin silent this long is static again

type PinTrack = { mode: 'in' | 'pullup' | 'out' | null; level: 0 | 1; riseAt: number; per: number; hi: number; lastEdge: number; periodic: boolean; sent: string };
const arduinoPin = (port: 'B' | 'C' | 'D', bit: number) => (port === 'D' ? bit : port === 'B' ? 8 + bit : 14 + bit);

/** Structurally the part of `Interp` that Simulation uses, backed by real AVR instruction execution. */
export class AvrInterp {
  now = 0; done = false; error: SketchError | null = null; // virtual microseconds
  readonly isrs = new Map<number, { fn: string; mode: number }>();
  readonly wire = { began: false, slaveAddr: -1, sda: -1, scl: -1 };
  readonly mqttCb = { fn: null as string | null };
  readonly cpu: CPU; readonly usart: AVRUSART; private readonly adc: AVRADC; private readonly twi: AVRTWI;
  private readonly ports: Record<'B' | 'C' | 'D', AVRIOPort>; private readonly pins = new Map<number, PinTrack>();
  private rx: number[] = []; private lastIn = new Map<number, number>(); private twiBuf = { addr: 0, write: true, out: [] as number[], inb: [] as number[], inPos: 0 };
  readonly stats = { instructions: 0 };
  private lcds: { pins: number[]; cols: number; rows: number; mode4: boolean; hi: number | null; begun: boolean }[] = [];

  private readonly host: Host;
  constructor(hex: string, host: Host, nvm?: Map<string, unknown>) {
    this.host = host;
    let image; try { image = parseIntelHex(hex, 32768); } catch (e) { throw new SketchError(`compiled firmware could not be loaded: ${(e as Error).message}`, 0); }
    const prog = new Uint16Array(16384); for (let i = 0; i < image.mem.length; i += 2) prog[i >> 1] = image.mem[i] | (image.mem[i + 1] << 8);
    this.cpu = new CPU(prog);
    new AVRTimer(this.cpu, timer0Config); new AVRTimer(this.cpu, timer1Config); new AVRTimer(this.cpu, timer2Config);
    this.ports = { B: new AVRIOPort(this.cpu, portBConfig), C: new AVRIOPort(this.cpu, portCConfig), D: new AVRIOPort(this.cpu, portDConfig) };
    this.usart = new AVRUSART(this.cpu, usart0Config, F_CPU); this.adc = new AVRADC(this.cpu, adcConfig);
    this.twi = new AVRTWI(this.cpu, twiConfig, F_CPU);
    const spi = new AVRSPI(this.cpu, spiConfig, F_CPU); spi.onByte = () => spi.completeTransfer(0xff);
    let mem = nvm?.get('eeprom') as Uint8Array | undefined; let fresh = false; if (!(mem instanceof Uint8Array) || mem.length !== 1024) { mem = new Uint8Array(1024).fill(0xff); fresh = true; } // the image is registered in the persistent store only when the program first writes it
    const backend = new EEPROMMemoryBackend(1024); backend.memory.set(mem); new AVRESave(this.cpu, backend, mem, () => { if (fresh) { nvm?.set('eeprom', mem!); fresh = false; } }); // EEPROM survives Stop/Start like a power cycle
    this.usart.onByteTransmit = (v) => this.host.print(String.fromCharCode(v));
    for (const k of ['B', 'C', 'D'] as const) this.ports[k].addListener(() => this.onPort(k));
    this.twi.eventHandler = this.twiHandler();
    // Wire.begin(address) would make this board an I2C slave. avr8js emulates the TWI master only, so say so instead of letting the firmware wait forever.
    this.cpu.writeHooks[0xba] = (value) => { if (value >> 1) { this.error = new SketchError('This UNO sketch uses I2C slave mode (Wire.begin(address) / onReceive / onRequest). The AVR emulator only supports the I2C master, so this board cannot run as a slave in AVR firmware mode. Select the interpreter for this board, or use an ESP32 board as the slave.', 0); this.done = true; } return false; };
  }

  /** HD44780 displays wired to this board (pins = [RS, E, D4, D5, D6, D7] as Arduino pin numbers). The real LiquidCrystal library's pin traffic is decoded here. */
  setLcds(sets: { pins: number[]; cols: number; rows: number }[]) { this.lcds = sets.map((s) => ({ ...s, mode4: false, hi: null, begun: false })); }
  private lcdPin(p: number) { return this.lcds.some((l) => l.pins.includes(p)); }
  private lcdFall(p: number) {
    for (const l of this.lcds) {
      if (l.pins[1] !== p) continue;
      const lv = (i: number) => this.track(l.pins[i]).level; const rs = lv(0); const nib = lv(2) | (lv(3) << 1) | (lv(4) << 2) | (lv(5) << 3);
      if (!l.mode4 && rs === 0) { if (nib === 2) { l.mode4 = true; if (!l.begun) { l.begun = true; this.host.lcd?.(l.pins, { k: 'begin', cols: l.cols, rows: l.rows }); } } continue; } // 0x3 x3 then 0x2: 4-bit mode
      if (l.hi === null) { l.hi = nib; continue; }
      const byte = (l.hi << 4) | nib; l.hi = null;
      if (rs === 1) { this.host.lcd?.(l.pins, { k: 'print', text: String.fromCharCode(byte) }); continue; }
      if (byte === 0x01) this.host.lcd?.(l.pins, { k: 'clear' });
      else if (byte === 0x02) this.host.lcd?.(l.pins, { k: 'cursor', col: 0, row: 0 });
      else if (byte & 0x80) {
        const a = byte & 0x7f; const base = [0x00, 0x40, 0x14, 0x54]; let row = 0; for (let r = 0; r < Math.min(4, l.rows); r++) if (a >= base[r]) row = r;
        this.host.lcd?.(l.pins, { k: 'cursor', col: a - base[row], row });
      }
    }
  }

  private track(p: number): PinTrack { let t = this.pins.get(p); if (!t) { t = { mode: null, level: 0, riseAt: -1, per: 0, hi: 0, lastEdge: -1, periodic: false, sent: '' }; this.pins.set(p, t); } return t; }

  /** A PORT/DDR/timer-override change on one port: diff every pin and turn changes into Host calls stamped with the exact cycle. */
  private onPort(port: 'B' | 'C' | 'D') {
    const cyc = this.cpu.cycles; this.now = cyc / (F_CPU / 1e6);
    for (let bit = 0; bit < (port === 'C' ? 6 : 8); bit++) {
      if (port === 'B' && bit > 5) continue; // PB6/PB7 are the crystal
      const p = arduinoPin(port, bit); const t = this.track(p); const st = this.ports[port].pinState(bit);
      if (st === PinState.Input || st === PinState.InputPullUp) {
        const m = st === PinState.InputPullUp ? 'pullup' : 'in';
        // a pin that was never driven or pulled up is simply an untouched input (reset state): it is not registered, so graphs list only pins the program really uses
        if (t.mode !== m) { const untouched = t.mode === null && m === 'in'; t.mode = m; t.periodic = false; if (!untouched) this.host.pinMode(p, m); }
        continue;
      }
      const lvl: 0 | 1 = st === PinState.High ? 1 : 0;
      if (t.mode !== 'out') { t.mode = 'out'; t.level = 0; t.lastEdge = -1; t.riseAt = -1; t.periodic = false; this.host.pinMode(p, 'out'); if (lvl === 0) continue; }
      if (lvl === t.level && t.lastEdge >= 0) continue;
      const wasLvl = t.level; t.level = lvl;
      if (lvl === 1) { if (t.riseAt >= 0) t.per = cyc - t.riseAt; t.riseAt = cyc; }
      else if (wasLvl === 1 && t.riseAt >= 0) t.hi = cyc - t.riseAt;
      t.lastEdge = cyc;
      if (wasLvl === 1 && lvl === 0) this.lcdFall(p);
      if (t.per > 0 && t.per < FAST_PERIOD_CYC && t.hi > 0 && !this.lcdPin(p)) t.periodic = true; // repeating faster than ~48 Hz
      if (!t.periodic) this.host.digitalWrite(p, lvl);
    }
  }

  /** Periodic pins are reported as the average they present to the circuit: servo pulse, tone, or PWM duty (from measured edges). */
  private flushPins() {
    const cyc = this.cpu.cycles;
    for (const [p, t] of this.pins) {
      if (t.mode !== 'out') continue;
      if (t.periodic && cyc - t.lastEdge > QUIET_CYC) { t.periodic = false; t.sent = ''; this.host.digitalWrite(p, t.level); continue; }
      if (!t.periodic || t.per <= 0) continue;
      const perUs = t.per / (F_CPU / 1e6), hiUs = t.hi / (F_CPU / 1e6), duty = Math.min(1, Math.max(0, t.hi / t.per));
      // a 50 % square wave is indistinguishable from analogWrite(128) electrically, so it is reported as a tone
      let sig: string; let apply: () => void;
      if (perUs >= 15000 && perUs <= 25000 && hiUs >= 400 && hiUs <= 2700) { // servo pulse train
        const ang = Math.min(180, Math.max(0, Math.round(((hiUs - 544) / (2400 - 544)) * 180))); sig = `s${ang}`; apply = () => this.host.servo(p, ang);
      } else if (Math.abs(duty - 0.5) < 0.03 && perUs < 12000) { const hz = Math.round(1e6 / perUs); sig = `t${Math.round(hz / 5)}`; apply = () => this.host.tone(p, hz); }
      else { const d = Math.round(duty * 255); sig = `p${d}`; apply = () => this.host.analogWrite(p, d); }
      if (sig !== t.sent) { t.sent = sig; this.now = cyc / (F_CPU / 1e6); apply(); }
    }
  }

  // ---- I2C master (Wire): each transaction is handed to the simulated bus (slave MCUs, sensor parts)
  private twiHandler() {
    const b = this.twiBuf; const bus = () => this.host.i2c;
    const flush = () => { if (b.write && b.out.length && bus()) bus()!.write(this as never, b.addr, b.out); b.out = []; };
    return {
      start: () => { flush(); this.twi.completeStart(); },
      stop: () => { flush(); this.twi.completeStop(); },
      connectToSlave: (addr: number, write: boolean) => { b.addr = addr; b.write = write; b.out = []; b.inb = []; b.inPos = 0; const ok = !!bus() && (bus()!.probe ? bus()!.probe!(this as never, addr) : false); this.twi.completeConnect(ok); },
      writeByte: (v: number) => { b.out.push(v); this.twi.completeWrite(true); },
      readByte: () => { if (!b.inb.length && bus()) b.inb = bus()!.read(this as never, b.addr, 32); this.twi.completeRead(b.inb[b.inPos++] ?? 0xff); },
    };
  }

  /** Serial Monitor input: bytes are delivered to the USART at its baud pace (the firmware reads them with Serial.read etc.). */
  serialIn(text: string) { for (const ch of text) this.rx.push(ch.charCodeAt(0) & 0xff); if (this.rx.length > 4096) this.rx.splice(0, this.rx.length - 4096); }
  i2cReceive(): void { /* the real firmware is a Wire master here; slave mode is not emulated */ }
  i2cRequest(): number[] { return []; }
  runDueTimers(): void { /* hardware timers run inside the CPU */ }
  runIsr(): void { /* hardware interrupts are taken by the CPU */ }
  peek(): unknown { return undefined; }

  private sampleInputs() {
    // every pin that the firmware is not driving is fed from the circuit: a plain pinMode(p, INPUT) leaves DDR unchanged, so such a pin never shows up as a port event
    for (let p = 2; p <= 19; p++) {
      if (this.pins.get(p)?.mode === 'out') continue;
      const lvl = this.host.digitalRead(p); if (this.lastIn.get(p) === lvl) continue; this.lastIn.set(p, lvl);
      const [port, bit] = p <= 7 ? ['D', p] : p <= 13 ? ['B', p - 8] : ['C', p - 14]; this.ports[port as 'B' | 'C' | 'D'].setPin(bit as number, !!lvl);
    }
    // never-configured pins read as their idle level too: UNO inputs after reset float; sketches that read them set pinMode first.
    // refreshed every slice (not only once the ADC is enabled): the very first conversion must already see the wired voltage
    for (let ch = 0; ch < 6; ch++) { const counts = this.host.analogRead(14 + ch); this.adc.channelValues[ch] = (counts / 1023) * 5; }
    while (this.rx.length && !this.usart.rxBusy) { if (this.usart.writeByte(this.rx[0]) === false) break; this.rx.shift(); }
  }

  *run(): Generator<void, void, void> {
    while (!this.done) {
      try {
        this.sampleInputs();
        const end = this.cpu.cycles + SLICE;
        while (this.cpu.cycles < end) { avrInstruction(this.cpu); this.cpu.tick(); }
        this.stats.instructions += SLICE;
        this.flushPins(); this.now = this.cpu.cycles / (F_CPU / 1e6);
      } catch (e) { this.error = new SketchError(`AVR firmware stopped: ${(e as Error).message}`, 0); this.done = true; return; }
      yield;
    }
  }
}

/** Mirrors EEPROM writes into the persistent array so a Stop/Start power cycle keeps them. */
class AVRESave {
  constructor(cpu: CPU, backend: EEPROMMemoryBackend, persist: Uint8Array, touched: () => void) {
    const e = new AVREEPROM(cpu, backend, eepromConfig);
    void e;
    const orig = backend.writeMemory.bind(backend); backend.writeMemory = (addr: number, value: number) => { orig(addr, value); persist[addr] = value; touched(); };
    const origErase = backend.eraseMemory.bind(backend); backend.eraseMemory = (addr: number) => { origErase(addr); persist[addr] = 0xff; touched(); };
  }
}
