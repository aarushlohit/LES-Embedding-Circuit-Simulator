// Lohit Embedded Studio — desktop shell. Created by AarushLohit.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Graph as GraphPanel } from './Graph.tsx';
import type { Reference } from './GraphPanel.tsx';
import { localeFix } from './locale-guard.ts';
import { CircuitView } from './CircuitView.tsx';
import { ArmView, type ArmOut } from './ArmView.tsx';
import { draftReport, type Evidence } from './recordReport.ts';
import { practicumByNumber } from './practicum.ts';
import { PARTS } from './partGuide.ts';
import { Help } from './help/Help.tsx';
import { Projects, openProject } from './Projects.tsx';
import { StartPanel } from './StartPanel.tsx';
import { AccountMenu } from './AccountMenu.tsx';
import { AutoFixPanel } from './AutoFixPanel.tsx';
import { BLINK_TOOLCHAIN, useAvr, useMotor, useSpiceRc, useVhdl, type MotorInputs } from './sources/useSources.ts';
import { VibrationCard } from './VibrationCard.tsx';
import { useVibration } from './sources/useSources.ts';
import { CUSTOM, EXAM_USER, examTask, type CustomQuestion, type ExamState, clearExam, examProject, isExamProject, loadExam, saveExam } from './exam.ts';
import { ExamHome, ExamClock } from './ExamHome.tsx';
import { ExamReport } from './ExamReport.tsx';
import { checkSketch } from '../../../packages/sim/arduino.ts';
import { useSketchSim } from './useSim.ts';
import { chooseMode, MODE_LABEL, MODE_SHORT, MAIN_FILE, validFileName, type ExecMode, type ProjectFile as SrcFile, type ProjectSources } from './projectSrc.ts';
import { EXAMPLES, exampleById } from './examples.ts';
import { InfoTab } from './InfoTab.tsx';
import { PRACTICUMS, BLANK_SKETCH } from './practicum.ts';
import { RecordExport } from './RecordExport.tsx';
import { CodeGate } from './CodeGate.tsx';
import { AdminPanel } from './AdminPanel.tsx';
import { logEvent, setActor, onEventLogged } from './activityLog.ts';
import { flush, telemetryStatus, hasConsent, syncError } from './activitySync.ts';
import codeTable from './practicumCodes.json';
import { loadUnlocks, saveUnlock, practicumOfExample, practicumOfExperiment, practicumOfFixture, type CodeTable } from './practicumLock.ts';
import { exportBlocker, recordTarget } from './exportGate.ts';
import { PROGRAM_SOURCE, PROGRAM_NOTE } from './programSource.ts';
import { infoKeyFor } from './experimentInfo.ts';
import { LAB_LIST, type LabEntry } from './labs.ts';
import { SignalTrace, PenStroke } from './SignalTrace.tsx';
import { partGraphs, type PartGraph } from './partInfo.ts';
import { SketchEditor } from './SketchEditor.tsx';
import { call, inTauri, type Capability } from './host.ts';
import { Settings } from './Settings.tsx';
import { greeting, batchLabel, type User } from './user.ts';
import { loadSession, saveSession, clearSession } from './user.ts';
import { AUTHOR } from './author.ts';
import { DraftStore, type Draft } from './drafts.ts';
import { History } from '../../../packages/circuit/history.ts';
import { importWokwi, exportWokwi, type Circuit } from '../../../packages/circuit/index.ts';
import { ESP32, UNO, SketchError } from '../../../packages/sim/arduino.ts';

export const PRODUCT = { name: 'Lohit Embedded Studio', short: 'LES', version: '0.1.0-alpha', credit: 'Created by AarushLohit', tagline: 'Engineering the future of embedded systems education.' };
const LED_FIXTURE = { version: 1, author: 'AarushLohit', parts: [
  { type: 'wokwi-arduino-uno', id: 'uno', top: 0, left: 0, attrs: {} }, { type: 'wokwi-led', id: 'led1', top: -80, left: 250, attrs: { color: 'red' } },
  { type: 'wokwi-resistor', id: 'r1', top: -30, left: 180, attrs: { value: '220' } }],
  connections: [['uno:13', 'r1:1', 'green', []], ['r1:2', 'led1:A', 'green', []], ['led1:C', 'uno:GND.1', 'black', []]] };
const initial = (() => { const r = importWokwi(JSON.stringify(LED_FIXTURE)); if (!r.ok) throw new Error('fixture invalid'); return r.circuit; })();

type Drawer = 'none' | 'projects' | 'help' | 'about' | 'compilers' | 'settings' | 'admin';
type Exp = 'sandbox' | 'blink' | 'motor' | 'rc' | 'traffic' | 'counter' | 'vibrms' | 'vibalarm' | 'arm';
/** Plain-language experiment list (one at a time keeps the screen simple). */
const EXPERIMENTS: { id: Exp; name: string; sub: string }[] = [
  { id: 'sandbox', name: 'Circuit Sandbox', sub: 'Any board & parts · simulated I/O' },
  { id: 'blink', name: 'Blink LED', sub: 'Arduino UNO · simulated' },
  { id: 'motor', name: 'Pump motor', sub: 'Exp 1 · numerical model' },
  { id: 'rc', name: 'RC charging', sub: 'Capacitor · ngspice' },
  { id: 'traffic', name: 'Traffic light', sub: 'Exp 10 · VHDL' },
  { id: 'counter', name: '4-bit counter', sub: 'Exp 12 · VHDL' },
  { id: 'arm', name: 'ARM registers', sub: 'Exp 7/8/11 · Unicorn' },
  { id: 'vibrms', name: 'Vibration RMS', sub: 'Exp 13 · synthetic input' },
  { id: 'vibalarm', name: 'Vibration alarm', sub: 'Exp 15 · synthetic input' },
];
/** Log pane that follows new output (like a terminal) unless the reader has scrolled up. */
function SerialLog({ text, label, empty }: { text: string; label: string; empty: string }) {
  const ref = useRef<HTMLPreElement>(null); const stick = useRef(true); // follow the newest output until the reader scrolls up; scrolling back to the bottom follows again
  useEffect(() => { const el = ref.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [text]);
  return <pre ref={ref} className="serial-mon mono" aria-label={label} aria-live="off" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}>{text || empty}</pre>;
}
const pref = (k: string, d: string) => { try { return localStorage.getItem(`les.${k}`) ?? d; } catch { return d; } };

const Welcome = lazy(() => import('./Welcome.tsx'));
/** First screen: a lazily loaded sign-in page. The dashboard (and every engine hook) mounts only after the user continues. */
/** One graph per unit: channels with different units on shared axes squash each other flat and hide lines. */
export function App() {
  const enter = (u: User | null) => { if (u) setActor(u.name, u.cls ?? ''); return u; };
  // an exam that was running when the app closed carries on; it ends only with Finish exam
  const [user, setUser] = useState<User | null>(() => enter(loadExam(localStorage).active ? EXAM_USER : loadSession(localStorage)));
  const startExam = () => { saveExam(localStorage, { active: true, n: null, startedAt: null }); setUser(enter(EXAM_USER)); };
  if (!user) return (
    <div className="app start-page">
      <Suspense fallback={<main className="welcome" role="status" aria-live="polite"><div className="spinner" aria-hidden="true" /><p>Loading…</p></main>}>
        <Welcome product={PRODUCT} onExam={startExam} onDone={(u) => { setActor(u.name, u.cls ?? ''); logEvent('signin'); saveSession(localStorage, u); setUser(u); }} />
      </Suspense>
      <footer className="statusbar glass" role="contentinfo"><span className="credit">{PRODUCT.credit}</span><span>{PRODUCT.name} {PRODUCT.version}</span><span className="spacer" /><span>{inTauri() ? 'Desktop host connected' : 'Browser preview — host features unavailable'}</span></footer>
    </div>);
  // the key gives exam mode its own editor, circuit and undo history, separate from the student's normal work
  return <Shell key={user.provider === 'exam' ? 'exam' : 'normal'} user={user} onExam={startExam} onExamEnd={() => { clearExam(localStorage); setUser(enter(loadSession(localStorage))); }} onSignOut={() => { clearSession(localStorage); setUser(null); }} />;
}

