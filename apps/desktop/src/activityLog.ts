// Local activity log for the admin panel. Stored only on this computer (localStorage); nothing is uploaded. It never holds source code,
// circuits or measurements: just who (name, class), what happened and when. Created by AarushLohit.
import { batchLabel } from './user.ts';
export type EventType = 'signin' | 'unlock' | 'wrong-code' | 'practicum-start' | 'record-export' | 'example-open' | 'exam-start' | 'exam-report' | 'exam-finish';
export type ActivityEvent = { t: number; type: EventType; name: string; cls: string; practicum?: number; detail?: string };
type Store = Pick<Storage, 'getItem' | 'setItem'>;
const KEY = 'les.activity'; export const MAX_EVENTS = 2000;

export function readEvents(s: Store): ActivityEvent[] {
  try { const a = JSON.parse(s.getItem(KEY) ?? '[]'); return Array.isArray(a) ? a.filter((e) => e && typeof e.t === 'number' && typeof e.type === 'string') : []; } catch { return []; }
}
export function appendEvent(s: Store, e: ActivityEvent): void {
  const all = readEvents(s); all.push(e);
  try { s.setItem(KEY, JSON.stringify(all.slice(-MAX_EVENTS))); } catch { /* storage full or blocked: the log is best effort */ }
}
export const clearEvents = (s: Store): void => { try { s.setItem(KEY, '[]'); } catch { /* ignore */ } };

let actor = { name: '', cls: '' };
let onLogged: (() => void) | undefined;
export const onEventLogged = (f: () => void): void => { onLogged = f; };
export const setActor = (name: string, cls: string): void => { actor = { name, cls }; };
/** Record an event for the signed-in student (no-op until sign-in). */
export function logEvent(type: EventType, practicum?: number, detail?: string): void {
  try { appendEvent(localStorage, { t: Date.now(), type, name: actor.name, cls: actor.cls, practicum, detail }); } catch { /* no storage (tests, privacy mode) */ }
  onLogged?.();
}

export type StudentRow = { name: string; cls: string; lastSeen: number; signins: number; unlocked: number[]; exports: number; wrong: number };
export function summarize(ev: ActivityEvent[]): StudentRow[] {
  const m = new Map<string, StudentRow>();
  for (const e of ev) {
    const k = `${e.cls}|${e.name}`; const r = m.get(k) ?? { name: e.name, cls: e.cls, lastSeen: 0, signins: 0, unlocked: [], exports: 0, wrong: 0 };
    r.lastSeen = Math.max(r.lastSeen, e.t);
    if (e.type === 'signin') r.signins++; else if (e.type === 'record-export') r.exports++; else if (e.type === 'wrong-code') r.wrong++;
    else if (e.type === 'unlock' && e.practicum !== undefined && !r.unlocked.includes(e.practicum)) r.unlocked.push(e.practicum);
    m.set(k, r);
  }
  return [...m.values()].map((r) => ({ ...r, unlocked: r.unlocked.sort((a, b) => a - b) })).sort((a, b) => a.cls.localeCompare(b.cls) || a.name.localeCompare(b.name));
}
const csvCell = (v: unknown): string => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }; // leading = + - @ neutralised (spreadsheet formula injection)
export const eventsToCsv = (ev: ActivityEvent[]): string =>
  ['time,type,name,batch,practicum,detail', ...ev.map((e) => [new Date(e.t).toISOString(), e.type, e.name, batchLabel(e.cls), e.practicum ?? '', e.detail ?? ''].map(csvCell).join(','))].join('\n') + '\n';
