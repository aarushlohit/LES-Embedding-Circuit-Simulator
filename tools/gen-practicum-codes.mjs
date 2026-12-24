// Generates the practicum codes: 15 practicums x 7 classes = 105 random codes (60 bits each).
//   * apps/desktop/src/practicumCodes.json  — salt + SHA-256 hashes ONLY (committed, ships in the app)
//   * ~/LES-practicum-codes.csv             — the plain codes for the teacher (outside the repo, chmod 600): NEVER commit or share
// Refuses to overwrite existing codes (they may already be handed out) unless --force. Created by AarushLohit.
import { randomBytes, createHash } from 'node:crypto';
import { existsSync, writeFileSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
const OUT = new URL('../apps/desktop/src/practicumCodes.json', import.meta.url);
const CSV = process.env.LES_CODES_CSV ?? join(homedir(), 'LES-practicum-codes.csv');
if (existsSync(OUT) && !process.argv.includes('--force')) { console.error('practicumCodes.json already exists; codes may be in use. Re-run with --force to replace them ALL.'); process.exit(1); }
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O, U
// Internal keys; people see Batch 1–7 (A = Batch 1 … G = Batch 7).
const classes = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
const norm = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
const salt = randomBytes(16).toString('hex');
const hash = (p, code) => createHash('sha256').update(`${salt}|code|${p}|${norm(code)}`).digest('hex');
const newCode = () => { const b = randomBytes(12); const s = Array.from(b, (x) => ALPHABET[x % 32]).join(''); return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`; };
const hashes = {}; const rows = ['practicum,batch,code']; const seen = new Set();
for (let p = 1; p <= 15; p++) { hashes[p] = {}; for (const c of classes) { let code; do { code = newCode(); } while (seen.has(code)); seen.add(code); hashes[p][c] = hash(p, code); rows.push(`${p},Batch ${classes.indexOf(c) + 1},${code}`); } }
writeFileSync(OUT, JSON.stringify({ salt, classes, hashes }, null, 1) + '\n');
writeFileSync(CSV, rows.join('\n') + '\n', { mode: 0o600 }); chmodSync(CSV, 0o600);
console.log(`wrote ${OUT.pathname} (hashes only) and ${CSV} (plain codes, mode 600)`);
