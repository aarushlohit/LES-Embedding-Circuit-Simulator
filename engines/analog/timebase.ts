// ADR 0008 time-resolution policy for simulator output (T07). Browser-safe (no Node imports). Created by AarushLohit.
// A run is representable at 1 ns only if (a) distinct instants stay strictly increasing after conversion and
// (b) no instant moves by more than QUANT_LIMIT of the smallest output spacing. Otherwise refuse; never alter inputs.
import { MAX_EXACT_FLOAT_NS } from '../../packages/protocol/index.ts';
export const QUANT_LIMIT = 1e-3;
export class TimeResolutionError extends Error {}

export function secondsToContractNs(times: readonly number[]): { ns: string[]; maxShiftNs: number; minStepS: number } {
  const ns: string[] = new Array(times.length); let prev = -1n, maxShift = 0, minStep = Infinity;
  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    if (!Number.isFinite(t) || t < 0) throw new TimeResolutionError(`invalid simulation time ${t} at row ${i}`);
    if (i && !(t > times[i - 1])) throw new TimeResolutionError(`simulation times are not strictly increasing at row ${i}`);
    if (i) minStep = Math.min(minStep, t - times[i - 1]);
    const r = Math.round(t * 1e9);
    if (!(r <= Number(MAX_EXACT_FLOAT_NS))) throw new TimeResolutionError(`simulation time ${t} s at row ${i} is beyond 2^53 ns; telemetry consumers cannot represent it exactly (ADR 0008 §3)`);
    maxShift = Math.max(maxShift, Math.abs(t * 1e9 - r));
    const b = BigInt(r); if (b <= prev) throw new TimeResolutionError(
      `simulator output step ${minStep.toExponential(2)} s is finer than the 1 ns resolution of telemetry contract 1.1: rows ${i - 1} and ${i} both map to ${b} ns. ` +
      'The run was not converted and its inputs were not changed. Use a slower circuit (larger time constant) or wait for contract v2 (sub-ns time base).');
    ns[i] = b.toString(); prev = b;
  }
  if (times.length > 1 && maxShift * 1e-9 > QUANT_LIMIT * minStep) throw new TimeResolutionError(
    `rounding to 1 ns would shift instants by up to ${maxShift.toFixed(3)} ns, more than ${QUANT_LIMIT * 100}% of the smallest output step ` +
    `(${minStep.toExponential(2)} s). The run was not converted and its inputs were not changed (ADR 0008).`);
  return { ns, maxShiftNs: maxShift, minStepS: minStep };
}
