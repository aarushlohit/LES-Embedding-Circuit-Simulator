// WebAssembly compatibility mode (ESP32): real clang compile of student C++ against the LES Arduino-ESP32 layer, run on the simulator host.
// Skipped (never passed) when the private toolchain is absent. Created by AarushLohit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importWokwi } from '../../circuit/index.ts';
import { Simulation } from '../sim.ts';
import { compileWasm, haveToolchain } from '../../../engines/wasm/index.ts';
import { exampleById } from '../../../apps/desktop/src/examples.ts';

const skip = haveToolchain() ? false : 'WebAssembly toolchain missing (see docs/validation/wasm-api.md)';
const cache = new Map<string, WebAssembly.Module>();
export function mod(src: string): WebAssembly.Module { let m = cache.get(src); if (!m) { const b = compileWasm([{ name: 'sketch.ino', content: src }]); assert.ok(b.ok, `compile failed: ${b.raw.slice(0, 800)}`); m = new WebAssembly.Module(b.wasm!); cache.set(src, m); } return m; }
export function circuitOf(id: string, mutate?: (c: any) => void) { const ex = exampleById(id); const j = JSON.parse(JSON.stringify(ex.circuit)); mutate?.(j); const r = importWokwi(JSON.stringify(j)); assert.ok(r.ok, JSON.stringify(r.ok ? [] : r.diagnostics)); return r.circuit; }
export const esp = (c: ReturnType<typeof circuitOf>) => c.components.find((x) => x.externalType === 'wokwi-esp32-devkit-v1')!.id;
export const run = (sim: Simulation, toUs: number, step = 40_000) => { for (let t = Math.floor(sim.timeUs / step) * step + step; t < toUs; t += step) sim.advance(t); sim.advance(toUs); };
export function wasmSim(src: string, circuit = circuitOf('esp32'), flash?: Record<string, Map<string, unknown>>) { return new Simulation(circuit, src, { wasm: { [esp(circuit)]: mod(src) }, flash }); }

test('first wasm sketch: struct + class + template + printf run on the ESP32 board, reading the wired pot and driving the wired LED', { skip }, () => {
  const src = `template<typename T> T biggest(T a,T b){ return a>b?a:b; }
struct Reading { int pin; float volts; };
class Led { public: Led(int p):pin(p){ pinMode(pin,OUTPUT);} void set(bool on){ digitalWrite(pin,on);} int pin; };
Led led(2); Reading r={34,0}; int counter=0;
void setup(){ Serial.begin(115200); }
void loop(){ r.volts = analogRead(r.pin)*3.3f/4095.0f; led.set(r.volts>1.0f); Serial.printf("v=%.2f c=%d\\n", r.volts, biggest(counter++,3)); delay(500); }`;
  const c = circuitOf('esp32'); const sim = wasmSim(src, c); run(sim, 2_300_000);
  assert.equal(sim.error, null, sim.error?.message);
  const lines = sim.serial.split(/\r?\n/).filter(Boolean); console.log(JSON.stringify(lines));
  assert.ok(lines.length >= 4 && /^v=\d\.\d\d c=3$/.test(lines[0]) && lines[3] === lines[3].replace(/c=\d+/, 'c=3'), JSON.stringify(lines));
});

// Parity: every ESP32 lab example runs on the interpreter AND as compiled C++ (WebAssembly mode); the circuit must see the same thing.
for (const id of ['esp32', 'lab1', 'lab2', 'lab3', 'lab4', 'lab4b', 'lab5', 'lab6', 'lab12', 'lab13', 'lab14', 'lab15']) {
  test(`parity (${id}): interpreter and compiled WebAssembly drive the circuit the same way`, { skip }, () => {
    const ex = exampleById(id); const c = circuitOf(id); const mcu = esp(c);
    const a = new Simulation(c, ex.sketch, { extra: ex.sketches });
    const b = new Simulation(c, ex.sketch, { extra: ex.sketches, wasm: { [mcu]: mod(ex.sketch) } });
    const btn = c.components.find((x) => x.externalType === 'wokwi-pushbutton')?.id; const pot = c.components.find((x) => x.externalType === 'wokwi-potentiometer')?.id;
    const diffs: string[] = [];
    for (const t of [0.4, 1.0, 1.6, 2.4, 3.1, 4.0, 5.2]) {
      if (btn && t > 1.2 && t < 3.5) { a.setPressed(btn, true); b.setPressed(btn, true); } else if (btn) { a.setPressed(btn, false); b.setPressed(btn, false); }
      if (pot && t > 2.0) { a.setValue(pot, 900); b.setValue(pot, 900); }
      run(a, t * 1e6); run(b, t * 1e6); assert.equal(b.error, null, `${id}@${t}: ${b.error?.message}`);
      const va = a.solution().v, vb = b.solution().v;
      for (const k of Object.keys(a.drives)) { if (!k.startsWith(mcu)) continue; const x = va.get(k) ?? 0, y = vb.get(k) ?? 0; if (Math.abs(x - y) > 0.4) diffs.push(`t=${t} ${k}: interp ${x.toFixed(2)} vs wasm ${y.toFixed(2)}`); }
    }
    const norm = (s: string) => s.replace(/\r/g, '').replace(/Latency: \d+ us/g, 'Latency: N us').split('\n').filter(Boolean).slice(0, 6).join('|');
    // same text structure, numbers within 3 % (or 0.02): sampling phase of a time-varying input legitimately differs by microseconds between engines
    const nums = (t: string) => (t.match(/-?\d+\.?\d*/g) ?? []).map(Number), shape = (t: string) => t.replace(/-?\d+\.?\d*/g, '#');
    const sa = norm(a.serial), sb = norm(b.serial); assert.equal(shape(sb), shape(sa), `${id} serial text`);
    nums(sa).forEach((x, i) => { const y = nums(sb)[i]; assert.ok(Math.abs(x - y) <= Math.max(0.02, Math.abs(x) * 0.03), `${id} serial number ${i}: interpreter ${x} vs wasm ${y}`); }); assert.deepEqual(diffs, [], `${id} pin voltages`);
  });
}

// IV-12: compiled (WebAssembly) Exp 2 must also stamp the ISR with the external edge time, in several loop phases.
test('IV-12 Exp 2 compiled: printed latency equals edge -> alarm output measured on the circuit trace', { skip }, () => {
  const ex = exampleById('lab2');
  for (const pressAtUs of [1_050_000, 1_250_000, 1_900_000]) {
    const c = circuitOf('lab2'); const sim = new Simulation(c, ex.sketch, { wasm: { [esp(c)]: mod(ex.sketch) } });
    run(sim, pressAtUs); sim.setPressed(c.components.find((x) => x.externalType === 'wokwi-pushbutton')!.id, true);
    run(sim, pressAtUs + 40_000); sim.setPressed(c.components.find((x) => x.externalType === 'wokwi-pushbutton')!.id, false); run(sim, pressAtUs + 2_500_000);
    assert.equal(sim.error, null, sim.error?.message);
    const alarm = sim.trace.filter((e) => /:(D18|18)$/.test(e.channel) && e.volts > 1).map((e) => e.tUs).find((t) => t >= pressAtUs)!;
    const printed = Number(/Latency: (\d+) us/.exec(sim.serial)?.[1]);
    assert.ok(Math.abs(printed - (alarm - pressAtUs)) <= 1_000, `press ${pressAtUs}: printed ${printed}, edge->alarm ${alarm - pressAtUs}`);
  }
});
