// Runs REAL AVR instructions (avr8js) for the bundled reference firmware; paced to sim speed x host time.
// Execution and pin sampling are shared with the engine tests (engines/avr BlinkMachine). Created by AarushLohit.
import { BlinkMachine } from '../../../../engines/avr/index.ts';
import type { Sample } from '../../../../packages/protocol/index.ts';

const F = 16_000_000;
let m: BlinkMachine | null = null, running = false, speed = 1, timer: ReturnType<typeof setTimeout> | null = null;
let batch: Sample[] = [];
function advance(cycles: number) {
  m!.advanceTo(m!.cpu.cycles + cycles);
  if (!batch.length) m!.sample(true); // heartbeat: a real re-read of the pin at the current simulated time, not interpolation
  postMessage({ type: 'batch', samples: batch, simNs: m!.timeNs() }); batch = [];
}
function loop() {
  if (!running) return; const t0 = performance.now();
  advance(Math.round(F * 0.02 * speed)); // 20 ms host tick
  timer = setTimeout(loop, Math.max(0, 20 - (performance.now() - t0)));
}
onmessage = (e: MessageEvent) => {
  const msg = e.data;
  if (msg.type === 'load') {
    batch = [];
    try { m = new BlinkMachine(msg.hex, msg.runId, F, (s) => batch.push(s)); }
    catch (err) { m = null; postMessage({ type: 'error', message: String((err as Error)?.message ?? err) }); return; }
    postMessage({ type: 'batch', samples: batch, simNs: '0' }); batch = [];
  } else if (msg.type === 'start') { speed = msg.speed; if (!running && m) { running = true; loop(); } }
  else if (msg.type === 'pause') { running = false; if (timer) clearTimeout(timer); }
  else if (msg.type === 'step') { if (m && !running) advance(Math.round(F * msg.seconds)); }
  else if (msg.type === 'speed') speed = msg.speed;
};
