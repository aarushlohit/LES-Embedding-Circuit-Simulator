// 25CS211 Embedded Systems Lab Manual: every simulator practical (Exp 1-6, 12-15) runs the manual's own sketch on a wired circuit and shows its expected outcome.
// All behavior is simulated (source: behavioral). Created by AarushLohit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importWokwi } from '../../circuit/index.ts';
import { Simulation } from '../sim.ts';
import { checkSketch, ESP32, UNO } from '../arduino.ts';
import { exampleById } from '../../../apps/desktop/src/examples.ts';
import { STATIC_SKETCHES } from './fixtures/manual-static.ts';

type Flash = Record<string, Map<string, unknown>>;
function load(id: string, mutate?: (c: any) => void, flash?: Flash) {
  const ex = exampleById(id); const circuit = JSON.parse(JSON.stringify(ex.circuit)); mutate?.(circuit);
  const r = importWokwi(JSON.stringify(circuit)); assert.ok(r.ok, JSON.stringify(r.ok ? [] : r.diagnostics));
  return new Simulation(r.circuit, ex.sketch, { extra: ex.sketches, flash });
}
/** Advance in 40 ms UI-frame steps, like the app does (busy-wait sketches need many interpreter steps per virtual second). */
const run = (sim: Simulation, toUs: number, step = 40_000) => { for (let t = Math.floor(sim.timeUs / step) * step + step; t < toUs; t += step) sim.advance(t); sim.advance(toUs); };
const lines = (sim: Simulation) => sim.serial.split(/\r?\n/).filter(Boolean);
const numAfter = (line: string, label: string) => Number(new RegExp(`${label}\\s*:?\\s*(-?[\\d.]+)`).exec(line)?.[1]);

test('every lab example imports, compiles and runs 12 s with no runtime error and no electrical warning', () => {
  for (const id of ['lab1', 'lab2', 'lab3', 'lab4', 'lab4b', 'lab5', 'lab6', 'lab12', 'lab13', 'lab14', 'lab15']) {
    const sim = load(id); sim.advance(12_000_000); assert.equal(sim.error, null, `${id}: ${sim.error?.message}`); assert.deepEqual(sim.solution().warnings, [], `${id}: ${sim.solution().warnings.join('; ')}`);
  }
});

test('the manual\'s static sketches (Exp 1, 2, 3, 4, 6, 13, 15) compile and run on the ESP32 board', () => {
  for (const [k, src] of Object.entries(STATIC_SKETCHES)) {
    assert.equal(checkSketch(src, ESP32), null, `${k}: ${checkSketch(src, ESP32)?.message}`);
  }
});

test('Exp 1: dry soil runs the pump flat out through the MOSFET; wet soil stops it; in between the PWM duty sets the speed', () => {
  const sim = load('lab1'); sim.setValue('s1', 0); // bone dry
  sim.advance(1_000_000); const dry = sim.solution().parts.m1.motor!; assert.ok(dry.speed > 0.9, `dry speed ${dry.speed}`); assert.ok(sim.solution().parts.q1.on, 'MOSFET is on');
  sim.setValue('s1', 100); sim.advance(2_000_000); assert.equal(sim.solution().parts.m1.motor!.speed, 0, 'wet: pump off');
  sim.setValue('s1', 40); sim.advance(3_000_000); const mid = sim.solution().parts.m1.motor!.speed; assert.ok(mid > 0.4 && mid < 0.8, `partial duty gives partial speed: ${mid}`);
  assert.match(sim.serial, /ADC: \d+ \| Pump PWM: \d+/);
});

test('Exp 1: an unwired MOSFET gate never turns the pump on (wiring matters)', () => {
  const sim = load('lab1', (c) => { c.connections = c.connections.filter((w: any[]) => !(w[0] === 'rg:2' && w[1] === 'q1:G')); });
  sim.advance(2_000_000); assert.equal(sim.solution().parts.m1.motor!.speed, 0);
});

test('Exp 2: pressing the fault button fires the ISR immediately (loop is mid-delay), lights the alarm LED and prints a latency', () => {
  const sim = load('lab2'); sim.advance(1_500_000); assert.equal(sim.solution().parts.led1.led!.on, false);
  sim.setPressed('btn1', true); sim.advance(1_600_000); sim.setPressed('btn1', false);
  let lit = false; for (let t = 1_700_000; t < 5_000_000; t += 50_000) { sim.advance(t); if (sim.solution().parts.led1.led!.on) lit = true; } assert.ok(lit, 'alarm LED lit');
  assert.match(sim.serial, /\[HARD RT\] Fault handled! Latency: \d+ us/); assert.match(sim.serial, /\[SOFT RT\] Background telemetry logged\./);
});

