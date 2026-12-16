# LES threat model (Gate A draft, not reviewed)
Assets: student source/circuits/measurements (never uploaded), host filesystem, signing keys, update channel, Firebase backend.
Untrusted inputs: diagram.json, .lesproj archives, firmware source, HEX files, VHDL, ML models, MQTT payloads, update manifests, admin notifications.
| # | Threat | Control | Status |
|---|---|---|---|
| T1 | Oversized/deep/prototype-polluting JSON | limits + forbidden keys in `importWokwi` | implemented, unit-tested; seeded fuzz/property tests (`tests/security/wokwi-fuzz.test.ts`) found no defect |
| T2 | Corrupt/malicious HEX | checksum/range/EOF validation in `loadIntelHex` | implemented, unit-tested; seeded fuzz/property tests (`tests/security/hex-fuzz.test.ts`) found no defect |
| T3 | Telemetry injection (NaN, oversized, wrong clock) | strict validator; VCD and ngspice converters refuse times beyond 2^53 ns (SEC-01/02) and duplicate SPICE columns (SEC-03) | implemented; validator, VCD and SPICE converters fuzzed (`tests/security/`) |
| T4 | Malicious firmware escapes via compiler/emulator (avr-gcc, arduino-cli, QEMU, GHDL, ngspice) | OS sandbox, no network, rlimits, process-tree kill | **NOT implemented.** Untrusted compile/run must stay blocked on any platform lacking a sandbox. Today avr-gcc runs as a plain subprocess on trusted fixtures only: **not a sandbox**. |
| T5 | Zip-slip / symlink / zip-bomb in .lesproj | safe extraction, bounds | not implemented |
| T6 | Tampered updates/dependencies | signed manifest + SHA-256 | not implemented |
| T7 | Privacy leak via analytics/crash | opt-in, schema allowlist, no source/circuit/measurements | not implemented (no cloud code exists) |
| T8 | Compromised client vs backend | server-side authz, rules default-deny | not implemented |
| T10 | SPICE deck command injection (`.control`/`shell`) | only typed LES `Netlist` objects rendered; names/nodes/probes regex-validated; numbers finite | implemented, unit-tested |
| T11 | Tauri IPC abuse | typed commands only; no shell/fs/http plugins; tool allowlist (ngspice, ghdl) with Rust-built args, bundled fixtures, timeouts + kill; project names/filenames allowlisted; atomic writes; strict CSP | implemented, host unit tests; not externally reviewed |
| T12 | QEMU/GHDL/ngspice run as plain subprocesses | still **not a sandbox** — only bundled LES fixtures are run; student code paths stay disabled | open |
| T9 | Mock output shown as real | `source` provenance + `isGenuine` | contract implemented; UI not built |
Out of scope: reverse-engineering resistance (no anti-debug; backend must not trust the client).
