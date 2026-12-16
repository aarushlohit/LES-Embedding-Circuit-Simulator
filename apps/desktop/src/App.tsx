// Lohit Embedded Studio — desktop shell. Created by AarushLohit.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Graph as GraphPanel } from './Graph.tsx';
import type { Reference } from './GraphPanel.tsx';
import { localeFix } from './locale-guard.ts';
import { CircuitView } from './CircuitView.tsx';
import { ArmView } from './ArmView.tsx';
import { projectManifest } from './help/agentPrompt.ts';
import { Help } from './help/Help.tsx';
import { ProjectFile } from './ProjectFile.tsx';
import { AutoFixPanel } from './AutoFixPanel.tsx';
import { ExperimentCatalog } from './ExperimentCatalog.tsx';
import { useAvr, useMotor, useSpiceRc, useVhdl, type MotorInputs } from './sources/useSources.ts';
import { VibrationCard } from './VibrationCard.tsx';
import { useVibration } from './sources/useSources.ts';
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
type Exp = 'blink' | 'motor' | 'rc' | 'traffic' | 'counter' | 'vibrms' | 'vibalarm' | 'arm';
/** Plain-language experiment list (one at a time keeps the screen simple). */
const EXPERIMENTS: { id: Exp; name: string; sub: string }[] = [
  { id: 'blink', name: 'Blink LED', sub: 'Arduino UNO · real firmware' },
  { id: 'motor', name: 'Pump motor', sub: 'Exp 1 · numerical model' },
  { id: 'rc', name: 'RC charging', sub: 'Capacitor · ngspice' },
  { id: 'traffic', name: 'Traffic light', sub: 'Exp 10 · VHDL' },
  { id: 'counter', name: '4-bit counter', sub: 'Exp 12 · VHDL' },
  { id: 'arm', name: 'ARM registers', sub: 'Exp 7/8/11 · Unicorn' },
  { id: 'vibrms', name: 'Vibration RMS', sub: 'Exp 13 · synthetic input' },
  { id: 'vibalarm', name: 'Vibration alarm', sub: 'Exp 15 · synthetic input' },
];
const pref = (k: string, d: string) => { try { return localStorage.getItem(`les.${k}`) ?? d; } catch { return d; } };

