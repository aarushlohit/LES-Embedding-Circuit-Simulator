// CI: fails when an installed package did not pass its own self-test, and shows why without needing the full log. Created by AarushLohit.
//   node tools/report-self-test.mjs <evidence-folder> <report>...      every other self-test-*.json in the folder is shown for comparison only
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const [dir, ...must] = process.argv.slice(2); let bad = false;
const note = (kind, title, text) => console.log(`::${kind} title=${title}::${text.replace(/\s+/g, ' ').slice(0, 900)}`);
for (const f of readdirSync(dir).filter((x) => /^self-test-.*\.json$/.test(x)).map((x) => x.replace(/\.json$/, ''))) {
  const required = must.includes(f); let r; try { r = JSON.parse(readFileSync(join(dir, `${f}.json`), 'utf8')); } catch (e) { r = { complete: false, checks: { report: { ok: false, detail: String(e) } } }; }
  const failed = Object.entries(r.checks ?? {}).filter(([, c]) => !c.ok).map(([k, c]) => `${k}: ${String(c.detail).slice(0, 220)}`);
  if (!r.complete && required) bad = true;
  note(r.complete ? 'notice' : required ? 'error' : 'warning', f, r.complete ? `complete: ${Object.keys(r.checks ?? {}).join(', ')}` : failed.join(' || ') || `no failed check; report ${JSON.stringify(r.report)}`);
}
for (const f of must) if (!readdirSync(dir).includes(`${f}.json`)) { bad = true; note('error', f, 'the program wrote no report'); }
process.exit(bad ? 1 : 0);
