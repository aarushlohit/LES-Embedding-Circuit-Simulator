// Signed-in user for the greeting. Guest names stay on this computer (localStorage) and are never uploaded. Created by AarushLohit.
export type User = { name: string; provider: 'guest' | 'google'; email?: string | null; /** class A–G chosen at onboarding */ cls?: string };
export const CLASS_CODES = ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;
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
export const greeting = (u: User) => `Welcome, ${u.name}!`;