function Shell({ user, onSignOut, onExam, onExamEnd }: { user: User; onSignOut: () => void; onExam: () => void; onExamEnd: () => void }) {
  const exam = user.provider === 'exam'; const [examRun, setExamRun] = useState(() => loadExam(localStorage)); const [examReportOpen, setExamReportOpen] = useState(false); const examSaved = useRef(false); const task = examTask(examRun);
  const [projectName, setProjectName] = useState('experiment-01');
  const [view, setView] = useState<'home' | 'workspace'>('home');
  /** False until something is opened: the Simulator page then offers projects and practicums instead of a circuit nobody chose. */
  const [opened, setOpened] = useState(false); const openWorkspace = () => { setOpened(true); setView('workspace'); };
  const [drawer, setDrawer] = useState<Drawer>('none');
  const toggleDrawer = (d: Drawer) => setDrawer((cur) => (cur === d ? 'none' : d));
  const [pane, setPane] = useState<string>('sim');
  // Practicum codes: pre-filled practicum work (Home EXP cards, lab examples, engine experiments, ARM programs) opens only after its class code was entered once on this computer. The blank practicum in New project needs no code.
  const [unlocks, setUnlocks] = useState<Record<number, string>>({}); const unlocksRef = useRef<Record<number, string>>({});
  useEffect(() => { void loadUnlocks(localStorage, codeTable as CodeTable).then((u) => { unlocksRef.current = { ...u, ...unlocksRef.current }; setUnlocks(unlocksRef.current); }); }, []);
  // Class activity sync: only when this build has a server configured and the student agreed at onboarding (activitySync.ts). Footer says which.
  const [sync, setSync] = useState('');
  useEffect(() => {
    let alive = true; let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => { const st = await telemetryStatus(); if (!alive) return; if (!st.enabled || !hasConsent(localStorage)) { setSync(''); return; } const n = await flush(); if (alive) setSync(syncError() ? `Class activity sync to ${st.server}: waiting (${syncError().slice(0, 60)})` : `Class activity is shared with ${st.server}${n ? ` · ${n} sent` : ''}`); };
    onEventLogged(() => { clearTimeout(timer); timer = setTimeout(() => void run(), 4000); });
    void run(); const iv = setInterval(() => void run(), 60_000); const online = () => void run(); window.addEventListener('online', online); // waiting events leave as soon as the network is back
    return () => { alive = false; window.removeEventListener('online', online); clearTimeout(timer); clearInterval(iv); onEventLogged(() => {}); };
  }, []);
  const [gateFor, setGateFor] = useState<{ n: number; then: () => void } | null>(null);
  const gate = (n: number | null, then: () => void) => { if (exam) return; /* exam mode opens nothing ready-made and accepts no code */ if (n === null || unlocksRef.current[n]) then(); else setGateFor({ n, then }); };
  const locked = (n: number | null) => n !== null && !unlocks[n];
  const openExp = (id: Exp) => gate(practicumOfExperiment(id), () => { setPracticum(null); setExp(id); setPane('sim'); openWorkspace(); });
  const [exp, setExp] = useState<Exp>(pref('experiment', 'blink') as Exp);
  const [moreGraphs, setMoreGraphs] = useState(false);
  useEffect(() => { try { localStorage.setItem('les.experiment', exp); } catch { /* preference only */ } }, [exp]);
  const [theme, setTheme] = useState(pref('theme', 'dark'));
  const [rt, setRt] = useState(pref('reduceTransparency', 'false')); const [rm, setRm] = useState(pref('reduceMotion', 'false'));
  useEffect(() => { const d = document.documentElement.dataset; d.theme = theme; d.reduceTransparency = rt; d.reduceMotion = rm;
    localStorage.setItem('les.theme', theme); localStorage.setItem('les.reduceTransparency', rt); localStorage.setItem('les.reduceMotion', rm); }, [theme, rt, rm]);
  const [caps, setCaps] = useState<Capability[]>([]);
  // Until the desktop host has reported its compilers, "Automatic" would wrongly pick the interpreter: a Start pressed that early waits for the answer.
  const [capsReady, setCapsReady] = useState(!inTauri()); const [startWaiting, setStartWaiting] = useState(false);
  useEffect(() => { if (inTauri()) call<Capability[]>('capabilities').then(setCaps).catch(() => setCaps([])).finally(() => setCapsReady(true)); }, []);
  const cap = (id: string) => caps.find((c) => c.id === id);
  const [deps, setDeps] = useState<DepStatus[]>([]);
  const refreshDeps = useCallback(() => { if (!inTauri()) return; call<DepStatus[]>('deps_status').then(setDeps).catch(() => setDeps([])); call<Capability[]>('capabilities').then(setCaps).catch(() => {}); }, []);
  useEffect(() => { refreshDeps(); }, [refreshDeps]);

  const history = useRef(new History<Circuit>(initial, 500)).current; const [rev, setRev] = useState(0); const bump = () => setRev((x) => x + 1);
  const drafts = useRef(new DraftStore(localStorage)).current;
  const [recovery0, setRecovery] = useState<Draft | null>(() => { try { return inTauri() && !exam ? drafts.list().find((d) => !isExamProject(d.project)) ?? null : null; } catch { return null; } });
  const [draftError, setDraftError] = useState('');
  const resolveDraft = (restore: boolean, recovery_: Draft | null = null) => {
    const recovery = recovery_ ?? recovery0;
    if (restore && recovery) {
      const parsed = importWokwi(recovery.body.circuit);
      if (!parsed.ok) { setDraftError('Could not read the local draft. Current circuit kept.'); return; }
      history.apply('Recover local draft', () => parsed.circuit);
      setProjectName(recovery.project); if (recovery.body.sketch !== undefined) setSketch(recovery.body.sketch);
      setAux((recovery.body.aux ?? []).map((f) => ({ name: f.name, content: f.content })) as never); setExtra(recovery.body.extra ?? {}); setExtraMode({});
      const m = recovery.body.mode; setExecPref(m === 'avr' || m === 'wasm' || m === 'interp' ? m : 'auto');
      const pn = Number(/^(?:practicum|exam)-(\d+)$/.exec(recovery.project)?.[1]); setPracticum((pn >= 1 && pn <= 15) || (exam && pn === CUSTOM) ? pn : null); // a blank practicum carries on as that practicum
      sim.stop(); setLoadedExample(null); setActiveFile(MAIN_FILE); setFitKey((k) => k + 1); setExp('sandbox'); setPane('sketch'); setDrawer('none'); openWorkspace(); bump();
    }
    try { if (recovery && !restore) drafts.clear(recovery.project); }
    catch { setDraftError('Could not clear local draft.'); }
    setRecovery(null);
  };
  const avr = useAvr(), motor = useMotor(), rc = useSpiceRc(), vhdl = useVhdl(), vibRms = useVibration(), vibAlarm = useVibration();
  const [sketch, setSketch] = useState(() => pref('sketch', EXAMPLES[0].sketch));
  useEffect(() => { try { localStorage.setItem('les.sketch', sketch); } catch { /* preference only */ } }, [sketch]);
  const [fitKey, setFitKey] = useState(0);
  // sketches of additional MCU boards (e.g. the I2C slave in Exp 5), keyed by component id
  const [extra, setExtra] = useState<Record<string, string>>(() => { try { const v = JSON.parse(pref('extra', '{}')); return v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === 'string')) as Record<string, string> : {}; } catch { return {}; } });
  useEffect(() => { try { localStorage.setItem('les.extra', JSON.stringify(extra)); } catch { /* autosave only */ } }, [extra]);
  const boardOf = (id: string) => (history.state.components.find((x) => x.id === id)?.externalType === 'wokwi-arduino-uno' ? UNO : ESP32);
  const primaryId = history.state.components.find((x) => (x.externalType === 'wokwi-esp32-devkit-v1' || x.externalType === 'wokwi-arduino-uno') && !Object.hasOwn(extra, x.id))?.id ?? '';
  // Execution mode per board. Never changed silently: the real compiler (avr-gcc for a UNO, clang/WebAssembly for an ESP32) is used when it is installed;
  // otherwise the compatibility interpreter is used and the UI says so. A failed compile is an error, never a fallback.
  // The mode belongs to the PROJECT (saved with it, reset to Automatic for a new project or example): it is never a hidden global setting that changes how unrelated projects run.
  const [execPref, setExecPref] = useState<ExecMode | 'auto'>(() => { const v = pref('execMode', 'auto'); return v === 'avr' || v === 'wasm' || v === 'interp' ? v : 'auto'; });
  useEffect(() => { try { localStorage.setItem('les.execMode', execPref); } catch { /* autosave only */ } }, [execPref]);
  const [extraMode, setExtraMode] = useState<Record<string, ExecMode | 'auto'>>({});
  const caps2 = { avr: cap('avr-compile')?.available === true, wasm: cap('wasm-compile')?.available === true };
  const kindOf = (id: string): 'uno' | 'esp32' => (boardOf(id) === UNO ? 'uno' : 'esp32');
  const modeFor = (id: string) => chooseMode(kindOf(id), id === primaryId ? execPref : extraMode[id] ?? 'auto', caps2);
  const chosen = modeFor(primaryId); const mode = chosen.mode; const primaryBoard = kindOf(primaryId);
  const modes: Record<string, ExecMode> = Object.fromEntries([primaryId, ...Object.keys(extra)].map((id) => [id, modeFor(id).mode]));
  const sketchErr = useMemo(() => {
    for (const [id, src] of [[primaryId, sketch] as const, ...Object.entries(extra)]) { if (modes[id] !== 'interp') continue; const e = checkSketch(src, boardOf(id)); if (e) return Object.assign(new SketchError(id === primaryId ? e.message.replace(/^line \d+: /, '') : `${id}: ${e.message.replace(/^line \d+: /, '')}`, e.line), { board: id === primaryId ? undefined : id }); }
    return null;
  }, [sketch, extra, rev, execPref, extraMode, caps2.avr, caps2.wasm]); // eslint-disable-line react-hooks/exhaustive-deps
  const [aux, setAux] = useState<SrcFile[]>(() => { try { const v = JSON.parse(pref('aux', '[]')); return Array.isArray(v) ? v.filter((f): f is SrcFile => !!f && typeof f.name === 'string' && typeof f.content === 'string' && validFileName(f.name)) : []; } catch { return []; } });
  useEffect(() => {
    // Project-keyed recovery draft with a previous generation (IV-06). Never overwrite a pending recovery on launch.
    if (!rev || recovery0?.project === projectName || !inTauri()) return; // other projects have their own slot, so they are always autosaved
    try {
      drafts.write(projectName, { circuit: exportWokwi(history.state), sketch, aux: aux.map((f) => ({ name: f.name, content: f.content })), extra, mode: execPref });
      setDraftError('');
    } catch { setDraftError('Autosave unavailable. Save your work in Projects.'); }
  }, [rev, recovery0, history, projectName, sketch, aux, extra, execPref, drafts]);
  useEffect(() => { try { localStorage.setItem('les.aux', JSON.stringify(aux)); } catch { /* autosave only */ } }, [aux]);
  const [activeFile, setActiveFile] = useState(MAIN_FILE); const [newFile, setNewFile] = useState('');
  const files = useMemo<SrcFile[]>(() => [{ name: MAIN_FILE, content: sketch }, ...aux], [sketch, aux]);
  const sim = useSketchSim(history, rev, files, extra, modes, primaryId);
  useEffect(() => { if (capsReady && startWaiting) { setStartWaiting(false); if (chosen.available && !sketchErr) sim.start(); } }, [capsReady, startWaiting]); // eslint-disable-line react-hooks/exhaustive-deps
  // every extra board in the circuit gets its own program (a starter template); boards removed from the circuit lose theirs
  useEffect(() => {
    const mcus = history.state.components.filter((c) => c.externalType === 'wokwi-arduino-uno' || c.externalType === 'wokwi-esp32-devkit-v1').map((c) => c.id);
    const others = mcus.filter((id) => id !== primaryId);
    setExtra((x) => { let ch = false; const n: Record<string, string> = {}; for (const id of others) { n[id] = Object.hasOwn(x, id) ? x[id] : (ch = true, 'void setup() {\n  \n}\n\nvoid loop() {\n  \n}\n'); } if (Object.keys(x).some((k) => !Object.hasOwn(n, k))) ch = true; return ch ? n : x; });
  }, [rev, primaryId]); // eslint-disable-line react-hooks/exhaustive-deps
  const usesNet = sim.usedNet, usesFlash = sim.usedFlash; // from what the running program actually did, never from the source text
  const [serialLine, setSerialLine] = useState(''); const [lineEnd, setLineEnd] = useState<'none' | 'nl'>('none'); const [mqttTopic, setMqttTopic] = useState('fleet/asset_01/cmd'); const [mqttBody, setMqttBody] = useState('ON');
  const [armProg, setArmProg] = useState<string | undefined>(undefined);
  const [loadedExample, setLoadedExample] = useState<string | null>(null);
  /** Practicum mode: 1..15 while a practicum is open (empty circuit, empty sketch, procedure in Info); null otherwise. */
  const [practicum, setPracticum] = useState<number | null>(null);
  const [armRun, setArmRun] = useState<{ id: string; ran: boolean; out: ArmOut | null } | null>(null);
  /** The practicum whose record can be exported now: a blank one, or a pre-filled one opened with its code. */
  const target = (() => { const t = recordTarget({ practicum, exp, loadedExample, armFixture: armRun?.id ?? null }); return t && (practicum !== null || unlocks[t.n]) ? t : null; })();
  const exportWhy = !target ? null : target.kind === 'sketch' ? exportBlocker({ files, extra, circuit: history.state, ranKey: sim.ranKey })
    : target.kind === 'model' ? `This is a model with no code. Open EXP ${target.n} from Home to export its record.`
    : exp === 'arm' ? (armRun?.ran ? null : 'Press Run: the program must finish without errors.')
    : vhdl.state === 'completed' && vhdl.design === (exp === 'traffic' ? 'traffic' : 'counter4') ? null : 'Press Run testbench: it must pass.';
  /** The draft of the record's written sections, from the run on screen. */
  const draft = () => {
    if (!target) return undefined; const base = { n: target.n, aim: exam ? task?.aim ?? '' : practicumByNumber(target.n)!.aim }; let e: Evidence | null = null; const r = sim.lastRun.current;
    if (target.kind === 'sketch' && r) {
      const count = new Map<string, number>(); for (const c of history.state.components) { const l = PARTS.find((p) => p.type === c.externalType)?.label ?? c.externalType.replace(/^wokwi-|^les-/, ''); count.set(l, (count.get(l) ?? 0) + 1); }
      e = { ...base, kind: 'sketch', prepared: practicum === null, ...r, parts: [...count].map(([label, k]) => ({ label, count: k })), wires: history.state.wires.length, files: [...files, ...Object.entries(extra).map(([id, content]) => ({ name: `${id}.ino`, content }))] };
    } else if (target.kind === 'program' && exp === 'arm' && armRun?.out) e = { ...base, kind: 'arm', fixture: PROGRAM_SOURCE[armRun.id][0].name, regs: armRun.out.regs, cpsr: armRun.out.cpsr, flags: armRun.out.flags, steps: armRun.out.steps, leds: armRun.out.leds };
    else if (target.kind === 'program' && vhdl.run) e = { ...base, kind: 'vhdl', endNs: Math.round(vhdl.run.tMax * 1e9), signals: [...vhdl.run.channels].filter(([k]) => /\.(lights|sensor|rst|q|flag|clk)$/.test(k)).map(([k, c]) => ({ name: k.split('.').pop()!, values: Array.from(c.s.v.slice(0, c.s.n)).filter((_, i) => !c.s.missingAt(i)) })) };
    return e ? draftReport(e) : undefined;
  };
  const [newOpen, setNewOpen] = useState(false); const [recordOpen, setRecordOpen] = useState(false);
  const startPracticum = (n: number) => {
    logEvent('practicum-start', n);
    const dirty = history.state.components.length > 0 || sketch.trim() !== BLANK_SKETCH.trim();
    if (dirty && practicum !== null && !window.confirm('Switch practicum? Your current circuit and code in the editor will be replaced (save the project first if you need it).')) return;
    const r = importWokwi('{"version":1,"parts":[],"connections":[]}'); if (!r.ok) return;
    sim.stop(); sim.forgetRun(); history.apply(`New practicum ${n}`, () => r.circuit); bump(); setSketch(BLANK_SKETCH); setAux([]); setActiveFile(MAIN_FILE); setExtra({}); setExtraMode({}); setExecPref('auto');
    setLoadedExample(null); setProjectName(`practicum-${n}`); setFitKey((k) => k + 1); setPracticum(n); setExp('sandbox'); setPane('info'); openWorkspace(); setNewOpen(false);
  };
  const startExam = (n: number, custom?: CustomQuestion) => {
    if (examRun.n !== null && !window.confirm(`Start ${custom ? 'this question' : `practicum ${n}`}? Your work on ${task?.label ?? 'the current one'} will be erased.`)) return;
    if (examRun.n !== null) drafts.clear(examProject(examRun.n)); drafts.clear(examProject(n));
    const r = importWokwi('{"version":1,"parts":[],"connections":[]}'); if (!r.ok) return; const e: ExamState = { active: true, n, startedAt: Date.now(), ...(custom ? { custom } : {}) };
    sim.stop(); sim.forgetRun(); history.reset(r.circuit); bump(); setSketch(BLANK_SKETCH); setAux([]); setActiveFile(MAIN_FILE); setExtra({}); setExtraMode({}); setExecPref('auto');
    setLoadedExample(null); setProjectName(examProject(n)); setFitKey((k) => k + 1); setPracticum(n); setExp('sandbox'); setPane('info'); examSaved.current = false; saveExam(localStorage, e); setExamRun(e); logEvent('exam-start', n || undefined, custom ? 'custom question' : undefined); openWorkspace();
  };
  const continueExam = () => { if (examRun.n === null) return; if (practicum === examRun.n) { openWorkspace(); return; } const d = drafts.read(examProject(examRun.n)); if (d) resolveDraft(true, d); else { setPracticum(examRun.n); setProjectName(examProject(examRun.n)); setSketch(BLANK_SKETCH); setAux([]); setExtra({}); setExp('sandbox'); setPane('info'); openWorkspace(); } };
  const finishExam = () => {
    if (!window.confirm(examSaved.current ? 'Finish the exam? Your work is erased from this computer; the saved report stays.' : examRun.n === null ? 'Leave exam mode?' : 'You have NOT saved an exam report. Finish anyway? Your work is erased from this computer.')) return;
    sim.stop(); if (examRun.n !== null) { logEvent('exam-finish', examRun.n || undefined, examRun.custom ? 'custom question' : undefined); drafts.clear(examProject(examRun.n)); }
    for (const k of ['sketch', 'aux', 'extra']) { try { localStorage.removeItem(`les.${k}`); } catch { /* nothing stored */ } }
    onExamEnd();
  };
  /** The candidate's work as it is now, for the exam report. */
  const examWork = () => { const r = sim.lastRun.current; const count = new Map<string, number>(); for (const c of history.state.components) { const l = PARTS.find((p) => p.type === c.externalType)?.label ?? c.externalType.replace(/^wokwi-|^les-/, ''); count.set(l, (count.get(l) ?? 0) + 1); }
    return { practicum: task!, startedAt: examRun.startedAt!, files: [...files, ...Object.entries(extra).map(([id, content]) => ({ name: `${id}.ino`, content }))], parts: [...count].map(([label, k]) => ({ label, count: k })), wires: history.state.wires.length, notRun: exportWhy, run: r ? { ...r } : null, findings: r && exportWhy === null ? draft()?.observations ?? [] : [] }; };
  const newBlank = () => {
    setPracticum(null); setLoadedExample(null); setNewOpen(false);
                const r = importWokwi('{"version":1,"parts":[],"connections":[]}');
    if (r.ok) { history.apply('New blank circuit', () => r.circuit); bump(); }
    setProjectName('untitled-project'); sim.stop(); setSketch('void setup() {\n  \n}\n\nvoid loop() {\n  \n}\n'); setAux([]); setActiveFile(MAIN_FILE); setExtra({}); setExtraMode({}); setExecPref('auto'); setFitKey((k) => k + 1);
    setExp('sandbox'); setPane('sketch'); openWorkspace();
  };
  const projectTarget = { history, bump, setName: setProjectName,
    onOpened: (n: string) => { sim.stop(); setPracticum(null); setLoadedExample(null); setFitKey((k) => k + 1); if (recovery0?.project === n) setRecovery(null); setExp('sandbox'); setPane('sim'); openWorkspace(); setDrawer('none'); },
    applySources: (src: ProjectSources) => { const m = src.files.find((f) => f.name === MAIN_FILE)!; sim.stop(); setSketch(m.content); setAux(src.files.filter((f) => f.name !== MAIN_FILE)); setActiveFile(MAIN_FILE); setExtra(src.extra); setExecPref(src.mode ?? 'auto'); } };
  const labNo = (l: LabEntry) => parseInt(String(l.n), 10);
  const labBlocked = (l: LabEntry) => (l.needs && cap(l.needs)?.available !== true ? `Not available on this computer: ${cap(l.needs)?.detail ?? 'requires the desktop host'}` : undefined);
  const openLab = (l: LabEntry) => gate(labNo(l), () => { setArmProg(l.prog); if (l.sim) { loadExample(l.sim); setExp('sandbox'); setPane('sim'); openWorkspace(); } else openExp(l.exp as Exp); });
  const loadExample = (id: string) => {
    const pn = practicumOfExample(id); if (pn !== null && !unlocksRef.current[pn]) { setGateFor({ n: pn, then: () => loadExample(id) }); return; }
    logEvent('example-open', pn ?? undefined, id);
    setPracticum(null);
    const ex = exampleById(id); const r = importWokwi(JSON.stringify(ex.circuit)); if (!r.ok) return; setLoadedExample(id);
    sim.stop(); sim.forgetRun(); sim.setNet({ wifi: true, broker: true }); history.apply(`Load example ${ex.name}`, () => r.circuit); bump(); setSketch(ex.sketch); setAux([]); setActiveFile(MAIN_FILE); setExtra(ex.sketches ?? {}); setExtraMode(ex.extraModes ?? {}); setExecPref('auto'); setProjectName(ex.id); setFitKey((k) => k + 1);
  };
  const d13 = useMemo(() => {
    if (exp === 'sandbox') return null;
    const c = avr.run?.channels.get('gpio.D13'); return c && c.s.n && !c.s.missingAt(c.s.n - 1) ? c.s.v[c.s.n - 1] > 2.5 : null;
  }, [exp, avr.run, avr.simNs]);
  const parts = partGraphs(sim.partChannels, (id) => sim.partRun?.channels.get(id)?.meta.unit ?? '');
  const partGraph = (g: PartGraph) => <GraphPanel key={`part-${g.key}`} title={g.title} run={sim.partRun} ids={g.ids} liveWindowS={20} height={170} />;
  const simS = Number(BigInt(avr.simNs)) / 1e9;

  return (
    <div className="app">
      <header className="topbar glass">
        <button className="brand" style={{ background: 'none', border: 0, cursor: 'pointer', padding: 0 }} onClick={() => setView('home')}>
          <img src="/icon.png" alt="" /><span>{PRODUCT.name} <small>{PRODUCT.version}</small></span>
        </button>
        {exam ? <nav className="nav-main" aria-label="Exam">
          <button className={`pill ${view === 'home' ? 'primary' : ''}`} onClick={() => setView('home')}>Practicums</button>
          {examRun.n !== null && <button className={`pill ${view === 'workspace' ? 'primary' : ''}`} onClick={continueExam}>My work</button>}
          <span className="badge">Exam mode</span>{examRun.startedAt !== null && <ExamClock startedAt={examRun.startedAt} />}
        </nav> : <nav className="nav-main" aria-label="Main">
          <button className={`pill ${view === 'home' ? 'primary' : ''}`} aria-current={view === 'home' ? 'page' : undefined} onClick={() => setView('home')}>Home</button>
          <button className={`pill ${view === 'workspace' ? 'primary' : ''}`} aria-current={view === 'workspace' ? 'page' : undefined} onClick={() => { setView('workspace'); setDrawer('none'); }}>Simulator</button>
          <button className="pill" aria-expanded={drawer === 'projects'} onClick={() => toggleDrawer('projects')}>Projects</button>
        </nav>}
        <span className="spacer" />
        {!exam && <nav className="nav-tools" aria-label="Tools">
          <button className="pill" aria-expanded={drawer === 'help'} onClick={() => toggleDrawer('help')}>Help</button>
          <button className="pill" aria-expanded={drawer === 'compilers'} onClick={() => toggleDrawer('compilers')}>Compilers{deps.some((d) => d.required && !d.installed) ? ' ●' : ''}</button>
          <button className="pill" aria-expanded={drawer === 'settings'} onClick={() => toggleDrawer('settings')}>Settings</button>
          <button className="pill" aria-expanded={drawer === 'admin'} onClick={() => toggleDrawer('admin')}>Admin</button>
          <button className="pill" aria-expanded={drawer === 'about'} onClick={() => toggleDrawer('about')}>About</button>
        </nav>}
        <button className="pill" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label={`Theme: ${theme === 'dark' ? 'chalkboard' : 'paper'}. Switch to ${theme === 'dark' ? 'paper' : 'chalkboard'}`}>Theme: {theme === 'dark' ? 'Chalkboard' : 'Paper'}</button>
        {exam ? <button className="pill primary" onClick={finishExam}>Finish exam</button> : <AccountMenu user={user} onLogOut={onSignOut} />}
      </header>

      {drawer !== 'none' && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setDrawer('none')}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <strong>{{ projects: 'Projects', help: 'Help', about: 'About', compilers: 'Compilers', settings: 'Settings', admin: 'Admin' }[drawer]}</strong>
              <button className="pill" onClick={() => setDrawer('none')}>Close</button>
            </div>
            {drawer === 'projects' && <>
              {recovery0 && <div className="recover" title={`Draft of “${recovery0.project || 'unsaved project'}” (${recovery0.generation} generation)`}>
                <span>Continue where you left off?</span>
                <button className="pill primary" onClick={() => resolveDraft(true)}>Recover draft</button>
                <button className="pill" onClick={() => resolveDraft(false)}>Discard draft</button>
              </div>}
              {draftError && <p role="alert">{draftError}</p>}
              <Projects target={projectTarget} name={projectName} sources={{ files, extra, mode: execPref }} onBlank={() => { newBlank(); setDrawer('none'); }} />
            </>}
            {drawer === 'help' && <Help />}
            {drawer === 'compilers' && <Compilers deps={deps} refresh={refreshDeps} />}
            {drawer === 'settings' && <Settings />}
            {drawer === 'admin' && <AdminPanel />}
            {drawer === 'about' && <About caps={caps} rt={rt} setRt={setRt} rm={rm} setRm={setRm} />}
          </div>
        </div>
      )}

      {view === 'home' && exam && <ExamHome running={task?.label ?? null} onStart={(n) => startExam(n)} onCustom={(q) => startExam(CUSTOM, q)} onContinue={continueExam} />}
      {examReportOpen && examRun.n !== null && <ExamReport work={examWork} onSaved={() => { examSaved.current = true; }} onClose={() => setExamReportOpen(false)} />}
      {view === 'home' && !exam && (
        <main className="wokwi-home">
          <div className="wokwi-hero">
            <div className="home-who">
              <div className="greeting-wrap"><h1 className="greeting">{greeting(user)}</h1><PenStroke /></div>
              <p className="note">{batchLabel(user.cls)}</p>
            </div>
            <div className="home-actions">
              <button className="pill primary" aria-expanded={newOpen} onClick={() => setNewOpen((v) => !v)}>+ New project</button>
              <button className="pill" onClick={() => toggleDrawer('projects')}>Open saved project</button>
              <button className="pill" onClick={() => { if (window.confirm('Start exam mode? Codes, examples and saved projects are switched off until you finish the exam. Your projects are kept.')) onExam(); }}>Exam mode</button>
              <span className="home-group" role="group" aria-label="Start with a board"><span className="note">Start with a board</span>
              {(['uno', 'esp32'] as const).map((k) => <button key={k} className="pill" aria-label={`Blank project with ${k === 'uno' ? 'Arduino UNO R3' : 'ESP32 DevKit V1'}`} onClick={() => {
                const part = k === 'uno' ? { type: 'wokwi-arduino-uno', id: 'uno', left: 0, top: 0, attrs: {} } : { type: 'wokwi-esp32-devkit-v1', id: 'esp1', left: 0, top: 0, attrs: {} };
                const r = importWokwi(JSON.stringify({ version: 1, parts: [part], connections: [] })); if (!r.ok) return;
                sim.stop(); history.apply(`New blank ${k} project`, () => r.circuit); bump(); setSketch('void setup() {\n  \n}\n\nvoid loop() {\n  \n}\n'); setAux([]); setActiveFile(MAIN_FILE); setExtra({}); setExtraMode({}); setExecPref('auto'); setProjectName('untitled-project'); setFitKey((n) => n + 1);
                setPracticum(null); setLoadedExample(null); setExp('sandbox'); setPane('sketch'); openWorkspace();
              }}>Blank · {k === 'uno' ? 'Arduino UNO R3' : 'ESP32 DevKit V1'}</button>)}
              </span>
              <span className="home-group" role="group" aria-label="Open a blink example"><span className="note">Open a blink example</span>
              <button className="pill" onClick={() => {
                loadExample('blink'); setExp('sandbox'); setPane('sketch'); openWorkspace();
              }}>Arduino UNO</button>
              <button className="pill" onClick={() => {
                loadExample('esp32'); setExp('sandbox'); setPane('sketch'); openWorkspace();
              }}>ESP32 DevKit V1</button>
              </span>
            </div>
            {newOpen && <div className="card new-project" role="group" aria-label="New project">
              <button className="pill" onClick={newBlank}>Blank project (empty circuit and code)</button>
              <label className="note">Load an example
                <select className="field" aria-label="Load an example" value="" onChange={(e) => { if (e.target.value) { loadExample(e.target.value); setNewOpen(false); setExp('sandbox'); setPane('sketch'); openWorkspace(); } }}>
                  <option value="">Choose an example…</option>{EXAMPLES.map((x) => <option key={x.id} value={x.id}>{x.name} — {x.sub}</option>)}
                </select></label>
              <label className="note">Practicum (nothing pre-built; step-by-step procedure in the Info tab)
                <select className="field" aria-label="Practicum" value="" onChange={(e) => { if (e.target.value) startPracticum(Number(e.target.value)); }}>
                  <option value="">Choose a practicum…</option>{PRACTICUMS.map((p) => <option key={p.n} value={p.n}>Practicum {p.n} — {p.title}</option>)}
                </select></label>
            </div>}
          </div>
          <h2 className="wokwi-section-title">Practicums for 25CS211 Embedded Systems</h2>
          <div className="wokwi-grid" aria-label="Lab manual practicals">
            {LAB_LIST.map((l) => (
              <button key={l.n} className="wokwi-card" disabled={!!labBlocked(l)} title={labBlocked(l)} style={labBlocked(l) ? { opacity: 0.55, cursor: 'not-allowed' } : undefined} onClick={() => openLab(l)}>
                <div className="wokwi-card-art"><span className="wokwi-chip">EXP {l.n}{locked(parseInt(String(l.n), 10)) && <><span className="sr-only"> 🔒</span><LockIcon /></>}</span><SignalTrace id={String(l.n)} /></div>
                <div className="wokwi-card-foot"><b>{l.name}</b><small>{l.sub.replace(/ · simulator$/, '')}</small></div>
              </button>
            ))}
          </div>
          <h2 className="wokwi-section-title">Engines and models</h2>
          <div className="wokwi-grid compact">
            {EXPERIMENTS.map((e) => (
              <button key={e.id} className="wokwi-card" onClick={() => openExp(e.id)}>
                <div className="wokwi-card-foot">
                  <b>{e.name}</b>
                  <small>{e.sub}</small>
                </div>
              </button>
            ))}
          </div>
        </main>
      )}

      {gateFor && <CodeGate n={gateFor.n} cls={user.cls} table={codeTable as CodeTable} onClose={() => setGateFor(null)} onUnlocked={(cls) => { const g = gateFor; unlocksRef.current = { ...unlocksRef.current, [g.n]: cls }; setUnlocks(unlocksRef.current); void saveUnlock(localStorage, codeTable as CodeTable, g.n, cls); setGateFor(null); logEvent('unlock', g.n); g.then(); }} />}
      {recordOpen && target && exportWhy === null && <RecordExport practicum={target.n} draft={draft} circuitNote={target.kind === 'program' ? PROGRAM_NOTE : undefined} cls={user.cls} defaultName={user.name} files={target.kind === 'program' ? PROGRAM_SOURCE[exp === 'arm' ? armRun!.id : exp] : [...files, ...Object.entries(extra).map(([id, content]) => ({ name: `${id}.ino`, content }))]} onClose={() => setRecordOpen(false)} />}
      {view === 'workspace' && !opened && <StartPanel draft={recovery0} onContinue={() => resolveDraft(true)} onOpen={(n) => openProject(n, projectTarget)} onAllProjects={() => setDrawer('projects')} onBlank={newBlank}
        practicums={LAB_LIST.map((l) => ({ key: String(l.n), label: String(l.n), name: l.name, disabled: labBlocked(l), locked: locked(labNo(l)) && <><span className="sr-only"> (locked)</span><LockIcon /></>, open: () => openLab(l) }))} />}
      {view === 'workspace' && opened && <main className="main wokwi-split">
          <section className="content wokwi-left" aria-label="Workspace">
            <div className="wokwi-subtabs">
              <button className={`subtab ${pane === 'sketch' ? 'on' : ''}`} onClick={() => setPane('sketch')}>sketch.ino</button>
              {Object.keys(extra).map((id) => <button key={id} className={`subtab ${pane === `sketch:${id}` ? 'on' : ''}`} onClick={() => setPane(`sketch:${id}`)} title={`Sketch that runs on board ${id}`}>{id}.ino</button>)}
              <button className={`subtab ${pane === 'sim' ? 'on' : ''}`} onClick={() => setPane('sim')}>Simulator</button>
              {!exam && <><button className={`subtab ${pane === 'diagram' ? 'on' : ''}`} onClick={() => setPane('diagram')}>diagram.json</button>
              <button className={`subtab ${pane === 'autofix' ? 'on' : ''}`} onClick={() => setPane('autofix')}>Check circuit</button></>}
              <button className={`subtab ${pane === 'info' ? 'on' : ''}`} onClick={() => setPane('info')} title="What this experiment teaches, how to run it, how it is wired and what the simulator can claim">{exam ? 'Question' : 'Info'}</button>
            </div>
            <div className="workbar">
              {exam ? <strong>{task?.label}{examRun.custom ? `: ${task?.title}` : ''}</strong> : <select className="field" aria-label="Choose an experiment" value={exp} onChange={(e) => { const id = e.target.value as Exp; gate(practicumOfExperiment(id), () => { setExp(id); setPane('sim'); }); }}>
                {EXPERIMENTS.map((e) => <option key={e.id} value={e.id}>{locked(practicumOfExperiment(e.id)) ? '🔒 ' : ''}{e.name} — {e.sub}</option>)}
              </select>}
              <span className="spacer" />
              {exam && <button className="pill primary" onClick={() => setExamReportOpen(true)}>Exam report</button>}
              {target && !exam && <>
                {exportWhy && <span className="note export-why">{exportWhy}</span>}
                <button className="pill primary" disabled={exportWhy !== null} onClick={() => setRecordOpen(true)} title={exportWhy ?? 'Fill the practicum record and append your circuit and code'}>Export record</button>
              </>}
            </div>
            {pane === 'sketch' && (() => {
              const cur = activeFile === MAIN_FILE ? { name: MAIN_FILE, content: sketch } : aux.find((f) => f.name === activeFile) ?? { name: MAIN_FILE, content: sketch };
              const setCur = (v: string) => (cur.name === MAIN_FILE ? setSketch(v) : setAux((a) => a.map((f) => (f.name === cur.name ? { ...f, content: v } : f))));
              const errHere = sim.error && (!sim.error.file || sim.error.file === cur.name) ? sim.error.line : 0;
              const addFile = () => { const n = newFile.trim(); if (!validFileName(n) || files.some((f) => f.name.toLowerCase() === n.toLowerCase())) return; setAux((a) => [...a, { name: n, content: /\.(h|hpp)$/i.test(n) ? '#pragma once\n\n' : /\.ino$/i.test(n) ? '' : '#include <Arduino.h>\n\n' }]); setActiveFile(n); setNewFile(''); };
              return (
              <div className="editor sketch-pane">
                <div className="toolbar">
                  <label className="note exec">Execution
                    <select className="field" data-auto="" aria-label="Execution mode" value={execPref} onChange={(e) => setExecPref(e.target.value as ExecMode | 'auto')}>
                      <option value="auto">Automatic — the real compiler when installed</option>
                      <option value={primaryBoard === 'uno' ? 'avr' : 'wasm'}>{MODE_LABEL[primaryBoard === 'uno' ? 'avr' : 'wasm']}</option>
                      <option value="interp">{MODE_LABEL.interp}</option>
                    </select></label>
                  <span className="spacer" />
                  {!exam && <select className="field" data-auto="" aria-label="Load an example" value="" onChange={(e) => { if (e.target.value) { loadExample(e.target.value); setExp('sandbox'); } }}>
                    <option value="">Load example…</option>{EXAMPLES.map((x) => <option key={x.id} value={x.id}>{x.name} — {x.sub}</option>)}
                  </select>}
                </div>
                <div className="toolbar file-tabs" role="tablist" aria-label="Project files">
                  {files.map((f) => <span key={f.name} style={{ display: 'inline-flex', alignItems: 'center' }}>
                    <button role="tab" aria-selected={f.name === cur.name} className={`subtab ${f.name === cur.name ? 'on' : ''}`} onClick={() => setActiveFile(f.name)}>{f.name}</button>
                    {f.name !== MAIN_FILE && <button className="pill" style={{ padding: '0 6px' }} title={`Delete ${f.name}`} aria-label={`Delete ${f.name}`} onClick={() => { setAux((a) => a.filter((x) => x.name !== f.name)); if (activeFile === f.name) setActiveFile(MAIN_FILE); }}>✕</button>}
                  </span>)}
                  <input className="field" style={{ width: 130, padding: '2px 6px', fontSize: 12 }} aria-label="New file name" placeholder="new file (.cpp .h .ino)" value={newFile} onChange={(e) => setNewFile(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addFile(); }} />
                  <button className="pill" onClick={addFile} disabled={!validFileName(newFile.trim()) || files.some((f) => f.name.toLowerCase() === newFile.trim().toLowerCase())}>+ File</button>
                </div>
                <SketchEditor file={cur.name} value={cur.content} onChange={setCur} errorLine={errHere || (cur.name === MAIN_FILE && sketchErr && !(sketchErr as { board?: string }).board ? sketchErr.line : 0)} />
                <p className={`note sketch-status ${sketchErr || sim.error || !chosen.available ? 'bad' : 'ok'}`} role="status">
                  {startWaiting ? 'Checking the compilers…' : sim.building ? 'Compiling…' : sim.error ? `${sim.error.line > 0 || sim.error.file ? 'Compile error' : 'Error'} — ${sim.error.file ? `${sim.error.file}:` : ''}${sim.error.line ? `${sim.error.line}: ` : ''}${sim.error.message}`
                    : !chosen.available ? (chosen.note ?? 'This execution mode is not available.') : sketchErr ? `Compile error — ${sketchErr.message}${(caps2.avr && primaryBoard === 'uno') || (caps2.wasm && primaryBoard === 'esp32') ? ' · The interpreter supports only a subset of C++. Set Execution to the real compiler to run this code.' : ''}` : `Ready · ${MODE_LABEL[mode]}. ▶ Start ${mode === 'interp' ? 'runs' : 'compiles and runs'} it.`}
                </p>
                {deps.some((d) => d.required && !d.installed && d.forModes.includes(primaryBoard === 'uno' ? 'avr' : 'wasm')) && <p className="note" role="note">The real compiler for this board is not installed yet. <button className="pill" onClick={() => toggleDrawer('compilers')}>Download compilers…</button> (one time, then fully offline)</p>}
                {chosen.note && chosen.available && <p className="note" role="note">{chosen.note}</p>}
                {sim.notes.length > 0 && <pre className="note mono" role="status">{sim.notes.join('\n')}</pre>}
              </div>); })()}
            {pane.startsWith('sketch:') && Object.hasOwn(extra, pane.slice(7)) && (() => { const id = pane.slice(7); const mf = modeFor(id); const kind = kindOf(id); const e2 = mf.mode === 'interp' ? checkSketch(extra[id], boardOf(id)) : null; return (
              <div className="editor sketch-pane">
                <div className="toolbar"><strong>{id}.ino</strong><span className="note">Runs on board “{id}” ({kind === 'uno' ? 'Arduino UNO' : 'ESP32'})</span><span className="spacer" />
                  <label className="note exec">Execution
                    <select className="field" data-auto="" aria-label={`Execution mode of ${id}`} value={extraMode[id] ?? 'auto'} onChange={(e) => setExtraMode((m) => ({ ...m, [id]: e.target.value as ExecMode | 'auto' }))}>
                      <option value="auto">Automatic — the real compiler when installed</option>
                      <option value={kind === 'uno' ? 'avr' : 'wasm'}>{MODE_LABEL[kind === 'uno' ? 'avr' : 'wasm']}</option>
                      <option value="interp">{MODE_LABEL.interp}</option>
                    </select></label></div>
                <SketchEditor file={`${id}.ino`} value={extra[id]} onChange={(v) => setExtra((x) => ({ ...x, [id]: v }))} errorLine={e2?.line || 0} />
                <p className={`note sketch-status ${e2 || !mf.available ? 'bad' : 'ok'}`} role="status">{e2 ? `Compile error — ${e2.message}` : !mf.available ? (mf.note ?? 'This execution mode is not available.') : `Ready · ${MODE_LABEL[mf.mode]}. This board starts together with the main sketch.`}</p>
                {mf.note && mf.available && <p className="note" role="note">{mf.note}</p>}
              </div>); })()}
            {pane === 'diagram' && <CircuitView history={history} rev={rev} bump={bump} d13High={d13} mode="editor" onApplied={() => setFitKey((k) => k + 1)} />}
            {pane === 'autofix' && <AutoFixPanel history={history} rev={rev} bump={bump} />}
            {pane === 'info' && <InfoTab infoKey={infoKeyFor(exp, loadedExample, armProg)} practicum={practicum} exam={exam} custom={exam ? examRun.custom : undefined} />}
            {pane === 'sim' && <>
            {exp === 'sandbox' && <>
              <div className="section"><h3>Serial Monitor</h3>
                <div className="card">
                  <div className="row"><span className="status num">{sim.status === 'idle' ? 'Stopped' : sim.status === 'error' ? 'Stopped (error)' : `${sim.status === 'paused' ? 'Paused' : 'Running'} · ${sim.timeS.toFixed(2)} s`}</span>
                    <span className="spacer" /><button className="pill" onClick={sim.clearSerial}>Clear</button></div>
                  {sim.error && <p className="note" role="alert" style={{ color: '#ff5252', fontWeight: 600 }}>{sim.error.message}</p>}
                  <SerialLog text={sim.serial} label="Serial monitor output" empty="Serial output appears here while the sketch runs (Serial.print / Serial.println)." />
                  <form className="row" style={{ marginTop: 6 }} onSubmit={(e) => { e.preventDefault(); if (sim.status === 'running' || sim.status === 'paused') { sim.serialIn(serialLine + (lineEnd === 'nl' ? '\n' : '')); setSerialLine(''); } }}>
                    <input className="field" style={{ flex: 1, minWidth: 80 }} aria-label="Serial input" placeholder={sim.status === 'running' ? 'Type to send to Serial.read() / Serial.parseInt() …' : 'Start the simulation to send input'} value={serialLine} onChange={(e) => setSerialLine(e.target.value)} disabled={sim.status !== 'running' && sim.status !== 'paused'} />
                    <select className="field" style={{ width: 'auto' }} aria-label="Line ending" value={lineEnd} onChange={(e) => setLineEnd(e.target.value as 'none' | 'nl')}><option value="none">No line ending</option><option value="nl">Newline</option></select>
                    <button className="pill" type="submit" disabled={sim.status !== 'running' && sim.status !== 'paused'}>Send</button>
                  </form>
                  {(usesNet || usesFlash) && <div className="row" style={{ marginTop: 6, flexWrap: 'wrap', gap: 10 }}>
                    {usesNet && <><label className="note"><input type="checkbox" checked={sim.net.wifi} onChange={(e) => sim.setNet({ wifi: e.target.checked })} /> Wi-Fi access point up</label>
                      <label className="note"><input type="checkbox" checked={sim.net.broker} onChange={(e) => sim.setNet({ broker: e.target.checked })} /> MQTT broker up</label></>}
                    {usesFlash && <button className="pill" onClick={() => { sim.eraseFlash(); }} title="Forget everything the sketch saved with Preferences (simulated flash; it is never written to disk)">Erase simulated flash</button>}
                  </div>}
                  {usesNet && <details className="note" open={sim.mqtt.length > 0} style={{ marginTop: 6 }}><summary>MQTT traffic (simulated broker — nothing leaves this computer)</summary>
                    <pre className="serial-mon mono" aria-label="MQTT traffic" style={{ maxHeight: 130 }}>{sim.mqtt.length ? sim.mqtt.map((m) => `${(m.tUs / 1e6).toFixed(2)}s ${m.dir === 'inject' ? 'you → broker' : m.dir === 'deliver' ? 'broker → ' + m.client : m.client} ${m.dir}${m.topic ? ' ' + m.topic : ''}${m.payload ? ' ' + m.payload : ''}`).join('\n') : 'No MQTT traffic yet.'}</pre>
                    <form className="row" onSubmit={(e) => { e.preventDefault(); sim.mqttInject(mqttTopic, mqttBody); }}>
                      <input className="field" style={{ flex: 1 }} aria-label="MQTT topic" value={mqttTopic} onChange={(e) => setMqttTopic(e.target.value)} /><input className="field" style={{ flex: 1 }} aria-label="MQTT payload" value={mqttBody} onChange={(e) => setMqttBody(e.target.value)} />
                      <button className="pill" type="submit" disabled={sim.status !== 'running' && sim.status !== 'paused'}>Publish to board</button></form></details>}
                  {(sim.view?.warnings.length ?? 0) > 0 && <ul className="diag">{sim.view!.warnings.map((w, i) => <li key={i} className="warning">{w}</li>)}</ul>}
                  <p className="note" role="note"><strong>Execution: {sim.engine ? MODE_SHORT[sim.engine === 'avr-gcc' ? 'avr' : sim.engine === 'wasm' ? 'wasm' : 'interp'] : MODE_SHORT[mode]}.</strong>{' '}
                    {sim.engine === 'avr-gcc' ? 'Your sketch was compiled by the real avr-gcc and its firmware runs on an ATmega328P emulator.'
                      : sim.engine === 'wasm' ? 'Your sketch was compiled by a real C++ compiler (clang) against the LES Arduino-ESP32 compatibility layer and runs as WebAssembly. This is not ESP32 machine code; every hardware call goes through the simulator.'
                      : sim.engine === 'interpreter' ? 'Your sketch is run by the built-in interpreter, which supports only a subset of C++. It is not compiled.'
                      : `${MODE_LABEL[mode]}.`}
                    {' '}The circuit around the program (voltages, parts, sensors, buses) is simulated (source: behavioral). A part only reacts if it is actually wired.</p>
                  {sim.notes.length > 0 && <pre className="note mono" role="status">{sim.notes.join('\n')}</pre>}
                </div>
              </div>
              {sim.plotChannels.length > 0 && <GraphPanel title="Serial Plotter (numbers printed on Serial, per line)" run={sim.plotRun} ids={sim.plotChannels.slice(0, 8)} liveWindowS={20} height={170} />}
              <GraphPanel title="GPIO voltages (simulated)" run={sim.run} ids={sim.channels.slice(0, 8)} stepped liveWindowS={10} height={190} />
              {parts.main.map(partGraph)}
              {parts.more.length > 0 && <button className="pill more-graphs" onClick={() => setMoreGraphs(!moreGraphs)} aria-expanded={moreGraphs}>{moreGraphs ? 'Show fewer graphs' : 'Show more graphs'}</button>}
              {moreGraphs && parts.more.map(partGraph)}
              {sim.partChannels.length > 0 && <p className="note">Part measurements are simulated. Channels marked “(manual)” are values you set, not measurements.</p>}
            </>}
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
                  <details className="note"><summary>Details</summary>Bundled blink firmware compiled with {BLINK_TOOLCHAIN} and executed instruction by instruction by avr8js. Before the firmware sets the pin as an output it is floating and shown as unknown. Student firmware compilation is disabled until sandboxing exists.</details>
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
            {exp === 'arm' && <ArmView onProgram={(id, ran, out) => setArmRun({ id, ran, out })} key={`${armProg ?? 'exp07'}:${Object.keys(unlocks).join(',')}`} allowed={(f) => !locked(practicumOfFixture(f))} initial={armProg} available={cap('arm')} qemu={cap('arm-qemu')} />}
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
            </>}
          </section>
          <aside className="wokwi-canvas" aria-label="Live circuit">
            <CircuitView history={history} rev={rev} bump={bump} d13High={d13} mode="canvas" sim={exp === 'sandbox' ? sim.view : null} controls={sim.controls} onPress={sim.press} onValue={sim.setValue} fitKey={fitKey}
              toolbarLeft={exp === 'sandbox' ? <>
                {sim.status === 'running'
                  ? <button className="pill start" onClick={sim.pause} aria-label="Pause simulation">Pause</button>
                  : <button className="pill start" onClick={() => { if (sim.status === 'error') sim.stop(); if (capsReady) sim.start(); else setStartWaiting(true); }} aria-label="Start simulation" disabled={((capsReady && (!!sketchErr || !chosen.available)) || sim.building || startWaiting) && sim.status !== 'paused'} title={!chosen.available ? (chosen.note ?? 'This execution mode is not available') : sketchErr ? sketchErr.message : `Compile and run (${MODE_SHORT[mode]})`}>{sim.building ? 'Compiling…' : `▶ ${sim.status === 'paused' ? 'Resume' : 'Start'}`}</button>}
                <button className="pill" onClick={sim.stop} disabled={sim.status === 'idle' && !sim.building} aria-label="Stop simulation">Stop</button>
                <span className={`badge sim-state ${sim.status}`} role="status">{sim.status === 'running' ? `● ${sim.timeS.toFixed(1)} s` : sim.status === 'paused' ? 'paused' : sim.status === 'error' ? 'error' : 'stopped'}</span>
                <select className="field" data-auto="" aria-label="Simulation speed" value={sim.speed} onChange={(e) => sim.setSpeed(Number(e.target.value))}>
                  {[0.25, 0.5, 1, 2, 5, 10].map((v) => <option key={v} value={v}>{v}×</option>)}
                </select>
              </> : null} />
          </aside>
        </main>}

      <footer className="statusbar glass" role="contentinfo">
        <span className="credit">{PRODUCT.credit}</span><span>{PRODUCT.name} {PRODUCT.version}</span>
        <span className="spacer" /><span>{inTauri() ? 'Desktop host connected' : 'Browser preview — host features unavailable'}</span><span>{sync || 'Offline · no telemetry is sent'}</span>
      </footer>
    </div>
  );
}

