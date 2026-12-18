// Signed-in user for the greeting. Guest names stay on this computer (localStorage) and are never uploaded. Created by AarushLohit.
export type User = { name: string; provider: 'guest' | 'google' };
export const GOOGLE_AVAILABLE = false; // flipped only when the verified desktop OAuth flow exists (needs the owner's OAuth client)
export const GOOGLE_UNAVAILABLE_MESSAGE = 'Google sign-in is not set up in this build yet: it needs the project owner’s Google OAuth client. Continue as a guest; everything works offline.';
/** Trim, collapse whitespace, drop control characters, cap at 40 characters. Empty string when nothing usable is left. */
export const cleanName = (s: string): string => s.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
const KEY = 'les.userName';
export const loadSavedName = (): string => { try { return cleanName(localStorage.getItem(KEY) ?? ''); } catch { return ''; } };
export const saveName = (n: string) => { try { localStorage.setItem(KEY, n); } catch { /* preference only */ } };
export const greeting = (u: User) => `Welcome, ${u.name}!`;
