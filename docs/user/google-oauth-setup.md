# Google sign-in setup (owner action required)

Lohit Embedded Studio — Created by AarushLohit.

**Status: NOT implemented in this build.** The start page shows "Continue with Google" and says it is unavailable (`GOOGLE_AVAILABLE = false` in `apps/desktop/src/user.ts`). Nothing below is configured, and no credential of any kind is in the repository. Guest mode works fully offline.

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
