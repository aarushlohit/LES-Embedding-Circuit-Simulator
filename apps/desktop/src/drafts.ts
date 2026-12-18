// Project-keyed recovery drafts (IV-06). Each project has its own slot; every write keeps the previous generation; each record carries a
// checksum so a torn or hand-edited record is detected and the previous generation is offered instead. Local only; never uploaded. Created by AarushLohit.
export type StorageLike = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void; readonly length: number; key(i: number): string | null };
export type DraftBody = { circuit: string; sketch?: string; aux?: { name: string; content: string }[]; extra?: Record<string, string>; mode?: string };
export type Draft = { project: string; savedAt: number; generation: 'current' | 'previous'; body: DraftBody };
const P = 'les.draft.v2.';
const fnv = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16); };
const key = (project: string, gen: 'cur' | 'prev') => `${P}${encodeURIComponent(project || '(unsaved)')}.${gen}`;
const encode = (project: string, body: DraftBody, savedAt: number) => { const b = JSON.stringify(body); return JSON.stringify({ v: 2, project, savedAt, sum: fnv(b), body: b }); };
function decode(raw: string | null): { project: string; savedAt: number; body: DraftBody } | null {
  if (!raw) return null;
  try { const o = JSON.parse(raw); if (o?.v !== 2 || typeof o.body !== 'string' || o.sum !== fnv(o.body)) return null; const body = JSON.parse(o.body) as DraftBody; if (typeof body.circuit !== 'string') return null; return { project: String(o.project), savedAt: Number(o.savedAt), body }; } catch { return null; }
}
export class DraftStore {
  private s: StorageLike; constructor(s: StorageLike) { this.s = s; }
  /** Rotate current -> previous (only when the current record is valid) and write the new current. Throws if storage refuses. */
  write(project: string, body: DraftBody, now = Date.now()) {
    const cur = this.s.getItem(key(project, 'cur'));
    if (decode(cur)) this.s.setItem(key(project, 'prev'), cur!);
    this.s.setItem(key(project, 'cur'), encode(project, body, now));
  }
  /** Newest valid generation for a project (current, else previous). */
  read(project: string): Draft | null {
    for (const [g, name] of [['cur', 'current'], ['prev', 'previous']] as const) { const d = decode(this.s.getItem(key(project, g))); if (d) return { ...d, generation: name }; }
    return null;
  }
  /** Every project that has a recoverable draft, newest first. */
  list(): Draft[] {
    const names = new Set<string>();
    for (let i = 0; i < this.s.length; i++) { const k = this.s.key(i); if (k?.startsWith(P)) names.add(decodeURIComponent(k.slice(P.length).replace(/\.(cur|prev)$/, ''))); }
    return [...names].map((n) => this.read(n === '(unsaved)' ? '' : n)).filter((d): d is Draft => !!d).sort((a, b) => b.savedAt - a.savedAt);
  }
  clear(project: string) { this.s.removeItem(key(project, 'cur')); this.s.removeItem(key(project, 'prev')); }
}
