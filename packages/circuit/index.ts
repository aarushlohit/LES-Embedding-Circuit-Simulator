// Canonical circuit graph + Wokwi-style (version 1 subset) adapter. Created by AarushLohit.
import { REGISTRY } from './registry.ts';

export type Component = { id: string; externalType: string; modelId: string; top: number; left: number; rotate?: number; attrs: Record<string, unknown>; executable: boolean };
export type PinRef = { component: string; pin: string };
export type Wire = { id: string; from: PinRef; to: PinRef; color: string; route: unknown[] };
export type Circuit = { schemaVersion: 1; author?: string; components: Component[]; wires: Wire[]; meta: Record<string, unknown> };
export type Diagnostic = { severity: 'error' | 'warning'; code: string; message: string; line?: number; column?: number; path?: string };
export type ImportResult = { ok: true; circuit: Circuit; diagnostics: Diagnostic[] } | { ok: false; diagnostics: Diagnostic[] };

export const LIMITS = { maxBytes: 1_000_000, maxDepth: 12, maxParts: 500, maxWires: 5000, maxRoute: 64, maxCoord: 1e6 };
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const err = (code: string, message: string, extra: Partial<Diagnostic> = {}): Diagnostic => ({ severity: 'error', code, message, ...extra });
const warn = (code: string, message: string, extra: Partial<Diagnostic> = {}): Diagnostic => ({ severity: 'warning', code, message, ...extra });

/** Locate the first JSON syntax error with a small iterative scanner (JSON.parse no longer reports positions). */
function findSyntaxError(text: string): { line: number; column: number } | undefined {
  let i = 0; const n = text.length;
  const ws = () => { while (i < n && ' \t\n\r'.includes(text[i])) i++; };
  const fail = () => lineCol(text, Math.min(i, n));
  type Ctx = 'obj' | 'arr';
  const stack: Ctx[] = []; const lit = /^(true|false|null|-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?)/;
  const str = (): boolean => { // at opening quote
    i++; while (i < n) { const c = text[i]; if (c === '"') { i++; return true; } if (c === '\\') { i += 2; continue; } if (c < ' ') return false; i++; } return false;
  };
  // state: 'value' expects a value; 'after' expects , or closer; 'key' expects string key or }; 'colon'
  let st: 'value' | 'after' | 'key' | 'colon' | 'done' = 'value'; let first = true;
  while (true) {
    ws();
    if (st === 'done') return i < n ? fail() : undefined;
    if (i >= n) return fail();
    const c = text[i];
    if (st === 'value') {
      if (c === '{') { stack.push('obj'); i++; ws(); st = 'key'; first = true; continue; }
      if (c === '[') { stack.push('arr'); i++; ws(); if (text[i] === ']') { i++; stack.pop(); st = stack.length ? 'after' : 'done'; } else st = 'value'; continue; }
      if (c === '"') { if (!str()) return fail(); }
      else { const m = lit.exec(text.slice(i, i + 64)); if (!m) return fail(); i += m[0].length; }
      st = stack.length ? 'after' : 'done'; continue;
    }
    if (st === 'key') {
      if (c === '}' && first) { i++; stack.pop(); st = stack.length ? 'after' : 'done'; continue; }
      if (c !== '"' || !str()) return fail();
      first = false; st = 'colon'; continue;
    }
    if (st === 'colon') { if (c !== ':') return fail(); i++; st = 'value'; continue; }
    // after a value
    const top = stack[stack.length - 1];
    if (c === ',') { i++; st = top === 'obj' ? 'key' : 'value'; first = false; if (top === 'obj') { ws(); if (text[i] === '}') return fail(); } continue; }
    if ((c === '}' && top === 'obj') || (c === ']' && top === 'arr')) { i++; stack.pop(); st = stack.length ? 'after' : 'done'; continue; }
    return fail();
  }
}

