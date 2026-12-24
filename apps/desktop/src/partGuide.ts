// Parts drawer data: what each part is, how to wire it, and a looping demo state so its artwork moves. The demo is decoration only:
// it is never a simulation or firmware result. Created by AarushLohit.
import type { PartState } from '../../../packages/sim/world.ts';

export const PARTS: { type: string; label: string }[] = [
  { type: 'wokwi-arduino-uno', label: 'Arduino UNO' }, { type: 'wokwi-esp32-devkit-v1', label: 'ESP32' }, { type: 'wokwi-led', label: 'LED' }, { type: 'wokwi-rgb-led', label: 'RGB LED' }, { type: 'wokwi-7segment', label: '7-Segment' }, { type: 'wokwi-lcd1602', label: 'LCD 16x2' },
  { type: 'wokwi-resistor', label: 'Resistor' }, { type: 'wokwi-pushbutton', label: 'Button' }, { type: 'wokwi-potentiometer', label: 'Potentiometer' },
  { type: 'wokwi-buzzer', label: 'Buzzer' }, { type: 'wokwi-servo', label: 'Servo' }, { type: 'les-dc-motor', label: 'DC Motor' }, { type: 'les-npn', label: 'NPN Transistor' },
  { type: 'les-diode', label: 'Diode' }, { type: 'les-capacitor', label: 'Capacitor' }, { type: 'les-soil-moisture', label: 'Soil Sensor' }, { type: 'wokwi-ntc-temperature-sensor', label: 'Temp Sensor' },
  { type: 'les-nmos', label: 'N-MOSFET' }, { type: 'les-tmp36', label: 'TMP36' }, { type: 'les-vibration', label: 'Vibration' }, { type: 'les-bmp280', label: 'BMP280 (I2C)' }, { type: 'les-sht31', label: 'SHT31 (I2C)' }, { type: 'les-counter4', label: 'FPGA Counter' }, { type: 'les-signal-gen', label: 'Signal Gen' },
];

/** pins: [space-separated pin names exactly as on the part, what to connect there]. */
export type Guide = { what: string; pins: [string, string][]; steps: string[]; tryIt: string };
const supply: [string, string][] = [['VCC', 'board 3V3 (ESP32) or 5V (UNO)'], ['GND', 'board GND']];
const i2c = (name: string, address: string, tryIt: string): Guide => ({
  what: `A digital ${name} that the board reads over the two-wire I2C bus.`,
  pins: [...supply, ['SDA', 'I2C data: ESP32 D21, UNO A4'], ['SCL', 'I2C clock: ESP32 D22, UNO A5']],
  steps: ['Wire VCC and GND to power the sensor.', 'Wire SDA and SCL to the board\'s I2C pins.', `Read it in code at address ${address}.`], tryIt,
});

