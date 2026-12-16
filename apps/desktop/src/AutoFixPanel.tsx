// "Check circuit" panel: plain-language wiring problems, one Fix button each (preview → confirm). Created by AarushLohit.
// Deterministic rules only (packages/circuit/autofix.ts). Nothing is ever applied without an explicit click; firmware is never touched.
import { useState } from 'react';
import type { Circuit } from '../../../packages/circuit/index.ts';
import type { History } from '../../../packages/circuit/history.ts';
import { analyseCircuit, applyAutoFixTx, previewProposal, type Finding } from '../../../packages/circuit/autofix.ts';

export function AutoFixPanel({ history, rev, bump }: { history: History<Circuit>; rev: number; bump: () => void }) {
  const [result, setResult] = useState<{ rev: number; findings: Finding[] } | null>(null);
  const [open, setOpen] = useState<string | null>(null);      // finding whose Fix preview is showing
  const [details, setDetails] = useState<string | null>(null); // finding whose Details are showing
  const [msg, setMsg] = useState('');
  const check = (r = rev) => { setResult({ rev: r, findings: analyseCircuit(history.state) }); setOpen(null); };
  const stale = result && result.rev !== rev;

  const apply = (f: Finding) => {
    const r = applyAutoFixTx(history, f.proposal!);
    if (r.ok) { setMsg('Fixed. Press Undo (Ctrl+Z) to take it back.'); bump(); check(rev + 1); } else { setMsg(`Not applied: ${r.error}`); setOpen(null); }
  };

  return (
    <section className="card" aria-label="Check circuit" style={{ margin: '8px 0' }}>
      <div className="row">
        <button className="pill primary" onClick={() => { setMsg(''); check(); }}>Check circuit</button>
        <span className="note">Checks the wiring only. It never changes your code.</span>
      </div>
      {stale && <p className="note">The circuit changed — press Check circuit again.</p>}
      {result && !stale && (result.findings.length === 0
        ? <p className="note" role="status">No problems found.</p>
        : <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0' }}>
          {result.findings.map((f) => {
            const pv = open === f.id && f.proposal ? previewProposal(history.state, f.proposal) : null;
            return (
              <li key={f.id} style={{ padding: '6px 0', borderTop: '1px solid var(--line-strong)' }}>
                <div className="row">
                  <span className="badge">{f.severity === 'definite' ? 'Problem' : 'Check'}</span>
                  <span>{f.summary}</span><span className="spacer" />
                  {f.proposal && <button className="pill" onClick={() => setOpen(open === f.id ? null : f.id)}>Fix</button>}
                  <button className="pill" aria-expanded={details === f.id} onClick={() => setDetails(details === f.id ? null : f.id)}>Details</button>
                </div>
                {pv && <div className="note" style={{ marginTop: 4 }}>
                  {pv.ok ? <><div>This will:</div><ul>{pv.lines.map((l, i) => <li key={i}>{l}</li>)}</ul></> : <div role="alert">{pv.error}</div>}
                  <div className="row">
                    {pv.ok && <button className="pill primary" onClick={() => apply(f)}>Apply fix</button>}
                    <button className="pill" onClick={() => setOpen(null)}>Cancel</button>
                  </div>
                </div>}
                {details === f.id && <div className="note" style={{ marginTop: 4 }}>
                  <div>{f.details}</div>
                  {f.severity === 'uncertain' && <div>Marked “Check”: it depends on your code or intent, which LES cannot see.</div>}
                  {!f.proposal && f.noProposalReason && <div>No automatic fix: {f.noProposalReason}</div>}
                  <div className="mono">Rule {f.code}</div>
                </div>}
              </li>);
          })}
        </ul>)}
      {msg && <p className="note" role="status">{msg}</p>}
    </section>);
}
