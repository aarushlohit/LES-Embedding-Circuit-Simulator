// Arduino/ESP32 C++-subset interpreter running on virtual time. Purely simulated (source: behavioral):
// it executes the student's sketch text, not compiled firmware. Created by AarushLohit.
// Supported: globals, #define, user functions, int/long/float/bool/byte/char/String/arrays, if/else/for/while/do/switch,
// ternary, compound assignment, casts, Serial, Servo, pin I/O, PWM (analogWrite / ESP32 ledc), tone, millis/delay, math helpers.

export class SketchError extends Error { line: number; constructor(msg: string, line: number) { super(`line ${line}: ${msg}`); this.line = line; } }

export type PinMode = 'in' | 'out' | 'pullup';
export type Board = { name: 'uno' | 'esp32'; intBits: 16 | 32; analogMax: number; ledBuiltin: number; analogPins: number[] };
export const UNO: Board = { name: 'uno', intBits: 16, analogMax: 1023, ledBuiltin: 13, analogPins: [14, 15, 16, 17, 18, 19] };
export const ESP32: Board = { name: 'esp32', intBits: 32, analogMax: 4095, ledBuiltin: 2, analogPins: [36, 39, 34, 35, 32, 33] };
export type Host = {
  pinMode(pin: number, mode: PinMode): void; digitalWrite(pin: number, v: 0 | 1): void; digitalRead(pin: number): number;
  analogRead(pin: number): number; analogWrite(pin: number, duty255: number): void; tone(pin: number, hz: number): void; noTone(pin: number): void;
  servo(pin: number, angle: number): void; print(text: string): void;
  /** HD44780 LiquidCrystal operations; `pins` identify the instance (rs, en, d4..d7). Optional so simple hosts can ignore displays. */
  lcd?(pins: number[], op: LcdOp): void;
  /** I2C bus (Wire). `from` is the calling interpreter; write returns the Arduino endTransmission() status (0 ACK, 2 NACK on address). */
  i2c?: { write(from: Interp, addr: number, bytes: number[]): number; read(from: Interp, addr: number, n: number): number[]; /** does anything ACK this address on the master's wired bus? (no side effects) */ probe?(from: Interp, addr: number): boolean };
  /** Simulated library objects (WiFi, PubSubClient, Adafruit_BMP280, ...). `self` is the object state; return value is the method result. */
  lib?(kind: string, method: string, args: unknown[], self: Record<string, unknown>, from: Interp): unknown;
};
export type InterpOptions = { nvm?: Map<string, unknown> };
export type LcdOp = { k: 'begin'; cols: number; rows: number } | { k: 'print'; text: string } | { k: 'cursor'; col: number; row: number } | { k: 'clear' };

// ---------------------------------------------------------------- lexer
type Tok = { t: 'num' | 'str' | 'chr' | 'id' | 'p' | 'eof'; v: string; line: number; f?: boolean };
const PUNCT = ['<<=', '>>=', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '==', '!=', '<=', '>=', '&&', '||', '<<', '>>', '->', '::'];
function lex(src: string): { toks: Tok[]; defines: Map<string, Tok[]> } {
  const toks: Tok[] = []; const defines = new Map<string, Tok[]>(); let i = 0, line = 1; const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); if (e < 0) throw new SketchError('unterminated /* comment', line); for (const ch of src.slice(i, e)) if (ch === '\n') line++; i = e + 2; continue; }
    if (c === '#') {
      let e = i; while (e < n && src[e] !== '\n') e++; const text = src.slice(i, e); const m = text.match(/^#\s*define\s+([A-Za-z_]\w*)\s+(.+?)\s*$/);
      if (m) defines.set(m[1], lex(m[2]).toks.filter((t) => t.t !== 'eof').map((t) => ({ ...t, line })));
      i = e; continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = src.slice(i).match(/^(0[xX][0-9a-fA-F]+|0[bB][01]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)([uUlLfF]*)/)!;
      const body = m[1]; const isF = !/^0[xXbB]/.test(body) && (/[.eE]/.test(body) || /[fF]/.test(m[2]));
      toks.push({ t: 'num', v: String(body.startsWith('0b') || body.startsWith('0B') ? parseInt(body.slice(2), 2) : Number(body)), line, f: isF }); i += m[0].length; continue;
    }
    if (/[A-Za-z_]/.test(c)) { let e = i; while (e < n && /\w/.test(src[e])) e++; toks.push({ t: 'id', v: src.slice(i, e), line }); i = e; continue; }
    if (c === '"') {
      let e = i + 1, s = ''; while (e < n && src[e] !== '"') { if (src[e] === '\n') throw new SketchError('missing terminating " character', line); if (src[e] === '\\') { e++; const x = src[e]; s += x === 'n' ? '\n' : x === 't' ? '\t' : x === 'r' ? '\r' : x === '0' ? '\0' : x; } else s += src[e]; e++; }
      if (e >= n) throw new SketchError('missing terminating " character', line); toks.push({ t: 'str', v: s, line }); i = e + 1; continue;
    }
    if (c === "'") {
      let e = i + 1, s = ''; if (src[e] === '\\') { e++; const x = src[e]; s = x === 'n' ? '\n' : x === 't' ? '\t' : x === '0' ? '\0' : x; e++; } else { s = src[e]; e++; }
      if (src[e] !== "'") throw new SketchError('malformed character constant', line); toks.push({ t: 'chr', v: String(s.charCodeAt(0)), line }); i = e + 1; continue;
    }
    const p = PUNCT.find((x) => src.startsWith(x, i)); if (p) { toks.push({ t: 'p', v: p, line }); i += p.length; continue; }
    if ('{}()[];,.<>=+-*/%&|^!~?:'.includes(c)) { toks.push({ t: 'p', v: c, line }); i++; continue; }
    throw new SketchError(`stray '${c}' in program`, line);
  }
  toks.push({ t: 'eof', v: '<end of file>', line }); return { toks, defines };
}

// ---------------------------------------------------------------- AST + parser
type E =
  | { k: 'num'; v: number; f: boolean; line: number } | { k: 'chr'; v: number; line: number } | { k: 'str'; v: string; line: number } | { k: 'id'; n: string; line: number }
  | { k: 'bin'; op: string; a: E; b: E; line: number } | { k: 'un'; op: string; a: E; line: number }
  | { k: 'incdec'; op: '++' | '--'; pre: boolean; t: E; line: number } | { k: 'assign'; op: string; t: E; v: E; line: number }
  | { k: 'cond'; c: E; a: E; b: E; line: number } | { k: 'call'; n: string; args: E[]; line: number }
  | { k: 'val'; v: unknown; line: number } | { k: 'method'; o: string; m: string; args: E[]; line: number } | { k: 'idx'; a: E; i: E; line: number } | { k: 'cast'; ty: string; e: E; line: number };
type Decl = { name: string; ty: string; size?: E | 'auto'; init?: E | E[]; ctor?: E[]; line: number };
type S =
  | { k: 'block'; b: S[] } | { k: 'decl'; d: Decl[]; line: number } | { k: 'expr'; e: E; line: number }
  | { k: 'if'; c: E; a: S; b?: S; line: number } | { k: 'while'; c: E; body: S; line: number } | { k: 'do'; c: E; body: S; line: number }
  | { k: 'for'; init?: S; c?: E; step?: E; body: S; line: number } | { k: 'foreach'; ty: string; name: string; arr: E; body: S; line: number } | { k: 'switch'; e: E; cases: { v: E | null; body: S[] }[]; line: number }
  | { k: 'ret'; e?: E; line: number } | { k: 'break'; line: number } | { k: 'continue'; line: number };
type Fn = { name: string; ret: string; params: { name: string; ty: string }[]; body: S[]; line: number };

const TYPES = new Set(['int', 'long', 'short', 'byte', 'char', 'bool', 'boolean', 'float', 'double', 'void', 'String', 'size_t', 'word', 'Servo',
  'uint8_t', 'uint16_t', 'uint32_t', 'uint64_t', 'int8_t', 'int16_t', 'int32_t', 'int64_t', 'unsigned', 'signed', 'LiquidCrystal', 'hw_timer_t', 'Preferences', 'WiFiClient', 'PubSubClient', 'Adafruit_BMP280', 'Adafruit_SHT31']);
const QUAL = new Set(['const', 'static', 'volatile', 'extern', 'register', 'IRAM_ATTR', 'ICACHE_RAM_ATTR', 'RTC_DATA_ATTR', 'inline']);
const LIBS = new Set(['Preferences', 'WiFiClient', 'PubSubClient', 'Adafruit_BMP280', 'Adafruit_SHT31']);
const BUILTIN_FNS = new Set(['pinMode', 'digitalWrite', 'digitalRead', 'analogRead', 'analogWrite', 'analogReadResolution', 'analogWriteResolution', 'analogReference', 'delay', 'delayMicroseconds', 'millis', 'micros', 'tone', 'noTone',
  'abs', 'min', 'max', 'constrain', 'map', 'pow', 'sqrt', 'sin', 'cos', 'tan', 'floor', 'ceil', 'round', 'log', 'exp', 'random', 'randomSeed', 'sq', 'String', 'yield',
  'ledcSetup', 'ledcAttachPin', 'ledcWrite', 'ledcDetachPin', 'digitalPinToInterrupt', 'bitRead', 'bitWrite', 'bitSet', 'bitClear', 'lowByte', 'highByte', 'isnan', 'fabs', 'atan2', 'atan', 'asin', 'acos', 'randomSeed', 'noInterrupts', 'interrupts', 'sizeof', 'attachInterrupt', 'detachInterrupt']);
