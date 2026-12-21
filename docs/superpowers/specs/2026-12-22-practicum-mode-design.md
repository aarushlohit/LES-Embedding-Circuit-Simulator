# Practicum mode, record export, wire-drop fix — design (short)

Status: approved by the user in conversation (2026-12-22). Created by AarushLohit.

## Intent
Students do a Karunya practicum themselves: pick practicum 1–15, get the step-by-step procedure, build the circuit and code themselves, then export a submission-ready record (`practicum_template.docx` layout) containing their own circuit diagram and code.

## Goals
1. **New project → Practicum 1…15.** Opens an empty workspace on the Info tab showing that practicum's procedure. No premade circuit, no premade sketch (the sketch is the empty `setup/loop` stub, circuit is empty).
2. **Export record (.docx).** Built from the template's own XML. Every practicum-specific section is rewritten for the chosen practicum (title, significance, outcomes, theory, question/aim, resources, safety, procedure, viva Q&A, references, assessment rows). The student's current circuit (SVG→PNG/embedded image) and code (all source files) are appended automatically. Export asks only for name and register number (`URK` + alphanumerics, e.g. `URK25CS6024`, validated); date = export date.
3. **Wire-drop bug.** A wire dragged from one pin to another lands on the pin released over; reproduce first, fix test-first.

## Non-goals / anti-goals
- No generated results: Observations, Results, Interpretation, "Actual procedure/resources" stay marked "To be filled by the student". Nothing simulated is presented as a hardware or firmware measurement (CLAUDE.md hard rules).
- No premade circuit/code in practicum mode; no AI generation; nothing uploaded.
- No hardware flashing.

## Constraints
- Lab-manual text is not in the repo (`curriculum/karunya/25CS211` is empty). Per-practicum text is authored from the 15 manifests (`packages/experiment-schema/manifests`, titles, pages, checks, limits) and existing `experimentInfo.ts`; marked in docs as needing faculty review.
- No new runtime dependencies (docx = zip of XML; the Rust side already has `zip`). Offline.

## Approaches considered
- **A (chosen): fill the template's XML in place**, replacing paragraph text per section and inserting code/diagram blocks; keeps headers/footers/styles/tables exactly.
- B: generate a docx from scratch with a library — loses the template look, adds a dependency.
- C: export HTML/PDF only — not the faculty's template.

## Design
- `apps/desktop/src/practicum.ts`: data for 1–15 (procedure steps, theory, resources, safety, viva, references) + `practicumSections()`.
- Info tab gets a practicum branch (procedure only, no parts/wiring-as-loaded tables).
- New-project flow: Practicum picker (1–15).
- `apps/desktop/src/recordDoc.ts` (pure, unit-tested) transforms template XML + data → docx bytes; template shipped as an app asset; Tauri command saves the file.
- Wire fix in `CircuitView.tsx` after reproduction.

## Left to the builder
Exact docx paragraph mapping, image embedding details, picker placement, authored wording of the 15 practicums (reviewed by faculty before classroom use).
