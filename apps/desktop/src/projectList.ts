// Pure helpers for the Projects window. Created by AarushLohit.
export type ProjectEntry = { name: string; trashed: boolean };
export const MAX_NAME = 64;
/** First free "<name> copy", "<name> copy 2", … (trashed names count as taken: restoring them must stay possible). */
export function copyName(name: string, list: readonly ProjectEntry[]): string {
  const taken = new Set(list.map((p) => p.name.toLowerCase()));
  for (let i = 1; ; i++) { const tail = i === 1 ? ' copy' : ` copy ${i}`; const n = name.slice(0, MAX_NAME - tail.length).trimEnd() + tail; if (!taken.has(n.toLowerCase())) return n; }
}
export const visible = (list: readonly ProjectEntry[], query: string, trashed: boolean) => list.filter((p) => p.trashed === trashed && p.name.toLowerCase().includes(query.trim().toLowerCase()));
const RECENT = 'les.recentProjects';
/** Names opened or saved on this computer, newest first. Only names are kept; the list is checked against the saved projects before use. */
export const loadRecent = (): string[] => { try { const v = JSON.parse(localStorage.getItem(RECENT) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } };
export const withRecent = (recent: readonly string[], name: string): string[] => [name, ...recent.filter((n) => n !== name)].slice(0, 12);
export const noteRecent = (name: string) => { try { localStorage.setItem(RECENT, JSON.stringify(withRecent(loadRecent(), name))); } catch { /* order only */ } };
/** Saved, untrashed projects: recently used first, then the rest in their listed order. */
export const recentFirst = (list: readonly ProjectEntry[], recent: readonly string[]): string[] => { const live = list.filter((p) => !p.trashed).map((p) => p.name); const top = recent.filter((n) => live.includes(n)); return [...top, ...live.filter((n) => !top.includes(n))]; };
