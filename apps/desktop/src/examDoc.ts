// Practical examination report (.docx): the candidate's own circuit, program and recorded run, with a marks table for the examiners.
// Everything about the run is taken from the run itself; work that never ran says so. Nothing is written on the candidate's behalf except those facts.
// Uses the page set-up, header and footer of the practicum record template. Pure functions; no DOM. Created by AarushLohit.
import { escapeXml, packDocx, pngSize, splitBlocks, type Template } from './recordDoc.ts';
import type { Practicum } from './practicum.ts';
import { batchLabel } from './user.ts';
import { duration } from './exam.ts';

export type ExamInput = {
  practicum: Pick<Practicum, 'n' | 'title' | 'aim'>; name: string; reg: string; cls?: string; startedAt: number; finishedAt: number;
  files: { name: string; content: string }[]; circuitPng: Uint8Array | null; parts: { label: string; count: number }[]; wires: number;
  /** null: the code and circuit in this report ran without errors; otherwise why not */
  notRun: string | null; run: { engine: string; timeS: number; serial: string } | null;
  /** facts counted from the run (recordReport.ts) */ findings: string[]; /** typed by the candidate */ inference: string;
};
const MAX_LINES = 60;
const ENGINE: Record<string, string> = { 'avr-gcc': 'Compiled with avr-gcc; run on an emulated ATmega328P', wasm: 'Compiled with clang; run as WebAssembly in the ESP32 simulation', interpreter: 'Run by the built-in interpreter (not compiled)' };
type P = { b?: boolean; size?: number; center?: boolean; mono?: boolean; before?: number; after?: number; keep?: boolean };
const run = (t: string, o: P) => `<w:r><w:rPr>${o.mono ? '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>' : '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>'}${o.b ? '<w:b/>' : ''}<w:sz w:val="${o.size ?? 24}"/><w:szCs w:val="${o.size ?? 24}"/></w:rPr>${t.split('\t').map((x) => (x ? `<w:t xml:space="preserve">${escapeXml(x)}</w:t>` : '')).join('<w:tab/>')}</w:r>`;
const p = (t: string, o: P = {}) => `<w:p><w:pPr>${o.keep ? '<w:keepNext/>' : ''}<w:spacing w:before="${o.before ?? 0}" w:after="${o.after ?? 80}"/>${o.center ? '<w:jc w:val="center"/>' : ''}</w:pPr>${run(t, o)}</w:p>`;
const h = (t: string) => p(t, { b: true, size: 26, before: 240, after: 100, keep: true });
const cell = (t: string, w: number, o: P = {}) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr>${p(t, { size: 22, after: 40, before: 40, ...o })}</w:tc>`;
const table = (widths: number[], rows: string[][], head = false, boldFirst = false) => `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows.map((r, i) => `<w:tr><w:trPr><w:cantSplit/>${r.every((x) => !x) ? '<w:trHeight w:val="900" w:hRule="atLeast"/>' : ''}</w:trPr>${r.map((c, k) => cell(c, widths[k], { b: (head && i === 0) || (boldFirst && k % 2 === 0) })).join('')}</w:tr>`).join('')}</w:tbl>`;
const two = (n: number) => String(n).padStart(2, '0');
const day = (t: number) => { const d = new Date(t); return `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()}`; };
const clock = (t: number) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; };

const picture = (png: Uint8Array) => {
  const [w, ht] = pngSize(png); let cx = Math.min(5486400, Math.max(914400, w * 9525)), cy = Math.round((cx * ht) / w); if (cy > 6400800) { cx = Math.round((cx * 6400800) / cy); cy = 6400800; }
  return `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="100" name="Circuit diagram"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="100" name="circuit.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId100" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
};

