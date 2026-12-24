// The Projects window: save on one line, click a name to open it, everything else behind the row's menu. Created by AarushLohit.
// Trash and Duplicate act at once because both can be undone; only Rename asks for anything.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { call, inTauri } from './host.ts';
import { exportWokwi, importWokwi, type Circuit } from '../../../packages/circuit/index.ts';
import type { History } from '../../../packages/circuit/history.ts';
import { projectManifest } from './help/agentPrompt.ts';
import { packSources, unpackSources, type ProjectSources } from './projectSrc.ts';
import { importProjectFile } from './ProjectFile.ts';
import { copyName, noteRecent, visible, MAX_NAME, type ProjectEntry } from './projectList.ts';

type Action = 'rename' | 'duplicate' | 'trash' | 'restore';
const DONE: Record<Action, (from: string, to: string) => string> = { rename: (a, b) => `Renamed “${a}” to “${b}”.`, duplicate: (_a, b) => `Made “${b}”.`, trash: (a) => `Moved “${a}” to Trash.`, restore: (a) => `Restored “${a}”.` };

type Target = { history: History<Circuit>; bump: () => void; setName: (name: string) => void; applySources: (s: ProjectSources) => void; onOpened: (name: string) => void };
/** Opens a saved project in the workspace. Returns what went wrong, or null; on failure the current circuit is kept. */
export async function openProject(n: string, { history, bump, setName, applySources, onOpened }: Target): Promise<string | null> {
  try {
    const f = await call<Record<string, string>>('project_load', { name: n });
    const r = importWokwi(f['diagram.json'] ?? '');
    if (!r.ok) return `“${n}”: diagram.json invalid — ${r.diagnostics.map((d) => d.code).join(', ')}. Current circuit kept.`;
    history.apply(`Open project ${n}`, () => r.circuit);
    const src = unpackSources(f['project.json']); if (src) applySources(src);
    noteRecent(n); onOpened(n); bump(); setName(n); return null;
  } catch (e) { return `Open failed: ${e}`; }
}

