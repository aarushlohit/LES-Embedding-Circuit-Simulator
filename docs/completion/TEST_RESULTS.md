# Test Results

Lohit Embedded Studio — Created by AarushLohit

Actual runs by the completion agent, 2026-12-16, Linux x64 (Parrot, kernel 7.2.11), dev toolchains via `source tools/les-dev-env.sh`. Commit under test: 110570c (master).

|Run|Command|Result|Duration|
|---|---|---|---|
|Firmware|`npm run build:firmware`; `node engines/arm/build.mjs`|built (exp07/07dot/08/08u/09/11/lpcmodel)|<1 s|
|Release gate|`npm run test:release`|node 182/182 passed, 0 skipped, 0 failed; les-motor cargo (release) ok; desktop-host cargo ok; license check ok. RELEASE GATE PASSED|3m43s|
|Desktop build|`npm run build` + `cargo tauri build --debug --no-bundle`|ok|13 s|
|Desktop E2E (real app, Xvfb, tauri-driver)|`npm run test:e2e`|29/29 checks passed|13 s|

Not re-run this session: 52-run locale matrix (`npm run test:e2e:matrix`), `npm run probe`. Codex recorded 52/52 earlier; treat as reported, not re-verified, until re-run.

## After Graph Studio scatter/log work
|Run|Result|
|---|---|
|`node --test apps/desktop/test/*.test.ts` + `tsc --noEmit`|54/54 pass, tsc clean|
|Rebuilt debug app + `npm run test:e2e`|29/29|
