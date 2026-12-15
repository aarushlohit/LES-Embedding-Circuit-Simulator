# ADR 0001: Stack baseline
Status: proposed (Gate A). Decision owner: AarushLohit.
- Host: Tauri 2 / Rust. UI: React + TypeScript + Vite (not yet scaffolded; blocked on tauri-cli, see capability matrix).
- Engines run out-of-process behind the telemetry contract (ADR 0003). No localhost HTTP service.
- Gate A spikes use dependency-light implementations: Node 22 (native TS type stripping) for contracts/circuit/AVR; Rust for the motor solver.
- avr8js 0.21.1 (MIT) is the only third-party runtime dependency so far. Versions are frozen by package-lock.json.
Consequences: Node is a **development/test** dependency only. Shipping a Node runtime is NOT decided; the Rust host will need to either embed these packages in the webview or port them. Open decision.
