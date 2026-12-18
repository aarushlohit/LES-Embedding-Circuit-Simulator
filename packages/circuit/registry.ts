// Component registry (Gate A subset + P0 catalog data). Pin names here are LES's own registry and are
// NOT verified against Wokwi's; compatibility is claimed only for this subset.
// `wokwi-*` type names below follow Wokwi's public part names, but their PIN names are LES-registry names
// (not checked against Wokwi's element definitions). `les-*` types have no Wokwi counterpart.
export type PinType = 'power' | 'ground' | 'analog' | 'digital' | 'bus' | 'passive';
export type ComponentDef = {
  modelId: string; fidelity: 'firmware-capable' | 'behavioral' | 'visual-only'; pins: Record<string, PinType>; attrs: Record<string, 'string' | 'number'>;
  /** Human name for UI. */
  label?: string;
  /** Electrical typing used by AutoFix (optional, additive). */
  electrical?: Record<string, ElectricalPin>;
  /** Units and bounds for attributes (data only; import still validates only `attrs` types). */
  attrSchema?: Record<string, AttrSchema>;
  /** Pin groups connected inside the part (e.g. the UNO's GND pins, a pushbutton's paired legs). */
  internal?: string[][];
  /** Present on microcontroller boards. */
  board?: BoardInfo;
};

/** io = MCU GPIO whose direction is set by firmware (unknown to LES); input-only = no output driver;
 *  power-out = a board supply pin (source); ground = a board ground (reference);
 *  power-in / ground-in = a module's supply terminals (they need a source, they are not one);
 *  analog-out = a module output that drives its net; input = a dedicated input (e.g. EN/reset);
 *  passive = two-terminal parts, switch = mechanical contact (open in static analysis). */
export type PinDir = 'io' | 'input-only' | 'input' | 'power-out' | 'power-in' | 'ground' | 'ground-in' | 'analog-out' | 'passive' | 'switch';
export type PinRole = 'anode' | 'cathode' | 'collector' | 'base' | 'emitter' | 'load' | 'terminal';
export type ElectricalPin = { dir: PinDir; role?: PinRole; volts?: number; gpio?: number; note?: string };
/** `numeric: true` means a string attribute holding a number, optionally with an SI suffix (k, M, u, n, p). */
export type AttrSchema = { type: 'string' | 'number'; numeric?: boolean; unit?: string; min?: number; max?: number; default?: string | number; options?: string[]; note?: string };
/** logicV: GPIO high level. maxPinMa: recommended per-pin current used by AutoFix (documented source in `note`). */
export type BoardInfo = { logicV: number; maxPinMa: number; note: string };

const uno: Record<string, PinType> = { '5V': 'power', '3V3': 'power', 'VIN': 'power', 'GND.1': 'ground', 'GND.2': 'ground', 'GND.3': 'ground' };
for (let i = 0; i <= 13; i++) uno[String(i)] = 'digital';
for (let i = 0; i <= 5; i++) uno[`A${i}`] = 'analog';
const unoEl: Record<string, ElectricalPin> = { '5V': { dir: 'power-out', volts: 5 }, '3V3': { dir: 'power-out', volts: 3.3 }, 'VIN': { dir: 'power-in' },
  'GND.1': { dir: 'ground' }, 'GND.2': { dir: 'ground' }, 'GND.3': { dir: 'ground' } };
for (const p of Object.keys(uno)) unoEl[p] ??= { dir: 'io' };

// ESP32 DevKit V1 (30-pin). Names are LES-registry names modelled on the common silkscreen; NOT verified against Wokwi.
// GPIO34, 35, 36 (VP) and 39 (VN) are input-only and have no internal pull-up/pull-down (ESP32 datasheet, GPIO section);
// GPIO37/38 are not broken out on this board.
const ESP_GPIO: Record<string, number> = { VP: 36, VN: 39, D34: 34, D35: 35, D32: 32, D33: 33, D25: 25, D26: 26, D27: 27, D14: 14, D12: 12, D13: 13,
  D23: 23, D22: 22, TX0: 1, RX0: 3, D21: 21, D19: 19, D18: 18, D5: 5, TX2: 17, RX2: 16, D4: 4, D2: 2, D15: 15 };