export const GUIDE: Record<string, Guide> = {
  'wokwi-arduino-uno': { what: 'A 5 V microcontroller board. Your sketch runs on it and drives the other parts.',
    pins: [['13', 'digital output; also lights the on-board L LED'], ['A0', 'analog input (sensors, potentiometer)'], ['5V', 'power for parts'], ['GND.1', 'ground: every circuit returns here']],
    steps: ['Power parts from 5V and GND.', 'Set pins with pinMode() in setup().', 'Press Start to run your sketch.'], tryIt: 'Blink pin 13 with digitalWrite() and delay().' },
  'wokwi-esp32-devkit-v1': { what: 'A 3.3 V microcontroller board with many GPIO pins. Pins named D<n> are GPIO <n> in code.',
    pins: [['D2', 'digital output; also lights the on-board LED'], ['D34', 'analog input only'], ['3V3', 'power for parts'], ['GND.1', 'ground: every circuit returns here'], ['D21', 'I2C SDA'], ['D22', 'I2C SCL']],
    steps: ['Power parts from 3V3 and GND.', 'Use the number after D in code (D25 is 25).', 'D34, D35, VP and VN can only read, never drive.'], tryIt: 'Read D34 with analogRead() and print it to the Serial Monitor.' },
  'wokwi-led': { what: 'A small light. Current flows one way only, from A to C.', pins: [['A', 'anode (+): from a GPIO pin through a resistor'], ['C', 'cathode (−): board GND']],
    steps: ['Put a 220 Ω resistor between the GPIO pin and A.', 'Wire C to GND.', 'Write the pin HIGH to light it.'], tryIt: 'Change the color in the properties bar, then fade it with analogWrite().' },
  'wokwi-rgb-led': { what: 'Three LEDs (red, green, blue) in one body sharing a common cathode, so you can mix colors.', pins: [['R', 'red: GPIO through a resistor'], ['G', 'green: GPIO through a resistor'], ['B', 'blue: GPIO through a resistor'], ['COM', 'common cathode: GND']],
    steps: ['Wire COM to GND.', 'Give R, G and B one resistor and one PWM pin each.', 'Mix colors with analogWrite().'], tryIt: 'Make yellow (red + green), then cycle through the rainbow.' },
  'wokwi-7segment': { what: 'Seven bar LEDs plus a dot that draw a digit. Common cathode.', pins: [['A B C D E F G', 'one segment each: GPIO through a resistor'], ['DP', 'decimal point'], ['COM', 'common cathode: GND']],
    steps: ['Wire COM to GND.', 'Wire each segment to its own pin through a resistor.', 'Set HIGH the segments that form your digit.'], tryIt: 'Count 0 to 9 once per second.' },
  'wokwi-lcd1602': { what: 'A screen with 2 rows of 16 characters, driven by the LiquidCrystal library in 4-bit mode.',
    pins: [['VSS', 'GND'], ['VDD', 'board power'], ['V0', 'contrast (not simulated)'], ['RS', 'GPIO: LiquidCrystal RS'], ['RW', 'GND: must be wired'], ['E', 'GPIO: LiquidCrystal enable'], ['D4 D5 D6 D7', 'four GPIO data pins'], ['D0 D1 D2 D3', 'unused in 4-bit mode'], ['A K', 'backlight (not simulated)']],
    steps: ['Wire VDD to power, VSS and RW to GND.', 'Wire RS, E and D4–D7 to six GPIO pins.', 'Use LiquidCrystal lcd(rs, e, d4, d5, d6, d7); then lcd.begin(16, 2).'], tryIt: 'Print your name on the top row and a counter below.' },
  'wokwi-resistor': { what: 'Limits current. It has no direction.', pins: [['1 2', 'either way round, in series with the part it protects']],
    steps: ['Break a wire and put the resistor in the gap.', 'Set the value with − and + in the properties bar.'], tryIt: 'Compare LED brightness with 220 Ω and 10 kΩ.' },
  'wokwi-pushbutton': { what: 'A switch that connects its two sides while you hold it. Legs with the same number are already joined.', pins: [['1.l 1.r', 'side 1: a GPIO input'], ['2.l 2.r', 'side 2: GND']],
    steps: ['Wire side 1 to a GPIO pin and side 2 to GND.', 'Use pinMode(pin, INPUT_PULLUP): pressed reads LOW.'], tryIt: 'Toggle an LED each press, and set mode to latch to make it a switch.' },
  'wokwi-potentiometer': { what: 'A knob that outputs a voltage between GND and VCC.', pins: [...supply, ['SIG', 'analog input pin']],
    steps: ['Wire VCC and GND to power.', 'Wire SIG to an analog pin and read it with analogRead().', 'Turn the knob while the sketch runs.'], tryIt: 'Use the knob to set how fast an LED blinks.' },
  'wokwi-buzzer': { what: 'Makes a tone when driven with a changing signal.', pins: [['1', 'GPIO pin'], ['2', 'GND']],
    steps: ['Wire 1 to a GPIO pin and 2 to GND.', 'Play a note with tone(pin, 440).'], tryIt: 'Play three different notes as an alarm.' },
  'wokwi-servo': { what: 'A motor that turns to the angle you command (0 to 180 degrees).', pins: [['V+', 'board 5V'], ['GND', 'board GND'], ['PWM', 'GPIO signal pin']],
    steps: ['Power V+ and GND.', 'Wire PWM to a GPIO pin.', 'Use the Servo library: attach(pin), then write(angle).'], tryIt: 'Sweep from 0 to 180 and back.' },
  'les-dc-motor': { what: 'A small motor. It needs more current than a GPIO pin can give, so switch it with a transistor.', pins: [['1', 'motor supply (VIN or 5V)'], ['2', 'transistor drain or collector']],
    steps: ['Wire 1 to the supply and 2 to an N-MOSFET drain.', 'Add a diode across the motor, cathode (C) to the supply side.', 'Drive the MOSFET gate with analogWrite() for speed.'], tryIt: 'Ramp the speed up and down.' },
  'les-npn': { what: 'A transistor switch: a small base current lets a larger current flow from C to E.', pins: [['C', 'the load (motor, buzzer)'], ['B', 'GPIO through a resistor'], ['E', 'GND']],
    steps: ['Wire E to GND and the load between supply and C.', 'Wire a GPIO pin to B through a 1 kΩ resistor.'], tryIt: 'Switch a motor that a pin could not drive alone.' },
  'les-nmos': { what: 'A voltage-controlled switch: a HIGH gate lets current flow from D to S.', pins: [['D', 'the load (motor)'], ['G', 'GPIO through a resistor'], ['S', 'GND']],
    steps: ['Wire S to GND and the load between supply and D.', 'Wire a GPIO pin to G.'], tryIt: 'Control motor speed with PWM on the gate.' },
  'les-diode': { what: 'A one-way valve for current. Across a motor it absorbs the voltage spike at switch-off.', pins: [['A', 'anode: the switched side of the motor'], ['C', 'cathode: the supply side']],
    steps: ['Place it across the motor terminals.', 'The banded end (C) goes to the supply.'], tryIt: 'Run Check circuit with and without it on a motor.' },
  'les-capacitor': { what: 'Stores a little charge; used to smooth voltage.', pins: [['1 2', 'across the two points to smooth']],
    steps: ['Wire one end to the signal or supply.', 'Wire the other end to GND.'], tryIt: 'Set its value in the properties bar, such as 100n or 10u.' },
  'les-soil-moisture': { what: 'Reports how wet the soil is as an analog voltage. In this model, wetter soil reads lower.', pins: [...supply, ['AOUT', 'analog input pin']],
    steps: ['Power VCC and GND.', 'Wire AOUT to an analog pin.', 'Drag its slider while the sketch runs.'], tryIt: 'Switch a pump on when the soil gets dry.' },
  'wokwi-ntc-temperature-sensor': { what: 'An analog temperature sensor: its output voltage rises with temperature.', pins: [...supply, ['OUT', 'analog input pin']],
    steps: ['Power VCC and GND.', 'Wire OUT to an analog pin.', 'Drag its slider while the sketch runs.'], tryIt: 'Light a red LED above a temperature you choose.' },
  'les-tmp36': { what: 'A temperature sensor with 500 mV at 0 °C and 10 mV more for each degree.', pins: [...supply, ['OUT', 'analog input pin']],
    steps: ['Power VCC and GND.', 'Wire OUT to an analog pin.', 'Convert: °C = (volts − 0.5) × 100.'], tryIt: 'Print the temperature in °C every second.' },
  'les-vibration': { what: 'An analog vibration sensor whose output swings around half the supply voltage.', pins: [...supply, ['OUT', 'analog input pin']],
    steps: ['Power VCC and GND.', 'Wire OUT to an analog pin and sample it quickly.'], tryIt: 'Compute the RMS level and raise an alarm when it is high.' },
  'les-bmp280': i2c('pressure and temperature sensor', '0x76', 'Print pressure and temperature together.'),
  'les-sht31': i2c('temperature and humidity sensor', '0x44', 'Warn when humidity passes a limit.'),
  'les-counter4': { what: 'A 4-bit counter built in FPGA logic: it counts rising edges from 0 to 15.', pins: [['PULSE', 'the signal to count'], ['RST', 'HIGH resets the count'], ['Q0 Q1 Q2 Q3', 'the count in binary'], ['OVF', 'overflow output'], ['GND', 'board GND: must be wired']],
    steps: ['Wire GND to the board ground.', 'Feed PULSE from a Signal Gen, button or GPIO pin.', 'Read Q0–Q3 as a binary number.'], tryIt: 'Count pulses from a Signal Gen and watch Q0–Q3.' },
  'les-signal-gen': { what: 'A square-wave source (3.3 V) for testing inputs.', pins: [['OUT', 'the input you want to test'], ['GND', 'board GND']],
    steps: ['Wire GND to the board ground.', 'Wire OUT to an input pin.', 'Set the frequency in the properties bar.'], tryIt: 'Measure its frequency in your sketch.' },
};

