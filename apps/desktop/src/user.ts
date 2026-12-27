// Signed-in user for the greeting. Guest names stay on this computer (localStorage) and are never uploaded. Created by AarushLohit.
export type User = { name: string; provider: 'guest' | 'google' | 'exam'; email?: string | null; /** internal key A–G (shown as Batch 1–7) chosen at onboarding */ cls?: string };
export const CLASS_CODES = ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;
/** What people see: A→"Batch 1" … G→"Batch 7". The letter stays the stored key: issued codes, unlock tokens and server rows depend on it. */
export const batchLabel = (c?: string): string => { const i = (CLASS_CODES as readonly string[]).indexOf(c ?? ''); return i < 0 ? '' : `Batch ${i + 1}`; };
const CKEY = 'les.userClass';
export const loadSavedClass = (): string => { try { const c = localStorage.getItem(CKEY) ?? ''; return (CLASS_CODES as readonly string[]).includes(c) ? c : ''; } catch { return ''; } };
export const saveClass = (c: string) => { try { localStorage.setItem(CKEY, c); } catch { /* preference only */ } };
/** Google sign-in runs in the desktop host (system browser + PKCE). In a plain browser preview it is unavailable. */
export const googleAvailable = (desktop: boolean) => desktop;
export const GOOGLE_UNAVAILABLE_MESSAGE = 'Google sign-in needs the desktop app (it opens your system browser). Continue as a guest; everything works offline.';
export type GoogleProfile = { name: string; email?: string | null; firebaseUid?: string | null; firebaseNote?: string | null };
/** Trim, collapse whitespace, drop control characters, cap at 40 characters. Empty string when nothing usable is left. */
export const cleanName = (s: string): string => s.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
const KEY = 'les.userName';
export const loadSavedName = (): string => { try { return cleanName(localStorage.getItem(KEY) ?? ''); } catch { return ''; } };
export const saveName = (n: string) => { try { localStorage.setItem(KEY, n); } catch { /* preference only */ } };
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const SKEY = 'les.session';
/** The signed-in user, kept on this computer so sign-in and the batch question happen once. No token or password is stored. */
export const saveSession = (s: Store, u: User) => { try { s.setItem(SKEY, JSON.stringify({ name: u.name, provider: u.provider, email: u.email ?? null, cls: u.cls })); } catch { /* sign in again next time */ } };
export function loadSession(s: Store): User | null {
  try {
    const u = JSON.parse(s.getItem(SKEY) ?? 'null'); const name = typeof u?.name === 'string' ? cleanName(u.name) : '';
    if (!name || (u.provider !== 'guest' && u.provider !== 'google') || !(CLASS_CODES as readonly string[]).includes(u.cls)) return null;
    return { name, provider: u.provider, email: typeof u.email === 'string' ? u.email : null, cls: u.cls };
  } catch { return null; }
}
/** Log out: the next person is asked for their name and batch again. */
export const clearSession = (s: Store) => { try { s.removeItem(SKEY); s.removeItem(CKEY); s.removeItem(KEY); } catch { /* nothing stored */ } };
export const greeting = (u: User) => `Welcome, ${u.name}!`;
