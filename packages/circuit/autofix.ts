// Circuit AutoFix (blueprint §15). Created by AarushLohit.
// Deterministic rules over the union-find net graph plus Ohm's law. No generative AI, no network, never touches firmware.
// LES does not read firmware, so pin DIRECTION is unknown for ordinary GPIO: anything that depends on it is "uncertain".
// Proposals are offered only for definite violations with one unambiguous fix, and only after a trial apply passes re-analysis.
import { deriveNets, type Circuit, type Component, type PinRef, type Wire } from './index.ts';
import { REGISTRY, pinElectrical, type ComponentDef, type ElectricalPin } from './registry.ts';
import { addWire, removeWire } from './edit.ts';
import type { History } from './history.ts';

export const RULES = ['LED_NO_RESISTOR', 'LED_OVERCURRENT', 'LED_RESISTOR_UNKNOWN', 'LED_REVERSED', 'FLOATING_INPUT', 'SUPPLY_SHORT', 'OUTPUT_SHORT',
  'CONTENTION', 'MISSING_GROUND', 'INPUT_ONLY_AS_OUTPUT', 'MOTOR_DIRECT'] as const;
export type RuleCode = (typeof RULES)[number];

/** ASSUMED forward voltages (V) of typical 5 mm indicator LEDs at about 10–20 mA. Real parts vary by ±0.3 V or more;
 *  "true green" InGaN LEDs are closer to 3 V. Unknown colours use the red value and say so. */
export const LED_VF: Record<string, number> = { red: 2.0, orange: 2.0, yellow: 2.1, green: 2.2, blue: 3.0, white: 3.0, purple: 3.0 };
/** Continuous current limit assumed for a typical 5 mm indicator LED (mA). */
export const LED_MAX_MA = 20;
/** Current a proposed series resistor is sized for (mA). */
export const LED_TARGET_MA = 10;
const E12 = [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];

export type Op =
  | { kind: 'swap-pin-wires'; component: string; a: string; b: string }
  | { kind: 'insert-series-resistor'; wire: string; near: PinRef; resistorId: string; value: string }
  | { kind: 'set-attr'; component: string; key: string; from: unknown; to: string };
export type Proposal = { findingId: string; label: string; rationale: string; ops: Op[] };
export type Finding = {
  id: string; code: RuleCode; severity: 'definite' | 'uncertain'; subjects: string[];
  /** One short plain-language sentence for the UI. */
  summary: string;
  /** Technical explanation (Ohm's law, assumptions, datasheet limits). */
  details: string;
  numbers?: Record<string, number>;
  proposal?: Proposal; noProposalReason?: string;
};

// ---------- helpers ----------
/** Parse a resistance such as "220", "4.7k", "2k2", "1M", "330Ω", "220R". Returns null when unreadable. */
export function parseOhms(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null;
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(/(?:Ω|ohms?|R)$/i, '').trim();
  const mult: Record<string, number> = { '': 1, k: 1e3, K: 1e3, M: 1e6, m: 1e-3 };
  let m = /^(\d+(?:\.\d+)?)([kKMm]?)$/.exec(s);
  if (m) return Number(m[1]) * mult[m[2]];
  m = /^(\d+)([kKM])(\d+)$/.exec(s); // 2k2 notation
  if (m) return Number(`${m[1]}.${m[3]}`) * mult[m[2]];
  return null;
}
/** Smallest E12 value ≥ r (ohms). */
export function e12AtLeast(r: number): number {
  for (let d = 1; d <= 1e7; d *= 10) for (const e of E12) { const v = Math.round(e * d * 100) / 100; if (v >= r - 1e-9) return v; }
  return Infinity;
}
const ma = (x: number) => `${x.toFixed(2)} mA`;
const own = <T>(o: Record<string, T>, k: string): T | undefined => (Object.hasOwn(o, k) ? o[k] : undefined);
const defOf = (c: Component): ComponentDef | undefined => own(REGISTRY, c.externalType);

