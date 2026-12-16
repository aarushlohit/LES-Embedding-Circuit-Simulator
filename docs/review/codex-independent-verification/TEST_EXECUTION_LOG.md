# Test Execution Log

Lohit Embedded Studio — Created by AarushLohit

16 December 2026 · master · a332a35059229dda91cbbb66f80614aafb8eb36f plus explicitly identified working changes

## Environment and chronology

master a332a35 was confirmed before and after testing. Original untracked .claude/ and docs/validation/test-results.json were preserved. RUSH_RAD_DEVELOPMENT.MD appeared during the review and was left alone. Contract tests ran first in a disposable local clone. Source tools/les-dev-env.sh in each shell. The default shell had Node 20.19.2 without npm. Used locally available Node 24.22.3 plus npm 10.9.2 unpacked privately from the npm registry and copied existing node_modules. No system installs. Offline Cargo compilation. Parrot 7.5 Debian 13.6 x86_64, AVR GCC 14.2.0, ARM GCC 14.2.1, Arduino CLI 1.6.0, ESP32 core 4.0.0, GHDL 5.0.1, ngspice 44.2, QEMU Xtensa 9.2.2 and ARM 10.0.13, Unicorn 2.1.4, TensorFlow 2.22.0, Tauri CLI 2.13.1 and Cargo 1.100.1. Full probe in evidence/final-probe.json.

Baseline labels contract, motor, mb, fw, arm, desktop, e2e, matrix, release, probe and suite use the isolated baseline. The two first contract checks skipped before compiling the CLI. Both passed in the full run. Generated SBOM changes explain the baseline dirty flag. The starting clone had clean tracked sources. Other labels cover incremental working changes. Red and interrupted intentionally tested the prior implementation. First revised matrix split into 3+3+3+4 repetitions per locale, one timeout after all assertions in batch 3. Stale test Node and Xvfb processes were terminated. Final teardown and rerun1–5 total 3+2+2+2+2+2 repetitions per locale. Baseline, first revision and final runs are separate populations.

Changedgate and changedprobe stopped before testing because the review checkout symlinked Cargo target to a directory outside tmpfs, which the new source hash tried to read as a file. Excluding the target symlink fixed that. Verifiedgate used the first revised checkout. Missing and missingprobe deliberately removed QEMU from that run. Lastgate and lastprobe used a fresh copy of the final changed paths in the baseline clone. Their source fingerprint matches the working tree. Build artifacts and toolchains are outside the hash. Final tested debug executable SHA-256 3e9266b85bc07c76c8d2d4042041df6ac008462c84f369cd7aec71d64cafe1d7. No new commit. The original in-tree test-results.json remains historical.

## Recorded runs

Each local label links to output. Durations include process launch. Logs contain temporary paths that need not persist. Firmware artifacts include blink.elf, blink.hex and seven ARM fixtures. Desktop output is target/debug/lohit-studio. Evidence includes exported chart, desktop screenshot, worker data, tests and matrix summaries. Raw generated engineering evidence is local only.

