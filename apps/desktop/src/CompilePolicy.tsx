// Linux and Windows compile inside an OS sandbox. macOS has none in this release, so compiling your own code there is off until the user opts in. Created by AarushLohit.
import { useEffect, useState } from 'react';
import { call, inTauri } from './host.ts';

type Policy = { os: string; sandboxed: boolean; unsandboxedEnabled: boolean };
export function CompilePolicy() {
  const [p, setP] = useState<Policy | null>(null); const [msg, setMsg] = useState('');
  const load = () => { if (inTauri()) void call<Policy>('compile_policy').then(setP).catch(() => {}); };
  useEffect(load, []);
  if (!p) return null;
  if (p.os === 'linux') return <div className="card"><b>Compiling your own code</b><p className="note">{p.sandboxed ? 'Runs inside a bubblewrap sandbox: no network, no access to your files.' : 'The bubblewrap sandbox is not available on this computer, so compiling your own code is refused. Bundled examples and the simulator still work.'}</p></div>;
  if (p.sandboxed) return <div className="card"><b>Compiling your own code</b><p className="note">Runs inside a Windows AppContainer sandbox: no network, no access to your files.</p></div>;
  const toggle = async () => {
    const on = !p.unsandboxedEnabled;
    if (on && !window.confirm('Compiling your own code on this operating system runs the compiler WITHOUT an OS sandbox: a malicious sketch could read or change your files. Only enable this for code you trust. Enable?')) return;
    try { await call('set_unsandboxed_compile', { on, confirmed: true }); setMsg(on ? 'Enabled.' : 'Disabled.'); load(); } catch (e) { setMsg(String(e)); }
  };
  return (
    <div className="card"><b>Compiling your own code</b>
      <p className="note">{p.os === 'windows' ? 'The Windows compiler sandbox could not start on this computer' : 'There is no OS-level sandbox for the compilers on macOS in this release'}, so compiling code you write is <b>off by default</b>. The bundled lab examples and the circuit simulator work normally. LES does not claim secure execution of arbitrary code here.</p>
      <label><input type="checkbox" checked={p.unsandboxedEnabled} onChange={() => void toggle()} /> Allow compiling my own code without a sandbox (advanced)</label>
      {msg && <p role="status" className="note">{msg}</p>}
    </div>
  );
}
