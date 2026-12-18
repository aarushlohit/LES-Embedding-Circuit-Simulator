// Simulation = interpreter(s) (the student's sketch per MCU) + electrical solver (the wired circuit) on one virtual clock. Created by AarushLohit.
// Every result from this module is simulated: source "behavioral", never firmware execution. Wi-Fi, MQTT and the I2C sensor
// libraries are behavioral models; no packet ever leaves this computer.
import type { Circuit } from '../circuit/index.ts';
import { AvrInterp } from './avrcore.ts';
import { WasmInterp } from './wasmcore.ts';
import { Interp, SketchError, UNO, ESP32, type Host, type PinMode, type LcdOp } from './arduino.ts';
import { solve, emptyDrive, isMcu, pinName, BOARD_ELEC, type Drive, type Solution, type Controls } from './world.ts';

export type TraceSample = { tUs: number; channel: string; volts: number };
export type MqttEvent = { tUs: number; client: string; dir: 'connect' | 'publish' | 'subscribe' | 'deliver' | 'inject'; topic: string; payload: string };
export type SimOptions = { /** compiled WebAssembly module per ESP32 board id (WebAssembly compatibility mode): runs instead of interpreting that board's source */ wasm?: Record<string, WebAssembly.Module>; /** compiled Intel HEX per UNO board id: run the REAL firmware (avr-gcc output) on the AVR emulator instead of interpreting that board's source */ hex?: Record<string, string>; /** extra sketches for additional MCU boards, keyed by component id */ extra?: Record<string, string>; /** simulated flash per MCU id (Preferences); pass the same object to a new Simulation to model a power cycle */ flash?: Record<string, Map<string, unknown>> };

type LcdRec = { mcu: string; pins: number[]; cols: number; rows: number; lines: string[]; cx: number; cy: number };
type Core = {
  id: string; board: 'uno' | 'esp32'; info: (typeof BOARD_ELEC)[keyof typeof BOARD_ELEC]; interp: Interp; gen: Generator<void, void, void>;
  readPin: (pin: number) => number; lastLvl: Map<number, number>; serial: string;
  wifi: { began: boolean; connectAt: number; ssid: string };
  mqtt: { st: Record<string, unknown>; subs: Set<string> }[]; inbox: { topic: string; payload: string }[]; i2cReg: number;
};

const hexOrDec = (v: unknown, d: number) => { const s = String(v ?? '').trim(); const n = /^0x/i.test(s) ? parseInt(s, 16) : parseFloat(s); return Number.isFinite(n) ? n : d; };

export class Simulation {
  readonly cores: Core[] = []; readonly mcuId: string;
  /** Characters the primary board has printed in total (monotonic; the visible buffer is trimmed). Lets the Serial Plotter consume each line exactly once. */
  serialTotal = 0;
  /** Set when any board's program actually called the network libraries (Wi-Fi / MQTT): the UI then offers the network controls. Never inferred from source text. */
  usedNet = false; readonly board: 'uno' | 'esp32';
  controls: Controls = { pressed: new Set(), values: {} };
  drives: Record<string, Drive> = {};
  trace: TraceSample[] = []; mqttLog: MqttEvent[] = [];
  private lcds = new Map<string, LcdRec>();
  private sol: Solution | null = null; private circuit: Circuit; private hasVib = false; private counters: string[] = []; private logicT = 0; private pulseLast = new Map<string, number>();
  /** Wall-clock-independent virtual time the simulation has been advanced to. */
  timeUs = 0;
  constructor(circuit: Circuit, source: string, opts: SimOptions = {}) {
    const extra = opts.extra ?? {}; const mcus = circuit.components.filter((x) => isMcu(x.externalType));
    if (!mcus.length) throw new SketchError('No microcontroller board in the circuit — add an Arduino UNO or ESP32 first', 0);
    this.circuit = circuit; this.scan();
    const primary = mcus.find((m) => !Object.hasOwn(extra, m.id)) ?? mcus[0];
    this.mcuId = primary.id; this.board = primary.externalType === 'wokwi-arduino-uno' ? 'uno' : 'esp32';
    for (const m of mcus) {
      const src = m.id === primary.id ? source : Object.hasOwn(extra, m.id) ? extra[m.id] : null; if (src === null) continue;
      this.cores.push(this.makeCore(m.id, m.externalType as keyof typeof BOARD_ELEC, src, opts.flash, opts.hex?.[m.id], opts.wasm?.[m.id]));
    }
    for (const c of this.cores) { const it: unknown = c.interp; if (it instanceof AvrInterp) it.setLcds(this.lcdSets(c)); }
  }
  /** HD44780 parts wired to this board's pins (RS, E, D4-D7), for the real-firmware LCD decoder. */
  private lcdSets(core: Core): { pins: number[]; cols: number; rows: number }[] {
    const nets = this.solution().nets; const out: { pins: number[]; cols: number; rows: number }[] = [];
    for (const l of this.circuit.components) {
      if (l.externalType !== 'wokwi-lcd1602') continue;
      const pins = ['RS', 'E', 'D4', 'D5', 'D6', 'D7'].map((pn) => { const net = nets.get(`${l.id}:${pn}`); if (!net) return -1; for (let n = 0; n < 20; n++) { const nm = pinName(core.board, n); if (nm !== null && nets.get(`${core.id}:${nm}`) === net) return n; } return -1; });
      if (pins.every((x) => x >= 0)) out.push({ pins, cols: 16, rows: 2 });
    }
    return out;
  }
  private get primary(): Core { return this.cores.find((c) => c.id === this.mcuId)!; }
  get interp(): Interp { return this.primary.interp; }
  /** Serial Monitor text of the primary board (other boards: serialOf). */
  get serial(): string { return this.primary.serial; } set serial(v: string) { this.primary.serial = v; }
  serialOf(id: string): string { return this.cores.find((c) => c.id === id)?.serial ?? ''; }
  /** Type into the Serial Monitor of a board (default: the primary). */
  serialIn(text: string, id = this.mcuId) { this.cores.find((c) => c.id === id)?.interp.serialIn(text); }

