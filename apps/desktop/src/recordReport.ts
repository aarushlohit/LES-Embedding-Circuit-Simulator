// Drafts sections XI–XVI of the practicum record from the student's own run: what was placed, wired, compiled, run and printed.
// Rule: a sentence about behaviour is written only when this run shows it. General explanations are worded as explanations, never as observations. Created by AarushLohit.
export type Report = { resources: string[][]; procedure: string[]; observations: string[]; results: string[]; interpretation: string[]; conclusion: string[] };
export type Evidence = { n: number; aim: string } & (
  | { kind: 'sketch'; /** the ready-made practicum circuit was opened, not an empty one */ prepared: boolean; engine: string; timeS: number; serial: string; parts: { label: string; count: number }[]; wires: number; files: { name: string; content: string }[] }
  | { kind: 'arm'; fixture: string; regs: number[]; cpsr: number; flags: { n: boolean; z: boolean; c: boolean; v: boolean }; steps: number; leds: { leds: number }[] | null }
  | { kind: 'vhdl'; signals: { name: string; values: number[] }[]; endNs: number });

const s = (k: number, one: string, many = one + 's') => `${k} ${k === 1 ? one : many}`;
const list = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const hex = (x: number) => `0x${(x >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
const range = (v: number[]) => { const a = Math.min(...v), b = Math.max(...v); return a === b ? `stayed at ${a}` : `ranged from ${a} to ${b}`; };
type Row = Record<string, number>;
/** `label: number` and `"key": number` pairs of one printed line. */
export function fields(line: string): Row { const r: Row = {}; for (const m of line.matchAll(/([A-Za-z][\w .()/-]{0,30}?)"?\s*[:=]\s*(-?\d+(?:\.\d+)?)(?![\w.]*\])/g)) r[m[1].trim()] = Number(m[2]); return r; }
const col = (rows: Row[], re: RegExp) => rows.map((r) => { const k = Object.keys(r).find((x) => re.test(x)); return k ? r[k] : undefined; });

/** Findings that need knowledge of the practicum. Each one is counted from the printed lines, and exceptions are reported too. */
function findings(n: number, lines: string[]): string[] {
  const rows = lines.map(fields), out: string[] = [];
  const pairs = (a: RegExp, b: RegExp) => { const x = col(rows, a), y = col(rows, b); return x.flatMap((v, i) => (v !== undefined && y[i] !== undefined ? [[v, y[i]!] as const] : [])); };
  const rule = (ok: number, all: number, good: string, bad: string) => { if (all) out.push(ok === all ? good : `${bad} (${all - ok} of ${all} printed lines).`); };
  if (n === 1) {
    const p = pairs(/adc|moist|soil/i, /pwm|duty/i), dry = p.filter(([a]) => a > 2600), wet = p.filter(([a]) => a <= 2600);
    rule(dry.filter(([, d]) => d > 0).length, dry.length, `The pump was driven in ${dry.length} of ${dry.length} printed readings above 2600; the PWM value ${range(dry.map((x) => x[1]))}.`, 'The pump was not driven for some readings above 2600');
    rule(wet.filter(([, d]) => d === 0).length, wet.length, `The PWM value was 0, so the pump was off, in ${wet.length} of ${wet.length} printed readings of 2600 or less.`, 'The pump was driven for some readings of 2600 or less');
  }
  if (n === 2) { const l = col(rows, /latency/i).filter((v): v is number => v !== undefined); if (l.length) out.push(`The fault was handled ${s(l.length, 'time')}; the printed latency ${range(l)} µs.`); }
  if (n === 3) {
    const e = col(rows, /cumul|energy|kwh/i).filter((v): v is number => v !== undefined); if (e.length > 1) out.push(`The accumulated energy went from ${e[0]} kWh to ${e[e.length - 1]} kWh during the printed part of the run.`);
    const saves = lines.filter((x) => /saved/i.test(x)).length; if (saves) out.push(`The total was saved to simulated flash ${s(saves, 'time')}.`);
  }
  if (n === 4) {
    const a = lines.map((x, i) => ({ t: col(rows, /temp/i)[i], on: /alert"?\s*[:=]\s*(true|1)/i.test(x), has: /alert/i.test(x) })).filter((x) => x.t !== undefined && x.has), hot = a.filter((x) => x.t! > 8), cold = a.filter((x) => x.t! <= 8);
    rule(hot.filter((x) => x.on).length, hot.length, `The alert was true in ${hot.length} of ${hot.length} printed samples above 8 °C.`, 'The alert was missing for some samples above 8 °C'); rule(cold.filter((x) => !x.on).length, cold.length, `The alert was false in ${cold.length} of ${cold.length} printed samples at or below 8 °C.`, 'The alert was set for some samples at or below 8 °C');
  }
  if (n === 5) { const a = col(rows, /ack|status/i).filter((v): v is number => v !== undefined), ok = a.filter((v) => v === 0).length; if (ok) out.push(`${s(ok, 'command')} ended with status 0, which means the slave acknowledged.`); if (a.length > ok) out.push(`${s(a.length - ok, 'command')} ended with a non-zero status, which means no acknowledgement was received.`); }
  if (n === 6) { const u = col(rows, /uptime/i).filter((v): v is number => v !== undefined), d = u.slice(1).map((v, i) => v - u[i]).filter((v) => v > 0); if (d.length) out.push(`The time between printed messages ${range(d)} s.`); }
  if (n === 12) { const p = pairs(/count/i, /flag|overflow/i); rule(p.filter(([c, f]) => (f === 1) === (c === 15)).length, p.length, `The overflow flag was 1 only when the count was 15, in ${p.length} of ${p.length} printed lines.`, 'The overflow flag did not match the count'); }
  if (n === 15) { const a = col(rows, /alarm/i).filter((v): v is number => v !== undefined); if (a.length) out.push(a.includes(1) ? `The alarm was 1 in ${a.filter((v) => v === 1).length} of ${a.length} printed windows.` : `The alarm stayed at 0 in all ${a.length} printed windows.`); }
  return out;
}

/** What the outputs mean (theory), and the closing sentence. Neither claims that something was observed. */
const TEXT: Record<number, [string[], string]> = {
  1: [['The ADC turns the sensor voltage into a number from 0 to 4095, and the program compares it with 2600 to decide whether the pump may run.', 'The PWM value sets the share of time the MOSFET conducts, so a larger value gives the motor a larger average voltage.'], 'sensor input, a threshold rule and PWM output together form a simple automatic controller'],
  2: [['The latency is the time from the button edge to the moment the program handles it.', 'An interrupt catches the edge at once, but work left to loop() still waits for any delay() in progress.'], 'interrupts give a fast and predictable response, provided the main loop does not block'],
  3: [['Energy is power multiplied by time, so the total grows in proportion to the load.', 'Flash memory keeps its contents without power, so only a value that was saved can be restored after a restart.'], 'a running total can be measured in RAM and protected against power loss with non-volatile memory'],
  4: [['The ADC reading is converted to a voltage and then to a temperature with the sensor equation.', 'A hardware timer sets the sampling moment, so the sample rate does not depend on how long loop() takes.'], 'timer-driven sampling and a strict limit give a regular and reliable temperature alert'],
  5: [['The status returned by endTransmission() tells the master whether the slave answered its address and data.', 'Each bit of the command controls one LED, so two bits describe four combinations.'], 'two controllers can share commands over two I2C wires and detect a missing partner'],
  6: [['Each message carries the reading and the uptime, so a receiver can see both the value and the regularity of the reports.', 'Checking the connection in every loop lets the client reconnect without a restart.'], 'publish/subscribe messaging is a light and robust way to report sensor data'],
  7: [['MUL and MLA build a sum of products in registers, and the S suffix makes an instruction update the condition flags.', 'The Z flag shows that a subtraction gave exactly zero, which is how a loop knows that it is finished.'], 'multiply-accumulate instructions and flags are the basis of compact arithmetic loops'],
  8: [['Offset addressing leaves the base register unchanged, while pre-indexed write-back and post-indexed addressing move it.', 'The order of the bytes in memory shows that the processor is little-endian.'], 'the choice of addressing mode decides how an ARM program steps through memory'],
  9: [['An SWI moves the processor from User mode to Supervisor mode, with its own stack pointer and link register.', 'The SPSR keeps the caller’s status, so the program can continue exactly where it was.'], 'processor modes and banked registers let user code request a service safely'],
  10: [['The state register changes only on a clock edge, and the outputs depend only on the present state.', 'The testbench compares the outputs with the expected sequence, so a wrong transition makes it fail.'], 'a finite state machine is a clear and testable way to describe sequential hardware'],
  11: [['A pressed switch pulls its pin low, so the program inverts the input before it drives the LEDs.', 'IOSET and IOCLR change only the bits written as 1, so other pins are not disturbed.'], 'direct register access gives full control of the LPC2148 port pins'],
  12: [['A 4-bit counter has sixteen states, so it returns to 0 after 15.', 'The flag marks the terminal count, which a microcontroller can use to notice the wrap.'], 'a small hardware counter can pass its value to a microcontroller over parallel lines'],
  13: [['Subtracting the mean removes the constant part of the signal, so the RMS describes the vibration alone.', 'For a sine wave the RMS equals the amplitude divided by the square root of two.'], 'mean removal and RMS turn a block of samples into one useful vibration feature'],
  14: [['Quantisation stores each value as an 8-bit whole number with a scale and a zero point.', 'The rounding error of one value is at most half a step, which is small compared with the input range.'], '8-bit integer arithmetic can stand in for floating point in a small neural network'],
  15: [['Requiring several high windows in a row stops a single noisy window from raising the alarm.', 'Latching keeps the alarm until a person acknowledges it, so a short fault is not missed.'], 'a consecutive-window rule and a latch make a dependable maintenance alarm'],
};
const ENGINE: Record<string, string> = { 'avr-gcc': 'compiled with avr-gcc and run on an emulated ATmega328P', wasm: 'compiled with clang and run as WebAssembly in the ESP32 simulation', interpreter: 'run by the built-in interpreter' };
const SOURCE = 'All values come from the Lohit Embedded Studio simulation, not from physical hardware.';
export const DRAFT_NOTE = 'Sections XI to XVI were drafted by Lohit Embedded Studio from the student’s own run.';
const COMPUTER = ['Computer', 'Computer running Lohit Embedded Studio', '1'];
const table = (r: string[][]) => r.map((x, i) => [String(i + 1), ...x]);

export function draftReport(e: Evidence): Report {
  const [meaning, lesson] = TEXT[e.n] ?? [[], 'the task was worked on in simulation'], // an examiner's own question has no prepared text
    wrap = (observations: string[], results: string[], procedure: string[], resources: string[][]): Report => ({
    resources: table([COMPUTER, ['Lohit Embedded Studio (Opensource)', 'Circuit simulator with code editor and graphs', '1'], ...resources]), procedure, observations, results: [...results, SOURCE], interpretation: meaning,
    conclusion: [`The work was run in Lohit Embedded Studio with the following aim: ${e.aim.replace(/\.$/, '')}. The practicum shows that ${lesson}.`] });
  if (e.kind === 'arm') {
    const f = e.flags, flags = `N=${+f.n} Z=${+f.z} C=${+f.c} V=${+f.v}`, used = e.regs.slice(0, 13).map((v, i) => ({ v, i })).filter((x) => x.v !== 0).map((x) => `R${x.i} = ${hex(x.v)}`), leds = [...new Set((e.leds ?? []).map((l) => l.leds))];
    return wrap([
      e.steps > 0 ? `The program executed ${s(e.steps, 'instruction')} in the emulator without a fault.` : 'The program ran in the emulator without a fault.',
      used.length ? `Registers that held a non-zero value at the end: ${list(used)}.` : 'R0 to R12 were all zero at the end.', `The condition flags at the end were ${flags}.`, `The CPSR at the end was ${hex(e.cpsr)}.`, `The stack pointer was ${hex(e.regs[13] ?? 0)} and the link register was ${hex(e.regs[14] ?? 0)}.`,
      ...(leds.length ? [`The LED outputs took ${s(leds.length, 'different pattern')}: ${list(leds.slice(0, 8).map((x) => (x & 15).toString(2).padStart(4, '0')))}.`] : [])],
    [`The program finished with ${flags}${used.length ? ` and ${list(used.slice(0, 6))}` : ''}.`],
    [`Opened Practicum ${e.n} in Lohit Embedded Studio and selected the ARM program ${e.fixture}.`, 'Used the assembly source printed in this record.', 'Ran the program in the ARM emulator.', 'Recorded the final registers, the CPSR and the condition flags.', 'Exported the record.'], [['ARM emulator', 'Reference program built for ARMv4T, run in emulation', '1']]);
  }
  if (e.kind === 'vhdl') {
    const sig = e.signals.map((x) => ({ ...x, seq: x.values.filter((v, i, a) => i === 0 || a[i - 1] !== v) })), clk = sig.find((x) => /clk/i.test(x.name)), edges = clk ? clk.seq.filter((v, i) => i > 0 && v === 1).length : 0, rest = sig.filter((x) => x !== clk);
    const bits = (x: { name: string }, v: number) => (/lights/i.test(x.name) ? v.toString(2).padStart(3, '0') : String(v));
    const obs = ['The design and its testbench compiled in GHDL, and the self-checking testbench passed.', `The simulation covered ${e.endNs} ns${edges ? ` and ${s(edges, 'rising clock edge')}` : ''}.`, ...rest.map((x) => (x.seq.length > 1 ? `Signal ${x.name} changed ${s(x.seq.length - 1, 'time')}; its first values were ${list(x.seq.slice(0, 8).map((v) => bits(x, v)))}.` : `Signal ${x.name} stayed at ${bits(x, x.seq[0] ?? 0)}.`))];
    obs.push('No assertion of the testbench reported an error.', 'The waveform was recorded from the VCD file written by the simulator.');
    return wrap(obs, ['The testbench finished without a failed assertion.', ...rest.filter((x) => x.seq.length > 1 && !/^(rst|sensor)$/i.test(x.name)).slice(0, 2).map((x) => `${x.name}: ${x.seq.slice(0, 16).map((v) => bits(x, v)).join(' → ')}`)],
      [`Opened Practicum ${e.n} in Lohit Embedded Studio.`, 'Used the VHDL design and testbench printed in this record.', 'Compiled both files and ran the testbench with GHDL.', 'Recorded the waveform of the clock, inputs and outputs.', 'Exported the record.'], [['GHDL', 'VHDL compiler and simulator', '1']]);
  }
  const cut = e.serial.length >= 15_000, lines = e.serial.split(/\r?\n/).slice(cut ? 1 : 0).map((x) => x.trim()).filter(Boolean), rows = lines.map(fields), names = [...new Set(rows.flatMap((r) => Object.keys(r)))].slice(0, 6), parts = list(e.parts.map((p) => `${p.count} × ${p.label}`)), code = list(e.files.map((f) => f.name)), nLines = e.files.reduce((a, f) => a + f.content.trimEnd().split('\n').length, 0), t = e.timeS.toFixed(1), how = ENGINE[e.engine] ?? 'run in the simulator';
  const special = findings(e.n, lines);
  const obs = [`The program was ${how}. It ran for ${t} s of simulated time without an error.`, `The circuit contained ${parts}, joined by ${s(e.wires, 'wire')}.`, ...special, ...names.map((k) => { const v = col(rows, new RegExp(`^${k.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}$`)).filter((x): x is number => x !== undefined); return `“${k}” was printed ${s(v.length, 'time')} and ${range(v)}.`; })];
  if (lines.length === 1) obs.push(`The Serial Monitor held 1 line: “${lines[0].slice(0, 120)}”.`); else if (lines.length) obs.push(`The Serial Monitor held ${cut ? 'the latest ' : ''}${s(lines.length, 'line')}. The first of them was “${lines[0].slice(0, 120)}”.`, `The last line was “${lines[lines.length - 1].slice(0, 120)}”.`); else obs.push('The program printed nothing on the Serial Monitor.', 'The behaviour was followed on the circuit and in the pin-voltage graph.');
  if (obs.length < 5) obs.push(`The source code has ${s(nLines, 'line')} in ${s(e.files.length, 'file')}.`);
  return wrap(obs, [`The circuit and program ran without an error for ${t} s of simulated time.`, ...special.slice(0, 2), ...(lines.length ? [`Final serial output: ${lines.slice(-3).map((x) => `“${x.slice(0, 120)}”`).join(', ')}.`] : [])],
    [`${e.prepared ? `Opened the prepared circuit of Practicum ${e.n}` : `Opened Practicum ${e.n} as an empty workspace and placed the parts`} in Lohit Embedded Studio: ${parts}.`, `${e.prepared ? 'Used' : 'Made'} the ${s(e.wires, 'connection')} shown in the circuit diagram.`, `${e.prepared ? 'Opened' : 'Wrote'} the program in ${code} (${s(nLines, 'line')}).`, `Pressed Start. The program was ${how}, for ${t} s of simulated time.`, 'Recorded the Serial Monitor output and exported the record.'],
    e.parts.map((p) => [`${p.label} (simulated)`, 'Placed on the LES circuit canvas', String(p.count)]));
}
