// Practicum codes: each practicum has a separate secret code per class (15 x 7). Only salted SHA-256 hashes ship in the app; entering a code
// unlocks that practicum and records which class's code was used (the class is printed on the exported record). Offline: this deters casual
// sharing, it is not tamper-proof against someone who modifies the application. Created by AarushLohit.
export type CodeTable = { salt: string; classes: string[]; hashes: Record<string, Record<string, string>> };
const KEY = 'les.practicumUnlocks';
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
const sha = async (s: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

/** Upper-case, drop spaces/hyphens, fold look-alikes (O→0, I/L→1) so typing errors of that kind never lock a student out. */
export const normalizeCode = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
export const hashCode = (salt: string, p: number, code: string): Promise<string> => sha(`${salt}|code|${p}|${normalizeCode(code)}`);

/** `onlyClass`: accept only that class's code (a student's own class chosen at onboarding). */
export async function verifyCode(t: CodeTable, p: number, input: string, onlyClass?: string): Promise<{ ok: true; cls: string } | { ok: false }> {
  const byClass = t.hashes[String(p)]; if (!byClass || !normalizeCode(input)) return { ok: false };
  const h = await hashCode(t.salt, p, input);
  for (const [cls, want] of Object.entries(byClass)) if (want === h && (!onlyClass || cls === onlyClass)) return { ok: true, cls };
  return { ok: false };
}

export const unlockToken = (t: CodeTable, p: number, cls: string): Promise<string> => sha(`${t.salt}|unlock|${p}|${cls}`);
type Store = Pick<Storage, 'getItem' | 'setItem'>;
/** Practicum number → class whose code unlocked it on this computer. Entries whose token does not verify are ignored. */
export async function loadUnlocks(s: Store, t: CodeTable): Promise<Record<number, string>> {
  const out: Record<number, string> = {};
  try {
    const raw = JSON.parse(s.getItem(KEY) ?? '{}') as Record<string, { c?: string; t?: string }>;
    for (const [k, v] of Object.entries(raw)) { const p = Number(k); if (v && typeof v.c === 'string' && v.t === (await unlockToken(t, p, v.c)) && t.hashes[k]?.[v.c]) out[p] = v.c; }
  } catch { /* unreadable storage or JSON: nothing is unlocked */ }
  return out;
}
export async function saveUnlock(s: Store, t: CodeTable, p: number, cls: string): Promise<void> {
  let raw: Record<string, unknown> = {}; try { raw = JSON.parse(s.getItem(KEY) ?? '{}'); } catch { raw = {}; }
  raw[String(p)] = { c: cls, t: await unlockToken(t, p, cls) };
  try { s.setItem(KEY, JSON.stringify(raw)); } catch { /* storage blocked: unlocked for this session only */ }
}

export const practicumOfExample = (id: string): number | null => { const m = /^lab(\d+)b?$/.exec(id); return m ? Number(m[1]) : null; };
const EXPERIMENT_PRACTICUM: Record<string, number> = { motor: 1, traffic: 10, counter: 12, vibrms: 13, vibalarm: 15 };
export const practicumOfExperiment = (id: string): number | null => EXPERIMENT_PRACTICUM[id] ?? null;
export const practicumOfFixture = (id: string): number => Number(/^exp(\d+)/.exec(id)?.[1] ?? 0);

/** Wait imposed after `fails` wrong codes in a row. */
export const retryDelayMs = (fails: number): number => (fails < 5 ? 0 : Math.min(600_000, 30_000 * 2 ** (fails - 5)));
