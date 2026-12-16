// Readable time-axis ticks (simple UI): picks ns/µs/ms/s from the tick spacing so short runs never read "0 0 0".
// Display only: telemetry keeps exact integer-ns time. Created by AarushLohit.
const UNITS: [number, string][] = [[1e-9, 'ns'], [1e-6, 'µs'], [1e-3, 'ms'], [1, 's']];
export function timeTicks(splits: number[]): string[] {
  const finite = splits.filter(Number.isFinite);
  if (!finite.length) return splits.map(() => '');
  const sorted = [...finite].sort((a, b) => a - b);
  let step = Infinity; for (let i = 1; i < sorted.length; i++) { const d = sorted[i] - sorted[i - 1]; if (d > 0 && d < step) step = d; }
  const ref = Number.isFinite(step) ? step : Math.max(...finite.map(Math.abs)) || 1;
  // largest unit in which the tick step is >= 0.1, so labels need at most one decimal
  const [unit, name] = UNITS.reduce((best, u) => (ref >= u[0] * 0.0999 ? u : best), UNITS[0]);
  const dec = Number.isFinite(step) ? Math.min(6, Math.max(0, -Math.floor(Math.log10(step / unit) + 1e-9))) : 0;
  return splits.map((t) => (Number.isFinite(t) ? `${(t / unit).toFixed(dec)} ${name}` : ''));
}
