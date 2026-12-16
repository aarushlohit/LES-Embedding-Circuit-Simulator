// Graph Studio advanced tools: "View: Line | Histogram | Spectrum" for one channel and "Export SVG". Histogram and
// spectrum use RAW samples in the visible range (analysis.ts); the SVG uses the same decimated view as the plot.
// Settings persist per panel in localStorage (failures ignored). Created by AarushLohit.
import { useEffect, useRef, useState } from 'react';
import { view, provenance, type TelemetryRun } from './telemetry.ts';
import { rawRange, histogram, spectrum, loadConfig, saveConfig, type PanelConfig } from './analysis.ts';
import { toSvg, type SvgInput } from './svgExport.ts';
import { scatterPairs, logAxisCheck } from './derived.ts';
import { exportGraphPng, exportText } from './host.ts';

type Props = { run: TelemetryRun | null; ids: string[]; title: string; range: [number, number]; stepped?: boolean };
const store = () => { try { return window.localStorage; } catch { return null; } };
const fmt = (v: number) => (Math.abs(v) >= 1e4 || (Math.abs(v) < 1e-3 && v !== 0) ? v.toExponential(3) : String(Number(v.toPrecision(4))));

function provLine(run: TelemetryRun, ids: string[]) {
  const labels = [...new Set(ids.map((id) => run.channels.get(id)?.meta).filter(Boolean).map((m) => provenance(m!.source, m!.quality).label))];
  return `${labels.join(' / ') || 'no data'} · engine ${run.engine} · run ${run.runId}`;
}

/** Builds the analysis chart for the current config, or a refusal message. */
function analyse(run: TelemetryRun, ids: string[], title: string, cfg: PanelConfig, [t0, t1]: [number, number]): { svg?: SvgInput; msg: string } {
  const id = cfg.channel && ids.includes(cfg.channel) ? cfg.channel : ids[0];
  const meta = run.channels.get(id)?.meta; const raw = rawRange(run, id, t0, t1);
  if (!meta || !raw) return { msg: `No data yet for ${id}.` };
  const name = `${meta.label} (${meta.unit})`, prov = provLine(run, [id]);
  if (cfg.view === 'scatter') {
    const idY = cfg.channelY && ids.includes(cfg.channelY) ? cfg.channelY : ids[ids.length > 1 ? 1 : 0];
    const my = run.channels.get(idY)?.meta; if (!my) return { msg: `No data yet for ${idY}.` };
    if (idY === id) return { msg: 'Scatter needs two different channels: select a second channel.' };
    const p = scatterPairs(run, id, idY, t0, t1);
    if (!p.x.length) return { msg: `No samples of ${meta.label} and ${my.label} share an exact timestamp with observed values (${p.excluded} excluded).` };
    if (cfg.logY) { const c = logAxisCheck(p.y); if (!c.ok) return { msg: `Log axis unavailable: ${c.reason}.` }; }
    const msg = `Scatter of ${p.x.length} raw sample pairs (${my.label} vs ${meta.label}); pairs only at exactly equal simulation timestamps, ${p.excluded} excluded (missing or unpaired); no interpolation.`;
    return { msg, svg: { title: `${title} — ${my.label} vs ${meta.label}`, provenance: prov, xLabel: name, x: p.x, points: true, logY: cfg.logY,
      series: [{ label: my.label, unit: my.unit, ys: p.y }], notes: [msg] } };
  }
  if (cfg.view === 'histogram') {
    const h = histogram(raw.v, cfg.bins);
    if (!h.n) return { msg: `No observed samples of ${name} in the visible range (${h.missing} missing).` };
    const msg = `Histogram of ${h.n} raw samples of ${name} in the visible range, ${h.counts.length} equal-width bin(s); ${h.missing} missing excluded.`;
    return { msg, svg: { title: `${title} — histogram of ${meta.label}`, provenance: prov, xLabel: name, x: h.edges, stepped: true,
      series: [{ label: 'count', unit: 'samples', ys: [...h.counts, h.counts[h.counts.length - 1]] }], notes: [msg] } };
  }
  const sp = spectrum(raw.tNs, raw.v, { window: cfg.window, removeMean: cfg.removeMean });
  if (!sp.ok) return { msg: `Spectrum not available: ${sp.reason}` };
  const msg = `Spectrum of ${sp.n} raw samples of ${name}; Δt = ${sp.dtNs} ns (fs = ${fmt(sp.fs)} Hz); zero-padded to ${sp.m} points (bin width ${fmt(sp.fs / sp.m)} Hz); ${sp.window === 'hann' ? 'Hann' : 'rectangular'} window${sp.removedMean != null ? `; mean ${fmt(sp.removedMean)} removed` : ''}. Amplitude = 2|X|/Σw (DC and Nyquist use |X|/Σw).`;
  if (cfg.logY) { const c = logAxisCheck(sp.amp); if (!c.ok) return { msg: `Log axis unavailable: ${c.reason}.` }; }
  return { msg, svg: { title: `${title} — spectrum of ${meta.label}`, provenance: prov, xLabel: 'Frequency (Hz)', x: sp.freq, logY: cfg.logY,
    series: [{ label: `amplitude of ${meta.label}`, unit: meta.unit, ys: sp.amp }], notes: [msg] } };
}

