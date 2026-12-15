# ADR 0003: Telemetry contract v1
Implemented in `packages/protocol` (TS validator); emitted by engines/avr (firmware), engines/motor + desktop host (behavioral),
engines/vhdl (hdl, see ADR 0006), engines/analog (behavioral). Sample: runId, channelId, seq, timeNs (decimal ns string), clock,
value (finite), unit, quality, source ∈ firmware|hdl|behavioral|replay|mock.
- Strict: unknown keys, NaN/Inf, bad enums, oversize lines (1 KiB) rejected. `mock` is never genuine.
- Model outputs are `estimated`; exact user-set inputs are `valid`. x/z HDL values are `missing` (value 0).
- Time resolution is 1 ns; finer VCD timestamps are refused, not rounded.
Contract tests: tests/contract (Rust motor → TS validator), engine tests validate every sample they emit.
Not yet: version handshake, generated Rust/TS bindings, framed IPC.
