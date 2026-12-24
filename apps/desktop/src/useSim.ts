// React glue: runs a Simulation (sketch + wired circuit) in real time and publishes frames for the canvas, serial monitor and graphs.
// All data is simulated (source: behavioral). Created by AarushLohit.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { History } from '../../../packages/circuit/history.ts';
import type { Circuit } from '../../../packages/circuit/index.ts';
import type { MqttEvent } from '../../../packages/sim/sim.ts';
import type { Frame, FromWorker, ControlsMsg } from './simWorker.ts';
import type { Controls, PartState } from '../../../packages/sim/world.ts';
import { partSamples } from './partInfo.ts';
import type { Sample } from '../../../packages/protocol/index.ts';
import { SketchError } from '../../../packages/sim/arduino.ts';
import { call } from './host.ts';
import { runKey } from './exportGate.ts';
import { BuildGuard, StaleBuild, guarded } from './buildGuard.ts';
import { buildSketchCpp } from '../../../packages/sim/inopre.ts';
import type { ExecMode, ProjectFile } from './projectSrc.ts';
import { TelemetryRun } from './telemetry.ts';
import type { SimView } from './CircuitView.tsx';

export type SimStatus = 'idle' | 'running' | 'paused' | 'error';
type Diag = { file?: string; line: number; column: number; severity: string; message: string };
type AvrBuild = { ok: boolean; hex: string; diagnostics: Diag[]; raw: string; toolchain: string; provisioned?: string[] };
type WasmBuild = { ok: boolean; wasmB64: string; diagnostics: Diag[]; raw: string; toolchain: string; provisioned?: string[] };
export type Engine = 'interpreter' | 'avr-gcc' | 'wasm';
const b64bytes = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
/**
 * Runs a Simulation (the circuit + the board programs) in real time. `mode` says how the primary board's source is executed and is never
 * changed behind the user's back: a failed compile is an error, not a fallback to another engine.
 *  - 'avr'    real avr-gcc (host command) + ATmega328P emulator
 *  - 'wasm'   real clang (host command) + Arduino-ESP32 compatibility layer, run in the WebAssembly sandbox
 *  - 'interp' the built-in interpreter (compatibility subset; single .ino only)
 */
