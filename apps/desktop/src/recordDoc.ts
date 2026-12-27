// Practicum record (.docx): the faculty template is kept as it is (styles, numbering, headers, footers, tables) and its body is rewritten for the
// chosen practicum. The student's own circuit diagram and source files are appended. Sections XI–XVI come from the draft of the student's run (recordReport.ts); without one they stay blank.
// Pure functions over strings and bytes; no DOM. Created by AarushLohit.
import { zipStore } from './zipStore.ts';
import type { Practicum } from './practicum.ts';
import { batchLabel } from './user.ts';
import { DRAFT_NOTE, type Report } from './recordReport.ts';

export type Template = Record<string, string | Uint8Array>;
export type RecordInput = { practicum: Practicum; name: string; reg: string; date: string; /** the student's class key (printed as its batch) */ cls?: string; files: { name: string; content: string }[]; circuitPng: Uint8Array | null; circuitNote?: string; report?: Report };

export const escapeXml = (s: string): string => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const STUDENT = 'To be filled by the student.';

/** Template JSON (see tools/pack-record-template.mjs) → parts: text for xml/rels, bytes for media. */
export function templateFromJson(j: { parts: Record<string, { t?: string; b?: string }> }): Template {
  const out: Template = {};
  for (const [k, v] of Object.entries(j.parts)) out[k] = v.t !== undefined ? v.t : Uint8Array.from(atob(v.b ?? ''), (c) => c.charCodeAt(0));
  return out;
}

/** Top-level paragraphs / tables / the final sectPr of the document body. */
export function splitBlocks(xml: string): { head: string; blocks: string[]; tail: string } {
  const b0 = xml.indexOf('<w:body>') + 8, b1 = xml.lastIndexOf('</w:body>');
  if (b0 < 8 || b1 < 0) throw new Error('template: no document body');
  const body = xml.slice(b0, b1); const blocks: string[] = []; let i = 0;
  while (i < body.length) {
    const m = /^<w:(p|tbl|sectPr)(?=[\s>/])/.exec(body.slice(i, i + 12)); if (!m) throw new Error(`template: unexpected content at ${i}`);
    const re = new RegExp(`<(/?)w:${m[1]}(?=[\\s>/])[^>]*?(/?)>`, 'g'); re.lastIndex = i; let depth = 0, end = -1, t: RegExpExecArray | null;
    while ((t = re.exec(body))) { if (t[1] === '/') depth--; else if (t[2] === '/') { if (depth === 0) { end = re.lastIndex; break; } } else depth++; if (depth === 0) { end = re.lastIndex; break; } }
    if (end < 0) throw new Error('template: unterminated block'); blocks.push(body.slice(i, end)); i = end;
  }
  return { head: xml.slice(0, b0), blocks, tail: xml.slice(b1) };
}

const pPrOf = (p: string) => /<w:pPr>[\s\S]*?<\/w:pPr>/.exec(p)?.[0] ?? '';
/** Formatting of the paragraph's body text: the run carrying the most text (sample paragraphs often emphasise only their first words). */
const runsOf = (p: string) => (p.slice(p.indexOf('</w:pPr>') + 8).match(/<w:r>[\s\S]*?<\/w:r>/g) ?? []).map((r) => ({ rPr: /^<w:r>\s*(<w:rPr>[\s\S]*?<\/w:rPr>)/.exec(r)?.[1] ?? '', len: (r.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) ?? []).join('').length }));
const rPrOf = (p: string) => runsOf(p).reduce<{ rPr: string; len: number } | null>((a, r) => (!a || r.len > a.len ? r : a), null)?.rPr ?? '';
const leadRPrOf = (p: string) => runsOf(p)[0]?.rPr ?? '';
const run = (text: string, rPr: string) => { const inner = text.split('\t').map((s) => (s ? `<w:t xml:space="preserve">${escapeXml(s)}</w:t>` : '')).join('<w:tab/>'); return inner ? `<w:r>${rPr}${inner}</w:r>` : `<w:r>${rPr}</w:r>`; };
/** A paragraph with the proto's paragraph and first-run formatting and new text. */
function para(proto: string, text: string, o: { noNum?: boolean; rPr?: string; lead?: string } = {}): string {
  let pPr = pPrOf(proto); if (o.noNum) pPr = pPr.replace(/<w:numPr>[\s\S]*?<\/w:numPr>/, '');
  return `${/^<w:p[^>]*>/.exec(proto)?.[0] ?? '<w:p>'}${pPr}${o.lead ? run(o.lead, leadRPrOf(proto)) : ''}${run(text, o.rPr ?? rPrOf(proto))}</w:p>`;
}
const mono = (proto: string) => rPrOf(proto).replace(/<w:rFonts [^>]*\/>/, '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New" w:eastAsia="Calibri"/>').replace(/(<w:lang )/, '<w:sz w:val="18"/><w:szCs w:val="18"/>$1');