const EXTRA_FNS = new Set(['snprintf', 'sprintf', 'strlen', 'strcmp', 'strncmp', 'sizeof', 'expf', 'sqrtf', 'powf', 'sinf', 'cosf', 'tanf', 'logf', 'log10', 'log10f', 'log2', 'fabsf', 'floorf', 'ceilf', 'roundf', 'truncf', 'trunc', 'fmod', 'fmodf', 'hypot', 'cbrt', 'atan2f',
  'timerBegin', 'timerAttachInterrupt', 'timerDetachInterrupt', 'timerAlarm', 'timerAlarmWrite', 'timerAlarmEnable', 'timerAlarmDisable', 'timerStart', 'timerStop', 'timerEnd', 'timerRead', 'timerWrite', 'esp_random', 'isinf', 'ESP_restart',
  'Preferences', 'WiFiClient', 'PubSubClient', 'Adafruit_BMP280', 'Adafruit_SHT31', 'int', 'float', 'long', 'char']);
const MATH1: Record<string, (x: number) => number> = { expf: Math.exp, sqrtf: Math.sqrt, sinf: Math.sin, cosf: Math.cos, tanf: Math.tan, logf: Math.log, log10: Math.log10, log10f: Math.log10, log2: Math.log2, fabsf: Math.abs,
  floorf: Math.floor, ceilf: Math.ceil, roundf: (x) => (x < 0 ? -Math.round(-x) : Math.round(x)), truncf: Math.trunc, trunc: Math.trunc, cbrt: Math.cbrt };
const CONSTS: Record<string, number> = { NULL: 0, nullptr: 0, WL_CONNECTED: 3, WL_DISCONNECTED: 6, WL_IDLE_STATUS: 0, WL_NO_SSID_AVAIL: 1, WL_CONNECT_FAILED: 4, WIFI_STA: 1, WIFI_AP: 2, UINT32_MAX: 4294967295, INT32_MAX: 2147483647, HIGH: 1, LOW: 0, INPUT: 0, OUTPUT: 1, INPUT_PULLUP: 2, true: 1, false: 0, PI: Math.PI, HEX: 16, DEC: 10, BIN: 2, OCT: 8, TWO_PI: Math.PI * 2, HALF_PI: Math.PI / 2, INPUT_PULLDOWN: 3, CHANGE: 1, FALLING: 2, RISING: 3 };

class Parser {
  i = 0; fns = new Map<string, Fn>(); globals: S[] = [];
  private toks: Tok[];
  constructor(toks: Tok[], defines: Map<string, Tok[]>) {
    // expand #define object-like macros once
    this.toks = toks.flatMap((t) => (t.t === 'id' && defines.has(t.v) ? defines.get(t.v)!.map((x) => ({ ...x, line: t.line })) : [t]));
  }
  get p() { return this.toks[this.i]; }
  is(v: string) { return this.p.t === 'p' && this.p.v === v; }
  isId(v: string) { return this.p.t === 'id' && this.p.v === v; }
  eat(v: string) { if (this.is(v)) { this.i++; return true; } return false; }
  err(msg: string, tok = this.p): never { throw new SketchError(msg, tok.line); }
  expect(v: string, ctx = '') { if (!this.eat(v)) { const prev = this.toks[Math.max(0, this.i - 1)]; this.err(`expected '${v}' ${ctx || `before '${this.p.v}'`}`, v === ';' || v === ')' ? (this.p.t === 'eof' ? prev : prev) : this.p); } }
  ident(): string { if (this.p.t !== 'id') this.err(`expected identifier before '${this.p.v}'`); return this.toks[this.i++].v; }
  atType() { let j = this.i; while (this.toks[j].t === 'id' && QUAL.has(this.toks[j].v)) j++; const t = this.toks[j]; return t.t === 'id' && TYPES.has(t.v); }
  type(): string {
    while (this.p.t === 'id' && QUAL.has(this.p.v)) this.i++;
    let ty = this.ident(); if (ty === 'unsigned' || ty === 'signed') { const sign = ty; if (this.p.t === 'id' && ['int', 'long', 'char', 'short'].includes(this.p.v)) { const b = this.ident(); ty = sign === 'unsigned' ? `u_${b}` : b; if (b === 'long' && this.isId('long')) this.i++; } else ty = sign === 'unsigned' ? 'u_int' : 'int'; }
    else if (ty === 'long' && this.isId('long')) this.i++; else if (ty === 'long' && this.isId('int')) this.i++;
    while (this.p.t === 'id' && QUAL.has(this.p.v)) this.i++; // `void IRAM_ATTR f()`, `char const *`
    let star = false; while (this.is('*') || this.is('&')) { if (this.is('*')) star = true; this.i++; } return ty === 'char' && star ? 'cstr' : ty;
  }
  program() {
    while (this.p.t !== 'eof') {
      if (this.is(';')) { this.i++; continue; }
      if (!this.atType()) this.err(`'${this.p.v}' does not name a type`);
      const save = this.i; const ty = this.type(); const nameTok = this.p; const name = this.ident();
      if (this.is('(')) { const nx = this.toks[this.i + 1]; const isParams = nx.v === ')' || (nx.t === 'id' && (TYPES.has(nx.v) || QUAL.has(nx.v))); if (isParams) { this.i = save; this.fn(); continue; } } // else: global object with constructor args, e.g. LiquidCrystal lcd(A0, A1, ...)
      this.i = save; this.globals.push(this.declStmt(true)); void nameTok; void name; void ty;
    }
  }
  fn() {
    const line = this.p.line; const ret = this.type(); const name = this.ident(); this.expect('(');
    const params: Fn['params'] = [];
    if (!this.is(')')) { if (this.isId('void') && this.toks[this.i + 1].v === ')') this.i++; else do { const ty = this.type(); const nm = this.ident(); if (this.eat('[')) { this.eat(']'); } params.push({ name: nm, ty }); } while (this.eat(',')); }
    this.expect(')'); if (!this.is('{')) this.err(`expected '{' before '${this.p.v}'`);
    if (this.fns.has(name)) this.err(`redefinition of '${name}'`);
    this.fns.set(name, { name, ret, params, body: this.block(), line });
  }
  block(): S[] { this.expect('{'); const b: S[] = []; while (!this.is('}')) { if (this.p.t === 'eof') this.err("expected '}' at end of input"); b.push(this.stmt()); } this.i++; return b; }
  declStmt(global = false): S {
    const line = this.p.line; const ty = this.type(); const d: Decl[] = [];
    do {
      const name = this.ident(); let size: Decl['size']; let init: Decl['init']; let ctor: E[] | undefined;
      if (this.eat('[')) { size = this.is(']') ? 'auto' : this.expr(); this.expect(']'); }
      if (this.eat('=')) { if (this.is('{')) { this.i++; const xs: E[] = []; if (!this.is('}')) do { if (this.is('}')) break; xs.push(this.assign()); } while (this.eat(',')); this.expect('}'); init = xs; } else init = this.assign(); }
      else if (this.eat('(')) { const a: E[] = []; if (!this.is(')')) do a.push(this.assign()); while (this.eat(',')); this.expect(')'); ctor = a; init = a.length === 1 ? a[0] : undefined; }
      d.push({ name, ty, size, init, ctor, line });
    } while (this.eat(','));
    this.expect(';'); void global; return { k: 'decl', d, line };
  }
  stmt(): S {
    const line = this.p.line;
    if (this.is('{')) return { k: 'block', b: this.block() };
    if (this.is(';')) { this.i++; return { k: 'block', b: [] }; }
    if (this.isId('if')) { this.i++; this.expect('('); const c = this.expr(); this.expect(')'); const a = this.stmt(); let b: S | undefined; if (this.isId('else')) { this.i++; b = this.stmt(); } return { k: 'if', c, a, b, line }; }
    if (this.isId('while')) { this.i++; this.expect('('); const c = this.expr(); this.expect(')'); return { k: 'while', c, body: this.stmt(), line }; }
    if (this.isId('do')) { this.i++; const body = this.stmt(); if (!this.isId('while')) this.err("expected 'while' after do body"); this.i++; this.expect('('); const c = this.expr(); this.expect(')'); this.expect(';'); return { k: 'do', c, body, line }; }
    if (this.isId('for')) {
      this.i++; this.expect('('); let init: S | undefined;
      if (this.atType()) { // range-based for: for (uint8_t p : patterns)
        const save = this.i; const ty = this.type(); if (this.p.t === 'id' && this.toks[this.i + 1].v === ':') { const name = this.ident(); this.i++; const arr = this.expr(); this.expect(')'); return { k: 'foreach', ty, name, arr, body: this.stmt(), line }; }
        this.i = save;
      }
      if (this.is(';')) this.i++; else if (this.atType()) init = this.declStmt(); else { init = { k: 'expr', e: this.expr(), line }; this.expect(';'); }
      const c = this.is(';') ? undefined : this.expr(); this.expect(';'); const step = this.is(')') ? undefined : this.expr(); this.expect(')');
      return { k: 'for', init, c, step, body: this.stmt(), line };
    }
    if (this.isId('switch')) {
      this.i++; this.expect('('); const e = this.expr(); this.expect(')'); this.expect('{'); const cases: { v: E | null; body: S[] }[] = [];
      while (!this.is('}')) {
        let v: E | null = null; if (this.isId('case')) { this.i++; v = this.ternary(); } else if (this.isId('default')) this.i++; else this.err(`expected 'case' or 'default' before '${this.p.v}'`);
        this.expect(':'); const body: S[] = []; while (!this.is('}') && !this.isId('case') && !this.isId('default')) body.push(this.stmt()); cases.push({ v, body });
      }
      this.i++; return { k: 'switch', e, cases, line };
    }
    if (this.isId('return')) { this.i++; const e = this.is(';') ? undefined : this.expr(); this.expect(';'); return { k: 'ret', e, line }; }
    if (this.isId('break')) { this.i++; this.expect(';'); return { k: 'break', line }; }
    if (this.isId('continue')) { this.i++; this.expect(';'); return { k: 'continue', line }; }
    if (this.atType() && !(this.toks[this.i + 1].v === '(' && this.p.v !== 'const')) return this.declStmt();
    const e = this.expr(); this.expect(';'); return { k: 'expr', e, line };
  }
  expr(): E { let e = this.assign(); while (this.is(',')) { const line = this.p.line; this.i++; e = { k: 'bin', op: ',', a: e, b: this.assign(), line }; } return e; }
  assign(): E {
    const a = this.ternary(); const line = this.p.line;
    if (this.p.t === 'p' && ['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='].includes(this.p.v)) {
      if (a.k !== 'id' && a.k !== 'idx') this.err('lvalue required as left operand of assignment'); const op = this.p.v; this.i++; return { k: 'assign', op, t: a, v: this.assign(), line };
    }
    return a;
  }
  ternary(): E { const c = this.bin(0); if (this.is('?')) { const line = this.p.line; this.i++; const a = this.assign(); this.expect(':'); return { k: 'cond', c, a, b: this.ternary(), line }; } return c; }
  static PREC: string[][] = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
  bin(l: number): E {
    if (l >= Parser.PREC.length) return this.unary();
    let a = this.bin(l + 1);
    while (this.p.t === 'p' && Parser.PREC[l].includes(this.p.v)) { const op = this.p.v, line = this.p.line; this.i++; a = { k: 'bin', op, a, b: this.bin(l + 1), line }; }
    return a;
  }
  unary(): E {
    const line = this.p.line;
    if (this.p.t === 'p' && ['!', '-', '+', '~'].includes(this.p.v)) { const op = this.p.v; this.i++; return { k: 'un', op, a: this.unary(), line }; }
    if (this.p.t === 'p' && (this.p.v === '++' || this.p.v === '--')) { const op = this.p.v as '++' | '--'; this.i++; return { k: 'incdec', op, pre: true, t: this.unary(), line }; }
    if (this.is('&')) { this.i++; return this.unary(); } // address-of: only used to pass function names (timerAttachInterrupt(t, &isr)); pointers are not modelled
    if (this.is('(') && this.toks[this.i + 1].t === 'id' && TYPES.has(this.toks[this.i + 1].v)) { // C cast
      const save = this.i; this.i++; const ty = this.type(); if (this.eat(')')) return { k: 'cast', ty, e: this.unary(), line }; this.i = save;
    }
    return this.postfix();
  }
  postfix(): E {
    let e = this.primary();
    for (;;) {
      const line = this.p.line;
      if (this.is('[')) { this.i++; const i = this.expr(); this.expect(']'); e = { k: 'idx', a: e, i, line }; }
      else if (this.is('++') || this.is('--')) { const op = this.p.v as '++' | '--'; this.i++; e = { k: 'incdec', op, pre: false, t: e, line }; }
      else if (this.is('.')) { this.i++; const m = this.ident(); if (e.k !== 'id') this.err('unsupported member access'); this.expect('('); const args = this.args(); e = { k: 'method', o: e.n, m, args, line }; }
      else return e;
    }
  }
  args(): E[] { const a: E[] = []; if (!this.is(')')) do a.push(this.assign()); while (this.eat(',')); this.expect(')'); return a; }
  primary(): E {
    const t = this.p; const line = t.line;
    if (t.t === 'num') { this.i++; return { k: 'num', v: Number(t.v), f: !!t.f, line }; }
    if (t.t === 'chr') { this.i++; return { k: 'chr', v: Number(t.v), line }; }
    if (t.t === 'str') { this.i++; let s = t.v; while (this.p.t === 'str') s += this.toks[this.i++].v; return { k: 'str', v: s, line }; }
    if (t.t === 'id') {
      this.i++;
      if (this.is('(')) {
        this.i++; const args = this.args();
        if (TYPES.has(t.v) && t.v !== 'String' && t.v !== 'void' && !LIBS.has(t.v)) return { k: 'cast', ty: t.v, e: args[0], line };
        return { k: 'call', n: t.v, args, line };
      }
      return { k: 'id', n: t.v, line };
    }
    if (this.eat('(')) { const e = this.expr(); this.expect(')'); return e; }
    return this.err(`expected primary-expression before '${t.v}'`);
  }
}

