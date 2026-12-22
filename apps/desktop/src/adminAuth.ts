// Admin login for the local admin panel. The password is chosen by the admin on first use and stored only as a salted PBKDF2-SHA-256 hash
// on this computer. No default or built-in password exists. Created by AarushLohit.
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const KEY = 'les.admin'; const ITER = 210_000;
type Rec = { u: string; salt: string; h: string; it: number };
const hex = (b: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(b instanceof Uint8Array ? b : b), (x) => x.toString(16).padStart(2, '0')).join('');
async function derive(pw: string, salt: string, it: number): Promise<string> {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: it }, k, 256));
}
const load = (s: Store): Rec | null => { try { const r = JSON.parse(s.getItem(KEY) ?? 'null'); return r && typeof r.u === 'string' && typeof r.h === 'string' ? r : null; } catch { return null; } };
export const adminExists = (s: Store): boolean => load(s) !== null;
export const validateNewAdmin = (u: string, p: string, p2: string): string | null =>
  u.trim().length < 3 ? 'Username must be at least 3 characters.' : p.length < 10 ? 'Password must be at least 10 characters.' : p !== p2 ? 'The two passwords do not match.' : p.toLowerCase().includes(u.trim().toLowerCase()) ? 'Password must not contain the username.' : null;
export async function createAdmin(s: Store, u: string, p: string): Promise<void> {
  if (adminExists(s)) throw new Error('An admin already exists.');
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  s.setItem(KEY, JSON.stringify({ u: u.trim(), salt, it: ITER, h: await derive(p, salt, ITER) } satisfies Rec));
}
export async function verifyAdmin(s: Store, u: string, p: string): Promise<boolean> {
  const r = load(s); const h = r ? await derive(p, r.salt, r.it) : await derive(p, 'x', 1000); // same work whether or not an admin exists
  return !!r && u.trim() === r.u && h === r.h;
}
export async function changeAdminPassword(s: Store, u: string, oldP: string, newP: string): Promise<boolean> {
  if (!(await verifyAdmin(s, u, oldP))) return false; s.removeItem(KEY); await createAdmin(s, u, newP); return true;
}
