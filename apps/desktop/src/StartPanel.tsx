// What the Simulator page shows while nothing is open: carry on, open a recent project, or pick a practicum. Created by AarushLohit.
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { call, inTauri } from './host.ts';
import { loadRecent, recentFirst, type ProjectEntry } from './projectList.ts';

const SHOWN = 5;
export function StartPanel({ draft, practicums, onContinue, onOpen, onAllProjects, onBlank }: {
  draft: { project: string; savedAt: number } | null; practicums: { key: string; label: string; name: string; locked: ReactNode; disabled?: string; open: () => void }[];
  onContinue: () => void; onOpen: (name: string) => Promise<string | null>; onAllProjects: () => void; onBlank: () => void;
}) {
  const [list, setList] = useState<string[] | null>(null); const [error, setError] = useState('');
  useEffect(() => { if (inTauri()) call<ProjectEntry[]>('project_list').then((l) => setList(recentFirst(l, loadRecent()))).catch((e) => setError(String(e))); }, []);
  const open = async (n: string) => setError(await onOpen(n) ?? '');
  return (
    <main className="start-panel" aria-label="Open something to simulate"><div className="start-inner">
      <h1>Nothing open yet</h1>
      <p className="start-lede">Pick up a project, or open any practicum.</p>
      <div className="start-actions">
        {draft && <button className="pill primary" onClick={onContinue} title={`Autosaved ${new Date(draft.savedAt).toLocaleString()}`}>Continue {draft.project ? `“${draft.project}”` : 'unsaved work'}</button>}
        <button className={`pill${draft ? '' : ' primary'}`} onClick={onBlank}>New blank project</button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="start-cols">
        <section aria-labelledby="start-recent"><h2 id="start-recent">Recent projects</h2>
          {list?.length ? <ul className="start-list">{list.slice(0, SHOWN).map((n, i) => <li key={n} style={{ '--i': i } as CSSProperties}><button onClick={() => open(n)}>{n}</button></li>)}</ul> : <p className="note">{list ? 'Projects you save will be listed here.' : inTauri() ? '' : 'Projects are saved by the desktop app.'}</p>}
          <button className="link" onClick={onAllProjects}>{(list?.length ?? 0) > SHOWN ? `All ${list!.length} projects` : 'Open Projects'}</button>
        </section>
        <section aria-labelledby="start-prac"><h2 id="start-prac">Practicums</h2>
          <ul className="start-list two">{practicums.map((p, i) => <li key={p.key} style={{ '--i': i } as CSSProperties}><button disabled={!!p.disabled} title={p.disabled} onClick={p.open}><span className="n">{p.label}</span>{p.name}{p.locked}</button></li>)}</ul>
        </section>
      </div>
    </div></main>);
}