  private makeCore(id: string, type: keyof typeof BOARD_ELEC, src: string, flash?: Record<string, Map<string, unknown>>, hex?: string, wasm?: WebAssembly.Module): Core {
    const board: 'uno' | 'esp32' = type === 'wokwi-arduino-uno' ? 'uno' : 'esp32'; const info = BOARD_ELEC[type];
    const key = (pin: number, create = true) => { const n = pinName(board, pin); if (n === null) throw new SketchError(`GPIO ${pin} does not exist on this board`, 0); const k = `${id}:${n}`; if (create) this.drives[k] ??= emptyDrive(); return k; };
    const dirty = () => { this.sol = null; };
    const core = { id, board, info, wifi: { began: false, connectAt: -1, ssid: '' }, mqtt: [], inbox: [], i2cReg: 0, lastLvl: new Map<number, number>(), serial: '' } as unknown as Core;
    const log = (k: string) => { this.syncLogic(core.interp.now); const d = this.drives[k]; if (d.mode === 'out') this.trace.push({ tUs: core.interp.now, channel: k, volts: (d.duty ?? (d.tone ? 0.5 : d.level)) * info.logicV }); };
    const tick = () => { if (this.hasVib && this.controls.timeUs !== core.interp.now) { this.controls.timeUs = core.interp.now; this.sol = null; } };
    const nvm = flash ? (flash[id] ??= new Map()) : undefined;
    const host: Host = {
      pinMode: (p, m: PinMode) => { const k = key(p); this.drives[k].mode = m; if (m === 'out') { this.drives[k].level = 0; } dirty(); log(k); },
      digitalWrite: (p, v) => {
        const k = key(p); const d = this.drives[k];
        if (d.mode !== 'out') { d.mode = v ? 'pullup' : 'in'; dirty(); return; } // writing an INPUT pin toggles its pull-up (real AVR/ESP32 behaviour)
        d.level = v; d.duty = null; d.tone = 0; d.servo = null; dirty(); log(k);
      },
      digitalRead: (p) => { tick(); this.syncLogic(core.interp.now); return core.readPin(p); },
      analogRead: (p) => { tick(); const k = key(p); const v = this.solution().v.get(k) ?? 0; return Math.max(0, Math.min(info.adcMax, Math.round((v / info.vref) * info.adcMax))); },
      analogWrite: (p, d255) => { const k = key(p); const d = this.drives[k]; d.mode = 'out'; d.duty = d255 / 255; d.level = d255 >= 128 ? 1 : 0; d.tone = 0; d.servo = null; dirty(); log(k); },
      tone: (p, hz) => { const k = key(p); const d = this.drives[k]; d.mode = 'out'; d.tone = hz; d.duty = null; d.level = 1; dirty(); log(k); },
      noTone: (p) => { const k = key(p); const d = this.drives[k]; d.tone = 0; d.level = 0; d.duty = null; dirty(); log(k); },
      servo: (p, angle) => { const k = key(p); const d = this.drives[k]; d.mode = 'out'; d.servo = angle; d.duty = 0.05 + (angle / 180) * 0.05; d.level = 1; d.tone = 0; dirty(); log(k); },
      lcd: (pins, op: LcdOp) => {
        const lid = `${id}|${pins.join(',')}`; let l = this.lcds.get(lid);
        if (!l) { l = { mcu: id, pins, cols: 16, rows: 2, lines: [], cx: 0, cy: 0 }; this.lcds.set(lid, l); }
        const blank = () => ' '.repeat(l!.cols);
        if (op.k === 'begin') { l.cols = Math.max(1, Math.min(40, op.cols)); l.rows = Math.max(1, Math.min(4, op.rows)); l.lines = Array.from({ length: l.rows }, blank); l.cx = l.cy = 0; }
        else if (op.k === 'clear') { l.lines = Array.from({ length: l.rows }, blank); l.cx = l.cy = 0; }
        else if (op.k === 'cursor') { l.cx = Math.max(0, op.col); l.cy = Math.max(0, op.row); }
        else { if (!l.lines.length) l.lines = Array.from({ length: l.rows }, blank);
          for (const ch of op.text) { if (l.cy < l.rows && l.cx < l.cols) { const r = l.lines[l.cy]; l.lines[l.cy] = r.slice(0, l.cx) + ch + r.slice(l.cx + 1); } l.cx++; } }
        dirty();
      },
      print: (s) => { if (core.id === this.mcuId) this.serialTotal += s.length; core.serial += s; if (core.serial.length > 20000) core.serial = core.serial.slice(-16000); },
      i2c: { write: (_from, addr, bytes) => this.i2cWrite(core, addr, bytes), read: (_from, addr, n) => this.i2cRead(core, addr, n), probe: (_from, addr) => this.i2cTarget(core, addr) !== null },
      lib: (kind, m, a, self) => this.lib(core, kind, m, a, self),
    };
    core.readPin = (p) => { const k = key(p); const v = this.solution().v.get(k) ?? 0; return v >= info.logicV * 0.5 ? 1 : 0; };
    core.interp = wasm ? (new WasmInterp(wasm, host, nvm) as unknown as Interp) : hex ? (new AvrInterp(hex, host, nvm) as unknown as Interp) : new Interp(src, host, board === 'uno' ? UNO : ESP32, { nvm }); core.gen = core.interp.run();
    return core;
  }

