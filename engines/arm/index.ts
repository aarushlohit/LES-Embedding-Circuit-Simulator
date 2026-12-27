// ARM feasibility adapters: Unicorn (primary harness) and QEMU system emulation (independent cross-check).
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const env = (k: string, d: string) => process.env[k] ?? d;
export const toolchain = { gcc: () => env('LES_ARM_GCC', 'arm-none-eabi-gcc'), qemu: () => env('LES_QEMU_ARM', 'qemu-system-arm'), py: () => env('LES_EMU_PY', 'python3') };

export function symbols(elf: string): Record<string, number> {
  const r = spawnSync(toolchain.gcc().replace(/gcc$/, 'nm'), [elf], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return Object.fromEntries(r.stdout.trim().split(/\r?\n/).map((l) => l.split(/\s+/)).filter((p) => p.length === 3).map((p) => [p[2], parseInt(p[0], 16)]));
}

export type UnicornSpec = { bin: string; base: number; start: number; until: number; max_steps?: number; dump?: [number, number][]; trace?: boolean;
  lpc2148?: { inputs?: number; schedule?: [number, number][] } };
export type UnicornOut = { regs: number[]; cpsr: number; pc: number; reached_until: boolean; steps: number; fault: string | null; mem: Record<string, string>;
  pcs?: number[]; gpio?: { dir: number; latch: number; pins: number; pinsel0: number; trace: { step: number; reg: string; value: number; pins: number }[] }; cpu_model: string };

export function runUnicorn(spec: UnicornSpec): UnicornOut {
  const r = spawnSync(toolchain.py(), [fileURLToPath(new URL('./unicorn_run.py', import.meta.url))], { input: JSON.stringify(spec), encoding: 'utf8', timeout: 20_000 });
  if (r.status !== 0) throw new Error(`unicorn harness failed: ${r.stderr}`);
  return JSON.parse(r.stdout);
}

/** QEMU versatilepb/arm926: run ~ms of host time, then read registers via the monitor. */
export function runQemu(elf: string): { regs: number[]; cpsr: number; mode: string } {
  const r = spawnSync('sh', ['-c', `(sleep 0.5; echo stop; echo "info registers"; echo quit) | "$Q" -M versatilepb -cpu arm926 -display none -serial none -monitor stdio -kernel "$E"`],
    { encoding: 'utf8', timeout: 15_000, env: { ...process.env, Q: toolchain.qemu(), E: elf } });
  const regs: number[] = [];
  for (const m of r.stdout.matchAll(/R(\d\d)=([0-9a-f]{8})/g)) regs[+m[1]] = parseInt(m[2], 16);
  const p = /PSR=([0-9a-f]{8}) \S+ \S+ (\w+)/.exec(r.stdout);
  if (regs.length !== 16 || !p) throw new Error(`could not parse QEMU monitor output: ${r.stdout.slice(-300)}`);
  return { regs, cpsr: parseInt(p[1], 16), mode: p[2] };
}
