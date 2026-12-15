// Runs REAL AVR instructions (avr8js) for the bundled reference firmware; paced to sim speed x host time.
import { CPU, avrInstruction, AVRTimer, timer0Config, AVRIOPort, portBConfig, PinState } from 'avr8js';
import { loadIntelHex } from '../../../../engines/avr/index.ts';
import type { Sample } from '../../../../packages/protocol/index.ts';

const F = 16_000_000;
let cpu: CPU | null = null, port: AVRIOPort | null = null, running = false, speed = 1, seq = 0, runId = '', last = 0, timer: ReturnType<typeof setTimeout> | null = null;
let batch: Sample[] = [];
const tNs = () => ((BigInt(cpu!.cycles) * 1_000_000_000n) / BigInt(F)).toString();
const emit = (v: number) => batch.push({ runId, channelId: 'gpio.D13', seq: seq++, timeNs: tNs(), clock: 'simulation', value: v, unit: 'V', quality: 'valid', source: 'firmware' });
function advance(cycles: number) {
  const end = cpu!.cycles + cycles; while (cpu!.cycles < end) { avrInstruction(cpu!); cpu!.tick(); }
  if (!batch.length) emit(last); // heartbeat sample: current level at current sim time (a real reading of the pin, not interpolation)
  postMessage({ type: 'batch', samples: batch, simNs: tNs() }); batch = [];
}
function loop() {
  if (!running) return; const t0 = performance.now();
  advance(Math.round(F * 0.02 * speed)); // 20 ms host tick
  timer = setTimeout(loop, Math.max(0, 20 - (performance.now() - t0)));
}
onmessage = (e: MessageEvent) => {
  const m = e.data;
  if (m.type === 'load') {
    const b = loadIntelHex(m.hex); cpu = new CPU(new Uint16Array(b.buffer, 0, b.length / 2)); new AVRTimer(cpu, timer0Config);
    port = new AVRIOPort(cpu, portBConfig); runId = m.runId; seq = 0; last = 0; batch = []; emit(0);
    port.addListener(() => { const v = port!.pinState(5) === PinState.High ? 5 : 0; if (v !== last) { last = v; emit(v); } });
    postMessage({ type: 'batch', samples: batch, simNs: '0' }); batch = [];
  } else if (m.type === 'start') { speed = m.speed; if (!running && cpu) { running = true; loop(); } }
  else if (m.type === 'pause') { running = false; if (timer) clearTimeout(timer); }
  else if (m.type === 'step') { if (cpu && !running) advance(Math.round(F * m.seconds)); }
  else if (m.type === 'speed') speed = m.speed;
};
