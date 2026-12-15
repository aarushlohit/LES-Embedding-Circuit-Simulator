# ADR 0003: Telemetry contract v1
Implemented in `packages/protocol` (TS validator) and emitted by `engines/motor` (Rust) and `engines/avr`.
Sample fields: runId, channelId, seq, timeNs (decimal string, ns), clock (simulation|host_monotonic), value (finite), unit, quality, source (firmware|behavioral|replay|mock).
- Strict: unknown keys, NaN/Inf, bad enums, oversize lines (1 KiB) rejected.
- `source:"mock"` is never genuine (`isGenuine`); UI must never present it as a result.
- Behavioral model output uses quality `estimated`, never `valid`.
- Simulation time and host time are different clocks and are never mixed in one channel.
Enforced by `tests/contract/motor-telemetry.test.ts` (Rust output -> TS validator).
Not yet implemented: protocol versioning handshake, Rust-side validator, generated bindings, framed IPC.
