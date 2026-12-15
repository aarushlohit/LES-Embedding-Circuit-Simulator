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

/** Boot a merged 4 MB flash image; return LES:key=value lines seen within `seconds` of host time. */
export function runImage(mergedBin: string, seconds = 30): { kv: Record<string, string>; uart: string } {
  const dir = mkdtempSync(join(tmpdir(), 'les-esp32-'));
  try {
    copyFileSync(mergedBin, join(dir, 'flash.bin')); // QEMU may write to the mtd image; never touch the build output
    spawnSync('timeout', [String(seconds), bins.qemu(), '-icount', 'shift=3,sleep=off', '-display', 'none', '-machine', 'esp32', '-m', '4M',
      '-drive', 'file=flash.bin,if=mtd,format=raw', '-nic', 'none', '-global', 'driver=timer.esp32.timg,property=wdt_disable,value=true',
      '-serial', 'file:uart.log', '-monitor', 'none'], { cwd: dir, timeout: (seconds + 5) * 1000 });
    const uart = readFileSync(join(dir, 'uart.log'), 'utf8').replace(/\r/g, '');
    const kv: Record<string, string> = {};
    for (const m of uart.matchAll(/^LES:([a-z0-9_]+)=(\S+)$/gm)) kv[m[1]] = m[2];
    return { kv, uart };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
