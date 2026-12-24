# Google sign-in setup (owner action required)

Lohit Embedded Studio — Created by AarushLohit.

**Status:** the host-side flow (system browser, PKCE, state, nonce, loopback redirect, ID-token checks) is implemented and tested against a mock Google (`src-tauri/src/google_auth.rs`). The public client ID is in `src-tauri/google-oauth.json`. A live sign-in has **not** been verified: it needs the owner's client secret, which is never committed.

## Supplying the client secret (owner)
Google's token endpoint requires the secret for a "Desktop app" client ("client_secret is missing" otherwise). Google documents it as non-confidential for desktop clients, but this repository never contains it. The app looks, in order, at:
1. the `LES_GOOGLE_CLIENT_SECRET` environment variable;
2. a value compiled in by the owner's release build (`LES_GOOGLE_CLIENT_SECRET` set when building);
3. a private file in the app's data folder, so a menu or icon launch works: on Linux `~/.local/share/studio.lohit.embedded/google-client-secret` (the secret on one line). On Linux and macOS the file must be readable by its owner only (`chmod 600`), otherwise it is ignored and the sign-in message says so. The value is never logged or sent to the page.

If none is set, the sign-in message says how to configure it and guest mode keeps working. Rotate any secret that was ever pasted into a chat or a log.

## What the owner must create (nobody else can)
1. A Google Cloud / Firebase project owned by the institution.
2. An **OAuth consent screen** (app name, support contact, privacy-policy URL, scopes limited to `openid email profile`).
3. An OAuth client of type **Desktop app** (public client). It has an ID, and Google still issues a "secret" for it, but a desktop secret is not confidential and **must not be embedded** (blueprint §17); the flow uses **PKCE** instead.
4. A Firebase project with Authentication → Google provider enabled, for ID-token verification.

## Flow to implement once those exist (blueprint §17)
1. Rust host opens the **system browser** (never an embedded webview) to Google's authorization endpoint with `response_type=code`, a random `state`, and a PKCE `code_challenge` (S256).
2. A one-shot loopback listener on `127.0.0.1:<random port>` receives the redirect; reject a wrong `state`, bind to loopback only, close after one request, time out after 5 minutes.
3. Exchange the code with the `code_verifier`; verify the ID token (issuer, audience = the client ID, expiry, nonce) before trusting any claim.
4. Store the refresh token only in the **OS credential store** (Secret Service / Keychain / Credential Manager); never in `localStorage`, files, logs or the project archive.
5. Sign-out deletes the stored token; add account deletion. Admin rights come only from server-assigned custom claims checked server-side.
6. The greeting uses the verified `name` claim. Offline guest stays available and keeps its local-only name.

## Configuration contract (placeholders; never commit real values)
`apps/desktop/src-tauri/oauth.config.example.json`:
```json
{ "clientId": "<YOUR-DESKTOP-CLIENT-ID>.apps.googleusercontent.com", "redirectPort": 0, "scopes": ["openid", "email", "profile"] }
```
The real file `oauth.config.json` is git-ignored and supplied at build time by the owner. Only the public client ID belongs in a build; there is no secret.

## Acceptance tests to write with the flow
state mismatch rejected; PKCE verifier mismatch rejected; expired / wrong-audience ID token rejected; token never written outside the credential store; sign-out removes it; the app still works offline after sign-in fails; no telemetry sent without consent.
