// Server-side pieces of the practicum site that reuse the desktop app's own drawings. Created by AarushLohit.
import { renderToStaticMarkup } from 'react-dom/server';
import { importWokwi, type Circuit } from '../packages/circuit/index.ts';
import { REGISTRY } from '../packages/circuit/registry.ts';
import { isMcu, type PartState } from '../packages/sim/world.ts';
import { geometry, PartArt, type Dir } from '../apps/desktop/src/parts.tsx';
import { wirePath } from '../apps/desktop/src/CircuitView.tsx';
import { SignalTrace, PenStroke } from '../apps/desktop/src/SignalTrace.tsx';
export { exampleById } from '../apps/desktop/src/examples.ts';
export { LAB_LIST } from '../apps/desktop/src/labs.ts';
export { PRACTICUMS } from '../apps/desktop/src/practicum.ts';
export { buildAgentPrompt } from '../apps/desktop/src/help/agentPrompt.ts';
export { REGISTRY };

const WIRE: Record<string, string> = { green: '#2fb344', red: '#e5484d', black: '#3a3a3c', blue: '#2f7bff', orange: '#ff9500', yellow: '#e0b400', purple: '#9b59b6' };
const noop = { press: () => {}, knob: () => {}, slider: () => {} };
export function parse(diagram: object): Circuit { const r = importWokwi(JSON.stringify(diagram)); if (!r.ok || r.diagnostics.length) throw new Error(JSON.stringify(r.diagnostics)); return r.circuit; }

export function circuitSvg(c: Circuit, parts: Record<string, PartState>, title: string, prefix: string): string {
  const at = new Map(c.components.map((k) => [k.id, k])); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const k of c.components) { const g = geometry(k.externalType); x0 = Math.min(x0, k.left - 34); y0 = Math.min(y0, k.top - 40); x1 = Math.max(x1, k.left + g.w + 40); y1 = Math.max(y1, k.top + g.h + 40); }
  const pin = (r: { component: string; pin: string }): [number, number, Dir] => { const k = at.get(r.component)!; const p = geometry(k.externalType).pins[r.pin]; return [k.left + p[0], k.top + p[1], p[2]]; };
  const html = renderToStaticMarkup(
    <svg className="circuit" viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`} role="img" aria-label={title}>
      {c.components.map((k) => <g key={k.id} transform={`translate(${k.left} ${k.top})`}>
        <PartArt type={k.externalType} id={k.id} attrs={k.attrs as Record<string, string | number>} st={parts[k.id]} active={false} h={noop} label={k.externalType.includes('uno') ? 'Arduino UNO' : k.externalType.includes('esp32') ? 'ESP32' : ''} />
        <text x={0} y={-8} className="part-label">{k.id}{k.externalType === 'wokwi-resistor' ? ` ${String(k.attrs.value)} Ω` : ''}</text></g>)}
      {c.wires.map((w) => <path key={w.id} d={wirePath(pin(w.from), pin(w.to))} stroke={WIRE[w.color] ?? w.color} className="wire" />)}
      {c.components.map((k) => { const g = geometry(k.externalType); const used = new Set(c.wires.flatMap((w) => [w.from, w.to]).filter((r) => r.component === k.id).map((r) => r.pin));
        return <g key={k.id} transform={`translate(${k.left} ${k.top})`}>{Object.entries(g.pins).map(([n, [px, py, d]]) => <g key={n}><circle cx={px} cy={py} r={3.6} className={used.has(n) ? 'pin used' : 'pin'} />
          {isMcu(k.externalType) ? <text transform={`translate(${px + 3} ${py + (py === 0 ? 8 : -8)}) rotate(-90)`} textAnchor={py === 0 ? 'end' : 'start'} className="pin-label mcu">{n.replace('GND.', 'G')}</text>
            : <text x={px + 5} y={py + (d === 'down' ? 12 : d === 'up' ? -6 : 3)} className="pin-label">{n}</text>}</g>)}</g>; })}
    </svg>);
  // several figures can share a page: keep gradient ids unique, and drop on-screen hints that only make sense in the app
  return html.replace(/glow-/g, `${prefix}-glow-`).replace(/<text[^>]*>(click &amp; hold|pressed)<\/text>/g, '');
}
export const trace = (id: string) => renderToStaticMarkup(<SignalTrace id={id} />);
export const stroke = () => renderToStaticMarkup(<PenStroke />);
