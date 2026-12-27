// "Exam report" dialog: who the candidate is, an optional inference, then a Word document. Works for unfinished work too. Created by AarushLohit.
import { useState } from 'react';
import { validateStudent } from './studentId.ts';
import { templateFromJson } from './recordDoc.ts';
import { buildExamDocx, type ExamInput } from './examDoc.ts';
import { circuitSvgMarkup, svgToPng } from './circuitImage.ts';
import { saveExamReport } from './host.ts';
import { logEvent, setActor } from './activityLog.ts';
import { CLASS_CODES, batchLabel } from './user.ts';
import tpl from './record/template.json';

export function ExamReport({ work, onSaved, onClose }: { work: () => Omit<ExamInput, 'name' | 'reg' | 'cls' | 'finishedAt' | 'circuitPng' | 'inference'>; onSaved: () => void; onClose: () => void }) {
  const [name, setName] = useState(''); const [reg, setReg] = useState(''); const [cls, setCls] = useState(''); const [inference, setInference] = useState('');
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false); const [touched, setTouched] = useState(false);
  const v = validateStudent(name, reg);
  const save = async () => {
    setTouched(true); if (!v.ok || busy) return; setBusy(true); setMsg('');
    try {
      const w = work(); const svg = document.querySelector<SVGSVGElement>('.wokwi-canvas svg[role="application"]'); const c = svg && w.parts.length ? circuitSvgMarkup(svg) : null;
      const bytes = buildExamDocx({ ...w, name: v.name, reg: v.reg, cls, finishedAt: Date.now(), inference, circuitPng: c ? await svgToPng(c.markup, c.bounds.w, c.bounds.h) : null }, templateFromJson(tpl));
      const where = await saveExamReport(bytes); setActor(v.name, cls); logEvent('exam-report', w.practicum.n || undefined, v.reg); setMsg(`Saved: ${where}`); onSaved();
    } catch (e) { setMsg(`Export failed: ${e instanceof Error ? e.message : String(e)}`); } finally { setBusy(false); }
  };
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Exam report" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="modal-card" style={{ width: 'min(560px, 100%)' }}>
        <div className="modal-head"><b>Exam report</b><button className="pill" onClick={onClose} aria-label="Close">✕</button></div>
        <p className="note">Your circuit, program and output are added automatically, exactly as they are now.</p>
        <label className="note" style={{ display: 'grid', gap: 4 }}>Name
          <input className="field" value={name} maxLength={40} autoComplete="off" onChange={(e) => setName(e.target.value)} /></label>
        <label className="note" style={{ display: 'grid', gap: 4 }}>Register number
          <input className="field" value={reg} maxLength={16} autoComplete="off" placeholder="URK25CS6024" aria-invalid={touched && !v.ok} onChange={(e) => setReg(e.target.value)} /></label>
        <label className="note" style={{ display: 'grid', gap: 4 }}>Batch (optional)
          <select className="field" value={cls} onChange={(e) => setCls(e.target.value)}><option value="">Not given</option>{CLASS_CODES.map((c) => <option key={c} value={c}>{batchLabel(c)}</option>)}</select></label>
        <label className="note" style={{ display: 'grid', gap: 4 }}>Inference: what does your output show?
          <textarea className="field" rows={5} maxLength={4000} value={inference} onChange={(e) => setInference(e.target.value)} /></label>
        {touched && !v.ok && <p role="alert" style={{ color: 'var(--bad, #c0392b)', margin: 0 }}>{v.error}</p>}
        <div className="row"><button className="pill primary" onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Save report (.docx)'}</button><button className="pill" onClick={onClose}>Close</button></div>
        <p role="status" className="note" style={{ margin: 0 }}>{msg}</p>
      </div>
    </div>);
}
