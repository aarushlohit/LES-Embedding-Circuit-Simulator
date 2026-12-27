// Exam mode's own Home (choose a practicum) and its clock. Created by AarushLohit.
import { useEffect, useState } from 'react';
import { PRACTICUMS } from './practicum.ts';
import { cleanQuestion, duration, type CustomQuestion } from './exam.ts';

export function ExamHome({ running, onStart, onCustom, onContinue }: { /** what is in progress, e.g. "Practicum 3" */ running: string | null; onStart: (n: number) => void; onCustom: (q: CustomQuestion) => void; onContinue: () => void }) {
  const [open, setOpen] = useState(false); const [title, setTitle] = useState(''); const [question, setQuestion] = useState(''); const q = cleanQuestion(title, question);
  return (
    <main className="wokwi-home exam-home">
      <div className="wokwi-hero"><div className="home-who"><h1 className="greeting">Exam mode</h1>
        <p className="note">Choose your practicum. You start with an empty board: place the parts, wire them, write the program and run it. Practicum codes, examples and saved projects are switched off.</p></div>
        <div className="home-actions">{running !== null && <button className="pill primary" onClick={onContinue}>Continue {running}</button>}
          <button className={`pill ${running === null ? 'primary' : ''}`} aria-expanded={open} onClick={() => setOpen((v) => !v)}>+ New project (custom question)</button></div>
        {open && <form className="card new-project" aria-label="Custom question" onSubmit={(e) => { e.preventDefault(); if (q) onCustom(q); }}>
          <label className="note">Title (optional)<input className="field" value={title} maxLength={100} autoComplete="off" placeholder="e.g. Automatic street light" onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="note">Question given by your examiner<textarea className="field" rows={5} maxLength={4000} value={question} placeholder="Type the question exactly as given. It is printed in your report." onChange={(e) => setQuestion(e.target.value)} /></label>
          <button className="pill primary" disabled={!q}>Start this question</button></form>}</div>
      <h2 className="wokwi-section-title">Choose a practicum</h2>
      <div className="wokwi-grid compact" aria-label="Exam practicums">
        {PRACTICUMS.map((p) => <button key={p.n} className="wokwi-card" onClick={() => onStart(p.n)}><div className="wokwi-card-foot"><b>Practicum {p.n}</b><small>{p.title}</small></div></button>)}
      </div>
    </main>);
}
export function ExamClock({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now()); useEffect(() => { const t = setInterval(() => setNow(Date.now()), 10_000); return () => clearInterval(t); }, []);
  return <span className="badge" role="timer" aria-label="Time since the exam started">{duration(now - startedAt)}</span>;
}