export function App() {
  const [projectName, setProjectName] = useState('experiment-01');
  const [tab, setTab] = useState<Tab>('graphs');
  const [exp, setExp] = useState<Exp>(pref('experiment', 'blink') as Exp);
  const [moreGraphs, setMoreGraphs] = useState(false);
  useEffect(() => { try { localStorage.setItem('les.experiment', exp); } catch { /* preference only */ } }, [exp]);
  const [theme, setTheme] = useState(pref('theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  const [rt, setRt] = useState(pref('reduceTransparency', 'false')); const [rm, setRm] = useState(pref('reduceMotion', 'false'));
  useEffect(() => { const d = document.documentElement.dataset; d.theme = theme; d.reduceTransparency = rt; d.reduceMotion = rm;
    localStorage.setItem('les.theme', theme); localStorage.setItem('les.reduceTransparency', rt); localStorage.setItem('les.reduceMotion', rm); }, [theme, rt, rm]);
  const [caps, setCaps] = useState<Capability[]>([]);
  useEffect(() => { if (inTauri()) call<Capability[]>('capabilities').then(setCaps).catch(() => setCaps([])); }, []);
  const cap = (id: string) => caps.find((c) => c.id === id);

  const history = useRef(new History<Circuit>(initial, 500)).current; const [rev, setRev] = useState(0); const bump = () => setRev((x) => x + 1);
  const [recovery, setRecovery] = useState(() => pref('draft', ''));
  const [draftError, setDraftError] = useState('');
  useEffect(() => {
    // One local recovery snapshot. Never overwrite a pending recovery on launch.
    if (!rev || recovery || !inTauri()) return;
    try {
      localStorage.setItem('les.draft', exportWokwi(history.state));
      setDraftError('');
    } catch { setDraftError('Circuit autosave unavailable. Save your work in Projects.'); }
  }, [rev, recovery, history]);
  const resolveDraft = (restore: boolean) => {
    if (restore) {
      const parsed = importWokwi(recovery);
      if (!parsed.ok) { setDraftError('Could not read the local draft. Current circuit kept.'); return; }
      history.apply('Recover local circuit', () => parsed.circuit);
      setProjectName(''); bump();
    }
    try { localStorage.removeItem('les.draft'); }
    catch { setDraftError('Could not clear local draft.'); }
    setRecovery('');
  };
  const avr = useAvr(), motor = useMotor(), rc = useSpiceRc(), vhdl = useVhdl(), vibRms = useVibration(), vibAlarm = useVibration();
  const d13 = useMemo(() => { const c = avr.run?.channels.get('gpio.D13'); return c && c.s.n && !c.s.missingAt(c.s.n - 1) ? c.s.v[c.s.n - 1] > 2.5 : null; }, [avr.run, avr.simNs]);
  const simS = Number(BigInt(avr.simNs)) / 1e9;

  return (
    <div className="app">
      <header className="topbar glass">
        <div className="brand"><img src="/icon.png" alt="" /><span>{PRODUCT.name} <small>{PRODUCT.version}</small></span></div>
        <nav className="tabs" role="tablist" aria-label="Workspace">
          {(['graphs', 'circuit', 'projects', 'help', 'about'] as Tab[]).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{{ graphs: 'Simulate', circuit: 'Circuit', projects: 'Projects', help: 'Help', about: 'About' }[t]}</button>)}
        </nav>
        <span className="spacer" />
        <button className="pill" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label={`Theme: ${theme}. Switch to ${theme === 'dark' ? 'light' : 'dark'}`}>Theme: {theme === 'dark' ? 'Dark' : 'Light'}</button>
      </header>

      {tab === 'graphs' && (
        <main className="main">
          <aside className="side glass" aria-label="Experiments">
            <div className="section"><h3>Choose an experiment</h3>
              <div className="explist" role="listbox" aria-label="Experiments">
                {EXPERIMENTS.map((e) => (
                  <button key={e.id} role="option" aria-selected={exp === e.id} className={`exp ${exp === e.id ? 'on' : ''}`} onClick={() => setExp(e.id)}>
                    <b>{e.name}</b><small>{e.sub}</small></button>))}
              </div></div>
            <ExperimentCatalog />
            <details className="note"><summary>Why is ESP32 not listed?</summary>
              Espressif QEMU 9.2.2 runs real ESP32 firmware (boot, UART, timers) but not GPIO, PWM or ADC, so Exp 1 cannot run as ESP32 firmware. The pump experiment is a labelled numerical model instead.</details>
          </aside>
          <section className="content" aria-label="Experiment">
            {exp === 'blink' && <>
              <div className="section"><h3>Blink LED · Arduino UNO</h3>
                <div className="card">
                  <div className="row">
                    <button className="pill primary" onClick={() => avr.start(1)} disabled={avr.state === 'running'}>{avr.run ? 'Resume' : 'Run'}</button>
                    <button className="pill" onClick={avr.pause} disabled={avr.state !== 'running'}>Pause</button>
                    <button className="pill" onClick={() => avr.step(0.1)} disabled={avr.state === 'running'}>Step 100 ms</button>
                    <button className="pill" onClick={avr.reset}>Reset</button>
                    <span className="status num">LED {d13 == null ? '—' : d13 ? 'ON' : 'OFF'} · {simS.toFixed(2)} s</span>
                  </div>
                  <details className="note"><summary>Details</summary>Bundled blink firmware compiled with avr-gcc 14.2.0 and executed instruction by instruction by avr8js. Before the firmware sets the pin as an output it is floating and shown as unknown. Student firmware compilation is disabled until sandboxing exists.</details>
                </div></div>
              <GraphPanel title="AVR GPIO D13 waveform" run={avr.run} ids={['gpio.D13']} stepped liveWindowS={3} height={160} />
            </>}
            {exp === 'motor' && <>
              <MotorCard motor={motor} />
              <GraphPanel title="Motor speed vs time" run={motor.run} ids={['motor.rpm']} />
              <GraphPanel title="Motor current vs time" run={motor.run} ids={['motor.current']} />
              <button className="pill" onClick={() => setMoreGraphs(!moreGraphs)} aria-expanded={moreGraphs}>{moreGraphs ? 'Show fewer graphs' : 'Show all graphs'}</button>
              {moreGraphs && <>
                <GraphPanel title="Terminal voltage and PWM duty" run={motor.run} ids={['motor.voltage', 'motor.duty']} stepped height={180} />
                <GraphPanel title="Torque and load" run={motor.run} ids={['motor.torque', 'motor.load']} height={180} />
              </>}
            </>}
            {exp === 'rc' && <>
              <div className="section"><h3>RC charging</h3><RcCard rc={rc} available={cap('ngspice')} /></div>
              <GraphPanel title="RC charging — capacitor voltage" run={rc.run} ids={rc.run ? [...rc.run.channels.keys()].filter((k) => k.includes('v_c')) : []} liveWindowS={1e9}
                reference={rcReference(rc.params)} />
            </>}
            {exp === 'arm' && <ArmView available={cap('arm')} />}
            {(exp === 'traffic' || exp === 'counter') && <>
              <div className="section"><h3>{exp === 'traffic' ? 'Traffic light · VHDL' : '4-bit counter · VHDL'}</h3>
                <div className={`card ${cap('ghdl')?.available === false || !inTauri() ? 'unavailable' : ''}`}>
                  <div className="row"><button className="pill primary" onClick={() => vhdl.simulate(exp === 'traffic' ? 'traffic' : 'counter4')} disabled={!cap('ghdl')?.available}>Run testbench</button></div>
                  <details className="note"><summary>Details</summary>{cap('ghdl')?.detail ?? 'Requires the desktop host.'} Bundled designs only; the self-checking testbench must pass before data is shown. Unknown logic states (U, X, Z…) appear as gaps, never as 0.</details>
                  {vhdl.err && <pre className="note mono" role="alert">{vhdl.err}</pre>}
                </div></div>
              {(vhdl.design === (exp === 'traffic' ? 'traffic' : 'counter4') || !vhdl.run) &&
                <GraphPanel title={exp === 'counter' ? 'Exp 12 counter waveform (q, flag, clk)' : 'Exp 10 traffic lights waveform (lights code R/Y/G, sensor, clk)'} run={vhdl.run} stepped liveWindowS={1e9}
                  ids={vhdl.run ? [...vhdl.run.channels.keys()].filter((k) => /\.(lights|sensor|rst|q|flag|clk)$/.test(k)) : []} />}
            </>}
            {exp === 'vibrms' && <VibrationCard vib={vibRms} alarm={false} />}
            {exp === 'vibalarm' && <VibrationCard vib={vibAlarm} alarm />}
          </section>
        </main>)}

      {tab === 'circuit' && <main className="content" style={{ padding: '0 8px' }}><CircuitView history={history} rev={rev} bump={bump} d13High={d13} /><AutoFixPanel history={history} rev={rev} bump={bump} /></main>}
      {tab === 'projects' && <main className="content" style={{ padding: '0 8px' }}>{recovery && <div className="row">
        <span>Previous local circuit available. Autosave paused until you choose.</span>
        <button className="pill" onClick={() => resolveDraft(true)}>Recover draft</button>
        <button className="pill" onClick={() => resolveDraft(false)}>Discard draft</button>
      </div>}
      {draftError && <p role="alert">{draftError}</p>}
      <Projects name={projectName} setName={setProjectName} history={history} bump={bump} /></main>}
      {tab === 'help' && <main className="content" style={{ padding: '0 8px' }}><Help /></main>}
      {tab === 'about' && <main className="content" style={{ padding: '0 8px' }}><About caps={caps} rt={rt} setRt={setRt} rm={rm} setRm={setRm} /></main>}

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
    <div className="section"><h3>Pump motor · Exp 1</h3>
      <div className="card">
        {field('supplyV', 'Supply', 0, 24, 0.5, 'V')}{field('duty', 'PWM duty', 0, 255, 1, '')}{field('pumpK', 'Pump load k', 0, 10, 0.1, 'µN·m·s²')}{field('speed', 'Sim speed', 0.1, 5, 0.1, '×')}
        <div className="row">
          <button className="pill primary" onClick={() => motor.start(inp)} disabled={motor.state === 'running'}>{running ? 'Restart' : 'Run'}</button>
          <button className="pill" onClick={() => motor.pause(motor.state !== 'paused')} disabled={!running}>{motor.state === 'paused' ? 'Resume' : 'Pause'}</button>
          <button className="pill" onClick={motor.stop} disabled={!running}>Stop</button>
        </div>
        <div className="note">State: {motor.state}{motor.err && ` · ${motor.err}`}</div>
        <details className="note"><summary>Details</summary>Numerical model, not a measurement: pump load T = k·ω|ω| plus dry friction 5 mN·m (stiction 8 mN·m). You set the PWM by hand (ESP32 firmware mode is unavailable). Averaged-PWM approximation; parameters are not calibrated to the lab pump.</details>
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
      <details className="note"><summary>Details</summary>{available?.detail ?? 'Requires the desktop host.'} The dashed analytic curve is a reference, not simulation data. Circuits faster than the 1 ns telemetry resolution are refused rather than rounded.</details>
      {rc.err && <div className="note" role="alert">{rc.err}</div>}
    </div>);
}

type ProjectEntry = { name: string; trashed: boolean };
type Action = 'rename' | 'duplicate' | 'trash' | 'restore';

function Projects({ history, bump, name, setName }: {
  history: History<Circuit>; bump: () => void; name: string; setName: (name: string) => void;
}) {
  const [list, setList] = useState<ProjectEntry[]>([]);
  const [query, setQuery] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, setPending] = useState<{ action: Action; source: string } | null>(null);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = () => call<ProjectEntry[]>('project_list').then(setList).catch(e => setMsg(String(e)));
  useEffect(() => { if (inTauri()) refresh(); }, []);
  const manage = async () => {
    if (!pending || busy) return;
    const { action, source } = pending;
    setBusy(true);
    try {
      const result = await call<string>('project_manage', { name: source, action, target });
      if (name === source && action === 'rename') setName(result);
      if (name === source && action === 'trash') setName('');
      setMsg(action === 'trash' ? `Moved “${source}” to Trash.` : `Project ready: “${result}”.`);
      setPending(null);
      await refresh();
    } catch (e) { setMsg(String(e)); }
    finally { setBusy(false); }
  };
  const save = async () => {
    try {
      const files: Record<string, string> = { 'diagram.json': exportWokwi(history.state) };
      // Preserve imported project metadata and tuning when updating a saved diagram.
      if (!list.some(p => !p.trashed && p.name === name)) files['project.json'] = JSON.stringify(projectManifest(name), null, 2);
      await call('project_save', { name, files });
      setMsg(`Saved “${name}”.`);
      refresh();
    } catch (e) { setMsg(`Save failed: ${e}`); }
  };
  const load = async (n: string) => {
    try {
      const f = await call<Record<string, string>>('project_load', { name: n });
      const r = importWokwi(f['diagram.json'] ?? '');
      if (!r.ok) { setMsg(`“${n}”: diagram.json invalid — ${r.diagnostics.map(d => d.code).join(', ')}. Current circuit kept.`); return; }
      history.apply(`Open project ${n}`, () => r.circuit);
      bump(); setName(n); setMsg(`Opened “${n}” (undoable).`);
    } catch (e) { setMsg(`Open failed: ${e}`); }
  };
  const blank = () => {
    const r = importWokwi('{"version":1,"parts":[],"connections":[]}');
    if (!r.ok) { setMsg('Could not initialize an empty circuit.'); return; }
    history.apply('New blank circuit', () => r.circuit);
    bump(); setName(''); setMsg('Blank circuit ready. Enter a new name to save it. Undo is available in Circuit.');
  };
  return (
    <div className="card about">
      <h3>Local projects</h3>
      {!inTauri() && <p className="note">Requires the desktop host.</p>}
      <div className="row">
        <input className="field" value={name} onChange={e => setName(e.target.value)} aria-label="Project name" placeholder="Project name" maxLength={64} />
        <button className="pill primary" onClick={save} disabled={!inTauri() || !name || busy}>Save current circuit</button>
        <button className="pill" onClick={blank}>New blank circuit</button>
      </div>
      <ProjectFile name={name} onImported={n => { refresh(); load(n); }} />
      <p className="note">Applied circuit edits autosave to one local recovery slot. Unapplied JSON is excluded. Export uses the last saved project version. Duplicate copies the saved files. Trash keeps projects locally until restored.</p>
      <input className="field" type="search" aria-label="Search projects" placeholder="Search projects" value={query} onChange={e => setQuery(e.target.value)} />
      {pending && <div className="row">
        <strong>{pending.action === 'trash' ? 'Move to Trash' : pending.action} “{pending.source}”?</strong>
        {['rename','duplicate'].includes(pending.action) && <input className="field" aria-label="New project name" maxLength={64} value={target} onChange={e => setTarget(e.target.value)} />}
        <button className="pill primary" disabled={busy} onClick={manage}>Confirm</button>
        <button className="pill" disabled={busy} onClick={() => setPending(null)}>Cancel</button>
      </div>}
      {msg && <p className="note" role="status">{msg}</p>}
      <table className="table"><tbody>{list.filter(p => p.name.toLowerCase().includes(query.toLowerCase())).map(p =>
        <tr key={String(p.trashed) + p.name}><td>{p.name}</td><td>
          {!p.trashed && <button className="pill" onClick={() => load(p.name)}>Open</button>}
          {(p.trashed ? ['restore'] as const : ['rename','duplicate','trash'] as const).map(action =>
            <button key={action} className="pill" disabled={busy} onClick={() => {
              setPending({ action, source: p.name }); setTarget(action === 'duplicate' ? p.name.slice(0,59) + ' copy' : p.name);
            }}>{action === 'trash' ? 'Move to Trash' : action[0].toUpperCase() + action.slice(1)}</button>)}
        </td></tr>)}</tbody></table>
    </div>);
}