const INPUT_ONLY = new Set([34, 35, 36, 39]);
const esp: Record<string, PinType> = { EN: 'digital', VIN: 'power', '3V3': 'power', 'GND.1': 'ground', 'GND.2': 'ground' };
const espEl: Record<string, ElectricalPin> = { EN: { dir: 'input', note: 'chip enable / reset' }, VIN: { dir: 'power-in' }, '3V3': { dir: 'power-out', volts: 3.3 },
  'GND.1': { dir: 'ground' }, 'GND.2': { dir: 'ground' } };
for (const [p, g] of Object.entries(ESP_GPIO)) {
  esp[p] = [32, 33, 34, 35, 36, 39, 25, 26, 27, 14, 12, 13, 4, 2, 15].includes(g) ? 'analog' : 'digital';
  espEl[p] = INPUT_ONLY.has(g) ? { dir: 'input-only', gpio: g, note: 'input-only: no output driver, no internal pull resistors' } : { dir: 'io', gpio: g };
}

const two = { '1': 'passive', '2': 'passive' } as const;
export const REGISTRY: Record<string, ComponentDef> = {
  'wokwi-arduino-uno': { modelId: 'les.mcu.arduino-uno', fidelity: 'firmware-capable', pins: uno, attrs: {},
    label: 'Arduino UNO', electrical: unoEl, internal: [['GND.1', 'GND.2', 'GND.3']],
    board: { logicV: 5, maxPinMa: 20, note: 'ATmega328P: 40 mA absolute maximum per I/O pin; 20 mA used as the recommended operating limit' } },
  'wokwi-led': { modelId: 'les.passive.led', fidelity: 'behavioral', pins: { A: 'passive', C: 'passive' }, attrs: { color: 'string', manualState: 'string', brightnessOverride: 'string' },
    label: 'LED', electrical: { A: { dir: 'passive', role: 'anode' }, C: { dir: 'passive', role: 'cathode' } },
    attrSchema: { color: { type: 'string', default: 'red', options: ['red', 'orange', 'yellow', 'green', 'blue', 'white', 'purple'] },
      manualState: { type: 'string', default: 'circuit', options: ['circuit', 'force on', 'force off'], note: 'MANUAL override: "circuit" shows the solved current; forcing shows a fixed state labelled manual (not a measurement).' },
      brightnessOverride: { type: 'string', numeric: true, unit: '%', min: 0, max: 100, default: '', note: 'MANUAL override: blank follows the circuit; a number forces the displayed intensity (labelled manual, not a measurement).' } } },
  'wokwi-resistor': { modelId: 'les.passive.resistor', fidelity: 'behavioral', pins: { '1': 'passive', '2': 'passive' }, attrs: { value: 'string' },
    label: 'Resistor', electrical: { '1': { dir: 'passive', role: 'terminal' }, '2': { dir: 'passive', role: 'terminal' } },
    attrSchema: { value: { type: 'string', numeric: true, unit: 'Ω', min: 0, max: 1e9, default: '220' } } },

  // ---- P0 catalog additions (data only; no engine models these, hence visual-only) ----
  'wokwi-esp32-devkit-v1': { modelId: 'les.mcu.esp32-devkit-v1', fidelity: 'visual-only', pins: esp, attrs: {},
    label: 'ESP32 DevKit V1', electrical: espEl, internal: [['GND.1', 'GND.2']],
    board: { logicV: 3.3, maxPinMa: 20, note: 'ESP32 datasheet: up to 40 mA source per pin at max drive strength; 20 mA (default drive) used as the limit' } },
  'wokwi-pushbutton': { modelId: 'les.input.pushbutton', fidelity: 'visual-only', pins: { '1.l': 'passive', '2.l': 'passive', '1.r': 'passive', '2.r': 'passive' }, attrs: { color: 'string', mode: 'string' },
    label: 'Push button', internal: [['1.l', '1.r'], ['2.l', '2.r']],
    electrical: { '1.l': { dir: 'switch' }, '1.r': { dir: 'switch' }, '2.l': { dir: 'switch' }, '2.r': { dir: 'switch' } },
    attrSchema: { color: { type: 'string', default: 'red' }, mode: { type: 'string', default: 'momentary', options: ['momentary', 'latch'], note: 'momentary: closed while held; latch: each click toggles (acts as a switch)' } } },
  'wokwi-potentiometer': { modelId: 'les.input.potentiometer', fidelity: 'visual-only', pins: { GND: 'ground', SIG: 'analog', VCC: 'power' }, attrs: { value: 'string' },
    label: 'Potentiometer', electrical: { GND: { dir: 'ground-in' }, SIG: { dir: 'analog-out', note: 'wiper' }, VCC: { dir: 'power-in' } },
    attrSchema: { value: { type: 'string', numeric: true, unit: 'counts', min: 0, max: 1023, default: '0', note: 'initial wiper position (LES interpretation)' } } },
  'wokwi-buzzer': { modelId: 'les.output.buzzer', fidelity: 'visual-only', pins: { ...two }, attrs: { volume: 'string' },
    label: 'Buzzer', electrical: { '1': { dir: 'passive', role: 'load' }, '2': { dir: 'passive', role: 'load' } },
    attrSchema: { volume: { type: 'string', numeric: true, unit: 'fraction', min: 0, max: 1, default: '1' } } },
  'wokwi-ntc-temperature-sensor': { modelId: 'les.sensor.analog-temperature', fidelity: 'visual-only', pins: { GND: 'ground', VCC: 'power', OUT: 'analog' }, attrs: { temperature: 'string' },
    label: 'Analog temperature sensor', electrical: { GND: { dir: 'ground-in' }, VCC: { dir: 'power-in' }, OUT: { dir: 'analog-out' } },
    attrSchema: { temperature: { type: 'string', numeric: true, unit: '°C', min: -40, max: 125, default: '24' } } },
  'les-capacitor': { modelId: 'les.passive.capacitor', fidelity: 'visual-only', pins: { ...two }, attrs: { value: 'string', voltage: 'string' },
    label: 'Capacitor', electrical: { '1': { dir: 'passive', role: 'terminal' }, '2': { dir: 'passive', role: 'terminal' } },
    attrSchema: { value: { type: 'string', numeric: true, unit: 'F', min: 1e-12, max: 1, default: '100n' }, voltage: { type: 'string', numeric: true, unit: 'V', min: 1, max: 1000, default: '16' } } },
  'les-diode': { modelId: 'les.passive.diode', fidelity: 'visual-only', pins: { A: 'passive', C: 'passive' }, attrs: { vf: 'string' },
    label: 'Diode', electrical: { A: { dir: 'passive', role: 'anode' }, C: { dir: 'passive', role: 'cathode' } },
    attrSchema: { vf: { type: 'string', numeric: true, unit: 'V', min: 0.1, max: 5, default: '0.7' } } },
  'les-npn': { modelId: 'les.active.npn', fidelity: 'visual-only', pins: { C: 'passive', B: 'passive', E: 'passive' }, attrs: { hfe: 'string' },
    label: 'NPN transistor', electrical: { C: { dir: 'passive', role: 'collector' }, B: { dir: 'passive', role: 'base' }, E: { dir: 'passive', role: 'emitter' } },
    attrSchema: { hfe: { type: 'string', numeric: true, unit: '', min: 10, max: 1000, default: '100' } } },
  'les-dc-motor': { modelId: 'les.output.dc-motor', fidelity: 'visual-only', pins: { ...two }, attrs: { windingOhms: 'string', ratedV: 'string', speedOverride: 'string', loadPct: 'string' },
    label: 'DC motor', electrical: { '1': { dir: 'passive', role: 'load' }, '2': { dir: 'passive', role: 'load' } },
    attrSchema: { windingOhms: { type: 'string', numeric: true, unit: 'Ω', min: 0.1, max: 1000, default: '10', note: 'illustrative small hobby motor; set from the datasheet' },
      ratedV: { type: 'string', numeric: true, unit: 'V', min: 1, max: 48, default: '5' },
      loadPct: { type: 'string', numeric: true, unit: '%', min: 0, max: 100, default: '0', note: 'mechanical load (ASSUMED linear model, not a datasheet curve): slows the motor and raises its current' },
      speedOverride: { type: 'string', numeric: true, unit: '%', min: 0, max: 100, default: '', note: 'MANUAL override: blank follows the circuit (voltage / rated V). A number forces the displayed speed and spin, ignoring the circuit; shown as "manual".' } } },
  'wokwi-rgb-led': { modelId: 'les.output.rgb-led', fidelity: 'visual-only', pins: { R: 'passive', COM: 'passive', G: 'passive', B: 'passive' }, attrs: { rOverride: 'string', gOverride: 'string', bOverride: 'string' },
    label: 'RGB LED (common cathode)', electrical: { R: { dir: 'passive', role: 'anode' }, COM: { dir: 'passive', role: 'cathode' }, G: { dir: 'passive', role: 'anode' }, B: { dir: 'passive', role: 'anode' } },
    attrSchema: Object.fromEntries(['r', 'g', 'b'].map((c) => [`${c}Override`, { type: 'string', numeric: true, unit: '%', min: 0, max: 100, default: '', note: `MANUAL override: blank follows the circuit; a number forces the ${c.toUpperCase()} channel intensity (labelled manual, not a measurement).` }])) },
  'wokwi-7segment': { modelId: 'les.output.seven-segment', fidelity: 'visual-only', pins: { A: 'passive', B: 'passive', C: 'passive', D: 'passive', E: 'passive', F: 'passive', G: 'passive', DP: 'passive', COM: 'passive' }, attrs: { color: 'string' },
    label: '7-segment display (common cathode)', attrSchema: { color: { type: 'string', default: 'red', options: ['red', 'green', 'blue', 'yellow'] } },
    electrical: Object.fromEntries(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP', 'COM'].map((p) => [p, p === 'COM' ? { dir: 'passive' as const, role: 'cathode' as const } : { dir: 'passive' as const, role: 'anode' as const }])) },
  'wokwi-lcd1602': { modelId: 'les.output.lcd1602', fidelity: 'visual-only', pins: Object.fromEntries(['VSS','VDD','V0','RS','RW','E','D0','D1','D2','D3','D4','D5','D6','D7','A','K'].map((p) => [p, 'passive'])) as Record<string, PinType>, attrs: {},
    label: 'LCD 16x2 (HD44780, 4-bit)', electrical: Object.fromEntries(['VSS','VDD','V0','RS','RW','E','D0','D1','D2','D3','D4','D5','D6','D7','A','K'].map((p) => [p, { dir: 'passive' as const }])) },
  'wokwi-servo': { modelId: 'les.output.servo', fidelity: 'visual-only', pins: { GND: 'ground', 'V+': 'power', PWM: 'digital' }, attrs: { angleOverride: 'string' },
    label: 'Servo motor', electrical: { GND: { dir: 'ground-in' }, 'V+': { dir: 'power-in' }, PWM: { dir: 'input' } },
    attrSchema: { angleOverride: { type: 'string', numeric: true, unit: '°', min: 0, max: 180, default: '', note: 'MANUAL override: blank follows the firmware command; a number forces the displayed position (labelled manual).' } } },
  'les-nmos': { modelId: 'les.active.nmos-logic-level', fidelity: 'visual-only', pins: { D: 'passive', G: 'passive', S: 'passive' }, attrs: { vth: 'string' },
    label: 'N-MOSFET (logic level, e.g. IRLZ44N)', electrical: { D: { dir: 'passive', role: 'collector' }, G: { dir: 'passive', role: 'base' }, S: { dir: 'passive', role: 'emitter' } },
    attrSchema: { vth: { type: 'string', numeric: true, unit: 'V', min: 0.5, max: 5, default: '1.8', note: 'gate threshold; IRLZ44N datasheet range 1.0 to 2.0 V' } } },
  'les-vibration': { modelId: 'les.sensor.vibration-analog', fidelity: 'visual-only', pins: { VCC: 'power', GND: 'ground', OUT: 'analog' }, attrs: { level: 'string', freq: 'string' },
    label: 'Vibration sensor (analog, mid-supply output)', electrical: { VCC: { dir: 'power-in' }, GND: { dir: 'ground-in' }, OUT: { dir: 'analog-out' } },
    attrSchema: { level: { type: 'string', numeric: true, unit: '%', min: 0, max: 100, default: '30', note: 'vibration amplitude as % of half the supply' }, freq: { type: 'string', numeric: true, unit: 'Hz', min: 0.1, max: 500, default: '12.5' } } },
  'les-tmp36': { modelId: 'les.sensor.tmp36', fidelity: 'visual-only', pins: { VCC: 'power', GND: 'ground', OUT: 'analog' }, attrs: { temperature: 'string' },
    label: 'TMP36 temperature sensor (500 mV + 10 mV/°C)', electrical: { VCC: { dir: 'power-in' }, GND: { dir: 'ground-in' }, OUT: { dir: 'analog-out' } },
    attrSchema: { temperature: { type: 'string', numeric: true, unit: '°C', min: -40, max: 125, default: '25' } } },
  'les-bmp280': { modelId: 'les.sensor.bmp280-i2c', fidelity: 'visual-only', pins: { VCC: 'power', GND: 'ground', SDA: 'bus', SCL: 'bus' }, attrs: { temperature: 'string', pressure: 'string', address: 'string' },
    label: 'BMP280 pressure/temperature (I2C)', electrical: { VCC: { dir: 'power-in' }, GND: { dir: 'ground-in' }, SDA: { dir: 'passive' }, SCL: { dir: 'passive' } },
    attrSchema: { temperature: { type: 'string', numeric: true, unit: '°C', min: -40, max: 85, default: '24' }, pressure: { type: 'string', numeric: true, unit: 'hPa', min: 300, max: 1100, default: '1013' }, address: { type: 'string', default: '0x76', options: ['0x76', '0x77'] } } },
  'les-sht31': { modelId: 'les.sensor.sht31-i2c', fidelity: 'visual-only', pins: { VCC: 'power', GND: 'ground', SDA: 'bus', SCL: 'bus' }, attrs: { temperature: 'string', humidity: 'string', address: 'string' },
    label: 'SHT31 temperature/humidity (I2C)', electrical: { VCC: { dir: 'power-in' }, GND: { dir: 'ground-in' }, SDA: { dir: 'passive' }, SCL: { dir: 'passive' } },
    attrSchema: { temperature: { type: 'string', numeric: true, unit: '°C', min: -40, max: 125, default: '24' }, humidity: { type: 'string', numeric: true, unit: '%RH', min: 0, max: 100, default: '55' }, address: { type: 'string', default: '0x44', options: ['0x44', '0x45'] } } },
  'les-counter4': { modelId: 'les.logic.pulse-counter-4bit', fidelity: 'behavioral', pins: { PULSE: 'digital', RST: 'digital', Q0: 'digital', Q1: 'digital', Q2: 'digital', Q3: 'digital', OVF: 'digital', GND: 'ground' }, attrs: {},
    label: 'FPGA 4-bit pulse counter (Exp 12 Pulse_Counter, 3.3 V logic)', electrical: { PULSE: { dir: 'input' }, RST: { dir: 'input' }, Q0: { dir: 'analog-out' }, Q1: { dir: 'analog-out' }, Q2: { dir: 'analog-out' }, Q3: { dir: 'analog-out' }, OVF: { dir: 'analog-out' }, GND: { dir: 'ground-in' } } },
  'les-signal-gen': { modelId: 'les.source.square-wave', fidelity: 'behavioral', pins: { OUT: 'digital', GND: 'ground' }, attrs: { freq: 'string' },
    label: 'Square-wave generator (3.3 V)', electrical: { OUT: { dir: 'analog-out' }, GND: { dir: 'ground-in' } },
    attrSchema: { freq: { type: 'string', numeric: true, unit: 'Hz', min: 0.1, max: 1000, default: '2' } } },
  'les-soil-moisture': { modelId: 'les.sensor.soil-moisture', fidelity: 'visual-only', pins: { VCC: 'power', GND: 'ground', AOUT: 'analog' }, attrs: { moisture: 'string' },
    label: 'Soil moisture sensor', electrical: { VCC: { dir: 'power-in' }, GND: { dir: 'ground-in' }, AOUT: { dir: 'analog-out' } },
    attrSchema: { moisture: { type: 'string', numeric: true, unit: '%', min: 0, max: 100, default: '50' } } },
};

/** Electrical type of a pin; falls back to the coarse PinType when a part has no electrical table. */
export function pinElectrical(type: string, pin: string): ElectricalPin | undefined {
  const def = Object.hasOwn(REGISTRY, type) ? REGISTRY[type] : undefined; if (!def || !Object.hasOwn(def.pins, pin)) return undefined;
  if (def.electrical && Object.hasOwn(def.electrical, pin)) return def.electrical[pin];
  const t = def.pins[pin]; return { dir: t === 'ground' ? 'ground' : t === 'power' ? 'power-out' : t === 'passive' ? 'passive' : 'io' };
}