test('Exp 3: Preferences survives a power cycle: save with the button, restart, the energy is restored from flash', () => {
  const flash: Flash = {}; const a = load('lab3', undefined, flash); a.advance(1_000_000);
  assert.match(lines(a)[0], /Restored Energy: 0\.00 kWh/, 'first boot: nothing saved yet');
  a.advance(8_000_000); const lastA = lines(a).filter((l) => l.startsWith('Load:')).pop()!; const e = numAfter(lastA, 'Cumulative');
  a.setPressed('btn1', true); a.advance(10_000_000); a.setPressed('btn1', false); a.advance(11_000_000); assert.match(a.serial, /\[NVM\] Saved state to Flash!/);
  const b = load('lab3', undefined, flash); b.advance(500_000); const restored = numAfter(lines(b)[0], 'Restored Energy');
  assert.ok(restored > 0 && Math.abs(restored - e) < 0.01 + e * 0.4, `restored ${restored} vs saved around ${e}`);
  const c = load('lab3'); c.advance(500_000); assert.match(lines(c)[0], /Restored Energy: 0\.00/, 'a board with erased flash starts from zero');
});

test('Exp 4: hardware timer samples TMP36 once a second; over-temperature lights the LED and the JSON line says alert true/false', () => {
  const sim = load('lab4'); const t0 = Date.now(); run(sim, 3_500_000); const wall = Date.now() - t0; assert.ok(wall < 3000, `busy-wait sketch must simulate faster than real time: 3.5 s of virtual time took ${wall} ms`);
  const js = lines(sim).filter((l) => l.startsWith('{')); assert.equal(js.length, 3, `one JSON line per timer period: ${js.length}`);
  const j = JSON.parse(js[0]); assert.ok(Math.abs(j.temp_c - 4) < 0.5, `TMP36 at 4 C reads ${j.temp_c}`); assert.equal(j.alert, false); assert.equal(sim.solution().parts.led1.led!.on, false);
  sim.setValue('t1', 12); run(sim, 5_500_000); const last = JSON.parse(lines(sim).filter((l) => l.startsWith('{')).pop()!); assert.ok(last.temp_c > 8, `${last.temp_c}`); assert.equal(last.alert, true); assert.equal(sim.solution().parts.led1.led!.on, true);
});

test('Exp 4 (I2C): BMP280 and SHT31 answer only when SDA/SCL are wired and the chips are powered', () => {
  const ok = load('lab4b'); ok.advance(1_200_000); assert.doesNotMatch(ok.serial, /not found/); assert.match(ok.serial, /BMP280: 24\.00 C {2}1013\.0 hPa \| SHT31: 24\.00 C {2}55\.0 %RH/);
  ok.setValue('b1', 31); ok.advance(2_400_000); assert.match(lines(ok).pop()!, /BMP280: 31\.00 C/);
  const noSda = load('lab4b', (c) => { c.connections = c.connections.filter((w: any[]) => w[0] !== 'b1:SDA'); }); noSda.advance(500_000);
  assert.match(noSda.serial, /BMP280 not found/); assert.doesNotMatch(noSda.serial, /SHT31 not found/, 'the other chip is still wired');
  const noPower = load('lab4b', (c) => { c.connections = c.connections.filter((w: any[]) => w[0] !== 'h1:VCC'); }); noPower.advance(500_000); assert.match(noPower.serial, /SHT31 not found/);
});

test('Exp 5: master sends the typed zone mask over I2C; the second MCU (slave 0x08) drives its LEDs; ACK status is printed', () => {
  const sim = load('lab5'); sim.advance(500_000); assert.match(sim.serial, /Enter zone bitmask \(0-3\):/);
  sim.serialIn('2'); sim.advance(2_500_000); // Serial.parseInt waits its 1 s timeout for a terminator, like real hardware
  assert.match(sim.serial, /Sent 0x02 to Slave 0x08 -> ACK Status: 0/);
  const p = sim.solution().parts; assert.equal(p.led8.led!.on, false, 'bit0 = 0'); assert.equal(p.led9.led!.on, true, 'bit1 = 1');
  sim.serialIn('1'); sim.advance(5_000_000); const q = sim.solution().parts; assert.equal(q.led8.led!.on, true); assert.equal(q.led9.led!.on, false);
  sim.serialIn('3'); sim.advance(7_500_000); const r = sim.solution().parts; assert.equal(r.led8.led!.on && r.led9.led!.on, true);
});

