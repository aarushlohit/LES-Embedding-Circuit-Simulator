// Connectivity rules (NOT an electrical solution). Created by AarushLohit.
import { deriveNets, type Circuit } from './index.ts';

/** True when `mcuPin` reaches the LED anode directly or through exactly one resistor, and the cathode is on an MCU GND.
 *  Used only to decide whether a firmware-driven pin state should be shown on a virtual LED. */
export function ledDrivenBy(c: Circuit, ledId: string, mcu: string, mcuPin: string): { ok: boolean; reason: string } {
  const nets = deriveNets(c); const netOf = (k: string) => nets.find((n) => n.includes(k)) ?? [k];
  const anode = netOf(`${ledId}:A`), cathode = netOf(`${ledId}:C`);
  if (anode === cathode || anode.includes(`${ledId}:C`)) return { ok: false, reason: 'LED anode and cathode are shorted' };
  if (!cathode.some((p) => p.startsWith(`${mcu}:GND`))) return { ok: false, reason: 'LED cathode is not connected to GND' };
  if (anode.includes(`${mcu}:${mcuPin}`)) return { ok: true, reason: `${mcu}:${mcuPin} drives the anode directly (no current limiting resistor)` };
  for (const comp of c.components.filter((x) => x.externalType === 'wokwi-resistor')) {
    const [a, b] = [`${comp.id}:1`, `${comp.id}:2`];
    if ((anode.includes(a) && netOf(b).includes(`${mcu}:${mcuPin}`)) || (anode.includes(b) && netOf(a).includes(`${mcu}:${mcuPin}`)))
      return { ok: true, reason: `${mcu}:${mcuPin} → ${comp.id} → ${ledId}:A, cathode to GND` };
  }
  return { ok: false, reason: `${mcu}:${mcuPin} does not reach the LED anode` };
}
