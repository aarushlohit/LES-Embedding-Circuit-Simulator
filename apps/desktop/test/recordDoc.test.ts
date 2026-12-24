// The practicum record (.docx): the faculty template rewritten for the chosen practicum, with the student's own circuit and code appended. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildRecordDocx, templateFromJson, splitBlocks, escapeXml, type RecordInput } from '../src/recordDoc.ts';
import { PRACTICUMS, practicumByNumber } from '../src/practicum.ts';

const template = templateFromJson(JSON.parse(readFileSync(new URL('../src/record/template.json', import.meta.url), 'utf8')));
// 1x1 PNG
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
const CODE = '<a href="x">&amp; "q"</a>\tint x;\n  if (a < b && c > d) {\n\treturn 1;\n}\n';
const input = (over: Partial<RecordInput> = {}): RecordInput => ({ practicum: practicumByNumber(7)!, name: 'Asha K', reg: 'URK25CS6024', date: '22.12.2026', files: [{ name: 'sketch.ino', content: CODE }, { name: 'helper.h', content: '#define X 1\n' }], circuitPng: PNG, ...over });

function unzipAll(z: Uint8Array): { names: string[]; text: (n: string) => string } {
  const dir = mkdtempSync(join(tmpdir(), 'rd-')); const f = join(dir, 'r.docx'); writeFileSync(f, z);
  if (process.platform === 'win32') { // Windows has no unzip; its own tar.exe reads zip files
    const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'); const x = join(dir, 'x'); mkdirSync(x);
    const list = spawnSync(tar, ['-tf', f]); const un = spawnSync(tar, ['-xf', f, '-C', x]); assert.equal(list.status, 0, String(list.stderr)); assert.equal(un.status, 0, String(un.stderr));
    return { names: list.stdout.toString().split(/\r?\n/).filter(Boolean), text: (n) => readFileSync(join(x, n), 'utf8') };
  }
  const names = spawnSync('unzip', ['-Z1', f]).stdout.toString().split(/\r?\n/).filter(Boolean);
  return { names, text: (n) => spawnSync('unzip', ['-p', f, n.replace(/[[\]*?]/g, '\\$&')], { maxBuffer: 1 << 28 }).stdout.toString('utf8') };
}
const plain = (xml: string) => xml.replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, '\t').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function wellFormed(xml: string): string | null {
  const stack: string[] = []; let i = 0; const body = xml.replace(/^<\?xml[^?]*\?>\s*/, '');
  while (i < body.length) {
    const lt = body.indexOf('<', i); const text = body.slice(i, lt === -1 ? body.length : lt);
    if (/&(?!(amp|lt|gt|quot|apos|#\d+);)/.test(text)) return `unescaped & near: ${text.slice(0, 40)}`;
    if (lt === -1) break; const gt = body.indexOf('>', lt); if (gt === -1) return 'unterminated tag';
    const tag = body.slice(lt + 1, gt);
    if (tag.startsWith('/')) { if (stack.pop() !== tag.slice(1).trim()) return `mismatched </${tag.slice(1)}>`; }
    else if (!tag.startsWith('?') && !tag.startsWith('!')) { const m = /^([A-Za-z][\w:.-]*)/.exec(tag); if (!m) return `bad tag ${tag.slice(0, 30)}`; if (!tag.endsWith('/')) stack.push(m[1]); }
    i = gt + 1;
  }
  return stack.length ? `unclosed <${stack[stack.length - 1]}>` : null;
}

test('the template splits into the expected top-level blocks', () => {
  const b = splitBlocks(template['word/document.xml'] as string);
  assert.equal(b.blocks.length, 499); assert.match(b.blocks[4], /Practical Significance/); assert.ok(b.blocks[498].startsWith('<w:sectPr'));
  for (const i of [375, 410, 488, 492, 495]) assert.ok(b.blocks[i].startsWith('<w:tbl>'), String(i));
});

test('package has every template part (+ circuit PNG), well-formed XML, header/footer untouched except the course code', () => {
  const z = unzipAll(buildRecordDocx(input(), template));
  assert.equal(z.names[0], '[Content_Types].xml');
  for (const n of ['_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/numbering.xml', 'word/footer2.xml', 'word/media/image5.jpeg', 'word/media/circuit.png']) assert.ok(z.names.includes(n), n);
  assert.ok(!z.names.some((n) => /word\/media\/image[1-4]\.png/.test(n)));
  for (const n of z.names.filter((x) => /\.(xml|rels)$/.test(x))) assert.equal(wellFormed(z.text(n)), null, n);
  assert.equal(z.text('word/footer2.xml'), template['word/footer2.xml']);
  assert.match(z.text('word/header2.xml'), /25CS211/); assert.doesNotMatch(z.text('word/header2.xml'), /OBCFC/);
  assert.match(z.text('word/_rels/document.xml.rels'), /media\/circuit\.png/); assert.match(z.text('[Content_Types].xml'), /Extension="png"/);
});

test('practicum content, student identity and date are filled; nothing from the React sample or its author remains', () => {
  const p = practicumByNumber(7)!; const z = unzipAll(buildRecordDocx(input(), template)); const t = plain(z.text('word/document.xml'));
  for (const s of [`Practicum No.7`, 'Date: 22.12.2026', p.title, p.aim, p.significance, ...p.outcomes, ...p.theory, ...p.procedure, ...p.safety, ...p.viva.map((v) => v.q), ...p.references, 'Asha K', 'URK25CS6024']) assert.ok(t.includes(s), s.slice(0, 50));
  for (const r of p.resources) assert.ok(t.includes(r.name) && t.includes(r.spec), r.name);
  assert.doesNotMatch(t, /BMI|ReactJS|useState|StudentRegistry|Lohit A\b|Dr\. Arul|react\.dev|Vite/);
  assert.doesNotMatch(z.text('docProps/core.xml'), /wilson kenny/i); assert.match(z.text('docProps/core.xml'), /Asha K/);
});

test('the class whose code unlocked the practicum is printed on the record', () => {
  assert.ok(plain(unzipAll(buildRecordDocx(input({ cls: 'C' }), template)).text('word/document.xml')).includes('Practicum No.7 (Batch 3)'));
  assert.ok(plain(unzipAll(buildRecordDocx(input(), template)).text('word/document.xml')).includes('Practicum No.7'));
});

test('every practicum builds into a document without sample leftovers', () => {
  for (const p of PRACTICUMS) { const t = plain(unzipAll(buildRecordDocx(input({ practicum: p }), template)).text('word/document.xml')); assert.ok(t.includes(`Practicum No.${p.n}`)); assert.ok(t.includes(p.title)); assert.doesNotMatch(t, /BMI|ReactJS|useState/); }
});

test('student code is appended verbatim (special characters, tabs, indentation) under each file name; diagram embedded', () => {
  const z = unzipAll(buildRecordDocx(input(), template)); const doc = z.text('word/document.xml'); const t = plain(doc);
  assert.ok(t.includes('sketch.ino\n' + CODE.replace(/\n$/, '').split('\n').join('\n')), 'sketch.ino code');
  assert.ok(t.includes('helper.h\n#define X 1')); assert.match(doc, /r:embed="rId100"/); assert.match(z.text('word/_rels/document.xml.rels'), /Id="rId100"/);
  assert.ok(t.indexOf('sketch.ino') > t.indexOf('Circuit diagram')); assert.ok(t.indexOf('sketch.ino') < t.indexOf('Resources Required'));
});

test('empty circuit: a note instead of an image; no body drawing left over from the sample', () => {
  const z = unzipAll(buildRecordDocx(input({ circuitPng: null }), template)); const doc = z.text('word/document.xml');
  assert.ok(plain(doc).includes('No circuit was drawn.')); assert.ok(!z.names.includes('word/media/circuit.png')); assert.equal((doc.match(/<w:drawing>/g) ?? []).length, 0);
});

test('without a run the written sections stay blank; assessment marks keep their totals', () => {
  const t = plain(unzipAll(buildRecordDocx(input(), template)).text('word/document.xml'));
  assert.ok((t.match(/To be filled by the student\./g) ?? []).length >= 5);
  const doc = unzipAll(buildRecordDocx(input(), template)).text('word/document.xml');
  assert.ok(doc.includes('>18<') || t.includes('Total')); 
});

test('escapeXml handles & < > and strips characters XML forbids', () => { assert.equal(escapeXml('a&b<c>\u0001'), 'a&amp;b&lt;c&gt;'); });

test('a mismatching template is refused', () => { assert.throws(() => buildRecordDocx(input(), { ...template, 'word/document.xml': (template['word/document.xml'] as string).replace(/<w:p>/, '<w:p><w:p/>').slice(0, 5000) + '</w:body></w:document>' }), /template/i); });

test('every record lists Lohit Embedded Studio (Opensource) among the tools used', () => {
  for (const p of PRACTICUMS) assert.ok(plain(unzipAll(buildRecordDocx(input({ practicum: p }), template)).text('word/document.xml')).includes('Lohit Embedded Studio (Opensource)'), `practicum ${p.n}`);
});
