# Security verification run — 16 December 2026
Lohit Embedded Studio (LES) — Created by AarushLohit. Implementer run (Claude), **not an independent review**. Base commit `ad9a128`, host Linux x64 (Parrot 7.x), Node v22.24.0, npm 10.9.9, cargo 1.100.1.
Scope: blueprint §9/§18 items "fuzz IPC/JSON/archive parsers, dependency scan, secret scanning, strict CSP", against docs/threat-model.md.

## 1. Fuzz / property tests (`tests/security/*.test.ts`)
Deterministic mulberry32 PRNG (`tests/security/fuzz-lib.ts`), default seed `0x1E52026` (31793190); override with `LES_FUZZ_SEED`, per-test wall budget `LES_FUZZ_BUDGET_MS` (default 3000 ms). Each call is also bounded (< 2000 ms). Covered by `npm test` through the `tests/*/*.test.ts` glob.

| Target | File | Properties checked |
|---|---|---|
| `importWokwi` (packages/circuit) | wokwi-fuzz.test.ts | never throws; per-call time bound; anything `JSON.parse` rejects is refused; refusals carry an error diagnostic; accepted circuits have registry types, unique ids, known wire endpoints/pins, no `__proto__` meta, and round-trip through `exportWokwi`. Inputs: mutated real diagram, structured random diagrams, random JSON, nesting to 400 000, strings over the limit, multi-byte UTF-8 at the byte bound, lone surrogates, BOMs, duplicate keys (incl. after escape decoding), forbidden keys, 1e999, >maxNodes values. |
| `parseVcd` / `vcdToTelemetry` (engines/vhdl) | vcd-fuzz.test.ts | only `VcdError` escapes; time bound; every sample passes `validateSample` and has `timeNs ≤ 2^53`; unknown logic states are `missing`, never `valid`; valid values are safe integers; unique channel ids. Inputs: mutated GHDL-shaped VCD, generated VCD (widths 0–54, real/event types, all timescales, huge times, 40-deep scopes), 16 MB+ input. |
| `parseIntelHex` (engines/avr) | hex-fuzz.test.ts | only `HexError` escapes; time bound; generated valid images load byte-exactly; accepted images have `flashBytes` memory and consistent `written`. Inputs: mutated images, random records with valid checksums (all types/lengths/addresses), odd flash sizes, 4 MB+ text, 1 M-blank-line file. |
| `spiceTableToSamples` (apps/desktop) | spice-fuzz.test.ts | only `Error`/`TimeResolutionError` escape (no RangeError/TypeError); time bound; every sample valid, `timeNs ≤ 2^53`, unique (channelId, seq), never `valid`/`firmware`. Inputs: mutated ngspice table, generated tables with huge/odd times, duplicate and edge column names, NaN/inf/hex/denormal numerics, 200 001 rows. |
| `validateSample` / `parseSampleLine` (packages/protocol) | protocol-fuzz.test.ts | never throws; `ok` implies every field independently satisfies the contract (finite value, enums, id/unit/raw bounds, no extra keys); line size bound. |

### Defects found and fixed (red evidence: docs/review/evidence/red/SEC-fuzz-before-fix.txt)
| ID | Defect | Fix (minimal) | Regression |
|---|---|---|---|
| SEC-01 | `vcdToTelemetry` returned samples whose `timeNs` failed `validateSample` (e.g. `#9999999999999999999` at `1 s` → 28 digits) or exceeded 2^53 ns (which `TelemetryRun.ingest` then silently drops). | engines/vhdl/vcd.ts: refuse with `VcdError` when a time is beyond `MAX_EXACT_FLOAT_NS`. | tests/security/fuzz-regressions.test.ts `SEC-01` |
| SEC-02 | `secondsToContractNs` (used by the SPICE path) emitted contract-invalid / >2^53 ns times for t ≥ ~9.0e6 s, and threw an undocumented `RangeError` from `BigInt(Infinity)` when `t·1e9` overflowed (t = 1e300). | engines/analog/timebase.ts: refuse with `TimeResolutionError` when the rounded time is beyond 2^53 ns or non-finite. | `SEC-02` |
| SEC-03 | `spiceTableToSamples` accepted a header with a repeated column (`time v(a) v(a)`), merging two series into one channel with repeated `seq`. | apps/desktop/src/sources/spiceTable.ts: refuse duplicate header columns. | `SEC-03` |

Not a defect: `-0` coordinates in a diagram re-export as `0` (JSON has no negative zero); the round-trip property compares JSON forms (found with `LES_FUZZ_SEED=42`).

