// WebAssembly execution mode (ESP32 compatibility layer): the student's sketch is compiled by a real C++ compiler (clang, wasm32, libc++)
// against the LES Arduino-ESP32 header (engines/wasm/shim) and runs here inside the WebAssembly sandbox. This is NOT ESP32 machine code:
// the CPU is WebAssembly, ints/pointers are 32-bit like the ESP32, and every hardware access is an import implemented below on top of the
// simulator Host (same pins, nets, ADC, PWM, I2C, interrupts and clock as the other engines). Created by AarushLohit.
//
// Time is virtual. delay()/delayMicroseconds()/yield() suspend the program (binaryen asyncify) and advance the virtual clock; every other
// import charges a small fixed cost so busy-wait loops on millis()/digitalRead() make progress. Interrupt handlers, hardware-timer alarms and
// I2C slave callbacks are exported C functions called between suspension points (they may not suspend).
import { SketchError, type Host } from './arduino.ts';

const QUANTUM_US = 250; // a program that never sleeps still hands control back every 250 virtual microseconds
const ASYNC_BYTES = 65536;
class ProgramExit extends Error { code: number; constructor(code: number) { super(`exit(${code})`); this.code = code; } }
type Ex = WebAssembly.Exports & { memory: WebAssembly.Memory; les_run(): void; les_call_isr(i: number): void; les_call_timer(i: number): void; les_async_buf(): number; _initialize?(): void;
  asyncify_start_unwind(p: number): void; asyncify_stop_unwind(): void; asyncify_start_rewind(p: number): void; asyncify_stop_rewind(): void;
  les_wire_rxbuf(b: number): number; les_wire_deliver(b: number, n: number): void; les_wire_request(b: number): number; les_wire_replybuf(b: number): number; les_scratch(): number; les_mqtt_deliver(o: number, t: number, p: number, n: number): void };

/** Structurally the part of `Interp` that Simulation uses, backed by a compiled WebAssembly module. */
export class WasmInterp {
  now = 0; done = false; error: SketchError | null = null; // virtual microseconds
  readonly isrs = new Map<number, { fn: string; mode: number }>();
  readonly wire = { began: false, slaveAddr: -1, sda: -1, scl: -1 };
  readonly mqttCb = { fn: null as string | null };
  readonly timers: { on: boolean; period: number; reload: boolean; next: number }[] = [];
  readonly stats = { suspensions: 0, imports: 0 };
  private readonly host: Host; private readonly nvm: Map<string, unknown>; private ex!: Ex; private buf = 0;
  private state = 0; private ret = 0; private noSuspend = false; private started = false; private lastYield = 0; private adcBits = 12; private rng = 0x2545f491;
  private rx: number[] = []; private readonly libSelf = new Map<number, Record<string, unknown>>();

  constructor(module: WebAssembly.Module, host: Host, nvm?: Map<string, unknown>) {
    this.host = host; this.nvm = nvm ?? new Map();
    const imports = this.buildImports(module);
    try { this.ex = new WebAssembly.Instance(module, imports).exports as Ex; } catch (e) { throw new SketchError(`WebAssembly module could not be instantiated: ${(e as Error).message}`, 0); }
    if (typeof this.ex.asyncify_start_unwind !== 'function') throw new SketchError('the compiled module was not prepared for suspension (asyncify): rebuild it with the LES compiler step', 0);
    this.buf = this.ex.les_async_buf(); const dv = new DataView(this.ex.memory.buffer); dv.setUint32(this.buf, this.buf + 8, true); dv.setUint32(this.buf + 4, this.buf + ASYNC_BYTES, true);
  }

  // ---- memory helpers (the buffer is re-read after every call: wasm memory can grow)
  private u8() { return new Uint8Array(this.ex.memory.buffer); }
  private cstr(p: number) { const m = this.u8(); let e = p; while (m[e]) e++; return new TextDecoder().decode(m.subarray(p, e)); }
  private bytes(p: number, n: number) { return Array.from(this.u8().subarray(p, p + n)); }
  private text(p: number, n: number) { const m = this.u8(); let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(m[p + i]); return s; }

