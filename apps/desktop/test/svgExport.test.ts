// SVG export of a Graph Studio panel: well-formed, attributed, unit-labelled, one path per series. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toSvg, DASH } from '../src/svgExport.ts';

// Minimal XML well-formedness check: balanced tags, quoted attributes, no stray '<' or unescaped '&'.
function wellFormed(xml: string): string | null {
  const stack: string[] = []; let i = 0;
  const body = xml.replace(/^<\?xml[^?]*\?>\s*/, '');
  while (i < body.length) {
    const lt = body.indexOf('<', i);
    const text = body.slice(i, lt === -1 ? body.length : lt);
    if (/&(?!(amp|lt|gt|quot|apos|#\d+);)/.test(text)) return `unescaped & in text: ${text.slice(0, 40)}`;
    if (lt === -1) break;
    const gt = body.indexOf('>', lt); if (gt === -1) return 'unterminated tag';
    const tag = body.slice(lt + 1, gt);
    if (tag.includes('<')) return `stray < in tag ${tag.slice(0, 40)}`;
    if (tag.startsWith('/')) { const name = tag.slice(1).trim(); if (stack.pop() !== name) return `mismatched </${name}>`; }
    else {
      const m = /^([A-Za-z][\w:-]*)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)$/.exec(tag);
      if (!m) return `malformed tag <${tag.slice(0, 60)}>`;
      if (/&(?!(amp|lt|gt|quot|apos|#\d+);)/.test(m[2])) return 'unescaped & in attribute';
      if (!m[3]) stack.push(m[1]);
    }
    i = gt + 1;
  }
  return stack.length ? `unclosed ${stack.join(',')}` : null;
}

const base = () => ({
  title: 'Terminal voltage & PWM <duty>', provenance: 'Numerical model · set input · run r-42',
  xLabel: 'Simulation time (s)', x: [0, 0.001, 0.002, 0.003, 0.004],
  series: [
    { label: 'motor.voltage', unit: 'V', ys: [0, 1.5, null, 3, 2.5] },
    { label: 'motor.duty', unit: '%', ys: [10, 20, 30, null, null] },
    { label: 'motor.current', unit: 'A', ys: [0.1, 0.2, 0.15, 0.3, 0.25] },
  ],
});

test('SVG is well-formed, attributed, has units and one path per series with distinct dash patterns', () => {
  const svg = toSvg(base());
  assert.equal(wellFormed(svg), null);
  assert.match(svg, /^<\?xml version="1\.0" encoding="UTF-8"\?>\s*<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.ok(svg.includes('Created by AarushLohit · Numerical model · set input · run r-42'));
  assert.ok(svg.includes('Terminal voltage &amp; PWM &lt;duty&gt;'), 'title escaped');
  assert.ok(svg.includes('Simulation time (s)'));
  for (const u of ['(V)', '(%)', '(A)']) assert.ok(svg.includes(u), `unit ${u}`);
  const paths = svg.match(/<path class="series"[^>]*>/g) ?? [];
  assert.equal(paths.length, 3);
  assert.ok(!/stroke-dasharray/.test(paths[0]), 'series 0 solid like DASH[0]');
  assert.ok(paths[1].includes(`stroke-dasharray="${DASH[1].join(' ')}"`));
  assert.ok(paths[2].includes(`stroke-dasharray="${DASH[2].join(' ')}"`));
  for (const bad of ['NaN', 'undefined', 'Infinity', 'null']) assert.ok(!svg.includes(bad), `contains ${bad}`);
});

test('gaps break the path (a new M), never draw through a missing value', () => {
  const svg = toSvg(base());
  const d = /<path class="series"[^>]*\sd="([^"]*)"/.exec(svg)![1];
  assert.equal((d.match(/M/g) ?? []).length, 2, `voltage has one gap: ${d}`);
});

test('all-missing series still gets its (empty) path and legend entry; empty x yields a valid SVG', () => {
  const svg = toSvg({ ...base(), series: [{ label: 'x', unit: 'V', ys: [null, null, null, null, null] }] });
  assert.equal(wellFormed(svg), null);
  assert.equal((svg.match(/<path class="series"/g) ?? []).length, 1);
  const empty = toSvg({ ...base(), x: [], series: [{ label: 'x', unit: 'V', ys: [] }] });
  assert.equal(wellFormed(empty), null);
  for (const bad of ['NaN', 'undefined', 'Infinity']) assert.ok(!empty.includes(bad));
});

test('stepped series emit horizontal-then-vertical segments; notes are included', () => {
  const svg = toSvg({ ...base(), stepped: true, notes: ['Display is decimated (min/max envelope)'], series: [{ label: 'gpio', unit: 'bit', ys: [0, 1, 1, 0, 1] }] });
  const d = /<path class="series"[^>]*\sd="([^"]*)"/.exec(svg)![1];
  assert.match(d, /H/); assert.match(d, /V/);
  assert.ok(svg.includes('Display is decimated (min/max envelope)'));
  assert.equal(wellFormed(svg), null);
});

test('scatter points and log axis: markers not path; log refuses non-positive data; decades labelled', async () => {
  const { toSvg } = await import('../src/svgExport.ts');
  const base = { title: 't', provenance: 'p', xLabel: 'x', x: [1, 2, 3], series: [{ label: 'y', unit: 'V', ys: [1, 10, 1000] }] };
  const svg = toSvg({ ...base, points: true, logY: true });
  assert.equal((svg.match(/<circle /g) ?? []).length, 3); assert.ok(!svg.includes('<path class="series"'));
  assert.ok(svg.includes('>100<') || svg.includes('>10<'), 'log axis labels decades');
  assert.throws(() => toSvg({ ...base, series: [{ label: 'y', unit: 'V', ys: [1, 0, 5] }], logY: true }), /> 0/);
});

test('eight simultaneous channels each get a distinct dash pattern', () => {
  assert.ok(DASH.length >= 8);
  assert.equal(new Set(DASH.slice(0, 8).map((d) => d.join(','))).size, 8);
});
