// Sign-in page, shown before the dashboard and loaded lazily. Created by AarushLohit.
// Google sign-in runs in the Rust host (system browser, PKCE, state, nonce, loopback). Guest access stays fully offline.
// Guest access is fully offline: the name is kept on this computer only and never sent anywhere.
import { useEffect, useState } from 'react';
import type { User } from './user.ts';
import { CLASS_CODES, batchLabel, loadSavedClass, saveClass, cleanName, googleAvailable, GOOGLE_UNAVAILABLE_MESSAGE, loadSavedName, saveName, type GoogleProfile } from './user.ts';
import { SignalTrace } from './SignalTrace.tsx';
import { call, inTauri } from './host.ts';
import { telemetryStatus, setConsent, hasConsent, TELEMETRY_FIELDS, type TelemetryStatus } from './activitySync.ts';

export default function Welcome({ product, onDone, onExam }: { product: { name: string; version: string; credit: string; tagline: string }; onDone: (u: User) => void; onExam: () => void }) {
  const [name, setName] = useState(loadSavedName());
  const [cls, setCls] = useState(loadSavedClass()); const [pending, setPending] = useState<User | null>(null); // signed in, class not asked yet
  const [tele, setTele] = useState<TelemetryStatus>({ enabled: false, server: '' }); const [agree, setAgree] = useState(hasConsent(localStorage));
  useEffect(() => { void telemetryStatus().then(setTele); }, []);
  const [googleSetUp, setGoogleSetUp] = useState(true); // builds without the owner's Google client secret cannot finish a Google sign-in, so they say so instead of failing at the end
  useEffect(() => { if (inTauri()) call<boolean>('google_ready').then(setGoogleSetUp).catch(() => {}); }, []);
  const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const guest = () => { const n = cleanName(name); if (!n) { setNote('Type your name to continue as a guest.'); return; } if (tele.enabled && !agree) { setNote('Tick the box to agree to class activity sharing to continue.'); return; } setConsent(localStorage, tele.enabled && agree); saveName(n); setNote(''); proceed({ name: n, provider: 'guest' }); };
  /** The class is asked once per person; a saved one is used without asking again. */
  const proceed = (u: User) => { const saved = loadSavedClass(); if (saved) onDone({ ...u, cls: saved }); else setPending(u); };
  /** Onboarding question, asked after sign-in: the class decides which practicum codes this student can use. */
  const finish = () => { if (!pending) return; if (!cls) { setNote('Choose your batch to continue.'); return; } saveClass(cls); onDone({ ...pending, cls }); };
  const google = async () => {
    if (tele.enabled && !agree) { setNote('Tick the box to agree to class activity sharing first.'); return; }
    if (!googleAvailable(inTauri())) { setNote(GOOGLE_UNAVAILABLE_MESSAGE); return; }
    setBusy(true); setNote('Waiting for Google in your browser… (you can close that tab to cancel after 5 minutes)');
    try { const p = await call<GoogleProfile>('google_sign_in'); setConsent(localStorage, tele.enabled && agree); setNote(''); proceed({ name: cleanName(p.name) || 'Google user', provider: 'google', email: p.email }); }
    catch (e) { setNote(String(e)); } finally { setBusy(false); }
  };
  if (pending) return (
    <main className="welcome" aria-labelledby="class-title">
      <SignalTrace id="1" />
      <img src="/icon.png" alt="" width={64} height={64} />
      <h1 id="class-title">Which batch are you in?</h1>
      <p>Hi {pending.name}! Your batch is printed on your practicum records.</p>
      <div role="radiogroup" aria-label="Your batch" className="class-choices">
        {CLASS_CODES.map((c) => <button key={c} type="button" role="radio" aria-checked={cls === c} className={`pill${cls === c ? ' primary' : ''}`} onClick={() => { setCls(c); setNote(''); }}>{batchLabel(c)}</button>)}
      </div>
      <button type="button" className="pill primary" onClick={finish}>Continue</button>
      <button type="button" className="pill" onClick={() => { setPending(null); setNote(''); }}>Back</button>
      <p id="welcome-note" className="note" role="status">{note}</p>
      <p className="note"><strong>{product.credit}</strong> · {product.version}</p>
    </main>
  );
  return (
    <main className="welcome" aria-labelledby="welcome-title">
      <SignalTrace id="1" />
      <img src="/icon.png" alt="" width={64} height={64} />
      <h1 id="welcome-title">{product.name}</h1>
      <p>{product.tagline}</p>
      {tele.enabled && <label className="note" style={{ textAlign: 'left', maxWidth: 420 }}><input type="checkbox" aria-label="Agree to class activity sharing" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> This copy of LES shares class activity with your institution's server ({tele.server}): {TELEMETRY_FIELDS.join('; ')}. Your code, circuits and measurements are never sent. I agree.</label>}
      <button type="button" className="pill google" onClick={google} disabled={busy || !googleSetUp} aria-describedby="welcome-note">{!googleSetUp ? 'Google sign-in is not set up in this copy' : busy ? 'Waiting for Google…' : 'Continue with Google'}</button>
      <div className="or" aria-hidden="true">or</div>
      <label className="field-row">Your name
        <input className="field" value={name} maxLength={40} autoComplete="off" placeholder="e.g. Asha" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') guest(); }} />
      </label>
      <button type="button" className="pill primary" onClick={guest}>Continue as guest (offline)</button>
      <button type="button" className="pill exam-enter" onClick={() => { setConsent(localStorage, tele.enabled && agree); onExam(); }}>Exam mode (no login)</button>
      <p id="welcome-note" className="note" role="status">{note}</p>
      <p className="note"><strong>{product.credit}</strong> · {product.version}</p>
    </main>
  );
}
