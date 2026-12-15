// Canonical circuit graph + Wokwi-style (version 1 subset) adapter. Created by AarushLohit.
import { REGISTRY } from './registry.ts';

export type Component = { id: string; externalType: string; modelId: string; top: number; left: number; rotate?: number; attrs: Record<string, unknown>; executable: boolean };
export type PinRef = { component: string; pin: string };
export type Wire = { id: string; from: PinRef; to: PinRef; color: string; route: unknown[] };
export type Circuit = { schemaVersion: 1; author?: string; components: Component[]; wires: Wire[]; meta: Record<string, unknown> };
export type Diagnostic = { severity: 'error' | 'warning'; code: string; message: string; line?: number; column?: number; path?: string };
export type ImportResult = { ok: true; circuit: Circuit; diagnostics: Diagnostic[] } | { ok: false; diagnostics: Diagnostic[] };

export const LIMITS = { maxBytes: 1_000_000, maxDepth: 12, maxNodes: 100_000, maxString: 4096, maxParts: 500, maxWires: 5000, maxRoute: 64,
  maxCoord: 1e6, maxRotate: 360, maxAttrs: 64, maxDiagnostics: 200 };
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const ATTR_KEY = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const COLOR = /^(?:[A-Za-z]{1,20}|#[0-9A-Fa-f]{3,8})$/;          // CSS colour keyword or hex; nothing that could carry CSS syntax
const ROUTE = /^(?:[vh]-?\d{1,6}(?:\.\d{1,3})?|\*)$/;              // Wokwi route tokens: v<n>, h<n>, *
const PART_KEYS = new Set(['type', 'id', 'top', 'left', 'rotate', 'attrs']);
const err = (code: string, message: string, extra: Partial<Diagnostic> = {}): Diagnostic => ({ severity: 'error', code, message, ...extra });
const warn = (code: string, message: string, extra: Partial<Diagnostic> = {}): Diagnostic => ({ severity: 'warning', code, message, ...extra });
const own = <T>(o: Record<string, T>, k: string): T | undefined => (Object.hasOwn(o, k) ? o[k] : undefined);

function utf8Bytes(t: string): number {
  let n = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c < 0x80) n += 1; else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < t.length && (t.charCodeAt(i + 1) & 0xfc00) === 0xdc00) { n += 4; i++; } else n += 3;
  }
  return n;
}
function lineCol(text: string, pos: number) {
  let line = 1, last = -1; for (let i = 0; i < pos; i++) if (text.charCodeAt(i) === 10) { line++; last = i; }
  return { line, column: pos - last };
}

/** Iterative pre-parse scan, run BEFORE JSON.parse: syntax position, nesting depth, value count, string length and
 *  duplicate object keys (compared after escape decoding). Returns the first problem, or undefined. */
