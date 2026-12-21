// Standalone circuit image for the record: hit-test overlays and interaction attributes removed, sized to the content. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finalizeCircuitSvg } from '../src/circuitImage.ts';

const SRC = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 600" role="application" aria-label="Circuit drawing"><rect width="900" height="600" fill="url(#grid)"/>'
  + '<g aria-label="r1 — Resistor" transform="translate(200 220)"><rect width="40" height="10" fill="#c80"/><circle cx="0" cy="5" r="8" fill="transparent" tabindex="0" role="button" aria-label="Pin r1:1" style="cursor: crosshair;"/><circle cx="0" cy="5" r="4" class="pin"/></g>'
  + '<path d="M0 0 L10 10" stroke="transparent" stroke-width="9" fill="none" tabindex="0" aria-label="Wire w1"/><path d="M0 0 L10 10" stroke="#2fb344" class="wire"/>'
  + '<text x="1" y="2">a &amp; b</text></svg>';
const B = { x: 180, y: 200, w: 300, h: 150 };

test('output is a sized standalone SVG with a white background', () => {
  const o = finalizeCircuitSvg(SRC, B);
  assert.match(o, /^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/); assert.match(o, /viewBox="180 200 300 150"/); assert.match(o, /width="300"/); assert.match(o, /height="150"/);
  assert.match(o, /<rect x="180" y="200" width="300" height="150" fill="#ffffff"\/>/);
  assert.doesNotMatch(o, /viewBox="0 0 900 600"/);
});
test('transparent hit-test shapes and interaction attributes are removed; visible shapes and text are kept', () => {
  const o = finalizeCircuitSvg(SRC, B);
  assert.doesNotMatch(o, /transparent|tabindex|role=|aria-|cursor/); assert.match(o, /class="pin"/); assert.match(o, /stroke="#2fb344"/); assert.match(o, /a &amp; b/); assert.match(o, /fill="#c80"/);
});
test('grid-pattern background rect is dropped', () => { assert.doesNotMatch(finalizeCircuitSvg(SRC, B), /url\(#grid\)/); });