// ---------- net graph ----------
type Graph = { c: Circuit; comps: Map<string, Component>; net: (k: string) => string[]; nets: string[][] };
function graph(c: Circuit): Graph {
  const extra: Wire[] = [];
  for (const comp of c.components) for (const g of defOf(comp)?.internal ?? [])
    for (let i = 1; i < g.length; i++) extra.push({ id: `~${comp.id}.${i}`, from: { component: comp.id, pin: g[0] }, to: { component: comp.id, pin: g[i] }, color: '', route: [] });
  const nets = deriveNets({ ...c, wires: [...c.wires, ...extra] });
  const idx = new Map<string, number>(); nets.forEach((n, i) => n.forEach((k) => idx.set(k, i)));
  return { c, comps: new Map(c.components.map((x) => [x.id, x])), nets, net: (k) => (idx.has(k) ? nets[idx.get(k)!] : [k]) };
}
const split = (k: string) => { const i = k.indexOf(':'); return [k.slice(0, i), k.slice(i + 1)] as const; };
function el(g: Graph, k: string): ElectricalPin | undefined { const [id, pin] = split(k); const comp = g.comps.get(id); return comp ? pinElectrical(comp.externalType, pin) : undefined; }
const board = (g: Graph, k: string) => { const comp = g.comps.get(split(k)[0]); return comp ? defOf(comp)?.board : undefined; };
const typeOf = (g: Graph, k: string) => g.comps.get(split(k)[0])?.externalType;
const isGround = (g: Graph, k: string) => el(g, k)?.dir === 'ground';
const isSupply = (g: Graph, k: string) => el(g, k)?.dir === 'power-out';
const isMcuIo = (g: Graph, k: string) => el(g, k)?.dir === 'io' && !!board(g, k);
/** Voltage a pin can source: board GPIO high level or a supply pin's voltage. */
const sourceV = (g: Graph, k: string): number | undefined => (isSupply(g, k) ? el(g, k)!.volts : isMcuIo(g, k) ? board(g, k)!.logicV : undefined);
const isResistorPin = (g: Graph, k: string) => typeOf(g, k) === 'wokwi-resistor';
const otherEnd = (k: string) => { const [id, p] = split(k); return `${id}:${p === '1' ? '2' : '1'}`; };

type Side = { src: string; resistor?: string } | 'ambiguous' | null;
/** Reach a pin matching `want` from `net` directly, or through exactly one resistor. */
function side(g: Graph, net: string[], want: (k: string) => boolean): Side {
  const direct = net.filter(want).sort(); if (direct.length) return { src: direct[0] };
  const via = net.filter((k) => isResistorPin(g, k)).flatMap((k) => { const s = g.net(otherEnd(k)).filter(want).sort(); return s.length ? [{ src: s[0], resistor: split(k)[0] }] : []; });
  return via.length === 1 ? via[0] : via.length > 1 ? 'ambiguous' : null;
}

