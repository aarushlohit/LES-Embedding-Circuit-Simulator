// Writes the sketch of every UNO and ESP32 board in the practicums and examples as the app hands it to its compilers:
// <out>/<example>__<board>__<avr|wasm>/<files>. The Rust test `every_practicum_sketch_compiles` compiles them. Created by AarushLohit.
// usage: node tools/export-practicum-sketches.mjs <out folder>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXAMPLES } from '../apps/desktop/src/examples.ts';
import { buildSketchCpp } from '../packages/sim/inopre.ts';
const out = process.argv[2]; let n = 0;
for (const e of EXAMPLES) {
  const parts = e.circuit.parts ?? []; const boards = parts.filter((p) => /uno|esp32/i.test(p.type)); const extra = e.sketches ?? {};
  for (const b of boards) {
    const code = extra[b.id] ?? (boards.filter((x) => !(x.id in extra))[0] === b ? e.sketch : ''); if (!code?.trim()) continue;
    const kind = /uno/i.test(b.type) ? 'avr' : 'wasm'; const d = join(out, `${e.id}__${b.id}__${kind}`); mkdirSync(d, { recursive: true });
    if (kind === 'avr') writeFileSync(join(d, 'sketch.ino'), code); else writeFileSync(join(d, 'sketch.ino.cpp'), buildSketchCpp([{ name: 'sketch.ino', content: code }])); n++;
  }
}
console.log(`${n} sketches`); if (!n) process.exit(1);
