# Release Readiness

Lohit Embedded Studio — Created by AarushLohit

16 December 2026 · master · a332a35059229dda91cbbb66f80614aafb8eb36f plus explicitly identified working changes

Engineering recommendations for this build only. These do not authorize publication or institutional use.

|Target|Decision|Reason|
|---|---|---|
|Developer prototype|Approved with explicit restrictions|Local Linux development only. Preserve originals, use trusted fixtures.|
|Restricted faculty demonstration|Approved with explicit restrictions|Supervised existing Linux development host, bundled examples only. No installation handoff, student binaries or assessed results.|
|University laboratory pilot|Not approved|Incomplete curricula, isolation, recovery, accessibility, faculty and soak evidence.|
|General Linux distribution|Not approved|No cleared installer, signing, updater or offline provisioning.|
|Windows distribution|Insufficient evidence|No verified runner, native project backend or signed package.|
|macOS distribution|Insufficient evidence|No Intel or Apple Silicon acceptance or notarization.|
|Production|Not approved|All platform and pilot blockers remain.|

Keep firmware compilation disabled. Before pilot approval require a faculty-approved subset, tested lab profiles, repeatable offline setup, bounded long runs, tested data recovery and explicit unsupported-mode behavior. Require signed and licensed payloads for distribution.