export function buildExamDocx(e: ExamInput, template: Template): Uint8Array {
  const doc = template['word/document.xml']; if (typeof doc !== 'string') throw new Error('template: word/document.xml missing');
  const { head, blocks, tail } = splitBlocks(doc); const sect = blocks[blocks.length - 1]; if (!sect.startsWith('<w:sectPr')) throw new Error('template: no page set-up');
  const png = e.circuitPng && e.circuitPng.length > 24 ? e.circuitPng : null; const out: string[] = [];
  out.push(p('25CS211 EMBEDDED SYSTEMS', { b: true, size: 28, center: true, after: 40 }), p('PRACTICAL EXAMINATION REPORT', { b: true, size: 32, center: true, after: 200 }));
  out.push(table([1900, 2900, 1700, 2500], [
    ['Name', e.name, 'Register No.', e.reg], ['Batch', batchLabel(e.cls) || '—', 'Date', day(e.startedAt)],
    ['Started', clock(e.startedAt), 'Submitted', clock(e.finishedAt)], [e.practicum.n ? 'Practicum No.' : 'Question', e.practicum.n ? String(e.practicum.n) : 'Set by the examiner', 'Time taken', duration(e.finishedAt - e.startedAt)]], false, true));
  out.push(h('1. Title'), p(e.practicum.title), h('2. Question'), ...e.practicum.aim.split('\n').map((x) => p(x)));
  out.push(h('3. Components used')); out.push(e.parts.length ? table([1000, 6000, 2000], [['S.No.', 'Component', 'Quantity'], ...e.parts.map((x, i) => [String(i + 1), x.label, String(x.count)])], true) : p('No component was placed.'));
  if (e.parts.length) out.push(p(`Connections made: ${e.wires}`, { before: 80 }));
  out.push(h('4. Circuit diagram'), ...(png ? [picture(png), p('Fig. 1: Circuit built by the candidate', { size: 20, center: true })] : [p('No circuit was drawn.')]));
  out.push(h('5. Program'));
  for (const f of e.files) { out.push(p(f.name, { b: true, size: 22, keep: true })); for (const l of f.content.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n')) out.push(p(l, { mono: true, size: 18, after: 0 })); out.push(p('', { size: 12 })); }
  out.push(h('6. Execution'), table([2600, 6400], [['Status', e.notRun === null ? 'The program and circuit in this report ran without errors.' : `Not completed: ${e.notRun}`],
    ...(e.run ? [['Method', ENGINE[e.run.engine] ?? e.run.engine], ['Simulated time', `${e.run.timeS.toFixed(2)} s`]] : [])], false, true));
  out.push(h('7. Output (serial monitor)')); const lines = (e.run?.serial ?? '').replace(/\r/g, '').split('\n').filter((x) => x.trim());
  if (e.run && e.notRun !== null) out.push(p('This output is from an earlier run, before the last change.'));
  if (!lines.length) out.push(p('Nothing was printed.')); else { if (lines.length > MAX_LINES) out.push(p(`Last ${MAX_LINES} of ${lines.length} lines:`)); for (const l of lines.slice(-MAX_LINES)) out.push(p(l, { mono: true, size: 18, after: 0 })); }
  out.push(h('8. Observations from the run'), ...(e.findings.length ? e.findings.map((x, i) => p(`${i + 1}. ${x}`)) : [p('No completed run was recorded.')]));
  out.push(h('9. Inference (written by the candidate)'), ...(e.inference.trim() ? e.inference.trim().split('\n').map((x) => p(x)) : [p('Not answered.')]));
  out.push(h('10. Evaluation (for examiners)'), table([4600, 2200, 2200], [['Criterion', 'Maximum marks', 'Marks awarded'], ...['Circuit', 'Program', 'Execution and output', 'Inference and report', 'Viva voce', 'Total'].map((x) => [x, '', ''])], true));
  out.push(p('', { before: 500 }), table([3000, 3000, 3000], [['\n', '', ''], ['Signature of the candidate', 'Internal examiner', 'External examiner']].map((r) => r.map((x) => x.trim()))));
  out.push(p('Produced by Lohit Embedded Studio in exam mode. Results come from simulation, not from physical hardware. The file can be edited after export, so it is not proof on its own.', { size: 18, before: 160 }));
  return packDocx(template, head + out.join('') + sect + tail, png, e.name, `Practical examination - ${e.practicum.n ? `Practicum ${e.practicum.n}` : e.practicum.title}`, 'Practical Examination');
}
