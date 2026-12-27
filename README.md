# Lohit Embedded Studio (LES)

**Created by AarushLohit**

A desktop simulator for learning embedded systems. Wire a circuit, write the firmware, press Start, and watch the parts, the serial monitor and the graphs respond. It works offline.

**[Read the 15 practicum tutorials](https://aarushlohit.github.io/LES-Embedding-Circuit-Simulator/)**: circuit, code, real simulator output and a ready-made AI prompt for each one.

![An ESP32 irrigation pump running in the simulator, with the serial monitor, a graph and the parts drawer](docs/screenshots/simulator.jpg)

> **Status: 0.1.0-alpha.** Developed and tested on Linux x86-64. No release has been published yet. See [Known limits](#known-limits).

## What it does

- **Boards:** Arduino UNO R3 and ESP32 DevKit V1, alone or together in one circuit.
- **Real compilers:** UNO sketches are compiled by avr-gcc and run on an ATmega328P emulator. ESP32 sketches are compiled by clang to WebAssembly (not ESP32 machine code). A small interpreter is there when no compiler is installed. The app always shows which one is running.
- **Circuit editor:** drag parts, draw wires, edit `diagram.json`, and check the circuit for mistakes. The checker is rule-based and never changes your code.
- **Parts:** LEDs, 7-segment, LCD1602, buttons, potentiometer, buzzer, servo, DC motor, resistor, capacitor, diode, NPN and MOSFET transistors, and soil, temperature, vibration, TMP36, BMP280 and SHT31 sensors.
- **More engines:** ARM assembly (Unicorn, QEMU), VHDL (GHDL) and RC circuits (ngspice).
- **Graphs:** pin voltages, serial plotter, part measurements and logic waveforms, each labelled with where the numbers come from.
- **15 practicums for 25CS211 Embedded Systems:** opened with a batch code, with a Word record export after a successful run. The procedure, observations, results and conclusions are drafted from that run, and can be edited before saving.
- **Exam mode:** no login and no codes. The candidate picks one of the 15 practicums, or types the examiner's own question, starts from an empty board, and exports an examination report (.docx) with circuit, program, output and a marks table. Finishing the exam erases the work from the computer.
- **Projects:** several source files per project, autosave and recovery, recent projects, trash with undo, and portable `.lesproj` files.
- **Two looks:** Chalkboard and Paper.

![The Simulator page before anything is open: recent projects and the practicum list](docs/screenshots/start.jpg)

## Build and run (Linux)

You need Node 22, Rust (stable) with `cargo tauri` 2.x, the WebKitGTK 4.1 and GTK 3 development packages, and `bubblewrap`. The compilers can be installed from the app's **Compilers** page. GHDL, ngspice and QEMU are optional.

```sh
npm ci
npm run build:firmware
cd apps/desktop
cargo tauri build --debug --no-bundle
./src-tauri/target/debug/lohit-studio
```

To make a `.deb`, first generate the licence notices that ship inside it:

```sh
node tools/license-inventory.mjs
cd apps/desktop && cargo tauri build --bundles deb
```

## Tests

```sh
npm test                        # TypeScript and contract tests
npm run test:rust               # motor model and desktop host
npm run build:e2e               # test build of the app, needed by the next two
npm run test:e2e                # the real app, driven through its window
npm run test:e2e:lock           # practicum lock and Word export
```

Tests that need a missing tool are reported as skipped, never as passed.

## Where things are

| Folder | Contents |
|---|---|
| `apps/desktop` | the app: React interface, Rust host in `src-tauri` |
| `packages` | circuit model, simulator, graphs, signal processing, data contract |
| `engines` | AVR, ESP32, WebAssembly, ARM, VHDL, analog and motor engines |
| `website` | the tutorial site; `website/deploy.sh` tests, builds and publishes it |
| `server`, `firebase` | optional class-activity server and database rules, off by default |
| `tests`, `tools` | end-to-end and security tests, build and release tools |

## Privacy and security

- Your code, circuits and measurements never leave the computer.
- Guest login keeps your name on this computer only. Google login opens your own browser.
- Class activity (name, batch, practicum numbers, register number on export, times) is shared only by builds that an institution configures, and only after the student agrees. The official installers send it to the project's Firebase; admins see it in the Admin panel. A build made from this repository has it off.
- On Linux, sketches are compiled in a `bubblewrap` sandbox with no network. Without the sandbox, compiling is refused.
- `firebase/firebase-config.json` holds a Firebase web key. Such keys identify a project and ship inside every client; access is decided by `firebase/firestore.rules`, which deny by default.

## Known limits

- macOS is untested. Windows 11 is supported through an unsigned MSI built by `.github/workflows/windows.yml`; its compilers run in a Windows AppContainer sandbox.
- There is no signed installer and no published release, so automatic updates are off.
- Google login has not been checked end to end in a released build.
- The practicum texts have not been reviewed by faculty.
- Results come from simulation, not from physical hardware. Timing is modelled and is not cycle-accurate on ESP32.
- There has been no independent security audit.

## Licence

LES is released under the [MIT License](LICENSE). Third-party parts keep their own licences.

## Third-party software

LES uses avr8js, uPlot, React and Tauri, and the Gochi Hand and Patrick Hand fonts (SIL OFL 1.1). Licence texts are in `docs/legal/license-texts` and `apps/desktop/public/font-licenses.txt`.

## Author

**Lohit** ([@aarushlohit](https://github.com/aarushlohit)): Ethical Hacker, FDE, Opensource Dev, 2nd year Student @ Karunya, Aspiring CEO!
