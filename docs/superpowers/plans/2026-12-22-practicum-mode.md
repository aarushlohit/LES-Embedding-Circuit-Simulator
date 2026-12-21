# Practicum Mode, Record Export and Wire-Drop Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Students pick Practicum 1–15 from New project, see the step-by-step procedure in the Info tab on an empty workspace, and export a faculty-template `.docx` record that contains their own circuit and code plus name and register number; and wires land on the pin they are dropped on.

**Architecture:** Practicum text is static data (`practicum.ts`). The record is the template's own OOXML parts, extracted once into `apps/desktop/src/record/template/`, with `word/document.xml` regenerated per practicum by a pure TS function and zipped by a small store-only zip writer (no new dependency, works offline and in browser preview). The circuit diagram is the canvas SVG rasterised to PNG; the file is saved via a new Tauri raw-bytes command (like `export_png`) or a browser download.

**Tech Stack:** TypeScript/React (Vite), node:test, Tauri 2 (Rust), OOXML.

**Spec:** `docs/superpowers/specs/2026-12-22-practicum-mode-design.md`

## Global Constraints

- Product name "Lohit Embedded Studio" and credit "Created by AarushLohit" unchanged.
- No premade circuit and no premade code in practicum mode: circuit empty, sketch exactly `void setup() {\n  \n}\n\nvoid loop() {\n  \n}\n`.
- Never present simulated/model output as firmware or hardware results; Observations, Results, Interpretation, "Actual resources/procedure" stay "To be filled by the student".
- No generative AI; nothing uploaded; no new runtime dependencies; no hardware flashing.
- Register number pattern: starts with `URK` followed by letters/digits (example `URK25CS6024`); name and register number are the only values asked at export.
- Contract tests first; record ACTUAL results in `docs/validation/capability-matrix.md`; never mark unrun tests passed.
- Run tests with `npm test` (and `npm run test:rust` for the Rust command).

## Review Focus

- Register number with lowercase `urk…`, spaces, or empty name: export blocked with a clear message (Task 3).
- Student code containing `<`, `&`, `"`, tabs, very long lines, non-ASCII: document stays well-formed and verbatim (Task 5).
- Empty circuit at export: record says "No circuit was drawn" instead of a blank/broken image (Task 6).
- Multiple source files / second board sketch (`extra`): all appended, each under its file name (Task 5).
- Practicum switched after circuit drawn: New-project practicum picker warns before discarding the current circuit/code (Task 4).

---

### Task 1: Wire-drop bug — reproduce, then fix

**Files:**
- Modify: `apps/desktop/src/CircuitView.tsx`
- Create (if the cause is in snapping/routing logic): `apps/desktop/src/wireDrop.ts`
- Test: `apps/desktop/test/wireDrop.test.ts`

**Interfaces:**
- Produces: `nearestPin(points: {ref: PinRef; x: number; y: number}[], x: number, y: number, snap: number, ignore?: PinRef): PinRef | null` (pure; `CircuitView` calls it instead of its inline closure).

- [ ] **Step 1: Reproduce.** Use the `browser-automation` skill on `npm run dev` (apps/desktop): add an ESP32 and a far-away part, drag a wire from a pin to a pin across the canvas at several zoom levels and after panning/part-dragging, and record where the wire ends versus the release point (committed wire and the preview). Write the observed cause in the commit message.
- [ ] **Step 2: Write the failing test** `wireDrop.test.ts` for the cause found, minimum cases: `nearestPin` returns the pin nearest the release point (two pins 10 px apart, release closer to the second returns the second), returns null beyond `snap`, skips `ignore`. Add a case that reproduces the actual root cause (e.g. stale `drag` position, zoom-scaled snap radius, or release over a different pin than the highlighted hover).
- [ ] **Step 3: Run** `npm test` — expected FAIL for the new test.
- [ ] **Step 4: Implement** the fix in `wireDrop.ts` / `CircuitView.tsx` (`onUp`, `nearestPin`, `wirePath`). The wire must end on the hovered/snap pin shown in the preview, and the committed path must match the preview path. Keep `SNAP` in screen pixels (convert by current zoom) if zoom is the cause.
- [ ] **Step 5: Run** `npm test` — expected PASS. Re-run the Step 1 browser repro and confirm.
- [ ] **Step 6: Commit** `git add apps/desktop/src apps/desktop/test && git commit -m "Wires end on the pin they are dropped on: <cause>"`

