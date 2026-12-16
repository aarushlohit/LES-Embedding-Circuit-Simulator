// Lohit Embedded Studio — desktop shell. Created by AarushLohit.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Graph as GraphPanel } from './Graph.tsx';
import type { Reference } from './GraphPanel.tsx';
import { localeFix } from './locale-guard.ts';
import { CircuitView } from './CircuitView.tsx';
import { Help } from './help/Help.tsx';
import { useAvr, useMotor, useSpiceRc, useVhdl, type MotorInputs } from './sources/useSources.ts';
import { call, inTauri, type Capability } from './host.ts';
import { History } from '../../../packages/circuit/history.ts';
import { importWokwi, exportWokwi, type Circuit } from '../../../packages/circuit/index.ts';

export const PRODUCT = { name: 'Lohit Embedded Studio', short: 'LES', version: '0.1.0-alpha', credit: 'Created by AarushLohit', tagline: 'Engineering the future of embedded systems education.' };
const LED_FIXTURE = { version: 1, author: 'AarushLohit', parts: [
  { type: 'wokwi-arduino-uno', id: 'uno', top: 0, left: 0, attrs: {} }, { type: 'wokwi-led', id: 'led1', top: -80, left: 250, attrs: { color: 'red' } },
  { type: 'wokwi-resistor', id: 'r1', top: -30, left: 180, attrs: { value: '220' } }],
  connections: [['uno:13', 'r1:1', 'green', []], ['r1:2', 'led1:A', 'green', []], ['led1:C', 'uno:GND.1', 'black', []]] };
const initial = (() => { const r = importWokwi(JSON.stringify(LED_FIXTURE)); if (!r.ok) throw new Error('fixture invalid'); return r.circuit; })();

type Tab = 'graphs' | 'circuit' | 'projects' | 'help' | 'about';
const pref = (k: string, d: string) => localStorage.getItem(`les.${k}`) ?? d;

