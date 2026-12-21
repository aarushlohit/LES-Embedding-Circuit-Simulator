// Packs the faculty practicum template (.docx) into apps/desktop/src/record/template.json so the record export works offline.
// Usage: node tools/pack-record-template.mjs /path/to/practicum_template.docx
// Body screenshots of the sample practicum (word/media/image1-4.png) are dropped; header artwork and all styles/numbering are kept.
// Created by AarushLohit.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const src = process.argv[2]; if (!src) { console.error('usage: node tools/pack-record-template.mjs template.docx'); process.exit(2); }
const run = (args) => { const r = spawnSync('unzip', args, { maxBuffer: 64 * 1024 * 1024 }); if (r.status !== 0) throw new Error(`unzip ${args.join(' ')}: ${r.stderr}`); return r.stdout; };
const names = run(['-Z1', src]).toString().split('\n').filter(Boolean);
const parts = {};
for (const n of names) {
  if (n.endsWith('/') || /^word\/media\/image[1-4]\.png$/.test(n)) continue;
  const data = run(['-p', src, n.replace(/[\[\]*?]/g, '\\$&')]);
  parts[n] = /\.(xml|rels)$/.test(n) ? { t: data.toString('utf8') } : { b: data.toString('base64') };
}
writeFileSync(new URL('../apps/desktop/src/record/template.json', import.meta.url), JSON.stringify({ source: 'practicum_template.docx', parts }));
console.log(`packed ${Object.keys(parts).length} parts`);
