// Settings: signed updates. Nothing is downloaded or installed without an explicit click and a confirmation. Created by AarushLohit.
import { useEffect, useReducer, useRef } from 'react';
import { call, inTauri } from './host.ts';
import { CompilePolicy } from './CompilePolicy.tsx';
import { fmtBytes, initial, percent, reduce, type Check } from './updaterState.ts';

export function Settings() {
  const [s, dispatch] = useReducer(reduce, initial);
  const live = useRef(true);
  useEffect(() => { live.current = true; if (inTauri()) void call<Check>('updater_status').then((c) => live.current && dispatch({ t: 'checked', c })).catch(() => {}); return () => { live.current = false; }; }, []);
  // while a download runs, poll the host (no event permissions are granted to the window)
  useEffect(() => {
    if (s.phase !== 'downloading') return; const id = setInterval(() => { void call<{ state: string; downloaded: number; total: number | null; error?: string | null }>('updater_progress').then((p) => {
      if (!live.current) return; if (p.state === 'ready') dispatch({ t: 'ready' }); else if (p.state === 'failed') dispatch({ t: 'failed', message: p.error ?? 'download failed' }); else dispatch({ t: 'progress', downloaded: p.downloaded, total: p.total }); }).catch(() => {}); }, 400);
    return () => clearInterval(id);
  }, [s.phase]);
  const check = async () => { dispatch({ t: 'checking' }); try { dispatch({ t: 'checked', c: await call<Check>('updater_check') }); } catch (e) { dispatch({ t: 'failed', message: String(e) }); } };
  const download = async () => {
    const v = s.check?.version; if (!window.confirm(`Download Lohit Embedded Studio ${v}? It is verified against the publisher's signature before it can be installed; nothing is installed until you confirm again.`)) return;
    dispatch({ t: 'download-start' }); try { await call('updater_download', { confirmed: true }); } catch (e) { dispatch({ t: 'failed', message: String(e) }); }
  };
  const cancel = async () => { await call('updater_cancel').catch(() => {}); dispatch({ t: 'cancelled' }); };
  const install = async () => {
    if (!window.confirm(`Install version ${s.check?.version} now? Lohit Embedded Studio will restart. Save your work first.`)) return;
    dispatch({ t: 'installing' }); try { await call('updater_install_restart', { confirmed: true }); } catch (e) { dispatch({ t: 'failed', message: String(e) }); }
  };
  const pct = percent(s); const disabled = s.check?.state === 'disabled';
  return (
    <section aria-labelledby="upd-h" className="settings">
      <h2 id="upd-h">Settings · Updates</h2>
      <p>Current version: <strong>{s.check?.current ?? '…'}</strong>{s.phase === 'available' || s.phase === 'downloading' || s.phase === 'ready' ? <> · Available: <strong>{s.check?.version}</strong></> : null}</p>
      {!inTauri() && <p className="note" role="status">Updates are available only in the desktop app.</p>}
      {disabled && <p className="note" role="status">{s.check?.message}</p>}
      <div className="row" style={{ gap: 8 }}>
        <button className="pill primary" onClick={check} disabled={!inTauri() || disabled || ['checking', 'downloading', 'installing'].includes(s.phase)}>{s.phase === 'checking' ? 'Checking…' : 'Check for updates'}</button>
        {s.phase === 'available' && <button className="pill" onClick={download}>Download {s.check?.version}…</button>}
        {s.phase === 'downloading' && <button className="pill" onClick={cancel}>Cancel download</button>}
        {s.phase === 'ready' && <button className="pill primary" onClick={install}>Install and restart…</button>}
      </div>
      {s.phase === 'downloading' && <p role="status">Downloading… {pct === null ? fmtBytes(s.downloaded) : `${pct}% (${fmtBytes(s.downloaded)} of ${fmtBytes(s.total ?? 0)})`}<progress value={pct ?? undefined} max={100} aria-label="Download progress" /></p>}
      {s.phase === 'ready' && <p role="status">Downloaded and signature verified. Ready to install.</p>}
      {s.phase === 'installing' && <p role="status">Installing…</p>}
      {s.check?.state === 'up-to-date' && s.phase === 'idle' && <p role="status">You are up to date.{s.notice ? ` ${s.notice}` : ''}</p>}
      {s.notice && s.phase === 'available' && <p className="note">{s.notice}</p>}
      {s.error && <p className="note canvas-err" role="alert">{s.check?.state === 'offline' ? 'Offline: ' : ''}{s.error}</p>}
      {s.phase === 'available' && s.check?.notes && <><h3>Release notes</h3><pre className="notes">{s.check.notes}</pre></>}
      <p className="note">Updates are signed by the publisher; packages that fail verification, announce a different version than they were signed for, or are not newer than this version are rejected. Created by AarushLohit.</p>
      <CompilePolicy />
    </section>
  );
}
