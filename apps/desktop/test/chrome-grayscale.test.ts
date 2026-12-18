// IV-14: navigation and primary controls use neutral tokens (blueprint §§0/2). Functional colors (circuit pins, status badges, errors, serial text) are allowed. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
const chromatic = (v: string) => [...v.matchAll(/#([0-9a-f]{6})\b/gi)].some(([, h]) => { const c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); return Math.max(...c) - Math.min(...c) > 12; }) || /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.test(v) && [...v.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)].some((m) => Math.max(+m[1], +m[2], +m[3]) - Math.min(+m[1], +m[2], +m[3]) > 12);
const CHROME = /(^|[\s,.])(topbar|pill|tabs|wokwi-card|wokwi-chip|brand|nav|btn)\b/;
test('IV-14 chrome selectors (top bar, pills, tabs, cards, chips) contain no chromatic color', () => {
  const bad = rules.filter((r) => CHROME.test(r.sel) && !/badge|sim-state|\.err|\.warn/.test(r.sel) && chromatic(r.body)).map((r) => r.sel);
  assert.deepEqual(bad, [], `chromatic chrome rules: ${bad.join(' | ')}`);
});
