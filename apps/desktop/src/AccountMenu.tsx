// Who is signed in, on every page, with Log out one click away. Created by AarushLohit.
import { useEffect, useRef, useState } from 'react';
import { batchLabel, type User } from './user.ts';

export function AccountMenu({ user, onLogOut }: { user: User; onLogOut: () => void }) {
  const [open, setOpen] = useState(false); const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }; const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('button')?.focus(); } };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', esc); return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className="account" ref={box}>
      <button className="pill account-btn" aria-label={`Account: ${user.name}`} aria-expanded={open} onClick={() => setOpen((v) => !v)}><span className="avatar" aria-hidden="true">{[...user.name][0]?.toUpperCase()}</span><span className="account-name">{user.name}</span></button>
      {open && <div className="account-menu" role="group" aria-label="Account">
        <b>{user.name}</b>
        <span>{user.provider === 'google' ? user.email ?? 'Google account' : 'Guest on this computer'}</span>
        <span>{batchLabel(user.cls)}</span>
        <p>You stay logged in until you log out. Your projects stay on this computer.</p>
        <button className="pill primary" onClick={onLogOut}>Log out</button>
      </div>}
    </div>);
}
