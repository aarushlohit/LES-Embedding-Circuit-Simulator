// A wire keeps the path the user dragged. The path is stored as Wokwi-compatible route tokens ("h<n>" / "v<n>", relative moves from the
// first pin) and drawn as an orthogonal polyline ending on the second pin. Pure functions, no DOM. Created by AarushLohit.
type P = [number, number];
const MAX_TOKENS = 64, GRID = 10, STRAIGHT = 12;

function dist(p: P, a: P, b: P): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  if (!l) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
function rdp(pts: P[], eps: number): P[] {
  if (pts.length < 3) return pts;
  let mi = 0, md = 0; for (let i = 1; i < pts.length - 1; i++) { const d = dist(pts[i], pts[0], pts[pts.length - 1]); if (d > md) { md = d; mi = i; } }
  if (md <= eps) return [pts[0], pts[pts.length - 1]];
  return [...rdp(pts.slice(0, mi + 1), eps).slice(0, -1), ...rdp(pts.slice(mi), eps)];
}
const snap = (v: number) => Math.round(v / GRID) * GRID;

/** Route tokens for a drag path (diagram units). [] when the drag was essentially straight. */
export function routeFromDrag(pts: P[]): string[] {
  if (pts.length < 3) return [];
  const a = pts[0], z = pts[pts.length - 1];
  if (pts.every((p) => dist(p, a, z) < STRAIGHT)) return [];
  for (let eps = STRAIGHT; eps < 4096; eps *= 2) {
    const key = rdp(pts, eps).slice(1, -1); // interior corners only: the last leg goes to the end pin
    const tokens: { axis: 'h' | 'v'; n: number }[] = []; let cx = 0, cy = 0;
    const move = (axis: 'h' | 'v', n: number) => { if (!n) return; const last = tokens[tokens.length - 1]; if (last && last.axis === axis) last.n += n; else tokens.push({ axis, n }); };
    for (const k of key) {
      const tx = snap(k[0] - a[0]), ty = snap(k[1] - a[1]), dx = tx - cx, dy = ty - cy;
      if (Math.abs(dx) >= Math.abs(dy)) { move('h', dx); move('v', dy); } else { move('v', dy); move('h', dx); }
      cx = tx; cy = ty;
    }
    const out = tokens.filter((t) => t.n !== 0).map((t) => `${t.axis}${t.n}`);
    if (out.length <= MAX_TOKENS) return out;
  }
  return [];
}

/** Polyline for a wire: start, each route move, then an orthogonal elbow to the end pin. null when the route holds anything but h/v moves. */
export function routePoints(start: P, route: string[], end: P): P[] | null {
  const pts: P[] = [start]; let [x, y] = start; let lastAxis: 'h' | 'v' | null = null;
  for (const t of route) {
    const m = /^([hv])(-?\d{1,6}(?:\.\d{1,3})?)$/.exec(t); if (!m) return null;
    const n = Number(m[2]); if (m[1] === 'h') x += n; else y += n; lastAxis = m[1] as 'h' | 'v'; pts.push([x, y]);
  }
  if (x !== end[0] || y !== end[1]) {
    if (lastAxis === 'h') { if (y !== end[1]) pts.push([x, end[1]]); } else if (x !== end[0]) pts.push([end[0], y]);
    if (pts[pts.length - 1][0] !== end[0] || pts[pts.length - 1][1] !== end[1]) pts.push(end);
  }
  return pts;
}

/** SVG path through the points with rounded corners. */
export function polylinePath(pts: P[], r = 7): string {
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i - 1], c = pts[i], n = pts[i + 1];
    const l1 = Math.hypot(c[0] - p[0], c[1] - p[1]), l2 = Math.hypot(n[0] - c[0], n[1] - c[1]); const rr = Math.min(r, l1 / 2, l2 / 2);
    if (rr <= 0) continue;
    const a: P = [c[0] + ((p[0] - c[0]) / l1) * rr, c[1] + ((p[1] - c[1]) / l1) * rr], b: P = [c[0] + ((n[0] - c[0]) / l2) * rr, c[1] + ((n[1] - c[1]) / l2) * rr];
    d += ` L${a[0]} ${a[1]} Q${c[0]} ${c[1]} ${b[0]} ${b[1]}`;
  }
  const e = pts[pts.length - 1]; return `${d} L${e[0]} ${e[1]}`;
}
