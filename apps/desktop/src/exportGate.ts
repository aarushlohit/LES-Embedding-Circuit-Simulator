// "Export record" is allowed only for work that ran: the code and circuit now on screen must be the ones the simulator executed without an
// error. Created by AarushLohit.
import { practicumOfExample, practicumOfExperiment, practicumOfFixture } from './practicumLock.ts';
type Files = { name: string; content: string }[];
type CircuitLike = { components: { id: string; externalType: string; attrs: unknown }[]; wires: { from: { component: string; pin: string }; to: { component: string; pin: string } }[] };

/** Identity of a run: all source plus the electrical circuit. Positions and wire colours are cosmetic and left out. */
export const runKey = (files: Files, extra: Record<string, string>, c: CircuitLike): string =>
  JSON.stringify([files.map((f) => [f.name, f.content]), Object.entries(extra).sort(), c.components.map((k) => [k.id, k.externalType, k.attrs]),
    c.wires.map((w) => [w.from.component, w.from.pin, w.to.component, w.to.pin])]);

const isStub = (src: string) => src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').replace(/\s/g, '') === 'voidsetup(){}voidloop(){}';

/** null when the record may be exported, otherwise what the student still has to do. */
export function exportBlocker(s: { files: Files; extra: Record<string, string>; circuit: CircuitLike; ranKey: string | null }): string | null {
  if ([...s.files.map((f) => f.content), ...Object.values(s.extra)].every((src) => !src.trim() || isStub(src))) return 'Write your code, then press Start.';
  if (!s.circuit.wires.length) return 'Wire your circuit, then press Start.';
  if (s.ranKey === null) return 'Press Start: your code and circuit must run without errors.';
  return s.ranKey === runKey(s.files, s.extra, s.circuit) ? null : 'Code or circuit changed: press Start again.';
}

/** What "Export record" exports for the work on screen. sketch: circuit + sketch; program: bundled ARM/VHDL source; model: an engine demo with no code of its own. */
export type RecordTarget = { n: number; kind: 'sketch' | 'program' | 'model' };
export function recordTarget(s: { practicum: number | null; exp: string; loadedExample: string | null; armFixture: string | null }): RecordTarget | null {
  if (s.practicum !== null) return { n: s.practicum, kind: 'sketch' }; // blank practicum
  const of = (n: number | null, kind: RecordTarget['kind']) => (n ? { n, kind } : null);
  if (s.exp === 'sandbox') return of(s.loadedExample === null ? null : practicumOfExample(s.loadedExample), 'sketch');
  if (s.exp === 'arm') return of(s.armFixture === null ? null : practicumOfFixture(s.armFixture), 'program');
  return of(practicumOfExperiment(s.exp), s.exp === 'traffic' || s.exp === 'counter' ? 'program' : 'model');
}
