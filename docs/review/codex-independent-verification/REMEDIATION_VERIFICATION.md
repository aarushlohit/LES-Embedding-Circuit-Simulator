# Remediation Verification

Lohit Embedded Studio — Created by AarushLohit

16 December 2026 · master · a332a35059229dda91cbbb66f80614aafb8eb36f plus explicitly identified working changes

Historical references below come from the tracker and ../evidence/red. Old commits were not rebuilt. Current reruns are in evidence/release.log, storage.log, recovery.log and science.log. Historical evidence does not count toward the new totals.

|Task|Original IDs|Historical evidence|Current status|Scope|
|---|---|---|---|---|
|T01 C-locale startup|X-H1|T01-c-locale-before-fix.txt|Independently verified|Four locale configurations mounted the shell with a valid Intl locale. Formatting outside the tested shell remains unassessed.|
|T02 Graph error containment|X-H1, C-M5|T02-webkit-empty-plot-before-fix.txt|Partially verified|Lazy load, render boundary and frame errors inspected. No uncaught errors observed. A deliberate renderer failure was not injected.|
|T03 Empty/delayed/partial channels|X-H1|T03-T06-T07-telemetry-before-fix.txt|Partially verified|Existing delayed-series cases passed. New unit and provenance drift test initially failed and now passes.|
|T04 Historical motor flake|X-H1, C-M5|analysis in docs/validation/e2e-matrix-2026-12-16.md|Not reproduced|Historical intermittent failure absent in baseline matrix. Display visibility and early plot initialization remain hypotheses.|
|T05 E2E readiness/isolation|X-M10, C-M5|old script used fixed sleeps and the real HOME (see diff)|Independently verified|Fresh HOME, XDG, Downloads, WebDriver ports and Xvfb per run. Predicates, screenshots and runtime checks inspected. Baseline has 25 checks, not the historical 19.|
|T06 HDL integrity|X-H4, X-M7, C-H1|T06-vcd-before-fix.txt|Partially verified|Independent scalar GHDL probe reproduced nine raw states. Display decimation required a further gap fix. Signed vectors rely on explicit metadata.|
|T07 Timestamp integrity|X-M2, C-H3|T07-spice-timebase-before-fix.txt|Partially verified|Existing refusal tests passed. Inclusive range consumers lost a 60 s endpoint before the new fix. No sub-ns claim.|
|T08 Subprocess bounds/temp|X-H3, C-H2, C-L4|T08-subprocess-before-fix.txt, T08-analog-render-before-fix.txt|Partially verified|Host bounds, job admission, truncated output and process timeout tests passed. Interactive cancellation and full isolation unverified.|
|T09 IPC least privilege|X-H3|T09-ipc-acl-before-fix.txt|Partially verified|Manifest equality and live plugin denials passed. Main window only. Rechecked after adding three scoped commands.|
|T10 Project/export safety|X-H2, C-L4|T10-projects-before-fix.txt|Partially verified|Original tests passed. New interrupted-save fixture reproduced a blocked next save and now passes. Linux only.|
|T11 Licensing|X-H5, C-M6|not applicable (new capability)|Partially verified|Inventory ran. Handoff predicts seven missing notices. Current policy exempts one remaining missing text. No distribution clearance.|
|T12 Motor|X-M1, C-M2, C-M3, C-L1|T12-motor-before-fix.txt (+ T12-motor-red.rs)|Partially verified|Closed form and four load cases independently compared. Event tests rerun. No independent general proof for stick-slip.|
|T13 AVR|X-M3, C-M1, C-L6|T13-avr-before-fix.txt|Independently verified|Compiled blink timing and Z behavior confirmed. HEX refusal tests rerun. Other peripherals outside scope.|
|T14 ESP32 claims|X-M4, C-L5|wording diff in capability matrix|Independently verified|Actual QEMU boot and timers tested. GPIO and PWM retention and ADC completion unavailable. No timing parity.|
|T15 ARM/LPC2148|X-M5, X-M6, C-M4|T15-lpc2148-before-fix.txt|Partially verified|ARMv4T build attributes, fixture cross-checks and legacy GPIO tests rerun. ARM926 and selected manual checks only.|
|T16 Circuit parser|X-M9, C-L3|T16-circuit-before-fix.txt|Partially verified|Boundary, duplicate, BOM, metadata and unsupported-type tests rerun. Independent LED diagram parsed and round-tripped.|
|T17 TinyML|X-M8, C-L2|T17-tinyml-before-fix.txt|Partially verified|Host converter measured 0 versus 6 mismatches for single versus double rounding. Synthetic data only.|
|T18 Release gates|X-M10, C-L6|old probe output in commit diff|Partially verified|Gate and probe rerun. Added current-source and group checks plus CI prerequisite builds. Missing QEMU forced six skips and exit 1. Hosted runner unverified.|
