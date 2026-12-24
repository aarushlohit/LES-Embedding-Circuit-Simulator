// Per-part live readouts and the control audit. Pure module (no React). Created by AarushLohit.
// Every row says where its number comes from, so a manual override can never be mistaken for a simulated measurement:
//   sim      = solved by the circuit/simulation engine from the wiring and the running firmware
//   firmware = what the sketch commanded (read-only)
//   manual   = set by the user in the properties bar (explicit override) -- NOT a measurement
//   input    = a user-adjustable input (knob, slider, button) that the simulation reads
import type { PartState } from '../../../packages/sim/world.ts';
export type Kind = 'sim' | 'firmware' | 'manual' | 'input';
export type Row = { label: string; value: string; kind: Kind };
export type PartLike = { id: string; externalType: string; attrs: Record<string, unknown> };
const f = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '–');

/** How each registered type is controlled/observed. The audit test requires an entry for EVERY registry type. */
export const CONTROL_SPEC: Record<string, { controls: string; graph: string[] }> = {
  'wokwi-arduino-uno': { controls: 'board: firmware-driven; pins observed in GPIO graph', graph: [] },
  'wokwi-esp32-devkit-v1': { controls: 'board: firmware-driven; pins observed in GPIO graph', graph: [] },
  'wokwi-led': { controls: 'read-only state/brightness/current; manual force on/off and manual intensity % (stepper)', graph: ['brightness', 'mA'] },
  'wokwi-resistor': { controls: 'value stepper (E12)', graph: [] },
  'wokwi-pushbutton': { controls: 'interactive: momentary or latch (switch)', graph: ['closed'] },
  'wokwi-potentiometer': { controls: 'knob + value stepper (live)', graph: ['value'] },
  'wokwi-buzzer': { controls: 'read-only on/frequency; volume attribute', graph: ['hz'] },
  'wokwi-ntc-temperature-sensor': { controls: 'slider + stepper (live, bounded)', graph: ['value'] },
  'les-capacitor': { controls: 'value/voltage attributes (steppers)', graph: [] },
  'les-diode': { controls: 'vf attribute (stepper)', graph: [] },
  'les-npn': { controls: 'hfe attribute (stepper); read-only conduction state', graph: [] },
  'les-dc-motor': { controls: 'load % (assumed model) and manual speed override; read-only speed/volts/current', graph: ['speed', 'volts', 'mA'] },
  'wokwi-rgb-led': { controls: 'channel levels (read-only unless a manual R/G/B intensity % override is set)', graph: ['r', 'g', 'b'] },
  'wokwi-7segment': { controls: 'read-only lit segments', graph: [] },
  'wokwi-lcd1602': { controls: 'read-only live text', graph: [] },
  'wokwi-servo': { controls: 'firmware command (read-only) vs actual position; manual angle override', graph: ['angle', 'commanded'] },
  'les-nmos': { controls: 'vth attribute (stepper); read-only on/off', graph: [] },
  'les-vibration': { controls: 'slider + level/freq steppers (live)', graph: ['value'] },
  'les-tmp36': { controls: 'slider + stepper (live, bounded)', graph: ['value'] },
  'les-bmp280': { controls: 'slider + steppers (temperature, pressure)', graph: ['value'] },
  'les-sht31': { controls: 'slider + steppers (temperature, humidity)', graph: ['value'] },
  'les-counter4': { controls: 'read-only count (driven by its clock pin)', graph: ['count'] },
  'les-signal-gen': { controls: 'freq stepper', graph: [] },
  'les-soil-moisture': { controls: 'slider + stepper (live, bounded)', graph: ['value'] },
};

