// Exam mode: state, what the candidate may read, and the examination report. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanQuestion, clearExam, duration, examTask, examSections, isExamProject, loadExam, saveExam } from '../src/exam.ts';
import { buildExamDocx, type ExamInput } from '../src/examDoc.ts';
import { templateFromJson } from '../src/recordDoc.ts';
import { PRACTICUMS, practicumByNumber } from '../src/practicum.ts';
import { loadSession } from '../src/user.ts';
import { draftReport } from '../src/recordReport.ts';
import { History } from '../../../packages/circuit/history.ts';

const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
const template = templateFromJson(JSON.parse(readFileSync(new URL('../src/record/template.json', import.meta.url), 'utf8')));
/** The report is a stored (uncompressed) zip, so its text can be read directly. */
const text = (o: Partial<ExamInput> = {}) => { const x = Buffer.from(buildExamDocx({ practicum: practicumByNumber(1)!, name: 'Asha <K>', reg: 'URK25CS6024', cls: 'B', startedAt: new Date(2026, 11, 28, 10, 0).getTime(), finishedAt: new Date(2026, 11, 28, 11, 35).getTime(), files: [{ name: 'sketch.ino', content: 'if (a < b && c)\n\tgo();\n' }], circuitPng: null, parts: [{ label: 'LED', count: 2 }], wires: 3, notRun: null, run: { engine: 'wasm', timeS: 4.2, serial: 'ADC: 3000\r\nADC: 3100\n' }, findings: ['The pump ran.'], inference: 'Dry soil starts the pump.', ...o }, template)).toString('utf8'); const d = x.slice(x.indexOf('<w:body>'), x.indexOf('</w:body>')); return d.replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, '\t').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); };

test('an exam in progress survives a restart, finishing erases it, and damaged data never starts an exam', () => {
  const s = store(); assert.equal(loadExam(s).active, false);
  saveExam(s, { active: true, n: 4, startedAt: 5 }); assert.deepEqual(loadExam(s), { active: true, n: 4, startedAt: 5 });
  saveExam(s, { active: true, n: 99, startedAt: 5 }); assert.deepEqual(loadExam(s), { active: true, n: null, startedAt: null });
  s.setItem('les.exam', '{oops'); assert.equal(loadExam(s).active, false); clearExam(s); assert.equal(s.getItem('les.exam'), null);
  assert.ok(isExamProject('exam-3') && !isExamProject('my exam-3') && !isExamProject('practicum-3'));
  s.setItem('les.session', JSON.stringify({ name: 'x', provider: 'exam', cls: 'A' })); assert.equal(loadSession(s), null, 'the exam user is never a saved login');
});
test('the candidate sees the question and the parts of all 15 practicums, never theory, procedure or viva answers', () => {
  for (const p of PRACTICUMS) {
    const t = JSON.stringify(examSections(p.n)); assert.ok(t.includes(JSON.stringify(p.aim).slice(1, -1)));
    for (const hidden of [...p.theory, ...p.procedure, ...p.viva.map((v) => v.a)]) assert.ok(!t.includes(JSON.stringify(hidden).slice(1, -1)), `practicum ${p.n} leaks: ${hidden.slice(0, 50)}`);
  }
  assert.equal(PRACTICUMS.length, 15); assert.equal(examSections(16), null);
});
test('the report holds the candidate, times, circuit parts, exact program, output and an empty marks table', () => {
  const t = text(); for (const want of ['PRACTICAL EXAMINATION REPORT', 'Asha <K>', 'URK25CS6024', 'Batch 2', '28.12.2026', '10:00', '11:35', '1 h 35 min', 'if (a < b && c)', '\tgo();', 'ADC: 3100', 'ran without errors', 'The pump ran.', 'Dry soil starts the pump.', 'Marks awarded', 'External examiner', 'Connections made: 3']) assert.ok(t.includes(want), want);
});
test('unfinished work can be reported and is never described as working', () => {
  const t = text({ notRun: 'Press Start: your code and circuit must run without errors.', run: null, findings: [], inference: '', parts: [], wires: 0 });
  assert.match(t, /Not completed: Press Start/); assert.match(t, /Nothing was printed/); assert.match(t, /No completed run was recorded/); assert.match(t, /Not answered/); assert.doesNotMatch(t, /ran without errors\.\n/);
  assert.match(text({ notRun: 'Code or circuit changed: press Start again.' }), /earlier run, before the last change/);
});
test('long output keeps its last lines and says how many there were', () => { const t = text({ run: { engine: 'wasm', timeS: 1, serial: Array.from({ length: 100 }, (_, i) => `L${i};`).join('\n') } }); assert.match(t, /Last 60 of 100 lines/); assert.ok(t.includes('L99;') && !t.includes('L39;')); });
test('every practicum builds a report for its own title', () => { for (const p of PRACTICUMS) assert.ok(text({ practicum: p }).includes(p.title)); });
test('a custom question is kept, cleaned and printed; an empty one is not a question', () => {
  assert.equal(cleanQuestion('t', '  \n '), null); const q = cleanQuestion(' My\n lamp ', 'Line 1\r\nLine 2\u0007')!; assert.deepEqual(q, { title: 'My lamp', question: 'Line 1\nLine 2' }); assert.equal(cleanQuestion('', 'x')!.title, 'Custom question');
  const s = store(); saveExam(s, { active: true, n: 0, startedAt: 5, custom: q }); assert.deepEqual(loadExam(s), { active: true, n: 0, startedAt: 5, custom: q }); saveExam(s, { active: true, n: 0, startedAt: 5 }); assert.equal(loadExam(s).n, null);
  const t = text({ practicum: examTask({ active: true, n: 0, startedAt: 5, custom: q })! }); for (const w of ['Set by the examiner', 'My lamp', 'Line 1', 'Line 2']) assert.ok(t.includes(w), w);
  const r = draftReport({ n: 0, aim: 'x', kind: 'sketch', prepared: false, engine: 'wasm', timeS: 1, serial: 'a\n', parts: [], wires: 0, files: [{ name: 'sketch.ino', content: 'void setup(){}' }] }); assert.ok(r.observations.length);
});
test('durations are readable', () => { assert.equal(duration(59_000), '0 min'); assert.equal(duration(3_600_000), '1 h 0 min'); assert.equal(duration(-5), '0 min'); });
test('starting an exam leaves nothing to undo', () => { const x = new History(1); x.apply('a', () => 2); x.undo(); x.reset(9); assert.equal(x.state, 9); assert.ok(!x.canUndo && !x.canRedo); assert.equal(x.undo(), 9); });