function lineCol(text: string, pos: number) {
  const before = text.slice(0, pos); const lines = before.split('\n');
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

/** Walk parsed JSON: bounded depth, forbidden keys. Iterative; no recursion blowup. */
function scan(root: unknown): Diagnostic[] {
  const out: Diagnostic[] = []; const stack: [unknown, number, string][] = [[root, 0, '$']];
  while (stack.length) {
    const [v, d, p] = stack.pop()!;
    if (d > LIMITS.maxDepth) { out.push(err('E_DEPTH', `nesting deeper than ${LIMITS.maxDepth}`, { path: p })); break; }
    if (typeof v === 'number' && !Number.isFinite(v)) out.push(err('E_NONFINITE', 'non-finite number', { path: p }));
    if (v && typeof v === 'object') for (const [k, c] of Object.entries(v)) {
      if (FORBIDDEN.has(k)) out.push(err('E_FORBIDDEN_KEY', `forbidden key "${k}"`, { path: `${p}.${k}` }));
      else stack.push([c, d + 1, `${p}.${k}`]);
    }
  }
  return out;
}

export function importWokwi(text: string): ImportResult {
  if (text.length > LIMITS.maxBytes) return { ok: false, diagnostics: [err('E_TOO_LARGE', `input exceeds ${LIMITS.maxBytes} bytes`)] };
  let doc: any;
  try { doc = JSON.parse(text); } catch (e) {
    return { ok: false, diagnostics: [err('E_SYNTAX', `invalid JSON: ${(e as Error).message.slice(0, 200)}`, findSyntaxError(text) ?? {})] };
  }
  const d = scan(doc);
  if (d.length) return { ok: false, diagnostics: d };
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) return { ok: false, diagnostics: [err('E_SCHEMA', 'root must be an object')] };
  if (doc.version !== 1) return { ok: false, diagnostics: [err('E_VERSION', `unsupported diagram version ${JSON.stringify(doc.version)}; only 1 is supported`)] };
  if (!Array.isArray(doc.parts) || !Array.isArray(doc.connections)) return { ok: false, diagnostics: [err('E_SCHEMA', '"parts" and "connections" must be arrays')] };
  if (doc.parts.length > LIMITS.maxParts) return { ok: false, diagnostics: [err('E_TOO_MANY_PARTS', 'too many parts')] };
  if (doc.connections.length > LIMITS.maxWires) return { ok: false, diagnostics: [err('E_TOO_MANY_WIRES', 'too many connections')] };

  const diags: Diagnostic[] = []; const components: Component[] = []; const ids = new Set<string>();
  doc.parts.forEach((p: any, i: number) => {
    const path = `parts[${i}]`;
    if (typeof p !== 'object' || p === null) return void diags.push(err('E_SCHEMA', 'part must be an object', { path }));
    if (typeof p.id !== 'string' || !ID.test(p.id)) return void diags.push(err('E_ID', 'invalid part id', { path }));
    if (ids.has(p.id)) return void diags.push(err('E_DUP_ID', `duplicate part id "${p.id}"`, { path }));
    ids.add(p.id);
    for (const k of ['top', 'left']) if (typeof p[k] !== 'number' || Math.abs(p[k]) > LIMITS.maxCoord) diags.push(err('E_COORD', `${k} must be a finite number within ±${LIMITS.maxCoord}`, { path }));
    const def = typeof p.type === 'string' ? REGISTRY[p.type] : undefined;
    if (!def) diags.push(err('E_UNKNOWN_TYPE', `unsupported part type ${JSON.stringify(p.type)}`, { path }));
    const attrs = p.attrs && typeof p.attrs === 'object' && !Array.isArray(p.attrs) ? p.attrs : {};
    if (def) for (const [k, v] of Object.entries(attrs)) if (!(k in def.attrs)) diags.push(warn('W_ATTR', `attribute "${k}" is not in the registry for ${p.type}; preserved but ignored`, { path }));
      else if (typeof v !== def.attrs[k]) diags.push(err('E_ATTR_TYPE', `attribute "${k}" must be ${def.attrs[k]}`, { path }));
    components.push({ id: p.id, externalType: String(p.type), modelId: def?.modelId ?? 'les.unknown', top: p.top, left: p.left, ...(typeof p.rotate === 'number' ? { rotate: p.rotate } : {}), attrs, executable: !!def });
  });

  const wires: Wire[] = [];
  const parseRef = (s: unknown, path: string): PinRef | undefined => {
    if (typeof s !== 'string' || !s.includes(':')) { diags.push(err('E_ENDPOINT', 'endpoint must be "part:pin"', { path })); return; }
    const i = s.indexOf(':'); const component = s.slice(0, i), pin = s.slice(i + 1);
    const c = components.find((x) => x.id === component);
    if (!c) { diags.push(err('E_UNKNOWN_PART', `connection references unknown part "${component}"`, { path })); return; }
    const def = REGISTRY[c.externalType];
    if (def && !(pin in def.pins)) { diags.push(err('E_UNKNOWN_PIN', `part "${component}" (${c.externalType}) has no pin "${pin}"`, { path })); return; }
    return { component, pin };
  };
  doc.connections.forEach((c: any, i: number) => {
    const path = `connections[${i}]`;
    if (!Array.isArray(c) || c.length < 2) return void diags.push(err('E_SCHEMA', 'connection must be [from,to,color,route]', { path }));
    const from = parseRef(c[0], path), to = parseRef(c[1], path);
    const route = Array.isArray(c[3]) ? c[3] : [];
    if (route.length > LIMITS.maxRoute) return void diags.push(err('E_ROUTE', 'route too long', { path }));
    if (from && to) {
      if (from.component === to.component && from.pin === to.pin) diags.push(err('E_SELF', 'wire connects a pin to itself', { path }));
      else wires.push({ id: `w${i + 1}`, from, to, color: typeof c[2] === 'string' ? c[2] : 'green', route });
    }
  });
  if (diags.some((x) => x.severity === 'error')) return { ok: false, diagnostics: diags };

  const known = new Set(['version', 'author', 'parts', 'connections']);
  const meta: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc)) if (!known.has(k)) meta[k] = v;
  return { ok: true, circuit: { schemaVersion: 1, author: typeof doc.author === 'string' ? doc.author : undefined, components, wires, meta }, diagnostics: diags };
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
