// The simulation runs in this Web Worker: the circuit solver, every board's program (AVR emulator, WebAssembly module or interpreter) and the
// virtual clock. A student program that never returns (while(true){}) can therefore not freeze the app: the UI terminates the worker (Stop, or
// automatically when no frame arrives for a few seconds). Student code only ever runs inside this sandbox. Created by AarushLohit.
import { Simulation } from '../../../packages/sim/sim.ts';
import type { Circuit } from '../../../packages/circuit/index.ts';
import type { Controls } from '../../../packages/sim/world.ts';
import { parsePlotLine, PlotLines } from '../../../packages/sim/plotter.ts';

type Start = { t: 'start'; circuit: Circuit; sketch: string; extra: Record<string, string>; flash: Record<string, Map<string, unknown>>; hex?: Record<string, string>; wasm?: Record<string, WebAssembly.Module>; controls: ControlsMsg; speed: number };
export type ControlsMsg = { pressed: string[]; values: Record<string, number>; net?: { wifi: boolean; broker: boolean } };
export type ToWorker = Start | { t: 'controls'; controls: ControlsMsg } | { t: 'circuit'; circuit: Circuit } | { t: 'serialIn'; text: string } | { t: 'mqttInject'; topic: string; payload: string }
  | { t: 'pause' } | { t: 'resume' } | { t: 'speed'; v: number } | { t: 'clearSerial' } | { t: 'eraseFlash' } | { t: 'stop' };
export type Frame = { t: 'frame'; timeUs: number; serial: string; mqtt: Simulation['mqttLog']; mqttTotal: number; trace: Simulation['trace']; drives: string[]; parts: Record<string, unknown>; warnings: string[]; v: [string, number][]; error: { message: string; line: number } | null; flash?: Record<string, Map<string, unknown>>; /** the program has called the Wi-Fi/MQTT libraries */ usedNet: boolean; /** numbers parsed from new Serial lines (Serial Plotter): virtual time + labelled values */ plot: { tUs: number; labels: (string | null)[]; values: number[] }[] };
export type FromWorker = Frame | { t: 'startError'; message: string; line: number } | { t: 'stopped'; flash: Record<string, Map<string, unknown>> };

const lines = new PlotLines(); let plotSent = 0; let frameStartUs = 0;
let sim: Simulation | null = null; let flash: Record<string, Map<string, unknown>> = {}; let timer: ReturnType<typeof setInterval> | null = null; let speed = 1; let paused = false; let last = 0; let sentMqtt = 0; let frames = 0;
const post = (m: FromWorker) => (postMessage as (m: unknown) => void)(m);
const apply = (c: ControlsMsg) => { if (!sim) return; const ctl: Controls = sim.controls; ctl.pressed = new Set(c.pressed); ctl.values = { ...c.values }; if (c.net) ctl.net = c.net; sim.invalidate(); };
/** New complete Serial lines since the last frame, spread evenly over the virtual time of this frame. */
function plotPoints(): Frame['plot'] {
  if (!sim) return []; const delta = sim.serialTotal - plotSent; plotSent = sim.serialTotal; if (delta <= 0) return [];
  const txt = delta <= sim.serial.length ? sim.serial.slice(sim.serial.length - delta) : sim.serial; const done = lines.feed(txt); const pts = done.map(parsePlotLine).filter((p) => p !== null);
  const t1 = sim.timeUs, t0 = frameStartUs; frameStartUs = t1; return pts.map((p, i) => ({ tUs: t0 + ((i + 1) / pts.length) * Math.max(1, t1 - t0), labels: p.labels, values: p.values }));
}
function frame(withFlash = false) {
  if (!sim) return; const sol = sim.solution(); const mqtt = sim.mqttLog.length < sentMqtt ? sim.mqttLog.slice() : sim.mqttLog.slice(sentMqtt); sentMqtt = sim.mqttLog.length;
  post({ t: 'frame', timeUs: sim.timeUs, serial: sim.serial, mqtt, mqttTotal: sim.mqttLog.length, trace: sim.trace.splice(0), drives: Object.entries(sim.drives).filter(([, d]) => d.mode !== 'unset').map(([k]) => k), parts: sol.parts as Record<string, unknown>, warnings: sol.warnings, v: [...sol.v],
    error: sim.error ? { message: sim.error.message, line: sim.error.line } : null, flash: withFlash ? flash : undefined, usedNet: sim.usedNet, plot: plotPoints() });
}
function tick() {
  if (!sim || paused) return; const now = performance.now(); const dt = Math.min(100, now - last); last = now;
  sim.advance(sim.timeUs + dt * 1000 * speed); frames++; frame(frames % 10 === 0);
  if (sim.error && timer) { clearInterval(timer); timer = null; }
}
onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  switch (m.t) {
    case 'start':
      try {
        flash = m.flash; speed = m.speed; paused = false; sentMqtt = 0; frames = 0; plotSent = 0; frameStartUs = 0; sim = new Simulation(m.circuit, m.sketch, { extra: m.extra, flash, hex: m.hex, wasm: m.wasm }); apply(m.controls); sim.advance(0); last = performance.now(); frame(true);
        timer = setInterval(tick, 40);
      } catch (err) { const se = err as { message?: string; line?: number }; post({ t: 'startError', message: String(se.message ?? err), line: se.line ?? 0 }); }
      break;
    case 'controls': apply(m.controls); if (paused) frame(); break;
    case 'circuit': sim?.setCircuit(m.circuit); if (paused) frame(); break;
    case 'serialIn': sim?.serialIn(m.text); break;
    case 'mqttInject': sim?.mqttInject(m.topic, m.payload); if (paused) frame(); break;
    case 'pause': paused = true; break;
    case 'resume': paused = false; last = performance.now(); break;
    case 'speed': speed = m.v; break;
    case 'clearSerial': if (sim) sim.serial = ''; break;
    case 'eraseFlash': for (const k of Object.keys(flash)) delete flash[k]; break;
    case 'stop': if (timer) clearInterval(timer); timer = null; post({ t: 'stopped', flash }); sim = null; break;
  }
};
