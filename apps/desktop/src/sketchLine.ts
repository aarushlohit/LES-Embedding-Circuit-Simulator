// Turns a clean drawing into a hand-drawn one: strokes lean, bow and overshoot a little, the same way every time. Created by AarushLohit.
type P = [number, number];
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** Absolute M, L, H, V and Z only (all that signalTraces.ts uses). */
export function points(d: string): P[][] {
  const out: P[][] = []; let cur: P[] = [], x = 0, y = 0;
  for (const m of d.matchAll(/([MLHVZ])([^MLHVZ]*)/g)) {
    const n = m[2].trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (m[1] === 'Z') { cur.push(cur[0]); continue; }
    if (m[1] === 'H') x = n[0]; else if (m[1] === 'V') y = n[0]; else [x, y] = n;
    if (m[1] === 'M') { cur = []; out.push(cur); } cur.push([x, y]);
  }
  // one flat run is one stroke of the pen, not many short ones
  return out.map((l) => l.filter(([px, py], i) => { const b = l[i - 1], c = l[i + 1]; return !b || !c || !((b[1] === py && py === c[1]) || (b[0] === px && px === c[0])); }));
}
const f = (n: number) => +n.toFixed(2);
export function sketch(d: string, seed: number, amount = 1): string {
  const r = rng(seed); const j = (a: number) => (r() * 2 - 1) * a * amount; let out = '';
  for (const line of points(d)) {
    const dense = line.length > 60; const ph = r() * 6; // sampled curves drift slowly; straight strokes get their own lean and bow
    if (dense) { out += line.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)} ${f(y + Math.sin(i * 0.09 + ph) * 1.1 * amount)}`).join(''); continue; }
    const pts = line.map(([x, y]): P => [x + j(0.7), y + j(0.9)]); out += `M${f(pts[0][0])} ${f(pts[0][1])}`;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i]; const len = Math.hypot(bx - ax, by - ay) || 1; const over = Math.min(1.3, len * 0.06) * amount;
      const ex = bx + ((bx - ax) / len) * over, ey = by + ((by - ay) / len) * over; const bow = Math.min(1.4, len * 0.05);
      out += `Q${f((ax + bx) / 2 + j(bow))} ${f((ay + by) / 2 + j(bow))} ${f(ex)} ${f(ey)}L${f(bx)} ${f(by)}`;
    }
  }
  return out;
}