// ---------- rules ----------
function analyseRaw(c: Circuit): Finding[] {
  const g = graph(c); const out: Finding[] = [];
  const push = (f: Finding) => { if (!out.some((x) => x.id === f.id)) out.push(f); };

  // LED rules
  for (const led of c.components.filter((x) => x.externalType === 'wokwi-led')) {
    const aKey = `${led.id}:A`, kKey = `${led.id}:C`; const aNet = g.net(aKey), kNet = g.net(kKey);
    if (aNet.includes(kKey)) continue; // shorted LED: reported by topology, not here
    const aGnd = aNet.some((k) => isGround(g, k)), kGnd = kNet.some((k) => isGround(g, k));
    if (aGnd && !kGnd) {
      push({ id: `LED_REVERSED:${led.id}`, code: 'LED_REVERSED', severity: 'definite', subjects: [aKey, kKey],
        summary: `LED ${led.id} is connected backwards — swap its two legs`,
        details: `The anode (A) of ${led.id} is on a ground net. Every voltage in this circuit is ≥ 0 V, so the LED can never be forward-biased and will not light.`,
        proposal: { findingId: `LED_REVERSED:${led.id}`, label: `Reverse LED ${led.id}`, rationale: 'Swap the wires on A and C so the cathode goes to ground.', ops: [{ kind: 'swap-pin-wires', component: led.id, a: 'A', b: 'C' }] } });
      continue;
    }
    if (aGnd) continue;
    const a = side(g, aNet, (k) => sourceV(g, k) !== undefined), k = side(g, kNet, (x) => isGround(g, x));
    if (!a || !k || a === 'ambiguous' || k === 'ambiguous') continue;
    const V = sourceV(g, a.src)!; const colour = String(led.attrs.color ?? 'red'); const known = Object.hasOwn(LED_VF, colour);
    const vf = known ? LED_VF[colour] : LED_VF.red; if (V <= vf) continue;
    const pinLimit = isMcuIo(g, a.src) ? board(g, a.src)!.maxPinMa : Infinity; const limitMa = Math.min(LED_MAX_MA, pinLimit);
    const assume = `Assumed Vf = ${vf} V for a ${known ? colour : `"${colour}" (unknown colour, red value used)`} LED; source ${a.src} = ${V} V; limit ${limitMa} mA (LED ${LED_MAX_MA} mA${Number.isFinite(pinLimit) ? `, pin ${pinLimit} mA` : ''}).`;
    const resistors = [a.resistor, k.resistor].filter((x): x is string => !!x);
    if (!resistors.length) {
      const ohms = e12AtLeast((V - vf) / (LED_TARGET_MA / 1000)); const mA = ((V - vf) / ohms) * 1000; const id = `LED_NO_RESISTOR:${led.id}`;
      const wires = c.wires.filter((w) => [w.from, w.to].some((p) => p.component === led.id && p.pin === 'A'));
      const f: Finding = { id, code: 'LED_NO_RESISTOR', severity: 'definite', subjects: [a.src, aKey, kKey], numbers: { sourceV: V, vf, targetMa: LED_TARGET_MA, ohms, mA, limitMa },
        summary: `LED ${led.id} has no resistor — add a ${ohms} Ω resistor`,
        details: `I = (V − Vf) / R with R ≈ 0 Ω: the current is limited only by the pin driver and exceeds ${limitMa} mA. ${assume} For ${LED_TARGET_MA} mA: R = (${V} − ${vf}) / ${LED_TARGET_MA} mA = ${((V - vf) / (LED_TARGET_MA / 1000)).toFixed(1)} Ω → next E12 value ${ohms} Ω → I = ${ma(mA)}.` };
      if (aNet.length === 2 && wires.length === 1 && [wires[0].from, wires[0].to].some((p) => `${p.component}:${p.pin}` === a.src)) {
        let n = 1; while (g.comps.has(`r${n}`)) n++;
        f.proposal = { findingId: id, label: `Add ${ohms} Ω resistor before LED ${led.id}`, rationale: `Insert r${n} = ${ohms} Ω between ${a.src} and ${aKey} (≈ ${ma(mA)}).`,
          ops: [{ kind: 'insert-series-resistor', wire: wires[0].id, near: { component: led.id, pin: 'A' }, resistorId: `r${n}`, value: String(ohms) }] };
      } else f.noProposalReason = `The anode net of ${led.id} is shared with more than one other pin (${aNet.join(', ')}), so where the resistor belongs is ambiguous.`;
      push(f); continue;
    }
    const vals = resistors.map((r) => parseOhms(g.comps.get(r)!.attrs.value));
    if (vals.some((v) => v === null)) {
      push({ id: `LED_RESISTOR_UNKNOWN:${led.id}`, code: 'LED_RESISTOR_UNKNOWN', severity: 'uncertain', subjects: resistors,
        summary: `Can't read the value of resistor ${resistors.join(', ')}`, details: `Resistor value(s) ${resistors.map((r) => JSON.stringify(g.comps.get(r)!.attrs.value)).join(', ')} are not readable ohm values, so the LED current cannot be computed.`,
        noProposalReason: 'The intended resistance is unknown; LES will not guess it.' });
      continue;
    }
    const R = (vals as number[]).reduce((s, v) => s + v, 0); const mA = ((V - vf) / R) * 1000;
    if (mA > limitMa + 1e-9) {
      const ohms = e12AtLeast((V - vf) / (LED_TARGET_MA / 1000)); const id = `LED_OVERCURRENT:${led.id}`;
      const f: Finding = { id, code: 'LED_OVERCURRENT', severity: 'definite', subjects: [...resistors, aKey], numbers: { sourceV: V, vf, ohmsNow: R, mA, limitMa, ohms },
        summary: `Resistor ${resistors.join(' + ')} is too small for LED ${led.id} — use ${ohms} Ω`,
        details: `I = (V − Vf) / R = (${V} − ${vf}) / ${R} Ω = ${ma(mA)} > ${limitMa} mA. ${assume} For ${LED_TARGET_MA} mA: next E12 value ${ohms} Ω → ${ma(((V - vf) / ohms) * 1000)}.` };
      if (resistors.length === 1) f.proposal = { findingId: id, label: `Change ${resistors[0]} to ${ohms} Ω`, rationale: `Set ${resistors[0]}.value from ${String(g.comps.get(resistors[0])!.attrs.value)} to ${ohms} (≈ ${ma(((V - vf) / ohms) * 1000)}).`,
        ops: [{ kind: 'set-attr', component: resistors[0], key: 'value', from: g.comps.get(resistors[0])!.attrs.value, to: String(ohms) }] };
      else f.noProposalReason = 'Two resistors are in series; which one to change is a design choice.';
      push(f);
    }
  }

  // MCU pin rules
  for (const net of g.nets) for (const k of net) {
    const e = el(g, k); if (!e || !board(g, k) || (e.dir !== 'io' && e.dir !== 'input-only')) continue;
    const others = net.filter((x) => x !== k);
    if (others.length && others.every((x) => el(g, x)?.dir === 'switch' || typeOf(g, x) === 'les-capacitor')) {
      const def = e.dir === 'input-only';
      push({ id: `FLOATING_INPUT:${k}`, code: 'FLOATING_INPUT', severity: def ? 'definite' : 'uncertain', subjects: [k],
        summary: `Pin ${k} is not held HIGH or LOW when the button is open — add a pull-up or pull-down resistor`,
        details: def ? `${k} (GPIO${e.gpio}) is input-only and has no internal pull-up/pull-down. Its net (${net.join(', ')}) has no DC path to any level when the switch is open, so readings are random.`
          : `${k}'s net (${net.join(', ')}) has no DC path to any level when the switch is open. If firmware uses INPUT_PULLUP this is fine — LES does not read firmware, so this is uncertain.`,
        noProposalReason: 'Pull-up vs pull-down (active-low vs active-high button) and the resistor value are a design choice LES will not guess.' });
    }
    if (e.dir === 'input-only') {
      const reach = [...net, ...net.filter((x) => isResistorPin(g, x)).flatMap((x) => g.net(otherEnd(x)))];
      const load = reach.find((x) => { const r = el(g, x)?.role; return typeOf(g, x) === 'wokwi-led' || r === 'load' || r === 'base'; });
      if (load) push({ id: `INPUT_ONLY_AS_OUTPUT:${k}`, code: 'INPUT_ONLY_AS_OUTPUT', severity: 'definite', subjects: [k, load],
        summary: `Pin ${k} can only read signals — it cannot power ${split(load)[0]}`,
        details: `${k} is GPIO${e.gpio}; GPIO34–39 on the ESP32 are input-only (no output driver), so it cannot source current into ${load}.`,
        noProposalReason: 'Which output-capable GPIO to use is your choice, and the firmware would also need to change; LES never edits firmware.' });
    }
  }

  // Net-level shorts and contention
  for (const net of g.nets) {
    const grounds = net.filter((k) => isGround(g, k)), supplies = net.filter((k) => isSupply(g, k)), ios = net.filter((k) => isMcuIo(g, k));
    const aouts = net.filter((k) => el(g, k)?.dir === 'analog-out');
    if (grounds.length && supplies.length) push({ id: `SUPPLY_SHORT:${[...supplies, ...grounds].join(',')}`, code: 'SUPPLY_SHORT', severity: 'definite', subjects: [...supplies, ...grounds],
      summary: `Power (${supplies.join(', ')}) is wired straight to ground — short circuit`,
      details: `I = V / R with R ≈ 0 Ω (a wire): current is limited only by the supply's protection. ${supplies.map((s) => `${s} = ${el(g, s)!.volts} V`).join(', ')}.`,
      noProposalReason: 'Which wire is the mistake cannot be determined from the circuit alone.' });
    if (ios.length && (grounds.length || supplies.length)) {
      const lim = board(g, ios[0])!.maxPinMa;
      push({ id: `OUTPUT_SHORT:${ios.join(',')}`, code: 'OUTPUT_SHORT', severity: 'uncertain', subjects: [...ios, ...grounds, ...supplies],
        summary: `Pin ${ios.join(', ')} is wired straight to ${[...grounds, ...supplies].join(', ')}`,
        details: `If firmware drives this pin as an OUTPUT to the opposite level, I = V / R with R ≈ 0 Ω is limited only by the pin driver and exceeds the ${lim} mA limit. As an INPUT this is a legal tie — LES does not read firmware.`,
        noProposalReason: 'Whether the pin is an input or an output depends on firmware.' });
    }
    const hard = [...supplies, ...aouts];
    if (hard.length >= 2) {
      const volts = new Set(supplies.map((s) => el(g, s)!.volts)); const definite = aouts.length > 0 || volts.size > 1;
      push({ id: `CONTENTION:${hard.join(',')}`, code: 'CONTENTION', severity: definite ? 'definite' : 'uncertain', subjects: hard,
        summary: `Two outputs are wired together (${hard.join(' and ')})`,
        details: `${hard.join(', ')} each try to set the voltage of the same net${volts.size > 1 ? ` (${[...volts].join(' V vs ')} V)` : ''}; current flows between them limited only by their internal resistance.`,
        noProposalReason: 'Which connection is wrong cannot be determined from the circuit alone.' });
    } else if (ios.length >= 2 && !hard.length && !grounds.length) push({ id: `CONTENTION:${ios.join(',')}`, code: 'CONTENTION', severity: 'uncertain', subjects: ios,
      summary: `Pins ${ios.join(' and ')} are wired together`,
      details: 'If firmware makes both pins outputs at different levels they short each other; as input+output it is legal. LES does not read firmware.',
      noProposalReason: 'Depends on firmware pin modes.' });
  }

  // Powered modules without ground
  for (const comp of c.components) {
    const def = defOf(comp); if (!def?.electrical || def.board) continue;
    const pins = Object.entries(def.electrical); const vin = pins.filter(([, e]) => e.dir === 'power-in').map(([p]) => `${comp.id}:${p}`);
    const gin = pins.filter(([, e]) => e.dir === 'ground-in').map(([p]) => `${comp.id}:${p}`);
    if (!vin.length || !gin.length) continue;
    const powered = vin.some((k) => g.net(k).some((x) => isSupply(g, x)));
    if (powered && !gin.some((k) => g.net(k).some((x) => isGround(g, x))))
      push({ id: `MISSING_GROUND:${comp.id}`, code: 'MISSING_GROUND', severity: 'definite', subjects: gin,
        summary: `${def.label ?? comp.externalType} ${comp.id} is powered but its GND is not connected`,
        details: `${vin.join(', ')} is on a supply net but ${gin.join(', ')} has no path to a board ground, so no current can return and the part cannot work.`,
        noProposalReason: 'Which ground point and wire route to use is a layout choice LES will not guess.' });
  }

  // Motors on MCU pins
  for (const m of c.components.filter((x) => x.externalType === 'les-dc-motor')) {
    for (const t of ['1', '2']) {
      const net = g.net(`${m.id}:${t}`); let pin = net.find((k) => board(g, k) && ['io', 'input-only'].includes(el(g, k)!.dir)); let series = 0;
      if (!pin) for (const r of net.filter((k) => isResistorPin(g, k))) { const p = g.net(otherEnd(r)).find((k) => board(g, k) && ['io', 'input-only'].includes(el(g, k)!.dir)); if (p) { pin = p; series = parseOhms(g.comps.get(split(r)[0])!.attrs.value) ?? 0; break; } }
      if (!pin) continue;
      const given = parseOhms(m.attrs.windingOhms); const rw = given ?? Number(REGISTRY['les-dc-motor'].attrSchema!.windingOhms.default);
      const b = board(g, pin)!; const mA = (b.logicV / (rw + series)) * 1000;
      push({ id: `MOTOR_DIRECT:${m.id}`, code: 'MOTOR_DIRECT', severity: 'definite', subjects: [pin, `${m.id}:${t}`], numbers: { sourceV: b.logicV, windingOhms: rw, mA, limitMa: b.maxPinMa },
        summary: `Motor ${m.id} needs a driver (transistor or motor driver) — a pin can't power it`,
        details: `Stall current I = V / R = ${b.logicV} V / ${rw + series} Ω = ${ma(mA)} vs the ${b.maxPinMa} mA pin limit${given === null ? ` (winding resistance ${rw} Ω is an assumed illustrative value — set windingOhms from the datasheet)` : ''}. A motor is also inductive and needs a flyback diode.`,
        noProposalReason: 'NPN/MOSFET with flyback diode or an H-bridge are all valid; the driver is a design choice.' });
      break;
    }
  }
  return out.sort((x, y) => (x.severity === y.severity ? (x.id < y.id ? -1 : x.id > y.id ? 1 : 0) : x.severity === 'definite' ? -1 : 1));
}