const LockIcon = () => <svg className="lock" viewBox="0 0 16 16" width={14} height={14} aria-hidden="true"><path d="M3.2 7.3C6 6.8 10 7 12.9 7.2c.3 2.200.2 4.500-.1 6.500-3 .4-6.600.4-9.500.1-.3-2.100-.3-4.500-.1-6.500Z" /><path d="M5.300 7C5 4.300 6 2.300 8.100 2.300S11 4.200 10.700 6.900" /></svg>;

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

function About({ caps, rt, setRt, rm, setRm }: { caps: Capability[]; rt: string; setRt: (v: string) => void; rm: string; setRm: (v: string) => void }) {
  return (
    <div className="card about">
      <h2 style={{ margin: 0 }}>{PRODUCT.name} ({PRODUCT.short})</h2>
      <p><strong>{PRODUCT.credit}</strong> · version {PRODUCT.version}<br />{PRODUCT.tagline}</p>
      <p className="note">Pre-alpha prototype. Not affiliated with or endorsed by any university or by Wokwi; diagram.json support is a documented subset. Numerical models are not certified hardware measurements.</p>
      {localeFix?.replaced && <p className="note" data-locale-fix="">System locale "{localeFix.original ?? '(none)'}" is not a valid language tag; number formatting uses {localeFix.language}.</p>}
      <section className="author" aria-label="About the author"><h3>About the author</h3><p className="author-name">{AUTHOR.name}</p><PenStroke /><ul>{AUTHOR.roles.map((r) => <li key={r}>{r}</li>)}</ul></section>
      <h3>Display settings</h3>
      <div className="row">
        <button className={`pill ${rt === 'true' ? 'on' : ''}`} aria-pressed={rt === 'true'} onClick={() => setRt(rt === 'true' ? 'false' : 'true')}>Reduce transparency</button>
        <button className={`pill ${rm === 'true' ? 'on' : ''}`} aria-pressed={rm === 'true'} onClick={() => setRm(rm === 'true' ? 'false' : 'true')}>Reduce motion</button>
      </div>
      <details><summary>Engines on this machine</summary>
        <table className="table"><tbody>{caps.map((c) => <tr key={c.id}><td>{c.id}</td><td>{c.available ? 'available' : 'unavailable'}</td><td className="note">{c.detail}</td></tr>)}</tbody></table></details>
      <h3>Third-party</h3><p className="note">avr8js (MIT), uPlot (MIT), React (MIT), Tauri (MIT/Apache-2.0), Gochi Hand and Patrick Hand fonts (SIL OFL 1.1). External tools (compilers, Python, QEMU, GHDL, ngspice) are unmodified and invoked as separate programs; the full Windows installer includes them with their licence texts.</p>
    </div>);
}