const rows = (t: string) => t.match(/<w:tr\b[\s\S]*?<\/w:tr>/g) ?? [];
const setCell = (c: string, text: string) => c.replace(/<w:p[\s>][\s\S]*?<\/w:p>/, (p) => para(p, text));
const setRow = (r: string, texts: (string | undefined)[]) => { let k = 0; return r.replace(/<w:tc>[\s\S]*?<\/w:tc>/g, (c) => { const v = texts[k++]; return v === undefined ? c : setCell(c, v); }); };
const tableHead = (t: string) => t.slice(0, t.indexOf('<w:tr'));
function rebuildTable(proto: string, data: string[][]): string { const r = rows(proto); return tableHead(proto) + r[0] + data.map((d) => setRow(r[1], d)).join('') + '</w:tbl>'; }
function mapRows(proto: string, edit: Record<number, (string | undefined)[]>): string { const r = rows(proto); return tableHead(proto) + r.map((x, i) => (edit[i] ? setRow(x, edit[i]) : x)).join('') + '</w:tbl>'; }

export const pngSize = (b: Uint8Array) => { const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); return [dv.getUint32(16), dv.getUint32(20)] as const; };

const COMPETENCY = 'Develop embedded and real-time systems for diverse application needs';
const CO = 'As stated in the Course Structure of 25CS211 (faculty to confirm the CO numbers for this practicum).';
const ADO = ['Follow standard coding practices, naming and comments while writing embedded firmware.', 'Adhere to safe electrical working practice: check polarity, current limits and supply voltage before powering any circuit.', 'Adhere to ethical principles: record only results you actually observed and acknowledge sources.', 'Collaborate effectively, fostering teamwork and shared responsibility in lab work.'];

