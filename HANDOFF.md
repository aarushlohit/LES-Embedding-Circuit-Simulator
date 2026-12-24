# Lohit Embedded Studio (LES) — Handoff
Created by AarushLohit. Branch: `les/linux-stabilization` (NOT pushed). Date: 2026-12-18.

## What exists now
General-purpose simulation for **Arduino UNO R3** and **ESP32 DevKit V1**. The 15 practicums are ordinary example projects on the same engine.

| Board | Mode (always shown in UI) | How it runs |
|---|---|---|
| UNO | AVR firmware | real `avr-gcc` via `arduino-cli`, firmware on avr8js (ATmega328P) in a Web Worker |
| ESP32 | WebAssembly | clang 19 wasm32 + LES Arduino-ESP32 shim (`engines/wasm/shim/Arduino.h`) + binaryen asyncify, in a Worker. NOT ESP32 machine code |
| either | Interpreter | legacy C++-subset interpreter; only if the user selects it or the toolchain is missing. A compile failure is an error, never a silent fallback |

Features: blank project + board pick, `.ino/.cpp/.h` multi-file, diagram.json paste/Apply, manual wiring, approved-library auto-provision (offline afterwards), Serial Monitor/Plotter, GPIO graphs, sensor sliders, line-highlighted compile errors, `.lesproj` save/export, multi-board projects (Exp 5: ESP32 master + UNO I2C slave).
API support lists: `docs/validation/wasm-api.md`. Actual test results: `docs/validation/capability-matrix.md`.

## Verification status (honest, 2026-12-17)
- (historical, 2026-12-17) Full runs on commit 5a75c40: `npm test` 365/365, motor Rust 8/8, host Rust 72/72, `npm run test:e2e` 43/43. Superseded: current numbers are in "E2E and the practicum lock (2026-12-23)" below.
- Covered since the earlier handoff: project rename/duplicate/trash/restore, `.lesproj` GUI import, SIGKILL recovery, runaway-loop cancel, project open navigates to workspace, circuit/code integration on both boards.
- **Not tested:** Windows GUI, macOS, keyboard on a live (non-Xvfb) display, LCD/servo/7-seg by hand.

## Remediation of the independent review at d86a6d2 (2026-12-18, local commits only, NOT pushed)
Every confirmed finding has a regression test. Status per finding (evidence: `docs/validation/capability-matrix.md`, last section):
- IV-01 compilers run inside bubblewrap (read-only allowlist, job dir only writable, no network, own PID/IPC/UTS namespaces); **fails closed** without it. Tests: `apps/desktop/src-tauri/src/tools.rs`. Linux only.
- IV-02 gate uses the same discovery as `npm test` (`tools/test-files.mjs`); Rust tests print `LES-UNRUN` / `LES-UNRUN-NETWORK`; gate fails on local unrun and never declares release eligibility. `npm run test:release -- --full` adds E2E and the locale matrix.
- IV-03/09 signed (ed25519) offline bundle, staged activation + rollback + lock, bounded installer output, pinned library versions. Dev key is NOT a release identity.
- IV-04 run-relative exact time, per-channel sequence duplicate/gap accounting (contract: seq is contiguous per run+channel). IV-05 VCD dump-block structure. IV-06 per-project drafts (+previous generation, checksum) and import preview/confirm. IV-07 per-mode manifests (`modes`). IV-10 notices/SBOM/credit in the package. IV-11 stale compile results discarded. IV-12 ISR stamped at the external edge. IV-13 slave boots before the first I2C frame. IV-14 neutral chrome.
- Added: MCU-FPGA co-simulation (open-loop, real GHDL), ARM fixtures packaged + pinned Unicorn wheel, Firebase default-deny rules tested on the emulator (`npm run test:firebase`), CI provisioning/bundle preparation.
- **Open / external:** see `docs/validation/external-blockers.md` (signing/updater, AppImage hang, Windows/macOS, faculty approval, network lane, closed-loop co-sim). Not production-ready.
- Gotchas: do not `git add -A` (untracked `.claude/` holds worktrees). TS tests run in strip-only mode: no constructor parameter properties. A `//` comment inside a one-line statement swallows the rest of the line.

## Known nits / open items
- Toolbar width shifts; wires route through board art; some labels overlap.
- Toolchains are not bundled. Dev uses `tools/provision-wasm.sh` + `tools/wasm-toolchain.lock.json` and `source tools/les-dev-env.sh`. `tools/deps.lock.json` is the pinned manifest for the in-app dependency manager (work in progress, see progress log).

