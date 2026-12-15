// GHDL adapter (trusted LES fixtures only until sandboxing exists; see threat model T4).
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseVcd, LIMITS, type Vcd } from './vcd.ts';

export const ghdlBinary = () => process.env.LES_GHDL ?? 'ghdl';
export type GhdlRun = { ok: boolean; log: string; vcd?: Vcd; version: string };

export function runGhdl(files: string[], top: string, stopTime = '10us', timeoutMs = 30_000): GhdlRun {
  if (!/^[a-z][a-z0-9_]{0,63}$/.test(top)) throw new Error('bad top entity name');
  if (!/^\d{1,6}(fs|ps|ns|us|ms)$/.test(stopTime)) throw new Error('bad stop time');
  const dir = mkdtempSync(join(tmpdir(), 'les-ghdl-'));
  const g = (args: string[]) => spawnSync(ghdlBinary(), args, { cwd: dir, encoding: 'utf8', timeout: timeoutMs });
  try {
    const version = g(['--version']).stdout.split('\n')[0];
    let log = '';
    for (const step of [['-a', '--std=08', ...files.map((f) => resolve(f))], ['-e', '--std=08', top],
                        ['-r', '--std=08', top, `--vcd=${join(dir, 'w.vcd')}`, `--stop-time=${stopTime}`, '--assert-level=error']]) {
      const r = g(step); log += r.stdout + r.stderr;
      if (r.error) throw r.error;
      if (r.status !== 0) return { ok: false, log, version };
    }
    const size = statSync(join(dir, 'w.vcd')).size; // bound before reading (T06/X-M7)
    if (size > LIMITS.maxBytes) return { ok: false, log: `${log}\nVCD output is ${size} bytes, above the ${LIMITS.maxBytes}-byte limit; refusing to load it.`, version };
    return { ok: true, log, vcd: parseVcd(readFileSync(join(dir, 'w.vcd'), 'utf8')), version };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
