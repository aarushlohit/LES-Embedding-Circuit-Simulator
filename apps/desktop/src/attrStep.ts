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