|Log|Command|Exit|ms|
|---|---|---:|---:|
|[contract](evidence/contract.log)|`node --test tests/contract/*.test.ts`|0|184|
|[motor](evidence/motor.log)|`cargo test --release --manifest-path engines/motor/Cargo.toml`|0|873|
|[mb](evidence/mb.log)|`cargo build --release --manifest-path engines/motor/Cargo.toml`|0|23|
|[fw](evidence/fw.log)|`npm run build:firmware`|0|208|
|[arm](evidence/arm.log)|`node engines/arm/build.mjs`|0|144|
|[red](evidence/red.log)|`node --test apps/desktop/test/telemetry.test.ts`|1|150|
|[desktop](evidence/desktop.log)|`cd apps/desktop && cargo tauri build --debug --no-bundle`|0|59334|
|[e2e](evidence/e2e.log)|`PATH="$HOME/.cargo/bin:$PATH" npm run test:e2e`|0|10202|
|[green](evidence/green.log)|`node --test apps/desktop/test/*.test.ts`|0|245|
|[newbuild](evidence/newbuild.log)|`cd apps/desktop && cargo tauri build --debug --no-bundle`|0|10063|
|[revised](evidence/revised.log)|`PATH="$HOME/.cargo/bin:$PATH" npm run test:e2e`|0|10762|
|[rust](evidence/rust.log)|`npm run test:rust`|0|6428|
|[interrupted](evidence/interrupted.log)|`cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml interrupted_before_pointer_commit`|101|1740|
|[release](evidence/release.log)|`npm run test:release`|0|239179|
|[probe](evidence/probe.log)|`npm run probe`|0|2628|
|[storage](evidence/storage.log)|`cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml`|0|9329|
|[projectbuild](evidence/projectbuild.log)|`cd apps/desktop && cargo tauri build --debug --no-bundle`|0|8773|
|[projectui](evidence/projectui.log)|`PATH="$HOME/.cargo/bin:$PATH" npm run test:e2e`|0|11751|
|[science](evidence/science.log)|`node docs/review/codex-independent-verification/independent.mjs`|0|557|
|[suite](evidence/suite.log)|`npm test`|0|215134|
|[finalbuild](evidence/finalbuild.log)|`cd apps/desktop && cargo tauri build --debug --no-bundle`|0|5666|
|[finalui](evidence/finalui.log)|`PATH="$HOME/.cargo/bin:$PATH" npm run test:e2e`|0|9414|
|[recovery](evidence/recovery.log)|`PATH="$HOME/.cargo/bin:$PATH" npm run test:e2e`|0|10491|
|[analytic](evidence/analytic.log)|`python3 docs/review/codex-independent-verification/motor.py`|0|83|
|[tiny](evidence/tiny.log)|`"$LES_PY" workers/ml/tinyml.py int8 >"$D/ml.json"`|0|16132|
|[contractpost](evidence/contractpost.log)|`node --test tests/contract/*.test.ts`|0|622|
|[changedfw](evidence/changedfw.log)|`npm run build:firmware && node engines/arm/build.mjs && cargo build --release --manifest-path engines/motor/Cargo.toml`|0|3705|
|[changedgate](evidence/changedgate.log)|`npm run test:release`|1|410|
|[changedprobe](evidence/changedprobe.log)|`npm run probe`|1|5409|
|[post](evidence/post.log)|`npm test`|0|253749|
|[matrix](evidence/matrix.log)|`PATH="$HOME/.cargo/bin:$PATH" npm run test:e2e:matrix`|0|558898|
|[bench](evidence/bench.log)|`xvfb-run -a -s "-screen 0 1600x1000x24" env -u WAYLAND_DISPLAY GDK_BACKEND=x11 python3 docs/review/codex-independent-verification/desktop-bench.py`|0|22901|
|[candidate2](evidence/candidate2.log)|`node tests/e2e/run-matrix.mjs 3 /tmp/tmp.ZFwVb9DiaQ/m2`|0|166540|
|[candidate1](evidence/candidate1.log)|`node tests/e2e/run-matrix.mjs 3 /tmp/tmp.ZFwVb9DiaQ/m1`|0|167596|
|[changedbuild](evidence/changedbuild.log)|`cd apps/desktop && cargo tauri build --debug --no-bundle`|0|108187|
|[candidate4](evidence/candidate4.log)|`node tests/e2e/run-matrix.mjs 4 /tmp/tmp.ZFwVb9DiaQ/m4`|0|209398|
|[verifiedgate](evidence/verifiedgate.log)|`npm run test:release`|0|271136|
|[verifiedprobe](evidence/verifiedprobe.log)|`npm run probe`|0|3675|
|[candidate3](evidence/candidate3.log)|`node tests/e2e/run-matrix.mjs 3 /tmp/tmp.ZFwVb9DiaQ/m3`|1|371863|
|[teardown](evidence/teardown.log)|`node tests/e2e/run-matrix.mjs 3 /tmp/tmp.ZFwVb9DiaQ/teardown`|0|120556|
|[missing](evidence/missing.log)|`LES_QEMU_XTENSA=/nonexistent/les-absent npm run test:release`|1|55095|
|[missingprobe](evidence/missingprobe.log)|`LES_QEMU_XTENSA=/nonexistent/les-absent npm run probe`|0|4344|
|[rerun1](evidence/rerun1.log)|`node tests/e2e/run-matrix.mjs 2 /tmp/tmp.ZFwVb9DiaQ/r1`|0|107493|
|[rerun3](evidence/rerun3.log)|`node tests/e2e/run-matrix.mjs 2 /tmp/tmp.ZFwVb9DiaQ/r3`|0|106437|
|[rerun2](evidence/rerun2.log)|`node tests/e2e/run-matrix.mjs 2 /tmp/tmp.ZFwVb9DiaQ/r2`|0|107679|
|[rerun5](evidence/rerun5.log)|`node tests/e2e/run-matrix.mjs 2 /tmp/tmp.ZFwVb9DiaQ/r5`|0|104669|
|[rerun4](evidence/rerun4.log)|`node tests/e2e/run-matrix.mjs 2 /tmp/tmp.ZFwVb9DiaQ/r4`|0|105675|
|[lastgate](evidence/lastgate.log)|`npm run test:release`|0|238637|
|[lastprobe](evidence/lastprobe.log)|`npm run probe`|0|4034|