// ---------- apply ----------
function applyOps(c: Circuit, ops: Op[]): Circuit {
  let s = c;
  for (const op of ops) {
    if (op.kind === 'set-attr') {
      const comp = s.components.find((x) => x.id === op.component); if (!comp) throw new Error(`no component ${op.component}`);
      if (comp.attrs[op.key] !== op.from) throw new Error(`${op.component}.${op.key} changed since the analysis`);
      s = { ...s, components: s.components.map((x) => (x === comp ? { ...x, attrs: { ...x.attrs, [op.key]: op.to } } : x)) };
    } else if (op.kind === 'swap-pin-wires') {
      const comp = s.components.find((x) => x.id === op.component); const def = comp && defOf(comp);
      if (!def || !Object.hasOwn(def.pins, op.a) || !Object.hasOwn(def.pins, op.b)) throw new Error(`no pins ${op.a}/${op.b} on ${op.component}`);
      const sw = (p: PinRef): PinRef => (p.component !== op.component ? p : p.pin === op.a ? { ...p, pin: op.b } : p.pin === op.b ? { ...p, pin: op.a } : p);
      s = { ...s, wires: s.wires.map((w) => ({ ...w, from: sw(w.from), to: sw(w.to) })) };
    } else {
      const w = s.wires.find((x) => x.id === op.wire); if (!w) throw new Error(`no wire ${op.wire}`);
      if (s.components.some((x) => x.id === op.resistorId)) throw new Error(`id ${op.resistorId} already used`);
      const near = [w.from, w.to].find((p) => p.component === op.near.component && p.pin === op.near.pin); if (!near) throw new Error(`wire ${op.wire} does not touch ${op.near.component}:${op.near.pin}`);
      const far = near === w.from ? w.to : w.from;
      const pa = s.components.find((x) => x.id === far.component)!, pb = s.components.find((x) => x.id === near.component)!;
      const r: Component = { id: op.resistorId, externalType: 'wokwi-resistor', modelId: REGISTRY['wokwi-resistor'].modelId, top: Math.round((pa.top + pb.top) / 2), left: Math.round((pa.left + pb.left) / 2), attrs: { value: op.value }, executable: true };
      s = removeWire(s, w.id); s = { ...s, components: [...s.components, r] };
      s = addWire(s, far, { component: r.id, pin: '1' }, w.color); s = addWire(s, { component: r.id, pin: '2' }, near, w.color);
    }
  }
  return s;
}

