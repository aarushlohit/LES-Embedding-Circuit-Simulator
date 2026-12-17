// Project source model shared by the editor, the simulator hook and project saving: a project is a circuit plus source files
// (.ino, .cpp, .h) per board and the chosen execution mode. Stored inside project.json under the key "les" so .lesproj
// exports carry the complete project. Created by AarushLohit.
import type { ProjectFile } from '../../../packages/sim/inopre.ts';
export type { ProjectFile };

export type ExecMode = 'avr' | 'wasm' | 'interp';
export type BoardKind = 'uno' | 'esp32';
export const MODE_LABEL: Record<ExecMode, string> = {
  avr: 'AVR firmware — real avr-gcc, ATmega328P emulator',
  wasm: 'WebAssembly — real clang, Arduino-ESP32 compatibility layer (not ESP32 machine code)',
  interp: 'Interpreter — compatibility subset of C++ (not compiled)',
};
export const MODE_SHORT: Record<ExecMode, string> = { avr: 'AVR firmware (avr-gcc)', wasm: 'WebAssembly (clang)', interp: 'Interpreter (subset)' };
export const MAIN_FILE = 'sketch.ino';

/** Same rule as the host (apps/desktop/src-tauri/src/wasm_compile.rs `safe_name`). */
export function validFileName(n: string): boolean {
  return /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/.test(n) && !n.includes('..') && /\.(ino|cpp|cc|cxx|c|h|hpp)$/i.test(n);
}

/** Which execution mode runs `board` given the user's preference ('auto' = the real compiler when installed). `available` is false when the chosen mode needs a toolchain that is missing. */
export function chooseMode(board: BoardKind, pref: ExecMode | 'auto', caps: { avr: boolean; wasm: boolean }): { mode: ExecMode; available: boolean; note: string | null } {
  const real: ExecMode = board === 'uno' ? 'avr' : 'wasm'; const have = real === 'avr' ? caps.avr : caps.wasm;
  if (pref === 'auto') return have ? { mode: real, available: true, note: null } : { mode: 'interp', available: true, note: `The ${real === 'avr' ? 'avr-gcc' : 'clang/WebAssembly'} toolchain is not installed on this computer, so the compatibility interpreter is used (a C++ subset).` };
  if (pref === 'interp') return { mode: 'interp', available: true, note: null };
  if (pref !== real) return { mode: real, available: have, note: have ? null : 'This mode does not apply to the selected board.' };
  return { mode: real, available: have, note: have ? null : 'This mode needs a toolchain that is not installed on this computer.' };
}

export type ProjectSources = { files: ProjectFile[]; extra: Record<string, string>; mode?: ExecMode | 'auto' };
export function packSources(s: ProjectSources): Record<string, unknown> { return { version: 1, files: s.files, extra: s.extra, mode: s.mode ?? 'auto' }; }
export function unpackSources(projectJson: string | undefined): ProjectSources | null {
  if (!projectJson) return null;
  try {
    const les = (JSON.parse(projectJson) as { les?: { files?: unknown; extra?: unknown; mode?: unknown } }).les; if (!les || !Array.isArray(les.files)) return null;
    const files = (les.files as unknown[]).filter((f): f is ProjectFile => !!f && typeof (f as ProjectFile).name === 'string' && typeof (f as ProjectFile).content === 'string' && validFileName((f as ProjectFile).name));
    if (!files.some((f) => f.name === MAIN_FILE)) return null;
    const extra: Record<string, string> = {}; if (les.extra && typeof les.extra === 'object') for (const [k, v] of Object.entries(les.extra as Record<string, unknown>)) if (typeof v === 'string') extra[k] = v;
    const mode = les.mode === 'avr' || les.mode === 'wasm' || les.mode === 'interp' ? les.mode : 'auto';
    return { files, extra, mode };
  } catch { return null; }
}
