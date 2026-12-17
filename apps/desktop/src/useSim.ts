// React glue: runs a Simulation (sketch + wired circuit) in real time and publishes frames for the canvas, serial monitor and graphs.
// All data is simulated (source: behavioral). Created by AarushLohit.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { History } from '../../../packages/circuit/history.ts';
import type { Circuit } from '../../../packages/circuit/index.ts';
import { Simulation, type MqttEvent } from '../../../packages/sim/sim.ts';
import type { Controls } from '../../../packages/sim/world.ts';
import { SketchError } from '../../../packages/sim/arduino.ts';
import { call } from './host.ts';
import { TelemetryRun } from './telemetry.ts';
import type { SimView } from './CircuitView.tsx';

export type SimStatus = 'idle' | 'running' | 'paused' | 'error';
type AvrBuild = { ok: boolean; hex: string; diagnostics: { line: number; column: number; severity: string; message: string }[]; raw: string; toolchain: string };
export type Engine = 'interpreter' | 'avr-gcc';
/** `real`: compile the primary UNO sketch with the real avr-gcc (host command) and run the firmware on the AVR emulator. */
export function useSketchSim(history: History<Circuit>, rev: number, sketch: string, extra: Record<string, string> = {}, real = false) {
  const sim = useRef<Simulation | null>(null);
  const controls = useRef<Controls>({ pressed: new Set(), values: {}, net: { wifi: true, broker: true } }).current;
  /** Simulated flash (Preferences) per MCU: survives Stop/Start like a power cycle; lost when the app closes or on Erase flash. Never written to disk. */
  const flash = useRef<Record<string, Map<string, unknown>>>({}).current;
  const [mqtt, setMqtt] = useState<MqttEvent[]>([]); const [net, setNetState] = useState({ wifi: true, broker: true });
  const [status, setStatus] = useState<SimStatus>('idle');
  const [error, setError] = useState<{ message: string; line: number } | null>(null);
  const [view, setView] = useState<SimView | null>(null);
  const [serial, setSerial] = useState(''); const [timeS, setTimeS] = useState(0);
  const [run, setRun] = useState<TelemetryRun | null>(null); const [channels, setChannels] = useState<string[]>([]);
  const [speed, setSpeed] = useState(1);
  const [building, setBuilding] = useState(false); const [engine, setEngine] = useState<Engine | null>(null); const [notes, setNotes] = useState<string[]>([]);
  const seq = useRef(0); const last = useRef(0); const runId = useRef(0); const statusRef = useRef<SimStatus>('idle'); statusRef.current = status; const speedRef = useRef(1); speedRef.current = speed;

  const publish = useCallback((s: Simulation) => {
    const sol = s.solution(); setView({ parts: sol.parts, warnings: sol.warnings, running: statusRef.current === 'running', volts: sol.v }); setSerial(s.serial); setTimeS(s.timeUs / 1e6); setMqtt((m) => (s.mqttLog.length === m.length && s.mqttLog[s.mqttLog.length - 1] === m[m.length - 1] ? m : s.mqttLog.slice(-80)));
  }, []);
  const fail = useCallback((e: unknown) => { const se = e instanceof SketchError ? e : new SketchError(String((e as Error)?.message ?? e), 0); setError({ message: se.message, line: se.line }); setStatus('error'); }, []);

  const setSim_error = (se: SketchError) => { setError({ message: se.message, line: se.line }); setStatus('error'); };
  const start = useCallback(() => {
    if (statusRef.current === 'paused' && sim.current) { last.current = performance.now(); setStatus('running'); return; }
    const launch = (hex?: string, primary?: string) => {
      try {
        const s = new Simulation(history.state, sketch, { extra, flash, hex: hex && primary ? { [primary]: hex } : undefined }); s.controls = controls; sim.current = s; setError(null); setEngine(hex ? 'avr-gcc' : 'interpreter');
        runId.current += 1; const r = new TelemetryRun(`sketch${runId.current}`, 'behavioral'); setRun(r); setChannels([]); seq.current = 0; last.current = performance.now(); setSerial(''); setTimeS(0);
        setStatus('running'); s.advance(0); publish(s);
      } catch (e) { sim.current = null; setView(null); fail(e); }
    };
    const pm = history.state.components.find((c) => (c.externalType === 'wokwi-arduino-uno' || c.externalType === 'wokwi-esp32-devkit-v1') && !Object.hasOwn(extra, c.id));
    const primary = pm?.externalType === 'wokwi-arduino-uno' ? pm.id : undefined; // the board whose sketch is in the editor
    if (real && primary) {
      setBuilding(true); setNotes([]); setError(null);
      call<AvrBuild>('avr_compile', { source: sketch }).then((b) => {
        setBuilding(false);
        if (!b.ok) { const errs = b.diagnostics.filter((d) => d.severity === 'error'); const e0 = errs[0]; setNotes(errs.slice(1, 6).map((d) => `line ${d.line}: ${d.message}`)); setSim_error(e0 ? new SketchError(e0.message, e0.line) : new SketchError(b.raw || 'compile failed', 0)); return; }
        setNotes(b.diagnostics.map((d) => `line ${d.line}: warning: ${d.message}`).slice(0, 6)); launch(b.hex, primary);
      }).catch((e) => { setBuilding(false); fail(e); });
      return;
    }
    setEngine('interpreter'); setNotes([]); launch();
  }, [history, sketch, extra, flash, controls, publish, fail, real]); // eslint-disable-line react-hooks/exhaustive-deps
  const pause = useCallback(() => setStatus('paused'), []);
  const stop = useCallback(() => { sim.current = null; setEngine(null); setBuilding(false); setStatus('idle'); setView(null); setError(null); setSerial(''); setTimeS(0); }, []);

  // live rewiring while running: the netlist is re-solved against the current pin drives
  useEffect(() => { if (sim.current) { sim.current.setCircuit(history.state); publish(sim.current); } }, [rev]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (status !== 'running') return;
    const timer = setInterval(() => {
      const s = sim.current; if (!s) return; const now = performance.now(); const dt = Math.min(100, now - last.current); last.current = now;
      s.advance(s.timeUs + dt * 1000 * speedRef.current);
      if (s.error) { fail(s.error); publish(s); return; }
      // telemetry: exact pin edges, then one frame sample per driven pin (kept monotonic per channel)
      const rn = run; const names = new Set<string>();
      if (rn) {
        const sol = s.solution(); const tEnd = Math.max(s.timeUs, ...s.trace.map((x) => x.tUs)); const out = [] as import('../../../packages/protocol/index.ts').Sample[];
        const mk = (ch: string, tUs: number, v: number) => out.push({ runId: rn.runId, channelId: ch, seq: ++seq.current, timeNs: String(Math.round(tUs * 1000)), clock: 'simulation', value: v, unit: 'V', source: 'behavioral', quality: 'valid' });
        for (const ev of s.trace.splice(0)) { const ch = `gpio.${ev.channel.split(':')[1]}`; names.add(ch); mk(ch, ev.tUs, ev.volts); }
        for (const [k, d] of Object.entries(s.drives)) if (d.mode !== 'unset') { const ch = `gpio.${k.split(':')[1]}`; names.add(ch); mk(ch, tEnd, sol.v.get(k) ?? 0); }
        out.sort((a, b) => Number(BigInt(a.timeNs) - BigInt(b.timeNs)));
        rn.ingest(out, (id) => id.replace('gpio.', 'GPIO ')); setChannels([...rn.channels.keys()]);
      }
      publish(s);
    }, 40);
    return () => clearInterval(timer);
  }, [status, run, publish, fail]);

  const press = useCallback((id: string, down: boolean) => { if (down) controls.pressed.add(id); else controls.pressed.delete(id); sim.current?.invalidate(); if (sim.current) publish(sim.current); else setView((v) => (v ? { ...v } : v)); setTick((t) => t + 1); }, [controls, publish]);
  const setValue = useCallback((id: string, v: number) => { controls.values[id] = v; sim.current?.invalidate(); if (sim.current) publish(sim.current); setTick((t) => t + 1); }, [controls, publish]);
  const [, setTick] = useState(0);
  const serialIn = useCallback((text: string) => { sim.current?.serialIn(text); }, []);
  const setNet = useCallback((n: Partial<{ wifi: boolean; broker: boolean }>) => { controls.net = { ...(controls.net ?? { wifi: true, broker: true }), ...n }; setNetState(controls.net); sim.current?.invalidate(); }, [controls]);
  const mqttInject = useCallback((topic: string, payload: string) => { sim.current?.mqttInject(topic, payload); if (sim.current) publish(sim.current); }, [publish]);
  const eraseFlash = useCallback(() => { for (const k of Object.keys(flash)) delete flash[k]; }, [flash]);
  return { building, engine, notes, mqtt, net, setNet, serialIn, mqttInject, eraseFlash, status, error, view, serial, timeS, run, channels, controls, speed, setSpeed, start, pause, stop, press, setValue, clearSerial: () => { if (sim.current) sim.current.serial = ''; setSerial(''); } };
}
