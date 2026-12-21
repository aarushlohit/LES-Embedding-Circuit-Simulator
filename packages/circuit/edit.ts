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

export function addWire(c: Circuit, from: PinRef, to: PinRef, color = 'green', route: string[] = []): Circuit {
  if (!pinExists(c, from) || !pinExists(c, to)) throw new Error('both endpoints must be existing registry pins');
  if (same(from, to)) throw new Error('cannot connect a pin to itself');
  if (c.wires.some((w) => (same(w.from, from) && same(w.to, to)) || (same(w.from, to) && same(w.to, from)))) throw new Error('wire already exists');
  let n = c.wires.length + 1; while (c.wires.some((w) => w.id === `w${n}`)) n++;
  return { ...c, wires: [...c.wires, { id: `w${n}`, from, to, color, route }] };
}

export function removeWire(c: Circuit, id: string): Circuit {
  if (!c.wires.some((w) => w.id === id)) throw new Error(`no wire ${id}`);
  return { ...c, wires: c.wires.filter((w) => w.id !== id) };
}

/** Short, readable ids for new parts (r1, pot1, btn1 ...); unknown types fall back to the first letters of the type name. */
const ID_PREFIX: Record<string, string> = {
  'wokwi-resistor': 'r', 'wokwi-potentiometer': 'pot', 'wokwi-pushbutton': 'btn', 'wokwi-buzzer': 'bz', 'wokwi-led': 'led', 'wokwi-rgb-led': 'rgb', 'wokwi-7segment': 'seg', 'wokwi-lcd1602': 'lcd', 'wokwi-servo': 'servo',
  'wokwi-arduino-uno': 'uno', 'wokwi-esp32-devkit-v1': 'esp', 'wokwi-ntc-temperature-sensor': 'ntc', 'les-capacitor': 'c', 'les-diode': 'd', 'les-npn': 'q', 'les-nmos': 'q', 'les-dc-motor': 'm', 'les-tmp36': 'tmp', 'les-vibration': 'vib',
  'les-bmp280': 'bmp', 'les-sht31': 'sht', 'les-counter4': 'cnt', 'les-signal-gen': 'gen', 'les-soil-moisture': 'soil',
};

export function addComponent(c: Circuit, externalType: string, left = 120, top = 80, attrs: Record<string, string | number> = {}): Circuit {
  const def = REGISTRY[externalType];
  if (!def) throw new Error(`unknown component type ${externalType}`);
  if (![left, top].every((v) => Number.isFinite(v) && Math.abs(v) <= 1e6)) throw new RangeError('coordinates must be finite');
  const prefix = ID_PREFIX[externalType] ?? (externalType.replace(/^(wokwi|les)-/, '').replace(/[^a-z0-9]/gi, '').slice(0, 6) || 'part');
  let n = 1; while (c.components.some((x) => x.id === `${prefix}${n}`)) n++;
  const id = `${prefix}${n}`;
  const defaultAttrs: Record<string, string | number> = {};
  if (def.attrSchema) {
    for (const [k, s] of Object.entries(def.attrSchema)) {
      if (s.default !== undefined) defaultAttrs[k] = s.default;
    }
  }
  return {
    ...c,
    components: [
      ...c.components,
      { id, externalType, modelId: def.modelId, executable: def.fidelity !== 'visual-only', left: Math.round(left), top: Math.round(top), attrs: { ...defaultAttrs, ...attrs } },
    ],
  };
}

export function removeComponent(c: Circuit, id: string): Circuit {
  if (!c.components.some((x) => x.id === id)) throw new Error(`no component ${id}`);
  return {
    ...c,
    components: c.components.filter((x) => x.id !== id),
    wires: c.wires.filter((w) => w.from.component !== id && w.to.component !== id),
  };
}

/** Set one attribute of a component (validated against the registry's attribute types). */
export function setAttr(c: Circuit, id: string, key: string, value: string | number): Circuit {
  const comp = c.components.find((x) => x.id === id); if (!comp) throw new Error(`no component ${id}`);
  const def = REGISTRY[comp.externalType]; if (!def || !Object.hasOwn(def.attrs, key)) throw new Error(`${comp.externalType} has no attribute ${key}`);
  const v = def.attrs[key] === 'number' ? Number(value) : String(value);
  if (typeof v === 'number' && !Number.isFinite(v)) throw new Error(`${key} must be a number`);
  return { ...c, components: c.components.map((x) => (x.id === id ? { ...x, attrs: { ...x.attrs, [key]: v } } : x)) };
}
