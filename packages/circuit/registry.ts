// Component registry (Gate A subset). Pin names here are LES's own registry and are
// NOT verified against Wokwi's; compatibility is claimed only for this subset.
export type PinType = 'power' | 'ground' | 'analog' | 'digital' | 'bus' | 'passive';
export type ComponentDef = { modelId: string; fidelity: 'firmware-capable' | 'behavioral' | 'visual-only'; pins: Record<string, PinType>; attrs: Record<string, 'string' | 'number'> };

const uno: Record<string, PinType> = { '5V': 'power', '3V3': 'power', 'VIN': 'power', 'GND.1': 'ground', 'GND.2': 'ground', 'GND.3': 'ground' };
for (let i = 0; i <= 13; i++) uno[String(i)] = 'digital';
for (let i = 0; i <= 5; i++) uno[`A${i}`] = 'analog';

export const REGISTRY: Record<string, ComponentDef> = {
  'wokwi-arduino-uno': { modelId: 'les.mcu.arduino-uno', fidelity: 'firmware-capable', pins: uno, attrs: {} },
  'wokwi-led': { modelId: 'les.passive.led', fidelity: 'behavioral', pins: { A: 'passive', C: 'passive' }, attrs: { color: 'string' } },
  'wokwi-resistor': { modelId: 'les.passive.resistor', fidelity: 'behavioral', pins: { '1': 'passive', '2': 'passive' }, attrs: { value: 'string' } },
};
