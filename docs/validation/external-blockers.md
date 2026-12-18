# External blockers and unrun items (after the d86a6d2 remediation)

Lohit Embedded Studio — Created by AarushLohit. Not production-ready. Nothing here was pushed or deployed.

| Item | State | Why it is not done locally |
|---|---|---|
| Signed installer / updater | **not implemented** | Needs the owner's release signing identity (Tauri updater minisign key, Windows code-signing cert, Apple Developer ID) and an update endpoint. A development ed25519 key signs the offline bundle only (`packaging/offline-bundle.pub`); it is not a release identity. |
| Google sign-in | **owner action** | Requires the owner's Google Cloud OAuth desktop client and Firebase project; setup and flow are in `docs/user/google-oauth-setup.md`. No credential exists in the repository. |
| AppImage | **diagnosed; see result in capability matrix** | Three independent host causes, none in the app: (1) FUSE-less host: linuxdeploy needs `APPIMAGE_EXTRACT_AND_RUN=1`; (2) umask 007 leaves the AppDir unreadable by others and the AppImage plugin refuses it: build with `umask 022`; (3) the Nix profile's uutils `cp` (0.8.0) shadows GNU cp and fails `cp -a --parents` ("are the same file") inside linuxdeploy-plugin-gtk: put GNU cp first on PATH (a shim directory holding only a symlink to `/usr/bin/cp`; putting all of `/usr/bin` first would also swap the Rust toolchain). The step is also slow (hundreds of libraries, one `dpkg-query` each, several minutes), not hung. Recipe: `PATH=/usr/bin:$PATH umask 022; APPIMAGE_EXTRACT_AND_RUN=1 NO_STRIP=1 cargo tauri build --bundles appimage`. Patchelf messages for the static ARM fixture ELFs are harmless warnings. |
| Windows / macOS | **untested, compilers refused** | No host. The OS-level compile sandbox exists only for Linux (bubblewrap); elsewhere student compilation fails closed. `ci.yml` `bundles` job is preparation only. |
| Windows/macOS toolchain hashes | **not pinned** | `tools/deps.lock.json` has linux-x86_64 only; official artifact hashes for other platforms must be pinned from the publishers. |
| Clean-machine online provisioning | **unrun** | Network lane (`LES_TEST_NETWORK=1`), excluded by instruction; reported as `LES-UNRUN-NETWORK` by the gate. |
| Faculty approval | **none** | Every manifest `reviewerSignOff` is null. The Exp 2 immediate-alarm variant, Exp 8 assembler warning and Exp 13 printed discrepancy need faculty decisions. |
| Closed-loop MCU-FPGA co-simulation | **implemented, epoch-based (not cycle-lock-step)** | `closedLoopRun` in `engines/vhdl/cosim.ts`: the MCU's own clk/rst pin edges feed the real GHDL counter and its q feeds back, with a documented one-epoch feedback latency and an O(n²) replay cost. A true lock-step GHDL process (VPI/stdin) with sub-epoch feedback is not done; only the 4-bit counter is wired. |
| Firebase | **rules only, emulator-tested** | No cloud project, auth flow, Cloud Functions or admin dashboard; staging-project tests need the owner's project. |
| TensorFlow Lite Micro, Xtensa machine code, eight-hour soak, real hardware | **not done** | Out of Phase 1 scope or need hardware/time. |
| Legal clearance of redistribution | **not established** | Declared-metadata inventory only; counsel review required (docs/legal/LICENSING_REVIEW.md). |