  // ------------------------------------------------------------------ I2C: devices are reached only through the wired SDA/SCL nets
  private busNets(core: Core): [string, string] | null {
    const w = core.interp.wire; const dflt = core.board === 'uno' ? [18, 19] : [21, 22]; const sda = w.sda >= 0 ? w.sda : dflt[0]; const scl = w.scl >= 0 ? w.scl : dflt[1];
    const a = pinName(core.board, sda), b = pinName(core.board, scl); if (a === null || b === null) return null;
    const nets = this.solution().nets; const na = nets.get(`${core.id}:${a}`), nb = nets.get(`${core.id}:${b}`); return na && nb ? [na, nb] : null;
  }
  /** Find what answers at `addr` on this master's bus: another MCU in slave mode, or a wired I2C sensor part. */
  private booting = new Set<Core>();
  /** All boards power up together: a board whose own clock has not yet passed `tUs` and that has not joined the bus (Wire.begin) is run until it has, or until it reaches `tUs`. Bounded; never re-entered. */
  private bootUntil(o: Core, tUs: number) {
    if (o.interp.wire.began || o.interp.done || this.booting.has(o)) return;
    this.booting.add(o);
    try { for (let g = 0; g < 5000 && !o.interp.wire.began && !o.interp.done && o.interp.now <= tUs; g++) o.gen.next(); } finally { this.booting.delete(o); }
  }
  private i2cTarget(core: Core, addr: number): { slave: Core } | { part: { id: string; type: string; attrs: Record<string, unknown> } } | null {
    const mine = this.busNets(core); if (!mine) return null;
    for (const o of this.cores) { if (o !== core) this.bootUntil(o, core.interp.now); }
    for (const o of this.cores) { if (o === core || !o.interp.wire.began || o.interp.wire.slaveAddr !== addr) continue; const theirs = this.busNets(o); if (theirs && theirs[0] === mine[0] && theirs[1] === mine[1]) return { slave: o }; }
    const nets = this.solution().nets; const v = this.solution().v;
    for (const c of this.circuit.components) {
      if (c.externalType !== 'les-bmp280' && c.externalType !== 'les-sht31') continue;
      if (hexOrDec(c.attrs.address, c.externalType === 'les-bmp280' ? 0x76 : 0x44) !== addr) continue;
      if (nets.get(`${c.id}:SDA`) !== mine[0] || nets.get(`${c.id}:SCL`) !== mine[1]) continue;
      if ((v.get(`${c.id}:VCC`) ?? 0) - (v.get(`${c.id}:GND`) ?? 0) < 1.7) continue; // an unpowered chip does not ACK
      return { part: { id: c.id, type: c.externalType, attrs: c.attrs } };
    }
    return null;
  }
  private i2cWrite(core: Core, addr: number, bytes: number[]): number {
    const t = this.i2cTarget(core, addr); if (!t) return 2; // NACK on address: nothing answered (not wired, wrong address, or unpowered)
    if ('slave' in t) { t.slave.interp.i2cReceive(bytes, Math.max(t.slave.interp.now, core.interp.now)); this.sol = null; return 0; }
    core.i2cReg = bytes.length ? bytes[0] : core.i2cReg; return 0;
  }
  private i2cRead(core: Core, addr: number, n: number): number[] {
    const t = this.i2cTarget(core, addr); if (!t) return [];
    if ('slave' in t) return t.slave.interp.i2cRequest(n, Math.max(t.slave.interp.now, core.interp.now));
    // Sensor chips: only the identification register is modelled (BMP280 chip id 0x58 at 0xD0, SHT31 status 0x0000); measurements go through the library API.
    const out = new Array<number>(n).fill(0); if (t.part.type === 'les-bmp280' && core.i2cReg === 0xd0 && n > 0) out[0] = 0x58; return out;
  }

