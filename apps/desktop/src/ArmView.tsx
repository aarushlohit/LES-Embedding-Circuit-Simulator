// ARM experiments (Exp 7/8/11): bundled reference programs run on the real Unicorn harness by the desktop host.
// Created by AarushLohit.
import { useState } from 'react';
import { call, inTauri, type Capability } from './host.ts';

type LedStep = { step: number; reg: string; leds: number };
type ArmOut = { fixture: string; source: string; cpuModel: string; regs: number[]; cpsr: number;
  flags: { n: boolean; z: boolean; c: boolean; v: boolean }; steps: number; fault: string | null; reachedEnd: boolean; leds: LedStep[] | null };

const FIXTURES = [
  { id: 'exp07', name: 'Exp 7 · MUL / MLA / SUBS' },
  { id: 'exp07dot', name: 'Exp 7 · dot product' },
  { id: 'exp08', name: 'Exp 8 · load / store' },
  { id: 'exp11', name: 'Exp 11 · switches → LEDs (GPIO)' },
] as const;

const hex = (x: number) => '0x' + (x >>> 0).toString(16).padStart(8, '0');
const regName = (i: number) => (i === 13 ? 'R13 (SP)' : i === 14 ? 'R14 (LR)' : i === 15 ? 'R15 (PC)' : `R${i}`);

export function ArmView({ available }: { available?: Capability }) {
  const [fixture, setFixture] = useState<string>('exp07');
  const [out, setOut] = useState<ArmOut | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true); setErr(null);
    try { setOut(await call<ArmOut>('arm_run', { fixture })); } catch (e) { setOut(null); setErr(String(e)); } finally { setBusy(false); }
  };
  const ok = inTauri() && available?.available === true;
  // Only the steps where the LED pins changed (the trace has one entry per GPIO write).
  const ledChanges = out?.leds?.filter((l, i, a) => i === 0 || a[i - 1].leds !== l.leds) ?? [];
  return (
    <div className="section"><h3>ARM registers</h3>
      <div className={`card ${ok ? '' : 'unavailable'}`}>
        <div className="row">
          <select aria-label="Program" value={fixture} onChange={(e) => { setFixture(e.target.value); setOut(null); setErr(null); }}>
            {FIXTURES.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
          <button className="pill primary" onClick={run} disabled={!ok || busy}>{busy ? 'Running…' : 'Run'}</button>
          {out && <span className="status num">{out.steps} steps</span>}
        </div>
        <details className="note"><summary>Details</summary>
          Emulated on an ARM926EJ-S core (Unicorn), not an ARM7TDMI; steps are instructions, not cycles. Bundled reference
          programs only (built for ARMv4T); student code is not run. Exp 11 uses LES's LPC2148 GPIO model with a fixed
          switch sequence: none pressed, P0.1 pressed at step 100, P0.0 + P0.3 pressed at step 250.
          {' '}{available?.detail ?? 'Requires the desktop host.'}</details>
        {err && <pre className="note mono" role="alert">{err}</pre>}
        {out && <>
          {out.fault && <p className="note" role="alert">Emulator stopped: {out.fault}</p>}
          <p className="num">Flags: N={+out.flags.n} Z={+out.flags.z} C={+out.flags.c} V={+out.flags.v} {out.reachedEnd ? '' : '· stopped by step limit'}</p>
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