// ---------------------------------------------------------------- runtime
type TyInfo = { kind: 'int' | 'float' | 'bool' | 'string' | 'servo' | 'lcd' | 'char' | 'lib' | 'timer'; bits: number; signed: boolean };
type Timer = { timer: true; tickUs: number; fn: string | null; period: number; reload: boolean; next: number; on: boolean };
type Cell = { v: unknown; ty: TyInfo; arr?: boolean };
type Env = { vars: Map<string, Cell>; up?: Env };
type Flow = { f: 'break' | 'continue' | 'return'; v?: unknown } | undefined;
type Servo = { servo: true; pin: number };

export class Interp {
  now = 0; // virtual microseconds
  ops = 0; error: SketchError | null = null; done = false;
  private fns: Map<string, Fn>; private globals: S[]; private genv: Env = { vars: new Map() };
  private rng = 12345; private pwmCh = new Map<number, { pin: number; res: number }>(); private chPin = new Map<number, number>();
  private frames: Env[] = [];
  /** attachInterrupt registrations: pin → handler name + mode (1 CHANGE, 2 FALLING, 3 RISING). Polled by Simulation. */
  readonly isrs = new Map<number, { fn: string; mode: number }>();
  private host: Host; readonly board: Board;
  /** Simulated flash (Preferences). Pass the same Map to a new Interp to model a power cycle. */
  readonly nvm: Map<string, unknown>;
  /** ESP32 hardware timers created by timerBegin(); fired by runDueTimers() on the virtual clock. */
  readonly timers: Timer[] = [];
  /** Serial receive buffer (characters typed into the Serial Monitor). */
  private rx: string[] = [];
  /** I2C state of this MCU (Wire). */
  readonly wire = { began: false, slaveAddr: -1, onReceive: null as string | null, onRequest: null as string | null, txAddr: -1, txBuf: [] as number[], rxBuf: [] as number[], slaveTx: [] as number[], inRequest: false, sda: -1, scl: -1 };
  readonly mqttCb: { fn: string | null } = { fn: null };
  constructor(src: string, host: Host, board: Board = UNO, opts: InterpOptions = {}) {
    this.host = host; this.board = board; this.nvm = opts.nvm ?? new Map();
    const { toks, defines } = lex(src); const p = new Parser(toks, defines); p.program();
    this.fns = p.fns; this.globals = p.globals;
    if (!this.fns.has('setup')) throw new SketchError("undefined reference to `setup'", 1);
    if (!this.fns.has('loop')) throw new SketchError("undefined reference to `loop'", 1);
    for (const f of this.fns.values()) this.check(f.body, f);
  }
  /** Static check: every called name must exist (what the Arduino compiler reports as "not declared in this scope"). */
  private check(ss: S[], f: Fn) {
    const walkE = (e: E | undefined): void => {
      if (!e) return;
      switch (e.k) {
        case 'call': if (!this.fns.has(e.n) && !BUILTIN_FNS.has(e.n) && !EXTRA_FNS.has(e.n)) throw new SketchError(`'${e.n}' was not declared in this scope`, e.line); e.args.forEach(walkE); break;
        case 'bin': walkE(e.a); walkE(e.b); break; case 'un': walkE(e.a); break; case 'incdec': walkE(e.t); break; case 'assign': walkE(e.t); walkE(e.v); break;
        case 'cond': walkE(e.c); walkE(e.a); walkE(e.b); break; case 'method': e.args.forEach(walkE); break; case 'idx': walkE(e.a); walkE(e.i); break; case 'cast': walkE(e.e); break;
        default: break;
      }
    };
    const walkS = (s: S | undefined): void => {
      if (!s) return;
      switch (s.k) {
        case 'block': s.b.forEach(walkS); break; case 'expr': walkE(s.e); break; case 'ret': walkE(s.e); break;
        case 'decl': for (const d of s.d) { if (Array.isArray(d.init)) d.init.forEach(walkE); else walkE(d.init); } break;
        case 'if': walkE(s.c); walkS(s.a); walkS(s.b); break; case 'while': case 'do': walkE(s.c); walkS(s.body); break;
        case 'for': walkS(s.init); walkE(s.c); walkE(s.step); walkS(s.body); break; case 'foreach': walkE(s.arr); walkS(s.body); break;
        case 'switch': walkE(s.e); s.cases.forEach((c) => c.body.forEach(walkS)); break; default: break;
      }
    };
    void f; ss.forEach(walkS);
  }