type DepStatus = { id: string; name: string; version: string; purpose: string; required: boolean; needs: string[]; installed: boolean; cached: boolean; downloadBytes: number; installedBytes: number; forModes: string[] };
const mb = (n: number) => `${Math.round(n / 1e6)} MB`;
function Compilers({ deps, refresh }: { deps: DepStatus[]; refresh: () => void }) {
  const [busy, setBusy] = useState<string | null>(null); const [log, setLog] = useState<string[]>([]);
  const todo = deps.filter((d) => d.required && !d.installed);
  const need = todo.reduce((a, d) => a + (d.cached ? 0 : d.downloadBytes), 0);
  const run = async (ids: string[]) => {
    setLog([]);
    for (const id of ids) {
      setBusy(id);
      try { const r = await call<string>('deps_install', { id }); setLog((l) => [...l, `✓ ${r}`]); }
      catch (e) { setLog((l) => [...l, `✗ ${id}: ${String(e)}`]); setBusy(null); refresh(); return; }
    }
    setBusy(null); refresh();
  };
  if (!inTauri()) return <p className="note">Compilers are managed by the desktop app.</p>;
  return <div>
    <p className="note">The full Windows installer already contains everything below. In other builds, the pinned official releases are downloaded <b>once</b> from their publishers, verified against a SHA-256 checksum before they are unpacked, and kept in a local cache. After that, building works offline. Only these fixed files are fetched; no project data is ever sent.</p>
    <table className="mono" style={{ width: '100%', fontSize: 12 }}><thead><tr><th align="left">Component</th><th align="left">Needed for</th><th align="right">Download</th><th align="left">State</th></tr></thead><tbody>
      {deps.map((d) => <tr key={d.id}><td>{d.name} <span className="note">{d.version}</span></td><td>{d.forModes.map((m) => ({ avr: 'UNO', wasm: 'ESP32', arm: 'ARM', vhdl: 'VHDL', analog: 'RC circuit' }[m] ?? m)).join(', ')}{d.required ? '' : ' (optional)'}</td><td align="right">{mb(d.downloadBytes)}</td><td>{busy === d.id ? 'installing…' : d.installed ? 'installed' : <>{d.cached ? 'cached (offline install)' : 'not installed'}{!d.required && <>{' '}<button className="pill" disabled={!!busy} aria-label={`Install ${d.name}`} onClick={() => run([d.id])}>Install</button></>}</>}</td></tr>)}
    </tbody></table>
    <p>
      <button className="pill primary" disabled={!!busy || todo.length === 0} onClick={() => run(todo.map((d) => d.id))}>{todo.length === 0 ? 'All required compilers installed' : `Download and install (${mb(need)})`}</button>
      {' '}<button className="pill" disabled={!!busy} onClick={refresh}>Re-check</button>
    </p>
    {busy && <p className="note" role="status">Installing {busy}… this can take a few minutes. You can keep using the interpreter meanwhile.</p>}
    {log.length > 0 && <pre className="note mono" role="status">{log.join('\n')}</pre>}
  </div>;
}
