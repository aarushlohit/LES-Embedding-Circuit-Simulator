# External blockers and unrun items (after the d86a6d2 remediation)

Lohit Embedded Studio — Created by AarushLohit. Not production-ready. Nothing here was pushed or deployed.

| Item | State | Why it is not done locally |
|---|---|---|
| Signed installer / updater | **not implemented** | Needs the owner's release signing identity (Tauri updater minisign key, Windows code-signing cert, Apple Developer ID) and an update endpoint. A development ed25519 key signs the offline bundle only (`packaging/offline-bundle.pub`); it is not a release identity. |
| AppImage | **not produced** | `cargo tauri build --bundles appimage` downloads linuxdeploy; on this host the plugin step hangs without output (FUSE-less extract-and-run) and was stopped. The DEB builds and was inspected. |
| Windows / macOS | **untested, compilers refused** | No host. The OS-level compile sandbox exists only for Linux (bubblewrap); elsewhere student compilation fails closed. `ci.yml` `bundles` job is preparation only. |
| Windows/macOS toolchain hashes | **not pinned** | `tools/deps.lock.json` has linux-x86_64 only; official artifact hashes for other platforms must be pinned from the publishers. |
| Clean-machine online provisioning | **unrun** | Network lane (`LES_TEST_NETWORK=1`), excluded by instruction; reported as `LES-UNRUN-NETWORK` by the gate. |
| Faculty approval | **none** | Every manifest `reviewerSignOff` is null. The Exp 2 immediate-alarm variant, Exp 8 assembler warning and Exp 13 printed discrepancy need faculty decisions. |
| Closed-loop MCU-FPGA co-simulation | **not implemented** | Only open-loop (pulse schedule known in advance, reset low). MCU-driven clock/reset would need a lock-step GHDL process. |
| Firebase | **rules only, emulator-tested** | No cloud project, auth flow, Cloud Functions or admin dashboard; staging-project tests need the owner's project. |
| TensorFlow Lite Micro, Xtensa machine code, eight-hour soak, real hardware | **not done** | Out of Phase 1 scope or need hardware/time. |
| Legal clearance of redistribution | **not established** | Declared-metadata inventory only; counsel review required (docs/legal/LICENSING_REVIEW.md). |
