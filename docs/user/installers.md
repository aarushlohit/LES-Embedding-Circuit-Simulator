# Installing Lohit Embedded Studio (offline installers)

One installer per platform. Everything the app needs is inside it: no terminal, no first-run downloads.

| Platform | File | What is inside |
|---|---|---|
| Windows 11 x64 | `LES-<version>-windows-x64-setup.exe` (NSIS, includes the WebView2 runtime) | arduino-cli + AVR core + 8 approved libraries, WASI SDK (ESP32 mode), Binaryen, Unicorn |
| Linux x64 | `LES-<version>-linux-amd64.deb`, `LES-<version>-linux-x86_64.AppImage` | the same; compiling runs in a bubblewrap sandbox |
| macOS Apple Silicon | `LES-<version>-macos-arm64.dmg` | the same |
| macOS Intel | `LES-<version>-macos-x64.dmg` | the same |

## Verify what you downloaded
1. Compare the SHA-256: `sha256sum <file>` (Linux), `shasum -a 256 <file>` (macOS), `Get-FileHash <file>` (Windows) against `SHA256SUMS`.
2. If a `.asc` file is published: `gpg --verify <file>.asc <file>` (only present when the publisher's GPG key signed the release).
3. The in-app updater only installs updates signed with the publisher's updater key.

`SIGNING-STATUS.txt` next to the downloads says exactly which files carry which signatures. **Windows and macOS installers are not code-signed unless that file says so**: Windows SmartScreen / macOS Gatekeeper will warn on first run (Windows: More info → Run anyway; macOS: right-click → Open). That is expected for unsigned builds.

## What works where
| Feature | Linux | Windows 11 | macOS |
|---|---|---|---|
| Circuit simulator, interpreted sketches, Graph Studio, practicum mode | yes | yes | yes |
| Bundled lab examples | yes | yes | yes |
| Compile your own AVR / ESP32 (WASM) code | yes, inside bubblewrap | **off by default** | **off by default** |
| Other engines (ngspice, GHDL, ARM/Unicorn, QEMU) | see Compilers tab | see Compilers tab | see Compilers tab |

### The Windows/macOS sandbox limitation
Linux isolates the compilers with bubblewrap (no network, no access to your files). Windows and macOS have no equivalent in this release, so **compiling code you write is disabled by default there**. You can switch it on in Settings → "Compiling your own code"; the compiler then runs without isolation, with a cleared environment and a time limit. Only do that for code you trust. LES does not claim secure execution of arbitrary code on Windows or macOS.

On Linux, install `bubblewrap` (the `.deb` declares it; AppImage users install it from their distribution).

## Self-test
`lohit-studio --self-test [report.json]` prints (or writes) what the installer provisioned and exits 0 only when the bundled compilers are all in place. The installer CI runs it on every platform after installing.
