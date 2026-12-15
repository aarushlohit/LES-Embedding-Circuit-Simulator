# Licensing and redistribution review (T11)

Created by AarushLohit. This is an **engineering review by Claude (implementer), not legal advice**. It has not been
independently verified. Decisions marked **OWNER** need the product owner and, before any public release, qualified counsel.
Rule followed: *do not assume all dependencies can legally be bundled.*

## LES itself
LES source is proprietary (`"license": "UNLICENSED"` in both package.json files; Rust crates `lohit-studio` and `les-motor`
declare no license and are not published). Nothing in this sprint changes that. Product name and "Created by AarushLohit"
are unchanged.

## How the inventory is produced
`npm run license:check` runs `tools/license-inventory.mjs --check`, which writes to `docs/legal/generated/`:
- `desktop-linux.cdx.json`: a CycloneDX 1.5 SBOM of the **shipped** Linux desktop artifact. This covers normal-edge Rust
  dependencies reachable on Linux targets, the runtime npm dependencies of `apps/desktop`, and the firmware components
  linked into the bundled `blink.hex`.
- `inventory.json`: the same list with the policy result per component.
- `THIRD_PARTY_NOTICES.txt` (gitignored, about 2 MB, regenerated for each release): license files copied verbatim from each
  component's package.

The policy lives in `tools/license-policy.json`. Licenses on the permissive list pass, with notices required. Anything else
needs a recorded `reviewed` entry. The check fails on any unreviewed license **and** on any component without license text.

## Result on 2026-12-16 (commit containing this file)
- Shipped: 241 cargo crates, 6 npm packages (react, react-dom, scheduler, uplot, avr8js, @tauri-apps/api), and 2 firmware
  components.
- All declared licenses resolve to permissive options, except **5 MPL-2.0 crates**: cssparser, cssparser-macros,
  dtoa-short and selectors (from Servo, pulled in through Tauri's HTML tooling) and option-ext (through dirs). Review
  decision: they are used unmodified. MPL-2.0 is file-level copyleft and does not extend to LES code. Obligations are to
  reproduce the license and to tell recipients where the source of those exact versions is available (the SBOM gives
  crates.io purls). If those files are ever modified, the modifications must be published under MPL-2.0.
- One crate (r-efi) offers `MIT OR Apache-2.0 OR LGPL-2.1-or-later`. The MIT option is used.
- **`--check` currently FAILS (release blocker, open).** License text could not be found in the packaged sources of
  alloc-stdlib, dlopen2, dlopen2_derive, libappindicator-sys, r-efi and selectors, nor for avr-libc. Each text must be
  obtained from its upstream repository and added before any release. Declared metadata was not independently checked
  against source headers.

## Per-artifact redistribution obligations

| Artifact | Contents | Status / obligations |
|---|---|---|
| Desktop binary `lohit-studio` (Linux) | Statically linked Rust crates above; embedded JS bundle; bundled `blink.hex` | Ship THIRD_PARTY_NOTICES (complete it first) and the MPL source-availability statement. avr-libc's BSD notice is required for `blink.hex`. libgcc is covered by the GCC Runtime Library Exception 3.1. |
| System libraries (dynamically linked, **not bundled** by `--no-bundle`) | WebKitGTK and JavaScriptCore (LGPL-2.1 / BSD), GTK3, GLib, libsoup (LGPL-2.1+); libayatana-appindicator loaded through dlopen | No obligation while the distribution's packages are used. **If an AppImage or another bundle includes them**, LGPL duties apply: notice, source for those libraries, and the ability to relink or replace them. **OWNER** decision before choosing a bundle format. |
| ngspice (external process) | Mostly BSD-3-Clause. Debian's copyright file also lists GPL-2+, LGPL-2, BSD-4-clause and PostgreSQL parts | Not distributed by LES today (found on PATH / dev sysroot). Bundling requires a per-file review of which parts are included, plus notices; BSD-4 advertising clauses need checking. **OWNER** |
| GHDL (external process) | GPL-2+ compiler and runtime (plus MIT/Apache/LGPL parts) | Not distributed by LES. LES only invokes it as a separate program and exchanges VHDL source and VCD text. The simulation executables GHDL builds link its runtime, but they are created on the user's machine and never distributed by LES. Bundling GHDL means distributing GPL binaries with corresponding source (or a written offer). **OWNER** |
| QEMU, including the Espressif fork (external process) | GPL-2.0 | Not distributed. Same separate-program model. Bundling requires a GPL source offer for the exact build. **OWNER** |
| Unicorn 2.1.4 (Python module in `venv-emu`) | GPL-2.0 | **Highest risk.** `engines/arm/unicorn_run.py` imports Unicorn **in-process**. Distributing that script together with Unicorn would likely make the combination subject to GPL-2.0. Options: keep it development/validation-only (the current state, not shipped); release that runner separately under a GPL-compatible license; or replace it. It must not be bundled with the proprietary app without an **OWNER** decision. |
| TensorFlow 2.22 (Python, development venv) | Apache-2.0, plus its own large dependency tree | Not shipped. TinyML artifacts produced from it (`.tflite` model files) are LES data. A future TFLM runtime would need its own review. |
| avr-gcc, avr-libc, arduino-cli (toolchains) | GPL-3 with exceptions / BSD / GPL-3 | Not shipped. Student firmware compilation is disabled (Phase 1). |
| Firebase SDKs | Apache-2.0 | Not in the Phase 1 bundle. Review when added. |

## Protecting LES IP
- No GPL code is linked into the shipped binary (verified by the inventory above, which contains no GPL-only license).
- GPL engines are used only as separate executables with documented data formats. That boundary must be preserved: do not
  link libghdl, libngspice or Unicorn into the Rust host or the UI without a new review.
- `tools/license-inventory.mjs --check` should be a release gate (T18), so that a new copyleft dependency cannot enter
  unnoticed.
