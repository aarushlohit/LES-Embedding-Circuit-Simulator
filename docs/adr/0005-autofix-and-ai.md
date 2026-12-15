# ADR 0005: AutoFix is deterministic; no generative AI; firmware untouched
Circuit AutoFix will use union-find nets, rule checks and bounded search. It never edits student firmware and never calls a model. **Status: not implemented** (only `deriveNets` exists).
