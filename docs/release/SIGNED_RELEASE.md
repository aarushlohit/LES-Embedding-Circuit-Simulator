# Signed release configuration (owner action required)

Lohit Embedded Studio — Created by AarushLohit. **No signing identity exists in this repository and none is faked.** `npm run release:check` reports exactly what is still missing; a build is unsigned until every item is supplied.

| Item | Who creates it | Where it goes |
|---|---|---|
| Updater key pair (`cargo tauri signer generate -w <file>`) | owner | private key + password: CI secrets `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`; **public** key into `plugins.updater.pubkey` of `tauri.conf.json` (only then add the updater plugin and endpoints) |
| Windows code-signing certificate (OV/EV, or Azure Trusted Signing) | owner, from a CA | secrets `WINDOWS_CERTIFICATE` (base64 .pfx), `WINDOWS_CERTIFICATE_PASSWORD` |
| Apple Developer ID Application certificate + notarization | owner, Apple Developer Program | secrets `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (app-specific), `APPLE_TEAM_ID` |
| Linux: detached GPG signature of `.deb` / `.AppImage` | owner | secret `GPG_PRIVATE_KEY`; publish the public key and the SHA-256 list |
| Offline-bundle signing key (ed25519, `tools/make-offline-bundle.mjs`) | owner | replace `packaging/offline-bundle.pub` with the release public key; keep the private key off the repo. The development key under `~/.local/share/les-dev/signing` is **not** a release identity |

## Rules
- Private keys, `.pfx`, `.p12`, `*.key.pem`, `oauth.config.json` are git-ignored; never commit or log them.
- Never push a tag to publish; `release.yml` is `workflow_dispatch` only and refuses to run when secrets are missing.
- Release evidence required by the capability matrix: signature verification output per artifact, updater downgrade/tamper rejection tests, clean-VM install on each OS. None exist yet.
- Linux AppImage build recipe (diagnosed, see `docs/validation/external-blockers.md`): `PATH=<dir containing only GNU cp>:$PATH; umask 022; APPIMAGE_EXTRACT_AND_RUN=1 NO_STRIP=1 cargo tauri build --bundles appimage` (system GNU cp must precede any uutils cp on PATH).

## Updater (GitHub Releases) — prepared, not active
- Endpoint: `https://github.com/aarushlohit/LES-Embedding-Circuit-Simulator/releases/latest/download/latest.json`, set in `apps/desktop/src-tauri/tauri.updater.conf.json` (a build-time overlay; `tauri.conf.json` deliberately has no updater entry or key).
- Public key: repository **variable** `TAURI_UPDATER_PUBKEY` (public). Private key and password: **secrets** `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. The workflow substitutes the key into the overlay and `release:check` refuses to run without them.
- `tools/make-latest-json.mjs` builds `latest.json` from built assets and their `.sig` files and refuses unsigned entries. `release.yml` (manual only) uploads the result as a workflow artifact and **never creates a release or tag**; publishing a release stays a manual owner step.
- **Not yet done:** the Rust `tauri-plugin-updater` dependency, its capability and the in-app "check for updates" UI are not integrated, so the installed app cannot update itself yet; no key exists, so nothing has been signed and no `latest.json` has been produced. Needs: `cargo tauri signer generate`, the two secrets and the variable above.