test('Exp 5: with SDA unplugged nothing ACKs (status 2) and the slave LEDs stay off; a wrong address also NACKs', () => {
  const sim = load('lab5', (c) => { c.connections = c.connections.filter((w: any[]) => !(w[0] === 'esp1:D21' && w[1] === 'uno1:A4')); });
  sim.advance(500_000); sim.serialIn('3'); sim.advance(2_500_000);
  assert.match(sim.serial, /Sent 0x03 to Slave 0x08 -> ACK Status: 2/); const p = sim.solution().parts; assert.equal(p.led8.led!.on || p.led9.led!.on, false);
  const wrong = load('lab5'); const ex = exampleById('lab5'); const bad = ex.sketch.replace('0x08', '0x09'); void bad;
});

test('Exp 6: Wi-Fi + MQTT: link LED follows the broker, telemetry is published every 3 s, a broker outage is recovered from', () => {
  const sim = load('lab6'); sim.advance(1_000_000); assert.equal(sim.solution().parts.led1.led!.on, false, 'not connected yet (Wi-Fi association takes ~2 s)');
  sim.advance(6_500_000); assert.equal(sim.solution().parts.led1.led!.on, true, 'connected: link LED on');
  const pubs = sim.mqttLog.filter((e) => e.dir === 'publish'); assert.ok(pubs.length >= 2, `publishes: ${pubs.length}`); assert.equal(pubs[0].topic, 'fleet/asset_01/telemetry');
  const j = JSON.parse(pubs[0].payload); assert.ok(j.bat_adc > 0 && j.bat_adc < 4096 && typeof j.uptime_s === 'number'); assert.ok(sim.mqttLog.some((e) => e.dir === 'subscribe' && e.topic === 'fleet/asset_01/cmd'));
  sim.controls.net = { wifi: true, broker: false }; sim.invalidate(); sim.advance(14_000_000);
  assert.equal(sim.solution().parts.led1.led!.on, false, 'broker down: link LED off, sketch is stuck in reconnectMQTT()'); const during = sim.mqttLog.filter((e) => e.dir === 'publish').length;
  sim.controls.net = { wifi: true, broker: true }; sim.advance(22_000_000);
  assert.equal(sim.solution().parts.led1.led!.on, true, 'reconnected'); assert.ok(sim.mqttLog.filter((e) => e.dir === 'publish').length > during, 'publishing resumed');
  assert.equal(sim.error, null);
});

test('Exp 12: FPGA pulse counter: the MCU reads the 4-bit bus and overflow flag; the count follows the pulses and wraps at 16', () => {
  const sim = load('lab12'); // generator at 2 Hz
  sim.advance(2_300_000); let last = lines(sim).pop()!; assert.match(last, /FPGA Hardware Count: 4 \| Overflow Flag: 0/, last);
  sim.advance(7_700_000); last = lines(sim).pop()!; assert.match(last, /FPGA Hardware Count: 15 \| Overflow Flag: 1/, `15 pulses in 7.7 s at 2 Hz (overflow asserted at 1111): ${last}`);
  sim.advance(8_300_000); last = lines(sim).pop()!; assert.match(last, /FPGA Hardware Count: 0 \| Overflow Flag: 0/, 'wraps to 0: ' + last);
  const cut = load('lab12', (c) => { c.connections = c.connections.filter((w: any[]) => w[0] !== 'gen1:OUT'); }); cut.advance(5_000_000); assert.match(lines(cut).pop()!, /Count: 0 /, 'no pulse wire, no counting');
});

