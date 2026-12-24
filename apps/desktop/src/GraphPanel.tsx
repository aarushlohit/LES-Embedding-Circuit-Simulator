// Graph Studio panel. Raw data stays in TelemetryRun; this only renders a decimated view.
// Interactions: drag = box zoom, wheel = zoom, Shift+drag = pan, double-click = back to live/full,
// A / B keys or toolbar = place measurement cursors at the hover position. Created by AarushLohit.
import { useEffect, useMemo, useRef, useState } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { view, provenance, toCsv, stats, valueAt, type TelemetryRun } from './telemetry.ts';
import { exportText } from './host.ts';
import { timeTicks } from './timefmt.ts';
import { DASH } from './svgExport.ts';
import { AnalysisView } from './AnalysisView.tsx';

export type Reference = { label: string; unit: string; f: (t: number) => number };
// Okabe-Ito (colour-blind safe, readable on light and dark); dashes (DASH) stay as the non-colour cue.
const PALETTE = ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#E69F00', '#56B4E9', '#8E6BBF', '#B0B0B0'];
export type Props = { run: TelemetryRun | null; ids: string[]; title: string; stepped?: boolean; reference?: Reference; height?: number; liveWindowS?: number };

const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim() || '#888';

const fmt = (v: number | null | undefined, d = 4) => (v == null || !Number.isFinite(v) ? '—' : Math.abs(v) >= 1e4 || (Math.abs(v) < 1e-3 && v !== 0) ? v.toExponential(3) : v.toPrecision(d));

