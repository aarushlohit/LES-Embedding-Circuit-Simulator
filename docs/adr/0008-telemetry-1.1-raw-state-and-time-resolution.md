# ADR 0008 — Telemetry contract 1.1: raw logic state and time-resolution policy
Status: accepted (2026-12-16, corrective sprint tasks T06, T07). Created by AarushLohit.

## Context
Reviews X-H4/C-H1 found HDL unknown states shown as valid zeros and per-sample quality lost downstream.
Reviews C-H3/X-M2 found SPICE times silently rounded so that distinct simulation instants collapsed to one timestamp.

## Decision
1. **Additive field `raw?: string`** (1–64 chars of `01UXZWLH-`, case-insensitive). It carries the original logic state.
   When `quality = 'missing'` the numeric `value` is a placeholder; consumers must not plot, aggregate or export it as a number.
   v1 readers that ignore unknown keys are unaffected; the LES strict validator accepts it from revision 1.1.
2. **Time resolution = 1 ns integer (`TIME_RESOLUTION_NS`).** A producer must refuse — with a diagnostic naming the finest
   step it needed — any run whose *distinct* simulated instants would map to the same or a non-increasing timestamp in a channel.
   Producers never alter scientific inputs (step size, R, C, stop time) to fit the contract.
3. Consumers that convert `timeNs` to float64 must reject values above 2^53 ns (≈104 days) instead of rounding.
4. Sub-nanosecond data requires a **contract v2** with an explicit time base (e.g. `timeFs` or `timescale`), a new
   `PROTOCOL_VERSION`, and a migration note. Not implemented; until then such runs are rejected.

## Consequences
SPICE transients with output steps below 1 ns, and VCDs with sub-ns change times, are refused with an explanation.
CSV export gains per-row `time_ns`, `quality` and `raw` columns.
