// Telemetry sources for Graph Studio. Each produces a TelemetryRun from a REAL engine; none fabricate data.
import { useCallback, useRef, useState } from 'react';
import { TelemetryRun } from '../telemetry.ts';
import { call, Channel } from '../host.ts';
import type { Sample } from '../../../../packages/protocol/index.ts';
import { parseVcd, vcdToTelemetry } from '../../../../engines/vhdl/vcd.ts';
import blinkHex from '../../../../firmware/reference/avr-blink/build/blink.hex?raw';

export type RunState = 'idle' | 'running' | 'paused' | 'completed' | 'failed';
const nextId = (() => { let n = 0; return (p: string) => `${p}-${Date.now().toString(36)}-${++n}`; })();
const LABELS: Record<string, string> = { 'gpio.D13': 'D13 (PB5)', 'motor.rpm': 'Speed', 'motor.current': 'Current', 'motor.torque': 'Torque', 'motor.power': 'Electrical power',
  'motor.voltage': 'Terminal voltage (avg)', 'motor.duty': 'PWM duty', 'motor.load': 'Load torque' };
const label = (id: string) => LABELS[id] ?? (id.startsWith('hdl.') ? id.split('.').pop()! : id.replace(/^spice\./, ''));

export function useAvr() {
  const [run, setRun] = useState<TelemetryRun | null>(null); const [state, setState] = useState<RunState>('idle'); const [simNs, setSimNs] = useState('0');
  const w = useRef<Worker | null>(null);
  const reset = useCallback(() => {
    w.current?.terminate(); const r = new TelemetryRun(nextId('avr'), 'avr8js 0.21.1 · ATmega328P @ 16 MHz · reference blink (avr-gcc 14.2.0)');
    const worker = new Worker(new URL('./avrWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { if (e.data.type === 'batch') { r.ingest(e.data.samples as Sample[], label); setSimNs(e.data.simNs); } };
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

export type MotorInputs = { supplyV: number; duty: number; loadNm: number; speed: number };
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
        r = new TelemetryRun(id, 'les-motor dc-motor-rk4/0.1.0 · RK4 dt=10 µs · averaged PWM (approximation) · uncalibrated parameters');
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
        const lines = out.table.trim().split('\n'); const cols = lines[0].trim().split(/\s+/);
        const tr = new TelemetryRun(nextId('rc'), `${out.engine} · transient, max step τ/1000`); const ss: Sample[] = [];
        lines.slice(1).forEach((l, i) => { const row = l.trim().split(/\s+/).map(Number);
          cols.slice(1).forEach((col, k) => ss.push({ runId: tr.runId, channelId: `spice.${col.replace(/[()]/g, '_').replace(/_$/, '')}`, seq: i, timeNs: String(Math.round(row[0] * 1e9)), clock: 'simulation', value: row[k + 1], unit: col.startsWith('v') ? 'V' : 'A', quality: 'estimated', source: 'behavioral' })); });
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
