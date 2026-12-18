// MCU <-> HDL co-simulation (Exp 12): the pulse counter is the REAL VHDL design (engines/vhdl/hdl/counter4.vhd) run in GHDL against the
// exact clock-edge schedule of the pulse source, and its q output (decoded from the VCD) drives the simulated MCU's bus pins.
// counterTrace(): OPEN-LOOP (known pulse schedule, reset low). closedLoopRun(): CLOSED-LOOP in epochs (see below). Values have source 'hdl', not 'firmware'. Created by AarushLohit.
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runGhdl } from './index.ts';
import { vcdToTelemetry } from './vcd.ts';

export type HdlTrace = { tNs: number[]; q: number[]; source: 'hdl'; version: string };
const HDL = resolve(new URL('./hdl/', import.meta.url).pathname);

/** Rising clock edges (ns) of a `freqHz` source up to `horizonNs`: edge k at k / f, matching the behavioral model's floor(f*t). */
export function pulseEdgesNs(freqHz: number, horizonNs: number): number[] {
  if (!(freqHz > 0) || !Number.isFinite(freqHz)) throw new Error('frequency must be positive');
  const out: number[] = []; for (let k = 1; Math.round((k / freqHz) * 1e9) <= horizonNs; k++) { out.push(Math.round((k / freqHz) * 1e9)); if (out.length > 20000) throw new Error('too many clock edges for one co-simulation'); }
  return out;
}

/** One HDL input change at `tNs` (absolute): a rising clock edge and/or a new reset level. */
export type HdlInput = { tNs: number; clk?: true; rst?: 0 | 1 };
export function counterTrace(edgesNs: number[], horizonNs: number, resets: { tNs: number; level: 0 | 1 }[] = []): HdlTrace {
  const dir = mkdtempSync(join(tmpdir(), 'les-cosim-'));
  try {
    let t = 0; const body: string[] = [];
    const ev = [...edgesNs.map((tNs) => ({ tNs, k: 'c' as const })), ...resets.map((r) => ({ tNs: r.tNs, k: r.level ? 'r1' as const : 'r0' as const }))].sort((a, b) => a.tNs - b.tNs || (a.k === 'c' ? 1 : -1));
    for (const { tNs: e, k } of ev) { if (k !== 'c') { if (e < t) throw new Error('reset event out of order'); body.push(`    wait for ${e - t} ns; rst <= '${k === 'r1' ? 1 : 0}';`); t = e; continue; } if (e < t + 2) throw new Error('clock edges closer than 2 ns are not supported'); body.push(`    wait for ${e - t} ns; clk <= '1'; wait for 1 ns; clk <= '0';`); t = e + 1; }
    const tb = `library ieee; use ieee.std_logic_1164.all;
entity cosim_tb is end entity;
architecture tb of cosim_tb is
  signal clk, rst, flag : std_logic := '0'; signal q : std_logic_vector(3 downto 0);
begin
  dut : entity work.counter4 port map (clk, rst, q, flag);
  process begin
    rst <= '1'; wait for 1 ns; rst <= '0'; wait for 1 ns;
${body.join('\n')}
    wait;
  end process;
end architecture;
`;
    const f = join(dir, 'cosim_tb.vhd'); writeFileSync(f, tb);
    const stopMs = Math.min(999999, Math.ceil(horizonNs / 1e6) + 1);
    const r = runGhdl([join(HDL, 'counter4.vhd'), f], 'cosim_tb', `${stopMs}ms`, 120_000);
    if (!r.ok || !r.vcd) throw new Error(`GHDL co-simulation failed: ${r.log.slice(-400)}`);
    const q = vcdToTelemetry(r.vcd, 'cosim', (v) => v.scope === 'cosim_tb' && v.name === 'q').samples.filter((s) => s.quality === 'valid');
    return { tNs: q.map((s) => Number(s.timeNs)), q: q.map((s) => s.value), source: 'hdl', version: r.version };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/**
 * CLOSED-LOOP co-simulation, in epochs. Each epoch: (1) the MCU simulation advances `epochUs`, reading the HDL outputs known so far;
 * (2) the MCU's own pin edges on the counter's PULSE (rising = clock) and RST nets during that epoch are appended to the HDL input history;
 * (3) the real VHDL counter is re-run in GHDL over the whole history (deterministic replay) and its q trace replaces the one the MCU reads.
 * So the HDL output the firmware sees depends on what the firmware drove, and what the firmware drives depends on the HDL output.
 * LIMITS: feedback latency is one epoch (q computed from epoch k is visible from epoch k+1), and the replay cost grows with run length.
 * The signal-generator pulse source is also honoured. Values have source 'hdl'.
 */
export type ClosedLoopSim = { advance(tUs: number): void; hdlCounters: Record<string, { tNs: number[]; q: number[] }>; trace: { tUs: number; channel: string; volts: number }[]; solution(): { nets: Map<string, string> } };
export function closedLoopRun(sim: ClosedLoopSim, counterId: string, horizonUs: number, epochUs = 5000, frameUs = 1000): { epochs: number; ghdlRuns: number; trace: HdlTrace; clockEdges: number; resets: number } {
  if (!(epochUs >= frameUs) || !(horizonUs > 0)) throw new Error('bad epoch/horizon');
  const nets = sim.solution().nets; const net = (pin: string) => nets.get(`${counterId}:${pin}`);
  const mcuPins = (pin: string) => [...nets.entries()].filter(([k, n]) => n === net(pin) && !k.startsWith(`${counterId}:`) && /^(esp|uno)/i.test(k.split(':')[0])).map(([k]) => k);
  const clkPins = new Set(mcuPins('PULSE')), rstPins = new Set(mcuPins('RST'));
  const edges: number[] = [], resets: { tNs: number; level: 0 | 1 }[] = []; let lastClk = 0, lastRst = 0, seen = 0, runs = 0, tr: HdlTrace = { tNs: [], q: [], source: 'hdl', version: '' };
  sim.hdlCounters[counterId] = { tNs: [], q: [] };
  let epochs = 0;
  for (let t0 = 0; t0 < horizonUs; t0 += epochUs, epochs++) {
    const t1 = Math.min(horizonUs, t0 + epochUs); for (let t = t0 + frameUs; t < t1; t += frameUs) sim.advance(t); sim.advance(t1);
    for (; seen < sim.trace.length; seen++) { const ev = sim.trace[seen]; if (ev.tUs > t1) break;
      if (clkPins.has(ev.channel)) { const lv = ev.volts > 1.65 ? 1 : 0; if (lv && !lastClk) edges.push(Math.round(ev.tUs * 1000)); lastClk = lv; }
      else if (rstPins.has(ev.channel)) { const lv = ev.volts > 1.65 ? 1 : 0; if (lv !== lastRst) resets.push({ tNs: Math.round(ev.tUs * 1000), level: lv as 0 | 1 }); lastRst = lv; } }
    // a clock edge inside a reset window is ignored by the counter itself (async reset dominates), so no special casing here
    tr = counterTrace(edges, t1 * 1000, resets); runs++; sim.hdlCounters[counterId] = { tNs: tr.tNs, q: tr.q };
  }
  return { epochs, ghdlRuns: runs, trace: tr, clockEdges: edges.length, resets: resets.filter((r) => r.level).length };
}
