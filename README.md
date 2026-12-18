# Lohit Embedded Studio (LES)

**Created by AarushLohit**

An offline-first desktop studio for learning embedded systems. You wire a circuit, write firmware, and run it against simulated boards and parts. You see the results as live readouts and graphs.

> **Status: alpha (0.1.0-alpha). Not production-ready.** Local verification only. There is no signed installer, no independent security audit, and no faculty sign-off yet. See [Known limits](#known-limits).

## What it does

- **Boards:** Arduino UNO and ESP32 DevKit V1. Sketches run in an interpreter, as compiled WebAssembly, or as real AVR code, depending on the mode.
- **Circuit editor:** drag parts, draw wires, and get AutoFix suggestions that never rewrite your firmware.
- **Parts:** LED, RGB LED, 7-segment, LCD1602, push button (momentary or latch), potentiometer, buzzer, servo, DC motor, resistor, capacitor, diode, NPN and NMOS, temperature, soil-moisture, vibration, TMP36, BMP280 and SHT31 sensors, a 4-bit counter and a signal generator.
- **Live controls:** click a part to get a properties bar with − and + steppers (resistors step through the E12 series), sliders and knobs for sensor inputs, and manual overrides where useful.
- **Honest readouts:** each value is badged *simulated*, *firmware*, *input* or *MANUAL*, so a manual override is never mistaken for a measurement. Overrides get separate "(manual)" graph channels.
- **Graphs:** GPIO voltages, serial plotter, per-part measurements, motor speed and current, RC charging and HDL waveforms.
- **HDL co-simulation:** a real GHDL counter drives the simulated ESP32 bus, open-loop or in an epoch-based closed loop.
- **Projects:** autosaved recovery drafts, `.lesproj` archives, and an offline guest profile.

## Requirements (Linux x86-64)

- Node 22 and npm
- Rust (stable) and `cargo tauri` 2.x
- WebKitGTK 4.1 and GTK3 development packages
- `bubblewrap` (compilers refuse to run without it)
- Optional: GHDL (HDL labs), clang and wasm-opt (WebAssembly compile), avr-gcc toolchain

Use `tools/les-dev-env.sh` to point the build at a private toolchain directory:

```sh
source tools/les-dev-env.sh
```

## Build and run

```sh
npm ci
npm --prefix apps/desktop run build
cd apps/desktop && cargo tauri build --debug --no-bundle
./src-tauri/target/debug/lohit-studio
```

Packages:

```sh
cargo tauri build --bundles deb
# AppImage needs three host workarounds, see docs/validation/external-blockers.md:
#   umask 022; APPIMAGE_EXTRACT_AND_RUN=1 NO_STRIP=1; GNU cp first on PATH
cargo tauri build --bundles appimage
```

## Tests

```sh
npm test                                              # Node tests (TypeScript + contract)
cargo test --release --manifest-path engines/motor/Cargo.toml
cargo test --release --manifest-path apps/desktop/src-tauri/Cargo.toml
npm run test:e2e                                      # desktop E2E (needs Xvfb/WebDriver)
npm run test:release -- --full                        # full local gate
```

The gate lists skipped and unrun tests honestly. It prints **"LOCAL GATE PASSED (this is not a release approval)"** and the reasons the build is not release-eligible. Unrun tests are never counted as passed.

## Security model

- Student code compiles inside a **bubblewrap** sandbox: read-only system, only the job directory writable, no network, process tree killed at the deadline. It **fails closed** if the sandbox is unavailable.
- No source, circuits or measurements are uploaded. The only network use is the optional one-time library and toolchain provisioning, from signed, pinned manifests.
- The offline bundle is **ed25519-signed** and re-hashed on import.
- Firebase rules are default-deny and tested on the local emulator. There is no cloud project yet.
- AutoFix is rule-based. No generative AI is used, and student firmware is never rewritten.
- No hardware flashing in Phase 1.

## Sign-in

The app opens on a start page. **Continue as guest (offline)** asks for a name, keeps it on this computer only, and opens the dashboard with "Welcome, <name>!". **Continue with Google is not available yet.** It needs the owner's OAuth client. See [docs/user/google-oauth-setup.md](docs/user/google-oauth-setup.md).

## Releases and updates

The release workflow is manual and artifact-only: it never creates a release or tag. The update channel (GitHub Releases `latest.json`) and signing configuration are described in [docs/release/SIGNED_RELEASE.md](docs/release/SIGNED_RELEASE.md). Production keys live outside the repository, and signing keys are never committed.

## Known limits

- Linux only. Windows and macOS are untested.
- The signed installer and updater are not finished. No release has been published.
- The closed-loop HDL co-simulation has a one-epoch feedback delay, and only the 4-bit counter is wired.
- The online provisioning tests are not run in the local gate.
- Licensing is declared-metadata only, not legal clearance.

Full list: [docs/validation/external-blockers.md](docs/validation/external-blockers.md). Test results: [docs/validation/capability-matrix.md](docs/validation/capability-matrix.md).

## Documentation

- `HANDOFF.md`: current state and next steps
- `LES_MASTER_BLUEPRINT.md`: authoritative specification
- `docs/validation/`: capability matrix, blockers, test records
- `docs/legal/`: third-party notices and licensing review

## Credit

**Lohit Embedded Studio — Created by AarushLohit**
GitHub: [@aarushlohit](https://github.com/aarushlohit)