export function GraphPanel({ run, ids, title, stepped, reference, height = 220, liveWindowS = 5 }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const [follow, setFollow] = useState(true);
  const [range, setRange] = useState<[number, number] | null>(null);
  const [cur, setCur] = useState<{ a?: number; b?: number }>({});
  const [placing, setPlacing] = useState<'a' | 'b' | null>(null);
  const [tick, setTick] = useState(0);
  const [msg, setMsg] = useState('');
  const [frameErr, setFrameErr] = useState('');
  const [more, setMore] = useState(false); // advanced tools hidden by default: keep the panel simple
  const st = useRef({ follow, range, cur, placing, hoverT: null as number | null, panFrom: null as null | { x: number; r: [number, number] } });
  st.current.follow = follow; st.current.range = range; st.current.cur = cur; st.current.placing = placing;

  const structure = run?.structure ?? 0; // bumps when a channel first appears (delayed/partial channel sets, T03)
  const plotGen = useRef(0);
  const metas = useMemo(() => ids.map((id) => run?.channels.get(id)?.meta).filter(Boolean), [run, ids.join('|'), structure, tick]);
  const units = [...new Set(metas.map((m) => m!.unit))];

  // (Re)create plot when channel set / theme-affecting structure changes
  useEffect(() => {
    // No uPlot until at least one requested channel has data: WebKitGTK drew an empty plot's axes before uPlot had sized
    // them (uncaught TypeError outside React, one per empty panel; T02 red evidence). The note below covers this state.
    if (!host.current || !run || metas.length === 0) { plot.current = null; return; }
    const fg = css('--fg'), grid = css('--grid'), fg3 = css('--fg-3');
    const scales: uPlot.Scales = { x: { time: false } };
    const unitList = units.length ? units : ['—'];
    unitList.forEach((u) => (scales[u] = { auto: true }));
    const series: uPlot.Series[] = [{ label: 'time (s)', value: (_u, v) => fmt(v, 6) }];
    ids.forEach((id, k) => {
      const m = run?.channels.get(id)?.meta;
      series.push({ label: m?.unit === '' ? m.label : `${m?.label ?? id} (${m?.unit ?? '?'})`, scale: m?.unit ?? unitList[0], stroke: PALETTE[k % PALETTE.length], width: 2.25, dash: DASH[k % DASH.length],
        points: { show: false }, paths: stepped ? uPlot.paths.stepped!({ align: 1 }) : undefined, value: (_u, v) => fmt(v) });
    });
    if (reference) series.push({ label: `${reference.label} (${reference.unit}) — analytic reference, not simulation data`, scale: reference.unit, stroke: fg3, width: 1, dash: [3, 4], points: { show: false } });
    const axes: uPlot.Axis[] = [{ label: 'Simulation time', stroke: fg, grid: { stroke: grid }, ticks: { stroke: grid }, values: (_u, splits) => timeTicks(splits) }];
    unitList.slice(0, 2).forEach((u, i) => {
      const names = metas.filter((m) => m!.unit === u).map((m) => m!.label).join(', ');
      axes.push({ scale: u, label: names && !names.includes(', ') ? (u ? `${names} (${u})` : names) : u, stroke: fg, side: i === 0 ? 3 : 1, grid: { show: i === 0, stroke: grid }, ticks: { stroke: grid }, size: 64 });
    });
    let u: uPlot;
    try {
    u = new uPlot({
      width: host.current.clientWidth || 800, height, scales, series, axes, legend: { live: true },
      cursor: { drag: { x: true, y: false, setScale: false }, focus: { prox: 16 } },
      hooks: {
        setSelect: [(p) => {
          if (p.select.width > 3 && !st.current.panFrom) { const a = p.posToVal(p.select.left, 'x'), b = p.posToVal(p.select.left + p.select.width, 'x'); setFollow(false); setRange([a, b]); }
          p.setSelect({ left: 0, top: 0, width: 0, height: 0 }, false);
        }],
        setCursor: [(p) => { const l = p.cursor.left; st.current.hoverT = l != null && l >= 0 ? p.posToVal(l, 'x') : null; }],
        draw: [(p) => {
          const ctx = p.ctx; ctx.save(); ctx.strokeStyle = fg; ctx.fillStyle = fg; ctx.lineWidth = 1 * devicePixelRatio; ctx.font = `${11 * devicePixelRatio}px system-ui`;
          for (const [k, t] of Object.entries(st.current.cur)) {
            if (t == null) continue; const x = p.valToPos(t, 'x', true); if (x < p.bbox.left || x > p.bbox.left + p.bbox.width) continue;
            ctx.setLineDash(k === 'a' ? [] : [6 * devicePixelRatio, 3 * devicePixelRatio]); ctx.beginPath(); ctx.moveTo(x, p.bbox.top); ctx.lineTo(x, p.bbox.top + p.bbox.height); ctx.stroke();
            ctx.fillText(k.toUpperCase(), x + 4 * devicePixelRatio, p.bbox.top + 12 * devicePixelRatio);
          }
          ctx.restore();
        }],
      },
    }, [[], ...series.slice(1).map(() => [])] as unknown as uPlot.AlignedData, host.current);
    } catch (e) { plot.current = null; setFrameErr(`graph could not be created: ${String((e as Error)?.message ?? e).slice(0, 300)}`); return; } // T02: contained, shown in this panel
    plot.current = u; plotGen.current++;
    const over = u.over;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault(); const x = u.scales.x; if (x.min == null || x.max == null) return;
      const t = u.posToVal(e.offsetX, 'x'), k = e.deltaY > 0 ? 1.25 : 0.8;
      setFollow(false); setRange([t - (t - x.min) * k, t + (x.max - t) * k]);
    };
    const onDown = (e: MouseEvent) => { if (e.shiftKey && u.scales.x.min != null) { st.current.panFrom = { x: e.clientX, r: [u.scales.x.min!, u.scales.x.max!] }; setFollow(false); } };
    const onMove = (e: MouseEvent) => { const pf = st.current.panFrom; if (!pf) return; const dt = ((e.clientX - pf.x) / u.bbox.width) * devicePixelRatio * (pf.r[1] - pf.r[0]); setRange([pf.r[0] - dt, pf.r[1] - dt]); };
    const onUp = () => { setTimeout(() => (st.current.panFrom = null), 0); };
    const onClick = () => { const pl = st.current.placing, t = st.current.hoverT; if (pl && t != null) { setCur((c) => ({ ...c, [pl]: t })); setPlacing(null); } };
    const onDbl = () => { setRange(null); setFollow(true); };
    over.addEventListener('wheel', onWheel, { passive: false }); over.addEventListener('mousedown', onDown); window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp);
    over.addEventListener('click', onClick); over.addEventListener('dblclick', onDbl);
    const ro = new ResizeObserver(() => host.current && u.setSize({ width: host.current.clientWidth, height }));
    ro.observe(host.current);
    return () => { ro.disconnect(); window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); u.destroy(); plot.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, ids.join('|'), structure, units.join('|'), stepped, reference?.label, height, document.documentElement.dataset.theme]);

  // Display refresh loop (~30 Hz), decoupled from simulation rate
  useEffect(() => {
    let raf = 0, last = 0, lastVer = -1, lastGen = -1, seenStructure = -1;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (!run || now - last < 33) return; last = now;
      const u = plot.current;
      // no plot yet (no requested channel has data): re-render when a channel appears so the plot gets created (T03)
      if (!u) { if (run.structure !== seenStructure) { seenStructure = run.structure; setTick((x) => (x + 1) % 1_000_000); } return; }
      if (plotGen.current !== lastGen) { lastGen = plotGen.current; lastVer = -1; } // plot was rebuilt: redraw even if data is unchanged
      const s = st.current;
      const tMax = run.tMax;
      const [t0, t1] = s.follow ? [Math.max(0, tMax - liveWindowS), Math.max(tMax, 1e-9)] : s.range ?? [0, Math.max(tMax, 1e-9)];
      if (lastVer === run.version && u.scales.x.min === t0 && u.scales.x.max === t1) return;
      lastVer = run.version;
      try {
      const v = view(run, ids, t0, t1, Math.max(200, Math.floor(u.bbox.width / devicePixelRatio)));
      const data: (number | null)[][] = [v.x, ...v.ys];
      if (reference) data.push(v.x.map((t) => reference.f(t)));
      u.batch(() => { u.setData(data as uPlot.AlignedData, true); u.setScale('x', { min: t0, max: t1 }); });
      setTick((x) => (x + 1) % 1_000_000); setFrameErr('');
      } catch (e) { setFrameErr(String((e as Error)?.message ?? e).slice(0, 300)); } // surfaced, never swallowed
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [run, ids.join('|'), liveWindowS, reference]);

  // Cursor overlay redraw. Only once uPlot has completed its first sized commit (status 1): redraw(false, false) before that
  // drew axes that had never been laid out, an uncaught TypeError in WebKitGTK on every panel remount (T02 red evidence).
  useEffect(() => { const u = plot.current; if (u && u.status === 1) u.redraw(false, false); }, [cur]);

  const toggleFollow = () => {
    const x = plot.current?.scales.x;
    setRange(follow && x?.min != null && x.max != null ? [x.min, x.max] : null);
    setFollow(!follow);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const t = st.current.hoverT; const k = e.key.toLowerCase();
    if ((k === 'a' || k === 'b') && t != null) setCur((c) => ({ ...c, [k]: t }));
    if (k === 'escape') { setCur({}); setPlacing(null); }
    if (k === ' ') { e.preventDefault(); toggleFollow(); }
  };

  const xr: [number, number] = plot.current?.scales.x.min != null ? [plot.current.scales.x.min!, plot.current.scales.x.max!] : [0, 0];
  const exportCsv = async () => {
    if (!run) return;
    const name = `${run.runId}-${title.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}.csv`.slice(0, 90);
    try { setMsg(`Saved raw samples to ${await exportText(name, toCsv(run, ids, xr[0], xr[1]))}`); } catch (e) { setMsg(`Export failed: ${e}`); }
  };
  const provs = [...new Map(metas.map((m) => { const p = provenance(m!.source, m!.quality); return [p.label, p]; })).values()];
  const dt = cur.a != null && cur.b != null ? cur.b - cur.a : null;

  return (
    <section className="graph" aria-label={`Graph: ${title}`}>
      <header>
        <h4>{title}</h4>
        {provs.map((p) => <span key={p.label} className={`badge ${p.kind}`} title="Data provenance">{p.label}</span>)}
        <div className="tools" role="toolbar" aria-label={`${title} graph controls`}>
          {more && <>
            <button className={`pill ${follow ? 'on' : ''}`} onClick={toggleFollow} aria-pressed={follow} title="Space">{follow ? 'Live' : 'Display paused'}</button>
            <button className="pill" onClick={() => { setRange([0, Math.max(run?.tMax ?? 0, 1e-9)]); setFollow(false); }} title="Show entire run">Fit all</button>
            <button className={`pill ${placing === 'a' ? 'on' : ''}`} onClick={() => setPlacing('a')} title="Click on the plot, or press A while hovering">Cursor A</button>
            <button className={`pill ${placing === 'b' ? 'on' : ''}`} onClick={() => setPlacing('b')} title="Click on the plot, or press B while hovering">Cursor B</button>
            <button className="pill" onClick={() => setCur({})} disabled={cur.a == null && cur.b == null}>Clear</button>
            <button className="pill" onClick={exportCsv} disabled={!run} title="Raw (undecimated) samples in the visible time range">CSV</button>
          </>}
          <button className={`pill ${more ? 'on' : ''}`} onClick={() => setMore(!more)} aria-expanded={more} data-more="">{more ? 'Less' : 'More'}</button>
        </div>
      </header>
      <div className="plot" ref={host} tabIndex={0} onKeyDown={onKey} aria-label={`${title} plot. Drag to zoom, wheel to zoom, Shift-drag to pan, double-click for live, A/B to place cursors.`} />
      {more && run && ids.length > 0 && <AnalysisView run={run} ids={ids} title={title} range={xr} stepped={stepped} />}
      {!run && <p className="note">No data yet. Press Run above. Nothing is shown until a real engine produces samples.</p>}
      {run && metas.length === 0 && <p className="note" data-waiting="">Run started; waiting for the first samples of these channels.</p>}
      {run && !more && (
        <p className="summary num" aria-label={`${title} summary`}>
          {ids.map((id) => { const m = run.channels.get(id)?.meta; const st2 = stats(run, id, xr[0], xr[1]); const now = valueAt(run, id, run.tMax);
            return <span key={id}><b>{m?.label ?? id}</b> {now == null ? '—' : now.v == null ? 'unknown' : fmt(now.v)} {m?.unit ?? ''}
              {st2 && st2.n > 0 && <> · min {fmt(st2.min)} · max {fmt(st2.max)}</>}{st2 && st2.missing > 0 && <> · {st2.missing} unknown</>}</span>; })}
        </p>)}
      {run && more && (
        <table className="readout num">
          <thead><tr><th>channel</th><th>unit</th><th>@A</th><th>@B</th><th>Δ(B−A)</th><th>min</th><th>max</th><th>mean</th><th>RMS</th><th>n (visible raw)</th><th>missing</th></tr></thead>
          <tbody>
            {ids.map((id) => { const m = run.channels.get(id)?.meta; const s = stats(run, id, xr[0], xr[1]);
              const ha = cur.a != null ? valueAt(run, id, cur.a) : null, hb = cur.b != null ? valueAt(run, id, cur.b) : null;
              const a = ha?.v ?? null, b = hb?.v ?? null;
              const show = (h: typeof ha) => (h == null ? '—' : h.v == null ? `unknown${h.raw ? ` (${h.raw})` : ''}` : fmt(h.v) + (h.raw && h.raw.length > 1 ? ` (${h.raw})` : ''));
              return <tr key={id}><td>{m?.label ?? id}</td><td>{m?.unit ?? 'no data yet'}</td><td>{show(ha)}</td><td>{show(hb)}</td><td>{a != null && b != null ? fmt(b - a) : '—'}</td>
                <td>{fmt(s?.min)}</td><td>{fmt(s?.max)}</td><td>{fmt(s?.mean)}</td><td>{fmt(s?.rms)}</td><td>{s?.n ?? 0}</td><td>{s?.missing ?? 0}</td></tr>; })}
          </tbody>
        </table>
      )}
      {more && <div className="meta num">
        {run && <span>engine: {run.engine}</span>}
        {cur.a != null && <span>A = {fmt(cur.a, 7)} s</span>}{cur.b != null && <span>B = {fmt(cur.b, 7)} s</span>}
        {dt != null && <span>Δt = {fmt(dt, 7)} s{dt !== 0 ? ` · 1/Δt = ${fmt(1 / Math.abs(dt))} Hz` : ''}</span>}
        {run && <span>dropped: {run.dropped} · rejected: {run.rejected}{run.dataQuality().length > 0 && <b role="status" title={run.dataQuality().join('; ')}> · data quality: {run.dataQuality().join('; ')}</b>}</span>}
        <span>Display is decimated (min/max envelope); statistics and CSV use raw samples. Unknown observations (quality missing) are gaps and are excluded from statistics.</span>
      </div>}
      {msg && <p className="note" role="status">{msg}</p>}
      {frameErr && <p className="note" role="alert">Display error: {frameErr}</p>}
    </section>
  );
}
