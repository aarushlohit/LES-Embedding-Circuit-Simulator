// Minimal VCD parser -> LES telemetry. Handles scalars and binary vectors; x/z -> quality 'missing'.
import type { Sample } from '../../packages/protocol/index.ts';

const UNIT_FS: Record<string, bigint> = { s: 10n ** 15n, ms: 10n ** 12n, us: 10n ** 9n, ns: 10n ** 6n, ps: 1000n, fs: 1n };
export type VcdVar = { id: string; name: string; range?: string; width: number; scope: string };
export type Change = { tFs: bigint; id: string; bits: string };
export type Vcd = { timescaleFs: bigint; vars: VcdVar[]; changes: Change[] };

export const MAX_VCD_BYTES = 50_000_000;

export function parseVcd(text: string): Vcd {
  if (text.length > MAX_VCD_BYTES) throw new Error('VCD too large');
  const tok = text.split(/\s+/).filter(Boolean);
  let i = 0, timescaleFs = 0n, t = 0n; const scope: string[] = []; const vars: VcdVar[] = []; const changes: Change[] = [];
  const until = () => { const out: string[] = []; while (i < tok.length && tok[i] !== '$end') out.push(tok[i++]); i++; return out; };
  while (i < tok.length) {
    const w = tok[i++];
    if (w === '$timescale') {
      const m = /^(1|10|100)\s*(s|ms|us|ns|ps|fs)$/.exec(until().join(''));
      if (!m) throw new Error('bad $timescale'); timescaleFs = BigInt(m[1]) * UNIT_FS[m[2]];
    } else if (w === '$scope') { scope.push(until()[1]); }
    else if (w === '$upscope') { scope.pop(); until(); }
    else if (w === '$var') {
      const v = until(); const width = Number(v[1]);
      if (!Number.isInteger(width) || width < 1 || width > 52) throw new Error(`unsupported var width ${v[1]}`);
      const m = /^([^\[]+)(\[[0-9:]+\])?$/.exec(v[3]); if (!m) throw new Error(`bad var name ${v[3]}`);
      const range = m[2] ?? (v[4]?.startsWith('[') ? v[4] : undefined);
      vars.push({ id: v[2], name: m[1], ...(range ? { range } : {}), width, scope: scope.join('.') });
    } else if (w.startsWith('$')) { if (w !== '$dumpvars' && w !== '$end' && w !== '$dumpall' && w !== '$dumpon' && w !== '$dumpoff') until(); }
    else if (w[0] === '#') { const n = BigInt(w.slice(1)); if (n < t / (timescaleFs || 1n)) throw new Error('time went backwards'); t = n * timescaleFs; }
    else if (w[0] === 'b' || w[0] === 'B') { changes.push({ tFs: t, id: tok[i++], bits: w.slice(1) }); }
    else if (/^[01xzXZ]/.test(w)) { changes.push({ tFs: t, id: w.slice(1), bits: w[0] }); }
    else if (w[0] === 'r') throw new Error('real-valued VCD vars not supported');
  }
  if (!timescaleFs) throw new Error('missing $timescale');
  return { timescaleFs, vars, changes };
}

/** Convert VCD changes to telemetry. Throws if a timestamp is not a whole nanosecond (contract v1 resolution). */
export function vcdToSamples(v: Vcd, runId: string, include?: (x: VcdVar) => boolean): Sample[] {
  const byId = new Map<string, VcdVar[]>(); for (const x of v.vars) if (!include || include(x)) (byId.get(x.id) ?? byId.set(x.id, []).get(x.id)!).push(x);
  const seq = new Map<string, number>(); const out: Sample[] = [];
  for (const c of v.changes) for (const x of byId.get(c.id) ?? []) {
    if (c.tFs % 1_000_000n !== 0n) throw new Error(`VCD time ${c.tFs} fs is finer than 1 ns; telemetry v1 cannot represent it`);
    const unknown = /[xzXZuU]/.test(c.bits);
    const channelId = `hdl.${x.scope ? x.scope + '.' : ''}${x.name}`.slice(0, 64);
    const n = seq.get(channelId) ?? 0; seq.set(channelId, n + 1);
    out.push({ runId, channelId, seq: n, timeNs: (c.tFs / 1_000_000n).toString(), clock: 'simulation',
      value: unknown ? 0 : parseInt(c.bits, 2), unit: x.width === 1 ? 'bit' : 'code', quality: unknown ? 'missing' : 'valid', source: 'hdl' });
  }
  return out;
}
