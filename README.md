# Lohit Embedded Studio (LES)
*Engineering the future of embedded systems education.* — **Created by AarushLohit**
Version 0.1.0-alpha. Offline-first simulation platform. **Pre-alpha: Gate A feasibility only; no UI yet.**
See `docs/validation/capability-matrix.md` for exactly what works and what is blocked.
```
npm install && npm run build:firmware
cargo build --release --manifest-path engines/motor/Cargo.toml
npm test && cargo test --release --manifest-path engines/motor/Cargo.toml
```
Not affiliated with or endorsed by Karunya or Wokwi. Not full Wokwi compatibility. Third-party: avr8js (MIT).
