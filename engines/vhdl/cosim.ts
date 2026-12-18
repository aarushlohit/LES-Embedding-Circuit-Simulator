// MCU <-> HDL co-simulation (Exp 12): the pulse counter is the REAL VHDL design (engines/vhdl/hdl/counter4.vhd) run in GHDL against the
// exact clock-edge schedule of the pulse source, and its q output (decoded from the VCD) drives the simulated MCU's bus pins.
// Coupling is OPEN-LOOP: the pulse schedule must be known before the run (a signal generator), and the HDL reset input is held low.
// Values therefore have source 'hdl', not 'firmware'. A closed-loop (MCU-driven clock/reset) co-simulation is not implemented. Created by AarushLohit.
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

export function counterTrace(edgesNs: number[], horizonNs: number): HdlTrace {
  const dir = mkdtempSync(join(tmpdir(), 'les-cosim-'));
  try {
    let t = 0; const body: string[] = [];
    for (const e of edgesNs) { if (e < t + 2) throw new Error('clock edges closer than 2 ns are not supported'); body.push(`    wait for ${e - t} ns; clk <= '1'; wait for 1 ns; clk <= '0';`); t = e + 1; }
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