export function AnalysisView({ run, ids, title, range, stepped }: Props) {
  const [cfg, setCfg] = useState<PanelConfig>(() => loadConfig(store(), title));
  const [out, setOut] = useState<{ svg?: SvgInput; msg: string } | null>(null);
  const [msg, setMsg] = useState('');
  const latest = useRef({ run, ids, title, range, cfg }); latest.current = { run, ids, title, range, cfg };
  const set = (p: Partial<PanelConfig>) => setCfg((c) => { const n = { ...c, ...p }; saveConfig(store(), title, n); return n; });

  // Recompute at most twice a second (raw FFT can be large), only when inputs changed.
  useEffect(() => {
    if (cfg.view === 'time') { setOut(null); return; }
    let lastKey = '';
    const tick = () => {
      const l = latest.current; if (!l.run) return;
      const key = `${l.run.version}|${l.range[0]}|${l.range[1]}|${JSON.stringify(l.cfg)}|${l.ids.join(',')}`; if (key === lastKey) return; lastKey = key;
      try { setOut(analyse(l.run, l.ids, l.title, l.cfg, l.range)); } catch (e) { setOut({ msg: `Analysis failed: ${String((e as Error)?.message ?? e)}` }); }
    };
    tick(); const h = setInterval(tick, 500); return () => clearInterval(h);
  }, [cfg, run]);

  const exportGraph = async (format: 'SVG' | 'PNG') => {
    if (!run) return;
    try {
      let input: SvgInput | undefined;
      if (cfg.view === 'time') {
        const v = view(run, ids, range[0], range[1], 1000);
        input = { title, provenance: provLine(run, ids), xLabel: 'Simulation time (s)', x: v.x, stepped,
          series: ids.map((id, k) => { const m = run.channels.get(id)?.meta; return { label: m?.label ?? id, unit: m?.unit ?? '?', ys: v.ys[k] }; }),
          notes: [`Display data: ${v.raw} raw time points${v.raw > 2000 ? ', decimated to a min/max envelope' : ''}. Raw samples: use CSV export.`] };
      } else input = analyse(run, ids, title, cfg, range).svg;
      if (!input) { setMsg('Nothing to export for this view.'); return; }
      const name = `${run.runId}-${title.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}-${cfg.view}`.slice(0, 88) + '.svg';
      const svg = toSvg(input);
      const path = format === 'PNG' ? await exportGraphPng(svg) : await exportText(name, svg);
      setMsg(`Saved ${format} to ${path}`);
    } catch (e) { setMsg(`Export failed: ${e}`); }
  };

  return (
    <div className="analysis">
      <div className="tools" role="toolbar" aria-label={`${title} view and export`}>
        <label>View{' '}
          <select value={cfg.view} onChange={(e) => set({ view: e.target.value as PanelConfig['view'] })}>
            <option value="time">Line</option><option value="histogram">Histogram</option><option value="fft">Spectrum</option><option value="scatter">Scatter (XY)</option>
          </select>
        </label>
        {cfg.view !== 'time' && ids.length > 1 && (
          <select aria-label="Channel" value={cfg.channel && ids.includes(cfg.channel) ? cfg.channel : ids[0]} onChange={(e) => set({ channel: e.target.value })}>
            {ids.map((id) => <option key={id} value={id}>{run?.channels.get(id)?.meta.label ?? id}</option>)}
          </select>
        )}
        {cfg.view === 'scatter' && ids.length > 1 && (
          <select aria-label="Y channel" value={cfg.channelY && ids.includes(cfg.channelY) ? cfg.channelY : ids[1]} onChange={(e) => set({ channelY: e.target.value })}>
            {ids.map((id) => <option key={id} value={id}>Y: {run?.channels.get(id)?.meta.label ?? id}</option>)}
          </select>
        )}
        {(cfg.view === 'scatter' || cfg.view === 'fft') && <label><input type="checkbox" checked={cfg.logY} onChange={(e) => set({ logY: e.target.checked })} /> log Y</label>}
        {cfg.view === 'histogram' && <select aria-label="Bins" value={cfg.bins} onChange={(e) => set({ bins: Number(e.target.value) })}>{[8, 16, 32, 64, 128].map((b) => <option key={b} value={b}>{b} bins</option>)}</select>}
        {cfg.view === 'fft' && <>
          <select aria-label="Window" value={cfg.window} onChange={(e) => set({ window: e.target.value as PanelConfig['window'] })}><option value="hann">Hann window</option><option value="rect">No window</option></select>
          <label><input type="checkbox" checked={cfg.removeMean} onChange={(e) => set({ removeMean: e.target.checked })} /> remove mean</label>
        </>}
        <button className="pill" onClick={() => exportGraph('SVG')} disabled={!run}>Export SVG</button>
        <button className="pill" onClick={() => exportGraph('PNG')} disabled={!run}>Export PNG</button>
      </div>
      {cfg.view !== 'time' && out && <>
        {out.svg && <div className="analysis-chart" style={{ background: '#fff', overflowX: 'auto' }} dangerouslySetInnerHTML={{ __html: toSvg({ ...out.svg, notes: [] }).replace(/^<\?xml[^>]*>\s*/, '') }} />}
        <p className="note" role="status">{out.msg}</p>
      </>}
      {msg && <p className="note" role="status">{msg}</p>}
    </div>
  );
}
