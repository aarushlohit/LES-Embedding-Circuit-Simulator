// Circuit diagram → standalone SVG → PNG for the practicum record. finalizeCircuitSvg is pure (testable); the DOM helpers run in the browser/webview.
// Created by AarushLohit.
export type Bounds = { x: number; y: number; w: number; h: number };

/** Clean a serialized, style-inlined canvas SVG: drop hit-test shapes, interaction attributes and the grid background; size it to `b` on white. */
export function finalizeCircuitSvg(markup: string, b: Bounds): string {
  let s = markup.replace(/<(circle|path|rect)\b[^>]*?(?:fill|stroke)="transparent"[^>]*?(?:\/>|>\s*<\/\1>)/g, '');
  s = s.replace(/<rect\b[^>]*fill="url\(#[^)]*\)"[^>]*?(?:\/>|>\s*<\/rect>)/g, '');
  s = s.replace(/\s(?:tabindex|role|aria-[\w-]+|pointer-events|pointerEvents)="[^"]*"/g, '').replace(/\scursor="[^"]*"/g, '').replace(/\sstyle="([^"]*)"/g, (_m, st: string) => { const k = st.split(';').map((x) => x.trim()).filter((x) => x && !/^cursor\s*:/.test(x)); return k.length ? ` style="${k.join('; ')}"` : ''; });
  const open = /^<svg\b[^>]*>/.exec(s); if (!open) throw new Error('not an svg');
  const attrs = open[0].replace(/\s(?:viewBox|width|height)="[^"]*"/g, '').replace(/^<svg/, '').replace(/>$/, '');
  const xmlns = /xmlns="/.test(attrs) ? '' : ' xmlns="http://www.w3.org/2000/svg"';
  return `<svg${xmlns}${attrs} viewBox="${b.x} ${b.y} ${b.w} ${b.h}" width="${b.w}" height="${b.h}"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="#ffffff"/>${s.slice(open[0].length)}`;
}

const PROPS = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'font-family', 'font-size', 'font-weight', 'text-anchor', 'fill-opacity', 'stroke-opacity'];
/** Serialize the live canvas with computed styles inlined (the app stylesheet is not available inside a standalone image) and measure the drawn circuit. null when nothing is drawn. */
export function circuitSvgMarkup(svg: SVGSVGElement): { markup: string; bounds: Bounds } | null {
  const parts = Array.from(svg.querySelectorAll<SVGGraphicsElement>('g[aria-label][transform], path.wire')); if (!parts.length) return null;
  const ctm = svg.getScreenCTM(); if (!ctm) return null; const inv = ctm.inverse();
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const el of parts) { const r = el.getBoundingClientRect(); for (const [cx, cy] of [[r.left, r.top], [r.right, r.bottom]]) { const p = new DOMPoint(cx, cy).matrixTransform(inv); x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); } }
  const pad = 24; const bounds = { x: Math.floor(x0 - pad), y: Math.floor(y0 - pad), w: Math.ceil(x1 - x0 + 2 * pad), h: Math.ceil(y1 - y0 + 2 * pad) };
  const clone = svg.cloneNode(true) as SVGSVGElement; const src = [svg, ...Array.from(svg.querySelectorAll('*'))], dst = [clone, ...Array.from(clone.querySelectorAll('*'))];
  src.forEach((el, i) => { const cs = getComputedStyle(el); const st = PROPS.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(';'); dst[i].setAttribute('style', el.matches('.part-label') ? `${st};fill:#1a1a1a` : el.matches('.pin-label:not(.mcu)') ? `${st};fill:#555555` : st); }); // labels printed on the canvas take the theme's text colour, which is nearly white in Chalkboard; the picture is on white paper
  clone.querySelectorAll('.part-hover').forEach((e) => e.remove());
  return { markup: finalizeCircuitSvg(new XMLSerializer().serializeToString(clone), bounds), bounds };
}

/** Rasterize an SVG string to PNG bytes (width in pixels). */
export async function svgToPng(svg: string, width: number, height: number): Promise<Uint8Array> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image(); img.src = url; await img.decode();
    const scale = Math.max(1, Math.min(3, 1600 / width)); const canvas = document.createElement('canvas'); canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Canvas unavailable'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('PNG encoding failed'))), 'image/png'));
    return new Uint8Array(await blob.arrayBuffer());
  } finally { URL.revokeObjectURL(url); }
}