## Progress log (this session, 2026-12-17, all local, nothing pushed)
- Done: tests green; local commits; `deps.rs` provisioning with sha256 + offline cache + Compilers panel (clean-install test passed); `.deb` built and e2e 43/43 on the extracted binary; Exp 14 deployment test (UNO + ESP32 exact); manual conformance tests; release gate; locale matrix 20/20. Details and limits: end of `docs/validation/capability-matrix.md`.
- Gotcha: after any `cargo test`/`cargo build`, run `cd apps/desktop && cargo tauri build --debug --no-bundle` before `npm run test:e2e` (else the binary loads localhost:5173 and every e2e fails).
- Remaining blockers: Windows/macOS; real `dpkg -i` install and AppImage (need root / extra tools); clean-machine GUI download click-through; TFLite Micro; manual's Exp 13 text typo; avr-core is not in the offline cache; ARM/QEMU/GHDL tools not bundled.

## Needs the owner's decision
Windows/Wine testing, macOS, toolchain bundling, pushing / opening a PR. None done without go-ahead.

## Hard rules (CLAUDE.md)
No generative AI in AutoFix; never rewrite student firmware; never present mock output as firmware (use `source`); no hardware flashing; never upload source/circuits; never mark unrun tests passed; no placeholders as working.

## Commands
`source tools/les-dev-env.sh` · `npm test` · `cargo test --release --manifest-path apps/desktop/src-tauri/Cargo.toml` · `npm run test:e2e` (GDK_BACKEND=x11, fresh `LES_E2E_OUT`) · `cd apps/desktop && npm run build && cargo tauri build --debug --no-bundle`

## Status as of 2026-12-18 (final-tree results)
- (historical, 2026-12-18) Local gate: Node 435/435, motor 14, E2E 45/45 across 12 locale runs. Superseded by the 2026-12-23 gate below.
- **GitHub installers** (`build-installers.yml`, manual, artifacts only, no release published): Linux deb+AppImage, Windows NSIS (MSI impossible with version `0.1.0-alpha`), macOS dmg+app (arm64 `macos-15`, x64 `macos-15-intel`) all built. All **unsigned**.
- **Updater**: Settings → Updates; progress polled via `updater_progress` (no event permissions; ACL test stays exact). Disabled in builds with no pubkey. Restart-after-install untested.
- **Google sign-in**: host-side PKCE flow, tested only against mocks. Needs the client secret (env `LES_GOOGLE_CLIENT_SECRET`, release-build value, or a chmod-600 file `<data dir>/google-client-secret`; see `docs/user/google-oauth-setup.md`) and a live click. Rotate the pasted client secret. 2026-12-23: file source and a configure-it error message added (unit-tested; the full gate was not re-run after this change, so `docs/validation/test-results.json` predates it).
- **Firebase**: project `lohit-embedded-studio-staging`, default-deny Firestore rules deployed. Delete duplicate project `lohit-embedded-studio-st-b2db4` in the console.

## Open items
- Windows/macOS: compile sandbox (bubblewrap) is Linux-only, so AVR/WASM compile fails closed there; GHDL and avr-gcc are not bundled. WebView2 uses Tauri's default bootstrapper. Interpreter simulation works.
- No GPG key / `GPG_PRIVATE_KEY`, `GPG_PASSPHRASE` secrets: signed release workflow never run. Windows/macOS code signing needs paid certs.
- `packaging/offline-bundle.pub` is still the dev key.
- Author names: older commits use other author names; history not rewritten (19 `LES-dev` commits undecided). Backup branch `backup/before-author-rewrite`.
- `docs/validation/capability-matrix.md` and `external-blockers.md` not yet updated with the above.

## Practicum mode (2026-12-22)
- Spec/plan: `docs/superpowers/specs/2026-12-22-practicum-mode-design.md`, `docs/superpowers/plans/2026-12-22-practicum-mode.md`.
- Home → + New project opens a chooser (blank / example / Practicum 1–15). Practicum = empty circuit + stub sketch + procedure in Info (`practicum.ts`, `InfoTab.tsx`).
- Export record (`RecordExport.tsx`, `recordDoc.ts`, `zipStore.ts`, `record/template.json` packed by `tools/pack-record-template.mjs` from the faculty .docx; host command `export_record`). Register number must match `^URK[A-Z0-9]{4,12}$`.
- Wires store the dragged path as Wokwi `h<n>/v<n>` route tokens (`wireRoute.ts`).
- Open: faculty review of the 15 practicums' text; confirm CO text; desktop e2e for Export record not written/run.

