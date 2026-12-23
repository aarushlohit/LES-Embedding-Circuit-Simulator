// Fresh, random practicum codes for the E2E build (never the university's codes). Created by AarushLohit.
// Hashing is the production implementation (apps/desktop/src/practicumLock.ts), so a table made here is verified by the real gate.
import { randomBytes } from 'node:crypto';
import { hashCode } from '../../apps/desktop/src/practicumLock.ts';
import { E2E_SALT_PREFIX } from '../../apps/desktop/codeTableAlias.ts';

export const CLASSES = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // same alphabet as tools/gen-practicum-codes.mjs: no I, L, O, U
const newCode = () => { const b = randomBytes(12); const s = Array.from(b, (x) => ALPHABET[x % 32]).join(''); return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`; };

/** @returns {{ table: {salt:string, classes:string[], hashes:Record<string,Record<string,string>>}, codes: Record<string,Record<string,string>> }} */
export async function generateE2eCodes() {
  const salt = E2E_SALT_PREFIX + randomBytes(12).toString('hex');
  const hashes = {}, codes = {}, seen = new Set();
  for (let p = 1; p <= 15; p++) {
    hashes[p] = {}; codes[p] = {};
    for (const c of CLASSES) { let code; do { code = newCode(); } while (seen.has(code)); seen.add(code); codes[p][c] = code; hashes[p][c] = await hashCode(salt, p, code); }
  }
  return { table: { salt, classes: CLASSES, hashes }, codes };
}
