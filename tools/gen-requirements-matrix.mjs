// Generates docs/completion/REQUIREMENTS_MATRIX.md from the Codex blueprint traceability audit. Created by AarushLohit.
import { readFileSync, writeFileSync } from 'node:fs';
const src = readFileSync('docs/review/codex-independent-verification/BLUEPRINT_TRACEABILITY.md', 'utf8').split('\n');
const MAP = { 'Implemented and independently verified': 'Independently verified', 'Implemented but not independently verified': 'Implemented',
  'Blocked': 'Blocked', 'Partially implemented': 'In progress', 'Not implemented': 'Not started' };
const rows = [];
for (const l of src) {
  const m = /^\|(\d+)\|(.*)\|([^|]*)\|([^|]*)\|$/.exec(l); if (!m) continue;
  const status = MAP[m[3].trim()] ?? 'Not started';
  rows.push({ id: `R-${m[1].padStart(3, '0')}`, line: m[1], text: m[2].replace(/\|/g, '/'), status, audit: m[3].trim() });
}
const count = {}; for (const r of rows) count[r.status] = (count[r.status] ?? 0) + 1;
let out = `# Requirements Matrix\n\nLohit Embedded Studio — Created by AarushLohit\n\nSource: Codex grouped audit of blueprint Rev 5.0 (${rows.length} groups, one row per normative line). Status vocabulary is fixed (see MASTER_TRACKER). Implementation is not verification: "Independently verified" is only used where the Codex audit verified the whole line.\n\n`;
out += '## Counts (computed, not estimated)\n\n' + Object.entries(count).map(([k, v]) => `- ${k}: ${v} / ${rows.length}`).join('\n') + '\n\n';
out += '|ID|Blueprint line|Requirement|Status|Codex audit status|Evidence / commit|\n|---|---|---|---|---|---|\n';
for (const r of rows) out += `|${r.id}|${r.line}|${r.text}|${r.status}|${r.audit}|baseline a332a35+110570c|\n`;
writeFileSync('docs/completion/REQUIREMENTS_MATRIX.md', out); console.log(count, rows.length);