function prescan(text: string): Diagnostic | undefined {
  let i = 0; const n = text.length; let nodes = 0;
  const at = (code: string, msg: string, pos = i) => err(code, msg, lineCol(text, Math.min(pos, n)));
  const ws = () => { while (i < n && (text[i] === ' ' || text[i] === '\t' || text[i] === '\n' || text[i] === '\r')) i++; };
  const lit = /true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  const str = (): string | Diagnostic => { // at opening quote; returns decoded string
    const start = i; i++;
    while (i < n) {
      const c = text.charCodeAt(i);
      if (c === 34) { i++; if (i - start - 2 > LIMITS.maxString) return at('E_STRING', `string longer than ${LIMITS.maxString} characters`, start);
        try { return JSON.parse(text.slice(start, i)) as string; } catch { return at('E_SYNTAX', 'invalid string escape', start); } }
      if (c === 92) { i += 2; continue; }
      if (c < 32) return at('E_SYNTAX', 'control character in string');
      i++;
    }
    return at('E_SYNTAX', 'unterminated string', start);
  };
  type Frame = { kind: 'obj' | 'arr'; keys?: Set<string> };
  const stack: Frame[] = [];
  let st: 'value' | 'after' | 'key' | 'colon' | 'done' = 'value'; let firstKey = true; let firstVal = true;
  for (;;) {
    ws();
    if (st === 'done') return i < n ? at('E_SYNTAX', 'unexpected data after the JSON value') : undefined;
    if (i >= n) return at('E_SYNTAX', 'unexpected end of input');
    const c = text[i];
    if (st === 'value') {
      if (++nodes > LIMITS.maxNodes) return at('E_TOO_MANY_NODES', `more than ${LIMITS.maxNodes} JSON values`);
      if (c === '{' || c === '[') {
        if (stack.length >= LIMITS.maxDepth + 1) return at('E_DEPTH', `nesting deeper than ${LIMITS.maxDepth}`);
        stack.push(c === '{' ? { kind: 'obj', keys: new Set() } : { kind: 'arr' }); i++;
        if (c === '{') { st = 'key'; firstKey = true; } else { ws(); if (text[i] === ']') { i++; stack.pop(); st = stack.length ? 'after' : 'done'; } else { st = 'value'; firstVal = true; } }
        continue;
      }
      if (c === '"') { const r = str(); if (typeof r !== 'string') return r; }
      else { lit.lastIndex = i; const m = lit.exec(text); if (!m) return at('E_SYNTAX', 'unexpected character'); i += m[0].length; }
      st = stack.length ? 'after' : 'done'; continue;
    }
    if (st === 'key') {
      if (c === '}' && firstKey) { i++; stack.pop(); st = stack.length ? 'after' : 'done'; continue; }
      if (c !== '"') return at('E_SYNTAX', 'expected a string key');
      const pos = i; const k = str(); if (typeof k !== 'string') return k;
      const keys = stack[stack.length - 1].keys!;
      if (keys.has(k)) return at('E_DUP_KEY', `duplicate key ${JSON.stringify(k)} (JSON.parse would silently keep only the last)`, pos);
      keys.add(k); firstKey = false; st = 'colon'; continue;
    }
    if (st === 'colon') { if (c !== ':') return at('E_SYNTAX', 'expected ":"'); i++; st = 'value'; continue; }
    const top = stack[stack.length - 1];
    if (c === ',') { i++; if (top.kind === 'obj') { st = 'key'; firstKey = false; ws(); if (text[i] === '}') return at('E_SYNTAX', 'trailing comma'); } else { st = 'value'; ws(); if (text[i] === ']') return at('E_SYNTAX', 'trailing comma'); } continue; }
    if ((c === '}' && top.kind === 'obj') || (c === ']' && top.kind === 'arr')) { i++; stack.pop(); st = stack.length ? 'after' : 'done'; continue; }
    void firstVal; return at('E_SYNTAX', `unexpected "${c}"`);
  }
}

/** Walk parsed JSON (already bounded by prescan): forbidden keys and non-finite numbers. Iterative. */
function scan(root: unknown): Diagnostic[] {
  const out: Diagnostic[] = []; const stack: [unknown, string][] = [[root, '$']];
  while (stack.length) {
    const [v, p] = stack.pop()!;
    if (typeof v === 'number' && !Number.isFinite(v)) out.push(err('E_NONFINITE', 'non-finite number', { path: p }));
    if (v && typeof v === 'object') for (const [k, c] of Object.entries(v)) {
      if (FORBIDDEN.has(k)) out.push(err('E_FORBIDDEN_KEY', `forbidden key "${k}"`, { path: `${p}.${k}` }));
      else stack.push([c, `${p}.${k}`]);
    }
  }
  return out;
}

class Diags {
  list: Diagnostic[] = []; full = false;
  push(d: Diagnostic) {
    if (this.full) return;
    if (this.list.length >= LIMITS.maxDiagnostics) { this.full = true; this.list.push(err('E_TOO_MANY_DIAGNOSTICS', `more than ${LIMITS.maxDiagnostics} problems; the rest are not listed`)); return; }
    this.list.push(d);
  }
  get errors() { return this.list.some((x) => x.severity === 'error'); }
}

