// Pencil-style drawings that show the kind of signal each practicum is about. Illustrations only (aria-hidden): never simulation data,
// and never the practicum's circuit or answer. Created by AarushLohit.
import { TRACES, LANE_H } from './signalTraces.ts';
import { sketch } from './sketchLine.ts';

export function SignalTrace({ id }: { id: string }) {
  const lanes = TRACES[id]; if (!lanes) return null; const seed = [...id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7);
  return (
    <svg className="signal-trace" viewBox={`0 0 240 ${LANE_H}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {lanes.map((d, i) => d.startsWith('~') ? <path key={i} d={sketch(d.slice(1), seed + i)} className="ref" />
        : <g key={i}><path d={sketch(d, seed + i)} /><path d={sketch(d, seed + i + 50, 1.5)} className="again" /></g>)}
    </svg>
  );
}
/** A quick pen stroke under a name. */
export const PenStroke = () => <svg className="pen-stroke" viewBox="0 0 300 14" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d="M3 9C52 4 118 3 176 5S268 8 296 4C246 7 176 9 122 12" /></svg>;