export function readouts(c: PartLike, st: PartState | undefined): Row[] {
  const r: Row[] = []; const a = c.attrs; if (!st) return r;
  switch (c.externalType) {
    case 'wokwi-led': if (st.led) { r.push({ label: 'State', value: st.led.on ? 'ON' : 'off', kind: st.led.manual ? 'manual' : 'sim' }, { label: 'Brightness', value: `${f(st.led.brightness * 100, 0)} %`, kind: st.led.manual ? 'manual' : 'sim' }); if (!st.led.manual) r.push({ label: 'Current', value: `${f(st.led.mA, 2)} mA`, kind: 'sim' }); } break;
    case 'wokwi-pushbutton': r.push({ label: 'Contact', value: st.pressed ? 'closed' : 'open', kind: 'input' }, { label: 'Mode', value: String(a.mode ?? 'momentary'), kind: 'input' }); break;
    case 'wokwi-buzzer': if (st.buzzer) r.push({ label: 'Sounding', value: st.buzzer.on ? `${f(st.buzzer.hz, 0)} Hz` : 'silent', kind: 'sim' }); break;
    case 'les-dc-motor': if (st.motor) { const m = st.motor;
      r.push({ label: 'Speed', value: `${f(Math.abs(m.speed) * 100, 0)} %${m.speed < 0 ? ' reverse' : ''}`, kind: m.manual ? 'manual' : 'sim' }, { label: 'Terminal voltage', value: `${f(m.volts, 2)} V`, kind: 'sim' }, { label: 'Current', value: `${f(m.mA, 1)} mA`, kind: 'sim' }, { label: 'Electrical power', value: `${f(Math.abs(m.volts) * m.mA, 1)} mW`, kind: 'sim' }, { label: 'Load', value: `${f(m.load ?? 0, 0)} % (assumed model)`, kind: 'input' }); } break;
    case 'wokwi-servo': if (st.servo) { const s = st.servo;
      r.push({ label: 'Commanded', value: s.commanded === null ? 'none (no PWM)' : `${f(s.commanded, 0)}°`, kind: 'firmware' }, { label: 'Actual position', value: `${f(s.angle, 0)}°${s.manual ? ' (manual)' : ''}`, kind: s.manual ? 'manual' : 'sim' }, { label: 'Powered', value: s.powered ? 'yes' : 'no', kind: 'sim' }); } break;
    case 'wokwi-rgb-led': if (st.rgb) r.push({ label: 'R / G / B', value: `${f(st.rgb.r * 100, 0)} / ${f(st.rgb.g * 100, 0)} / ${f(st.rgb.b * 100, 0)} %`, kind: st.rgb.manual ? 'manual' : 'sim' }); break;
    case 'wokwi-7segment': if (st.seg) r.push({ label: 'Lit segments', value: Object.entries(st.seg).filter(([, on]) => on).map(([k]) => k).join(' ') || 'none', kind: 'sim' }); break;
    case 'wokwi-lcd1602': if (st.lcd) { if (!st.lcd.showing) r.push({ label: 'Display', value: st.lcd.powered ? 'no matching LiquidCrystal wiring' : 'unpowered or RW not grounded', kind: 'sim' }); else st.lcd.lines.forEach((l, i) => r.push({ label: `Line ${i + 1}`, value: l.trimEnd() || '(blank)', kind: 'firmware' })); } break;
    case 'les-nmos': case 'les-npn': if (st.on !== undefined) r.push({ label: 'Conducting', value: st.on ? 'yes' : 'no', kind: 'sim' }); break;
    case 'les-counter4': r.push({ label: 'Count', value: String(st.value ?? 0), kind: 'sim' }); break;
    case 'wokwi-potentiometer': case 'wokwi-ntc-temperature-sensor': case 'les-tmp36': case 'les-bmp280': case 'les-sht31': case 'les-soil-moisture': case 'les-vibration':
      if (st.value !== undefined) r.push({ label: 'Input value', value: String(Math.round(st.value * 100) / 100), kind: 'input' }); if (st.powered !== undefined) r.push({ label: 'Powered', value: st.powered ? 'yes' : 'no', kind: 'sim' }); break;
  }
  return r;
}
export const KIND_LABEL: Record<Kind, string> = { sim: 'simulated', firmware: 'firmware', manual: 'MANUAL', input: 'input' };

/** Numeric per-part telemetry for the live graph. Manual overrides go to channels whose label says "(manual)". */
export type PartSample = { channel: string; label: string; unit: string; value: number };
export function partSamples(c: PartLike, st: PartState | undefined): PartSample[] {
  const o: PartSample[] = []; if (!st) return o; const id = c.id; const P = (k: string, label: string, unit: string, value: number) => o.push({ channel: `part.${id}.${k}`, label: `${id} ${label}`, unit, value });
  if (st.led) { const m = !!st.led.manual; P(m ? 'brightness_manual' : 'brightness', `brightness${m ? ' (manual)' : ''}`, '%', st.led.brightness * 100); if (!m) P('mA', 'current', 'mA', st.led.mA); }
  if (st.motor) { const m = !!st.motor.manual; P(m ? 'speed_manual' : 'speed', `speed${m ? ' (manual)' : ''}`, '%', st.motor.speed * 100); P('volts', 'voltage', 'V', st.motor.volts); P('mA', 'current', 'mA', st.motor.mA); }
  if (st.servo) { if (st.servo.commanded !== null) P('commanded', 'commanded angle (firmware)', '°', st.servo.commanded); const m = !!st.servo.manual; P(m ? 'angle_manual' : 'angle', `position${m ? ' (manual)' : ''}`, '°', st.servo.angle); }
  if (st.buzzer) P('hz', 'frequency', 'Hz', st.buzzer.hz);
  if (st.rgb) { const m = st.rgb.manual ? ' (manual)' : '', k = st.rgb.manual ? '_manual' : ''; P(`r${k}`, `red${m}`, '%', st.rgb.r * 100); P(`g${k}`, `green${m}`, '%', st.rgb.g * 100); P(`b${k}`, `blue${m}`, '%', st.rgb.b * 100); }
  if (c.externalType === 'wokwi-pushbutton') P('closed', 'contact (1=closed)', '', st.pressed ? 1 : 0);
  if (c.externalType === 'les-counter4') P('count', 'count', '', st.value ?? 0);
  else if (st.value !== undefined && c.externalType !== 'les-counter4') P('value', 'input', '', st.value);
  return o;
}

export type PartGraph = { key: string; title: string; ids: string[] };
/** Which part graphs a student sees first. Main: % (brightness, speed), servo angle and the hardware counter's count (the result of Practicum 12).
 *  More: mA, V and set inputs (sliders, buttons). The buzzer frequency (Hz) has no graph; the part's live readout still shows it. */
export function partGraphs(ids: string[], unitOf: (id: string) => string): { main: PartGraph[]; more: PartGraph[] } {
  const main = new Map<string, PartGraph>(), more = new Map<string, PartGraph>();
  const put = (m: Map<string, PartGraph>, key: string, title: string, id: string) => { const g = m.get(key) ?? { key, title, ids: [] }; g.ids.push(id); m.set(key, g); };
  for (const id of ids) {
    const u = unitOf(id); if (u === 'Hz') continue;
    if (/\.count$/.test(id)) put(main, 'count', 'Counter count', id);
    else if (u === '%' || u === '°') put(main, u, u === '%' ? 'Part output (%)' : 'Servo angle (°)', id);
    else if (u === '') put(more, 'input', 'Inputs you set (sliders and buttons)', id);
    else put(more, u, u === 'mA' ? 'Part current (mA)' : u === 'V' ? 'Part voltage (V)' : `Part measurements (${u})`, id);
  }
  return { main: [...main.values()], more: [...more.values()] };
}
