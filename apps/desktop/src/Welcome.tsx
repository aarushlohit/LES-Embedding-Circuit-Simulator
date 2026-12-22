// Sign-in page, shown before the dashboard and loaded lazily. Created by AarushLohit.
// Google sign-in runs in the Rust host (system browser, PKCE, state, nonce, loopback). Guest access stays fully offline.
// Guest access is fully offline: the name is kept on this computer only and never sent anywhere.
import { useEffect, useState } from 'react';
import type { User } from './user.ts';
import { CLASS_CODES, loadSavedClass, saveClass, cleanName, googleAvailable, GOOGLE_UNAVAILABLE_MESSAGE, loadSavedName, saveName, type GoogleProfile } from './user.ts';
import { call, inTauri } from './host.ts';
import { telemetryStatus, setConsent, hasConsent, TELEMETRY_FIELDS, type TelemetryStatus } from './activitySync.ts';

export default function Welcome({ product, onDone }: { product: { name: string; version: string; credit: string; tagline: string }; onDone: (u: User) => void }) {
  const [name, setName] = useState(loadSavedName());
  const [cls, setCls] = useState(loadSavedClass());
  const [tele, setTele] = useState<TelemetryStatus>({ enabled: false, server: '' }); const [agree, setAgree] = useState(hasConsent(localStorage));
  useEffect(() => { void telemetryStatus().then(setTele); }, []);
  const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const guest = () => { const n = cleanName(name); if (!n) { setNote('Type your name to continue as a guest.'); return; } if (!cls) { setNote('Choose your class (A–G) to continue.'); return; } if (tele.enabled && !agree) { setNote('Tick the box to agree to class activity sharing to continue.'); return; } setConsent(localStorage, tele.enabled && agree); saveName(n); saveClass(cls); onDone({ name: n, provider: 'guest', cls }); };
  const google = async () => {
    if (!cls) { setNote('Choose your class (A–G) first.'); return; }
    if (tele.enabled && !agree) { setNote('Tick the box to agree to class activity sharing first.'); return; }
    if (!googleAvailable(inTauri())) { setNote(GOOGLE_UNAVAILABLE_MESSAGE); return; }
    setBusy(true); setNote('Waiting for Google in your browser… (you can close that tab to cancel after 5 minutes)');
    try { const p = await call<GoogleProfile>('google_sign_in'); onDone({ name: cleanName(p.name) || 'Google user', provider: 'google', email: p.email, cls }); saveClass(cls); setConsent(localStorage, tele.enabled && agree); }
    catch (e) { setNote(String(e)); } finally { setBusy(false); }
  };
  return (
    <main className="welcome" aria-labelledby="welcome-title">
      <img src="/icon.png" alt="" width={64} height={64} />
      <h1 id="welcome-title">{product.name}</h1>
      <p>{product.tagline}</p>
      <label className="field-row">Class code (A–G)
        <select className="field" aria-label="Class code" value={cls} onChange={(e) => setCls(e.target.value)}>
          <option value="">Choose your class…</option>
          {CLASS_CODES.map((c) => <option key={c} value={c}>Class {c}</option>)}
        </select>
      </label>
      {tele.enabled && <label className="note" style={{ textAlign: 'left', maxWidth: 420 }}><input type="checkbox" aria-label="Agree to class activity sharing" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> This copy of LES shares class activity with your institution's server ({tele.server}): {TELEMETRY_FIELDS.join('; ')}. Your code, circuits and measurements are never sent. I agree.</label>}
      <button type="button" className="pill google" onClick={google} disabled={busy} aria-describedby="welcome-note">{busy ? 'Waiting for Google…' : 'Continue with Google'}</button>
      <div className="or" aria-hidden="true">or</div>
      <label className="field-row">Your name
        <input className="field" value={name} maxLength={40} autoComplete="off" placeholder="e.g. Asha" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') guest(); }} />
      </label>
      <button type="button" className="pill primary" onClick={guest}>Continue as guest (offline)</button>
      <p id="welcome-note" className="note" role="status">{note}</p>
      <p className="note"><strong>{product.credit}</strong> · {product.version}</p>
    </main>
  );
}
