// Parts sidebar: animated artwork, drag onto the canvas to add, tap for "how to use". Pointer events (not HTML5 drag-and-drop) so it works
// with mouse and touch inside the desktop webview. Created by AarushLohit.
import { useEffect, useRef, useState } from 'react';
import { PARTS, GUIDE, demoState } from './partGuide.ts';
import { geometry, PartArt, type Handlers } from './parts.tsx';

const noop: Handlers = { press: () => {}, knob: () => {}, slider: () => {} };
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function PartPicture({ type, tick, id }: { type: string; tick: number; id: string }) {
  const g = geometry(type); const pad = 22;
  return (<svg className="part-art" viewBox={`${-pad} ${-pad} ${g.w + pad * 2} ${g.h + pad * 2}`} aria-hidden="true">
    <PartArt type={type} id={id} attrs={{}} st={demoState(type, tick)} active={false} h={noop} label="" />
  </svg>);
}

type Drag = { type: string; x: number; y: number; sx: number; sy: number; moving: boolean };

export function PartsDrawer({ open, onToggle, onAdd, onDrop }: { open: boolean; onToggle: () => void; onAdd: (type: string) => void; /** released at viewport point (x, y) */ onDrop: (type: string, x: number, y: number) => void }) {
  const [tick, setTick] = useState(0);
  const [learn, setLearn] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null); const moved = useRef(false);
  useEffect(() => { if (!open || still()) return; const t = setInterval(() => setTick((n) => n + 1), 180); return () => clearInterval(t); }, [open]);
  useEffect(() => { if (!drag) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setDrag(null); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [drag]);
  const label = (type: string) => PARTS.find((p) => p.type === type)!.label;
  const guide = learn ? GUIDE[learn] : null;
  return (
    <div className={`parts-side ${open ? 'open' : ''}`}>
      {open && <aside className="parts-drawer" aria-label="Parts">
        {learn && guide ? <div className="part-learn" role="region" aria-label={`How to use ${label(learn)}`}>
          <button className="pill" onClick={() => setLearn(null)}>← All parts</button>
          <h4>{label(learn)}</h4>
          <PartPicture type={learn} tick={tick} id="learn" />
          <p>{guide.what}</p>
          <button className="pill primary" onClick={() => onAdd(learn)}>Add to circuit</button>
          <h5>Pins</h5>
          <dl>{guide.pins.map(([pin, use]) => <div key={pin}><dt>{pin}</dt><dd>{use}</dd></div>)}</dl>
          <h5>How to use it</h5>
          <ol>{guide.steps.map((s) => <li key={s}>{s}</li>)}</ol>
          <p><strong>Try it:</strong> {guide.tryIt}</p>
        </div> : <>
          <p className="note">Drag a part onto the canvas. Tap it to learn how to use it.</p>
          <div className="parts-grid">
            {PARTS.map((p) => (
              <button key={p.type} type="button" className="part-tile" data-part={p.type} aria-label={p.label}
                onPointerDown={(e) => { if (e.button !== 0) return; moved.current = false; e.currentTarget.setPointerCapture(e.pointerId); setDrag({ type: p.type, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moving: false }); }}
                onPointerMove={(e) => { if (!drag) return; const moving = drag.moving || Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 6; if (moving) moved.current = true; setDrag({ ...drag, x: e.clientX, y: e.clientY, moving }); }}
                onPointerUp={(e) => { if (drag?.moving) onDrop(drag.type, e.clientX, e.clientY); setDrag(null); }}
                onPointerCancel={() => setDrag(null)}
                onClick={() => { if (!moved.current) setLearn(p.type); moved.current = false; }}>
                <PartPicture type={p.type} tick={tick} id={`tile-${p.type}`} />
                <span>{p.label}</span>
              </button>
            ))}
          </div>
        </>}
      </aside>}
      <button type="button" className="parts-tab" aria-expanded={open} title={open ? 'Close the parts drawer' : 'Open the parts drawer'} onClick={onToggle}>{open ? '‹' : '›'}<span>Parts</span></button>
      {drag?.moving && <div className="part-ghost" style={{ left: drag.x, top: drag.y }}><PartPicture type={drag.type} tick={tick} id="ghost" /></div>}
    </div>
  );
}