  private tyInfo(ty: string): TyInfo {
    const ib = this.board.intBits;
    switch (ty) {
      case 'int': case 'short': case 'int16_t': return { kind: 'int', bits: ty === 'int' ? ib : 16, signed: true };
      case 'long': case 'int32_t': return { kind: 'int', bits: 32, signed: true };
      case 'int64_t': return { kind: 'int', bits: 53, signed: true };
      case 'u_int': case 'unsigned': return { kind: 'int', bits: ib, signed: false };
      case 'u_short': case 'uint16_t': case 'word': return { kind: 'int', bits: 16, signed: false };
      case 'u_long': case 'uint32_t': case 'size_t': return { kind: 'int', bits: 32, signed: false };
      case 'uint64_t': return { kind: 'int', bits: 53, signed: false };
      case 'byte': case 'uint8_t': case 'u_char': return { kind: 'int', bits: 8, signed: false };
      case 'int8_t': return { kind: 'int', bits: 8, signed: true };
      case 'char': return { kind: 'char', bits: 8, signed: true };
      case 'bool': case 'boolean': return { kind: 'bool', bits: 1, signed: false };
      case 'float': case 'double': return { kind: 'float', bits: 64, signed: true };
      case 'String': case 'cstr': return { kind: 'string', bits: 0, signed: false };
      case 'hw_timer_t': return { kind: 'timer', bits: 0, signed: false };
      case 'Preferences': case 'WiFiClient': case 'PubSubClient': case 'Adafruit_BMP280': case 'Adafruit_SHT31': return { kind: 'lib', bits: 0, signed: false };
      case 'Servo': return { kind: 'servo', bits: 0, signed: false };
      case 'LiquidCrystal': return { kind: 'lcd', bits: 0, signed: false };
      default: return { kind: 'int', bits: ib, signed: true };
    }
  }
  private coerce(t: TyInfo, v: unknown, line: number): unknown {
    if (t.kind === 'servo' || t.kind === 'lcd' || t.kind === 'lib' || t.kind === 'timer') return v;
    if (t.kind === 'string') return typeof v === 'string' ? v : Array.isArray(v) ? this.cstr(v) : this.fmt(Number(v), false);
    if (Array.isArray(v)) return v; // arrays decay to pointers: passed by reference
    if (typeof v === 'string') throw new SketchError('invalid conversion from String to a number', line);
    if (typeof v !== 'number') throw new SketchError('invalid operand', line);
    if (t.kind === 'float') return v;
    if (t.kind === 'bool') return v ? 1 : 0;
    let x = Number.isFinite(v) ? Math.trunc(v) : 0;
    if (t.bits >= 53) return x;
    const m = 2 ** t.bits; x = ((x % m) + m) % m; if (t.signed && x >= m / 2) x -= m; return x;
  }

  private lookup(env: Env, n: string, line: number): Cell | undefined {
    for (let e: Env | undefined = env; e; e = e.up) { const c = e.vars.get(n); if (c) return c; }
    void line; return undefined;
  }
  private isFloat(e: E, env: Env): boolean {
    switch (e.k) {
      case 'num': return e.f;
      case 'id': { const c = this.lookup(env, e.n, e.line); return !!c && c.ty.kind === 'float'; }
      case 'idx': return this.isFloat(e.a, env);
      case 'bin': return ['+', '-', '*', '/', '%'].includes(e.op) && (this.isFloat(e.a, env) || this.isFloat(e.b, env));
      case 'un': return e.op !== '!' && this.isFloat(e.a, env);
      case 'cond': return this.isFloat(e.a, env) || this.isFloat(e.b, env);
      case 'cast': return this.tyInfo(e.ty).kind === 'float';
      case 'method': return /^(readTemperature|readHumidity|readPressure|readAltitude|getFloat|getDouble|parseFloat)$/.test(e.m);
      case 'assign': return this.isFloat(e.t, env);
      case 'call': { const f = this.fns.get(e.n); if (f) return this.tyInfo(f.ret).kind === 'float';
        return ['sqrt', 'pow', 'sin', 'cos', 'tan', 'log', 'exp', 'fabs', 'atan2', 'atan', 'asin', 'acos', 'expf', 'sqrtf', 'powf', 'sinf', 'cosf', 'tanf', 'logf', 'log10', 'log10f', 'log2', 'fabsf', 'floorf', 'ceilf', 'roundf', 'truncf', 'fmod', 'fmodf', 'hypot', 'cbrt', 'atan2f'].includes(e.n) || (['abs', 'min', 'max', 'constrain', 'sq'].includes(e.n) && e.args.some((a) => this.isFloat(a, env))); }
      default: return false;
    }
  }
  private fmt(v: number, isF: boolean, digits = 2): string {
    if (!isF) return Number.isInteger(v) ? String(v) : String(Math.trunc(v));
    if (Number.isNaN(v)) return 'nan'; if (!Number.isFinite(v)) return v > 0 ? 'inf' : '-inf';
    return v.toFixed(digits);
  }