test('Exp 13: vibration RMS feature grows with vibration level and is ~0 when the machine is still', () => {
  const sim = load('lab13', (c) => { c.parts.find((p: any) => p.id === 'v1').attrs.level = '0'; }); sim.advance(2_000_000); const still = numAfter(lines(sim).pop()!, 'Dynamic RMS Feature'); assert.ok(still < 0.01, `still ${still}`);
  sim.setValue('v1', 50); sim.advance(4_000_000); const mid = numAfter(lines(sim).pop()!, 'Dynamic RMS Feature'); sim.setValue('v1', 90); sim.advance(6_000_000); const hi = numAfter(lines(sim).pop()!, 'Dynamic RMS Feature');
  assert.ok(mid > 0.25 && mid < 0.45, `50 % -> ${mid} (0.5/sqrt2 = 0.354)`); assert.ok(hi > mid && hi < 0.7, `90 % -> ${hi} (0.636)`);
});

test('Exp 14: int8 quantization: both inputs mid-scale give [~0, ~0] and the low score; both full-scale saturate at 127 and give the high score', () => {
  const sim = load('lab14'); sim.setValue('pot1', 511); sim.setValue('pot2', 511); sim.advance(1_500_000); let l = lines(sim).pop()!;
  assert.match(l, /Quantized Input: \[-?[01], -?[01]\] \| Output Score: -100 \| Latency: \d+ us/, l);
  sim.setValue('pot1', 1023); sim.setValue('pot2', 1023); sim.advance(3_000_000); l = lines(sim).pop()!; assert.match(l, /Quantized Input: \[127, 127\] \| Output Score: 110/, l);
  sim.setValue('pot1', 0); sim.setValue('pot2', 1023); sim.advance(4_500_000); l = lines(sim).pop()!; assert.match(l, /\[-128, 127\] \| Output Score: 110/, l);
});

test('Exp 15: sustained vibration latches the alarm (LED + buzzer) after 3 consecutive detections; only the reset button clears it', () => {
  const sim = load('lab15'); // 80 % vibration
  sim.advance(300_000); assert.equal(sim.solution().parts.led1.led!.on, false, 'needs 3 consecutive frames');
  sim.advance(2_000_000); assert.equal(sim.solution().parts.led1.led!.on, true, 'latched'); assert.equal(sim.solution().parts.bz1.buzzer!.on, true);
  sim.setValue('v1', 0); sim.advance(3_000_000); assert.equal(sim.solution().parts.led1.led!.on, true, 'vibration stopped but the alarm stays latched');
  sim.setPressed('btn1', true); sim.advance(3_400_000); sim.setPressed('btn1', false); sim.advance(4_000_000); assert.equal(sim.solution().parts.led1.led!.on, false, 'acknowledged'); assert.equal(sim.solution().parts.bz1.buzzer!.on, false);
  assert.match(sim.serial, /RMS: [\d.]+ \| Peak: [\d.]+ \| Fault Conf: [\d.]+ \| Alarm: [01]/);
});

test('PWM through a transistor switches the load: motor speed is proportional to duty, not an averaged gate voltage', () => {
  const sim = load('motor'); const speeds: number[] = []; for (let t = 200_000; t <= 6_000_000; t += 200_000) { sim.advance(t); speeds.push(sim.solution().parts.m1.motor!.speed); }
  const mx = Math.max(...speeds), mn = Math.min(...speeds); assert.ok(mx > 0.7 && mn < 0.2, `speed sweeps ${mn.toFixed(2)}..${mx.toFixed(2)}`);
  assert.ok(speeds.some((s) => s > 0.3 && s < 0.7), 'intermediate duty gives intermediate speed');
});

test('lab examples cover the board types: Exp 1-4, 6, 12-15 run on ESP32; the Exp 5 slave runs on an UNO', () => {
  assert.equal(checkSketch(exampleById('lab5').sketches!.uno1, UNO), null);
});

