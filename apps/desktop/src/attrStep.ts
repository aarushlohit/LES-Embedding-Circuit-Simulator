// Increase/decrease steps for numeric part attributes (the − / + buttons and ArrowUp/ArrowDown in the properties bar). Created by AarushLohit.
export type StepSpec = { numeric?: boolean; min?: number; max?: number; default?: string | number; options?: string[] };
/** A button step exists only for plain numeric attributes with known bounds. */
export const hasStep = (s: StepSpec) => !s.options && !!s.numeric && Number.isFinite(s.min) && Number.isFinite(s.max) && (s.max as number) > (s.min as number);
/** About 1/20 of the range, rounded to 1, 2 or 5 x 10^n so values stay readable. */
export function stepSize(min: number, max: number): number {
  const raw = (max - min) / 20; const p = 10 ** Math.floor(Math.log10(raw)); const m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}
/** Next value after pressing +/- (dir = 1 / -1) from the current text; a blank or unparsable value starts from `min`. Clamped to the bounds. */
export function nudged(current: string, s: StepSpec, dir: 1 | -1): string {
  const min = s.min as number, max = s.max as number, st = stepSize(min, max);
  const cur = Number(current); const base = current.trim() === '' || !Number.isFinite(cur) ? (dir > 0 ? min - st : min + st) : cur;
  const v = Math.min(max, Math.max(min, min + Math.round((base + dir * st - min) / st) * st));
  return String(Number(v.toFixed(6)));
}

/** The attribute that holds a part's LIVE quantity, i.e. the one the running simulation reads from its runtime control (see packages/sim/world.ts). */
const LIVE: Record<string, string> = { 'wokwi-potentiometer': 'value', 'wokwi-ntc-temperature-sensor': 'temperature', 'les-tmp36': 'temperature', 'les-bmp280': 'temperature', 'les-sht31': 'temperature', 'les-soil-moisture': 'moisture', 'les-vibration': 'level' };
export const liveAttr = (type: string): string | undefined => LIVE[type];

// ---- resistors: "220", "4.7k", "1M" step through the standard E12 series (…, 2.2k, 2.7k, 3.3k, …) ----
const E12 = [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
export function parseOhms(t: string): number | null {
  const m = /^\s*([0-9]*\.?[0-9]+)\s*([kKmM]?)\s*(?:Ω|ohm|ohms)?\s*$/.exec(t); if (!m) return null;
  return Number(m[1]) * (m[2] === 'k' || m[2] === 'K' ? 1e3 : m[2] === 'M' || m[2] === 'm' ? 1e6 : 1);
}
export function formatOhms(v: number): string {
  const r = (x: number) => String(Number(x.toPrecision(3)));
  return v >= 1e6 ? `${r(v / 1e6)}M` : v >= 1e3 ? `${r(v / 1e3)}k` : r(v);
}
/** Next E12 value above (dir 1) or below (dir -1) `current`; bounded to 1 Ω .. 10 MΩ. null when `current` is not a resistance. */
export function nextE12(current: string, dir: 1 | -1): string | null {
  const v = parseOhms(current); if (v === null || v <= 0) return null;
  const vals: number[] = []; for (let d = 0; d <= 6; d++) for (const e of E12) vals.push(Number((e * 10 ** d).toPrecision(3)));
  const next = dir > 0 ? vals.find((x) => x > v * 1.0001) : [...vals].reverse().find((x) => x < v * 0.9999);
  return next === undefined ? null : formatOhms(Math.min(1e7, Math.max(1, next)));
}
