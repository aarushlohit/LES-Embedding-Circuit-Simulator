// VCD (IEEE 1364 §18 subset, as emitted by GHDL) → LES telemetry contract 1.1. Created by AarushLohit.
// Guarantees (T06): every IEEE 1164 state is preserved in `raw`; U/X/Z/W/- become quality 'missing' (never a valid number);
// L/H resolve to 0/1 with raw kept; signedness only from the VCD `integer` type or explicit caller metadata;
// channel ids are unique, bounded and stable; malformed or unsupported input throws a diagnostic; resource use is bounded.
import { MAX_EXACT_FLOAT_NS, type Sample } from '../../packages/protocol/index.ts';

const UNIT_FS: Record<string, bigint> = { s: 10n ** 15n, ms: 10n ** 12n, us: 10n ** 9n, ns: 10n ** 6n, ps: 1000n, fs: 1n };
export type VcdVar = { id: string; type: string; name: string; range?: string; width: number; scope: string };
export type Change = { tFs: bigint; id: string; bits: string };
export type Vcd = { timescaleFs: bigint; vars: VcdVar[]; changes: Change[] };

export const LIMITS = { maxBytes: 16_000_000, maxVars: 4096, maxChanges: 2_000_000, maxSamples: 2_000_000, maxWidth: 53, maxScopeDepth: 32 };
/** @deprecated kept for callers; equals LIMITS.maxBytes */
export const MAX_VCD_BYTES = LIMITS.maxBytes;

const STATE = /^[01xzuwlh-]+$/i;
const VAR_TYPES = new Set(['wire', 'reg', 'integer', 'logic', 'bit', 'tri', 'wand', 'wor', 'supply0', 'supply1', 'parameter', 'event', 'string']);
const SKIP_BLOCKS = new Set(['$comment', '$date', '$version']);
const DUMP_BLOCKS = new Set(['$dumpvars', '$dumpall', '$dumpon', '$dumpoff']);

export class VcdError extends Error {}
const fail = (msg: string, at?: number): never => { throw new VcdError(`VCD: ${msg}${at != null ? ` (near byte ${at})` : ''}`); };

