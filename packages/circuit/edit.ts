// Pure, validated edit operations on the canonical circuit. Each returns a NEW circuit or throws.
import type { Circuit, PinRef } from './index.ts';
import { REGISTRY } from './registry.ts';

const pinExists = (c: Circuit, r: PinRef) => {
  const comp = c.components.find((x) => x.id === r.component);
  if (!comp) return false; const def = REGISTRY[comp.externalType]; return !!def && r.pin in def.pins;
};
const same = (a: PinRef, b: PinRef) => a.component === b.component && a.pin === b.pin;

export function moveComponent(c: Circuit, id: string, left: number, top: number): Circuit {
  if (![left, top].every((v) => Number.isFinite(v) && Math.abs(v) <= 1e6)) throw new RangeError('coordinates must be finite');
  if (!c.components.some((x) => x.id === id)) throw new Error(`no component ${id}`);
  return { ...c, components: c.components.map((x) => (x.id === id ? { ...x, left: Math.round(left), top: Math.round(top) } : x)) };
}

export function addWire(c: Circuit, from: PinRef, to: PinRef, color = 'green'): Circuit {
  if (!pinExists(c, from) || !pinExists(c, to)) throw new Error('both endpoints must be existing registry pins');
  if (same(from, to)) throw new Error('cannot connect a pin to itself');
  if (c.wires.some((w) => (same(w.from, from) && same(w.to, to)) || (same(w.from, to) && same(w.to, from)))) throw new Error('wire already exists');
  let n = c.wires.length + 1; while (c.wires.some((w) => w.id === `w${n}`)) n++;
  return { ...c, wires: [...c.wires, { id: `w${n}`, from, to, color, route: [] }] };
}

export function removeWire(c: Circuit, id: string): Circuit {
  if (!c.wires.some((w) => w.id === id)) throw new Error(`no wire ${id}`);
  return { ...c, wires: c.wires.filter((w) => w.id !== id) };
}
