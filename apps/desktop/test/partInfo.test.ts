// Audit: every registered component has a declared control/graph policy; readouts distinguish manual from simulated. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REGISTRY } from '../../../packages/circuit/registry.ts';
import { CONTROL_SPEC, readouts, partSamples, partGraphs } from '../src/partInfo.ts';
import { points, sketch } from '../src/sketchLine.ts';
import { TRACES } from '../src/signalTraces.ts';
import { LAB_LIST } from '../src/labs.ts';
import { importWokwi } from '../../../packages/circuit/index.ts';
import { Simulation } from '../../../packages/sim/sim.ts';
const UNO = { type: 'wokwi-arduino-uno', id: 'uno', top: 0, left: 0, attrs: {} };
const circ = (parts: object[], conns: unknown[]) => { const r = importWokwi(JSON.stringify({ version: 1, parts: parts.some((p) => (p as { id: string }).id === 'uno') ? parts : [UNO, ...parts], connections: conns })); assert.ok(r.ok, 'circuit'); return r.circuit; };

test('audit: every registry type has a control spec, and every spec names a real type', () => {
  for (const t of Object.keys(REGISTRY)) assert.ok(CONTROL_SPEC[t], `${t} has no control spec`);
  for (const t of Object.keys(CONTROL_SPEC)) assert.ok(REGISTRY[t], `${t} is not registered`);
});
test('audit: every numeric live/manual attribute named in a spec exists in the schema', () => {
  for (const [t, d] of Object.entries(REGISTRY)) for (const [k, s] of Object.entries(d.attrSchema ?? {})) { assert.ok(k in d.attrs, `${t}.${k} missing from attrs`); if (s.numeric) assert.ok(Number.isFinite(s.min) && Number.isFinite(s.max), `${t}.${k} is numeric without bounds`); }
});
test('servo: firmware command vs actual vs manual are distinct rows', () => {
  const c = circ([{ type: 'wokwi-servo', id: 's1', top: 0, left: 0, attrs: { angleOverride: '30' } }], []); const sim = new Simulation(c, 'void setup(){} void loop(){}', {}); const st = sim.solution().parts.s1;
  assert.equal(st.servo!.manual, true); assert.equal(st.servo!.angle, 30); assert.equal(st.servo!.commanded, null);
  const rows = readouts({ id: 's1', externalType: 'wokwi-servo', attrs: {} }, st); assert.equal(rows.find((r) => r.label === 'Actual position')!.kind, 'manual'); assert.equal(rows.find((r) => r.label === 'Commanded')!.kind, 'firmware');
  assert.ok(partSamples({ id: 's1', externalType: 'wokwi-servo', attrs: {} }, st).some((x) => x.channel === 'part.s1.angle_manual' && /manual/.test(x.label)));
});
test('LED: circuit state is simulated; a forced state is labelled manual and gets its own channel', () => {
  const mk = (ms: string) => circ([{ type: 'wokwi-led', id: 'l1', top: 0, left: 0, attrs: { manualState: ms } }], []);
  const a = new Simulation(mk('circuit'), 'void setup(){} void loop(){}', {}).solution().parts.l1; assert.equal(a.led!.manual, undefined);
  const b = new Simulation(mk('force on'), 'void setup(){} void loop(){}', {}).solution().parts.l1; assert.equal(b.led!.manual, true); assert.equal(b.led!.on, true);
  assert.equal(readouts({ id: 'l1', externalType: 'wokwi-led', attrs: {} }, b)[0].kind, 'manual'); assert.ok(partSamples({ id: 'l1', externalType: 'wokwi-led', attrs: {} }, b).every((x) => /manual/.test(x.channel)));
});
test('motor load slows the motor and raises current; zero load changes nothing', () => {
  const run = (load: string) => { const c = circ([{ type: 'wokwi-arduino-uno', id: 'uno', top: 0, left: 0, attrs: {} }, { type: 'les-dc-motor', id: 'm1', top: 0, left: 0, attrs: { loadPct: load } }], [['uno:5V', 'm1:1', 'x', []], ['uno:GND.1', 'm1:2', 'x', []]]); return new Simulation(c, 'void setup(){} void loop(){}', {}).solution().parts.m1.motor!; };
  const a = run('0'), b = run('80'); assert.ok(a.speed > 0.5); assert.ok(b.speed < a.speed); assert.ok(b.mA > a.mA);
});

test('part graphs: Hz is gone; mA, V and inputs wait behind "Show more graphs"; the counter count is always visible', () => {
  const unit: Record<string, string> = { 'part.led1.brightness': '%', 'part.led1.mA': 'mA', 'part.m1.volts': 'V', 'part.m1.mA': 'mA', 'part.pot1.value': '', 'part.b1.closed': '', 'part.bz1.hz': 'Hz', 'part.cnt1.count': '', 'part.s1.angle': '°' };
  const g = partGraphs(Object.keys(unit), (id) => unit[id]);
  assert.deepEqual(g.main.map((x) => x.key).sort(), ['%', 'count', '°'].sort()); assert.deepEqual(g.more.map((x) => x.key).sort(), ['V', 'input', 'mA'].sort());
  assert.deepEqual(g.more.find((x) => x.key === 'mA')!.ids, ['part.led1.mA', 'part.m1.mA']); assert.ok(![...g.main, ...g.more].some((x) => x.ids.includes('part.bz1.hz')));
  assert.deepEqual(partGraphs([], () => ''), { main: [], more: [] });
});
test('every lab manual card has its signal drawing', () => { for (const l of LAB_LIST) { const t = TRACES[String(l.n)]; assert.ok(t?.length, `EXP ${l.n}`); assert.ok(t.every((d) => !/NaN|undefined/.test(d))); } });
test('hand-drawn lines are repeatable, stay close to the clean drawing and never break', () => {
  assert.deepEqual(points('M0 1H5V9L7 8Z'), [[[0, 1], [5, 1], [5, 9], [7, 8], [0, 1]]]);
  for (const [id, lanes] of Object.entries(TRACES)) for (const d of lanes.map((x) => x.replace('~', ''))) {
    const a = sketch(d, 3, 1.5); assert.equal(a, sketch(d, 3, 1.5)); assert.doesNotMatch(a, /NaN|undefined|Infinity/, id);
    for (const [, x, y] of a.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)) assert.ok(+x > -4 && +x < 244 && +y > -4 && +y < 60, `${id}: ${x},${y}`);
  }
});
