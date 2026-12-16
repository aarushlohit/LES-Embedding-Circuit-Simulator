// ESP32 firmware feasibility adapter: arduino-cli (esp32 core) + Espressif QEMU, -icount for deterministic time.
// Trusted LES probe sketches only (threat T4). Created by AarushLohit.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const bins = { cli: () => process.env.LES_ARDUINO_CLI ?? 'arduino-cli', qemu: () => process.env.LES_QEMU_XTENSA ?? 'qemu-system-xtensa' };

export function compileSketch(sketchDir: string, outDir: string, defines: string[] = []): { ok: boolean; log: string } {
  for (const d of defines) if (!/^[A-Z_][A-Z0-9_]{0,40}$/.test(d)) throw new Error('bad define');
  const args = ['compile', '--fqbn', 'esp32:esp32:esp32', '--output-dir', outDir, sketchDir];
  if (defines.length) args.splice(1, 0, '--build-property', `compiler.cpp.extra_flags=${defines.map((d) => '-D' + d).join(' ')}`);
  const r = spawnSync(bins.cli(), args, { encoding: 'utf8', timeout: 300_000 });
  return { ok: r.status === 0, log: (r.stdout ?? '') + (r.stderr ?? '') };
}

export type EspRun = { kv: Record<string, string>; uart: string; exit: number | null; signal: string | null; stderr: string;
  /** 'timeout' = QEMU was still running when the planned host-time window ended (the only expected ending);
   *  anything else (QEMU exited, crashed or could not start) means the absence of output proves nothing. */
  reason: 'timeout' | 'qemu-exited' | 'spawn-error' };

/** Boot a merged 4 MB flash image; return LES:key=value lines seen within `seconds` of host time, plus why QEMU stopped. */
export function runImage(mergedBin: string, seconds = 30): EspRun {
  const dir = mkdtempSync(join(tmpdir(), 'les-esp32-'));
  try {
    copyFileSync(mergedBin, join(dir, 'flash.bin')); // QEMU may write to the mtd image; never touch the build output
    const r = spawnSync('timeout', [String(seconds), bins.qemu(), '-icount', 'shift=3,sleep=off', '-display', 'none', '-machine', 'esp32', '-m', '4M',
      '-drive', 'file=flash.bin,if=mtd,format=raw', '-nic', 'none', '-global', 'driver=timer.esp32.timg,property=wdt_disable,value=true',
      '-serial', 'file:uart.log', '-monitor', 'none'], { cwd: dir, timeout: (seconds + 5) * 1000, encoding: 'utf8' });
    let uart = '';
    try { uart = readFileSync(join(dir, 'uart.log'), 'utf8').replace(/\r/g, ''); } catch { /* QEMU never opened the serial file */ }
    const kv: Record<string, string> = {};
    for (const m of uart.matchAll(/^LES:([a-z0-9_]+)=(\S+)$/gm)) kv[m[1]] = m[2];
    // coreutils timeout(1) exits 124 when it had to stop the command
    const reason = r.error ? 'spawn-error' : r.status === 124 ? 'timeout' : 'qemu-exited';
    return { kv, uart, exit: r.status, signal: r.signal, stderr: (r.stderr ?? String(r.error ?? '')).slice(-2000), reason };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