export function parseVcd(text: string): Vcd {
  if (text.length > LIMITS.maxBytes) fail(`input exceeds ${LIMITS.maxBytes} bytes`);
  if (/[^\x09\x0a\x0d\x20-\x7e]/.test(text)) fail('non-ASCII or control characters are not valid VCD');
  const re = /\S+/g; let m: RegExpExecArray | null; let pos = 0;
  const next = (): string | null => { m = re.exec(text); if (!m) return null; pos = m.index; return m[0]; };
  const until = (cmd: string): string[] => { const out: string[] = []; for (;;) { const t = next(); if (t == null) fail(`unterminated ${cmd} (missing $end)`, pos); if (t === '$end') return out; out.push(t!); if (out.length > 64) fail(`${cmd} too long`, pos); } };
  let timescaleFs = 0n, t = -1n, defsDone = false; let dump: string | null = null; /* the open $dump* block, if any */ const scope: string[] = []; const vars: VcdVar[] = []; const changes: Change[] = [];
  const declared = new Map<string, number>(); // id -> width (aliases share an id; widths must agree)
  const names = new Set<string>();
  const change = (id: string, bits: string) => {
    if (!defsDone) fail('value change before $enddefinitions', pos);
    if (t < 0n) fail('value change before the first #time', pos);
    const w = declared.get(id); if (w == null) fail(`change for undeclared identifier "${id}"`, pos);
    if (!STATE.test(bits)) fail(`invalid logic value "${bits}" for "${id}"`, pos);
    if (bits.length > w!) fail(`value "${bits}" is wider than the declared ${w} bits of "${id}"`, pos);
    if (changes.length >= LIMITS.maxChanges) fail(`more than ${LIMITS.maxChanges} value changes`);
    changes.push({ tFs: t, id, bits });
  };
  for (let w = next(); w != null; w = next()) {
    if (w === '$timescale') {
      if (defsDone || timescaleFs) fail('$timescale must appear once, before $enddefinitions', pos);
      const mt = /^(1|10|100)(s|ms|us|ns|ps|fs)$/.exec(until(w).join('')); if (!mt) fail('bad $timescale', pos);
      timescaleFs = BigInt(mt![1]) * UNIT_FS[mt![2]];
    } else if (w === '$scope') {
      if (defsDone) fail('$scope after $enddefinitions', pos);
      const a = until(w); if (a.length !== 2) fail('bad $scope', pos); scope.push(a[1]); if (scope.length > LIMITS.maxScopeDepth) fail('scope nesting too deep', pos);
    } else if (w === '$upscope') { if (!scope.length) fail('$upscope without $scope', pos); until(w); scope.pop(); }
    else if (w === '$var') {
      if (defsDone) fail('$var after $enddefinitions', pos);
      const v = until(w); if (v.length < 4 || v.length > 5) fail(`bad $var "${v.join(' ')}"`, pos);
      const [type, ws, id, ref] = v; const width = Number(ws);
      if (type === 'real' || type === 'realtime') fail(`real-valued variable "${ref}" is not supported`, pos);
      if (!VAR_TYPES.has(type)) fail(`unsupported $var type "${type}"`, pos);
      if (!Number.isInteger(width) || width < 1 || width > LIMITS.maxWidth) fail(`unsupported var width ${ws} for "${ref}" (1..${LIMITS.maxWidth})`, pos);
      const mr = /^([^\[]+)(\[[0-9]+(?::[0-9]+)?\])?$/.exec(ref); if (!mr) fail(`bad var name "${ref}"`, pos);
      const range = mr![2] ?? (v[4] && /^\[[0-9]+(?::[0-9]+)?\]$/.test(v[4]) ? v[4] : v[4] ? fail(`bad range "${v[4]}"`, pos) : undefined);
      const prev = declared.get(id); if (prev != null && prev !== width) fail(`identifier "${id}" redeclared with a different width`, pos);
      const full = [...scope, mr![1]].join('.'); if (names.has(full + '|' + id)) fail(`duplicate declaration of "${full}"`, pos); names.add(full + '|' + id);
      declared.set(id, width); if (vars.length >= LIMITS.maxVars) fail(`more than ${LIMITS.maxVars} variables`);
      vars.push({ id, type, name: mr![1], ...(range ? { range } : {}), width, scope: scope.join('.') });
    } else if (w === '$enddefinitions') { until(w); if (scope.length) fail('$enddefinitions inside an open $scope', pos); if (!timescaleFs) fail('missing $timescale'); defsDone = true; }
    else if (SKIP_BLOCKS.has(w)) until(w);
    else if (DUMP_BLOCKS.has(w)) {
      if (!defsDone) fail(`${w} before $enddefinitions`, pos);
      if (dump) fail(`${w} inside an unterminated ${dump} block`, pos);
      dump = w; if (t < 0n) t = 0n; // IEEE 1364 §18: a dump block before any #time describes the state at time zero
    }
    else if (w === '$end') { if (!dump) fail(defsDone ? 'stray $end outside a command' : 'stray $end', pos); dump = null; }
    else if (w[0] === '$') fail(`unsupported command ${w}`, pos);
    else if (w[0] === '#') {
      if (!timescaleFs) fail('#time before $timescale', pos);
      if (!defsDone) fail('#time before $enddefinitions', pos);
      if (dump) fail(`#time inside the ${dump} block (missing $end)`, pos);
      if (!/^#\d{1,19}$/.test(w)) fail(`bad time "${w}"`, pos);
      const n = BigInt(w.slice(1)) * timescaleFs; if (n < t) fail(`time went backwards at ${w}`, pos); t = n;
    } else if (w[0] === 'b' || w[0] === 'B') { const id = next(); if (id == null) fail('vector change without identifier', pos); change(id!, w.slice(1)); }
    else if (w[0] === 'r' || w[0] === 'R') fail('real-valued changes are not supported', pos);
    else if (/^[01xzuwlh-]/i.test(w) && w.length > 1) change(w.slice(1), w[0]);
    else fail(`unrecognised token "${w.slice(0, 20)}"`, pos);
  }
  if (!defsDone) fail('missing $enddefinitions');
  if (dump) fail(`unterminated ${dump} block (missing $end)`);
  return { timescaleFs, vars, changes };
}

/** VCD left-extension (IEEE 1364 §18.2.1): 0/1 extend with 0; x/z (and other unknowns) extend with themselves. */
export function extendBits(bits: string, width: number): string {
  if (bits.length >= width) return bits;
  const f = bits[0]; const pad = f === '1' || f === '0' || /[lh]/i.test(f) ? '0' : f;
  return pad.repeat(width - bits.length) + bits;
}

export type VcdChannel = { id: string; vcdId: string; label: string; scope: string; name: string; range?: string; width: number; signed: boolean; unit: string };
export type VcdOptions = { /** full hierarchical names (scope.name) to interpret as two's-complement signed */ signed?: string[] };

const ID_OK = /^[A-Za-z0-9_.:-]{1,64}$/;
function fnv36(s: string) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36).padStart(7, '0'); }