  // ------------------------------------------------------------------ simulated libraries (behavioral)
  private net() { return this.controls.net ?? { wifi: true, broker: true }; }
  private wifiUp(core: Core) { return core.wifi.began && this.net().wifi && core.interp.now >= core.wifi.connectAt; }
  private lib(core: Core, kind: string, m: string, a: unknown[], self: Record<string, unknown>): unknown {
    const now = core.interp.now; if (kind === 'wifi' || kind === 'PubSubClient') this.usedNet = true;
    if (kind === 'wifi') {
      switch (m) {
        case 'begin': core.wifi = { began: true, connectAt: now + 2_000_000, ssid: String(a[0] ?? '') }; return 0; // simulated access point accepts any credentials; association takes ~2 s
        case 'status': return !core.wifi.began ? 0 : this.wifiUp(core) ? 3 : this.net().wifi ? 0 : 1;
        case 'isConnected': return this.wifiUp(core) ? 1 : 0;
        case 'localIP': return this.wifiUp(core) ? '192.168.4.2' : '0.0.0.0'; case 'SSID': return core.wifi.ssid; case 'RSSI': return this.wifiUp(core) ? -52 : 0;
        case 'macAddress': return '02:00:00:4c:45:53'; case 'disconnect': core.wifi.began = false; return 1;
        case 'mode': case 'setAutoReconnect': case 'setSleep': case 'setHostname': case 'persistent': return 1;
      }
    } else if (kind === 'PubSubClient') {
      const st = (self.st ??= {}) as Record<string, unknown>; const connected = () => !!st.connected && this.wifiUp(core) && this.net().broker; const client = String(st.clientId ?? '');
      if (!core.mqtt.some((x) => x.st === st)) core.mqtt.push({ st, subs: new Set() }); const reg = core.mqtt.find((x) => x.st === st)!;
      const ev = (dir: MqttEvent['dir'], topic: string, payload: string) => { this.mqttLog.push({ tUs: now, client: `${core.id}/${client || '?'}`, dir, topic, payload }); if (this.mqttLog.length > 500) this.mqttLog.splice(0, 100); };
      switch (m) {
        case 'setServer': st.server = String(a[0] ?? ''); st.port = a[1]; return 0;
        case 'setKeepAlive': case 'setSocketTimeout': case 'setBufferSize': return 1;
        case 'connect': { if (!st.server) return 0; if (!this.wifiUp(core) || !this.net().broker) { st.connected = 0; return 0; } st.connected = 1; st.clientId = String(a[0] ?? ''); this.mqttLog.push({ tUs: now, client: `${core.id}/${String(a[0] ?? '')}`, dir: 'connect', topic: '', payload: String(st.server) }); return 1; }
        case 'connected': { const c = connected(); if (!c) st.connected = 0; return c ? 1 : 0; }
        case 'state': return connected() ? 0 : -1;
        case 'disconnect': st.connected = 0; return 0;
        case 'publish': { if (!connected()) return 0; ev('publish', String(a[0]), String(a[1] ?? '')); return 1; }
        case 'subscribe': { if (!connected()) return 0; reg.subs.add(String(a[0])); ev('subscribe', String(a[0]), ''); return 1; }
        case 'unsubscribe': reg.subs.delete(String(a[0])); return 1;
        case 'loop': {
          if (!connected()) return 0;
          const fn = core.interp.mqttCb.fn; const pending = core.inbox.filter((x) => reg.subs.has(x.topic)); core.inbox = core.inbox.filter((x) => !reg.subs.has(x.topic));
          for (const msg of pending) { ev('deliver', msg.topic, msg.payload); if (fn) core.interp.runIsr(fn, [msg.topic, [...msg.payload].map((ch) => ch.charCodeAt(0)), msg.payload.length], now); }
          return 1;
        }
      }
    } else if (kind === 'Adafruit_BMP280' || kind === 'Adafruit_SHT31') {
      const type = kind === 'Adafruit_BMP280' ? 'les-bmp280' : 'les-sht31'; const st = (self.st ??= {}) as Record<string, unknown>;
      if (m === 'begin') {
        const want = a.length ? hexOrDec(a[0], -1) : -1; const mine = this.busNets(core); st.part = undefined; if (!mine) return 0;
        const nets = this.solution().nets; const v = this.solution().v;
        for (const c of this.circuit.components) {
          if (c.externalType !== type) continue; if (want >= 0 && hexOrDec(c.attrs.address, type === 'les-bmp280' ? 0x76 : 0x44) !== want) continue;
          if (nets.get(`${c.id}:SDA`) !== mine[0] || nets.get(`${c.id}:SCL`) !== mine[1]) continue; if ((v.get(`${c.id}:VCC`) ?? 0) - (v.get(`${c.id}:GND`) ?? 0) < 1.7) continue;
          st.part = c.id; return 1;
        }
        return 0; // like the real library: begin() is false when the chip does not answer
      }
      const part = this.circuit.components.find((c) => c.id === st.part);
      if (!part) return NaN; // not begun / not wired: the real library returns NaN or garbage
      const T = Object.hasOwn(this.controls.values, part.id) ? this.controls.values[part.id] : hexOrDec(part.attrs.temperature, 24);
      switch (m) {
        case 'readTemperature': return T;
        case 'readPressure': return hexOrDec(part.attrs.pressure, 1013) * 100;
        case 'readHumidity': return hexOrDec(part.attrs.humidity, 55);
        case 'readAltitude': { const sea = Number(a[0] ?? 1013.25); return 44330 * (1 - Math.pow(hexOrDec(part.attrs.pressure, 1013) / sea, 1 / 5.255)); }
        case 'setSampling': case 'heater': case 'reset': return 0; case 'isHeaterEnabled': return 0;
      }
    }
    throw new SketchError(`'${kind}' has no member named '${m}' in this simulator`, 0);
  }
  /** Simulate another client publishing to the (simulated) broker: delivered to subscribed boards at their next client.loop(). */
  mqttInject(topic: string, payload: string) {
    this.mqttLog.push({ tUs: this.timeUs, client: 'you', dir: 'inject', topic, payload });
    for (const c of this.cores) c.inbox.push({ topic, payload });
  }

