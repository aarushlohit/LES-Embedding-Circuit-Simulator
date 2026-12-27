// Runs every practicum in the real LES engines and saves what they printed to captured.json, so the tutorials quote real simulator output.
// Needs the engine toolchains: `source tools/les-dev-env.sh && node website/capture.mjs`. Created by AarushLohit.
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { importWokwi } from '../packages/circuit/index.ts';
import { Simulation } from '../packages/sim/sim.ts';
import { exampleById } from '../apps/desktop/src/examples.ts';
import { runUnicorn, runQemu, symbols } from '../engines/arm/index.ts';
import { runGhdl } from '../engines/vhdl/index.ts';
import { vcdToSamples } from '../engines/vhdl/vcd.ts';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
function sim(id, { flash, mutate } = {}) {
  const ex = exampleById(id); const c = structuredClone(ex.circuit); mutate?.(c); const r = importWokwi(JSON.stringify(c)); if (!r.ok) throw new Error(id);
  const s = new Simulation(r.circuit, ex.sketch, { extra: ex.sketches, flash }); let seen = 0, t = 0;
  const run = (sec) => { const end = t + sec * 1e6; while (t < end) { t = Math.min(end, t + 40_000); s.advance(t); } if (s.error) throw new Error(`${id}: ${s.error.message}`); };
  /** complete lines printed since the last call */
  const lines = () => { const all = s.serial.split(/\r?\n/); const done = all.slice(0, -1).filter(Boolean); const out = done.slice(seen); seen = done.length; return out; };
  return { s, run, lines, parts: () => structuredClone(s.solution().parts) };
}
const step = (what, lines, n = 4) => ({ what, lines: lines.length > n ? lines.slice(-n) : lines });
const out = {};