  /** Wrap an import: charge its virtual-time cost, run it, and suspend the program when the quantum is used up (or `force`). */
  private sys(cost: number, fn: (...a: number[]) => number | void, force = false) {
    return (...a: number[]): number => {
      if (this.state === 2) { this.ex.asyncify_stop_rewind(); this.state = 0; return this.ret; } // resumed: this is the call that suspended
      this.stats.imports++; this.now += cost; const r = (fn(...a) as number | undefined) ?? 0;
      if (!this.noSuspend && (force || this.now - this.lastYield >= QUANTUM_US)) { this.ret = r; this.lastYield = this.now; this.stats.suspensions++; this.ex.asyncify_start_unwind(this.buf); this.state = 1; }
      return r;
    };
  }
  private buildImports(module: WebAssembly.Module): WebAssembly.Imports {
    const h = this.host; const ts = (c: number) => Math.max(0, Math.floor(c));
    const mode = (m: number): 'in' | 'out' | 'pullup' => (m === 0x03 ? 'out' : m === 0x05 ? 'pullup' : 'in');
    const L: Record<string, (...a: number[]) => number | void> = {
      pin_mode: (p, m) => h.pinMode(p, mode(m)), digital_write: (p, v) => h.digitalWrite(p, v ? 1 : 0), digital_read: (p) => h.digitalRead(p),
      analog_read: (p) => { const c = h.analogRead(p); return this.adcBits === 12 ? c : Math.round((c * (2 ** this.adcBits - 1)) / 4095); },
      analog_write: (p, v) => h.analogWrite(p, v), tone: (p, hz) => h.tone(p, hz >>> 0), no_tone: (p) => h.noTone(p), servo: (p, a) => h.servo(p, a),
      millis: () => ts(this.now / 1000) >>> 0, micros: () => ts(this.now) >>> 0, delay_us: (us) => { this.now += (us >>> 0) || 2; }, // delay(0)/yield()/the end of loop() still cost a scheduler tick: virtual time never stands still
      serial_write: (port, p, n) => { if (port === 0) h.print(this.text(p, n)); }, serial_available: (port) => (port === 0 ? this.rx.length : 0),
      serial_read: (port, consume) => { if (port !== 0 || !this.rx.length) return -1; return consume ? this.rx.shift()! : this.rx[0]; },
      attach_isr: (pin, idx, m) => { this.isrs.set(pin, { fn: String(idx), mode: m === 1 ? 3 : m === 2 ? 2 : m === 3 ? 1 : m === 4 ? 0 : 3 }); }, detach_isr: (pin) => { this.isrs.delete(pin); },
      timer_set: (idx, periodUs, reload, on) => { this.timers[idx] = { on: !!on && periodUs > 0, period: periodUs, reload: !!reload, next: this.now + Math.max(1, periodUs) }; },
      i2c_begin: (bus, sda, scl, addr) => { if (bus === 0) { const d = sda < 0 ? 21 : sda, c = scl < 0 ? 22 : scl; this.wire.began = true; this.wire.sda = d; this.wire.scl = c; this.wire.slaveAddr = addr; h.pinMode(d, 'pullup'); h.pinMode(c, 'pullup'); } }, // Wire.begin() enables the pull-ups
      i2c_write: (bus, addr, p, n) => { this.now += (n + 1) * 90; return bus === 0 && h.i2c ? h.i2c.write(this as never, addr, this.bytes(p, n)) : 2; },
      i2c_read: (bus, addr, p, n) => { this.now += (n + 1) * 90; if (bus !== 0 || !h.i2c) return 0; const d = h.i2c.read(this as never, addr, n).slice(0, n); this.u8().set(d, p); return d.length; },
      lcd: (rs, en, d4, d5, d6, d7, op, a, b) => { const pins = [rs, en, d4, d5, d6, d7]; if (op === 0) h.lcd?.(pins, { k: 'begin', cols: a, rows: b }); else if (op === 1) h.lcd?.(pins, { k: 'clear' }); else if (op === 2) h.lcd?.(pins, { k: 'cursor', col: a, row: b }); else h.lcd?.(pins, { k: 'print', text: String.fromCharCode(a & 0xff) }); },
      nvm_set: (k, p, n) => { this.nvm.set(`w:${this.cstr(k)}`, this.u8().slice(p, p + n)); },
      nvm_get: (k, p, cap) => { const v = this.nvm.get(`w:${this.cstr(k)}`); if (!(v instanceof Uint8Array)) return -1; this.u8().set(v.subarray(0, cap), p); return v.length; },
      nvm_del: (k) => { this.nvm.delete(`w:${this.cstr(k)}`); }, nvm_clear: (pre) => { const pf = `w:${this.cstr(pre)}`; for (const k of [...this.nvm.keys()]) if (k.startsWith(pf)) this.nvm.delete(k); },
      lib: (obj, kp, mp, ap, n) => { const r = this.libCall(obj, kp, mp, ap, n); return typeof r === 'number' ? r : typeof r === 'boolean' ? +r : 0; },
      lib_str: (obj, kp, mp, ap, n, out, cap) => { const r = String(this.libCall(obj, kp, mp, ap, n) ?? ''); const b = new TextEncoder().encode(r).slice(0, Math.max(0, cap)); this.u8().set(b, out); return b.length; },
      spi_transfer: () => 0xff, adc_resolution: (bits) => { this.adcBits = Math.max(1, Math.min(16, bits)); },
    };
    const cost: Record<string, number> = { analog_read: 20, serial_write: 2, lcd: 40, nvm_set: 500, nvm_get: 50, delay_us: 0, spi_transfer: 2 };
    const les: Record<string, unknown> = {}; for (const [k, f] of Object.entries(L)) les[k] = this.sys(cost[k] ?? 1, f, k === 'delay_us');
    const wasi: Record<string, unknown> = {
      fd_write: (fd: number, iovs: number, n: number, out: number) => { const dv = new DataView(this.ex.memory.buffer); let total = 0, s = ''; for (let i = 0; i < n; i++) { const p = dv.getUint32(iovs + i * 8, true), l = dv.getUint32(iovs + i * 8 + 4, true); s += this.text(p, l); total += l; } if (fd === 1 || fd === 2) h.print(s); dv.setUint32(out, total, true); return 0; },
      clock_time_get: (_id: number, _prec: bigint, out: number) => { new DataView(this.ex.memory.buffer).setBigUint64(out, BigInt(Math.floor(this.now)) * 1000n, true); return 0; },
      random_get: (p: number, n: number) => { const m = this.u8(); for (let i = 0; i < n; i++) { this.rng ^= this.rng << 13; this.rng ^= this.rng >>> 17; this.rng ^= this.rng << 5; m[p + i] = this.rng & 0xff; } return 0; },
      environ_sizes_get: (a: number, b: number) => { const dv = new DataView(this.ex.memory.buffer); dv.setUint32(a, 0, true); dv.setUint32(b, 0, true); return 0; }, environ_get: () => 0,
      args_sizes_get: (a: number, b: number) => { const dv = new DataView(this.ex.memory.buffer); dv.setUint32(a, 0, true); dv.setUint32(b, 0, true); return 0; }, args_get: () => 0,
      proc_exit: (code: number) => { throw new ProgramExit(code); }, sched_yield: () => 0, fd_close: () => 0, fd_seek: () => 70, fd_fdstat_get: () => 8, fd_prestat_get: () => 8, fd_prestat_dir_name: () => 8,
    };
    const out: Record<string, Record<string, unknown>> = { les, wasi_snapshot_preview1: wasi };
    for (const im of WebAssembly.Module.imports(module)) { // unknown imports: les.* are a hard error (wrong shim version); wasi.* are "not supported"
      if (im.kind !== 'function') continue; out[im.module] ??= {};
      if (!(im.name in out[im.module])) { if (im.module === 'les') throw new SketchError(`module needs host import les.${im.name}, which this version of LES does not provide`, 0); out[im.module][im.name] = () => 52; }
    }
    return out as WebAssembly.Imports;
  }

