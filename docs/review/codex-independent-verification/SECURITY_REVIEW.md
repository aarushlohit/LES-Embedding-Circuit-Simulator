# Security Review

Lohit Embedded Studio — Created by AarushLohit

16 December 2026 · master · a332a35059229dda91cbbb66f80614aafb8eb36f plus explicitly identified working changes

## Reviewed boundaries

Scope is local configuration and reruns of existing defensive regressions. No offensive testing, network probing, credential access or security certification.

- IPC. apps/desktop/src-tauri/src/lib.rs, build.rs and capabilities/default.json enumerate main-window commands. ACL tests compare all three. The revised host adds export_png, export_context and project_manage. WebDriver observed allowed About and denied event/window plugin calls. This does not exhaust command contexts.
- Storage. projects.rs:1–13 describes relative directory handles, locks and pointer commits. Tests include refused symlinks, concurrent saves, interrupted generation recovery and collision handling. See LES-05. New Trash moves directories without replacement. Local WebKit storage now contains one circuit draft. No claim of encryption or durable fsync for the draft. Shared lab accounts require separate OS profiles and a retention policy.
- Archives. lesproj.rs:233 onward checks size, paths, duplicates, schema and hashes. Existing rejection and roundtrip fixtures passed. No automatic execution path was used. Only the supported JSON set survives. Preserve source archives.
- Execution. tools.rs:10,64,112–151 limits jobs to two and retained output to 8 MiB per stream, applies Unix limits and terminates timed-out process groups. Tests exercise normal, oversized and timed-out work. arm_run.rs:33–42 restricts fixture IDs. Desktop blink uses bundled firmware. No OS isolation proof, network denial verification, interactive cancellation campaign or general authorization to run student code. Keep arbitrary compilation disabled.
- CSP. tauri.conf.json:15–17 limits resources and IPC, freezes prototypes and restricts frames. Runtime enforcement and complete untrusted-content handling were not independently established. Dependency checks here were local inventory and repository tests. No new advisory, secret or external scanner result is asserted.
- Privacy and operations. No instrumented traffic audit, broad log redaction test, stored credential audit or secure-update test. No Firebase deployment, production credentials, analytics queue, crash ingestion, admin notifications or signed release path verified. Keep cloud features disabled. Require consent and deletion tests before any collection. No project data should leave the host.

Risk decisions and recommended work are recorded under LES-05 through LES-09 and RELEASE_READINESS. Passing current tests does not establish isolation.