### Task 2: Practicum content data

**Files:**
- Create: `apps/desktop/src/practicum.ts`
- Test: `apps/desktop/test/practicum.test.ts`

**Interfaces:**
- Produces:
  - `type Practicum = { n: number; title: string; significance: string; outcomes: string[]; theory: string[]; aim: string; resources: { name: string; spec: string; qty: string }[]; safety: string[]; procedure: string[]; viva: { q: string; a: string }[]; references: string[]; manifest: number }`
  - `PRACTICUMS: readonly Practicum[]` (15, `n` = 1..15, `manifest` = `n`)
  - `practicumByNumber(n: number): Practicum | undefined`
  - `BLANK_SKETCH: string` (the exact empty stub from Global Constraints)

- [ ] **Step 1: Write failing tests:** 15 entries numbered 1..15; each title equals its manifest title (read `packages/experiment-schema/manifests/expNN.json`); every text field non-empty; `procedure.length >= 6`; `viva.length >= 5`; `theory` mentions nothing about React/Vite/Bootstrap (assert no `/react|vite|bootstrap/i` anywhere); `BLANK_SKETCH` equals the stub.
- [ ] **Step 2: Run** `npm test` — expected FAIL (module missing).
- [ ] **Step 3: Author the 15 entries** in `practicum.ts`, derived from the manifest (`title`, `board`, `expectedAssertions`, `knownLimitations`) and `experimentInfo.ts` concepts. Procedure steps tell the student to place parts, wire pins, write the code and run; they name pins/thresholds from the manifest assertions (e.g. Practicum 1: threshold strictly > 2600, duty 120..255) but supply no wiring list or code. Resources for Practicum 1–6,13–15: laptop, LES, ESP32 DevKit, parts used; 7–9: ARM toolchain parts; 10,12: GHDL/VHDL; 11: LPC2148 model. Safety: laptop/power/ESD/component-polarity points. Header comment in the file: "Authored from manifests; faculty review required".
- [ ] **Step 4: Run** `npm test` — expected PASS.
- [ ] **Step 5: Commit** `git commit -m "Practicum 1–15 content data"` (add both files).

### Task 3: Student identity validation

**Files:**
- Create: `apps/desktop/src/studentId.ts`
- Test: `apps/desktop/test/studentId.test.ts`

**Interfaces:**
- Produces: `validateStudent(name: string, reg: string): { ok: true; name: string; reg: string } | { ok: false; error: string }` — name via `cleanName` from `user.ts` (non-empty); reg trimmed, uppercased is NOT applied silently: must match `/^URK[A-Z0-9]{4,12}$/`.

- [ ] **Step 1: Failing tests:** `URK25CS6024` ok; `urk25cs6024` → error mentioning "URK"; `URK` alone, empty, `URK25 CS6024`, `ABC25CS6024` → error; empty or `<>` name → error; name `"  Lohit   A "` → `Lohit A`.
- [ ] **Step 2: Run** `npm test` — FAIL.
- [ ] **Step 3: Implement** `validateStudent` as specified.
- [ ] **Step 4: Run** `npm test` — PASS.
- [ ] **Step 5: Commit** `git commit -m "Validate student name and URK register number"`.

### Task 4: Practicum option in New project + Info tab

**Files:**
- Modify: `apps/desktop/src/App.tsx` (home hero "+ New project" area ~line 224; `exp` state; Info pane wiring), `apps/desktop/src/InfoTab.tsx`
- Test: `apps/desktop/test/practicumInfo.test.ts`; extend `tests/e2e/desktop.e2e.mjs`

**Interfaces:**
- Consumes: `PRACTICUMS`, `practicumByNumber`, `BLANK_SKETCH` (Task 2).
- Produces: Shell state `practicum: number | null` (null for every other project type; reset to null by other New/Open/load-example paths); `InfoTab` accepts `practicum?: number | null`; exported pure `practicumInfoSections(n: number): { heading: string; items: string[] }[] | null` in `InfoTab.tsx` or `practicum.ts` (used by the test).