{ const a = sim('lab1'); a.run(1); const run = [step('Soil moisture 20 % (dry): the pump runs', a.lines(), 3)]; const parts = a.parts();
  a.s.setValue('s1', 40); a.run(1); run.push(step('Soil moisture 40 %: the pump slows down', a.lines(), 3)); a.s.setValue('s1', 80); a.run(1); run.push(step('Soil moisture 80 % (wet): the pump stops', a.lines(), 3)); out[1] = { run, parts }; }
{ const a = sim('lab2'); a.run(1.5); const run = [step('Nothing pressed: only the background task prints', a.lines())]; a.s.setPressed('btn1', true); a.run(0.2); a.s.setPressed('btn1', false); a.run(1); const parts = a.parts(); run.push(step('Fault button pressed at 1.5 s, in the middle of delay(1000)', a.lines())); a.run(3); run.push(step('Two seconds later the alarm is cleared and the background task continues', a.lines(), 2)); out[2] = { run, parts }; }
{ const flash = {}; const a = sim('lab3', { flash }); a.run(8.5); const l = a.lines(); const run = [{ what: 'First start: nothing in flash yet', lines: l.slice(0, 4) }]; a.s.setPressed('btn1', true); a.run(1.2); const parts = a.parts(); a.s.setPressed('btn1', false); a.run(2); run.push(step('Save button held for a moment', a.lines(), 5));
  const b = sim('lab3', { flash }); b.run(2.5); run.push({ what: 'Power cycle: the same board starts again', lines: b.lines().slice(0, 3) }); out[3] = { run, parts }; }
{ const a = sim('lab4'); a.run(3.5); const run = [step('Sensor at 4 °C', a.lines(), 3)]; a.s.setValue('t1', 12); a.run(2); const parts = a.parts(); run.push(step('Sensor raised to 12 °C: alert', a.lines(), 1)); out[4] = { run, parts }; }
{ const a = sim('lab4b'); a.run(2.5); const run = [step('Both sensors wired', a.lines(), 2)]; const parts = a.parts(); const b = sim('lab4b', { mutate: (c) => { c.connections = c.connections.filter((w) => w[0] !== 'b1:SDA'); } }); b.run(0.5); run.push({ what: 'BMP280 data wire (SDA) removed', lines: b.lines().slice(0, 1) }); out['4b'] = { run, parts }; }
{ const a = sim('lab5'); a.run(0.5); const run = []; let parts; for (const n of ['1', '2', '3']) { a.s.serialIn(n); a.run(2); const p = a.parts(); if (n === '3') parts = p; run.push(step(`Send ${n}: red LED ${p.led8.led.on ? 'on' : 'off'}, green LED ${p.led9.led.on ? 'on' : 'off'}`, a.lines())); }
  const b = sim('lab5', { mutate: (c) => { c.connections = c.connections.filter((w) => !(w[0] === 'esp1:D21' && w[1] === 'uno1:A4')); } }); b.run(0.5); b.lines(); b.s.serialIn('3'); b.run(2); run.push(step('SDA wire to the UNO removed, send 3', b.lines())); out[5] = { run, parts }; }
{ const a = sim('lab6'); a.run(10); const parts = a.parts(); const run = [step('Connected to the simulated broker', a.lines(), 3)]; out[6] = { run, parts, mqtt: a.s.mqttLog.slice(0, 5).map((m) => ({ t: +(m.tUs / 1e6).toFixed(2), dir: m.dir, topic: m.topic, payload: m.payload })) }; }
{ const a = sim('lab12'); a.run(9); const l = a.lines(); const at15 = l.findIndex((x) => /Count: 15/.test(x)); out[12] = { run: [{ what: 'Counting at 2 pulses per second', lines: l.slice(0, 4) }, { what: 'Terminal count, then the wrap to 0', lines: l.slice(at15 - 1, at15 + 4) }], parts: a.parts() }; }
{ const a = sim('lab13'); a.run(1.2); const run = [step('Vibration level 30 %', a.lines(), 2)]; const parts = a.parts(); a.s.setValue('v1', 80); a.run(1.5); run.push(step('Vibration level 80 %', a.lines(), 2)); a.s.setValue('v1', 0); a.run(1.5); run.push(step('Vibration level 0 %', a.lines(), 2)); out[13] = { run, parts }; }
{ const a = sim('lab14'); a.run(1); const run = [step('Potentiometers at 800 and 300', a.lines(), 1)]; const parts = a.parts(); a.s.setValue('pot1', 512); a.s.setValue('pot2', 512); a.run(1); run.push(step('Both potentiometers centred at 512', a.lines(), 1)); a.s.setValue('pot1', 0); a.run(1); run.push(step('First potentiometer turned to 0', a.lines(), 1)); out[14] = { run, parts }; }
{ const a = sim('lab15'); a.run(0.72); const run = [{ what: 'Vibration level 80 %: the third window in a row latches the alarm', lines: a.lines().slice(0, 4) }]; const parts = a.parts(); a.s.setValue('v1', 10); a.run(0.6); run.push(step('Vibration lowered to 10 %: the alarm holds', a.lines(), 2)); a.s.setPressed('btn1', true); a.run(0.4); a.s.setPressed('btn1', false); run.push(step('Acknowledge button pressed', a.lines(), 1)); out[15] = { run, parts }; }