## Practicum codes (2026-12-22)
- **Batch names (2026-12-25):** classes A–G are shown everywhere as Batch 1–7 (A = Batch 1 … G = Batch 7; `batchLabel` in `user.ts`). The letter is still the internal key in `practicumCodes.json`, saved unlocks, the activity server and Firestore, so codes already issued stay valid; do not rename the keys. An existing `~/LES-practicum-codes.csv` still lists letters. Export record stays available for practicums 1–15 and locked until the student's own code and circuit ran (`exportGate.ts`).
- 15 practicums x 7 classes (A–G) = 105 secret codes. `tools/gen-practicum-codes.mjs` writes `apps/desktop/src/practicumCodes.json` (salt + SHA-256 hashes only, committed) and the plain codes to `~/LES-practicum-codes.csv` (mode 600, outside the repo; never commit or share). It refuses to overwrite without `--force` (that invalidates every code already handed out).
- Locked: pre-filled work only (Home EXP 1–15 cards, lab examples lab1…lab15, engine experiments motor/traffic/counter/vibrms/vibalarm and ARM programs). The blank practicum from New project → Practicum needs no code (2026-12-24). A code is bound to one practicum and one class; entering it stores an unlock (with an integrity token) in localStorage. Records are exported from blank and code-unlocked practicums (`recordTarget` in `exportGate.ts`; ARM/VHDL source in `programSource.ts`) and print the student's own batch. Wrong codes slow down (30 s doubling after 5).
- Limits: offline deterrent, not tamper-proof; a code can still be shared by students. The desktop e2e now runs against an E2E build with generated test codes (see "E2E and the practicum lock" below).
- Onboarding asks for the batch (1–7) as its own question after sign-in ("Which batch are you in?", `Welcome.tsx`; no longer a dropdown on the start page), for guests and Google sign-in alike; a returning student has their class preselected and only confirms (2026-12-23); it is remembered locally (`les.userClass`). The practicum gate then accepts only that class's code, so another class's code is refused even for the right practicum. The desktop e2e onboarding step was edited to pick a class but has NOT been run.
- Admin panel (Admin button, local only): first use creates the admin username/password (min 10 chars, stored as a salted PBKDF2-SHA-256 hash, no default password). Shows students per class, unlocks, record exports (with register number), wrong codes, recent events, Copy CSV, Clear log. The log (`les.activity`, max 2000 events) is in this computer's localStorage only; it holds names/classes/practicum numbers, never source or circuits. It is NOT a central dashboard: collecting from all students' computers would need a server + consent and is not built. The password protects the screen, not the stored data.
- Central class-activity server (2026-12-23): `server/index.mjs` (Node 22, node:sqlite, no deps; README in `server/`) + host commands `telemetry_config` / `telemetry_send` (`src-tauri/src/telemetry.rs`; endpoint and key come only from the packaged `packaging/telemetry.json`, empty = off, https required except localhost) + client `src/activitySync.ts` (consent, cursor, batches of ≤100 events, flush on event/60 s) + onboarding agreement checkbox shown only when a server is configured. Footer shows "Class activity is shared with <host>" when active, else the old "Offline · no telemetry is sent". Verified: server unit/HTTP tests, Rust tests (119), curl ingest + login + dashboard against a real server process. NOT verified: the desktop app uploading through the Rust host to a live server (no GUI e2e run). The ingest key ships in installers (extractable): data is advisory. `src/telemetry.ts` is the unrelated circuit-measurement module; do not confuse the two.
- Central dashboard direction (2026-12-23): see `docs/superpowers/specs/2026-12-23-central-dashboard-design.md`. Done: Firestore rules for roles, class-scoped faculty access, consent, deletion, write-protected activity/enrollments/installs/crashes/audit, with 14 emulator tests (`npm run test:firebase`). NOT done: Vercel API, admin dashboard, desktop Firebase sign-in sync, claim-setting script, TTL/retention config, rate limits, crash reporting, announcements UI. Nothing deployed, no billing, nothing pushed. The shared-key path in `server/` is the self-hosted option only.

## Offline installers (2026-12-23)
- Bundle model: CI runs `tools/assemble-toolchains.mjs --platform <p>` natively on each OS (archives verified against `tools/deps.lock.json`, AVR core + 8 libraries installed with the pinned arduino-cli and proven by a real UNO compile), the tree is shipped as the Tauri resource `toolchains/` (`tauri.bundled.conf.json`), and `deps::bundled_root()` finds it next to the executable. No first-run download. `lohit-studio --self-test [out.json]` reports what is provisioned; the installer CI runs it after installing on Linux (deb + AppImage), Windows (silent NSIS) and macOS (dmg).
- Fixed on the way: the compile sandbox mounted its private `/tmp` AFTER the toolchain binds, which would hide toolchains in an AppImage (runs from /tmp/.mount_*). Now mounted first (test `private_tmp_is_mounted_before_toolchain_binds…`).
- Windows/macOS: compiling user code is OFF by default (`tools::run_confined` refuses with SANDBOX_UNAVAILABLE); Settings → "Compiling your own code" is an explicit, warned opt-in that runs the compiler unconfined. Linux keeps bubblewrap, no opt-out. Docs: `docs/user/installers.md`.
- **Pins pending**: the Windows/macOS wasi-sdk and binaryen archives publish no digest, so `deps.lock.json` has `PENDING-CI-PIN` for them (fails closed; the assemble script refuses them). Run the workflow with `mode: pin-hashes`, review the printed sha256, then pin them. Until then Windows/macOS builds stop at the assemble step.
- Signing: Tauri updater signing runs when the repo secrets `TAURI_SIGNING_PRIVATE_KEY(+_PASSWORD)` and variable `TAURI_UPDATER_PUBKEY` exist (they do). No GPG key (`GPG_PRIVATE_KEY`), Windows certificate or Apple certificate is configured, so those are NOT signed and `SIGNING-STATUS.txt` says so. `tools/stage-release.mjs` only marks code-signing from explicit flags set by a step that really signed.
- Not bundled (no portable official build or needs a runtime): ngspice, GHDL and qemu-system-arm on Windows/macOS; Python for the ARM/Unicorn engine on Windows/macOS (no interpreter is shipped). They show as unavailable in the Compilers tab.

