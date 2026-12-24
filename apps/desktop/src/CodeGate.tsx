// Asks for the class's secret code for one practicum. Wrong codes slow down; the message never reveals whether the code belongs to another class.
// Created by AarushLohit.
import { useEffect, useState } from 'react';
import { batchLabel } from './user.ts';
import { logEvent } from './activityLog.ts';
import { verifyCode, retryDelayMs, type CodeTable } from './practicumLock.ts';

let fails = 0, blockedUntil = 0; // per session; survives closing and re-opening the dialog

export function CodeGate({ n, table, cls, onUnlocked, onClose }: { n: number; cls?: string; table: CodeTable; onUnlocked: (cls: string) => void; onClose: () => void }) {
  const [code, setCode] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false); const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const wait = Math.max(0, Math.ceil((blockedUntil - now) / 1000));
  const submit = async () => {
    if (busy || wait > 0) return; setBusy(true); setMsg('');
    try {
      const r = await verifyCode(table, n, code, cls);
      if (r.ok) { fails = 0; blockedUntil = 0; onUnlocked(r.cls); return; }
      logEvent('wrong-code', n); fails++; const d = retryDelayMs(fails); if (d) blockedUntil = Date.now() + d;
      setMsg(`That code is not valid for Practicum ${n}${cls ? ` (${batchLabel(cls)})` : ''}. Ask your teacher for your batch's code for this practicum.`); setCode('');
    } finally { setBusy(false); }
  };
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`Unlock practicum ${n}`} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="modal-card" style={{ width: 'min(420px, 100%)' }}>
        <div className="modal-head"><b>Practicum {n} is locked</b><button className="pill" onClick={onClose} aria-label="Close">✕</button></div>
        <p className="note">Enter the secret code your teacher gave your batch for this practicum. Each practicum has its own code.</p>
        <input className="field" autoFocus value={code} maxLength={20} autoComplete="off" spellCheck={false} placeholder="XXXX-XXXX-XXXX" aria-label="Practicum code" onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }} />
        {msg && <p role="alert" style={{ color: 'var(--bad, #c0392b)', margin: 0 }}>{msg}</p>}
        {wait > 0 && <p role="status" className="note" style={{ margin: 0 }}>Too many wrong codes. Try again in {wait} s.</p>}
        <div className="row"><button className="pill primary" onClick={() => void submit()} disabled={busy || wait > 0 || !code.trim()}>Unlock</button><button className="pill" onClick={onClose}>Cancel</button></div>
      </div>
    </div>
  );
}