  /** NUL-terminated char array -> JS string. */
  cstr(a: unknown[]): string { let o = ''; for (const c of a) { if (c === 0) break; o += String.fromCharCode(Number(c)); } return o; }
  /** C printf formatting for the subset used in embedded labs: %d %i %u %x %X %c %s %f %e %g %% with flags - + 0 space, width, precision, and l/ll/h/z modifiers. */
  private cformat(fmt: string, args: unknown[], line: number): string {
    let ai = 0;
    return fmt.replace(/%([-+ 0#]*)(\d+)?(?:\.(\d+))?(hh|h|ll|l|z|j|t)?([diuxXcsfFeEgGp%])/g, (_m, flags: string, w: string | undefined, prec: string | undefined, len: string | undefined, conv: string) => {
      if (conv === '%') return '%';
      if (ai >= args.length) throw new SketchError(`format '%${conv}' has no matching argument`, line);
      const a = args[ai++]; const wide = len === 'll' || len === 'z' || len === 'j'; let sign = ''; let body: string; let numeric = true;
      const asInt = (v: unknown) => { let n = Math.trunc(Number(v)); if (!Number.isFinite(n)) n = 0; if (wide) return n; const m = 2 ** 32; n = ((n % m) + m) % m; return n >= m / 2 ? n - m : n; };
      switch (conv) {
        case 'd': case 'i': { const n = asInt(a); sign = n < 0 ? '-' : flags.includes('+') ? '+' : flags.includes(' ') ? ' ' : ''; body = String(Math.abs(n)); if (prec !== undefined) body = body.padStart(Number(prec), '0'); break; }
        case 'u': { let n = Math.trunc(Number(a)); if (!wide) n = ((n % 2 ** 32) + 2 ** 32) % 2 ** 32; body = String(n); break; }
        case 'x': case 'X': { let n = Math.trunc(Number(a)); if (!wide) n = ((n % 2 ** 32) + 2 ** 32) % 2 ** 32; body = n.toString(16); if (conv === 'X') body = body.toUpperCase(); if (prec !== undefined) body = body.padStart(Number(prec), '0'); break; }
        case 'c': body = String.fromCharCode(Number(a)); numeric = false; break;
        case 's': { if (typeof a === 'string') body = a; else if (Array.isArray(a)) body = this.cstr(a); else throw new SketchError("format '%s' expects a string argument", line); if (prec !== undefined) body = body.slice(0, Number(prec)); numeric = false; break; }
        case 'p': body = '0x' + Math.trunc(Number(a)).toString(16); break;
        default: { const v = Number(a); sign = v < 0 || Object.is(v, -0) ? '-' : flags.includes('+') ? '+' : flags.includes(' ') ? ' ' : ''; const av = Math.abs(v);
          if (!Number.isFinite(av)) { body = Number.isNaN(av) ? 'nan' : 'inf'; numeric = false; }
          else if (conv === 'e' || conv === 'E') { body = av.toExponential(prec === undefined ? 6 : Number(prec)).replace(/e([+-])(\d)$/, 'e$10$2'); if (conv === 'E') body = body.toUpperCase(); }
          else if (conv === 'g' || conv === 'G') body = String(Number(av.toPrecision(prec === undefined ? 6 : Math.max(1, Number(prec)))));
          else body = av.toFixed(prec === undefined ? 6 : Number(prec)); }
      }
      const total = sign + body; const width = w ? Number(w) : 0;
      if (total.length >= width) return total;
      if (flags.includes('-')) return total.padEnd(width, ' ');
      if (flags.includes('0') && numeric) return sign + body.padStart(width - sign.length, '0');
      return total.padStart(width, ' ');
    });
  }
  private bytesOf(t: TyInfo): number { return t.kind === 'float' ? 4 : t.kind === 'int' ? Math.max(1, Math.ceil(t.bits / 8)) : t.kind === 'char' || t.kind === 'bool' ? 1 : 4; }
  /** Read a global variable (tests and the host use it to observe state). */
  peek(name: string): unknown { return this.genv.vars.get(name)?.v; }
  /** Characters typed into the Serial Monitor. */
  serialIn(text: string) { for (const ch of text) this.rx.push(ch); if (this.rx.length > 4096) this.rx.splice(0, this.rx.length - 4096); }
  private gstate = new Map<string, Record<string, unknown>>();
  private libCall(kind: string, m: string, args: unknown[], self: Record<string, unknown>, line: number): unknown {
    if (!this.host.lib) throw new SketchError(`${kind}.${m}: this simulator host has no ${kind} support`, line);
    return this.host.lib(kind, m, args.map((x) => (Array.isArray(x) ? this.cstr(x) : x)), self, this);
  }
  private prefsCall(obj: { st: Record<string, unknown> }, m: string, args: unknown[], line: number): unknown {
    const ns = String(obj.st.ns ?? ''); const k = (key: unknown) => `${ns}/${String(key)}`;
    if (m === 'begin') { if (typeof args[0] !== 'string' || !args[0]) throw new SketchError('Preferences.begin: namespace must be a non-empty string', line); obj.st.ns = args[0]; return 1; }
    if (m === 'end') return 0;
    if (!ns) throw new SketchError(`Preferences.${m}: call begin("namespace") first (like the real library, nothing is read or written until then)`, line);
    if (m === 'clear') { for (const key of [...this.nvm.keys()]) if (key.startsWith(ns + '/')) this.nvm.delete(key); return 1; }
    if (m === 'remove') return this.nvm.delete(k(args[0])) ? 1 : 0;
    if (m === 'isKey') return this.nvm.has(k(args[0])) ? 1 : 0;
    if (/^put/.test(m)) { const v = Array.isArray(args[1]) ? this.cstr(args[1]) : args[1]; this.nvm.set(k(args[0]), /Bool$/.test(m) ? (v ? 1 : 0) : v); return typeof v === 'string' ? v.length : 4; }
    if (/^get/.test(m)) { const key = k(args[0]); if (this.nvm.has(key)) return this.nvm.get(key); return /String$/.test(m) ? (args[1] ?? '') : (args[1] ?? 0); }
    throw new SketchError(`'class Preferences' has no member named '${m}'`, line);
  }
  /** Arduino Wire (I2C). Master calls go to the host's bus; slave callbacks are run by the host through runIsr(). */
  private wireCall(e: Extract<E, { k: 'method' }>, a: any[]): unknown {
    const w = this.wire; const dflt = this.board.name === 'uno' ? [18, 19] : [21, 22];
    switch (e.m) {
      case 'begin': {
        if (a.length === 1) w.slaveAddr = Math.trunc(a[0]); if (a.length >= 2 && this.board.name === 'esp32') { w.sda = Math.trunc(a[0]); w.scl = Math.trunc(a[1]); }
        if (w.sda < 0) { w.sda = dflt[0]; w.scl = dflt[1]; }
        w.began = true; this.host.pinMode(w.sda, 'pullup'); this.host.pinMode(w.scl, 'pullup'); return 1; // AVR and ESP32 Wire.begin() enable the weak internal pull-ups
      }
      case 'end': case 'setClock': case 'setTimeOut': case 'setBufferSize': return 0;
      case 'beginTransmission': w.txAddr = Math.trunc(a[0]); w.txBuf = []; return 0;
      case 'write': { const v = a[0]; if (typeof v === 'string') { for (const ch of v) (w.inRequest ? w.slaveTx : w.txBuf).push(ch.charCodeAt(0)); return v.length; } (w.inRequest ? w.slaveTx : w.txBuf).push(Math.trunc(v) & 255); return 1; }
      case 'endTransmission': {
        if (!w.began) throw new SketchError('Wire.endTransmission() before Wire.begin()', e.line);
        this.now += (w.txBuf.length + 1) * 90; this.ops++; // 100 kHz bus: ~90 us per byte incl. ACK
        return this.host.i2c ? this.host.i2c.write(this, w.txAddr, w.txBuf) : 2;
      }
      case 'requestFrom': { if (!w.began) throw new SketchError('Wire.requestFrom() before Wire.begin()', e.line); const n = Math.trunc(a[1]); this.now += (n + 1) * 90; w.rxBuf = this.host.i2c ? this.host.i2c.read(this, Math.trunc(a[0]), n) : []; return w.rxBuf.length; }
      case 'available': return w.rxBuf.length;
      case 'read': return w.rxBuf.length ? w.rxBuf.shift()! : -1;
      case 'peek': return w.rxBuf.length ? w.rxBuf[0] : -1;
    }
    throw new SketchError(`'class TwoWire' has no member named '${e.m}'`, e.line);
  }
  /** Slave side (called by the host when a master addresses this MCU). */
  i2cReceive(bytes: number[], atUs: number) { if (this.wire.slaveAddr < 0 || !this.wire.onReceive) return; this.wire.rxBuf = [...bytes]; this.runIsr(this.wire.onReceive, [bytes.length], atUs); }
  i2cRequest(n: number, atUs: number): number[] { const w = this.wire; if (w.slaveAddr < 0) return []; w.slaveTx = []; if (w.onRequest) { w.inRequest = true; this.runIsr(w.onRequest, [], atUs); w.inRequest = false; } return w.slaveTx.slice(0, n); }

  private tick(cost = 1) { this.now += cost; this.ops++; }
  private *ev(e: E, env: Env): Generator<void, any, void> {
    switch (e.k) {
      case 'num': case 'chr': return e.v;
      case 'str': return e.v; case 'val': return e.v;
      case 'id': {
        const c = this.lookup(env, e.n, e.line); if (c) return c.v;
        if (e.n === 'LED_BUILTIN') return this.board.ledBuiltin;
        if (/^A[0-7]$/.test(e.n)) { const i = Number(e.n.slice(1)); if (i < this.board.analogPins.length) return this.board.analogPins[i]; }
        if (Object.hasOwn(CONSTS, e.n)) return CONSTS[e.n];
        throw new SketchError(`'${e.n}' was not declared in this scope`, e.line);
      }
      case 'bin': {
        if (e.op === '&&') { const a = yield* this.ev(e.a, env); if (!a) return 0; return (yield* this.ev(e.b, env)) ? 1 : 0; }
        if (e.op === '||') { const a = yield* this.ev(e.a, env); if (a) return 1; return (yield* this.ev(e.b, env)) ? 1 : 0; }
        if (e.op === ',') { yield* this.ev(e.a, env); return yield* this.ev(e.b, env); }
        const a = yield* this.ev(e.a, env), b = yield* this.ev(e.b, env);
        if (typeof a === 'string' || typeof b === 'string') {
          if (e.op === '+') return String(typeof a === 'string' ? a : this.fmt(a, this.isFloat(e.a, env))) + String(typeof b === 'string' ? b : this.fmt(b, this.isFloat(e.b, env)));
          if (e.op === '==') return a === b ? 1 : 0; if (e.op === '!=') return a !== b ? 1 : 0;
          throw new SketchError(`invalid operands to binary ${e.op}`, e.line);
        }
        const fl = this.isFloat(e.a, env) || this.isFloat(e.b, env);
        switch (e.op) {
          case '+': return a + b; case '-': return a - b; case '*': return a * b;
          case '/': if (!fl && b === 0) throw new SketchError('integer division by zero', e.line); return fl ? a / b : Math.trunc(a / b);
          case '%': if (b === 0) throw new SketchError('integer modulo by zero', e.line); return a % b;
          case '<': return a < b ? 1 : 0; case '>': return a > b ? 1 : 0; case '<=': return a <= b ? 1 : 0; case '>=': return a >= b ? 1 : 0;
          case '==': return a === b ? 1 : 0; case '!=': return a !== b ? 1 : 0;
          case '&': return Number(BigInt.asIntN(64, BigInt(Math.trunc(a)) & BigInt(Math.trunc(b)))); case '|': return Number(BigInt.asIntN(64, BigInt(Math.trunc(a)) | BigInt(Math.trunc(b))));
          case '^': return Number(BigInt.asIntN(64, BigInt(Math.trunc(a)) ^ BigInt(Math.trunc(b))));
          case '<<': return Number(BigInt.asIntN(64, BigInt(Math.trunc(a)) << BigInt(Math.trunc(b)))); case '>>': return Number(BigInt.asIntN(64, BigInt(Math.trunc(a)) >> BigInt(Math.trunc(b))));
        }
        throw new SketchError(`unsupported operator ${e.op}`, e.line);
      }
      case 'un': { const a = yield* this.ev(e.a, env); if (e.op === '!') return a ? 0 : 1; if (e.op === '-') return -a; if (e.op === '~') return ~Math.trunc(a); return a; }
      case 'cond': return (yield* this.ev(e.c, env)) ? yield* this.ev(e.a, env) : yield* this.ev(e.b, env);
      case 'cast': { const v = yield* this.ev(e.e, env); return this.coerce(this.tyInfo(e.ty), v, e.line); }
      case 'idx': {
        const arr = yield* this.ev(e.a, env); const i = yield* this.ev(e.i, env);
        if (!Array.isArray(arr)) throw new SketchError('subscripted value is neither array nor pointer', e.line);
        if (!Number.isInteger(i) || i < 0 || i >= arr.length) throw new SketchError(`array index ${i} out of bounds (size ${arr.length})`, e.line);
        return arr[i];
      }
      case 'incdec': case 'assign': return yield* this.store(e, env);
      case 'method': return yield* this.method(e, env);
      case 'call': return yield* this.callFn(e, env);
    }
  }
  private *store(e: Extract<E, { k: 'incdec' | 'assign' }>, env: Env): Generator<void, any, void> {
    const t = e.t; let cell: Cell | undefined; let get: () => unknown; let set: (v: unknown) => void; let elemTy: TyInfo;
    if (t.k === 'id') { cell = this.lookup(env, t.n, t.line); if (!cell) throw new SketchError(`'${t.n}' was not declared in this scope`, t.line); const c = cell; get = () => c.v; set = (v) => { c.v = v; }; elemTy = c.ty; }
    else if (t.k === 'idx') {
      const arr = yield* this.ev(t.a, env); const i = yield* this.ev(t.i, env); const base = t.a.k === 'id' ? this.lookup(env, t.a.n, t.line) : undefined;
      if (!Array.isArray(arr) || !Number.isInteger(i) || i < 0 || i >= arr.length) throw new SketchError(`array index ${i} out of bounds`, t.line);
      get = () => arr[i]; set = (v) => { arr[i] = v; }; elemTy = base?.ty ?? this.tyInfo('int');
    } else throw new SketchError('lvalue required', e.line);
    if (e.k === 'incdec') { const old = get() as number; const nv = this.coerce(elemTy, old + (e.op === '++' ? 1 : -1), e.line); set(nv); return e.pre ? nv : old; }
    let rhs = yield* this.ev(e.v, env);
    if (e.op !== '=') {
      const cur = get(); const op = e.op.slice(0, -1);
      if (typeof cur === 'string') { if (op !== '+') throw new SketchError('invalid compound assignment on String', e.line); const isCh = e.v.k === 'chr' || (e.v.k === 'cast' && this.tyInfo(e.v.ty).kind === 'char') || (e.v.k === 'id' && this.lookup(env, e.v.n, e.v.line)?.ty.kind === 'char');
        rhs = cur + (typeof rhs === 'string' ? rhs : isCh ? String.fromCharCode(rhs) : this.fmt(rhs, this.isFloat(e.v, env))); }
      else {
        const fl = elemTy.kind === 'float' || this.isFloat(e.v, env); const a = cur as number, b = rhs as number;
        switch (op) {
          case '+': rhs = a + b; break; case '-': rhs = a - b; break; case '*': rhs = a * b; break;
          case '/': if (!fl && b === 0) throw new SketchError('integer division by zero', e.line); rhs = fl ? a / b : Math.trunc(a / b); break;
          case '%': rhs = a % b; break; case '&': rhs = Number(BigInt(a) & BigInt(Math.trunc(b))); break; case '|': rhs = Number(BigInt(a) | BigInt(Math.trunc(b))); break;
          case '^': rhs = Number(BigInt(a) ^ BigInt(Math.trunc(b))); break; case '<<': rhs = a * 2 ** b; break; case '>>': rhs = Math.floor(a / 2 ** b); break;
        }
      }
    }
    const nv = this.coerce(elemTy, rhs, e.line); set(nv); return nv;
  }
  private *method(e: Extract<E, { k: 'method' }>, env: Env): Generator<void, any, void> {
    this.tick(3);
    const h0 = e.args[0]; // callbacks are passed by function NAME
    if ((e.m === 'onReceive' || e.m === 'onRequest' || e.m === 'setCallback') && h0?.k === 'id' && this.fns.has(h0.n)) {
      if (e.o === 'Wire') { if (e.m === 'onReceive') this.wire.onReceive = h0.n; else this.wire.onRequest = h0.n; } else this.mqttCb.fn = h0.n;
      return 0;
    }
    const args: any[] = []; for (const a of e.args) args.push(yield* this.ev(a, env));
    if (e.o === 'Wire') return this.wireCall(e, args);
    if (e.o === 'WiFi') { let st = this.gstate.get('WiFi'); if (!st) { st = {}; this.gstate.set('WiFi', st); } return this.libCall('wifi', e.m, args, st, e.line); }
    if (e.o === 'Serial') {
      switch (e.m) {
        case 'begin': case 'flush': case 'end': return 0;
        case 'available': return this.rx.length;
        case 'read': return this.rx.length ? this.rx.shift()!.charCodeAt(0) : -1; case 'peek': return this.rx.length ? this.rx[0].charCodeAt(0) : -1;
        case 'setTimeout': return 0;
        case 'printf': { this.tick(80); if (typeof args[0] !== 'string') throw new SketchError('Serial.printf: first argument must be a format string', e.line); const out = this.cformat(args[0], args.slice(1), e.line); this.host.print(out); return out.length; }
        case 'parseInt': case 'parseFloat': {
          const isF = e.m === 'parseFloat'; let num = ''; let dot = false;
          for (let guard = 0; guard < 100000; guard++) {
            if (!this.rx.length) { this.now += 1_000_000; this.ops++; yield; if (!this.rx.length) break; } // Serial.setTimeout default: 1000 ms
            const c = this.rx[0];
            if (/[0-9]/.test(c) || (c === '-' && !num) || (isF && c === '.' && !dot)) { if (c === '.') dot = true; num += c; this.rx.shift(); }
            else if (num) break; else this.rx.shift();
          }
          const v = isF ? parseFloat(num) : parseInt(num, 10); return Number.isFinite(v) ? v : 0;
        }
        case 'readStringUntil': case 'readString': {
          const term = e.m === 'readStringUntil' ? String.fromCharCode(Number(args[0])) : ''; let out = '';
          for (let guard = 0; guard < 100000; guard++) {
            if (!this.rx.length) { if (e.m === 'readString') break; this.now += 1_000_000; this.ops++; yield; if (!this.rx.length) break; }
            const c = this.rx.shift()!; if (term && c === term) break; out += c;
          }
          return out;
        }
        case 'print': case 'println': case 'write': {
          this.tick(60); const a0 = e.args[0]; let s = '';
          if (a0) {
            const v = args[0];
            if (typeof v === 'string') s = v;
            else if (Array.isArray(v)) s = this.cstr(v);
            else if (e.m === 'write') s = String.fromCharCode(v);
            else if (a0.k === 'chr' || (a0.k === 'id' && this.lookup(env, a0.n, a0.line)?.ty.kind === 'char')) s = String.fromCharCode(v);
            else if (args.length > 1 && [2, 8, 16].includes(args[1])) s = Math.trunc(v).toString(args[1]).toUpperCase();
            else s = this.fmt(v, this.isFloat(a0, env), args.length > 1 ? args[1] : 2);
          }
          this.host.print(e.m === 'println' ? s + '\r\n' : s); return s.length;
        }
      }
      throw new SketchError(`'class HardwareSerial' has no member named '${e.m}'`, e.line);
    }
    const cell = this.lookup(env, e.o, e.line);
    if (cell && cell.ty.kind === 'servo') {
      const sv = cell.v as Servo;
      switch (e.m) {
        case 'attach': sv.pin = args[0]; return 1;
        case 'detach': sv.pin = -1; return 0;
        case 'write': if (sv.pin >= 0) this.host.servo(sv.pin, Math.max(0, Math.min(180, args[0]))); return 0;
        case 'writeMicroseconds': if (sv.pin >= 0) this.host.servo(sv.pin, Math.max(0, Math.min(180, ((args[0] - 544) / (2400 - 544)) * 180))); return 0;
        case 'read': return 0; case 'attached': return sv.pin >= 0 ? 1 : 0;
      }
      throw new SketchError(`'class Servo' has no member named '${e.m}'`, e.line);
    }
    if (cell && cell.ty.kind === 'lcd') {
      const pins = (cell.v as { pins: number[] }).pins; const op = (o: LcdOp) => this.host.lcd?.(pins, o); this.tick(40);
      switch (e.m) {
        case 'begin': op({ k: 'begin', cols: args[0], rows: args[1] }); return 0;
        case 'clear': case 'home': op({ k: 'clear' }); return 0;
        case 'setCursor': op({ k: 'cursor', col: args[0], row: args[1] }); return 0;
        case 'print': case 'write': { const a0 = e.args[0]; const v = args[0]; op({ k: 'print', text: typeof v === 'string' ? v : e.m === 'write' || a0?.k === 'chr' ? String.fromCharCode(v) : this.fmt(v, a0 ? this.isFloat(a0, env) : false, args.length > 1 ? args[1] : 2) }); return 0; }
        case 'display': case 'noDisplay': case 'cursor': case 'noCursor': case 'blink': case 'noBlink': case 'backlight': return 0;
      }
      throw new SketchError(`'class LiquidCrystal' has no member named '${e.m}'`, e.line);
    }
    if (cell && cell.ty.kind === 'lib') {
      const obj = cell.v as { lib: string; args: unknown[]; st: Record<string, unknown> };
      if (obj.lib === 'Preferences') return this.prefsCall(obj, e.m, args, e.line);
      return this.libCall(obj.lib, e.m, args, obj as unknown as Record<string, unknown>, e.line);
    }
    if (cell && cell.ty.kind === 'string') {
      const sv = cell.v as string;
      switch (e.m) {
        case 'length': return sv.length; case 'toInt': return parseInt(sv, 10) || 0; case 'toFloat': return parseFloat(sv) || 0; case 'isEmpty': return sv.length === 0 ? 1 : 0;
        case 'trim': cell.v = sv.trim(); return 0; case 'toUpperCase': cell.v = sv.toUpperCase(); return 0; case 'toLowerCase': cell.v = sv.toLowerCase(); return 0;
        case 'equals': return sv === String(args[0]) ? 1 : 0; case 'startsWith': return sv.startsWith(String(args[0])) ? 1 : 0; case 'endsWith': return sv.endsWith(String(args[0])) ? 1 : 0;
        case 'indexOf': return typeof args[0] === 'number' ? sv.indexOf(String.fromCharCode(args[0])) : sv.indexOf(String(args[0])); case 'charAt': return sv.charCodeAt(Math.trunc(args[0])) || 0;
        case 'substring': return sv.substring(Math.trunc(args[0]), args.length > 1 ? Math.trunc(args[1]) : undefined);
      }
      throw new SketchError(`'class String' has no member named '${e.m}'`, e.line);
    }
    throw new SketchError(`'${e.o}' was not declared in this scope`, e.line);
  }
  private *callFn(e: Extract<E, { k: 'call' }>, env: Env): Generator<void, any, void> {
    if (e.n === 'attachInterrupt') { // the handler is a function NAME, not a value
      const h = e.args[1]; if (e.args.length !== 3 || h?.k !== 'id' || !this.fns.has(h.n)) throw new SketchError('attachInterrupt(pin, handler, mode): handler must be the name of a void function', e.line);
      const pin = yield* this.ev(e.args[0], env); const mode = yield* this.ev(e.args[2], env); this.isrs.set(Math.trunc(pin), { fn: h.n, mode }); return 0;
    }
    if (e.n === 'timerAttachInterrupt') { // handler is a function NAME
      const t = yield* this.ev(e.args[0], env); const h = e.args[1]; if (!t || typeof t !== 'object' || !('timer' in t)) throw new SketchError('timerAttachInterrupt: first argument must be a timer from timerBegin()', e.line);
      if (h?.k !== 'id' || !this.fns.has(h.n)) throw new SketchError('timerAttachInterrupt(timer, handler): handler must be the name of a void function', e.line);
      (t as Timer).fn = h.n; return 0;
    }
    if (e.n === 'sizeof') { const a0 = e.args[0]; const c = a0?.k === 'id' ? this.lookup(env, a0.n, a0.line) : undefined; if (c) return c.arr ? (c.v as unknown[]).length * this.bytesOf(c.ty) : this.bytesOf(c.ty); }
    const args: any[] = []; for (const a of e.args) args.push(yield* this.ev(a, env));
    if (LIBS.has(e.n) && !this.fns.has(e.n)) return { lib: e.n, args, st: {} };
    const f = this.fns.get(e.n);
    if (f) {
      if (args.length !== f.params.length) throw new SketchError(`too ${args.length < f.params.length ? 'few' : 'many'} arguments to function '${e.n}'`, e.line);
      if (this.frames.length > 200) throw new SketchError('stack overflow (recursion too deep)', e.line);
      const fe: Env = { vars: new Map(), up: this.genv }; f.params.forEach((p, i) => fe.vars.set(p.name, { v: this.coerce(this.tyInfo(p.ty), args[i], e.line), ty: this.tyInfo(p.ty) }));
      this.frames.push(fe); this.tick(4);
      try { const r = yield* this.execBlock(f.body, fe); return r?.f === 'return' ? r.v : 0; } finally { this.frames.pop(); }
    }
    const b = this.board; const A = args; const pin = (v: number) => Math.trunc(v);
    switch (e.n) {
      case 'pinMode': this.tick(4); this.host.pinMode(pin(A[0]), A[1] === 2 || A[1] === 3 ? 'pullup' : A[1] === 1 ? 'out' : 'in'); return 0;
      case 'digitalWrite': this.tick(5); this.host.digitalWrite(pin(A[0]), A[1] ? 1 : 0); return 0;
      case 'digitalRead': this.tick(5); return this.host.digitalRead(pin(A[0]));
      case 'analogRead': this.tick(b.name === 'uno' ? 112 : 20); return this.host.analogRead(pin(A[0]));
      case 'analogWrite': this.tick(5); this.host.analogWrite(pin(A[0]), Math.max(0, Math.min(255, A[1]))); return 0;
      case 'analogReadResolution': case 'analogWriteResolution': case 'analogReference': case 'noInterrupts': case 'interrupts': return 0;
      case 'ledcSetup': this.pwmCh.set(A[0], { pin: -1, res: A[2] }); return A[1];
      case 'ledcAttachPin': { const ch = this.pwmCh.get(A[1]) ?? { pin: -1, res: 8 }; ch.pin = A[0]; this.pwmCh.set(A[1], ch); this.chPin.set(A[0], A[1]); this.host.pinMode(A[0], 'out'); return 0; }
      case 'ledcDetachPin': return 0;
      case 'ledcWrite': { const ch = this.pwmCh.get(A[0]); if (!ch || ch.pin < 0) throw new SketchError(`ledcWrite: channel ${A[0]} was not attached to a pin (call ledcSetup and ledcAttachPin first)`, e.line);
        this.tick(5); this.host.analogWrite(ch.pin, Math.max(0, Math.min(1, A[1] / (2 ** ch.res - 1))) * 255); return 0; }
      case 'delay': this.now += Math.max(0, A[0]) * 1000; this.ops++; yield; return 0;
      case 'delayMicroseconds': this.now += Math.max(0, A[0]); this.ops++; yield; return 0;
      case 'yield': yield; return 0;
      case 'millis': return Math.floor(this.now / 1000) >>> 0;
      case 'micros': return Math.floor(this.now) >>> 0;
      case 'tone': this.tick(5); this.host.tone(pin(A[0]), A[1]); if (A[2] > 0) { /* duration: handled by caller delay in typical sketches */ } return 0;
      case 'noTone': this.tick(5); this.host.noTone(pin(A[0])); return 0;
      case 'abs': case 'fabs': return Math.abs(A[0]); case 'sq': return A[0] * A[0];
      case 'min': return Math.min(A[0], A[1]); case 'max': return Math.max(A[0], A[1]);
      case 'constrain': return Math.min(Math.max(A[0], A[1]), A[2]);
      case 'map': { const d = A[2] - A[1]; if (d === 0) return A[3]; return Math.trunc(((A[0] - A[1]) * (A[4] - A[3])) / d + A[3]); }
      case 'pow': return Math.pow(A[0], A[1]); case 'sqrt': return Math.sqrt(A[0]); case 'sin': return Math.sin(A[0]); case 'cos': return Math.cos(A[0]); case 'tan': return Math.tan(A[0]);
      case 'atan': return Math.atan(A[0]); case 'atan2': return Math.atan2(A[0], A[1]); case 'asin': return Math.asin(A[0]); case 'acos': return Math.acos(A[0]);
      case 'floor': return Math.floor(A[0]); case 'ceil': return Math.ceil(A[0]); case 'round': return A[0] < 0 ? -Math.round(-A[0]) : Math.round(A[0]); case 'log': return Math.log(A[0]); case 'exp': return Math.exp(A[0]);
      case 'isnan': return Number.isNaN(A[0]) ? 1 : 0;
      case 'randomSeed': this.rng = (Math.trunc(A[0]) >>> 0) || 1; return 0;
      case 'random': { this.rng = (Math.imul(this.rng, 1103515245) + 12345) >>> 0; const r = (this.rng >>> 8) / 2 ** 24; const [lo, hi] = A.length === 1 ? [0, A[0]] : [A[0], A[1]]; return hi <= lo ? lo : lo + Math.floor(r * (hi - lo)); }
      case 'bitRead': return (Math.trunc(A[0]) >> A[1]) & 1; case 'lowByte': return Math.trunc(A[0]) & 255; case 'highByte': return (Math.trunc(A[0]) >> 8) & 255;
      case 'bitSet': return Math.trunc(A[0]) | (1 << A[1]); case 'bitClear': return Math.trunc(A[0]) & ~(1 << A[1]); case 'bitWrite': return A[2] ? Math.trunc(A[0]) | (1 << A[1]) : Math.trunc(A[0]) & ~(1 << A[1]);
      case 'detachInterrupt': this.isrs.delete(Math.trunc(A[0])); return 0;
      case 'snprintf': case 'sprintf': {
        const sp = e.n === 'sprintf'; const buf = A[0]; if (!Array.isArray(buf)) throw new SketchError(`${e.n}: first argument must be a char array`, e.line);
        const fi = sp ? 1 : 2; if (typeof A[fi] !== 'string') throw new SketchError(`${e.n}: format must be a string`, e.line);
        const out = this.cformat(A[fi], A.slice(fi + 1), e.line); const cap = sp ? buf.length : Math.min(buf.length, Math.trunc(A[1])); this.tick(60);
        if (sp && out.length >= buf.length) throw new SketchError(`sprintf wrote ${out.length + 1} bytes into a ${buf.length}-byte array (buffer overflow)`, e.line);
        for (let i = 0; i < cap - 1 && i < out.length; i++) buf[i] = out.charCodeAt(i); if (cap > 0) buf[Math.min(out.length, cap - 1)] = 0; return out.length;
      }
      case 'strlen': return typeof A[0] === 'string' ? A[0].length : Array.isArray(A[0]) ? this.cstr(A[0]).length : 0;
      case 'strcmp': { const x = Array.isArray(A[0]) ? this.cstr(A[0]) : String(A[0]); const y = Array.isArray(A[1]) ? this.cstr(A[1]) : String(A[1]); return x < y ? -1 : x > y ? 1 : 0; }
      case 'strncmp': { const n = Math.trunc(A[2]); const x = (Array.isArray(A[0]) ? this.cstr(A[0]) : String(A[0])).slice(0, n); const y = (Array.isArray(A[1]) ? this.cstr(A[1]) : String(A[1])).slice(0, n); return x < y ? -1 : x > y ? 1 : 0; }
      case 'powf': return Math.pow(A[0], A[1]); case 'fmod': case 'fmodf': return A[0] % A[1]; case 'hypot': return Math.hypot(A[0], A[1]); case 'atan2f': return Math.atan2(A[0], A[1]);
      case 'isinf': return Number.isFinite(A[0]) || Number.isNaN(A[0]) ? 0 : 1; case 'esp_random': this.rng = (Math.imul(this.rng, 1103515245) + 12345) >>> 0; return this.rng;
      case 'timerBegin': { const t: Timer = { timer: true, tickUs: A.length >= 3 ? A[1] / 80 : 1e6 / Math.max(1, A[0]), fn: null, period: 0, reload: false, next: 0, on: false }; this.timers.push(t); return t; }
      case 'timerAlarm': { const t = A[0] as Timer; t.period = A[1] * t.tickUs; t.reload = !!A[2]; t.next = this.now + t.period; t.on = t.period > 0; return 0; }
      case 'timerAlarmWrite': { const t = A[0] as Timer; t.period = A[1] * t.tickUs; t.reload = !!A[2]; return 0; }
      case 'timerAlarmEnable': case 'timerStart': { const t = A[0] as Timer; if (t.period > 0) { if (!t.on) t.next = this.now + t.period; t.on = true; } return 0; }
      case 'timerAlarmDisable': case 'timerStop': case 'timerEnd': case 'timerDetachInterrupt': { const t = A[0] as Timer; if (t && typeof t === 'object') { t.on = false; if (e.n === 'timerDetachInterrupt') t.fn = null; } return 0; }
      case 'timerRead': return Math.floor(this.now / (A[0] as Timer).tickUs); case 'timerWrite': return 0;
      case 'digitalPinToInterrupt': return A[0]; case 'sizeof': return 2;
      case 'String': return typeof A[0] === 'string' ? A[0] : this.fmt(A[0], e.args[0] ? this.isFloat(e.args[0], env) : false);
    }
    { const m1 = Object.hasOwn(MATH1, e.n) ? MATH1[e.n] : undefined; if (m1) return m1(A[0]); }
    throw new SketchError(`'${e.n}' was not declared in this scope`, e.line);
  }

  private *execBlock(ss: S[], parent: Env): Generator<void, Flow, void> {
    const env: Env = { vars: new Map(), up: parent };
    for (const s of ss) { const r = yield* this.exec(s, env); if (r) return r; }
    return undefined;
  }
  private *declare(d: Decl, env: Env): Generator<void, void, void> {
    const ty = this.tyInfo(d.ty);
    if (d.size !== undefined) {
      let n: number; if (d.size === 'auto') n = Array.isArray(d.init) ? d.init.length : 0; else n = yield* this.ev(d.size, env);
      if (!Number.isInteger(n) || n < 0 || n > 100000) throw new SketchError(`invalid array size ${n}`, d.line);
      const dflt = ty.kind === 'string' ? '' : 0; const arr: unknown[] = new Array(n).fill(dflt);
      if (d.init && !Array.isArray(d.init) && ty.kind === 'char') { const sv = yield* this.ev(d.init, env); if (typeof sv === 'string') { if (sv.length >= n) throw new SketchError('initializer-string for char array is too long', d.line); for (let i = 0; i < sv.length; i++) arr[i] = sv.charCodeAt(i); } }
      if (Array.isArray(d.init)) { if (d.init.length > n) throw new SketchError('too many initializers for array', d.line); for (let i = 0; i < d.init.length; i++) arr[i] = this.coerce(ty, yield* this.ev(d.init[i], env), d.line); }
      env.vars.set(d.name, { v: arr, ty, arr: true }); return;
    }
    if (ty.kind === 'lib') {
      const cargs: unknown[] = []; for (const a of d.ctor ?? []) cargs.push(yield* this.ev(a, env));
      let v: unknown = { lib: d.ty, args: cargs, st: {} };
      if (d.init && !d.ctor && !Array.isArray(d.init)) { const iv = yield* this.ev(d.init, env); if (iv && typeof iv === 'object' && 'lib' in iv) v = iv; }
      env.vars.set(d.name, { v, ty }); return;
    }
    if (ty.kind === 'lcd') {
      const pins: number[] = []; for (const a of d.ctor ?? []) pins.push(Math.trunc(yield* this.ev(a, env)));
      if (pins.length !== 6) throw new SketchError('LiquidCrystal needs 6 pins: LiquidCrystal lcd(rs, en, d4, d5, d6, d7)', d.line);
      env.vars.set(d.name, { v: { lcd: true, pins }, ty }); return;
    }
    let v: unknown = ty.kind === 'servo' ? { servo: true, pin: -1 } : ty.kind === 'string' ? '' : 0;
    if (d.init && !Array.isArray(d.init)) v = this.coerce(ty, yield* this.ev(d.init, env), d.line);
    env.vars.set(d.name, { v, ty });
  }
  private *exec(s: S, env: Env): Generator<void, Flow, void> {
    this.tick(1); if ((this.ops & 127) === 0) yield;
    switch (s.k) {
      case 'block': return yield* this.execBlock(s.b, env);
      case 'decl': for (const d of s.d) yield* this.declare(d, env); return undefined;
      case 'expr': yield* this.ev(s.e, env); return undefined;
      case 'if': { const c = yield* this.ev(s.c, env); if (c) return yield* this.exec(s.a, env); if (s.b) return yield* this.exec(s.b, env); return undefined; }
      case 'while': while (yield* this.ev(s.c, env)) { this.tick(1); if ((this.ops & 127) === 0) yield; const r = yield* this.exec(s.body, env); if (r?.f === 'break') break; if (r?.f === 'return') return r; } return undefined;
      case 'do': do { const r = yield* this.exec(s.body, env); if (r?.f === 'break') break; if (r?.f === 'return') return r; this.tick(1); if ((this.ops & 127) === 0) yield; } while (yield* this.ev(s.c, env)); return undefined;
      case 'for': {
        const fe: Env = { vars: new Map(), up: env }; if (s.init) yield* this.exec(s.init, fe);
        while (s.c ? yield* this.ev(s.c, fe) : true) {
          this.tick(1); if ((this.ops & 127) === 0) yield;
          const r = yield* this.exec(s.body, fe); if (r?.f === 'break') break; if (r?.f === 'return') return r;
          if (s.step) yield* this.ev(s.step, fe);
        }
        return undefined;
      }
      case 'foreach': {
        const arr = yield* this.ev(s.arr, env); if (!Array.isArray(arr)) throw new SketchError('range-based for needs an array', s.line); const ty = this.tyInfo(s.ty);
        for (const item of [...arr]) { const fe: Env = { vars: new Map([[s.name, { v: this.coerce(ty, item, s.line), ty }]]), up: env }; this.tick(1); if ((this.ops & 127) === 0) yield; const r = yield* this.exec(s.body, fe); if (r?.f === 'break') break; if (r?.f === 'return') return r; }
        return undefined;
      }
      case 'switch': {
        const v = yield* this.ev(s.e, env); let hit = -1;
        for (let i = 0; i < s.cases.length && hit < 0; i++) { const c = s.cases[i]; if (c.v && (yield* this.ev(c.v, env)) === v) hit = i; }
        if (hit < 0) hit = s.cases.findIndex((c) => c.v === null);
        if (hit < 0) return undefined; const se: Env = { vars: new Map(), up: env };
        for (let i = hit; i < s.cases.length; i++) for (const st of s.cases[i].body) { const r = yield* this.exec(st, se); if (r?.f === 'break') return undefined; if (r) return r; }
        return undefined;
      }
      case 'ret': return { f: 'return', v: s.e ? yield* this.ev(s.e, env) : 0 };
      case 'break': return { f: 'break' }; case 'continue': return { f: 'continue' };
    }
  }

  /** Run an interrupt handler to completion between two main-program steps (delays inside it are ignored, as on real hardware). */
  runIsr(name: string, args: unknown[] = [], atUs?: number): void {
    const g = this.callFn({ k: 'call', n: name, args: args.map((v) => ({ k: 'val' as const, v, line: 0 })), line: 0 }, this.genv); const t0 = this.now; if (atUs !== undefined) this.now = atUs;
    try { for (let i = 0; i < 100000; i++) if (g.next().done) break; } catch (err) { this.error = err instanceof SketchError ? err : new SketchError(String((err as Error).message), 0); this.done = true; }
    this.now = atUs !== undefined ? Math.max(t0, atUs) : t0 + 4; // interrupt entry/exit overhead only; the handler's own cost is not charged to the main program's delay
  }
  /** Fire every hardware-timer alarm that is due by `limitUs` and before the main program's next statement. Handlers run at their exact alarm time. */
  runDueTimers(limitUs = Infinity): void {
    for (const t of this.timers) {
      for (let g = 0; t.on && t.fn && t.next <= limitUs && t.next <= this.now && g < 100000 && !this.done; g++) {
        const due = t.next; if (t.reload) t.next += Math.max(1, t.period); else t.on = false; this.runIsr(t.fn, [], due);
      }
    }
  }

  /** Main program generator: global initialisers, setup(), then loop() forever. Yields at delays and every 128 statements. */
  *run(): Generator<void, void, void> {
    try {
      for (const g of this.globals) yield* this.exec(g, this.genv);
      yield* this.callFn({ k: 'call', n: 'setup', args: [], line: 0 }, this.genv);
      for (;;) { yield* this.callFn({ k: 'call', n: 'loop', args: [], line: 0 }, this.genv); this.tick(2); yield; }
    } catch (err) { this.error = err instanceof SketchError ? err : new SketchError(String((err as Error).message), 0); this.done = true; }
  }
}

/** Compile-check only: returns the first error or null. */
export function checkSketch(src: string, board: Board = UNO): SketchError | null {
  try { const noop = () => undefined; new Interp(src, { pinMode: noop, digitalWrite: noop, digitalRead: () => 0, analogRead: () => 0, analogWrite: noop, tone: noop, noTone: noop, servo: noop, print: noop }, board); return null; }
  catch (e) { return e instanceof SketchError ? e : new SketchError(String((e as Error).message), 0); }
}