export function App() {
  const [tab, setTab] = useState<Tab>('graphs');
  const [theme, setTheme] = useState(pref('theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  const [rt, setRt] = useState(pref('reduceTransparency', 'false')); const [rm, setRm] = useState(pref('reduceMotion', 'false'));
  useEffect(() => { const d = document.documentElement.dataset; d.theme = theme; d.reduceTransparency = rt; d.reduceMotion = rm;
    localStorage.setItem('les.theme', theme); localStorage.setItem('les.reduceTransparency', rt); localStorage.setItem('les.reduceMotion', rm); }, [theme, rt, rm]);
  const [caps, setCaps] = useState<Capability[]>([]);
  useEffect(() => { if (inTauri()) call<Capability[]>('capabilities').then(setCaps).catch(() => setCaps([])); }, []);
  const cap = (id: string) => caps.find((c) => c.id === id);

  const history = useRef(new History<Circuit>(initial, 500)).current; const [rev, setRev] = useState(0); const bump = () => setRev((x) => x + 1);
  const avr = useAvr(), motor = useMotor(), rc = useSpiceRc(), vhdl = useVhdl();
  const d13 = useMemo(() => { const c = avr.run?.channels.get('gpio.D13'); return c && c.s.n ? c.s.v[c.s.n - 1] > 2.5 : null; }, [avr.run, avr.simNs]);
  const simS = Number(BigInt(avr.simNs)) / 1e9;

  return (
    <div className="app">
      <header className="topbar glass">
        <div className="brand"><img src="/icon.png" alt="" /><span>{PRODUCT.name} <small>{PRODUCT.version}</small></span></div>
        <nav className="tabs" role="tablist" aria-label="Workspace">
          {(['graphs', 'circuit', 'projects', 'help', 'about'] as Tab[]).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{{ graphs: 'Graph Studio', circuit: 'Circuit', projects: 'Projects', help: 'Help', about: 'About' }[t]}</button>)}
        </nav>
        <span className="spacer" />
        <button className="pill" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label={`Theme: ${theme}. Switch to ${theme === 'dark' ? 'light' : 'dark'}`}>Theme: {theme === 'dark' ? 'Dark' : 'Light'}</button>
        <button className={`pill ${rt === 'true' ? 'on' : ''}`} aria-pressed={rt === 'true'} onClick={() => setRt(rt === 'true' ? 'false' : 'true')}>Reduce transparency</button>
        <button className={`pill ${rm === 'true' ? 'on' : ''}`} aria-pressed={rm === 'true'} onClick={() => setRm(rm === 'true' ? 'false' : 'true')}>Reduce motion</button>
      </header>

      {tab === 'graphs' && (
        <main className="main">
          <aside className="side glass" aria-label="Simulation sources">
            <div className="section"><h3>AVR · firmware execution</h3>
              <div className="card">
                <div className="note">Bundled reference blink firmware compiled with avr-gcc 14.2.0, executed instruction-by-instruction by avr8js. Student firmware compilation is disabled until sandboxing exists.</div>
                <div className="row">
                  <button className="pill primary" onClick={() => avr.start(1)} disabled={avr.state === 'running'}>{avr.run ? 'Resume' : 'Run'}</button>
                  <button className="pill" onClick={avr.pause} disabled={avr.state !== 'running'}>Pause</button>
                  <button className="pill" onClick={() => avr.step(0.1)} disabled={avr.state === 'running'}>Step 100 ms</button>
                  <button className="pill" onClick={avr.reset}>Reset</button>
                </div>
                <div className="note num">State: {avr.state} · simulated time {simS.toFixed(3)} s · D13 {d13 == null ? '—' : d13 ? 'HIGH' : 'LOW'}</div>
              </div></div>
            <MotorCard motor={motor} />
            <div className="section"><h3>RC transient · ngspice</h3>
              <RcCard rc={rc} available={cap('ngspice')} /></div>
            <div className="section"><h3>VHDL · GHDL</h3>
              <div className={`card ${cap('ghdl')?.available === false || !inTauri() ? 'unavailable' : ''}`}>
                <div className="row"><button className="pill" onClick={() => vhdl.simulate('traffic')} disabled={!cap('ghdl')?.available}>Exp 10 traffic FSM</button>
                  <button className="pill" onClick={() => vhdl.simulate('counter4')} disabled={!cap('ghdl')?.available}>Exp 12 counter</button></div>
                <div className="note">{cap('ghdl')?.detail ?? 'Requires the desktop host.'} Bundled designs only; the self-checking testbench must pass before data is shown.</div>
                {vhdl.err && <pre className="note mono" role="alert">{vhdl.err}</pre>}
              </div></div>
            <div className="section"><h3>ESP32</h3>
              <div className="card unavailable"><div className="note">ESP32 firmware mode is not offered: Espressif QEMU 9.2.2 runs real firmware (boot, UART, timers) but GPIO, LEDC PWM and ADC are unsupported, so Exp 1 cannot run as firmware. The irrigation demo is a labelled numerical model.</div></div></div>
          </aside>
          <section className="content" aria-label="Graphs">
            <GraphPanel title="AVR GPIO D13 waveform" run={avr.run} ids={['gpio.D13']} stepped liveWindowS={3} height={160} />
            <GraphPanel title="Motor speed vs time" run={motor.run} ids={['motor.rpm']} />
            <GraphPanel title="Motor current vs time" run={motor.run} ids={['motor.current']} />
            <GraphPanel title="Terminal voltage and PWM duty" run={motor.run} ids={['motor.voltage', 'motor.duty']} stepped height={180} />
            <GraphPanel title="Torque and load" run={motor.run} ids={['motor.torque', 'motor.load']} height={180} />
            <GraphPanel title="RC charging — capacitor voltage" run={rc.run} ids={rc.run ? [...rc.run.channels.keys()].filter((k) => k.includes('v_c')) : []} liveWindowS={1e9}
              reference={rcReference(rc.params)} />
            <GraphPanel title={vhdl.design === 'counter4' ? 'Exp 12 counter waveform (q, flag, clk)' : 'Exp 10 traffic lights waveform (lights code R/Y/G, sensor, clk)'} run={vhdl.run} stepped liveWindowS={1e9}
              ids={vhdl.run ? [...vhdl.run.channels.keys()].filter((k) => /\.(lights|sensor|rst|q|flag|clk)$/.test(k)) : []} />
          </section>
        </main>)}

      {tab === 'circuit' && <main className="content" style={{ padding: '0 8px' }}><CircuitView history={history} rev={rev} bump={bump} d13High={d13} /></main>}
      {tab === 'projects' && <main className="content" style={{ padding: '0 8px' }}><Projects history={history} bump={bump} /></main>}
      {tab === 'help' && <main className="content" style={{ padding: '0 8px' }}><Help /></main>}
      {tab === 'about' && <main className="content" style={{ padding: '0 8px' }}><About caps={caps} /></main>}

      <footer className="statusbar glass" role="contentinfo">
        <span className="credit">{PRODUCT.credit}</span><span>{PRODUCT.name} {PRODUCT.version}</span>
        <span className="spacer" /><span>{inTauri() ? 'Desktop host connected' : 'Browser preview — host features unavailable'}</span><span>Offline · no telemetry is sent</span>
      </footer>
    </div>
  );
}

function rcReference(p: { r: number; c: number; v: number }): Reference {
  const tau = p.r * p.c; return { label: `V·(1−e^(−t/RC)), τ=${tau.toExponential(3)} s`, unit: 'V', f: (t) => p.v * (1 - Math.exp(-t / tau)) };
}

function MotorCard({ motor }: { motor: ReturnType<typeof useMotor> }) {
  const [inp, setInp] = useState<MotorInputs>({ supplyV: 12, duty: 191, pumpK: 2, speed: 1 });
  const running = motor.state === 'running' || motor.state === 'paused';
  const field = (id: keyof MotorInputs, label: string, min: number, max: number, step: number, unit: string) => (
    <label>{label}<input type="range" min={min} max={max} step={step} value={inp[id]} aria-label={label}
      onChange={(e) => { const v = Number(e.target.value); setInp({ ...inp, [id]: v }); if (running) motor.set(id, v); }} />
      <span className="num">{id === 'duty' ? `${inp.duty} (${((inp.duty / 255) * 100).toFixed(0)}%)` : `${inp[id]} ${unit}`}</span></label>);
  return (
    <div className="section"><h3>DC motor · numerical model</h3>
      <div className="card">
        <div className="note">Exp 1 pump motor with a centrifugal-pump load (T = k·ω|ω| + dry friction 5 mN·m, stiction 8 mN·m). Manual PWM override (not firmware-controlled — ESP32 firmware mode is unavailable). Averaged-PWM approximation; parameters uncalibrated. RPM is a model output, not a measurement.</div>
        {field('supplyV', 'Supply', 0, 24, 0.5, 'V')}{field('duty', 'PWM duty', 0, 255, 1, '')}{field('pumpK', 'Pump load k', 0, 10, 0.1, 'µN·m·s²')}{field('speed', 'Sim speed', 0.1, 5, 0.1, '×')}
        <div className="row">
          <button className="pill primary" onClick={() => motor.start(inp)} disabled={motor.state === 'running'}>{running ? 'Restart' : 'Run'}</button>
          <button className="pill" onClick={() => motor.pause(motor.state !== 'paused')} disabled={!running}>{motor.state === 'paused' ? 'Resume' : 'Pause'}</button>
          <button className="pill" onClick={motor.stop} disabled={!running}>Stop</button>
        </div>
        <div className="note">State: {motor.state}{motor.err && ` · ${motor.err}`}</div>
        {motor.acks.map((a, i) => <div key={i} className="ack num">{a.rejected ? `✕ ${a.id} ${a.requested} rejected: ${a.rejected}` : `✓ ${a.id} = ${a.applied} from t = ${(Number(a.effectiveTimeNs) / 1e9).toFixed(3)} s`}</div>)}
      </div></div>);
}

function RcCard({ rc, available }: { rc: ReturnType<typeof useSpiceRc>; available?: Capability }) {
  const [r, setR] = useState(1000), [c, setC] = useState(1e-6), [v, setV] = useState(5);
  return (
    <div className={`card ${available?.available === false || !inTauri() ? 'unavailable' : ''}`}>
      <label>R (Ω)<input type="number" value={r} min={1} max={1e7} onChange={(e) => setR(Number(e.target.value))} /><span /></label>
      <label>C (F)<input type="number" value={c} step={1e-7} min={1e-12} max={1e-2} onChange={(e) => setC(Number(e.target.value))} /><span /></label>
      <label>Step (V)<input type="number" value={v} min={-50} max={50} onChange={(e) => setV(Number(e.target.value))} /><span /></label>
      <div className="row"><button className="pill primary" onClick={() => rc.simulate(r, c, v)} disabled={!available?.available || rc.state === 'running'}>Simulate</button><span className="note num">τ = {(r * c).toExponential(3)} s</span></div>
      <div className="note">{available?.detail ?? 'Requires the desktop host.'} The dashed analytic curve is a reference, not simulation data.</div>
      {rc.err && <div className="note" role="alert">{rc.err}</div>}
    </div>);
}

function Projects({ history, bump }: { history: History<Circuit>; bump: () => void }) {
  const [list, setList] = useState<{ name: string }[]>([]); const [name, setName] = useState('experiment-01'); const [msg, setMsg] = useState('');
  const refresh = () => call<{ name: string }[]>('project_list').then(setList).catch((e) => setMsg(String(e)));
  useEffect(() => { if (inTauri()) refresh(); }, []);
  const save = async () => {
    const project = { schemaVersion: 1, name, createdWith: `${PRODUCT.name} ${PRODUCT.version}`, credit: PRODUCT.credit, files: { diagram: 'diagram.json' }, engine: 'avr', board: 'arduino-uno' };
    try { await call('project_save', { name, files: { 'project.json': JSON.stringify(project, null, 2), 'diagram.json': exportWokwi(history.state) } }); setMsg(`Saved “${name}”.`); refresh(); } catch (e) { setMsg(`Save failed: ${e}`); }
  };
  const load = async (n: string) => {
    try { const f = await call<Record<string, string>>('project_load', { name: n }); const r = importWokwi(f['diagram.json'] ?? '');
      if (!r.ok) { setMsg(`“${n}”: diagram.json invalid — ${r.diagnostics.map((d) => d.code).join(', ')}. Current circuit kept.`); return; }
      history.apply(`Open project ${n}`, () => r.circuit); bump(); setName(n); setMsg(`Opened “${n}” (undoable).`); } catch (e) { setMsg(`Open failed: ${e}`); }
  };
  return (
    <div className="card about">
      <h3>Local projects</h3>
      {!inTauri() && <p className="note">Requires the desktop host.</p>}
      <div className="row"><input className="field" value={name} onChange={(e) => setName(e.target.value)} aria-label="Project name" style={{ maxWidth: 260 }} />
        <button className="pill primary" onClick={save} disabled={!inTauri()}>Save current circuit</button></div>
      <p className="note">Stored in the application data folder as project.json + diagram.json, written atomically. Nothing is deleted or uploaded. .lesproj ZIP import/export, autosave, trash and Agent Prompt export are not implemented yet.</p>
      <table className="table"><tbody>{list.map((p) => <tr key={p.name}><td>{p.name}</td><td><button className="pill" onClick={() => load(p.name)}>Open</button></td></tr>)}</tbody></table>
      {msg && <p className="note" role="status">{msg}</p>}
    </div>);
}

function About({ caps }: { caps: Capability[] }) {
  return (
    <div className="card about">
      <h2 style={{ margin: 0 }}>{PRODUCT.name} ({PRODUCT.short})</h2>
      <p><strong>{PRODUCT.credit}</strong> · version {PRODUCT.version}<br />{PRODUCT.tagline}</p>
      <p className="note">Pre-alpha prototype. Not affiliated with or endorsed by any university or by Wokwi; diagram.json support is a documented subset. Numerical models are not certified hardware measurements.</p>
      {localeFix?.replaced && <p className="note" data-locale-fix="">System locale "{localeFix.original ?? '(none)'}" is not a valid language tag; number formatting uses {localeFix.language}.</p>}
      <h3>Engines on this machine</h3>
      <table className="table"><tbody>{caps.map((c) => <tr key={c.id}><td>{c.id}</td><td>{c.available ? 'available' : 'unavailable'}</td><td className="note">{c.detail}</td></tr>)}</tbody></table>
      <h3>Third-party</h3><p className="note">avr8js (MIT), uPlot (MIT), React (MIT), Tauri (MIT/Apache-2.0). External tools (ngspice, GHDL) are invoked as separate programs and are not bundled.</p>
    </div>);
}