export function importWokwi(input: string): ImportResult {
  // cheap bound first: UTF-8 byte length >= UTF-16 length, so this never under-counts
  if (input.length > LIMITS.maxBytes || utf8Bytes(input) > LIMITS.maxBytes) return { ok: false, diagnostics: [err('E_TOO_LARGE', `input exceeds ${LIMITS.maxBytes} bytes (UTF-8)`)] };
  const D = new Diags();
  let text = input;
  if (text.charCodeAt(0) === 0xfeff) { text = text.slice(1); D.push(warn('W_BOM', 'a UTF-8 byte-order mark was removed before parsing')); }
  const pre = prescan(text);
  if (pre) return { ok: false, diagnostics: [...D.list, pre] };
  const doc: any = JSON.parse(text); // cannot throw: prescan accepted the same grammar
  const d = scan(doc);
  if (d.length) return { ok: false, diagnostics: [...D.list, ...d.slice(0, LIMITS.maxDiagnostics)] };
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) return { ok: false, diagnostics: [err('E_SCHEMA', 'root must be an object')] };
  if (doc.version !== 1) return { ok: false, diagnostics: [err('E_VERSION', `unsupported diagram version ${JSON.stringify(doc.version)}; only 1 is supported`)] };
  if (!Array.isArray(doc.parts) || !Array.isArray(doc.connections)) return { ok: false, diagnostics: [err('E_SCHEMA', '"parts" and "connections" must be arrays')] };
  if (doc.parts.length > LIMITS.maxParts) return { ok: false, diagnostics: [err('E_TOO_MANY_PARTS', 'too many parts')] };
  if (doc.connections.length > LIMITS.maxWires) return { ok: false, diagnostics: [err('E_TOO_MANY_WIRES', 'too many connections')] };

  const components: Component[] = []; const byId = new Map<string, Component>();
  doc.parts.forEach((p: any, i: number) => {
    const path = `parts[${i}]`;
    if (typeof p !== 'object' || p === null || Array.isArray(p)) return void D.push(err('E_SCHEMA', 'part must be an object', { path }));
    if (typeof p.id !== 'string' || !ID.test(p.id)) return void D.push(err('E_ID', 'invalid part id', { path }));
    if (byId.has(p.id)) return void D.push(err('E_DUP_ID', `duplicate part id "${p.id}"`, { path }));
    for (const k of Object.keys(p)) if (!PART_KEYS.has(k)) D.push(warn('W_PART_KEY', `part key "${k}" is not supported and will NOT be preserved on export`, { path }));
    for (const k of ['top', 'left']) if (typeof p[k] !== 'number' || Math.abs(p[k]) > LIMITS.maxCoord) D.push(err('E_COORD', `${k} must be a finite number within ±${LIMITS.maxCoord}`, { path }));
    if (p.rotate !== undefined && (typeof p.rotate !== 'number' || Math.abs(p.rotate) > LIMITS.maxRotate)) D.push(err('E_ROTATE', `rotate must be a number of degrees within ±${LIMITS.maxRotate}`, { path }));
    const def = typeof p.type === 'string' ? own(REGISTRY, p.type) : undefined;
    if (!def) D.push(err('E_UNKNOWN_TYPE', `unsupported part type ${JSON.stringify(p.type)}`, { path }));
    let attrs: Record<string, unknown> = {};
    if (p.attrs !== undefined) {
      if (typeof p.attrs !== 'object' || p.attrs === null || Array.isArray(p.attrs)) D.push(err('E_ATTRS', 'attrs must be an object', { path }));
      else {
        const entries = Object.entries(p.attrs);
        if (entries.length > LIMITS.maxAttrs) D.push(err('E_ATTRS', `more than ${LIMITS.maxAttrs} attributes`, { path }));
        for (const [k, v] of entries) {
          if (!ATTR_KEY.test(k)) { D.push(err('E_ATTR_KEY', `invalid attribute name ${JSON.stringify(k)}`, { path })); continue; }
          if (typeof v !== 'string' && typeof v !== 'number') { D.push(err('E_ATTR_TYPE', `attribute "${k}" must be a string or number`, { path })); continue; }
          const want = def ? own(def.attrs, k) : undefined;
          if (def && !want) D.push(warn('W_ATTR', `attribute "${k}" is not in the registry for ${p.type}; preserved but ignored`, { path }));
          else if (want && typeof v !== want) D.push(err('E_ATTR_TYPE', `attribute "${k}" must be ${want}`, { path }));
        }
        attrs = Object.fromEntries(entries);
      }
    }
    const c: Component = { id: p.id, externalType: String(p.type), modelId: def?.modelId ?? 'les.unknown', top: p.top, left: p.left, ...(typeof p.rotate === 'number' ? { rotate: p.rotate } : {}), attrs, executable: !!def };
    byId.set(c.id, c); components.push(c);
  });

  const wires: Wire[] = [];
  const parseRef = (s: unknown, path: string): PinRef | undefined => {
    if (typeof s !== 'string' || !s.includes(':')) { D.push(err('E_ENDPOINT', 'endpoint must be "part:pin"', { path })); return; }
    const i = s.indexOf(':'); const component = s.slice(0, i), pin = s.slice(i + 1);
    const c = byId.get(component);
    if (!c) { D.push(err('E_UNKNOWN_PART', `connection references unknown part "${component}"`, { path })); return; }
    const def = own(REGISTRY, c.externalType);
    if (def && !Object.hasOwn(def.pins, pin)) { D.push(err('E_UNKNOWN_PIN', `part "${component}" (${c.externalType}) has no pin "${pin}"`, { path })); return; }
    return { component, pin };
  };
  doc.connections.forEach((c: any, i: number) => {
    const path = `connections[${i}]`;
    if (!Array.isArray(c) || c.length < 2 || c.length > 4) return void D.push(err('E_SCHEMA', 'connection must be [from, to, color?, route?]', { path }));
    const from = parseRef(c[0], path), to = parseRef(c[1], path);
    if (c[2] !== undefined && (typeof c[2] !== 'string' || !COLOR.test(c[2]))) D.push(err('E_COLOR', 'colour must be a CSS colour name or #hex', { path }));
    let route: string[] = [];
    if (c[3] !== undefined) {
      if (!Array.isArray(c[3])) D.push(err('E_ROUTE', 'route must be an array', { path }));
      else if (c[3].length > LIMITS.maxRoute) D.push(err('E_ROUTE', 'route too long', { path }));
      else if (!c[3].every((t: unknown) => typeof t === 'string' && ROUTE.test(t))) D.push(err('E_ROUTE', 'route tokens must be "v<number>", "h<number>" or "*"', { path }));
      else route = c[3];
    }
    if (from && to) {
      if (from.component === to.component && from.pin === to.pin) D.push(err('E_SELF', 'wire connects a pin to itself', { path }));
      else wires.push({ id: `w${i + 1}`, from, to, color: typeof c[2] === 'string' ? c[2] : 'green', route });
    }
  });
  if (D.errors) return { ok: false, diagnostics: D.list };

  const known = new Set(['version', 'author', 'parts', 'connections']);
  const meta: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc)) if (!known.has(k)) meta[k] = v;
  return { ok: true, circuit: { schemaVersion: 1, author: typeof doc.author === 'string' ? doc.author : undefined, components, wires, meta }, diagnostics: D.list };
}