## E2E and the practicum lock (2026-12-23)
- Why: the desktop E2E predated the lock and failed at "Pump motor" (Practicum 1). It now tests the lock for real instead of bypassing it.
- How: `npm run build:e2e` (= `node tests/e2e/build-e2e-app.mjs`; needs `source tools/les-dev-env.sh`) generates random test codes (`tests/e2e/e2e-codes.mjs`, same hashing as production), builds the frontend to `apps/desktop/dist-e2e` with `LES_E2E_CODE_TABLE` (switch: `apps/desktop/codeTableAlias.ts`, accepts only a table whose salt starts `e2e-test-salt-`, forces `dist-e2e`), and builds the app with its own cargo target `src-tauri/target/e2e-build` (so `cargo test` can no longer clobber the E2E binary). Test codes are in `target/e2e-build/codes.json` (mode 600, regenerated every build, git-ignored). The real codes (`~/LES-practicum-codes.csv`) are never read by tests.
- Suites: `npm run test:e2e` (`desktop.e2e.mjs`, 47 checks: its first new check unlocks all 15 practicums through the gate, then every old simulation assertion runs unchanged), `npm run test:e2e:lock` (`lock-export.e2e.mjs`, 19 checks: lock, delay, persistence, class change, circuit, code, Word export). `tests/e2e/harness.mjs` is the shared driver for new suites; `desktop.e2e.mjs` still carries its own copy of the helpers (follow-up: migrate it).
- Gate: `npm run test:release -- --full` builds the production config, fails if production `dist` contains the test marker, builds the E2E app, then runs both suites and the locale matrix. Result 2026-12-23 (exit 0, not a release approval): Node 503/503, motor 14, host 124, desktop E2E 4/4 runs x 47, lock+export 19/19, locale matrix 12/12; 2 network provisioning tests not run in the gate. Details: `docs/validation/capability-matrix.md`, last section.
- Findings kept as they are (documented, not changed): unlocks belong to the computer, not the guest; the wrong-code delay is per app session; choosing a locked lab example opens the (unmodified) workspace behind the dialog; switching practicum after building asks for confirmation. A project-list readiness race in the old projects check was fixed in the test (1 of 16 gate runs failed before).
- Unverified, unchanged: Google OAuth (needs the owner's client); Microsoft Word (only LibreOffice rendering by hand); Windows/macOS; any E2E on an installed installer build (installers carry the real table, so the suite refuses to drive them).
- Not done: `tools/stage-release.mjs` does not itself check the dist for the test marker (the release gate and `node tools/check-release-config.mjs` do). It now does refuse two bundle files with one release name.

## Installer packaging, local Linux verification (2026-12-23)
- Built and checked a real `.deb` with the bundled offline toolchains on this host (details and limits: last section of `docs/validation/capability-matrix.md`). Extracted package: `--self-test` complete; a UNO sketch (bundled arduino-cli/avr-gcc) and an ESP32 sketch (bundled WASI SDK, WebAssembly) compile and run with no compilers on PATH.
- Recipe used: `node tools/assemble-toolchains.mjs --platform linux-x86_64 --out build/bundled-toolchains --cache <dir>`; `npm --prefix apps/desktop run build`; `cd apps/desktop && cargo tauri build --bundles deb --config <tauri.bundled.conf.json>`; `dpkg-deb -x` to inspect without root; `node tools/stage-release.mjs <bundle-dir> <out> linux-x86_64` (use a CLEAN bundle dir).
- Test installer builds with every `LES_*` variable unset (`tools/les-dev-env.sh` sets `LES_WASM_ROOT`, which hides the bundled WASI SDK and makes ESP32 look uninstalled).
- Still open: AppImage cannot be built on this host (private WebKit sysroot); `build-installers.yml` never run; Windows/macOS pins (`PENDING-CI-PIN`), signing identities (GPG, Windows, Apple), updater signature not produced locally; `.deb` never installed via dpkg (no root). No push, publication or deployment was done.

