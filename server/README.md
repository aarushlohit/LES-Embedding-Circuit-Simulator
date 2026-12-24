# LES class-activity server

Collects activity metadata from your students' LES apps and shows it to you behind a username and password. Zero dependencies; needs Node 22+.

**What students' apps send** (only after the student ticks the agreement at onboarding): name, batch (1–7; sent as the key A–G), event type (sign-in, unlock, wrong code, practicum/example opened, record exported), practicum number, time, the register number on record export, and a random device id. **Never** source code, circuits or measurements.

## Set up
1. `node server/index.mjs --init` prints an ingest key. Keep it private.
2. `LES_ADMIN_PASSWORD='<10+ characters>' node server/index.mjs --create-admin <username>`
3. `LES_INGEST_KEY=<key> LES_SECURE_COOKIE=1 node server/index.mjs` (PORT=8787, HOST=127.0.0.1, LES_DB=./les-telemetry.db). Put an HTTPS reverse proxy (Caddy, nginx) in front. Students' apps refuse plain `http://` except for localhost.
4. Edit `packaging/telemetry.json` **before building the installers**: `{ "url": "https://your.server", "key": "<ingest key>" }`. Empty `url` (the default) turns the feature off and the app stays fully offline.
5. Open `https://your.server/`, sign in, and see students, unlocks, exports and wrong codes. Filter by batch or download CSV.

## Limits (read these)
- The ingest key ships inside every installer, so any student can extract it. It only allows *adding* events, but a student could submit fake ones. Treat the data as a teaching aid, not proof.
- Names and batches are self-declared; nothing verifies them.
- Data is stored in one SQLite file (`LES_DB`): back it up, restrict access, and tell students how long you keep it. A privacy notice and student consent are your responsibility; the app shows what is sent and requires a tick before it shares anything.