### Actual results
- `source tools/les-dev-env.sh; node --test tests/security/*.test.ts` (default seed, after fixes): **22 tests, 22 pass, 0 fail**, 7.4 s total (the HEX file uses ~7 s of its budget; every file is under 20 s).
- Same command before the fixes (fuzz-regressions, vcd, spice files): 11 tests, 5 pass, 6 fail — see the red evidence file.
- Extra seeds 1, 2, 3, 7–13, 42, 2024, 1234567, 99999 with a 2000 ms budget: 22/22 pass each (seed 42 first exposed the benign `-0` round-trip noted above; the test was corrected, not the product).
- Full `npm test` after the fixes: **144 tests, 142 pass, 0 fail, 2 skipped** (motor binary tests skip until `cargo build --release` of engines/motor). A first run in this fresh worktree had 6 AVR failures caused only by the missing generated `firmware/reference/avr-blink/build/blink.hex` (ENOENT); after `npm run build:firmware` AVR passes 8/8.

Fuzzing is bounded random testing, not proof. Not fuzzed here: `.lesproj` archives (no ZIP code exists, T5), Tauri IPC commands on the Rust side, the motor JSONL reader in Rust.

## 2. Tauri configuration audit (apps/desktop/src-tauri/tauri.conf.json)
Existing CSP:
`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src ipc: http://ipc.localhost; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'` with `freezePrototype: true`.

Assessment: already strict — no `unsafe-eval`, no `unsafe-inline` scripts, no remote origins, IPC-only `connect-src`, objects/base/framing/forms disabled. **No change applied.** Static checks of the production build (`cd apps/desktop && npm run build`: tsc + vite 8.4.4, passed): `dist/index.html` has no inline script; no `eval(`/`new Function` in `dist/assets/*.js`; the AVR worker is a separate same-origin module (`assets/avrWorker-*.js`), covered by `script-src 'self'` as the `worker-src` fallback; no remote fetch targets (only `w3.org` namespace strings and a react.dev error URL).
Residual: `style-src 'unsafe-inline'` stays; whether it can be removed without breaking uPlot/React styling was not verified, so it was left as is. Capabilities (`capabilities/default.json`) grant only the 12 LES commands to window `main`, no core/shell/fs/http plugins.
**Runtime enforcement of the CSP inside WebKitGTK was not verified in this run**; that needs the e2e (`npm run test:e2e`), which was not run here.

## 3. Dependency and secret scans
| Tool | Version | Target | Result |
|---|---|---|---|
| npm audit | npm 10.9.9 | `npm audit --omit=dev` (root package-lock.json, all workspaces) | `found 0 vulnerabilities` |
| npm audit | npm 10.9.9 | `npm audit` (incl. dev) | `found 0 vulnerabilities` |
| cargo-audit | 0.23.0 (installed with `cargo install --locked` into ~/.cargo/bin) | engines/motor/Cargo.lock (1 crate) | 0 vulnerabilities, 0 warnings. RustSec advisory-db `e6a4960f4` (2026-12-15), 1651 advisories |
| cargo-audit | 0.23.0 | apps/desktop/src-tauri/Cargo.lock (379 crates) | exit 0; JSON: 0 vulnerabilities, 0 warnings (the gtk-rs GTK3 "unmaintained" advisories such as RUSTSEC-2024-0415 are marked withdrawn 2026-08-14 in this db) |
| cargo-deny | 0.22.3 (installed into ~/.cargo/bin) | engines/motor, `check advisories bans sources`, default config | `advisories ok, bans ok, sources ok` |
| cargo-deny | 0.22.3 | apps/desktop/src-tauri, same | `advisories ok, bans ok, sources ok`; 10 `warning[duplicate]` (windows-sys ×3, windows-link, thiserror, thiserror-impl, system-deps, syn, r-efi, miniz_oxide, getrandom, base64 ×2 versions) — transitive, not security findings |
| cargo-deny licenses | — | — | **not run**: the repo has no `deny.toml` license policy; license inventory is `npm run license:check` (not part of this run) |
| trufflehog | 3.90.11 (Debian package, already installed) | `trufflehog git file:///…/LES --no-verification` (all history of the repository) | 785 chunks, 1.26 MB: 0 verified, 0 unverified secrets |
| trufflehog | 3.90.11 | `trufflehog filesystem` over every git-tracked file of this worktree | 224 chunks, 1.08 MB: 0 verified, 0 unverified secrets |
| grep scan | GNU grep | git-tracked files: PEM private keys, AWS/GitHub/Slack/OpenAI/Anthropic/Google/GitLab/npm token shapes, `key/secret/password/token = "…"` literals; key/cert/.env filenames | no matches |
| gitleaks | — | — | **not run (tool unavailable)**; trufflehog + grep used instead |

No advisories to list; no upgrades were made.