export function useSketchSim(history: History<Circuit>, rev: number, files: ProjectFile[], extra: Record<string, string> = {}, modes: Record<string, ExecMode> = {}, primaryId = '') {
  const sketch = files.find((f) => /\.ino$/i.test(f.name))?.content ?? '';
  const mode: ExecMode = modes[primaryId] ?? 'interp';
  /** The simulation (circuit solver + every board's program) lives in a Web Worker: a runaway student program cannot freeze the UI and Stop always works. */
  const worker = useRef<Worker | null>(null);
  const controls = useRef<Controls>({ pressed: new Set(), values: {}, net: { wifi: true, broker: true } }).current;
  /** Simulated flash (Preferences/EEPROM) per MCU: survives Stop/Start like a power cycle; lost when the app closes or on Erase flash. Never written to disk. */
  const flash = useRef<Record<string, Map<string, unknown>>>({}).current;
  const [mqtt, setMqtt] = useState<MqttEvent[]>([]); const [net, setNetState] = useState({ wifi: true, broker: true });
  const [status, setStatus] = useState<SimStatus>('idle');
  /** Code + circuit of the last run that produced frames without an error (gates "Export record"). */
  const [ranKey, setRanKey] = useState<string | null>(null); const started = useRef<{ files: ProjectFile[]; extra: Record<string, string> } | null>(null);
  useEffect(() => { if (status === 'error') setRanKey(null); }, [status]);
  /** What the last error-free run did, kept after Stop for the record. Replaced by the next run. */
  const lastRun = useRef<{ engine: string; timeS: number; serial: string } | null>(null); const engineRef = useRef('');
  const [error, setError] = useState<{ message: string; line: number; file?: string } | null>(null);
  const [view, setView] = useState<SimView | null>(null);
  const [serial, setSerial] = useState(''); const [timeS, setTimeS] = useState(0);
  const [run, setRun] = useState<TelemetryRun | null>(null); const [channels, setChannels] = useState<string[]>([]);
  const [speed, setSpeed] = useState(1);
  const [partRun, setPartRun] = useState<TelemetryRun | null>(null); const [partChannels, setPartChannels] = useState<string[]>([]); const partRef = useRef<TelemetryRun | null>(null); const partSeq = useRef<Record<string, number>>({});
  const [plotRun, setPlotRun] = useState<TelemetryRun | null>(null); const [plotChannels, setPlotChannels] = useState<string[]>([]); const plotRef = useRef<TelemetryRun | null>(null); const plotSeq = useRef<Record<string, number>>({});
  const [usedNet, setUsedNet] = useState(false); const [usedFlash, setUsedFlash] = useState(false);
  const [building, setBuilding] = useState(false); const [engine, setEngine] = useState<Engine | null>(null); const [notes, setNotes] = useState<string[]>([]);
  const seq = useRef<Record<string, number>>({}); const runId = useRef(0); const runRef = useRef<TelemetryRun | null>(null); const statusRef = useRef<SimStatus>('idle'); statusRef.current = status; const lastFrameAt = useRef(0); const mqttAll = useRef<MqttEvent[]>([]);
  const guard = useRef(new BuildGuard()).current; const circuitRef = useRef<Circuit | null>(null); circuitRef.current = history.state;
  const send = useCallback((m: unknown) => worker.current?.postMessage(m), []);
  const ctl = useCallback((): ControlsMsg => ({ pressed: [...controls.pressed], values: { ...controls.values }, net: controls.net }), [controls]);

  const killWorker = useCallback(() => { if (worker.current) { worker.current.onmessage = null; worker.current.terminate(); worker.current = null; } }, []);
  const onFrame = useCallback((f: Frame) => {
    lastFrameAt.current = performance.now(); const volts = new Map(f.v);
    setView({ parts: f.parts as never, warnings: f.warnings, running: statusRef.current === 'running', volts }); setSerial(f.serial); setTimeS(f.timeUs / 1e6);
    if (f.mqttTotal < mqttAll.current.length) mqttAll.current = []; if (f.mqtt.length) { mqttAll.current = [...mqttAll.current, ...f.mqtt].slice(-500); setMqtt(mqttAll.current); }
    if (f.flash) { for (const [k, v] of Object.entries(f.flash)) flash[k] = v; setUsedFlash(Object.values(flash).some((m) => m.size > 0)); }
    if (f.usedNet) setUsedNet(true);
    const rn = runRef.current;
    if (rn) { // telemetry: exact pin edges, then one frame sample per driven pin (kept monotonic per channel)
      const tEnd = Math.max(f.timeUs, ...f.trace.map((x) => x.tUs)); const out: Sample[] = [];
      const mk = (ch: string, tUs: number, v: number) => out.push({ runId: rn.runId, channelId: ch, seq: (seq.current[ch] = (seq.current[ch] ?? -1) + 1), timeNs: String(Math.round(tUs * 1000)), clock: 'simulation', value: v, unit: 'V', source: 'behavioral', quality: 'valid' });
      for (const ev of f.trace) mk(`gpio.${ev.channel.split(':')[1]}`, ev.tUs, ev.volts);
      for (const k of f.drives) mk(`gpio.${k.split(':')[1]}`, tEnd, volts.get(k) ?? 0);
      out.sort((a, b) => Number(BigInt(a.timeNs) - BigInt(b.timeNs)));
      rn.ingest(out, (id) => id.replace('gpio.', 'GPIO ')); setChannels([...rn.channels.keys()]);
    }
    const qr = partRef.current;
    if (qr && circuitRef.current) { // per-part measurements (LED, motor, servo, sensors...): manual overrides use their own "(manual)" channels
      const out: Sample[] = []; const names: Record<string, [string, string]> = {};
      for (const c of circuitRef.current.components) for (const x of partSamples(c, (f.parts as Record<string, PartState>)[c.id])) { names[x.channel] = [x.label, x.unit]; out.push({ runId: qr.runId, channelId: x.channel, seq: (partSeq.current[x.channel] = (partSeq.current[x.channel] ?? -1) + 1), timeNs: String(Math.round(f.timeUs * 1000)), clock: 'simulation', value: x.value, unit: x.unit, source: 'behavioral', quality: 'valid' }); }
      if (out.length) { qr.ingest(out, (id) => names[id]?.[0] ?? id); setPartChannels([...qr.channels.keys()]); }
    }
    const pr = plotRef.current;
    if (pr && f.plot.length) { // Serial Plotter: numbers from Serial lines, on the virtual clock
      const out: Sample[] = []; const names: string[] = [];
      for (const pt of f.plot) pt.values.forEach((v, i) => { const lab = pt.labels[i] ?? `series ${i + 1}`; const id = `plot.${i}`; names[i] = lab; out.push({ runId: pr.runId, channelId: id, seq: (plotSeq.current[id] = (plotSeq.current[id] ?? -1) + 1), timeNs: String(Math.round(pt.tUs * 1000)), clock: 'simulation', value: v, unit: 'value', source: 'behavioral', quality: 'valid' }); });
      out.sort((a, b) => Number(BigInt(a.timeNs) - BigInt(b.timeNs))); pr.ingest(out, (id) => names[Number(id.split('.')[1])] ?? id); setPlotChannels([...pr.channels.keys()]);
    }
    if (f.error) { setError({ message: f.error.message, line: f.error.line }); setStatus('error'); }
    else if (started.current && circuitRef.current) { lastRun.current = { engine: engineRef.current, timeS: f.timeUs / 1e6, serial: f.serial }; setRanKey(runKey(started.current.files, started.current.extra, circuitRef.current)); }
  }, [flash]);

  const fail = useCallback((e: unknown) => { const se = e instanceof SketchError ? e : new SketchError(String((e as Error)?.message ?? e), 0); setError({ message: se.message, line: se.line }); setStatus('error'); }, []);
  const compileError = (d: Diag | undefined, rest: Diag[], raw: string) => {
    setNotes(rest.slice(0, 6).map((x) => `${x.file ?? 'sketch.ino'}:${x.line}: ${x.message}`));
    setError({ message: d ? d.message : raw || 'compile failed', line: d?.line ?? 0, file: d?.file }); setStatus('error');
  };
  const start = useCallback(() => {
    if (statusRef.current === 'paused' && worker.current) { send({ t: 'resume' }); setStatus('running'); return; }
    const launch = (eng: Engine, hex: Record<string, string> = {}, wasm: Record<string, WebAssembly.Module> = {}) => {
      killWorker(); setError(null); setRanKey(null); started.current = { files, extra };
      try {
        const w = new Worker(new URL('./simWorker.ts', import.meta.url), { type: 'module' }); worker.current = w; mqttAll.current = []; setMqtt([]);
        w.onmessage = (e: MessageEvent<FromWorker>) => {
          const m = e.data;
          if (m.t === 'frame') onFrame(m);
          else if (m.t === 'startError') { killWorker(); setView(null); setError({ message: m.message, line: m.line }); setStatus('error'); }
          else if (m.t === 'stopped') { for (const [k, v] of Object.entries(m.flash)) flash[k] = v; }
        };
        w.onerror = (e) => { killWorker(); setView(null); setError({ message: `simulation worker failed: ${e.message}`, line: 0 }); setStatus('error'); };
        engineRef.current = eng; lastRun.current = null; setEngine(eng); runId.current += 1; const r = new TelemetryRun(`sketch${runId.current}`, 'behavioral'); runRef.current = r; setRun(r); setChannels([]); seq.current = {}; const qr0 = new TelemetryRun(`parts${runId.current}`, 'behavioral'); partRef.current = qr0; partSeq.current = {}; setPartRun(qr0); setPartChannels([]); const pr = new TelemetryRun(`serial${runId.current}`, 'behavioral'); plotRef.current = pr; setPlotRun(pr); setPlotChannels([]); plotSeq.current = {}; setUsedNet(false); lastFrameAt.current = performance.now(); setSerial(''); setTimeS(0);
        setStatus('running');
        w.postMessage({ t: 'start', circuit: history.state, sketch, extra, flash, hex: Object.keys(hex).length ? hex : undefined, wasm: Object.keys(wasm).length ? wasm : undefined, controls: ctl(), speed });
      } catch (e) { killWorker(); setView(null); fail(e); }
    };
    // every board with a compiled mode is built first (sequentially); the interpreter runs the rest. A failed build is an error: nothing falls back to another engine.
    const ids = [primaryId, ...Object.keys(extra)].filter((id, i, a) => id && a.indexOf(id) === i && history.state.components.some((c) => c.id === id));
    const bfiles = (id: string): ProjectFile[] => (id === primaryId ? files : [{ name: 'sketch.ino', content: extra[id] ?? '' }]);
    const jobs = ids.filter((id) => modes[id] === 'avr' || modes[id] === 'wasm'); setNotes([]); setError(null);
    const primaryEngine: Engine = mode === 'avr' ? 'avr-gcc' : mode === 'wasm' ? 'wasm' : 'interpreter';
    if (modes[primaryId] === 'interp' && (files.some((f) => !/\.ino$/i.test(f.name)) || files.filter((f) => /\.ino$/i.test(f.name)).length > 1)) { fail(new SketchError('The interpreter runs a single .ino file only. Use the compiled execution mode for projects with .cpp/.h files or several .ino tabs.', 0)); return; }
    if (!jobs.length) { launch(primaryEngine); return; }
    setBuilding(true); const token = guard.begin();
    (async () => {
      const hex: Record<string, string> = {}; const wasm: Record<string, WebAssembly.Module> = {}; const warn: string[] = [];
      for (const id of jobs) {
        const tag = id === primaryId ? '' : `[${id}] `;
        if (modes[id] === 'avr') {
          const b = await guarded(guard, token, call<AvrBuild>('avr_compile', { files: bfiles(id) }));
          if (!b.ok) { const errs = b.diagnostics.filter((d) => d.severity === 'error'); setBuilding(false); compileError(errs[0] && tag ? { ...errs[0], message: `${tag}${errs[0].message}`, file: undefined } : errs[0], errs.slice(1), b.raw); return; }
          if (b.provisioned?.length) warn.push(...b.provisioned.map((n) => `${tag}installed approved library “${n}” (one-time download from the Arduino library index; offline afterwards)`));
          hex[id] = b.hex; warn.push(...b.diagnostics.map((d) => `${tag}${d.file ?? 'sketch.ino'}:${d.line}: warning: ${d.message}`));
        } else {
          const fl = bfiles(id); const inos = fl.filter((f) => /\.ino$/i.test(f.name)); const wfiles = [{ name: 'sketch.ino.cpp', content: buildSketchCpp(inos) }, ...fl.filter((f) => !/\.ino$/i.test(f.name))];
          const b = await guarded(guard, token, call<WasmBuild>('wasm_compile', { files: wfiles }));
          if (!b.ok) { const errs = b.diagnostics.filter((d) => d.severity === 'error'); setBuilding(false); compileError(errs[0] && tag ? { ...errs[0], message: `${tag}${errs[0].message}`, file: undefined } : errs[0], errs.slice(1), b.raw); return; }
          if (b.provisioned?.length) warn.push(...b.provisioned.map((n) => `${tag}installed approved library “${n}” (one-time download from the Arduino library index; offline afterwards)`));
          wasm[id] = await guarded(guard, token, WebAssembly.compile(b64bytes(b.wasmB64))); warn.push(...b.diagnostics.map((d) => `${tag}${d.file}:${d.line}: warning: ${d.message}`));
        }
      }
      if (!guard.isCurrent(token)) return;
      setBuilding(false); setNotes(warn.slice(0, 6)); launch(primaryEngine, hex, wasm);
    })().catch((e) => { if (e instanceof StaleBuild || !guard.isCurrent(token)) return; setBuilding(false); fail(e); });
  }, [history, sketch, files, extra, flash, controls, fail, mode, modes, primaryId, speed, send, killWorker, onFrame, ctl]); // eslint-disable-line react-hooks/exhaustive-deps
  const pause = useCallback(() => { send({ t: 'pause' }); setStatus('paused'); }, [send]);
  const stop = useCallback(() => {
    guard.cancel(); // a build still in flight is now stale: its result will be discarded
    const w = worker.current; if (w) { w.postMessage({ t: 'stop' }); setTimeout(() => { if (worker.current === w) killWorker(); }, 400); } // the worker returns the flash image; a hung one is terminated
    setEngine(null); setBuilding(false); setStatus('idle'); setView(null); setError(null); setSerial(''); setTimeS(0);
  }, [killWorker, guard]);
  useEffect(() => () => { guard.cancel(); killWorker(); }, [killWorker, guard]);
  useEffect(() => { send({ t: 'speed', v: speed }); }, [speed, send]);

  // live rewiring while running: the netlist is re-solved against the current pin drives
  useEffect(() => { send({ t: 'circuit', circuit: history.state }); }, [rev]); // eslint-disable-line react-hooks/exhaustive-deps
  // watchdog: a program that never yields (while(true){}) stops the frames; the worker is terminated so the app stays responsive
  useEffect(() => {
    if (status !== 'running') return;
    const t = setInterval(() => {
      if (performance.now() - lastFrameAt.current > 4000) { killWorker(); setView(null); setError({ message: 'The program stopped responding (an infinite loop without delay() or yield()?). The simulation was stopped; the app is unaffected.', line: 0 }); setStatus('error'); }
    }, 1000);
    return () => clearInterval(t);
  }, [status, killWorker]);

  const [, setTick] = useState(0);
  const press = useCallback((id: string, down: boolean) => { if (down) controls.pressed.add(id); else controls.pressed.delete(id); send({ t: 'controls', controls: ctl() }); setTick((t) => t + 1); }, [controls, send, ctl]);
  const setValue = useCallback((id: string, v: number) => { controls.values[id] = v; send({ t: 'controls', controls: ctl() }); setTick((t) => t + 1); }, [controls, send, ctl]);
  const serialIn = useCallback((text: string) => { send({ t: 'serialIn', text }); }, [send]);
  const setNet = useCallback((n: Partial<{ wifi: boolean; broker: boolean }>) => { controls.net = { ...(controls.net ?? { wifi: true, broker: true }), ...n }; setNetState(controls.net); send({ t: 'controls', controls: ctl() }); }, [controls, send, ctl]);
  const mqttInject = useCallback((topic: string, payload: string) => { send({ t: 'mqttInject', topic, payload }); }, [send]);
  const eraseFlash = useCallback(() => { for (const k of Object.keys(flash)) delete flash[k]; setUsedFlash(false); send({ t: 'eraseFlash' }); }, [flash, send]);
  /** A run belongs to the practicum it happened in: called when another one is started. */
  const forgetRun = useCallback(() => { started.current = null; lastRun.current = null; setRanKey(null); }, []);
  return { ranKey, lastRun, forgetRun, partRun, partChannels, usedNet, usedFlash, plotRun, plotChannels, building, engine, notes, mqtt, net, setNet, serialIn, mqttInject, eraseFlash, status, error, view, serial, timeS, run, channels, controls, speed, setSpeed, start, pause, stop, press, setValue, clearSerial: () => { send({ t: 'clearSerial' }); setSerial(''); } };
}