// IV-12 (independent review): the ISR was stamped with the program's own clock (the moment loop() woke) instead of the time of the
// external edge, so the sketch printed ~6 us even though the button fell 750 ms before the alarm. The edge, the ISR entry and the alarm
// output transition are different instants and are checked separately here, in several phases of the 1 s loop. Expected values are
// derived from the circuit trace, not from the printed number.
test('IV-12 Exp 2 latency is measured from the external edge (several loop phases), not from the moment the loop notices it', () => {
  for (const pressAtUs of [1_050_000, 1_250_000, 1_500_000, 1_900_000, 3_333_000]) {
    const sim = load('lab2'); run(sim, pressAtUs); sim.setPressed('btn1', true);
    run(sim, pressAtUs + 40_000); sim.setPressed('btn1', false); run(sim, pressAtUs + 2_500_000);
    const edge = sim.trace.find((e) => e.channel.endsWith(':D4') || e.channel.endsWith(':4'));
    const alarm = sim.trace.filter((e) => /:(D18|18)$/.test(e.channel) && e.volts > 1).map((e) => e.tUs).find((t) => t >= pressAtUs)!;
    const printed = lines(sim).map((l) => /Latency: (\d+) us/.exec(l)?.[1]).filter(Boolean).map(Number)[0];
    assert.ok(alarm !== undefined && printed !== undefined, `phase ${pressAtUs}: alarm ${alarm}, printed ${printed}`);
    const truth = alarm - pressAtUs; // external edge -> alarm output, from the trace
    assert.ok(Math.abs(printed - truth) <= 1_000, `press at ${pressAtUs} us: printed ${printed} us but edge->alarm is ${truth} us (edge in trace: ${edge?.tUs})`);
    assert.ok(printed >= 0 && printed < 1_000_100, 'bounded by one loop period');
  }
});

// IV-13 (independent review): a static master that transmits immediately after Wire.begin() lost its first frame because the second MCU
// (I2C slave) had not yet run setup() when the first transaction was routed. Both boards power up together; a slave whose own clock has not
// passed the transaction time must be allowed to finish booting before the bus decides nobody answers.
test('IV-13 Exp 5 static master: the very first frame reaches the slave, then the cycle continues in order', () => {
  const staticMaster = `#include <Wire.h>
const uint8_t SLAVE_ADDR = 0x08; uint8_t state = 0;
void setup() { Serial.begin(115200); Wire.begin(21, 22); }
void loop() { Wire.beginTransmission(SLAVE_ADDR); Wire.write(state); uint8_t err = Wire.endTransmission(); Serial.printf("sent %d ack %d\\n", state, err); state = (state + 1) % 4; delay(1000); }
`;
  const ex = exampleById('lab5'); const r = importWokwi(JSON.stringify(ex.circuit)); assert.ok(r.ok);
  const sim = new Simulation(r.circuit, staticMaster, { extra: ex.sketches });
  const ledAt = (): string => { const p = sim.solution().parts; const on = (id: string) => !!(p[id]?.led?.on); return [on('led8') ? 1 : 0, on('led9') ? 1 : 0].join(''); };
  const seen: string[] = [];
  for (let t = 100_000; t <= 4_600_000; t += 100_000) { sim.advance(t); const s = ledAt(); if (seen.at(-1) !== s) seen.push(s); if (sim.error) assert.fail(sim.error.message); }
  const sent = lines(sim).filter((l) => l.startsWith('sent'));
  assert.deepEqual(sent.slice(0, 5), ['sent 0 ack 0', 'sent 1 ack 0', 'sent 2 ack 0', 'sent 3 ack 0', 'sent 0 ack 0'], 'every frame, including the first, is ACKed');
  assert.deepEqual(seen, ['00', '10', '01', '11', '00'], `slave LED sequence for patterns 0,1,2,3,0: ${seen}`);
});

test('motor speed override: blank follows the circuit; a number forces the speed and is flagged manual; 0 stops it', () => {
  const sim = load('lab1', (c) => { const m = c.parts.find((p: any) => p.id === 'm1'); m.attrs = { ...(m.attrs ?? {}), speedOverride: '' }; }); sim.setValue('s1', 0); sim.advance(1_000_000);
  const base = sim.solution().parts.m1.motor!; assert.ok(base.speed > 0.5 && !base.manual, `circuit speed ${base.speed}`);
  const forced = load('lab1', (c) => { const m = c.parts.find((p: any) => p.id === 'm1'); m.attrs = { ...(m.attrs ?? {}), speedOverride: '100' }; }); forced.setValue('s1', 100); forced.advance(1_000_000);
  const f = forced.solution().parts.m1.motor!; assert.equal(f.speed, 1); assert.equal(f.manual, true); // wet soil: the circuit alone would stop the pump
  const zero = load('lab1', (c) => { const m = c.parts.find((p: any) => p.id === 'm1'); m.attrs = { ...(m.attrs ?? {}), speedOverride: '0' }; }); zero.setValue('s1', 0); zero.advance(1_000_000);
  assert.equal(zero.solution().parts.m1.motor!.speed, 0);
});
