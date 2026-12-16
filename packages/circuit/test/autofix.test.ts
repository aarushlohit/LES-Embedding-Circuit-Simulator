// AutoFix rule tests (blueprint §15). Deterministic, no AI, circuit-only. Created by AarushLohit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importWokwi, deriveNets, type Circuit } from '../index.ts';
import { History } from '../history.ts';
import { REGISTRY, pinElectrical } from '../registry.ts';
import { analyseCircuit, applyAutoFix, applyAutoFixTx, previewProposal, parseOhms, e12AtLeast, RULES, LED_VF, LED_TARGET_MA, LED_MAX_MA, type Finding, type Proposal } from '../autofix.ts';
import { LED_FIXTURE } from './fixture.ts';

const P = (type: string, id: string, attrs: Record<string, string> = {}, left = 0) => ({ type, id, top: 0, left, attrs });
const mk = (parts: unknown[], conns: [string, string][]): Circuit => {
  const r = importWokwi(JSON.stringify({ version: 1, parts, connections: conns.map(([a, b]) => [a, b, 'green', []]) }));
  assert.ok(r.ok, JSON.stringify(r.diagnostics)); return r.circuit;
};
const UNO = P('wokwi-arduino-uno', 'uno'), ESP = P('wokwi-esp32-devkit-v1', 'esp');
const LED = (c = 'red') => P('wokwi-led', 'led1', { color: c }, 250);
const R = (v: string, id = 'r1') => P('wokwi-resistor', id, { value: v }, 180);
const fixture = () => { const r = importWokwi(LED_FIXTURE); assert.ok(r.ok); return r.circuit; };
const find = (fs: Finding[], code: string) => fs.filter((f) => f.code === code);
const one = (c: Circuit, code: string) => { const f = find(analyseCircuit(c), code); assert.equal(f.length, 1, `${code}: ${JSON.stringify(analyseCircuit(c).map((x) => x.id))}`); return f[0]; };
const none = (c: Circuit, code: string) => assert.deepEqual(find(analyseCircuit(c), code).map((f) => f.id), []);
const close = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const deepFreeze = <T>(o: T): T => { if (o && typeof o === 'object') { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; };

test('catalog: new P0 parts import, are honestly visual-only, existing parts unchanged', () => {
  for (const t of ['wokwi-pushbutton', 'wokwi-potentiometer', 'wokwi-buzzer', 'les-capacitor', 'les-diode', 'les-npn', 'les-dc-motor', 'les-soil-moisture', 'wokwi-ntc-temperature-sensor', 'wokwi-esp32-devkit-v1']) {
    assert.ok(REGISTRY[t], t); assert.equal(REGISTRY[t].fidelity, 'visual-only', t);
    for (const p of Object.keys(REGISTRY[t].pins)) assert.ok(pinElectrical(t, p), `${t}:${p} electrical`);
    for (const [k, s] of Object.entries(REGISTRY[t].attrSchema ?? {})) { assert.equal(REGISTRY[t].attrs[k], s.type, `${t}.${k}`); if (s.min !== undefined && s.max !== undefined) assert.ok(s.min <= s.max); }
    assert.ok(importWokwi(JSON.stringify({ version: 1, parts: [P(t, 'x')], connections: [] })).ok, t);
  }
  assert.equal(REGISTRY['wokwi-arduino-uno'].fidelity, 'firmware-capable'); assert.equal(Object.keys(REGISTRY['wokwi-arduino-uno'].pins).length, 26);
  assert.deepEqual(REGISTRY['wokwi-led'].pins, { A: 'passive', C: 'passive' }); assert.deepEqual(REGISTRY['wokwi-resistor'].attrs, { value: 'string' });
  const inOnly = Object.keys(REGISTRY['wokwi-esp32-devkit-v1'].pins).filter((p) => pinElectrical('wokwi-esp32-devkit-v1', p)?.dir === 'input-only').sort();
  assert.deepEqual(inOnly, ['D34', 'D35', 'VN', 'VP']); // GPIO34, 35, 36, 39 (37/38 not broken out)
  assert.equal(REGISTRY['wokwi-esp32-devkit-v1'].board?.logicV, 3.3); assert.equal(REGISTRY['wokwi-arduino-uno'].board?.logicV, 5);
});

test('helpers: resistance parsing and E12 selection', () => {
  assert.equal(parseOhms('220'), 220); assert.equal(parseOhms('4.7k'), 4700); assert.equal(parseOhms('2k2'), 2200); assert.equal(parseOhms('1M'), 1e6); assert.equal(parseOhms('330Ω'), 330);
  assert.equal(parseOhms('abc'), null); assert.equal(parseOhms(''), null); assert.equal(parseOhms(undefined), null);
  assert.equal(e12AtLeast(300), 330); assert.equal(e12AtLeast(130), 150); assert.equal(e12AtLeast(30), 33); assert.equal(e12AtLeast(1000), 1000); assert.equal(e12AtLeast(1001), 1200);
  assert.equal(LED_VF.red, 2.0); assert.equal(LED_TARGET_MA, 10); assert.equal(LED_MAX_MA, 20);
  assert.deepEqual([...RULES].sort(), ['CONTENTION', 'FLOATING_INPUT', 'INPUT_ONLY_AS_OUTPUT', 'LED_NO_RESISTOR', 'LED_OVERCURRENT', 'LED_RESISTOR_UNKNOWN', 'LED_REVERSED', 'MISSING_GROUND', 'MOTOR_DIRECT', 'OUTPUT_SHORT', 'SUPPLY_SHORT']);
});

test('reference fixture (D13 → 220 Ω → red LED → GND) has no findings; analysis is pure and deterministic', () => {
  const c = deepFreeze(fixture());
  const a = analyseCircuit(c), b = analyseCircuit(c);
  assert.deepEqual(a, []); assert.deepEqual(a, b);
  // hand calc for the record: I = (5 − 2.0) / 220 = 13.64 mA < 20 mA → no overcurrent
  close((5 - 2.0) / 220 * 1000, 13.636363, 1e-5);
});

test('LED_NO_RESISTOR on UNO: definite, insert E12 330 Ω (hand calc (5−2.0)/10 mA = 300 Ω → 330 Ω → 9.09 mA)', () => {
  const c = deepFreeze(mk([UNO, LED()], [['uno:13', 'led1:A'], ['led1:C', 'uno:GND.1']]));
  const f = one(c, 'LED_NO_RESISTOR');
  assert.equal(f.severity, 'definite'); assert.equal(f.id, 'LED_NO_RESISTOR:led1');
  assert.equal(f.numbers?.sourceV, 5); assert.equal(f.numbers?.vf, 2.0); assert.equal(f.numbers?.ohms, 330); close(f.numbers!.mA, 3 / 330 * 1000);
  assert.match(f.summary, /resistor/i); assert.match(f.summary, /330/);
  assert.ok(f.proposal); const after = applyAutoFix(c, f.proposal!);
  assert.ok(after.ok, after.ok ? '' : after.error);
  if (after.ok) {
    const nets = deriveNets(after.circuit); const rid = after.circuit.components.find((x) => x.externalType === 'wokwi-resistor')!.id;
    assert.equal(after.circuit.components.find((x) => x.id === rid)!.attrs.value, '330');
    assert.ok(nets.some((n) => n.includes('uno:13') && n.includes(`${rid}:1`) && !n.includes('led1:A')));
    assert.ok(nets.some((n) => n.includes('led1:A') && n.includes(`${rid}:2`)));
    assert.deepEqual(analyseCircuit(after.circuit), []);
  }
  none(fixture(), 'LED_NO_RESISTOR');
  // resistor on the cathode side is still a series resistor
  none(mk([UNO, LED(), R('220')], [['uno:13', 'led1:A'], ['led1:C', 'r1:1'], ['r1:2', 'uno:GND.2']]), 'LED_NO_RESISTOR');
});

test('LED_NO_RESISTOR on ESP32 at 3.3 V: (3.3−2.0)/10 mA = 130 Ω → 150 Ω → 8.67 mA; blue LED (3.3−3.0)/10 mA = 30 → 33 Ω', () => {
  const f = one(mk([ESP, LED()], [['esp:D2', 'led1:A'], ['led1:C', 'esp:GND.1']]), 'LED_NO_RESISTOR');
  assert.equal(f.numbers?.sourceV, 3.3); assert.equal(f.numbers?.ohms, 150); close(f.numbers!.mA, 1.3 / 150 * 1000);
  const b = one(mk([ESP, LED('blue')], [['esp:D2', 'led1:A'], ['led1:C', 'esp:GND.2']]), 'LED_NO_RESISTOR');
  assert.equal(b.numbers?.vf, 3.0); assert.equal(b.numbers?.ohms, 33); close(b.numbers!.mA, 0.3 / 33 * 1000);
});

test('LED_NO_RESISTOR ambiguity: pin net shared with another part → no proposal, with reason', () => {
  const led2 = P('wokwi-led', 'led2', { color: 'red' });
  const c = mk([UNO, LED(), led2], [['uno:13', 'led1:A'], ['uno:13', 'led2:A'], ['led1:C', 'uno:GND.1'], ['led2:C', 'uno:GND.1']]);
  const fs = find(analyseCircuit(c), 'LED_NO_RESISTOR'); assert.equal(fs.length, 2);
  for (const f of fs) { assert.equal(f.severity, 'definite'); assert.equal(f.proposal, undefined); assert.match(f.noProposalReason ?? '', /shared|more than/i); }
});

test('LED_OVERCURRENT: 100 Ω on 5 V red → (5−2)/100 = 30 mA > 20 mA → definite, set 330 Ω', () => {
  const c = mk([UNO, LED(), R('100')], [['uno:13', 'r1:1'], ['r1:2', 'led1:A'], ['led1:C', 'uno:GND.1']]);
  const f = one(c, 'LED_OVERCURRENT'); assert.equal(f.severity, 'definite'); close(f.numbers!.mA, 30); assert.equal(f.numbers?.limitMa, 20);
  assert.deepEqual(f.proposal?.ops, [{ kind: 'set-attr', component: 'r1', key: 'value', from: '100', to: '330' }]);
  const r = applyAutoFix(c, f.proposal!); assert.ok(r.ok); if (r.ok) assert.deepEqual(analyseCircuit(r.circuit), []);
  none(fixture(), 'LED_OVERCURRENT');
  // 150 Ω: (5−2)/150 = 20 mA, not above the limit
  none(mk([UNO, LED(), R('150')], [['uno:13', 'r1:1'], ['r1:2', 'led1:A'], ['led1:C', 'uno:GND.1']]), 'LED_OVERCURRENT');
});

test('LED_RESISTOR_UNKNOWN: unparseable resistor value → uncertain, no proposal', () => {
  const f = one(mk([UNO, LED(), R('big')], [['uno:13', 'r1:1'], ['r1:2', 'led1:A'], ['led1:C', 'uno:GND.1']]), 'LED_RESISTOR_UNKNOWN');
  assert.equal(f.severity, 'uncertain'); assert.equal(f.proposal, undefined); assert.ok(f.noProposalReason);
});

test('LED_REVERSED: anode on GND → definite, swap A/C; without a resistor the swap is withheld', () => {
  const c = mk([UNO, LED(), R('220')], [['uno:13', 'r1:1'], ['r1:2', 'led1:C'], ['led1:A', 'uno:GND.1']]);
  const f = one(c, 'LED_REVERSED'); assert.equal(f.severity, 'definite');
  assert.deepEqual(f.proposal?.ops, [{ kind: 'swap-pin-wires', component: 'led1', a: 'A', b: 'C' }]);
  const r = applyAutoFix(c, f.proposal!); assert.ok(r.ok);
  if (r.ok) { assert.deepEqual(analyseCircuit(r.circuit), []); assert.ok(deriveNets(r.circuit).some((n) => n.includes('led1:C') && n.includes('uno:GND.1'))); }
  none(fixture(), 'LED_REVERSED');
  const bare = mk([UNO, LED()], [['uno:13', 'led1:C'], ['led1:A', 'uno:GND.1']]);
  const g = one(bare, 'LED_REVERSED'); assert.equal(g.proposal, undefined); assert.match(g.noProposalReason ?? '', /LED_NO_RESISTOR/);
});

test('FLOATING_INPUT: ESP32 GPIO34 + button to GND, no pull resistor → definite; UNO pin → uncertain; pull-up clears it', () => {
  const btn = P('wokwi-pushbutton', 'btn');
  const e = one(mk([ESP, btn], [['esp:D34', 'btn:1.l'], ['btn:2.r', 'esp:GND.1']]), 'FLOATING_INPUT');
  assert.equal(e.severity, 'definite'); assert.equal(e.proposal, undefined); assert.match(e.noProposalReason ?? '', /pull-up|pull-down/);
  const u = one(mk([UNO, btn], [['uno:2', 'btn:1.l'], ['btn:2.l', 'uno:GND.1']]), 'FLOATING_INPUT'); assert.equal(u.severity, 'uncertain');
  none(mk([ESP, btn, R('10k')], [['esp:D34', 'btn:1.l'], ['btn:2.r', 'esp:GND.1'], ['esp:D34', 'r1:1'], ['r1:2', 'esp:3V3']]), 'FLOATING_INPUT');
  none(fixture(), 'FLOATING_INPUT');
});

test('SUPPLY_SHORT (definite) and OUTPUT_SHORT (uncertain)', () => {
  const s = one(mk([UNO], [['uno:5V', 'uno:GND.1']]), 'SUPPLY_SHORT'); assert.equal(s.severity, 'definite'); assert.equal(s.proposal, undefined);
  const o = one(mk([UNO], [['uno:13', 'uno:GND.2']]), 'OUTPUT_SHORT'); assert.equal(o.severity, 'uncertain'); assert.equal(o.proposal, undefined);
  none(fixture(), 'SUPPLY_SHORT'); none(fixture(), 'OUTPUT_SHORT');
});

test('CONTENTION: 5V tied to 3V3 → definite; two GPIOs tied → uncertain; sensor into ADC pin is fine', () => {
  const d = one(mk([UNO], [['uno:5V', 'uno:3V3']]), 'CONTENTION'); assert.equal(d.severity, 'definite'); assert.equal(d.proposal, undefined);
  const u = one(mk([UNO], [['uno:12', 'uno:11']]), 'CONTENTION'); assert.equal(u.severity, 'uncertain');
  const pot = P('wokwi-potentiometer', 'pot');
  const ok = mk([UNO, pot], [['pot:VCC', 'uno:5V'], ['pot:GND', 'uno:GND.1'], ['pot:SIG', 'uno:A0']]);
  assert.deepEqual(analyseCircuit(ok), []);
});

test('MISSING_GROUND: powered potentiometer with GND unconnected → definite, no proposal', () => {
  const pot = P('wokwi-potentiometer', 'pot');
  const f = one(mk([UNO, pot], [['pot:VCC', 'uno:5V'], ['pot:SIG', 'uno:A0']]), 'MISSING_GROUND');
  assert.equal(f.severity, 'definite'); assert.equal(f.proposal, undefined); assert.ok(f.noProposalReason);
  const soil = P('les-soil-moisture', 's1');
  one(mk([ESP, soil], [['s1:VCC', 'esp:3V3'], ['s1:AOUT', 'esp:D34']]), 'MISSING_GROUND');
  none(mk([ESP, soil], [['s1:VCC', 'esp:3V3'], ['s1:GND', 'esp:GND.2'], ['s1:AOUT', 'esp:D34']]), 'MISSING_GROUND');
});

test('INPUT_ONLY_AS_OUTPUT: LED on GPIO34 → definite; same on GPIO2 → none', () => {
  const c = mk([ESP, LED(), R('150')], [['esp:D34', 'r1:1'], ['r1:2', 'led1:A'], ['led1:C', 'esp:GND.1']]);
  const f = one(c, 'INPUT_ONLY_AS_OUTPUT'); assert.equal(f.severity, 'definite'); assert.equal(f.proposal, undefined); assert.match(f.details, /34/);
  none(c, 'LED_NO_RESISTOR'); // an input-only pin is not treated as a source
  none(mk([ESP, LED(), R('150')], [['esp:D2', 'r1:1'], ['r1:2', 'led1:A'], ['led1:C', 'esp:GND.1']]), 'INPUT_ONLY_AS_OUTPUT');
});

test('MOTOR_DIRECT: stall current I = V/R — 5 V / 10 Ω = 500 mA, 5 V / 25 Ω = 200 mA; NPN driver clears it', () => {
  const m = (attrs: Record<string, string> = {}) => P('les-dc-motor', 'm1', attrs);
  const f = one(mk([UNO, m()], [['uno:9', 'm1:1'], ['m1:2', 'uno:GND.1']]), 'MOTOR_DIRECT');
  assert.equal(f.severity, 'definite'); close(f.numbers!.mA, 500); assert.equal(f.numbers?.limitMa, 20); assert.equal(f.proposal, undefined);
  close(one(mk([UNO, m({ windingOhms: '25' })], [['uno:9', 'm1:1'], ['m1:2', 'uno:GND.1']]), 'MOTOR_DIRECT').numbers!.mA, 200);
  const q = P('les-npn', 'q1');
  none(mk([UNO, m(), q, R('1k')], [['uno:9', 'r1:1'], ['r1:2', 'q1:B'], ['q1:E', 'uno:GND.1'], ['m1:1', 'uno:5V'], ['m1:2', 'q1:C']]), 'MOTOR_DIRECT');
});

test('preview is a parts/wires diff and does not modify the circuit', () => {
  const c = deepFreeze(mk([UNO, LED()], [['uno:13', 'led1:A'], ['led1:C', 'uno:GND.1']]));
  const f = one(c, 'LED_NO_RESISTOR'); const p = previewProposal(c, f.proposal!);
  assert.ok(p.ok); if (!p.ok) return;
  assert.deepEqual(p.diff.addedComponents.map((x) => x.externalType), ['wokwi-resistor']);
  assert.equal(p.diff.removedWires.length, 1); assert.equal(p.diff.addedWires.length, 2); assert.deepEqual(p.diff.changedAttrs, []);
  assert.ok(p.lines.length >= 3);
});

test('apply + undo/redo: one AutoFix is ONE history transaction', () => {
  const c0 = mk([UNO, LED()], [['uno:13', 'led1:A'], ['led1:C', 'uno:GND.1']]);
  const h = new History<Circuit>(c0); const f = one(c0, 'LED_NO_RESISTOR');
  const r = applyAutoFixTx(h, f.proposal!); assert.ok(r.ok);
  assert.equal(h.size, 1); assert.match(h.undoLabel ?? '', /^AutoFix: /); assert.deepEqual(analyseCircuit(h.state), []);
  const fixed = h.state; h.undo(); assert.equal(h.state, c0); assert.equal(h.canUndo, false);
  h.redo(); assert.equal(h.state, fixed);
});

test('rollback: a proposal that leaves the rule failing or adds a new definite violation is refused; history untouched', () => {
  // reversed LED without resistor: forcing the swap would create LED_NO_RESISTOR (new definite violation)
  const c = mk([UNO, LED()], [['uno:13', 'led1:C'], ['led1:A', 'uno:GND.1']]);
  const forced: Proposal = { findingId: 'LED_REVERSED:led1', label: 'forced swap', rationale: 'test', ops: [{ kind: 'swap-pin-wires', component: 'led1', a: 'A', b: 'C' }] };
  const h = new History<Circuit>(c);
  const r = applyAutoFixTx(h, forced); assert.equal(r.ok, false); if (!r.ok) assert.match(r.error, /LED_NO_RESISTOR/);
  assert.equal(h.state, c); assert.equal(h.size, 0);
  // proposal that does not fix the rule
  const rev = mk([UNO, LED(), R('220')], [['uno:13', 'r1:1'], ['r1:2', 'led1:C'], ['led1:A', 'uno:GND.1']]);
  const noop: Proposal = { findingId: 'LED_REVERSED:led1', label: 'wrong', rationale: 'test', ops: [{ kind: 'set-attr', component: 'r1', key: 'value', from: '220', to: '330' }] };
  const r2 = applyAutoFix(rev, noop); assert.equal(r2.ok, false); if (!r2.ok) assert.match(r2.error, /still/);
  // stale proposal: finding no longer present
  const f = one(rev, 'LED_REVERSED'); const r3 = applyAutoFix(fixture(), f.proposal!); assert.equal(r3.ok, false); if (!r3.ok) assert.match(r3.error, /no longer/);
  // invalid op (unknown component) fails without throwing
  const bad: Proposal = { ...f.proposal!, ops: [{ kind: 'set-attr', component: 'ghost', key: 'value', from: '1', to: '2' }] };
  const r4 = applyAutoFix(rev, bad); assert.equal(r4.ok, false);
});
