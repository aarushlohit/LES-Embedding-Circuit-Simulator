// Export / open a portable .lesproj project file. Created by AarushLohit.
// The archive is validated by the desktop host before anything is saved; the project is then opened through the
// normal loader, which re-checks diagram.json with importWokwi.
import { useRef, useState } from 'react';
import { call, callRaw, inTauri } from './host.ts';

const MAX_BYTES = 16 * 1024 * 1024;
type Imported = { name: string; notStored: string[]; requiredCapabilities: string[] };

export function ProjectFile({ name, onImported }: { name: string; onImported: (name: string) => void }) {
  const [msg, setMsg] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const exportFile = async () => {
    try { setMsg(`Exported to ${await call<string>('project_export_lesproj', { name })}`); } catch (e) { setMsg(`Export failed: ${e}`); }
  };
  const openFile = async (f: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!f) return;
    if (f.size > MAX_BYTES) { setMsg('Open failed: file is larger than 16 MB.'); return; }
    try {
      const r = await callRaw<Imported>('project_import_lesproj', new Uint8Array(await f.arrayBuffer()));
      setMsg(`Added project “${r.name}”.${r.notStored.length ? ` Not kept (not supported yet): ${r.notStored.join(', ')}.` : ''}`);
      onImported(r.name);
    } catch (e) { setMsg(`Open failed: ${e}`); }
  };
  return (
    <>
      <div className="row">
        <button className="pill" onClick={exportFile} disabled={!inTauri()}>Export project file</button>
        <button className="pill" onClick={() => input.current?.click()} disabled={!inTauri()}>Open project file</button>
        <input ref={input} type="file" accept=".lesproj" hidden onChange={(e) => openFile(e.target.files?.[0])} />
      </div>
      {msg && <p className="note" role="status">{msg}</p>}
    </>);
}
