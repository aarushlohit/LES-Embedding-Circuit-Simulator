// Circuit canvas + diagram.json editor over ONE canonical graph with ONE transactional history.
// Canvas edits regenerate JSON; JSON edits apply only after validation, as a single undoable transaction.
// Wiring: press a pin and DRAG to another pin (snaps, highlights). Click-then-click also works. Part artwork is LES's own, not Wokwi's.
import { readouts, KIND_LABEL } from './partInfo.ts';
import { hasStep, nudged, liveAttr, nextE12, type StepSpec } from './attrStep.ts';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { importWokwi, exportWokwi, type Circuit, type Diagnostic, type PinRef } from '../../../packages/circuit/index.ts';
import { routeFromDrag, routePoints, polylinePath } from './wireRoute.ts';
import { moveComponent, addWire, removeWire, addComponent, removeComponent, setAttr } from '../../../packages/circuit/edit.ts';
import { REGISTRY } from '../../../packages/circuit/registry.ts';
import type { History } from '../../../packages/circuit/history.ts';
import { solve, emptyDrive, isMcu, type Controls, type PartState } from '../../../packages/sim/world.ts';
import { geometry, PartArt, SLIDER, sliderY, type Dir } from './parts.tsx';

const PALETTE: { type: string; label: string }[] = [
  { type: 'wokwi-arduino-uno', label: 'Arduino UNO' }, { type: 'wokwi-esp32-devkit-v1', label: 'ESP32' }, { type: 'wokwi-led', label: 'LED' }, { type: 'wokwi-rgb-led', label: 'RGB LED' }, { type: 'wokwi-7segment', label: '7-Segment' }, { type: 'wokwi-lcd1602', label: 'LCD 16x2' },
  { type: 'wokwi-resistor', label: 'Resistor' }, { type: 'wokwi-pushbutton', label: 'Button' }, { type: 'wokwi-potentiometer', label: 'Potentiometer' },
  { type: 'wokwi-buzzer', label: 'Buzzer' }, { type: 'wokwi-servo', label: 'Servo' }, { type: 'les-dc-motor', label: 'DC Motor' }, { type: 'les-npn', label: 'NPN Transistor' },
  { type: 'les-diode', label: 'Diode' }, { type: 'les-capacitor', label: 'Capacitor' }, { type: 'les-soil-moisture', label: 'Soil Sensor' }, { type: 'wokwi-ntc-temperature-sensor', label: 'Temp Sensor' },
  { type: 'les-nmos', label: 'N-MOSFET' }, { type: 'les-tmp36', label: 'TMP36' }, { type: 'les-vibration', label: 'Vibration' }, { type: 'les-bmp280', label: 'BMP280 (I2C)' }, { type: 'les-sht31', label: 'SHT31 (I2C)' }, { type: 'les-counter4', label: 'FPGA Counter' }, { type: 'les-signal-gen', label: 'Signal Gen' },
];
const WIRE_COLORS: Record<string, string> = { green: '#2fb344', red: '#e5484d', black: '#3a3a3c', blue: '#2f7bff', yellow: '#e6b800' };
const OX = 200, OY = 220, SNAP = 13, GRID = 10;
type View = { x: number; y: number; w: number; h: number };
type Gesture =
  | { t: 'pan'; sx: number; sy: number; vx: number; vy: number; cw: number }
  | { t: 'part'; id: string; dx: number; dy: number }
  | { t: 'wire'; from: PinRef; sx: number; sy: number; moved: boolean; path: [number, number][] }
  | { t: 'knob'; id: string } | { t: 'slider'; id: string; type: string; x0: number };
export type SimView = { parts: Record<string, PartState>; warnings: string[]; running: boolean; volts?: Map<string, number> };