export function exportWokwi(c: Circuit): string {
  const out: Record<string, unknown> = { version: 1, ...(c.author !== undefined ? { author: c.author } : {}) };
  out.parts = c.components.map((p) => ({ type: p.externalType, id: p.id, top: p.top, left: p.left, ...(p.rotate !== undefined ? { rotate: p.rotate } : {}), attrs: p.attrs }));
  out.connections = c.wires.map((w) => [`${w.from.component}:${w.from.pin}`, `${w.to.component}:${w.to.pin}`, w.color, w.route]);
  Object.assign(out, c.meta);
  return JSON.stringify(out, null, 2);
}

/** Electrical nets via union-find. Wire crossings never create junctions; only shared endpoints do. */
export function deriveNets(c: Circuit): string[][] {
  const parent = new Map<string, string>();
  const key = (r: PinRef) => `${r.component}:${r.pin}`;
  const find = (x: string): string => { if (!parent.has(x)) parent.set(x, x); let r = x; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(x, r); return r; };
  for (const w of c.wires) parent.set(find(key(w.from)), find(key(w.to)));
  const groups = new Map<string, string[]>();
  for (const k of [...parent.keys()]) { const r = find(k); (groups.get(r) ?? groups.set(r, []).get(r)!).push(k); }
  return [...groups.values()].map((g) => g.sort()).sort((a, b) => a[0].localeCompare(b[0]));
}
