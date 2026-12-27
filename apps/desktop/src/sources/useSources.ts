// Telemetry sources for Graph Studio. Each produces a TelemetryRun from a REAL engine; none fabricate data.
import { useCallback, useEffect, useRef, useState } from 'react';
import { TelemetryRun } from '../telemetry.ts';
import { call, Channel } from '../host.ts';
import type { Sample } from '../../../../packages/protocol/index.ts';
import { spiceTableToSamples } from './spiceTable.ts';
import { CHANNEL_LABELS } from './channels.ts';
import { VibrationSim, DEFAULT_CONFIG, WINDOW_MS, type VibConfig } from './vibration.ts';
import { parseVcd, vcdToTelemetry } from '../../../../engines/vhdl/vcd.ts';
import blinkHex from '../../../../firmware/reference/avr-blink/build/blink.hex?raw';
import blinkBuild from '../../../../firmware/reference/avr-blink/build/blink.manifest.json';
/** The compiler that really built the bundled firmware, as recorded by tools/build-reference-firmware.mjs. */
export const BLINK_TOOLCHAIN: string = blinkBuild.toolchain;

export type RunState = 'idle' | 'running' | 'paused' | 'completed' | 'failed';
const nextId = (() => { let n = 0; return (p: string) => `${p}-${Date.now().toString(36)}-${++n}`; })();
const label = (id: string) => CHANNEL_LABELS[id] ?? (id.startsWith('hdl.') ? id.split('.').pop()! : id.replace(/^spice\./, ''));

