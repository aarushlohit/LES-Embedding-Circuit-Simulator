// Vector SVG export of a Graph Studio panel from the same (decimated) view data the panel draws. Pure function: no DOM.
// Series are distinguished by dash pattern (DASH, shared with GraphPanel), not colour only. Missing values break the
// line (gap); nothing is interpolated. Created by AarushLohit.

/** Per-series dash patterns, in series order. GraphPanel uses the same table so exports match the screen. */
export const DASH: number[][] = [[], [7, 4], [2, 3], [10, 3, 2, 3], [1, 5], [14, 4], [4, 2, 1, 2], [3, 3, 9, 3]]; // 8 distinct patterns: up to 8 simultaneous channels stay distinguishable without colour

export type SvgSeries = { label: string; unit: string; ys: readonly (number | null)[] };
export type SvgInput = {
  title: string; provenance: string; xLabel: string; x: readonly number[]; series: readonly SvgSeries[];
  width?: number; height?: number; stepped?: boolean; notes?: readonly string[];
  /** Draw markers instead of a connected path (scatter). */ points?: boolean;
  /** Logarithmic y axis (base 10). Caller must have verified every plotted value is > 0 (logAxisCheck); otherwise toSvg throws. */ logY?: boolean;
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (v: number) => (Number.isFinite(v) ? String(Math.round(v * 100) / 100) : '0');
const fmt = (v: number) => (!Number.isFinite(v) ? '' : v === 0 ? '0' : Math.abs(v) >= 1e4 || Math.abs(v) < 1e-3 ? v.toExponential(2) : String(Number(v.toPrecision(4))));

function niceTicks(lo: number, hi: number, count = 5): number[] {
  const span = hi - lo; if (!(span > 0) || !Number.isFinite(span)) return [lo];
  const raw = span / count, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  const step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
  const out: number[] = []; for (let t = Math.ceil(lo / step) * step; t <= hi + step * 1e-9; t += step) out.push(Math.abs(t) < step * 1e-9 ? 0 : t);
  return out;
}
function extent(vals: Iterable<number | null>): [number, number] | null {
  let lo = Infinity, hi = -Infinity; for (const v of vals) if (v != null && Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (lo === Infinity) return null;
  if (lo === hi) { const pad = lo === 0 ? 0.5 : Math.abs(lo) * 0.1; return [lo - pad, hi + pad]; } // display range only
  return [lo, hi];
}

export function toSvg(o: SvgInput): string {
  if (o.logY) for (const sr of o.series) for (const y of sr.ys) if (y != null && !(y > 0)) throw new Error('logarithmic axis requires every plotted value to be > 0');
  const LY = (v: number) => (o.logY ? Math.log10(v) : v);
  const W = o.width ?? 900, units = [...new Set(o.series.map((s) => s.unit))];
  const notes = o.notes ?? [], legendRows = o.series.length;
  const L = 80, R = units.length > 1 ? 80 : 30, T = 44, plotH = (o.height ?? 420) - 0;
  const B = 56 + legendRows * 18 + 18 + notes.length * 16 + 10;
  const H = T + plotH - 120 + B, pw = W - L - R, ph = plotH - 120;
  const xe = extent(o.x) ?? [0, 1];
  const ye = new Map(units.map((u) => [u, extent(o.series.filter((s) => s.unit === u).flatMap((s) => s.ys.map((y) => (y == null ? y : LY(y))))) ?? [0, 1]] as const));
  const px = (x: number) => L + ((x - xe[0]) / (xe[1] - xe[0])) * pw;
  const py = (u: string, y: number) => { const [a, b] = ye.get(u)!; return T + ph - ((LY(y) - a) / (b - a)) * ph; };
  const tickY = (a: number, b: number) => (o.logY ? niceTicks(a, b).filter(Number.isInteger).map((e) => 10 ** e) : niceTicks(a, b));
  const out: string[] = [];
  out.push('<?xml version="1.0" encoding="UTF-8"?>');
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${num(H)}" viewBox="0 0 ${W} ${num(H)}" font-family="system-ui, sans-serif" font-size="12">`);
  out.push(`<title>${esc(o.title)}</title>`);
  out.push(`<rect x="0" y="0" width="${W}" height="${num(H)}" fill="#ffffff"/>`);
  out.push(`<text x="${L}" y="24" font-size="15" font-weight="600" fill="#111111">${esc(o.title)}</text>`);
  // axes frame and grid
  out.push(`<rect x="${L}" y="${T}" width="${num(pw)}" height="${num(ph)}" fill="none" stroke="#333333" stroke-width="1"/>`);
  for (const t of niceTicks(xe[0], xe[1])) {
    const x = num(px(t));
    out.push(`<line x1="${x}" y1="${T}" x2="${x}" y2="${num(T + ph)}" stroke="#dddddd" stroke-width="0.5"/>`);
    out.push(`<text x="${x}" y="${num(T + ph + 16)}" text-anchor="middle" fill="#333333">${esc(fmt(t))}</text>`);
  }
  out.push(`<text x="${num(L + pw / 2)}" y="${num(T + ph + 36)}" text-anchor="middle" fill="#111111">${esc(o.xLabel)}</text>`);
  units.slice(0, 2).forEach((u, i) => {
    const [a, b] = ye.get(u)!, ax = i === 0 ? L : L + pw;
    for (const t of tickY(a, b)) {
      const y = num(py(u, t));
      if (i === 0) out.push(`<line x1="${L}" y1="${y}" x2="${num(L + pw)}" y2="${y}" stroke="#dddddd" stroke-width="0.5"/>`);
      out.push(`<text x="${num(i === 0 ? ax - 6 : ax + 6)}" y="${y}" dy="4" text-anchor="${i === 0 ? 'end' : 'start'}" fill="#333333">${esc(fmt(t))}</text>`);
    }
    const names = o.series.filter((s) => s.unit === u).map((s) => s.label).join(', ');
    const lx = num(i === 0 ? 16 : W - 12), ly = num(T + ph / 2);
    out.push(`<text x="${lx}" y="${ly}" text-anchor="middle" transform="rotate(-90 ${lx} ${ly})" fill="#111111">${esc(`${names} (${u})`)}</text>`);
  });
  // series: exactly one path each; a missing value starts a new subpath
  o.series.forEach((s, k) => {
    let d = '', pen = false, prevY = 0;
    const n = Math.min(s.ys.length, o.x.length);
    for (let i = 0; i < n; i++) {
      const y = s.ys[i], x = o.x[i];
      if (y == null || !Number.isFinite(y) || !Number.isFinite(x)) { pen = false; continue; }
      const X = num(px(x)), Y = num(py(s.unit, y));
      if (!pen) d += `M${X} ${Y}`;
      else if (o.stepped) d += (Y === num(prevY) ? `H${X}` : `H${X}V${Y}`);
      else d += `L${X} ${Y}`;
      pen = true; prevY = py(s.unit, y);
    }
    if (o.points) { const pts: string[] = []; for (let i = 0; i < n; i++) { const y = s.ys[i], x = o.x[i]; if (y == null || !Number.isFinite(y) || !Number.isFinite(x)) continue; pts.push(`<circle cx="${num(px(x))}" cy="${num(py(s.unit, y))}" r="2.5" fill="none" stroke="#111111"/>`); } out.push(`<g class="series" data-label="${esc(s.label)}">${pts.join('')}</g>`); return; }
    const dash = DASH[k % DASH.length];
    out.push(`<path class="series" data-label="${esc(s.label)}" fill="none" stroke="#111111" stroke-width="1.5"${dash.length ? ` stroke-dasharray="${dash.join(' ')}"` : ''} d="${d}"/>`);
  });
  // legend (dash sample + label with unit), attribution, notes
  let y = T + ph + 60;
  o.series.forEach((s, k) => {
    const dash = DASH[k % DASH.length], ext = units.indexOf(s.unit) >= 2 ? ` [own scale ${fmt(ye.get(s.unit)![0])} … ${fmt(ye.get(s.unit)![1])}]` : '';
    out.push(`<line x1="${L}" y1="${y - 4}" x2="${L + 36}" y2="${y - 4}" stroke="#111111" stroke-width="1.5"${dash.length ? ` stroke-dasharray="${dash.join(' ')}"` : ''}/>`);
    out.push(`<text x="${L + 44}" y="${y}" fill="#111111">${esc(`${s.label} (${s.unit})${ext}`)}</text>`);
    y += 18;
  });
  out.push(`<text x="${L}" y="${y + 4}" fill="#111111">${esc(`Created by AarushLohit · ${o.provenance}`)}</text>`); y += 22;
  for (const n of notes) { out.push(`<text x="${L}" y="${y}" font-size="11" fill="#444444">${esc(n)}</text>`); y += 16; }
  out.push('</svg>');
  return out.join('\n') + '\n';
}
