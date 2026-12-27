// "Info" tab: a detailed write-up for the experiment on screen. Parts and wiring are generated from the example's circuit;
// availability, manual pages, checks and limits come from the experiment manifests, so they cannot drift from the code.
import { AVAILABILITY_LABEL, validateManifest, type ExperimentManifest } from '../../../packages/experiment-schema/index.ts';
import { REGISTRY } from '../../../packages/circuit/registry.ts';
import { EXAMPLES } from './examples.ts';
import { EXPERIMENT_INFO } from './experimentInfo.ts';
import { practicumInfoSections, practicumByNumber } from './practicum.ts';
import { examSections, type CustomQuestion } from './exam.ts';

const files = import.meta.glob('../../../packages/experiment-schema/manifests/*.json', { eager: true, import: 'default' });
const MANIFESTS = new Map<number, ExperimentManifest>();
for (const json of Object.values(files)) { const r = validateManifest(json); if (r.ok) MANIFESTS.set(r.manifest.id, r.manifest); }

type Conn = [string, string, ...unknown[]];
type Circ = { parts: { id: string; type: string; attrs?: Record<string, unknown> }[]; connections: Conn[] };

const FIDELITY: Record<string, string> = { 'visual-only': 'visual only (drawn, not electrically solved)', behavioral: 'behavioural model', 'electrical': 'electrical model' };
const sec = { margin: '14px 0 4px', fontSize: 13, letterSpacing: '.02em' } as const;

function List({ items }: { items: string[] }) { return <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>{items.map((t, i) => <li key={i} style={{ margin: '3px 0' }}>{t}</li>)}</ul>; }

export function InfoTab({ infoKey, practicum = null, exam = false, custom }: { /** the examiner's own question (exam mode) */ custom?: CustomQuestion; infoKey: string | null; practicum?: number | null; /** show only the question and the parts */ exam?: boolean }) {
  if (custom) return (
    <section className="panel" aria-label="Custom question" style={{ padding: '10px 16px 18px', overflow: 'auto', lineHeight: 1.5 }}>
      <h3 style={{ margin: '4px 0' }}>{custom.title}</h3>
      <p className="note">Exam mode: add a board and parts from the Parts drawer, wire them, write the program and press Start. Use <b>Exam report</b> to submit; you can submit unfinished work too.</p>
      <h4 style={sec}>Question</h4><p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{custom.question}</p>
    </section>);
  const sections = practicum !== null ? (exam ? examSections(practicum) : practicumInfoSections(practicum)) : null;
  if (practicum !== null && sections) {
    const p = practicumByNumber(practicum)!;
    return (
      <section className="panel" aria-label={`Practicum ${p.n} information`} style={{ padding: '10px 16px 18px', overflow: 'auto', lineHeight: 1.5 }}>
        <h3 style={{ margin: '4px 0' }}>Practicum {p.n} — {p.title}</h3>
        {exam ? <p className="note">Exam mode: build the circuit, write the program and press Start. Use <b>Exam report</b> to submit; you can submit unfinished work too.</p> : <p className="note">Practicum mode: nothing is pre-built. Add the parts, wire them and write the code yourself, following the procedure below. Use <b>Export record</b> when you are done.</p>}
        {sections.map((x) => <div key={x.heading}><h4 style={sec}>{x.heading}</h4>{x.heading === 'Procedure (step by step)'
          ? <ol style={{ margin: '4px 0 0 18px', padding: 0 }}>{x.items.map((t, i) => <li key={i} style={{ margin: '3px 0' }}>{t}</li>)}</ol>
          : <List items={x.items} />}</div>)}
      </section>
    );
  }
  const info = infoKey ? EXPERIMENT_INFO[infoKey] : undefined;
  if (!info) {
    return (
      <section className="panel" aria-label="Experiment information" style={{ padding: 14 }}>
        <h3 style={{ marginTop: 0 }}>Experiment information</h3>
        <p className="note">No experiment is loaded. Load an example (or pick an experiment) and this tab explains it: what it teaches, how to run it, what you should see, how it is wired and what the simulator can and cannot claim.</p>
      </section>
    );
  }
  const ex = EXAMPLES.find((e) => e.id === infoKey);
  const circ = ex ? (ex.circuit as Circ) : null;
  const m = info.manifest ? MANIFESTS.get(info.manifest) : undefined;
  return (
    <section className="panel" aria-label={`Experiment information: ${info.title}`} style={{ padding: '10px 16px 18px', overflow: 'auto', lineHeight: 1.5 }}>
      <h3 style={{ margin: '4px 0' }}>{info.title}</h3>
      {m && <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <span className="badge" aria-label={`Availability: ${AVAILABILITY_LABEL[m.availability]}`}>{AVAILABILITY_LABEL[m.availability]}</span>
        <span className="note">Lab manual pages {m.manualPages.from}–{m.manualPages.to} · {m.board}</span></div>}
      <p style={{ margin: '8px 0' }}><b>Objective.</b> {info.objective}</p>

      <h4 style={sec}>Key ideas</h4><List items={info.concepts} />
      <h4 style={sec}>How to run it</h4>
      <ol style={{ margin: '4px 0 0 18px', padding: 0 }}>{info.steps.map((t, i) => <li key={i} style={{ margin: '3px 0' }}>{t}</li>)}</ol>
      <h4 style={sec}>What you should see</h4><List items={info.expect} />
      <h4 style={sec}>What to watch</h4><List items={info.watch} />
      <h4 style={sec}>Try next</h4><List items={info.tryNext} />

      {circ && <>
        <h4 style={sec}>Parts (as loaded)</h4>
        <table style={{ borderCollapse: 'collapse', fontSize: 12 }} aria-label="Parts used">
          <thead><tr><th align="left" style={{ paddingRight: 14 }}>Id</th><th align="left" style={{ paddingRight: 14 }}>Part</th><th align="left" style={{ paddingRight: 14 }}>Settings</th><th align="left">Model</th></tr></thead>
          <tbody>{circ.parts.map((p) => {
            const r = REGISTRY[p.type as keyof typeof REGISTRY] as { label?: string; fidelity?: string } | undefined;
            const attrs = Object.entries(p.attrs ?? {}).map(([k, v]) => `${k} = ${String(v)}`).join(', ');
            return <tr key={p.id} style={{ borderTop: '1px solid var(--line)' }}><td style={{ paddingRight: 14 }}><code>{p.id}</code></td><td style={{ paddingRight: 14 }}>{r?.label ?? p.type}</td><td style={{ paddingRight: 14 }}>{attrs || '—'}</td><td>{FIDELITY[r?.fidelity ?? ''] ?? r?.fidelity ?? '—'}</td></tr>;
          })}</tbody>
        </table>
        <h4 style={sec}>Wiring (as loaded)</h4>
        <ul style={{ margin: '4px 0 0 18px', padding: 0, columns: 2, fontFamily: 'var(--mono, monospace)', fontSize: 12 }} aria-label="Wires">{circ.connections.map((c, i) => <li key={i}>{c[0]} → {c[1]}</li>)}</ul>
      </>}

      <h4 style={sec}>Accuracy and limits</h4>
      <List items={[
        'This is a simulation. Behavioural and numerical models stand in for real electronics; values are not hardware measurements.',
        'Anything you set by hand (a part’s manual override) is labelled "manual" and is not a measurement or firmware output.',
        ...(m ? [m.availabilityReason, ...m.knownLimitations] : []),
      ]} />
      {m && m.expectedAssertions.length > 0 && <><h4 style={sec}>Checks the project verifies for this experiment</h4><List items={m.expectedAssertions} /></>}
    </section>
  );
}