execFileSync('node', [root('engines/arm/build.mjs')], { stdio: 'ignore' });
const fw = (f) => root(`engines/arm/fw/build/${f}`); const hex = (n) => `0x${(n >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
const flags = (c) => ['N', 'Z', 'C', 'V'].map((f, i) => `${f}=${(c >>> (31 - i)) & 1}`).join(' ');
const uc = (elf, a, b, extra = {}) => { const s = symbols(fw(`${elf}.elf`)); return runUnicorn({ bin: fw(`${elf}.bin`), base: 0x10000, start: s[a], until: s[b] ?? 0xffff0, ...extra }); };
const regs = (r, ids) => ids.map((i) => [`R${i}`, hex(r[i]), String(r[i] >>> 0)]);
{ const a = uc('exp07', 'exp07_start', 'exp07_done'), d = uc('exp07dot', 'dot_start', 'dot_done'); if (a.regs[4] !== 76 || d.regs[3] !== 125) throw new Error('exp7');
  out[7] = { tables: [{ title: 'Program 1: MUL, MLA, SUBS', rows: regs(a.regs, [1, 2, 3, 4, 5, 6, 7]), note: `Flags ${flags(a.cpsr)} after ${a.steps} instructions` }, { title: 'Program 2: dot product', rows: regs(d.regs, [2, 3, 4, 5]), note: `Flags ${flags(d.cpsr)} after ${d.steps} instructions` }] }; }
{ const a = uc('exp08', 'ld_start', 'ld_done', { dump: [[0x20000, 20]] }), u = uc('exp08u', 'unaligned_start', 'unaligned_done'); const m = Buffer.from(a.mem['0x20000'], 'hex');
  out[8] = { tables: [{ title: 'Registers', rows: regs(a.regs, [0, 6, 7, 8, 9, 10, 11]), note: `${a.steps} instructions` }, { title: 'Memory', head: ['Address', 'Word', 'Decimal'], rows: [0, 4, 8, 12, 16].map((o) => [hex(0x20000 + o), hex(m.readUInt32LE(o)), String(m.readUInt32LE(o))]) }, { title: 'Unaligned load', rows: regs(u.regs, [2]), note: 'What the ARM926 emulator returned. A real ARM7TDMI returns 0x11443322.' }] }; }
{ const q = runQemu(fw('exp09.elf')), r = q.regs; const MODE = { 0x10: 'User', 0x13: 'Supervisor' }; const md = (x) => `${MODE[x & 31]}, IRQ ${x & 0x80 ? 'masked' : 'enabled'}`;
  out[9] = { tables: [{ title: 'Captured inside the SWI handler', head: ['Item', 'Value', 'Meaning'], rows: [['CPSR (R2)', hex(r[2]), md(r[2])], ['SPSR_svc (R3)', hex(r[3]), `${md(r[3])}, ${flags(r[3])}`], ['SP_svc (R4)', hex(r[4]), 'the supervisor stack'], ['LR_svc (R5)', hex(r[5]), 'address after the SWI'], ['SWI number (R6)', hex(r[6]), `SWI #0x${r[6].toString(16)}`]] }, { title: 'Back in user mode', head: ['Item', 'Value', 'Meaning'], rows: [['R0', hex(r[0]), '0x5A plus the 1 the handler added'], ['SP_usr (R9)', hex(r[9]), 'the user stack is untouched'], ['CPSR (R10)', hex(r[10]), `${md(r[10])}, ${flags(r[10])}`]] }] }; }
{ const all = 0xffffffff; const sch = [[100, all & ~2], [250, all & ~9]]; const r = uc('exp11', 'ex11_start', 'NEVER', { max_steps: 400, lpc2148: { inputs: all, schedule: sch } }); const at = (n) => (r.gpio.trace.filter((x) => x.step <= n).pop().pins >>> 8) & 15; const b = (n) => n.toString(2).padStart(4, '0');
  out[11] = { tables: [{ title: 'Switches and LEDs', head: ['Pressed', 'IOPIN0 bits 3 to 0', 'LED bits 11 to 8'], rows: [['none', '1111', b(at(99))], ['P0.1', '1101', b(at(240))], ['P0.0 and P0.3', '0110', b(at(400))]], note: `IODIR0 = ${hex(r.gpio.dir)}, PINSEL0 = ${hex(r.gpio.pinsel0)}` }] }; }
const wave = (files, top, end, sig) => { const r = runGhdl(files.map((f) => root(`engines/vhdl/hdl/${f}.vhd`)), top, '10us'); if (!r.ok || !r.vcd) throw new Error(r.log); const pass = /(\w+_TB_PASS)/.exec(r.log)[1];
  const s = vcdToSamples(r.vcd, 'web', (v) => v.scope === top && sig.includes(v.name)); const w = {}; for (const n of sig) w[n] = s.filter((x) => x.channelId === `hdl.${top}.${n}` || x.channelId.startsWith(`hdl.${top}.${n}`)).filter((x) => x.quality === 'valid' && Number(x.timeNs) <= end).map((x) => [Number(x.timeNs), x.value]); return { signals: w, end, pass, version: r.version }; };
out[10] = { wave: wave(['traffic', 'traffic_tb'], 'traffic_tb', 160, ['clk', 'rst', 'sensor', 'lights']) };
out[12].wave = wave(['counter4', 'counter4_tb'], 'counter4_tb', 200, ['clk', 'rst', 'q', 'flag']);
writeFileSync(new URL('./captured.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
for (const [k, v] of Object.entries(out)) { console.log(`\n== ${k}`); for (const r of v.run ?? []) console.log(`# ${r.what}\n${r.lines.join('\n')}`); for (const t of v.tables ?? []) console.log(t.title, JSON.stringify(t.rows), t.note ?? ''); if (v.wave) console.log(JSON.stringify(v.wave)); if (v.mqtt) console.log(JSON.stringify(v.mqtt)); }
