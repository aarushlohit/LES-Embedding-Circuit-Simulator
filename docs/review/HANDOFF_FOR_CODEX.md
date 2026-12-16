# Handoff for independent verification (Codex)

Lohit Embedded Studio — Created by AarushLohit. Corrective sprint by Claude, 16 December 2026, on branch `master`.
Commits 4abdf49 to HEAD. **Nothing here is independently verified.** Every claim below is the implementer's own, and each
one should be checked or refuted.

## Environment used
- Parrot 7.5 / Debian 13, amd64. The toolchains are in a private sysroot, so run `source tools/les-dev-env.sh` before
  anything else (see docs/validation/toolchains.md). sudo was not available.
- Desktop: Tauri 2.13 / WebKitGTK from the sysroot. The e2e runs on Xvfb (`xvfb-run`). The host's Wayland session was
  locked during the run, which stalls WebKit rendering (see T04).

## Reproduce
```
source tools/les-dev-env.sh
npm run test:release            # all TS/engine tests (any skip = FAIL), Rust suites, license check → docs/validation/test-results.json
npm run probe                   # inventory vs verified (reads test-results.json)
(cd apps/desktop && cargo tauri build --debug --no-bundle)
PATH=$HOME/.cargo/bin:$PATH npm run test:e2e         # one isolated run, artifacts in a temp dir (result.json, screenshots)
PATH=$HOME/.cargo/bin:$PATH npm run test:e2e:matrix  # 4 locale configs × 13 isolated runs
```
Red evidence (each test run against the unfixed code) is in `docs/review/evidence/red/`. To repeat a red run:
`git stash` or check out the parent of the fix commit, apply only the test file, and run it.

## Expected state that should FAIL, by design
- `npm run license:check` fails, so `test:release` fails at its last step. Seven shipped components have no license text
  in their packages (listed by the tool). This is an open release blocker, not a test bug.
- The CI `release-gate` job will fail on GitHub until a runner has every engine toolchain.

## Claims to verify, highest risk first
1. **T06/T03 graph integrity.** No unknown HDL state (U/X/Z/W/-) or AVR floating pin is plotted, counted in statistics or
   exported as a valid 0. Raw states survive into the CSV `raw` column. Try your own VCDs: wide vectors, `real` vars,
   duplicate names, malformed files.
2. **T07.** No SPICE result is converted with collided or shifted instants. Try τ between 10 µs and 100 µs: the policy
   threshold is 0.1% of the minimum step.
3. **T08/T09/T10 security.** Processes are bounded (output, time, file size, process group, environment). Only the 12
   allow-listed commands reach the host. Project paths are confined (symlinks, `..`, races), saves are transactional, and
   exports never overwrite. These are Unix-only implementations, with no Windows path.
4. **T12 motor.** Check the event-located stick/slip against your own piecewise solutions, especially repeated
   stick/slip within one step and reversal under external torque. The pump friction constants are assumptions.
5. **T15 LPC2148.** Check the model rules against UM10139 yourself. The excerpts used are in
   `docs/review/evidence/um10139-gpio-excerpts.md`. No explicit legacy byte-access rule was found, so the model reports
   non-word accesses instead of emulating them. That is an interpretation.
6. **T17 TinyML.** The reference uses **single rounding** because it matched TF 2.22's reference kernels exactly; double
   rounding did not (6/405). That choice was made by measurement and should be challenged. TFLM was not built.
7. **T13 AVR.** The exact cycle counts come from a hand count of the disassembly (header of `hex-and-timing.test.ts`).
   Recount them independently.
8. **T05/T04.** 52/52 isolated runs on Xvfb. The cause of the historical flake is not proven (two candidates are
   documented). Wayland, real GPUs and other distributions were not tested.
9. **T11 licensing.** This is declared metadata only, and it is not legal advice. Verify the MPL and Unicorn (GPL-2.0
   in-process) conclusions.
10. **T16 circuit, T14 ESP32, T18 gates.** As described in the tracker.

## Explicitly not done in this sprint (per instructions or out of scope)
No Firebase deployment and no new features. No student firmware execution: it stays disabled. No hardware flashing.
Telemetry contract v2 (sub-ns time) was not started. No Windows/macOS work. No TFLM build. No MCU↔FPGA co-simulation.
No AVR peripheral expansion beyond correcting the loader and timing.
