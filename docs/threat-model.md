# LES threat model (Gate A draft, not reviewed)
Assets: student source/circuits/measurements (never uploaded), host filesystem, signing keys, update channel, Firebase backend.
Untrusted inputs: diagram.json, .lesproj archives, firmware source, HEX files, VHDL, ML models, MQTT payloads, update manifests, admin notifications.
| # | Threat | Control | Status |
|---|---|---|---|
| T1 | Oversized/deep/prototype-polluting JSON | limits + forbidden keys in `importWokwi` | implemented, unit-tested |
| T2 | Corrupt/malicious HEX | checksum/range/EOF validation in `loadIntelHex` | implemented, unit-tested (not fuzzed) |
| T3 | Telemetry injection (NaN, oversized, wrong clock) | strict validator | implemented |
| T4 | Malicious firmware escapes via compiler/emulator | OS sandbox, no network, rlimits, process-tree kill | **NOT implemented.** Untrusted compile/run must stay blocked on any platform lacking a sandbox. Today avr-gcc runs as a plain subprocess on trusted fixtures only: **not a sandbox**. |
| T5 | Zip-slip / symlink / zip-bomb in .lesproj | safe extraction, bounds | not implemented |
| T6 | Tampered updates/dependencies | signed manifest + SHA-256 | not implemented |
| T7 | Privacy leak via analytics/crash | opt-in, schema allowlist, no source/circuit/measurements | not implemented (no cloud code exists) |
| T8 | Compromised client vs backend | server-side authz, rules default-deny | not implemented |
| T9 | Mock output shown as real | `source` provenance + `isGenuine` | contract implemented; UI not built |
Out of scope: reverse-engineering resistance (no anti-debug; backend must not trust the client).
