// Class-activity sync (client side). Active only when the build ships a server in telemetry.json AND the student agreed. The host does the upload
// (the web view has no network access). Sent: name, class, event type, practicum number, time, register number on record export, a random
// device id. Never source code, circuits or measurements. Created by AarushLohit.
import { readEvents, type ActivityEvent } from './activityLog.ts';
import { call, inTauri } from './host.ts';

type Store = Pick<Storage, 'getItem' | 'setItem'>;
export const CONSENT_KEY = 'les.telemetryConsent', CURSOR_KEY = 'les.activity.sent', DEVICE_KEY = 'les.device';
export type TelemetryStatus = { enabled: boolean; server: string };
export const TELEMETRY_FIELDS = ['your name and batch', 'which practicums you open and unlock, and wrong-code attempts', 'your register number when you export a record or an exam report', 'which exam practicum you start and finish', 'event times and a random device id'];

export const hasConsent = (s: Store): boolean => s.getItem(CONSENT_KEY) === 'yes';
export const setConsent = (s: Store, yes: boolean): void => { try { s.setItem(CONSENT_KEY, yes ? 'yes' : 'no'); } catch { /* ignore */ } };
export function deviceId(s: Store): string {
  const have = s.getItem(DEVICE_KEY); if (have && /^[0-9a-f]{32}$/.test(have)) return have;
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''); try { s.setItem(DEVICE_KEY, id); } catch { /* ignore */ } return id;
}
/** Events not yet confirmed by the server (cursor = newest time already sent; the server ignores re-sent duplicates), at most 100. */
export function pending(s: Store, events: ActivityEvent[] = readEvents(s)): ActivityEvent[] {
  const cur = Number(s.getItem(CURSOR_KEY) ?? 0) || 0; return events.filter((e) => e.t > cur && !!e.name).slice(0, 100);
}
export const batchBody = (s: Store, ev: ActivityEvent[]): string => JSON.stringify({ device: deviceId(s), events: ev.map(({ t, type, name, cls, practicum, detail }) => ({ t, type, name, cls, practicum, detail })) });

let status: TelemetryStatus | null = null; let busy = false; let lastError = '';
export const syncError = (): string => lastError;
export async function telemetryStatus(): Promise<TelemetryStatus> {
  if (status) return status; if (!inTauri()) return (status = { enabled: false, server: '' });
  try { status = await call<TelemetryStatus>('telemetry_config'); } catch { status = { enabled: false, server: '' }; } return status;
}
/** Upload what is pending. Resolves to the number accepted (0 when off, not agreed, offline or nothing pending). Never throws. */
export async function flush(s: Store = localStorage): Promise<number> {
  if (busy) return 0; busy = true;
  try {
    const st = await telemetryStatus(); if (!st.enabled || !hasConsent(s)) return 0;
    let total = 0;
    for (let i = 0; i < 20; i++) {
      const ev = pending(s); if (!ev.length) break;
      total += await call<number>('telemetry_send', { payload: batchBody(s, ev) }); s.setItem(CURSOR_KEY, String(Math.max(...ev.map((e) => e.t)))); lastError = '';
    }
    return total;
  } catch (e) { lastError = e instanceof Error ? e.message : String(e); return 0; } finally { busy = false; }
}