  /** Simulated libraries (WiFi, PubSubClient, Adafruit sensors) live in the host; a call carries the object id, class, method and up to 6 args. */
  private libCall(obj: number, kp: number, mp: number, ap: number, n: number): unknown {
    const kind = this.cstr(kp), method = this.cstr(mp); const dv = new DataView(this.ex.memory.buffer); const args: unknown[] = [];
    for (let i = 0; i < n; i++) { const o = ap + i * 16; args.push(dv.getUint32(o + 12, true) === 1 ? this.cstr(dv.getUint32(o + 8, true)) : dv.getFloat64(o, true)); }
    if (kind === 'PubSubClient' && method === 'setCallback') { this.mqttCb.fn = `mqtt:${obj}`; return 1; }
    if (!this.host.lib) throw new SketchError(`'${kind}' is not available in this simulator host`, 0);
    return this.host.lib(kind === 'wifi' ? 'wifi' : kind, method, args, (this.libSelf.get(obj) ?? (this.libSelf.set(obj, {}), this.libSelf.get(obj)!)), this as never);
  }
  private fail(e: unknown) {
    if (e instanceof ProgramExit) { this.done = true; return; }
    const msg = e instanceof Error ? e.message : String(e);
    this.error = new SketchError(e instanceof WebAssembly.RuntimeError ? `program stopped: ${msg} (abort(), a failed assert, a null/invalid pointer or an out-of-range array access)` : `program stopped: ${msg}`, 0); this.done = true;
  }
  /** Run (or resume) the program until it next suspends. */
  private step() {
    const ex = this.ex;
    try {
      if (!this.started) { this.started = true; ex._initialize?.(); ex.les_run(); } // boot: C++ static constructors, then setup() and loop()
      else { this.state = 2; ex.asyncify_start_rewind(this.buf); ex.les_run(); }
      if (this.state === 1) { ex.asyncify_stop_unwind(); this.state = 0; } else this.done = true; // returned without suspending: the program ended
    } catch (e) { this.state = 0; this.fail(e); }
  }
  *run(): Generator<void, void, void> { while (!this.done) { this.step(); yield; } }

