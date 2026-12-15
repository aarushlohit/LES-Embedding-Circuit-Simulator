# Consolidated findings — commits 2f03872, 0e7f3be, 3ee4b4c
Lohit Embedded Studio — Created by AarushLohit. Consolidated 2026-12-16.

Sources (preserved unmodified):
- **[X]** Codex independent review: `docs/validation/independent-engineering-review.md` (commit 4abdf49). IDs `X-H1`…`X-M10`.
- **[C]** Claude self-review (implementing agent, not independent): `docs/review/2026-12-16-engineering-review.md` + `docs/review/repro/` (commit 8590520). IDs `C-H1`…`C-L6`.

Rule: where the reviews disagree, the **stricter** severity is used unless technical evidence is recorded below.
Each corrective task (T01–T18) covers every overlapping finding; status lives in `REMEDIATION_TRACKER.md`.

| Task | Severity | Title | [X] refs | [C] refs | Severity reconciliation |
|---|---|---|---|---|---|
| T01 | High · P0 | Desktop blank under C locale (uPlot `Intl.NumberFormat(navigator.language)` at import) | X-H1 | — | X only; reproduced by X |
| T02 | High · P0 | Graph construction/refresh errors must not lose the app shell | X-H1 | C-M5 (frame errors previously thrown in rAF) | X stricter |
| T03 | High · P0 | Empty, delayed and partial channel sets: `view()` drops absent series while plot assumes fixed order | X-H1 | — | X only; reproduced by X |
| T04 | High · P0 | Historical motor-graph e2e failures (2/9) — separate investigation | X-H1 (open) | C-M5 | X stricter (High) |
| T05 | High · P0 | E2E: fixed sleeps, observations not asserted, writes to real user dirs, fixed ports | X-M10 | C-M5 | Raised to P0 by sprint directive; Medium→High because the e2e is the release gate for T01–T04 |
| T06 | High · P0 | HDL: lost std_logic states, unknown shown as valid 0, per-sample quality lost downstream, signedness, channel-ID collisions, malformed VCD accepted, unbounded parsing | X-H4, X-M7 | C-H1 | both High for data integrity; X-M7 parsing folded in at High |
| T07 | High · P0 | Analog/telemetry timestamp collapse at 1 ns resolution; desktop accepts τ = 1 ps | X-M2 | C-H3 | C stricter (High): silent scientific corruption |
| T08 | High · P0 | Subprocess pipes drained after exit (deadlock), bounds on output/disk/process tree/concurrency, private temp dirs, env normalisation, analog adapter runtime validation | X-H3 | C-H2, C-L4 (temp) | both High |
| T09 | High · P0 | IPC: custom commands implicitly allowed; need explicit app manifest + per-window permissions | X-H3 | — | X only |
| T10 | High · P0 | Projects/exports: no confinement through symlinked ancestors, fixed temp name, no multi-file transaction, no locking, export overwrite, e2e touches real data | X-H2 | C-L4 | X stricter (High) |
| T11 | High · P0 | Licensing: no inventories, SBOM, notices, per-artifact redistribution plan | X-H5 | C-M6 | X stricter (High) |
| T12 | Medium · P1 | Motor: unvalidated public API, instability, singular steady state, Coulomb/stiction events, physically wrong pump load | X-M1 | C-M2, C-M3, C-L1 | Medium (both); C-L1 raised to Medium |
| T13 | Medium · P1 | AVR: Intel HEX validation (after-EOF, unsupported types, record sizes, signed base), timestamp convention, timing references | X-M3 | C-M1, C-L6 (AVR tolerance) | Medium (both) |
| T14 | Medium · P1 | ESP32 claims beyond probe evidence; exit reason/stderr discarded; determinism ≠ accuracy | X-M4 | C-L5 | X stricter (Medium) |
| T15 | Medium · P1 | ARM926 vs ARM7TDMI claims; LPC2148 GPIO semantics (IOSET read, dir/mux gating, access width, unmapped regs, memory map); docs contradiction on address verification | X-M5, X-M6 | C-M4 | Medium (both) |
| T16 | Medium · P1 | Circuit parser: UTF-16 vs byte limit, allocation before depth check, duplicate keys, BOM, prototype-sensitive lookups, unvalidated attrs/rotation/color/route, diagnostic budget | X-M9 | C-L3 | X stricter (Medium) |
| T17 | Medium · P1 | TinyML oracle independence (per-layer reuse of interpreter intermediates, float requant), missing dtype/op-count/bias-scale assertions, synthetic-accuracy labelling | X-M8 | C-L2 | X stricter (Medium) |
| T18 | Medium · P2 | Release gates: optional engine tests can skip, no assertion on some e2e observations, probe conflates inventory with capability and mis-parses versions; missing regression tests | X-M10 | C-L6 | Medium (both) |

## Findings with no disagreement on substance
Both reviews independently confirmed: motor RK4 accuracy in smooth regimes (X: 6e-15; C: 1e-15), ngspice transient accuracy (X: RL 1.28e-9 A; C: RC 1.4e-7 V), AVR real instruction execution, ARM926 ≠ ARM7TDMI divergences, `npm test` 55/55 with 0 skipped.

## Corrections to the original reports discovered during consolidation
- [C] M4 stated LPC2148 addresses were unverified; [X] M6 verified them against UM10139. Re-checked in this sprint against UM10139 Rev. 4: addresses match (see `docs/review/evidence/um10139-gpio-excerpts.md`). Semantics findings stand.
- [C] §8 suggested the flake was 2/9; [X] adds that the C-locale failure is a *separate*, deterministic failure. Both are tracked (T01 vs T04).