export function useAvr() {
  const [run, setRun] = useState<TelemetryRun | null>(null); const [state, setState] = useState<RunState>('idle'); const [simNs, setSimNs] = useState('0');
  const w = useRef<Worker | null>(null);
  const reset = useCallback(() => {
    w.current?.terminate(); const r = new TelemetryRun(nextId('avr'), `avr8js 0.21.1 · ATmega328P @ 16 MHz · reference blink (${BLINK_TOOLCHAIN})`);
    const worker = new Worker(new URL('./avrWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { if (e.data.type === 'batch') { r.ingest(e.data.samples as Sample[], label); setSimNs(e.data.simNs); } else if (e.data.type === 'error') { console.error('AVR load failed:', e.data.message); setState('failed'); } };
    worker.onerror = () => setState('failed');
    worker.postMessage({ type: 'load', hex: blinkHex, runId: r.runId }); w.current = worker; setRun(r); setState('paused'); setSimNs('0'); return worker;
  }, []);
  return {
    run, state, simNs,
    start: (speed: number) => { const wk = w.current ?? reset(); wk.postMessage({ type: 'start', speed }); setState('running'); },
    pause: () => { w.current?.postMessage({ type: 'pause' }); setState('paused'); },
    step: (seconds: number) => { (w.current ?? reset()).postMessage({ type: 'step', seconds }); setState('paused'); },
    speed: (s: number) => w.current?.postMessage({ type: 'speed', speed: s }),
    stop: () => { w.current?.terminate(); w.current = null; setState(run ? 'completed' : 'idle'); },
    reset: () => { reset(); },
  };
}

export type MotorInputs = { supplyV: number; duty: number; /** pump k in µN·m·s²/rad² */ pumpK: number; speed: number };
export type Ack = { id: string; requested: number; applied: number | null; effectiveTimeNs: string | null; rejected: string | null };
export function useMotor() {
  const [run, setRun] = useState<TelemetryRun | null>(null); const [state, setState] = useState<RunState>('idle'); const [acks, setAcks] = useState<Ack[]>([]); const [err, setErr] = useState('');
  return {
    run, state, acks, err,
    start: async (inp: MotorInputs) => {
      setErr('');
      try {
        const ch = new Channel<Sample[]>(); let r: TelemetryRun | null = null; const pending: Sample[][] = [];
        ch.onmessage = (b) => { if (r) r.ingest(b, label); else pending.push(b); };
        const id = await call<string>('motor_start', { inputs: inp, onBatch: ch });
        r = new TelemetryRun(id, 'les-motor dc-motor-rk4/0.2.0 · RK4 dt=10 µs, event-located stick/slip · centrifugal-pump load · averaged PWM (approximation) · uncalibrated parameters');
        pending.forEach((b) => r!.ingest(b, label)); setRun(r); setState('running'); setAcks([]);
      } catch (e) { setErr(String(e)); setState('failed'); }
    },
    set: async (id: keyof MotorInputs, value: number) => { try { const a = await call<Ack>('motor_set', { id, value }); setAcks((x) => [a, ...x].slice(0, 6)); } catch (e) { setErr(String(e)); } },
    pause: async (p: boolean) => { try { await call<string>('motor_pause', { paused: p }); setState(p ? 'paused' : 'running'); } catch (e) { setErr(String(e)); } },
    stop: async () => { try { await call('motor_stop'); } finally { setState('completed'); } },
  };
}

export function useSpiceRc() {
  const [run, setRun] = useState<TelemetryRun | null>(null); const [state, setState] = useState<RunState>('idle'); const [err, setErr] = useState(''); const [p, setP] = useState({ r: 1000, c: 1e-6, v: 5 });
  return {
    run, state, err, params: p,
    simulate: async (r: number, c: number, v: number) => {
      setErr(''); setState('running');
      try {
        const out = await call<{ table: string; tauS: number; engine: string }>('spice_rc', { r, c, v });
        const tr = new TelemetryRun(nextId('rc'), `${out.engine} · transient, max step τ/1000`);
        const { samples: ss } = spiceTableToSamples(out.table, tr.runId); // refuses unrepresentable times (T07)
        tr.ingest(ss, (id) => (id.includes('v_c') ? 'V(capacitor)' : id.includes('i_Vs') ? 'I(source)' : id));
        setP({ r, c, v }); setRun(tr); setState('completed');
      } catch (e) { setErr(String(e)); setState('failed'); }
    },
  };
}

export function useVhdl() {
  const [run, setRun] = useState<TelemetryRun | null>(null); const [state, setState] = useState<RunState>('idle'); const [err, setErr] = useState(''); const [design, setDesign] = useState('');
  return {
    run, state, err, design,
    simulate: async (d: 'traffic' | 'counter4') => {
      setErr(''); setState('running');
      try {
        const out = await call<{ ok: boolean; log: string; vcd: string }>('ghdl_run', { design: d });
        if (!out.ok) throw new Error(`Testbench failed:\n${out.log.slice(-600)}`);
        const tr = new TelemetryRun(nextId(d), `GHDL · ${d === 'traffic' ? 'Exp 10 traffic FSM' : 'Exp 12 4-bit counter'} · self-checking testbench passed`);
        const top = d === 'traffic' ? 'traffic_tb' : 'counter4_tb';
        const t = vcdToTelemetry(parseVcd(out.vcd), tr.runId, (v) => v.scope === top); // unsigned codes: these designs declare no signed ports
        const names = new Map(t.channels.map((c) => [c.id, c.label]));
        tr.ingest(t.samples, (id) => names.get(id) ?? id);
        setDesign(d); setRun(tr); setState('completed');
      } catch (e) { setErr(String(e)); setState('failed'); }
    },
  };
}

/** Exp 13/15: seeded synthetic ADC stream through the real packages/dsp pipeline, one 32-sample window per 320 ms (real time). */
export function useVibration() {
  const [run, setRun] = useState<TelemetryRun | null>(null); const [state, setState] = useState<RunState>('idle');
  const [cfg, setCfg] = useState<VibConfig>(DEFAULT_CONFIG); const [last, setLast] = useState({ rms: NaN, score: NaN, streak: 0, alarm: false, windows: 0 });
  const sim = useRef<VibrationSim | null>(null); const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopTimer = () => { if (timer.current) clearInterval(timer.current); timer.current = null; };
  useEffect(() => stopTimer, []);
  const tick = (tr: TelemetryRun) => { const s = sim.current!; const w = s.step(); tr.ingest(w.samples, label); setLast({ rms: w.rms, score: w.score, streak: s.streak, alarm: s.latched, windows: w.index + 1 }); };
  const fresh = (c: VibConfig) => { const s = new VibrationSim(nextId('vib'), c); const tr = new TelemetryRun(s.runId, s.engine); sim.current = s; setRun(tr); setLast({ rms: NaN, score: NaN, streak: 0, alarm: false, windows: 0 }); return tr; };
  return {
    run, state, cfg, last,
    start: () => { const tr = run && sim.current ? run : fresh(cfg); stopTimer(); timer.current = setInterval(() => tick(tr), WINDOW_MS); setState('running'); },
    pause: () => { stopTimer(); setState('paused'); },
    reset: () => { stopTimer(); sim.current = null; setRun(null); setState('idle'); setLast({ rms: NaN, score: NaN, streak: 0, alarm: false, windows: 0 }); },
    set: (c: Partial<VibConfig>) => { const n = { ...cfg, ...c }; setCfg(n); sim.current?.setConfig(n); },
    ack: () => { const s = sim.current; if (!s) return; s.ack(); setLast((l) => ({ ...l, streak: s.streak, alarm: s.latched })); },
  };
}