type ApplyResult = { ok: true; circuit: Circuit; findings: Finding[] } | { ok: false; error: string };
function trial(c: Circuit, p: Proposal): { ok: true; circuit: Circuit } | { ok: false; error: string } {
  const before = analyseRaw(c);
  if (!before.some((f) => f.id === p.findingId)) return { ok: false, error: `${p.findingId} is no longer present; re-run the check.` };
  let after: Circuit; try { after = applyOps(c, p.ops); } catch (e) { return { ok: false, error: `Change could not be made: ${(e as Error).message}` }; }
  const af = analyseRaw(after);
  if (af.some((f) => f.id === p.findingId)) return { ok: false, error: `Rolled back: ${p.findingId} still fails after the change.` };
  const had = new Set(before.map((f) => f.id)); const fresh = af.filter((f) => f.severity === 'definite' && !had.has(f.id));
  if (fresh.length) return { ok: false, error: `Rolled back: the change would introduce new definite violation(s): ${fresh.map((f) => f.id).join(', ')}.` };
  return { ok: true, circuit: after };
}

/** Analyse a circuit. Pure; never mutates `c`. Proposals are kept only if a trial apply passes re-analysis. */
export function analyseCircuit(c: Circuit): Finding[] {
  return analyseRaw(c).map((f) => {
    if (!f.proposal) return f;
    const t = trial(c, f.proposal); if (t.ok) return f;
    const { proposal: _drop, ...rest } = f; void _drop;
    return { ...rest, noProposalReason: `The single obvious fix was tried and rejected — ${t.error.replace(/^Rolled back: /, '')} Fix both together by hand.` };
  });
}

