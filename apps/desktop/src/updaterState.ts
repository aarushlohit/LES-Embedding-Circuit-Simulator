// Pure state machine for the Settings → Updates panel. Created by AarushLohit.
export type Check = { state: 'disabled' | 'up-to-date' | 'available' | 'offline' | 'error'; current: string; version?: string | null; notes?: string | null; date?: string | null; message?: string | null };
export type UpdateUi = { phase: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'installing' | 'failed'; check?: Check; downloaded: number; total: number | null; error?: string; notice?: string };
export const initial: UpdateUi = { phase: 'idle', downloaded: 0, total: null };
export type Ev = { t: 'checking' } | { t: 'checked'; c: Check } | { t: 'download-start' } | { t: 'progress'; downloaded: number; total: number | null } | { t: 'ready' } | { t: 'failed'; message: string } | { t: 'cancelled' } | { t: 'installing' };
export function reduce(s: UpdateUi, e: Ev): UpdateUi {
  switch (e.t) {
    case 'checking': return { ...initial, phase: 'checking', check: s.check };
    case 'checked': return e.c.state === 'available' ? { ...initial, phase: 'available', check: e.c } : { ...initial, phase: e.c.state === 'error' || e.c.state === 'offline' ? 'failed' : 'idle', check: e.c, error: e.c.state === 'error' || e.c.state === 'offline' ? e.c.message ?? e.c.state : undefined, notice: e.c.message ?? undefined };
    case 'download-start': return { ...s, phase: 'downloading', downloaded: 0, total: null, error: undefined };
    case 'progress': return s.phase === 'downloading' ? { ...s, downloaded: e.downloaded, total: e.total } : s;
    case 'ready': return { ...s, phase: 'ready' };
    case 'failed': return { ...s, phase: 'failed', error: e.message };
    case 'cancelled': return { ...s, phase: 'available', downloaded: 0, total: null, notice: 'Download cancelled.' };
    case 'installing': return { ...s, phase: 'installing' };
  }
}
export const percent = (s: UpdateUi) => (s.total ? Math.min(100, Math.floor((s.downloaded / s.total) * 100)) : null);
export const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KiB` : `${(n / 1048576).toFixed(1)} MiB`);
