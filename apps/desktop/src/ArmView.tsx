// ARM experiments (Exp 7/8/11): bundled reference programs run on the real Unicorn harness by the desktop host.
// Created by AarushLohit.
import { useEffect, useState } from 'react';
import { call, inTauri, type Capability } from './host.ts';

type LedStep = { step: number; reg: string; leds: number };
export type ArmOut = { fixture: string; source: string; cpuModel: string; regs: number[]; cpsr: number;
  flags: { n: boolean; z: boolean; c: boolean; v: boolean }; steps: number; fault: string | null; reachedEnd: boolean; leds: LedStep[] | null };

const FIXTURES = [
  { id: 'exp07', name: 'Exp 7 · MUL / MLA / SUBS' },
  { id: 'exp07dot', name: 'Exp 7 · dot product' },
  { id: 'exp08', name: 'Exp 8 · load / store' },
  { id: 'exp11', name: 'Exp 11 · switches → LEDs (GPIO)' },
  { id: 'exp09', name: 'Exp 9 · SWI exception (QEMU)' },
] as const;

const hex = (x: number) => '0x' + (x >>> 0).toString(16).padStart(8, '0');
const regName = (i: number) => (i === 13 ? 'R13 (SP)' : i === 14 ? 'R14 (LR)' : i === 15 ? 'R15 (PC)' : `R${i}`);

const MODES: Record<number, string> = { 0x10: 'User', 0x11: 'FIQ', 0x12: 'IRQ', 0x13: 'Supervisor (SVC)', 0x17: 'Abort', 0x1b: 'Undefined', 0x1f: 'System' };
const mode = (psr: number) => MODES[psr & 0x1f] ?? `0x${(psr & 0x1f).toString(16)}`;

export function ArmView({ available, initial, qemu, allowed = () => true, onProgram }: { available?: Capability; initial?: string; qemu?: Capability; /** practicum lock: which programs may run */ allowed?: (fixtureId: string) => boolean; /** the selected program and whether it has run without a fault */ onProgram?: (fixtureId: string, ran: boolean, out: ArmOut | null) => void }) {
  const first = FIXTURES.find((f) => allowed(f.id))?.id ?? 'exp07';
  const [fixture, setFixture] = useState<string>(FIXTURES.some((f) => f.id === initial && allowed(f.id)) ? (initial as string) : first);
  const [out, setOut] = useState<ArmOut | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true); setErr(null);
    try { setOut(fixture === 'exp09' ? await call<ArmOut>('arm_exceptions') : await call<ArmOut>('arm_run', { fixture })); } catch (e) { setOut(null); setErr(String(e)); } finally { setBusy(false); }
  };
  const ran = out !== null && out.fault === null && (out.reachedEnd || out.leds !== null); // Exp 11 loops forever: it stops at the step limit by design
  useEffect(() => { onProgram?.(fixture, ran, out); }, [fixture, ran, out]); // eslint-disable-line react-hooks/exhaustive-deps
  const isQ = fixture === 'exp09';
  const ok = inTauri() && allowed(fixture) && (isQ ? qemu : available)?.available === true;
  // Only the steps where the LED pins changed (the trace has one entry per GPIO write).
  const ledChanges = out?.leds?.filter((l, i, a) => i === 0 || a[i - 1].leds !== l.leds) ?? [];
  return (
    <div className="section"><h3>ARM registers</h3>
      <div className={`card ${ok ? '' : 'unavailable'}`}>
        <div className="row">
          <select aria-label="Program" value={fixture} onChange={(e) => { setFixture(e.target.value); setOut(null); setErr(null); }}>
            {FIXTURES.map((f) => <option key={f.id} value={f.id} disabled={!allowed(f.id)}>{allowed(f.id) ? '' : '🔒 '}{f.name}</option>)}
          </select>
          <button className="pill primary" onClick={run} disabled={!ok || busy}>{busy ? 'Running…' : 'Run'}</button>
          {out && out.steps > 0 && <span className="status num">{out.steps} steps</span>}
        </div>
        <details className="note"><summary>Details</summary>
          Emulated on an ARM926EJ-S core (Unicorn), not an ARM7TDMI; steps are instructions, not cycles. Bundled reference
          programs only (built for ARMv4T); student code is not run. Exp 11 uses LES's LPC2148 GPIO model with a fixed
          switch sequence: none pressed, P0.1 pressed at step 100, P0.0 + P0.3 pressed at step 250.
          {' '}{isQ ? `Exp 9 runs on QEMU (not Unicorn, which cannot vector exceptions): ${qemu?.detail ?? 'requires the desktop host.'}` : (available?.detail ?? 'Requires the desktop host.')}</details>
        {err && <pre className="note mono" role="alert">{err}</pre>}
        {out && <>
          {out.fault && <p className="note" role="alert">Emulator stopped: {out.fault}</p>}
          {isQ && out.regs.length === 16 && <table className="table num"><tbody>
            <tr><th colSpan={2}>What the SWI handler saw (registers left behind by the program)</th></tr>
            <tr><td>Mode inside handler (R2)</td><td><b>{mode(out.regs[2])}</b>{out.regs[2] & 0x80 ? ' · IRQ masked on entry' : ''}</td></tr>
            <tr><td>Saved user CPSR = SPSR_svc (R3)</td><td><b>{mode(out.regs[3])}</b> · {hex(out.regs[3])}</td></tr>
            <tr><td>Banked SP_svc (R4)</td><td><b>{hex(out.regs[4])}</b></td></tr>
            <tr><td>Return address LR_svc (R5)</td><td><b>{hex(out.regs[5])}</b></td></tr>
            <tr><td>SWI number (R6)</td><td><b>{hex(out.regs[6])}</b></td></tr>
            <tr><td>After return: mode, SP_usr (R9)</td><td><b>{mode(out.cpsr)}</b> · {hex(out.regs[9])}</td></tr>
          </tbody></table>}
          <p className="num">Flags: N={+out.flags.n} Z={+out.flags.z} C={+out.flags.c} V={+out.flags.v} {out.reachedEnd ? '' : isQ ? '· did not reach the end' : '· stopped by step limit'}</p>
          <table className="table num"><tbody>
            {[0, 4, 8, 12].map((r) => <tr key={r}>{[0, 1, 2, 3].map((c) => <td key={c}>{regName(r + c)} <b>{hex(out.regs[r + c])}</b></td>)}</tr>)}
          </tbody></table>
          {out.leds && <>
            <p>LED outputs P0.8–P0.11 (● on, ○ off)</p>
            <table className="table num"><tbody>
              <tr><th>Step</th><th>P0.8</th><th>P0.9</th><th>P0.10</th><th>P0.11</th></tr>
              {ledChanges.map((l, i) => <tr key={i}><td>{l.step}</td>{[0, 1, 2, 3].map((b) => <td key={b}>{(l.leds >> b) & 1 ? '●' : '○'}</td>)}</tr>)}
            </tbody></table>
          </>}
          <p className="note">Source: {out.source} · {out.cpuModel}</p>
        </>}
      </div></div>
  );
}
