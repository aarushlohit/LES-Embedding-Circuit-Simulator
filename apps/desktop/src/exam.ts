// Exam mode: no sign-in, no practicum codes and nothing ready-made. The candidate picks a practicum and builds it from an empty board.
// The running exam (which practicum, since when) is kept on this computer only, so a crash or restart does not lose it; Finish exam erases it
// together with the work, so the next candidate on a shared computer starts clean. Created by AarushLohit.
import type { User } from './user.ts';
import { practicumByNumber } from './practicum.ts';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const KEY = 'les.exam';
export const EXAM_USER: User = { name: 'Exam candidate', provider: 'exam' };
/** A question set by the examiner instead of one of the 15 practicums; stored as number 0. */
export type CustomQuestion = { title: string; question: string };
export const CUSTOM = 0;
export type ExamState = { active: boolean; n: number | null; startedAt: number | null; custom?: CustomQuestion };
const NONE: ExamState = { active: false, n: null, startedAt: null };

export function loadExam(s: Store): ExamState {
  try {
    const e = JSON.parse(s.getItem(KEY) ?? 'null'); if (e?.active !== true) return NONE;
    const custom = e.n === CUSTOM ? cleanQuestion(e.custom?.title, e.custom?.question) : null;
    const ok = Number.isInteger(e.n) && (!!custom || !!practicumByNumber(e.n)) && Number.isFinite(e.startedAt);
    return { active: true, n: ok ? e.n : null, startedAt: ok ? e.startedAt : null, ...(ok && custom ? { custom } : {}) };
  } catch { return NONE; }
}
export const saveExam = (s: Store, e: ExamState): void => { try { s.setItem(KEY, JSON.stringify(e)); } catch { /* the exam still runs; only crash recovery is lost */ } };
export const clearExam = (s: Store): void => { try { s.removeItem(KEY); } catch { /* nothing stored */ } };
export const examProject = (n: number): string => `exam-${n}`;
export const isExamProject = (name: string): boolean => /^exam-\d+$/.test(name);

/** Title (one line, 100 characters) and question (4000); null when the question is empty. */
export function cleanQuestion(title: unknown, question: unknown): CustomQuestion | null {
  const plain = (v: unknown, max: number) => (typeof v === 'string' ? v : '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max);
  const q = plain(question, 4000); return q ? { title: plain(title, 100).replace(/\s+/g, ' ') || 'Custom question', question: q } : null;
}
/** Number, title and question of the running exam, for the screen and the report. */
export function examTask(e: ExamState): { n: number; title: string; aim: string; label: string } | null {
  if (e.n === CUSTOM && e.custom) return { n: CUSTOM, title: e.custom.title, aim: e.custom.question, label: 'Custom question' };
  const p = e.n ? practicumByNumber(e.n) : undefined; return p ? { n: p.n, title: p.title, aim: p.aim, label: `Practicum ${p.n}` } : null;
}

/** What the candidate may read: the question and the parts. No theory, procedure, viva answers or wiring. */
export function examSections(n: number): { heading: string; items: string[] }[] | null {
  const p = practicumByNumber(n); if (!p) return null;
  return [{ heading: 'Question', items: [p.aim] }, { heading: 'Apparatus', items: p.resources.map((r) => `${r.name} (qty ${r.qty})`) }, { heading: 'Safety', items: p.safety }];
}
export function duration(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000)); const h = Math.floor(m / 60);
  return h ? `${h} h ${m % 60} min` : `${m} min`;
}
