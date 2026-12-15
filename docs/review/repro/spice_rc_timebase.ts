import { runSpice, toSamples } from '/home/aarush/Myoffice/Opensource/LES/engines/analog/index.ts';
const rc = (R: number, C: number) => runSpice({ title: 'rc', analysis: { kind: 'tran', stepS: R * C / 200, stopS: 5 * R * C, maxStepS: R * C / 1000, uic: true }, ics: { c: 0 }, probes: ['v(c)'],
  elements: [{ kind: 'V', name: 's', a: 'in', b: '0', dc: 5 }, { kind: 'R', name: '1', a: 'in', b: 'c', value: R }, { kind: 'C', name: '1', a: 'c', b: '0', value: C }] });
for (const [R, C] of [[1, 1e-12], [1e3, 1e-9], [1e3, 1e-6], [1e7, 1e-2]] as const) {
  const t0 = performance.now(); let r; try { r = rc(R, C); } catch (e) { console.log(`R=${R} C=${C}: ERROR ${(e as Error).message.slice(0, 120)}`); continue; }
  const tau = R * C; let worst = 0; for (const row of r.rows) worst = Math.max(worst, Math.abs(row[1] - 5 * (1 - Math.exp(-row[0] / tau))));
  const s = toSamples(r, 'x'); const distinct = new Set(s.map((x) => x.timeNs)).size;
  console.log(`R=${R} C=${C} tau=${tau.toExponential(1)} rows=${r.rows.length} worstAbsErr=${worst.toExponential(2)} V distinctTimestamps=${distinct} host=${(performance.now() - t0).toFixed(0)}ms`);
}