function About({ caps, rt, setRt, rm, setRm }: { caps: Capability[]; rt: string; setRt: (v: string) => void; rm: string; setRm: (v: string) => void }) {
  return (
    <div className="card about">
      <h2 style={{ margin: 0 }}>{PRODUCT.name} ({PRODUCT.short})</h2>
      <p><strong>{PRODUCT.credit}</strong> · version {PRODUCT.version}<br />{PRODUCT.tagline}</p>
      <p className="note">Pre-alpha prototype. Not affiliated with or endorsed by any university or by Wokwi; diagram.json support is a documented subset. Numerical models are not certified hardware measurements.</p>
      {localeFix?.replaced && <p className="note" data-locale-fix="">System locale "{localeFix.original ?? '(none)'}" is not a valid language tag; number formatting uses {localeFix.language}.</p>}
      <h3>Display settings</h3>
      <div className="row">
        <button className={`pill ${rt === 'true' ? 'on' : ''}`} aria-pressed={rt === 'true'} onClick={() => setRt(rt === 'true' ? 'false' : 'true')}>Reduce transparency</button>
        <button className={`pill ${rm === 'true' ? 'on' : ''}`} aria-pressed={rm === 'true'} onClick={() => setRm(rm === 'true' ? 'false' : 'true')}>Reduce motion</button>
      </div>
      <details><summary>Engines on this machine</summary>
        <table className="table"><tbody>{caps.map((c) => <tr key={c.id}><td>{c.id}</td><td>{c.available ? 'available' : 'unavailable'}</td><td className="note">{c.detail}</td></tr>)}</tbody></table></details>
      <h3>Third-party</h3><p className="note">avr8js (MIT), uPlot (MIT), React (MIT), Tauri (MIT/Apache-2.0). External tools (ngspice, GHDL) are invoked as separate programs and are not bundled.</p>
    </div>);
}