export function Projects({ target, name, sources, onBlank }: { target: Target; name: string; sources: ProjectSources; onBlank: () => void }) {
  const { history, setName } = target;
  const [list, setList] = useState<ProjectEntry[] | null>(null);
  const [query, setQuery] = useState(''); const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; undo?: string } | null>(null);
  const [menu, setMenu] = useState<string | null>(null); const [editing, setEditing] = useState<{ from: string; to: string } | null>(null); const [trashOpen, setTrashOpen] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const say = (text: string, undo?: string) => setMsg({ text, undo });
  const refresh = () => call<ProjectEntry[]>('project_list').then(setList).catch((e) => say(String(e)));
  useEffect(() => { if (inTauri()) refresh(); }, []);

  const manage = async (action: Action, source: string, to = source) => {
    if (busy) return; setBusy(true); setMenu(null);
    try {
      const result = await call<string>('project_manage', { name: source, action, target: to });
      if (action === 'rename') { noteRecent(result); if (name === source) setName(result); }
      if (name === source && action === 'trash') setName('');
      setEditing(null); say(DONE[action](source, result), action === 'trash' ? source : undefined); await refresh();
    } catch (e) { say(String(e)); } finally { setBusy(false); }
  };
  const save = async () => {
    try {
      const files: Record<string, string> = { 'diagram.json': exportWokwi(history.state) };
      // The complete project is saved: circuit AND source files (.ino/.cpp/.h per board) AND the execution mode, inside project.json under "les".
      // Imported project metadata is preserved when updating a saved project.
      let manifest: Record<string, unknown> = projectManifest(name) as unknown as Record<string, unknown>;
      if (list?.some((p) => !p.trashed && p.name === name)) { try { const cur = await call<Record<string, string>>('project_load', { name }); if (cur['project.json']) manifest = JSON.parse(cur['project.json']); } catch { /* new manifest */ } }
      manifest.les = packSources(sources); files['project.json'] = JSON.stringify(manifest, null, 2);
      await call('project_save', { name, files }); noteRecent(name); say(`Saved “${name}”.`); refresh();
    } catch (e) { say(`Save failed: ${e}`); }
  };
  const load = async (n: string) => { const err = await openProject(n, target); if (err) say(err); };
  const exportFile = async (n: string) => { setMenu(null); try { say(`Exported to ${await call<string>('project_export_lesproj', { name: n })}`); } catch (e) { say(`Export failed: ${e}`); } };
  const openFile = async (f: File | undefined) => { if (file.current) file.current.value = ''; if (!f) return; const r = await importProjectFile(f); say(r.text); if (r.name) { refresh(); load(r.name); } };

  if (!inTauri()) return <p className="note">Projects are saved by the desktop app.</p>;
  const saved = visible(list ?? [], query, false), trash = visible(list ?? [], '', true); const many = (list ?? []).filter((p) => !p.trashed).length > 6;
  return (
    <div className="projects">
      <form className="save-line" onSubmit={(e) => { e.preventDefault(); if (name && !busy) save(); }}>
        <input className="field" value={name} onChange={(e) => setName(e.target.value)} aria-label="Project name" placeholder="Name this project" maxLength={MAX_NAME} />
        <button className="pill primary" disabled={!name || busy}>Save project</button>
      </form>
      <p className="project-msg" role="status">{msg?.text}{msg?.undo && <button className="link" onClick={() => manage('restore', msg.undo!)}>Undo</button>}</p>
      {many && <input className="field" type="search" aria-label="Search projects" placeholder="Search projects" value={query} onChange={(e) => setQuery(e.target.value)} />}
      {list && saved.length === 0 && <p className="projects-empty">{query ? `Nothing matches “${query}”.` : 'No projects yet. Name your circuit above and save it.'}</p>}
      <table className="project-list"><tbody>{saved.map((p, i) => {
        const edit = editing?.from === p.name ? editing : null;
        return <tr key={p.name} style={{ '--i': Math.min(i, 8) } as CSSProperties} className={p.name === name ? 'current' : ''}>
          <td onClick={edit ? undefined : () => load(p.name)}>{edit
            ? <form className="save-line" onSubmit={(e) => { e.preventDefault(); manage('rename', edit.from, edit.to); }}>
                <input className="field" autoFocus aria-label="New project name" maxLength={MAX_NAME} value={edit.to} onChange={(e) => setEditing({ ...edit, to: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') setEditing(null); }} />
                <button className="pill primary" disabled={busy || !edit.to}>Confirm</button><button type="button" className="pill" onClick={() => setEditing(null)}>Cancel</button></form>
            : p.name}</td>
          {!edit && <td><div className="row-actions">
            {menu === p.name && <span className="row-menu">
              <button className="pill" onClick={() => { setMenu(null); setEditing({ from: p.name, to: p.name }); }}>Rename</button>
              <button className="pill" disabled={busy} onClick={() => manage('duplicate', p.name, copyName(p.name, list ?? []))}>Duplicate</button>
              <button className="pill" onClick={() => exportFile(p.name)}>Export file</button>
              <button className="pill" disabled={busy} onClick={() => manage('trash', p.name)}>Move to Trash</button></span>}
            {menu !== p.name && <button className="pill" onClick={() => load(p.name)}>Open</button>}
            <button className="pill dots" aria-label={`More actions for ${p.name}`} aria-expanded={menu === p.name} onClick={() => setMenu(menu === p.name ? null : p.name)}><span aria-hidden="true">{menu === p.name ? '×' : '•••'}</span></button></div></td>}
        </tr>; })}</tbody></table>
      <div className="project-foot">
        <button className="link" onClick={onBlank}>New blank circuit</button>
        <button className="link" onClick={() => file.current?.click()}>Open a project file</button>
        {trash.length > 0 && <button className="link" aria-expanded={trashOpen} onClick={() => setTrashOpen((v) => !v)}>Trash ({trash.length})</button>}
        <input ref={file} type="file" accept=".lesproj" hidden onChange={(e) => openFile(e.target.files?.[0])} />
      </div>
      {trashOpen && trash.length > 0 && <table className="project-list trash"><tbody>{trash.map((p, i) => <tr key={p.name} style={{ '--i': i } as CSSProperties}><td>{p.name}</td><td><div className="row-actions"><button className="pill" disabled={busy} onClick={() => manage('restore', p.name)}>Restore</button></div></td></tr>)}</tbody></table>}
    </div>);
}