export function buildRecordDocx(inp: RecordInput, template: Template): Uint8Array {
  const doc = template['word/document.xml']; if (typeof doc !== 'string') throw new Error('template: word/document.xml missing');
  const { head, blocks: B, tail } = splitBlocks(doc);
  if (B.length !== 499 || !/Practical Significance/.test(B[4]) || ![375, 410, 488, 492, 495].every((i) => B[i].startsWith('<w:tbl>')) || !B[498].startsWith('<w:sectPr')) throw new Error('template: layout is not the supported practicum template');
  const p = inp.practicum, out: string[] = [];
  const push = (...x: string[]) => out.push(...x);
  const copy = (a: number, b: number) => { for (let i = a; i <= b; i++) push(B[i]); };
  const section = (i: number, lines?: string[]) => (lines?.length ? lines.map((x) => para(B[i], x)) : [para(B[i], STUDENT, { noNum: true })]); const rep = inp.report;

  push(B[0].replace('Practicum No.2', `Practicum No.${p.n}${batchLabel(inp.cls) ? ` (${escapeXml(batchLabel(inp.cls))})` : ''}`).replace(/Date: 15\.12\.2026/, `Date: ${escapeXml(inp.date)}`), B[1], para(B[2], p.title), B[3], B[4], B[5], para(B[6], p.significance));
  for (const o of p.outcomes) push(para(B[7], o));
  copy(11, 14); push(para(B[15], COMPETENCY), B[16]);
  ['a)', 'b)', 'c)'].forEach((l, i) => { if (p.outcomes[i]) push(para(B[17 + i], `${l} ${p.outcomes[i]} (PDO)`)); });
  copy(20, 22); push(para(B[23], CO)); copy(24, 26); push(para(B[27], p.aim), B[28], B[29]);
  for (let i = 0; i < 4; i++) push(para(B[30 + i], ADO[i])); push(B[34], B[35], B[36]);
  for (const t of p.theory) push(para(B[37], t));
  push(B[40], B[41], B[42], para(B[43], `Aim: ${p.aim}`), para(B[44], 'Build the circuit in Lohit Embedded Studio, write the code yourself and run it. The circuit diagram and the source code below are exported automatically from the student’s own project.'));
  push(para(B[45], 'Circuit diagram'));
  let png: Uint8Array | null = null;
  if (inp.circuitPng && inp.circuitPng.length > 24) {
    png = inp.circuitPng; const [w, h] = pngSize(png); const cx = Math.min(5486400, Math.max(914400, w * 9525)); const cy = Math.min(7315200, Math.round((cx * h) / w));
    push(B[52].replace(/r:embed="rId\d+"/, 'r:embed="rId100"').replace(/cx="3048000" cy="3441700"/g, `cx="${cx}" cy="${cy}"`).replace(/<wp:docPr id="\d+" name="[^"]*">/, '<wp:docPr id="100" name="Circuit diagram">'), para(B[431], `Fig. 1: Circuit diagram of Practicum ${p.n}, exported from the student’s project`));
  } else push(para(B[431], inp.circuitNote ?? 'No circuit was drawn.'));
  push(B[53], para(B[45], 'Source code'));
  const codeRPr = mono(B[56]);
  for (const f of inp.files) { push(para(B[54], f.name)); for (const line of f.content.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n')) push(para(B[56], line, { rPr: codeRPr })); push(B[59]); }
  push(B[373], B[374], rebuildTable(B[375], p.resources.map((r, i) => [String(i + 1), r.name, r.spec, r.qty])), B[376], B[377], B[378]);
  for (const s of p.safety) push(para(B[379], s)); push(B[383], B[384], B[385]);
  for (const s of p.procedure) push(para(B[386], s)); push(B[407], B[408], B[409], rep ? rebuildTable(B[410], rep.resources) : mapRows(B[410], Object.fromEntries([1, 2, 3, 4, 5].map((i) => [i, [String(i), '', '', '']]))), B[411], B[412], ...section(413, rep?.procedure), B[418], B[419], B[420], ...section(421, rep?.observations), B[426], B[427], ...section(428, rep?.results), B[436], B[437], ...section(438, rep?.interpretation), B[441], B[442], ...section(443, rep?.conclusion), ...(rep ? [para(B[443], DRAFT_NOTE)] : []), B[444], B[445], B[446], B[447], B[448]);
  for (const v of p.viva) push(para(B[449], v.q), para(B[450], v.a, { lead: 'Ans: ' })); push(B[469], B[470], B[471]);
  for (const r of p.references) push(para(B[475], r)); push(B[480], B[481], B[482], B[483], B[484], B[485], B[486], B[487]);
  const short = p.title.replace(/\s*\(.*\)\s*$/, '');
  push(mapRows(B[488], { 2: [undefined, `Selection and placement of the correct parts for ${short}`], 3: [undefined, 'Correct wiring of the circuit and power/ground connections'], 4: [undefined, 'Writing, building and debugging the code'], 5: [undefined, 'Running the simulation and testing the boundary cases'], 7: [undefined, 'Working output as per the aim'], 8: [undefined, 'Observations and graphs recorded correctly'], 9: [undefined, 'Verification of output and presentation'] }), B[489], B[490], B[491],
    mapRows(B[492], { 1: ['1', inp.name, inp.reg] }), B[493], B[494], mapRows(B[495], { 1: [undefined, undefined, undefined, ''] }), B[496], B[497], B[498]);
  return packDocx(template, head + out.join('') + tail, png, inp.name, `Practicum ${p.n} - ${p.title}`);
}

/** The template package with a new document body, the circuit picture (rId100) and the document properties. */
export function packDocx(template: Template, newDoc: string, png: Uint8Array | null, author: string, title: string, manual = 'Practicum Manual'): Uint8Array {
  const files: { name: string; data: Uint8Array }[] = []; const enc = new TextEncoder();
  const add = (name: string, v: string | Uint8Array) => files.push({ name, data: typeof v === 'string' ? enc.encode(v) : v });
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  for (const name of ['[Content_Types].xml', ...Object.keys(template).filter((k) => k !== '[Content_Types].xml')]) {
    const v = template[name]; if (v === undefined) continue;
    if (name === 'word/document.xml') add(name, newDoc);
    else if (name === 'word/_rels/document.xml.rels' && typeof v === 'string') {
      let r = v.replace(/<Relationship [^>]*Target="media\/image[1-4]\.png"[^>]*\/>/g, '').replace(/<Relationship [^>]*TargetMode="External"[^>]*\/>/g, '');
      if (png) r = r.replace('</Relationships>', '<Relationship Id="rId100" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/circuit.png"/></Relationships>'); add(name, r);
    } else if (/^word\/header\d\.xml$/.test(name) && typeof v === 'string') add(name, v.replace(/OBCFC/g, '25CS211').replace(/Practicum Manual/g, manual));
    else if (name === 'docProps/core.xml' && typeof v === 'string') add(name, v.replace(/<dc:creator>[^<]*<\/dc:creator>/, `<dc:creator>${escapeXml(author)}</dc:creator>`).replace(/<dc:title>[^<]*<\/dc:title>/, `<dc:title>${escapeXml(title)}</dc:title>`).replace(/<dcterms:modified[^>]*>[^<]*<\/dcterms:modified>/, `<dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>`));
    else add(name, v);
  }
  if (png) add('word/media/circuit.png', png);
  return zipStore(files);
}