const DIGITS = ['ABCDEF', 'BC', 'ABGED', 'ABGCD', 'FGBC', 'AFGCD', 'AFGECD', 'ABC', 'ABCDEFG', 'ABCDFG'];
/** Looping state for the drawer artwork; t advances a few times a second. */
export function demoState(type: string, t: number): PartState {
  const wave = (Math.sin((t * Math.PI) / 8) + 1) / 2, blink = t % 8 < 4;
  switch (type) {
    case 'wokwi-arduino-uno': case 'wokwi-esp32-devkit-v1': return { led: { on: blink, mA: 0, brightness: blink ? 1 : 0 } };
    case 'wokwi-led': return { led: { on: true, mA: 0, brightness: wave } };
    case 'wokwi-rgb-led': return { rgb: { r: wave, g: 1 - wave, b: (t % 16) / 16 } };
    case 'wokwi-7segment': { const on = DIGITS[Math.floor(t / 4) % 10]; return { seg: Object.fromEntries([...'ABCDEFG'].map((s) => [s, on.includes(s)])) }; }
    case 'wokwi-lcd1602': return { lcd: { lines: ['Lohit Studio'.slice(0, t % 16), blink ? '> drag me' : ''], rows: 2, cols: 16, powered: true, showing: true } };
    case 'les-dc-motor': return { motor: { speed: 0.6, volts: 3, mA: 0 } };
    case 'wokwi-servo': return { servo: { angle: Math.round(wave * 180), powered: true, commanded: null } };
    case 'wokwi-buzzer': return { buzzer: { on: blink, hz: blink ? 440 : 0 } };
    case 'wokwi-pushbutton': return { pressed: blink };
    case 'les-nmos': return { on: blink };
    case 'les-counter4': return { value: Math.floor(t / 3) % 16 };
    case 'wokwi-potentiometer': return { value: wave * 1023 };
    default: return { value: Math.round(20 + wave * 60), powered: true };
  }
}

/** Circuit position (top-left) of a part of size w×h dropped at SVG point (x, y). */
export const dropAt = (x: number, y: number, w: number, h: number, ox: number, oy: number): [number, number] =>
  [Math.round((x - ox - w / 2) / 10) * 10, Math.round((y - oy - h / 2) / 10) * 10];