- [ ] **Step 1: Failing test:** `practicumInfoSections(7)` returns sections including "Aim", "Procedure (step by step)", "Resources", "Safety" with the Practicum 7 procedure; returns null for 0 and 16; sections contain no "Parts (as loaded)" / "Wiring (as loaded)".
- [ ] **Step 2: Run** `npm test` — FAIL.
- [ ] **Step 3: Implement** the pure function and a practicum branch in `InfoTab` that renders it (title "Practicum N — title"). In `App.tsx` add a **Practicum** control beside "+ New project" (a select with "Practicum 1 … Practicum 15"); choosing N: empty circuit (`importWokwi` empty, as the blank path does), `BLANK_SKETCH`, no aux/extra, `execPref` auto, project name `practicum-N`, `setPracticum(N)`, `setExp('sandbox')`, `setPane('info')` (use the existing Info pane id), `setView('workspace')`. If the current circuit has components or code differs from `BLANK_SKETCH`, `window.confirm` before discarding. Load-example / other New paths call `setPracticum(null)`.
- [ ] **Step 4: Run** `npm test` — PASS. Add an e2e step: choose Practicum 3 → Info tab shows "Practicum 3", circuit has 0 parts, sketch equals stub. Run `npm run test:e2e` if the environment supports xvfb; otherwise report it as not run.
- [ ] **Step 5: Commit** `git commit -m "Practicum 1–15 in New project: empty workspace with step-by-step Info"`.

### Task 5: Record document generator

