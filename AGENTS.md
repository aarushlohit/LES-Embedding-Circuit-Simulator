# Lohit Embedded Studio (LES) — Created by AarushLohit
Authoritative spec: LES_MASTER_BLUEPRINT.md (Revision 5.0). Product name and the credit "Created by AarushLohit" must be kept exactly.
Hard rules: no generative AI in AutoFix; never rewrite student firmware; never present mock/behavioral output as firmware results (use `source`); no hardware flashing in Phase 1; never upload source/circuits/measurements; never mark unrun tests passed; no placeholders presented as working.
Commands: `npm test` (TS + contract), `cargo test --release --manifest-path engines/motor/Cargo.toml`, `npm run build:firmware`, `npm run probe`.
Order of building: contract tests first; update docs/validation/capability-matrix.md with ACTUAL results.