/** Stable channel ids: `hdl.<scope>.<name>`; if that is not a valid/unique/≤64-char id, a deterministic hash of the full name and VCD id is appended. */
export function vcdChannels(v: Vcd, include?: (x: VcdVar) => boolean, opts: VcdOptions = {}): VcdChannel[] {
  const sel = v.vars.filter((x) => !include || include(x));
  const base = sel.map((x) => `hdl.${x.scope ? x.scope + '.' : ''}${x.name}`);
  const count = new Map<string, number>(); for (const b of base) count.set(b, (count.get(b) ?? 0) + 1);
  const signedSet = new Set(opts.signed ?? []);
  const out = sel.map((x, k) => {
    const full = base[k]; const clean = full.replace(/[^A-Za-z0-9_.:-]/g, '_');
    const id = clean === full && full.length <= 64 && count.get(full) === 1 ? full : `${clean.slice(0, 56)}:${fnv36(full + '|' + x.id)}`;
    const fq = full.slice(4); const signed = x.type === 'integer' || signedSet.has(fq);
    return { id, vcdId: x.id, label: x.name + (x.range ?? ''), scope: x.scope, name: x.name, ...(x.range ? { range: x.range } : {}), width: x.width, signed, unit: x.width === 1 ? 'bit' : signed ? 'signed' : 'code' };
  });
  const ids = new Set(out.map((c) => c.id)); if (ids.size !== out.length || out.some((c) => !ID_OK.test(c.id))) fail('could not derive unique channel ids');
  for (const s of signedSet) if (!out.some((c) => c.scope + '.' + c.name === s || c.name === s)) fail(`signed metadata names unknown signal "${s}"`);
  return out;
}

/** Convert VCD changes to telemetry + channel metadata. Throws if a timestamp is not a whole nanosecond (ADR 0008). */
export function vcdToTelemetry(v: Vcd, runId: string, include?: (x: VcdVar) => boolean, opts: VcdOptions = {}): { samples: Sample[]; channels: VcdChannel[] } {
  const channels = vcdChannels(v, include, opts);
  const byId = new Map<string, VcdChannel[]>(); for (const c of channels) (byId.get(c.vcdId) ?? byId.set(c.vcdId, []).get(c.vcdId)!).push(c);
  const seq = new Map<string, number>(); const samples: Sample[] = [];
  for (const ch of v.changes) for (const c of byId.get(ch.id) ?? []) {
    if (ch.tFs % 1_000_000n !== 0n) fail(`time ${ch.tFs} fs is finer than 1 ns; telemetry contract 1.1 cannot represent it (ADR 0008)`);
    if (ch.tFs / 1_000_000n > MAX_EXACT_FLOAT_NS) fail(`time ${ch.tFs / 1_000_000n} ns is beyond 2^53 ns; telemetry consumers cannot represent it exactly (ADR 0008 §3)`);
    if (samples.length >= LIMITS.maxSamples) fail(`more than ${LIMITS.maxSamples} samples (aliases multiply changes)`);
    const raw = extendBits(ch.bits, c.width);
    const known = /^[01lh]+$/i.test(raw);
    let value = 0;
    if (known) {
      const u = BigInt('0b' + raw.replace(/l/gi, '0').replace(/h/gi, '1'));
      value = Number(c.signed && raw.length > 0 && (u >> BigInt(c.width - 1)) & 1n ? u - (1n << BigInt(c.width)) : u);
    }
    const n = seq.get(c.id) ?? 0; seq.set(c.id, n + 1);
    samples.push({ runId, channelId: c.id, seq: n, timeNs: (ch.tFs / 1_000_000n).toString(), clock: 'simulation', value, unit: c.unit, quality: known ? 'valid' : 'missing', source: 'hdl', raw });
  }
  return { samples, channels };
}

export function vcdToSamples(v: Vcd, runId: string, include?: (x: VcdVar) => boolean, opts: VcdOptions = {}): Sample[] {
  return vcdToTelemetry(v, runId, include, opts).samples;
}
