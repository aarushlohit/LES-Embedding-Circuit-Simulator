// LES telemetry contract v1 (blueprint section 4). Created by AarushLohit.
export const PROTOCOL_VERSION = 1;
/** Contract revision 1.1 (ADR 0008): optional `raw` logic state; time resolution policy. Additive, v1 readers unaffected. */
export const CONTRACT_REVISION = '1.1';
/** Contract time resolution: integer nanoseconds. Sources whose distinct times collide at this resolution must refuse (ADR 0008). */
export const TIME_RESOLUTION_NS = 1n;
/** IEEE-754 doubles represent integers exactly up to 2^53; consumers that convert timeNs to float64 must reject beyond this. */
export const MAX_EXACT_FLOAT_NS = 2n ** 53n;
/** Raw logic state for HDL samples: one char per bit, IEEE 1164 nine-value alphabet (lower-case accepted from VCD). */
export const RAW_LOGIC = /^[01UXZWLHuxzwlh-]{1,64}$/;
// 'hdl' extends blueprint §4 (ADR 0006): executed user HDL is neither firmware nor a behavioral model.
export const MODES = ['firmware', 'hdl', 'behavioral', 'replay', 'mock'] as const;
export const CLOCKS = ['simulation', 'host_monotonic'] as const;
export const QUALITIES = ['valid', 'estimated', 'missing', 'overrange'] as const;
export type Mode = (typeof MODES)[number];
export type Sample = {
  runId: string; channelId: string; seq: number; timeNs: string;
  clock: (typeof CLOCKS)[number]; value: number; unit: string;
  quality: (typeof QUALITIES)[number]; source: Mode;
  /** Optional (1.1): original logic state, e.g. 'U' or '10X1'. When quality is 'missing', `value` is a placeholder and must not be plotted or aggregated. */
  raw?: string;
};
export const MAX_SAMPLE_BYTES = 1024;
const KEYS = ['runId', 'channelId', 'seq', 'timeNs', 'clock', 'value', 'unit', 'quality', 'source', 'raw'];
const ID = /^[A-Za-z0-9_.:-]{1,64}$/;

export type Validation<T> = { ok: true; value: T } | { ok: false; errors: string[] };

/** Strict validation: unknown keys, nonfinite numbers, bad enums and oversize input are rejected. */
export function validateSample(input: unknown): Validation<Sample> {
  const errors: string[] = [];
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return { ok: false, errors: ['sample must be an object'] };
  const o = input as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!KEYS.includes(k)) errors.push(`unknown key "${k}"`);
  for (const k of ['runId', 'channelId']) if (typeof o[k] !== 'string' || !ID.test(o[k] as string)) errors.push(`${k} must match ${ID}`);
  if (!Number.isSafeInteger(o.seq) || (o.seq as number) < 0) errors.push('seq must be a non-negative safe integer');
  if (typeof o.timeNs !== 'string' || !/^\d{1,20}$/.test(o.timeNs)) errors.push('timeNs must be a decimal string of nanoseconds');
  if (!CLOCKS.includes(o.clock as never)) errors.push('clock must be simulation|host_monotonic');
  if (typeof o.value !== 'number' || !Number.isFinite(o.value)) errors.push('value must be a finite number');
  if (typeof o.unit !== 'string' || o.unit.length > 16) errors.push('unit must be a string of at most 16 chars');
  if (!QUALITIES.includes(o.quality as never)) errors.push('quality invalid');
  if (!MODES.includes(o.source as never)) errors.push('source invalid');
  if (o.raw !== undefined && (typeof o.raw !== 'string' || !RAW_LOGIC.test(o.raw))) errors.push('raw must be 1-64 IEEE 1164 logic characters');
  return errors.length ? { ok: false, errors } : { ok: true, value: o as unknown as Sample };
}

/** Parse one JSONL line with a size bound. Never throws. */
export function parseSampleLine(line: string): Validation<Sample> {
  if (line.length > MAX_SAMPLE_BYTES) return { ok: false, errors: ['line exceeds MAX_SAMPLE_BYTES'] };
  let v: unknown;
  try { v = JSON.parse(line); } catch (e) { return { ok: false, errors: [`invalid JSON: ${(e as Error).message}`] }; }
  return validateSample(v);
}

/** Mock data must never be presented as genuine results. */
export function isGenuine(s: Sample): boolean { return s.source !== 'mock'; }