/** Pure apply: returns a NEW circuit, or an error (rollback) if the rule still fails or a new definite violation appears. */
export function applyAutoFix(c: Circuit, p: Proposal): ApplyResult {
  const t = trial(c, p); return t.ok ? { ok: true, circuit: t.circuit, findings: analyseCircuit(t.circuit) } : t;
}

/** Apply as ONE history transaction; on failure history is untouched. */
export function applyAutoFixTx(h: History<Circuit>, p: Proposal): ApplyResult {
  const r = applyAutoFix(h.state, p); if (r.ok) h.apply(`AutoFix: ${p.label}`, () => r.circuit); return r;
}

export type Diff = { addedComponents: Component[]; removedComponents: Component[]; changedAttrs: { component: string; key: string; from: unknown; to: unknown }[]; addedWires: Wire[]; removedWires: Wire[] };
const wsig = (w: Wire) => `${w.id}|${w.from.component}:${w.from.pin}|${w.to.component}:${w.to.pin}`;
export function diffCircuits(a: Circuit, b: Circuit): Diff {
  const ai = new Map(a.components.map((x) => [x.id, x])), bi = new Map(b.components.map((x) => [x.id, x]));
  const changedAttrs: Diff['changedAttrs'] = [];
  for (const [id, x] of ai) { const y = bi.get(id); if (!y) continue; for (const k of new Set([...Object.keys(x.attrs), ...Object.keys(y.attrs)])) if (x.attrs[k] !== y.attrs[k]) changedAttrs.push({ component: id, key: k, from: x.attrs[k], to: y.attrs[k] }); }
  const as = new Set(a.wires.map(wsig)), bs = new Set(b.wires.map(wsig));
  return { addedComponents: b.components.filter((x) => !ai.has(x.id)), removedComponents: a.components.filter((x) => !bi.has(x.id)), changedAttrs,
    addedWires: b.wires.filter((w) => !as.has(wsig(w))), removedWires: a.wires.filter((w) => !bs.has(wsig(w))) };
}
const wtxt = (w: Wire) => `${w.from.component}:${w.from.pin} → ${w.to.component}:${w.to.pin}`;
/** Preview a proposal: the diff and one plain line per change. Does not modify anything. */
export function previewProposal(c: Circuit, p: Proposal): { ok: true; diff: Diff; lines: string[] } | { ok: false; error: string } {
  let after: Circuit; try { after = applyOps(c, p.ops); } catch (e) { return { ok: false, error: (e as Error).message }; }
  const d = diffCircuits(c, after);
  const lines = [
    ...d.addedComponents.map((x) => `Add ${REGISTRY[x.externalType]?.label ?? x.externalType} ${x.id}${x.attrs.value !== undefined ? ` (${String(x.attrs.value)} Ω)` : ''}`),
    ...d.removedComponents.map((x) => `Remove ${x.id}`),
    ...d.changedAttrs.map((x) => `Change ${x.component} ${x.key}: ${String(x.from)} → ${String(x.to)}`),
    ...d.removedWires.map((w) => `Remove wire ${wtxt(w)}`),
    ...d.addedWires.map((w) => `Add wire ${wtxt(w)}`),
  ];
  return { ok: true, diff: d, lines };
}