  /** Handlers run between suspension points and cannot suspend (delays inside them are ignored, as on hardware). */
  private callHandler(f: () => void, atUs?: number) {
    const t0 = this.now; if (atUs !== undefined) this.now = atUs; this.noSuspend = true;
    try { f(); } catch (e) { this.fail(e); } finally { this.noSuspend = false; }
    this.now = atUs !== undefined ? Math.max(t0, atUs) : t0 + 4;
  }
  runIsr(name: string, args: unknown[] = [], atUs?: number): void {
    if (!this.started || this.done) return;
    if (name.startsWith('mqtt:')) { // PubSubClient callback(topic, payload, length): the message is copied into the module's scratch buffer first
      const topic = String(args[0] ?? ''), payload = (args[1] as number[]) ?? []; const sc = this.ex.les_scratch(); const m = this.u8();
      const tb = new TextEncoder().encode(topic).slice(0, 200); m.set(tb, sc); m[sc + tb.length] = 0; const pb = payload.slice(0, 1900); m.set(pb, sc + 256); m[sc + 256 + pb.length] = 0;
      this.callHandler(() => this.ex.les_mqtt_deliver(Number(name.slice(5)), sc, sc + 256, pb.length), atUs); return;
    }
    this.callHandler(() => this.ex.les_call_isr(Number(name)), atUs);
  }
  runDueTimers(limitUs = Infinity): void {
    if (!this.started) return;
    this.timers.forEach((t, idx) => {
      for (let g = 0; t && t.on && t.next <= limitUs && t.next <= this.now && g < 100000 && !this.done; g++) { const due = t.next; if (t.reload) t.next += Math.max(1, t.period); else t.on = false; this.callHandler(() => this.ex.les_call_timer(idx), due); }
    });
  }
  serialIn(text: string) { for (const ch of text) this.rx.push(ch.charCodeAt(0) & 0xff); if (this.rx.length > 4096) this.rx.splice(0, this.rx.length - 4096); }
  i2cReceive(bytes: number[], atUs: number) { if (this.wire.slaveAddr < 0 || !this.started) return; this.callHandler(() => { const p = this.ex.les_wire_rxbuf(0); this.u8().set(bytes.slice(0, 256), p); this.ex.les_wire_deliver(0, Math.min(256, bytes.length)); }, atUs); }
  i2cRequest(n: number, atUs: number): number[] { if (this.wire.slaveAddr < 0 || !this.started) return []; let out: number[] = []; this.callHandler(() => { const k = this.ex.les_wire_request(0); out = this.bytes(this.ex.les_wire_replybuf(0), Math.min(k, n)); }, atUs); return out; }
  peek(): unknown { return undefined; }
}