const outDir = (d: Dir): [number, number] => (d === 'up' ? [0, -1] : d === 'down' ? [0, 1] : d === 'left' ? [-1, 0] : [1, 0]);
/** A pin's natural exit direction, unless that points away from the other end — then leave along the dominant axis toward it (no loops). */
function exitDir(d: Dir, vx: number, vy: number): [number, number] {
  const [dx, dy] = outDir(d); if (dx * vx + dy * vy >= -4) return [dx, dy];
  return Math.abs(vx) > Math.abs(vy) ? [Math.sign(vx), 0] : [0, Math.sign(vy) || 1];
}
function wirePath(a: [number, number, Dir], b: [number, number, Dir]): string {
  const [ax, ay, ad] = a, [bx, by, bd] = b; const k = Math.min(70, Math.max(24, Math.hypot(bx - ax, by - ay) / 2.2));
  const [adx, ady] = exitDir(ad, bx - ax, by - ay), [bdx, bdy] = exitDir(bd, ax - bx, ay - by);
  return `M${ax} ${ay} C${ax + adx * k} ${ay + ady * k} ${bx + bdx * k} ${by + bdy * k} ${bx} ${by}`;
}

export function CircuitView({ history, rev, bump, d13High, mode = 'both', sim, controls, onPress, onValue, toolbarLeft, fitKey, onApplied }: {
  history: History<Circuit>; rev: number; bump: () => void; d13High: boolean | null; mode?: 'both' | 'canvas' | 'editor';
  sim?: SimView | null; controls?: Controls; onPress?: (id: string, down: boolean) => void; onValue?: (id: string, v: number) => void; toolbarLeft?: ReactNode; fitKey?: number; /** called after diagram.json was applied (the canvas re-fits to the new circuit) */ onApplied?: () => void;
}) {
  const c = history.state;
  const [text, setText] = useState(() => exportWokwi(c));
  const [dirty, setDirty] = useState(false);
  const [diags, setDiags] = useState<Diagnostic[]>([]);
  const [armed, setArmed] = useState<PinRef | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [selPart, setSelPart] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [wireColor, setWireColor] = useState('green');
  const [cursor, setCursor] = useState<[number, number] | null>(null);
  const [hover, setHover] = useState<PinRef | null>(null); const [hoverPart, setHoverPart] = useState<string | null>(null);
  const [wiring, setWiring] = useState<PinRef | null>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, w: 900, h: 600 });
  const [err, setErr] = useState('');
  const svg = useRef<SVGSVGElement>(null); const gesture = useRef<Gesture | null>(null);
  const ownCtl = useMemo<Controls>(() => ({ pressed: new Set<string>(), values: {} }), []);
  const ctl = controls ?? ownCtl;

  useEffect(() => { if (!dirty) setText(exportWokwi(history.state)); }, [rev]); // eslint-disable-line react-hooks/exhaustive-deps

  const tx = (label: string, fn: (s: Circuit) => Circuit) => {
    if (dirty) { setErr('Apply or revert the JSON edits first — one canonical circuit, no competing edits.'); return; }
    try { history.apply(label, fn); setErr(''); bump(); } catch (e) { setErr(`${label} rejected: ${(e as Error).message}`); }
  };
  const apply = () => {
    const r = importWokwi(text); setDiags(r.diagnostics);
    if (!r.ok) { setErr('JSON not applied: the last valid circuit is preserved.'); return; }
    history.apply('Apply diagram.json', () => r.circuit); setDirty(false); setErr(''); bump(); onApplied?.();
  };

  // ---- geometry helpers
  const comp = (id: string) => c.components.find((x) => x.id === id);
  // Nearest free grid spot to the middle of the view, so a newly added part never lands on top of another part.
  const freeSpot = (type: string): [number, number] => {
    const g = geometry(type); const cx = view.x + view.w / 2 - OX - g.w / 2, cy = view.y + view.h / 2 - OY - g.h / 2;
    const boxes = c.components.map((k) => { const kg = geometry(k.externalType); const [l, t] = pos(k.id); return { l: l - 14, t: t - 22, r: l + kg.w + 14, b: t + kg.h + 24 }; });
    const free = (x: number, y: number) => !boxes.some((b) => x < b.r && x + g.w > b.l && y < b.b && y + g.h > b.t);
    // nearest free spot that is fully inside the visible area (so the new part is never clipped off-screen); if the view is too crowded, nearest free spot anywhere
    const visible = (x: number, y: number) => x >= view.x - OX + 8 && y >= view.y - OY + 28 && x + g.w <= view.x + view.w - OX - 8 && y + g.h <= view.y + view.h - OY - 8;
    for (const needVisible of [true, false]) for (let ring = 0; ring <= 40; ring++) for (let dx = -ring; dx <= ring; dx++) for (let dy = -ring; dy <= ring; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
      const x = Math.round(cx / GRID) * GRID + dx * 3 * GRID, y = Math.round(cy / GRID) * GRID + dy * 3 * GRID;
      if (free(x, y) && (!needVisible || visible(x, y))) return [x, y];
    }
    return [Math.round(cx / GRID) * GRID, Math.round(cy / GRID) * GRID];
  };
  const pos = (id: string): [number, number] => { const k = comp(id)!; return drag?.id === id ? [drag.x, drag.y] : [k.left, k.top]; };
  const pinAt = (r: PinRef): [number, number, Dir] | null => {
    const k = comp(r.component); if (!k) return null; const p = geometry(k.externalType).pins[r.pin]; if (!p) return null; const [l, t] = pos(k.id);
    return [OX + l + p[0], OY + t + p[1], p[2]];
  };
  const toSvg = (e: { clientX: number; clientY: number }): [number, number] => {
    const pt = svg.current!.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const q = pt.matrixTransform(svg.current!.getScreenCTM()!.inverse()); return [q.x, q.y];
  };
  const nearestPin = (x: number, y: number, ignore?: PinRef): PinRef | null => {
    let best: PinRef | null = null, bd = SNAP;
    for (const k of c.components) for (const pin of Object.keys(geometry(k.externalType).pins)) {
      if (ignore && ignore.component === k.id && ignore.pin === pin) continue;
      const p = pinAt({ component: k.id, pin }); if (!p) continue; const d = Math.hypot(p[0] - x, p[1] - y); if (d < bd) { bd = d; best = { component: k.id, pin }; }
    }
    return best;
  };
  const finishWire = (from: PinRef, to: PinRef, route: string[] = []) => {
    if (from.component === to.component && from.pin === to.pin) return;
    tx(`Wire ${from.component}:${from.pin} → ${to.component}:${to.pin}`, (s) => addWire(s, from, to, wireColor, route));
  };
  const fit = () => {
    if (!c.components.length) { setView({ x: 0, y: 0, w: 900, h: 600 }); return; }
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const k of c.components) { const g = geometry(k.externalType); x0 = Math.min(x0, OX + k.left - 30); y0 = Math.min(y0, OY + k.top - 110); x1 = Math.max(x1, OX + k.left + g.w + 30); y1 = Math.max(y1, OY + k.top + g.h + 130); }
    const el = svg.current; const ar = el && el.clientHeight ? el.clientWidth / el.clientHeight : 1.5; let w = Math.max(x1 - x0, 300), h = Math.max(y1 - y0, 200);
    if (w / h < ar) w = h * ar; else h = w / ar; setView({ x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2, w, h });
  };
  useEffect(() => { fit(); }, [fitKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- electrical state for display: the simulation's, or a static solve of the circuit with the board's pin 13 as driven by firmware (blink experiment)
  const mcu = c.components.find((x) => isMcu(x.externalType));
  const staticSol = useMemo(() => solve(c, mcu && d13High !== null ? { [`${mcu.id}:13`]: { ...emptyDrive(), mode: 'out', level: d13High ? 1 : 0 } } : {}, ctl), [c, d13High, mcu, ctl, rev, sim === null || sim === undefined ? 0 : 1, ctl.pressed.size, JSON.stringify(ctl.values)]); // eslint-disable-line react-hooks/exhaustive-deps
  // Stopped = nothing is driven: a motor never spins from the static solve or from its manual override until a run is started.
  const parts = sim?.parts ?? Object.fromEntries(Object.entries(staticSol.parts).map(([k, v]) => [k, v && (v as { motor?: object }).motor ? { ...v, motor: { ...(v as { motor: object }).motor, speed: 0, mA: 0 } } : v])) as typeof staticSol.parts; const warnings = sim?.warnings ?? staticSol.warnings;

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName; if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (dirty) return; if (e.shiftKey) history.redo(); else history.undo(); bump(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); if (!dirty) { history.redo(); bump(); } }
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { tx(`Delete wire ${sel}`, (s) => removeWire(s, sel)); setSel(null); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selPart) { tx(`Delete ${selPart}`, (s) => removeComponent(s, selPart)); setSelPart(null); }
      if (e.key === 'Escape') { setArmed(null); setSel(null); setSelPart(null); setShowAdd(false); setWiring(null); gesture.current = null; }
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });

  // ---- pointer gestures (all captured on the svg so drags never get lost)
  const begin = (e: React.PointerEvent, g: Gesture) => { gesture.current = g; svg.current?.setPointerCapture(e.pointerId); };
  const onMove = (e: React.PointerEvent) => {
    const g = gesture.current; const [x, y] = toSvg(e);
    if (!g) { setCursor(armed ? [x, y] : null); return; }
    if (g.t === 'pan') { const k = view.w / g.cw; setView({ ...view, x: g.vx - (e.clientX - g.sx) * k, y: g.vy - (e.clientY - g.sy) * k }); }
    else if (g.t === 'part') { setDrag({ id: g.id, x: Math.round((x - OX - g.dx) / GRID) * GRID, y: Math.round((y - OY - g.dy) / GRID) * GRID }); }
    else if (g.t === 'wire') { if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) > 4) { g.moved = true; setWiring(g.from); setArmed(null); } g.path.push([x, y]); setCursor([x, y]); setHover(nearestPin(x, y, g.from)); }
    else if (g.t === 'knob') { const k = comp(g.id)!; const [l, t] = pos(k.id); const cx = OX + l + 40, cy = OY + t + 30; let deg = (Math.atan2(x - cx, -(y - cy)) * 180) / Math.PI; deg = Math.max(-135, Math.min(135, deg)); onValue?.(g.id, Math.round(((deg + 135) / 270) * 1023)); }
    else if (g.t === 'slider') { const [lo, hi] = SLIDER.ranges[g.type]; const f = Math.max(0, Math.min(1, (x - g.x0) / SLIDER.w)); onValue?.(g.id, Math.round(lo + f * (hi - lo))); }
  };
  const onUp = (e: React.PointerEvent) => {
    const g = gesture.current; gesture.current = null; try { svg.current?.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    if (!g) return;
    if (g.t === 'part' && drag) { const d = drag; setDrag(null); const k = comp(d.id); if (k && (k.left !== d.x || k.top !== d.y)) tx(`Move ${d.id}`, (s) => moveComponent(s, d.id, d.x, d.y)); }
    else if (g.t === 'wire') {
      if (g.moved) { const [x, y] = toSvg(e); const to = nearestPin(x, y, g.from); setWiring(null); setCursor(null); setHover(null); if (to) { const a = pinAt(g.from), b = pinAt(to); finishWire(g.from, to, a && b ? routeFromDrag([[a[0], a[1]], ...g.path, [b[0], b[1]]]) : []); } }
      else { if (armed && !(armed.component === g.from.component && armed.pin === g.from.pin)) { const a = armed; setArmed(null); setCursor(null); finishWire(a, g.from); } else setArmed(armed ? null : g.from); }
    }
  };
  const onWheel = (e: React.WheelEvent) => {
    const [x, y] = toSvg(e); const k = e.deltaY > 0 ? 1.12 : 1 / 1.12; const w = Math.max(160, Math.min(4000, view.w * k)); const s = w / view.w;
    setView({ x: x - (x - view.x) * s, y: y - (y - view.y) * s, w, h: view.h * s });
  };

  const stepOf = (sc: StepSpec, k?: string) => hasStep(sc) || (k === 'value' && selComp?.externalType === 'wokwi-resistor');
  /** Edits of a part's live quantity (pot position, temperature, moisture, vibration level) also update the running simulation: its runtime control value would otherwise shadow the attribute. */
  const commitAttr = (c0: { id: string; externalType: string }, k: string, value: string) => {
    tx(`Set ${c0.id}.${k}`, (st) => setAttr(st, c0.id, k, value));
    if (liveAttr(c0.externalType) === k && value.trim() !== '' && Number.isFinite(Number(value))) onValue?.(c0.id, Number(value));
  };
  const nudge = (k: string, sc: StepSpec, dir: 1 | -1) => { const c0 = selPart ? comp(selPart) : undefined; if (!c0) return; const cur = String(c0.attrs[k] ?? sc.default ?? ''); const next = c0.externalType === 'wokwi-resistor' && k === 'value' ? nextE12(cur, dir) : nudged(cur, sc, dir); if (next !== null) commitAttr(c0, k, next); };
  const selComp = selPart ? comp(selPart) : undefined; const selDef = selComp ? REGISTRY[selComp.externalType] : undefined;
  const hoverVolts = (r: PinRef | null) => { const v = r && sim?.volts?.get(`${r.component}:${r.pin}`); return v === undefined || v === null ? '' : ` · ${v.toFixed(2)} V`; };

  return (
    <div className={mode === 'both' ? 'circuit' : 'circuit-single'}>
      {mode !== 'editor' && <div className="canvas" aria-label="Circuit canvas"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault(); const type = e.dataTransfer.getData('text/les-part'); if (!type || !svg.current) return;
          const [sx, sy] = toSvg(e); tx(`Add ${type}`, (s) => addComponent(s, type, Math.round((sx - OX - 30) / GRID) * GRID, Math.round((sy - OY - 20) / GRID) * GRID));
        }}>
        <div className="bar-wrap">
        <div className="toolbar canvas-bar">
          {toolbarLeft}
          <button className="pill primary" onClick={() => setShowAdd((v) => !v)} title="Add parts (click, or drag onto the canvas)">+ Add Part</button>
          <select className="field" style={{ width: 'auto', padding: '3px 8px', fontSize: 12 }} aria-label="Wire color" value={wireColor} onChange={(e) => setWireColor(e.target.value)}>
            {Object.keys(WIRE_COLORS).map((col) => <option key={col} value={col}>Wire: {col}</option>)}
          </select>
          <button className="pill" onClick={() => { history.undo(); bump(); }} disabled={!history.canUndo || dirty} title={`Undo ${history.undoLabel ?? ''} (Ctrl+Z)`}>Undo</button>
          <button className="pill" onClick={() => { history.redo(); bump(); }} disabled={!history.canRedo || dirty} title={`Redo ${history.redoLabel ?? ''} (Ctrl+Shift+Z)`}>Redo</button>
          <button className="pill" onClick={fit} title="Fit circuit to view">Fit</button>
          {(sel || selPart) && <button className="pill" onClick={() => {
            if (sel) { tx(`Delete wire ${sel}`, (s) => removeWire(s, sel)); setSel(null); } else if (selPart) { tx(`Delete ${selPart}`, (s) => removeComponent(s, selPart)); setSelPart(null); }
          }}>Delete</button>}
          {warnings.length > 0 && <span className="badge warn" title={warnings.join('\n')} role="status">⚠ {warnings.length} warning{warnings.length > 1 ? 's' : ''}</span>}
        </div>
        {showAdd && (
          <div className="palette-bar" role="region" aria-label="Component palette">
            {PALETTE.map((p) => (
              <button key={p.type} className="pill" draggable onDragStart={(e) => e.dataTransfer.setData('text/les-part', p.type)}
                onClick={() => { const [fx, fy] = freeSpot(p.type); tx(`Add ${p.type}`, (s) => addComponent(s, p.type, fx, fy)); setShowAdd(false); if (p.type === 'wokwi-arduino-uno' || p.type === 'wokwi-esp32-devkit-v1') setTimeout(fit, 30); /* a new board is big: re-fit so all of it is visible */ }}>{p.label}</button>
            ))}
          </div>
        )}
        </div>
        {selComp && selDef?.attrSchema && (
          <div className="props-bar" role="region" aria-label={`Properties of ${selComp.id}`}>
            <strong>{selComp.id}</strong>
            {Object.entries(selDef.attrSchema).map(([k, s]) => s.options
              ? <label key={k}>{k}<select className="field" value={String(selComp.attrs[k] ?? s.default ?? '')} onChange={(e) => tx(`Set ${selComp.id}.${k}`, (st) => setAttr(st, selComp.id, k, e.target.value))}>{s.options.map((o) => <option key={o}>{o}</option>)}</select></label>
              : <label key={k}>{k}{s.unit ? ` (${s.unit})` : ''}{stepOf(s, k) && <button type="button" className="pill step" aria-label={`Decrease ${k}`} title={`Decrease ${k}`} onClick={() => nudge(k, s, -1)}>−</button>}<input className="field" defaultValue={String(selComp.attrs[k] ?? s.default ?? '')} key={`${selComp.id}.${k}.${String(selComp.attrs[k])}`} size={7}
                  onBlur={(e) => { if (e.target.value !== String(selComp.attrs[k] ?? '')) commitAttr(selComp, k, e.target.value); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); else if (e.key === 'ArrowUp') { e.preventDefault(); nudge(k, s, 1); } else if (e.key === 'ArrowDown') { e.preventDefault(); nudge(k, s, -1); } }} />{stepOf(s, k) && <button type="button" className="pill step" aria-label={`Increase ${k}`} title={`Increase ${k}`} onClick={() => nudge(k, s, 1)}>+</button>}</label>)}
          </div>
        )}
        {selComp && sim && (() => { const rows = readouts(selComp, sim.parts[selComp.id]); return rows.length > 0 && (
          <div className="readout-bar" role="region" aria-label={`Live readout of ${selComp.id}`}>
            <strong>{selComp.id}</strong>{!sim.running && <span className="note">(not running — last values)</span>}
            {rows.map((r) => <span key={r.label} className={`readout ${r.kind}`}>{r.label}: <b>{r.value}</b> <small className="badge">{KIND_LABEL[r.kind]}</small></span>)}
          </div>); })()}
        {err && <p className="note canvas-err" role="alert">{err}</p>}
        <svg ref={svg} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} role="application" aria-label="Circuit drawing. Press a pin and drag to another pin to connect them; click a wire and press Delete to remove it; drag parts to move; scroll to zoom; drag empty space to pan."
          onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onWheel={onWheel}>
          <defs><pattern id="g" width={GRID * 2} height={GRID * 2} patternUnits="userSpaceOnUse"><circle cx={1} cy={1} r={0.9} className="grid-dot" /></pattern></defs>
          <rect x={view.x - 5000} y={view.y - 5000} width={view.w + 10000} height={view.h + 10000} fill="url(#g)" style={{ cursor: 'grab' }}
            onPointerDown={(e) => { setArmed(null); setCursor(null); setSel(null); setSelPart(null); begin(e, { t: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, cw: svg.current!.clientWidth || view.w }); }} />
          {c.components.map((k) => {
            const [l, t] = pos(k.id); const known = !!REGISTRY[k.externalType]; const isSel = selPart === k.id;
            const label = `${k.id}${k.externalType === 'wokwi-resistor' ? ` ${String(k.attrs.value ?? '')} Ω` : ''}${!known ? ' (unsupported)' : ''}`;
            const sliderX0 = OX + l + 8;
            return (
              <g key={k.id} aria-label={`${k.id} — ${REGISTRY[k.externalType]?.label ?? k.externalType}`} transform={`translate(${OX + l} ${OY + t})`} onPointerEnter={() => setHoverPart(k.id)} onPointerLeave={() => setHoverPart((h) => (h === k.id ? null : h))}>
                <title>{`${REGISTRY[k.externalType]?.label ?? k.externalType} — ${k.id}`}</title>
                {hoverPart === k.id && <text x={0} y={-24} className="part-hover" pointerEvents="none">{`${REGISTRY[k.externalType]?.label ?? k.externalType} · ${k.id}`}</text>}
                <g onPointerDown={(e) => { setSel(null); setSelPart(k.id); const [px, py] = toSvg(e); begin(e, { t: 'part', id: k.id, dx: px - (OX + l), dy: py - (OY + t) }); setDrag({ id: k.id, x: l, y: t }); }} style={{ cursor: 'grab' }}>
                  <PartArt type={k.externalType} id={k.id} attrs={k.attrs as Record<string, string | number>} st={parts[k.id]} active={isSel} label={k.externalType === 'wokwi-arduino-uno' ? 'Arduino UNO' : k.externalType === 'wokwi-esp32-devkit-v1' ? 'ESP32' : ''}
                    h={{ press: (down) => { if (String(k.attrs.mode ?? 'momentary') === 'latch') { if (down) onPress?.(k.id, !sim?.parts[k.id]?.pressed); } else onPress?.(k.id, down); }, knob: (e) => begin(e, { t: 'knob', id: k.id }), slider: (e) => { const [x] = toSvg(e); begin(e, { t: 'slider', id: k.id, type: k.externalType, x0: sliderX0 }); const [lo, hi] = SLIDER.ranges[k.externalType]; onValue?.(k.id, Math.round(lo + Math.max(0, Math.min(1, (x - sliderX0) / SLIDER.w)) * (hi - lo))); } }} />
                  <text x={0} y={-8} className="part-label">{label}</text>
                </g>
              </g>);
          })}
          {c.wires.map((w) => { const a = pinAt(w.from), b = pinAt(w.to); if (!a || !b) return null; const rp = w.route.length ? routePoints([a[0], a[1]], w.route as string[], [b[0], b[1]]) : null; const d = rp ? polylinePath(rp) : wirePath(a, b); const col = WIRE_COLORS[w.color] ?? w.color;
            return <g key={w.id}><path d={d} stroke={col} className={`wire ${sel === w.id ? 'selected' : ''}`} pointerEvents="none" />
              <path d={d} stroke="transparent" strokeWidth={9} fill="none" style={{ cursor: 'pointer' }} tabIndex={0} aria-label={`Wire ${w.id} from ${w.from.component}:${w.from.pin} to ${w.to.component}:${w.to.pin}`}
                onPointerDown={(e) => { e.stopPropagation(); setSel(w.id); setSelPart(null); }} />
            </g>; })}
          {c.components.map((k) => { const g = geometry(k.externalType); const [l, t] = pos(k.id);
            return (
              <g key={`pins-${k.id}`} transform={`translate(${OX + l} ${OY + t})`}>
                {Object.hasOwn(SLIDER.ranges, k.externalType) && <rect x={4} y={sliderY(k.externalType) - 9} width={SLIDER.w + 8} height={18} fill="transparent" style={{ cursor: 'ew-resize' }} aria-hidden="true" onPointerDown={(e) => { e.stopPropagation(); const [x] = toSvg(e); const x0 = OX + l + 8; begin(e, { t: 'slider', id: k.id, type: k.externalType, x0 }); const [lo, hi] = SLIDER.ranges[k.externalType]; onValue?.(k.id, Math.round(lo + Math.max(0, Math.min(1, (x - x0) / SLIDER.w)) * (hi - lo))); }} />}
                {k.externalType === 'wokwi-potentiometer' && <circle cx={40} cy={30} r={22} fill="transparent" style={{ cursor: 'grab' }} aria-hidden="true" onPointerDown={(e) => { e.stopPropagation(); begin(e, { t: 'knob', id: k.id }); }} />}
                {Object.entries(g.pins).map(([pin, [px, py]]) => {
                  const here = { component: k.id, pin }; const isArmed = armed?.component === k.id && armed.pin === pin; const isHover = hover?.component === k.id && hover.pin === pin;
                  const mcuPin = isMcu(k.externalType);
                  return <g key={pin}>
                    <circle cx={px} cy={py} r={isHover || isArmed || wiring?.component === k.id && wiring.pin === pin ? 6.5 : 4} className={`pin ${isArmed ? 'armed' : ''} ${isHover ? 'snap' : ''}`} pointerEvents="none" />
                    <circle cx={px} cy={py} r={8} fill="transparent" style={{ cursor: 'crosshair' }} tabIndex={0} role="button" aria-label={`Pin ${k.id}:${pin}`}
                      onPointerEnter={() => !gesture.current && setHover(here)} onPointerLeave={() => !gesture.current && setHover(null)}
                      onPointerDown={(e) => { e.stopPropagation(); const [sx, sy] = [e.clientX, e.clientY]; begin(e, { t: 'wire', from: here, sx, sy, moved: false, path: [] }); const [x, y] = toSvg(e); setCursor([x, y]); }}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!armed) setArmed(here); else { const a = armed; setArmed(null); finishWire(a, here); } } }} />
                    {mcuPin ? <text transform={`translate(${px + 3} ${py + (py === 0 ? 8 : -8)}) rotate(-90)`} textAnchor={py === 0 ? 'end' : 'start'} className="pin-label mcu" pointerEvents="none">{pin.replace('GND.', 'G')}</text>
                      : <text x={px + 5} y={py + (g.pins[pin][2] === 'down' ? 12 : g.pins[pin][2] === 'up' ? -6 : 3)} className="pin-label" pointerEvents="none">{pin}</text>}
                  </g>;
                })}
              </g>);
          })}
          {(wiring || armed) && cursor && (() => { const from = wiring ?? armed!; const a = pinAt(from); if (!a) return null; const snap = hover && pinAt(hover); const end: [number, number, Dir] = snap ? snap : [cursor[0], cursor[1], 'down'];
            const gp = gesture.current?.t === 'wire' ? gesture.current.path : null; const rt = gp && snap ? routeFromDrag([[a[0], a[1]], ...gp, [end[0], end[1]]]) : gp ? routeFromDrag([[a[0], a[1]], ...gp]) : []; const pp = rt.length ? routePoints([a[0], a[1]], rt, [end[0], end[1]]) : null;
            return <path d={pp ? polylinePath(pp) : wirePath(a, end)} stroke={WIRE_COLORS[wireColor]} strokeWidth={2.6} fill="none" strokeDasharray={snap ? undefined : '6 4'} opacity={0.9} pointerEvents="none" />; })()}
          {hover && (() => { const p = pinAt(hover); if (!p) return null; const t = `${hover.component}:${hover.pin}${hoverVolts(hover)}`; const w = t.length * 5.6 + 10;
            return <g pointerEvents="none"><rect x={p[0] - w / 2} y={p[1] - 26} width={w} height={16} rx={4} fill="#111c" /><text x={p[0]} y={p[1] - 14.5} textAnchor="middle" fontSize={10} fill="#fff">{t}</text></g>; })()}
        </svg>
        {c.components.length === 0 && <p className="canvas-empty">Empty circuit — click <b>+ Add Part</b> or load an example.</p>}
        <p className="canvas-hint">Drag from a pin to another pin to wire · scroll to zoom · drag background to pan · click &amp; hold buttons · turn knobs</p>
      </div>}
      {mode !== 'canvas' && <div className="editor">
        <div className="toolbar">
          <strong>diagram.json</strong><span className="note">Wokwi-style v1 subset</span><span className="spacer" />
          <button className="pill primary" onClick={apply} disabled={!dirty}>Apply</button>
          <button className="pill" onClick={() => { setText(exportWokwi(history.state)); setDirty(false); setDiags([]); setErr(''); }} disabled={!dirty}>Revert</button>
        </div>
        <textarea className="mono" spellCheck={false} value={text} aria-label="diagram.json editor" onChange={(e) => { setText(e.target.value); setDirty(true); }} />
        {err && <p className="note" role="alert">{err}</p>}
        {diags.length > 0 && <ul className="diag">{diags.map((d, i) => <li key={i} className={d.severity}>{d.code}{d.line ? ` (line ${d.line}, col ${d.column})` : ''}{d.path ? ` ${d.path}` : ''}: {d.message}</li>)}</ul>}
        <p className="note">History: {history.size} transaction(s){history.undoLabel ? ` · last: ${history.undoLabel}` : ''}. Visual edits regenerate this JSON; edits here change the canvas only after a successful Apply.</p>
      </div>}
    </div>
  );
}