**Files:**
- Create: `apps/desktop/src/record/template/**` (the template's parts extracted from `/home/aarush/Downloads/practicum_template.docx` via `unzip`; keep `[Content_Types].xml`, `_rels`, `docProps`, `word/*` incl. headers/footers/styles/numbering/theme, `word/media/*`), `apps/desktop/src/recordDoc.ts`, `apps/desktop/src/zipStore.ts`
- Test: `apps/desktop/test/recordDoc.test.ts`, `apps/desktop/test/zipStore.test.ts`

**Interfaces:**
- Consumes: `Practicum` (Task 2).
- Produces:
  - `zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array` (store-only zip with CRC-32, valid per APPNOTE)
  - `type RecordInput = { practicum: Practicum; name: string; reg: string; date: string; files: { name: string; content: string }[]; circuitPng: Uint8Array | null; circuitNote?: string }`
  - `buildRecordDocx(input: RecordInput, template: Record<string, Uint8Array | string>): Uint8Array`
  - `escapeXml(s: string): string`

- [ ] **Step 1: Failing tests (`zipStore.test.ts`):** round-trip through `node:zlib`-free check — parse the zip central directory in the test, assert entry names, sizes, and CRC-32 of `"hello"` is `0x3610a686`; `unzip -t` equivalent via `child_process` `unzip -tq` when available.
- [ ] **Step 2: Failing tests (`recordDoc.test.ts`)** using the real extracted template: output zip contains every template part plus `word/media/circuit.png` when `circuitPng` given (and relationship + `png` content type added); `document.xml` is well-formed (reuse the well-formedness helper pattern from `svgExport.test.ts`); contains the practicum title, `Practicum No.<n>`, the date, name, reg, every procedure step, every viva question; contains none of the sample's text (`BMI`, `ReactJS`, `useState`, `Lohit A`, `URK25CS6024`, `Dr. Arul Xavier`) — except when the student's own input has them; student code with `<a href="x">&amp; "q"</a>\t` appears verbatim after unescape and each file appears under its name; Observations/Results/Interpretation/"Actual" sections contain "To be filled by the student"; with `circuitPng: null` the text of `circuitNote` (default "No circuit was drawn.") appears and no `<w:drawing` for the circuit; header/footer parts unchanged byte-for-byte.
- [ ] **Step 3: Run** `npm test` — FAIL.
- [ ] **Step 4: Implement** `zipStore.ts` (CRC-32 table, local headers, central directory, EOCD). Implement `buildRecordDocx`: keep the template `document.xml`'s `<w:sectPr>`, section headings and table structure (resources table, assessment table, student table); regenerate body paragraphs per section by reusing the template's own paragraph/run properties (copy the `<w:pPr>/<w:rPr>` of a representative template paragraph per role: title, heading, body, bullet, code line, table cell). Replace the whole BMI/React code blocks with the student's files (monospace code-line style from the template's code paragraphs, `xml:space="preserve"`, tabs as `<w:tab/>`), and the "Actual…" tables/Observations/Results/Interpretation with "To be filled by the student" prompts; fill the student table with name/reg; replace the faculty name cell with an empty cell. Embed the PNG as an inline `<w:drawing>` (copy the template's existing drawing XML structure; size scaled to ≤ 6 in wide). Escape every inserted string with `escapeXml`. Update `word/_rels/document.xml.rels` and `[Content_Types].xml` for the PNG.
- [ ] **Step 5: Run** `npm test` — PASS. Then open a generated sample in LibreOffice headless (`soffice --headless --convert-to pdf`) if installed and view page 1 to confirm it renders; otherwise state that visual check was not run.
- [ ] **Step 6: Commit** `git commit -m "Build the practicum record .docx from the faculty template"`.

### Task 6: Export dialog, diagram image and saving

**Files:**
- Create: `apps/desktop/src/RecordExport.tsx`, `apps/desktop/src/circuitImage.ts`
- Modify: `apps/desktop/src/App.tsx`, `apps/desktop/src/CircuitView.tsx` (expose the canvas SVG element via a ref callback prop `onSvg?: (el: SVGSVGElement | null) => void`), `apps/desktop/src-tauri/src/exports.rs`, `apps/desktop/src-tauri/src/lib.rs`
- Test: `apps/desktop/test/circuitImage.test.ts`; Rust unit test in `exports.rs`

**Interfaces:**
- Consumes: `buildRecordDocx`, `RecordInput` (Task 5), `validateStudent` (Task 3), `practicumByNumber` (Task 2).
- Produces:
  - `circuitSvgString(svg: SVGSVGElement-like, bounds: {x:number;y:number;w:number;h:number}): string` — serialisable standalone SVG with the app styles inlined (pure on a string input; test with a fixture string)
  - `svgToPng(svg: string, width: number): Promise<Uint8Array>` (canvas; browser only)
  - Tauri command `export_record(request: Request) -> Result<String, String>` (raw bytes, must start with `PK\x03\x04`, ≤ 32 MiB, saves `practicum-record.docx` via `save`)
  - `<RecordExport practicum files circuitEmpty getPng onClose />`

- [ ] **Step 1: Failing tests:** `circuitSvgString` output is well-formed, has `xmlns`, drops pointer-only overlays (hit-test circles/`aria-hidden`), inlines wire/pin styles; Rust test: `export_record`'s validation helper rejects non-zip bytes and >32 MiB, accepts a `PK\x03\x04` body.
- [ ] **Step 2: Run** `npm test` and `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml` — FAIL.
- [ ] **Step 3: Implement** the helpers, the Rust command (register in `lib.rs` next to `exports::export_png`), and `RecordExport`: shown by an **Export record** button in the workspace toolbar only when `practicum !== null`; fields Name and Register No. (validated live with `validateStudent`, error text under the field, Export disabled until valid); on Export: gather `files` (main sketch + aux + each `extra` board sketch with their names), render the diagram (empty circuit → `circuitPng: null`), call `buildRecordDocx`, save via `call('export_record')` in Tauri (show the returned path) or an `<a download>` Blob in browser preview. Date = `new Date()` as `dd.mm.yyyy`. Name/register are not stored anywhere except the dialog's state (never uploaded).
- [ ] **Step 4: Run** both test commands — PASS.
- [ ] **Step 5: E2E / manual check:** in the app, pick Practicum 2, draw two parts and a wire, type code, export with `URK25CS6024`; unzip the output, confirm `word/document.xml` has the code and the PNG in `word/media`, and view the PNG. Report what was and was not run.
- [ ] **Step 6: Commit** `git commit -m "Export practicum record: name/register dialog, circuit image, code appended"`.

### Task 7: Docs and verification

**Files:**
- Modify: `docs/validation/capability-matrix.md`, `HANDOFF.md` (short entry), `apps/desktop/src/help/Help.tsx` (one paragraph on Practicum mode and Export record)

- [ ] **Step 1:** Run `npm test`, `npm run test:rust`; run `npm run test:e2e` if xvfb is available.
- [ ] **Step 2:** Record the ACTUAL results (pass/fail/not run) for practicum mode, record export and the wire-drop fix in `capability-matrix.md`; state that practicum text is authored from manifests and needs faculty review.
- [ ] **Step 3: Commit** `git commit -m "Document practicum mode and record export; capability matrix"`.
