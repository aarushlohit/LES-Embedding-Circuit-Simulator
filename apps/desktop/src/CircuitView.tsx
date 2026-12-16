// Circuit canvas + diagram.json editor over ONE canonical graph with ONE transactional history.
// Canvas edits regenerate JSON; JSON edits apply only after validation, as a single undoable transaction.
// Pin geometry below is LES's own layout, not Wokwi artwork; wire route hints are preserved but not drawn.
import { useEffect, useMemo, useRef, useState } from 'react';
import { importWokwi, exportWokwi, type Circuit, type Diagnostic, type PinRef } from '../../../packages/circuit/index.ts';
import { moveComponent, addWire, removeWire } from '../../../packages/circuit/edit.ts';
import { ledDrivenBy } from '../../../packages/circuit/topology.ts';
import { REGISTRY } from '../../../packages/circuit/registry.ts';
import type { History } from '../../../packages/circuit/history.ts';

type Geo = { w: number; h: number; pins: Record<string, [number, number]> };
function geometry(type: string): Geo {
  if (type === 'wokwi-arduino-uno') {
    const top = ['GND.1', '13', '12', '11', '10', '9', '8', '7', '6', '5', '4', '3', '2', '1', '0'], bot = ['3V3', '5V', 'GND.2', 'GND.3', 'VIN', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5'];
    const pins: Geo['pins'] = {}; top.forEach((p, i) => (pins[p] = [40 + i * 17, 0])); bot.forEach((p, i) => (pins[p] = [80 + i * 17, 150]));
    return { w: 300, h: 150, pins };
  }
  if (type === 'wokwi-led') return { w: 40, h: 56, pins: { A: [12, 56], C: [28, 56] } };
  if (type === 'wokwi-resistor') return { w: 80, h: 16, pins: { '1': [0, 8], '2': [80, 8] } };
  // Generic fallback for other registry parts: a plain box with pins along the top/bottom edges (no artwork).
  const def = Object.hasOwn(REGISTRY, type) ? REGISTRY[type] : undefined; if (!def) return { w: 80, h: 40, pins: {} };
  const names = Object.keys(def.pins); const perRow = names.length > 6 ? Math.ceil(names.length / 2) : names.length;
  const w = Math.max(80, perRow * 28 + 16), h = names.length > 6 ? 60 : 40; const pins: Geo['pins'] = {};
  names.forEach((p, i) => (pins[p] = i < perRow ? [16 + i * 28, h] : [16 + (i - perRow) * 28, 0]));
  return { w, h, pins };
}
const OX = 200, OY = 220; // canvas origin offset so negative Wokwi coordinates are visible

export function CircuitView({ history, rev, bump, d13High }: { history: History<Circuit>; rev: number; bump: () => void; d13High: boolean | null }) {
  const c = history.state;
  const [text, setText] = useState(() => exportWokwi(c));
  const [dirty, setDirty] = useState(false);
  const [diags, setDiags] = useState<Diagnostic[]>([]);
  const [armed, setArmed] = useState<PinRef | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number; x: number; y: number } | null>(null);
  const [err, setErr] = useState('');
  const svg = useRef<SVGSVGElement>(null);

  useEffect(() => { if (!dirty) setText(exportWokwi(history.state)); }, [rev]); // eslint-disable-line react-hooks/exhaustive-deps

  const tx = (label: string, fn: (s: Circuit) => Circuit) => {
    if (dirty) { setErr('Apply or revert the JSON edits first — one canonical circuit, no competing edits.'); return; }
    try { history.apply(label, fn); setErr(''); bump(); } catch (e) { setErr(`${label} rejected: ${(e as Error).message}`); }
  };
  const apply = () => {
    const r = importWokwi(text); setDiags(r.diagnostics);
    if (!r.ok) { setErr('JSON not applied: the last valid circuit is preserved.'); return; }
    history.apply('Apply diagram.json', () => r.circuit); setDirty(false); setErr(''); bump();
  };
  const pinPos = (r: PinRef): [number, number] | null => {
    const comp = c.components.find((x) => x.id === r.component); if (!comp) return null;
    const g = geometry(comp.externalType); const p = g.pins[r.pin]; if (!p) return null;
    const left = drag?.id === comp.id ? drag.x : comp.left, top = drag?.id === comp.id ? drag.y : comp.top;
    return [OX + left + p[0], OY + top + p[1]];
  };
  const toSvg = (e: React.PointerEvent) => { const pt = svg.current!.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const m = svg.current!.getScreenCTM()!.inverse(); const q = pt.matrixTransform(m); return [q.x, q.y]; };
  const onPin = (component: string, pin: string) => {
    const here = { component, pin };
    if (!armed) { setArmed(here); return; }
    const from = armed; setArmed(null);
    if (from.component !== component || from.pin !== pin) tx(`Wire ${from.component}:${from.pin} → ${component}:${pin}`, (s) => addWire(s, from, here));
  };
  const led = useMemo(() => ledDrivenBy(c, 'led1', 'uno', '13'), [c]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'TEXTAREA' || (e.target as HTMLElement).tagName === 'INPUT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (dirty) return; e.shiftKey ? history.redo() : history.undo(); bump(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); if (!dirty) { history.redo(); bump(); } }
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { tx(`Delete wire ${sel}`, (s) => removeWire(s, sel)); setSel(null); }
      if (e.key === 'Escape') { setArmed(null); setSel(null); }
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });

  return (
    <div className="circuit">
      <div className="canvas" aria-label="Circuit canvas">
        <div className="toolbar" style={{ position: 'absolute', left: 10, top: 10, zIndex: 1 }}>
          <button className="pill" onClick={() => { history.undo(); bump(); }} disabled={!history.canUndo || dirty} title={`Undo ${history.undoLabel ?? ''} (Ctrl+Z)`}>Undo</button>
          <button className="pill" onClick={() => { history.redo(); bump(); }} disabled={!history.canRedo || dirty} title={`Redo ${history.redoLabel ?? ''} (Ctrl+Shift+Z)`}>Redo</button>
          <span className="badge" title="Connectivity rule, not an electrical solution">{led.ok ? 'LED path OK' : 'LED not driven'}: {led.reason}</span>
          <span className="badge">{d13High == null ? 'D13: no AVR run' : `D13 = ${d13High ? 'HIGH' : 'LOW'} (firmware)`}</span>
        </div>
        <svg ref={svg} viewBox="0 0 900 600" role="application" aria-label="Circuit drawing. Click two pins to add a wire; click a wire and press Delete to remove it; drag parts to move."
          onPointerMove={(e) => { if (drag) { const [x, y] = toSvg(e); setDrag({ ...drag, x: Math.round(x - OX - drag.dx), y: Math.round(y - OY - drag.dy) }); } }}
          onPointerUp={() => { if (drag) { const d = drag; setDrag(null); const comp = c.components.find((x) => x.id === d.id)!; if (comp.left !== d.x || comp.top !== d.y) tx(`Move ${d.id}`, (s) => moveComponent(s, d.id, d.x, d.y)); } }}>
          <defs><pattern id="g" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" className="grid-bg" fill="none" /></pattern></defs>
          <rect width="900" height="600" fill="url(#g)" onClick={() => { setArmed(null); setSel(null); }} />
          {c.wires.map((w) => { const a = pinPos(w.from), b = pinPos(w.to); if (!a || !b) return null;
            return <line key={w.id} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={w.color} className={`wire ${sel === w.id ? 'selected' : ''}`} tabIndex={0}
              aria-label={`Wire ${w.id} from ${w.from.component}:${w.from.pin} to ${w.to.component}:${w.to.pin}`} onClick={(e) => { e.stopPropagation(); setSel(w.id); }} />; })}
          {c.components.map((comp) => {
            const g = geometry(comp.externalType); const left = drag?.id === comp.id ? drag.x : comp.left, top = drag?.id === comp.id ? drag.y : comp.top;
            const x = OX + left, y = OY + top; const known = !!REGISTRY[comp.externalType];
            const lit = comp.id === 'led1' && led.ok && d13High === true;
            return (
              <g key={comp.id} aria-label={`${comp.id} (${comp.externalType})`}>
                <g onPointerDown={(e) => { const [px, py] = toSvg(e); (e.target as Element).setPointerCapture?.(e.pointerId); setDrag({ id: comp.id, dx: px - x, dy: py - y, x: left, y: top }); }} style={{ cursor: 'grab' }}>
                  {comp.externalType === 'wokwi-led'
                    ? <><circle cx={x + 20} cy={y + 20} r={16} className={lit ? 'led-glow' : 'part-body'} /><line x1={x + 12} y1={y + 34} x2={x + 12} y2={y + 56} stroke="currentColor" /><line x1={x + 28} y1={y + 34} x2={x + 28} y2={y + 56} stroke="currentColor" /></>
                    : <rect x={x} y={y} width={g.w} height={g.h} rx={comp.externalType === 'wokwi-arduino-uno' ? 10 : 4} className="part-body" strokeDasharray={known ? undefined : '4 3'} />}
                  <text x={x + (comp.externalType === 'wokwi-resistor' ? 18 : 8)} y={comp.externalType === 'wokwi-arduino-uno' ? y + 80 : comp.externalType === 'wokwi-resistor' ? y - 4 : y - 6} className="part-label">
                    {comp.id}{comp.externalType === 'wokwi-resistor' ? ` ${String(comp.attrs.value ?? '')} Ω` : comp.externalType === 'wokwi-arduino-uno' ? ' · Arduino UNO' : ''}{known ? (REGISTRY[comp.externalType].fidelity === 'visual-only' ? ` · ${REGISTRY[comp.externalType].label ?? comp.externalType} (visual only, not simulated)` : '') : ' (unsupported, not simulated)'}
                  </text>
                </g>
                {Object.entries(g.pins).map(([pin, [px, py]]) => {
                  const isArmed = armed?.component === comp.id && armed.pin === pin;
                  return <g key={pin}>
                    <circle cx={x + px} cy={y + py} r={4} className={`pin ${isArmed ? 'armed' : ''}`} tabIndex={0} role="button" aria-label={`Pin ${comp.id}:${pin}`}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPin(comp.id, pin); } }}
                      onClick={(e) => { e.stopPropagation(); onPin(comp.id, pin); }} />
                    {comp.externalType === 'wokwi-arduino-uno' && <text x={x + px - 4} y={py === 0 ? y + 14 : y + py - 7} className="pin-label">{pin.replace('GND.', 'G')}</text>}
                    {comp.externalType !== 'wokwi-arduino-uno' && <text x={x + px + 5} y={y + py + 12} className="pin-label">{pin}</text>}
                  </g>; })}
              </g>);
          })}
        </svg>
      </div>
      <div className="editor">
        <div className="toolbar">
          <strong>diagram.json</strong><span className="note">Wokwi-style v1 subset</span><span className="spacer" />
          <button className="pill primary" onClick={apply} disabled={!dirty}>Apply</button>
          <button className="pill" onClick={() => { setText(exportWokwi(history.state)); setDirty(false); setDiags([]); setErr(''); }} disabled={!dirty}>Revert</button>
        </div>
        <textarea className="mono" spellCheck={false} value={text} aria-label="diagram.json editor" onChange={(e) => { setText(e.target.value); setDirty(true); }} />
        {err && <p className="note" role="alert">{err}</p>}
        {diags.length > 0 && <ul className="diag">{diags.map((d, i) => <li key={i} className={d.severity}>{d.code}{d.line ? ` (line ${d.line}, col ${d.column})` : ''}{d.path ? ` ${d.path}` : ''}: {d.message}</li>)}</ul>}
        <p className="note">History: {history.size} transaction(s){history.undoLabel ? ` · last: ${history.undoLabel}` : ''}. Visual edits regenerate this JSON; edits here change the canvas only after a successful Apply.</p>
      </div>
    </div>
  );
}
