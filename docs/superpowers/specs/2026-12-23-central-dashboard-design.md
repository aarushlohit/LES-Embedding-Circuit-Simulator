# Central LES dashboard — architecture and status (2026-12-23)

Approved direction: managed Firebase + Vercel; the Node/SQLite server in `server/` stays as an optional self-hosted university backend.

## Architecture
- **Identity:** Firebase Authentication, Google sign-in only. A student counts as *verified* only with `email_verified` and the institution's email domain (checked by the API, not the client).
- **Roles:** `student` | `faculty` | `admin`, stored as Firebase **custom claims** set by an admin script with the Admin SDK. Never read from client-written data. Faculty scope = `classes/{cls}.facultyUids` (admin-written).
- **Writes:** only the **Vercel API** (`/api/ingest`, `/api/enroll`, …) writes activity, enrollments, installs, crashes and audit entries, using the Admin SDK with a service account held **only in Vercel environment variables**. The desktop app sends its Firebase ID token; there is no shared installer secret. Firestore rules deny all client writes to those collections.
- **Why an API and not direct client writes / Cloud Functions:** rate limits, input validation, dedupe and audit logs need server code; Cloud Functions need the Blaze (billing) plan, Vercel's free tier does not.
- **Reads:** the Vercel dashboard uses the Firebase client SDK; rules enforce role and class scope.
- **Integrity:** every stored event has `verified: false`. "Completion" is never accepted from the client; progress is derived from unlock / record-export events and labelled self-reported.
- **Consent / deletion:** `consent/{uid}` (student-written, server time, verified email). Withdrawal stops ingestion (API checks it) and the student may delete their own events (rules allow own-delete). Retention: `expireAt` + Firestore TTL policy.
- **Never uploaded:** code, circuits, measurements, files, other computer activity. Guest mode works fully offline and never requires consent.
- `src/telemetry.ts` is Graph Studio's measurement module and stays untouched; `src/activitySync.ts` is separate.

## Status
| # | Item | State |
|---|------|-------|
| 1 | Google auth + verified identity | **Not built** (desktop Google sign-in exists; API verification pending) |
| 2–3 | Roles, class enrollment, faculty scope | **Rules done + tested (emulator)**; claim-setting script and enrollment API pending |
| 4–5 | Consent sync, offline queue, retry, dedupe | Client queue/consent/dedupe exist for the self-hosted server (`activitySync.ts`); Firebase API path pending |
| 6–7 | Progress dashboard, install/OS/version stats | Pending (Vercel app) |
| 8 | Sanitized crash reports | Rules only |
| 9 | Role-restricted CSV | Self-hosted server only |
| 10 | Retention, deletion, withdrawal | Rules for deletion/consent done + tested; TTL config and API checks pending |
| 11 | Rate limits, validation, audit logs | Pending (API); audit collection is write-protected in rules |
| 12 | Notices and announcements | Announcements rules exist; notices pending |

Tested so far (`npm run test:firebase`, local emulator, 14 tests): cross-class denial, role forgery (wrong/string/missing claims), forged events and completion claims by every role, consent self-only incl. withdrawal and unverified email, own-data deletion, admin reads.

## Genuine blockers
- A real Firebase project (the repo has only a staging config), a Vercel project, and an admin service account must be created by the owner; nothing is deployed and no billing is enabled.
- Real desktop-to-server upload tests need those deployments or a local API run against the emulators (next step).
- Without a signing certificate and notarization, Windows/macOS installers will warn; unchanged.
