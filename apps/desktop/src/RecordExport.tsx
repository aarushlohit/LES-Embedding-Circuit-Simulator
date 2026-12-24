// "Export record": fills the practicum template and appends the student's own circuit and code. Asks only for name and register number; the written sections are drafted from the run and can be edited.
// Nothing is uploaded; name/register number live only in this dialog. Created by AarushLohit.
import { useState } from 'react';
import { practicumByNumber } from './practicum.ts';
import { validateStudent } from './studentId.ts';
import { buildRecordDocx, templateFromJson } from './recordDoc.ts';
import { circuitSvgMarkup, svgToPng } from './circuitImage.ts';
import { saveRecord } from './host.ts';
import { logEvent } from './activityLog.ts';
import type { Report } from './recordReport.ts';
import tpl from './record/template.json';

const SECTIONS = [['procedure', 'Procedure followed (one step per line)'], ['observations', 'Observations'], ['results', 'Results'], ['interpretation', 'Interpretation of outputs'], ['conclusion', 'Conclusions']] as const;
const today = () => { const d = new Date(); const p = (n: number) => String(n).padStart(2, '0'); return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`; };

export function RecordExport({ practicum, cls, files, circuitNote, defaultName, draft, onClose }: { practicum: number; cls?: string; files: { name: string; content: string }[]; /** set when the work has no circuit: printed instead of the canvas picture */ circuitNote?: string; defaultName: string; /** written sections drafted from the run */ draft: () => Report | undefined; onClose: () => void }) {
  const [name, setName] = useState(defaultName); const [reg, setReg] = useState('');
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false); const [touched, setTouched] = useState(false);
  const [report, setReport] = useState(draft); const [text, setText] = useState<Record<string, string>>({});
  const v = validateStudent(name, reg); const p = practicumByNumber(practicum);
  const run = async () => {
    setTouched(true); if (!v.ok || !p || busy) return; setBusy(true); setMsg('');
    try {
      const svg = circuitNote ? null : document.querySelector<SVGSVGElement>('.wokwi-canvas svg[role="application"]'); const c = svg ? circuitSvgMarkup(svg) : null;
      const circuitPng = c ? await svgToPng(c.markup, c.bounds.w, c.bounds.h) : null;
      const bytes = buildRecordDocx({ practicum: p, name: v.name, reg: v.reg, date: today(), cls, files, circuitPng, circuitNote, report }, templateFromJson(tpl));
      const where = await saveRecord(bytes); logEvent('record-export', practicum, v.reg); setMsg(`Saved: ${where}`);
    } catch (e) { setMsg(`Export failed: ${e instanceof Error ? e.message : String(e)}`); } finally { setBusy(false); }
  };
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Export practicum record" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="modal-card" style={{ width: 'min(560px, 100%)' }}>
        <div className="modal-head"><b>Export record — Practicum {practicum}</b><button className="pill" onClick={onClose} aria-label="Close">✕</button></div>
        <p className="note">The record (Word document) is filled for this practicum. {circuitNote ? 'The program source is added automatically.' : 'Your current circuit diagram and code are added automatically.'} {report ? 'The procedure, observations, results, interpretation and conclusion are written from your run.' : ''}</p>
        <label className="note" style={{ display: 'grid', gap: 4 }}>Name
          <input className="field" value={name} maxLength={40} autoComplete="off" onChange={(e) => setName(e.target.value)} /></label>
        <label className="note" style={{ display: 'grid', gap: 4 }}>Register number
          <input className="field" value={reg} maxLength={16} autoComplete="off" placeholder="URK25CS6024" aria-invalid={touched && !v.ok} onChange={(e) => setReg(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void run(); }} /></label>
        {report && <details className="record-text"><summary>Check or edit the written sections</summary>
          {SECTIONS.map(([k, label]) => <label key={k} className="note">{label}
            <textarea className="field" rows={k === 'observations' ? 7 : 4} value={text[k] ?? report[k].join('\n')} onChange={(e) => { const t = e.target.value; setText((x) => ({ ...x, [k]: t })); setReport({ ...report, [k]: t.split('\n').map((l) => l.trim()).filter(Boolean) }); }} /></label>)}
        </details>}
        {touched && !v.ok && <p role="alert" style={{ color: 'var(--bad, #c0392b)', margin: 0 }}>{v.error}</p>}
        <div className="row"><button className="pill primary" onClick={() => void run()} disabled={busy}>{busy ? 'Exporting…' : 'Export .docx'}</button><button className="pill" onClick={onClose}>Close</button></div>
        <p role="status" className="note" style={{ margin: 0 }}>{msg}</p>
      </div>
    </div>
  );
}
