// Sign-in page, shown before the dashboard and loaded lazily. Created by AarushLohit.
// Google sign-in needs the owner's OAuth client and the verified desktop flow (blueprint §17); it is NOT available in this build and the button says so.
// Guest access is fully offline: the name is kept on this computer only and never sent anywhere.
import { useState } from 'react';
import type { User } from './user.ts';
import { cleanName, GOOGLE_AVAILABLE, GOOGLE_UNAVAILABLE_MESSAGE, loadSavedName, saveName } from './user.ts';

export default function Welcome({ product, onDone }: { product: { name: string; version: string; credit: string; tagline: string }; onDone: (u: User) => void }) {
  const [name, setName] = useState(loadSavedName());
  const [note, setNote] = useState('');
  const guest = () => { const n = cleanName(name); if (!n) { setNote('Type your name to continue as a guest.'); return; } saveName(n); onDone({ name: n, provider: 'guest' }); };
  return (
    <main className="welcome" aria-labelledby="welcome-title">
      <img src="/icon.png" alt="" width={64} height={64} />
      <h1 id="welcome-title">{product.name}</h1>
      <p>{product.tagline}</p>
      <button type="button" className="pill google" onClick={() => setNote(GOOGLE_AVAILABLE ? '' : GOOGLE_UNAVAILABLE_MESSAGE)} aria-describedby="welcome-note">Continue with Google</button>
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