  /** Sequential logic (the FPGA pulse counter, Exp 12): count rising edges of PULSE up to virtual time `tNow`. Edges from the signal generator are counted exactly; edges from a button or an MCU pin are sampled at each pin event. */
  /** Real HDL results (GHDL) that replace the behavioral counter, by part id: q at each change time. Open-loop; see engines/vhdl/cosim.ts. */
  hdlCounters: Record<string, { tNs: number[]; q: number[] }> = {};
  private syncLogic(tNow: number) {
    if (!this.counters.length) return; const tPrev = this.logicT; if (tNow <= tPrev && this.pulseLast.size) return; this.logicT = Math.max(tPrev, tNow);
    const logic = (this.controls.logic ??= {}); const sol = this.solution(); const nets = sol.nets; const v = sol.v; let changed = false;
    for (const id of this.counters) {
      let cnt = logic[id] ?? 0;
      const h = this.hdlCounters[id];
      if (h) { const tn = this.logicT * 1000; let lo = 0, hi = h.tNs.length; while (lo < hi) { const m = (lo + hi) >> 1; if (h.tNs[m] <= tn) lo = m + 1; else hi = m; } cnt = lo ? h.q[lo - 1] : 0; }
      else if ((v.get(`${id}:RST`) ?? 0) > 1.65) cnt = 0;
      else {
        const pn = nets.get(`${id}:PULSE`); const gen = this.circuit.components.find((g) => g.externalType === 'les-signal-gen' && pn !== undefined && nets.get(`${g.id}:OUT`) === pn);
        if (gen) { const f = Math.max(0.1, hexOrDec(gen.attrs.freq, 2)); cnt = (cnt + Math.floor((f * this.logicT) / 1e6) - Math.floor((f * tPrev) / 1e6)) & 15; this.pulseLast.set(id, 1); }
        else { const lvl = (v.get(`${id}:PULSE`) ?? 0) > 1.65 ? 1 : 0; if (lvl && !(this.pulseLast.get(id) ?? 0)) cnt = (cnt + 1) & 15; this.pulseLast.set(id, lvl); }
      }
      if (cnt !== (logic[id] ?? 0)) { logic[id] = cnt; changed = true; }
    }
    if (changed) this.sol = null;
  }
  /** Replace the circuit (the student rewired while running): drive state is kept, the netlist is re-solved. */
  setCircuit(c: Circuit) { this.circuit = c; this.scan(); this.sol = null; }
  private scan() { this.hasVib = this.circuit.components.some((x) => x.externalType === 'les-vibration' || x.externalType === 'les-signal-gen'); this.counters = this.circuit.components.filter((x) => x.externalType === 'les-counter4').map((x) => x.id); }
  solution(): Solution { return (this.sol ??= solve(this.circuit, this.drives, this.controls, [...this.lcds.values()].map((l) => ({ mcu: l.mcu, pins: l.pins.map((p) => pinName(this.cores.find((c) => c.id === l.mcu)?.board ?? this.board, p) ?? ''), lines: l.lines, rows: l.rows, cols: l.cols })))); }
  /** Call after mutating `controls` (buttons, pots, sensors) so the next read re-solves the circuit. */
  invalidate() { this.sol = null; }
  /** Virtual time of the first external input change not yet seen by an interrupt poll (the instant of the edge, as far as this model knows it: the last advanced time). */
  private pendingInputUs: number | undefined;
  setPressed(id: string, down: boolean) { if (down) this.controls.pressed.add(id); else this.controls.pressed.delete(id); this.sol = null; this.pendingInputUs ??= this.timeUs; }
  setValue(id: string, v: number) { this.controls.values[id] = v; this.sol = null; this.pendingInputUs ??= this.timeUs; }
  get error(): SketchError | null { for (const c of this.cores) if (c.interp.error) return c.interp.error; return null; }
  get finished() { return this.cores.every((c) => c.interp.done); }
  /** Edge-detect attached interrupt pins and run their handlers (also while the main program sits in delay()). */
  private pollInterrupts(c: Core, edgeUs?: number) {
    for (const [pin, { fn, mode }] of [...c.interp.isrs]) {
      const now = c.readPin(pin); const was = c.lastLvl.get(pin); c.lastLvl.set(pin, now);
      if (was === undefined || was === now) continue;
      if (mode === 1 || (mode === 2 && now === 0) || (mode === 3 && now === 1) || (mode === 0 && now === 0)) c.interp.runIsr(fn, [], edgeUs); // an external edge enters the ISR at the edge's own time, not at the program's (possibly later) clock
      if (c.interp.done) return;
    }
  }
  /** Run every board's sketch until virtual time `untilUs` (bounded work per call). */
  advance(untilUs: number): void {
    const edgeUs = this.pendingInputUs; this.pendingInputUs = undefined;
    for (const c of this.cores) {
      let guard = 0; const it = c.interp; this.pollInterrupts(c, edgeUs); it.runDueTimers(untilUs);
      while (!it.done && it.now <= untilUs && guard++ < 200000) { it.runDueTimers(untilUs); c.gen.next(); if (it.isrs.size) this.pollInterrupts(c); }
      it.runDueTimers(untilUs);
    }
    this.timeUs = Math.max(this.timeUs, untilUs); this.syncLogic(untilUs);
    if (this.hasVib) { this.controls.timeUs = this.timeUs; this.sol = null; }
    if (this.trace.length > 50000) this.trace = this.trace.slice(-40000);
  }
}
