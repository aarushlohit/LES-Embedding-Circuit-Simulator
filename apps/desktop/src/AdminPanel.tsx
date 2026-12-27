// Local admin panel: view, for Firebase admin accounts, of this computer's activity log. The log is never uploaded. Created by AarushLohit.
import { useState } from 'react';
import { call } from './host.ts';
import { readEvents, summarize, eventsToCsv, clearEvents, type ActivityEvent } from './activityLog.ts';
import { retryDelayMs } from './practicumLock.ts';
import { CLASS_CODES, batchLabel } from './user.ts';

let fails = 0, blockedUntil = 0; // per session
const when = (t: number) => new Date(t).toLocaleString();
const LABEL: Record<ActivityEvent['type'], string> = { signin: 'Signed in', unlock: 'Unlocked practicum', 'wrong-code': 'Wrong code', 'practicum-start': 'Started practicum', 'record-export': 'Exported record', 'example-open': 'Opened lab example', 'exam-start': 'Started exam', 'exam-report': 'Exported exam report', 'exam-finish': 'Finished exam' };

export function AdminPanel() {
  const [authed, setAuthed] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [u, setU] = useState(''); const [p, setP] = useState(''); const [msg, setMsg] = useState('');
  const [ev, setEv] = useState<ActivityEvent[]>([]); const [cls, setCls] = useState('');
  const refresh = () => setEv(readEvents(localStorage));
  const submit = async () => {
    if (busy || !u.trim() || !p) return;
    setMsg('');
    if (Date.now() < blockedUntil) { setMsg(`Too many wrong attempts. Try again in ${Math.ceil((blockedUntil - Date.now()) / 1000)} s.`); return; }
    setBusy(true);
    try { const email = await call<string>('admin_sign_in', { email: u, password: p }); fails = 0; setAuthed(email); refresh(); }
    catch (e) { fails++; const d = retryDelayMs(fails); if (d) blockedUntil = Date.now() + d; setMsg(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); setP(''); }
  };
  if (!authed) return (
    <div className="section"><h3>Admin</h3>
      <div className="card">
        <p className="note">Sign in with an admin account to see this computer's student activity. Admin accounts are granted by the project owner; they cannot be created here. Needs an internet connection.</p>
        <label className="field-row">Email<input className="field" type="email" aria-label="Admin email" value={u} autoComplete="off" onChange={(e) => setU(e.target.value)} /></label>
        <label className="field-row">Password<input className="field" type="password" aria-label="Admin password" value={p} autoComplete="off" onChange={(e) => setP(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }} /></label>
        {msg && <p role="alert" style={{ color: 'var(--bad, #c0392b)' }}>{msg}</p>}
        <div className="row"><button className="pill primary" onClick={() => void submit()} disabled={busy || !u.trim() || !p}>{busy ? 'Signing in…' : 'Sign in'}</button></div>
      </div>
    </div>
  );
  const shown = cls ? ev.filter((e) => e.cls === cls) : ev; const rows = summarize(shown); const recent = shown.slice(-200).reverse();
  const count = (t: ActivityEvent['type']) => shown.filter((e) => e.type === t).length;
  return (
    <div className="section"><h3>Admin · {authed}</h3>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <label>Batch <select aria-label="Filter batch" value={cls} onChange={(e) => setCls(e.target.value)}><option value="">All</option>{CLASS_CODES.map((c) => <option key={c} value={c}>{batchLabel(c)}</option>)}</select></label>
        <button className="pill" onClick={refresh}>Refresh</button>
        <button className="pill" onClick={() => { void navigator.clipboard.writeText(eventsToCsv(shown)).then(() => setMsg('CSV copied to the clipboard.'), () => setMsg('Could not copy.')); }}>Copy CSV</button>
        <button className="pill" onClick={() => { if (confirm('Delete the whole activity log on this computer? This cannot be undone.')) { clearEvents(localStorage); refresh(); } }}>Clear log</button>
        <button className="pill" onClick={() => { setAuthed(null); setU(''); setMsg(''); }}>Sign out</button>
      </div>
      {msg && <p role="status" className="note">{msg}</p>}
      <div className="row" style={{ flexWrap: 'wrap', gap: 12 }} aria-label="Totals">
        <div className="card"><b>{rows.length}</b><br />students</div><div className="card"><b>{count('signin')}</b><br />sign-ins</div><div className="card"><b>{count('unlock')}</b><br />unlocks</div>
        <div className="card"><b>{count('record-export')}</b><br />records exported</div><div className="card"><b>{count('wrong-code')}</b><br />wrong codes</div>
      </div>
      <h4>Students</h4>
      <table className="admin-table"><thead><tr><th>Batch</th><th>Name</th><th>Sign-ins</th><th>Practicums unlocked</th><th>Records</th><th>Wrong codes</th><th>Last seen</th></tr></thead>
        <tbody>{rows.length === 0 ? <tr><td colSpan={7}>No activity recorded on this computer yet.</td></tr> : rows.map((r) => <tr key={`${r.cls}|${r.name}`}><td>{batchLabel(r.cls) || '—'}</td><td>{r.name}</td><td>{r.signins}</td><td>{r.unlocked.join(', ') || '—'}</td><td>{r.exports}</td><td>{r.wrong}</td><td>{when(r.lastSeen)}</td></tr>)}</tbody></table>
      <h4>Recent events (latest 200)</h4>
      <table className="admin-table"><thead><tr><th>When</th><th>Batch</th><th>Name</th><th>Event</th><th>Practicum</th><th>Detail</th></tr></thead>
        <tbody>{recent.map((e, i) => <tr key={i}><td>{when(e.t)}</td><td>{batchLabel(e.cls) || '—'}</td><td>{e.name}</td><td>{LABEL[e.type]}</td><td>{e.practicum ?? ''}</td><td>{e.detail ?? ''}</td></tr>)}</tbody></table>
      <p className="note">This panel shows only what happened on <b>this computer</b>; the log is not sent anywhere. The sign-in protects this screen, not the stored data: someone with access to the computer's user profile can still read or delete the log, so treat it as a teaching aid, not evidence. It records names, batches, practicum numbers and register numbers of exports, never source code or circuits.</p>
    </div>
  );
}
