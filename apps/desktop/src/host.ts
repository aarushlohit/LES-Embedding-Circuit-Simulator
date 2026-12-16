// Thin typed bridge to the Rust host. Outside Tauri (plain browser dev) host-only features report unavailable.
import { invoke, Channel } from '@tauri-apps/api/core';
export const inTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
export async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!inTauri()) throw new Error('Desktop host not available (running in a plain browser)');
  return invoke<T>(cmd, args);
}
/** Send raw bytes as the IPC body (e.g. a user-picked file). */
export async function callRaw<T>(cmd: string, bytes: Uint8Array): Promise<T> {
  if (!inTauri()) throw new Error('Desktop host not available (running in a plain browser)');
  return invoke<T>(cmd, bytes);
}
export { Channel };
export type Capability = { id: string; available: boolean; detail: string };
export async function exportText(fileName: string, content: string): Promise<string> {
  if (inTauri()) return call<string>('export_text', { fileName, content });
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([content], { type: fileName.endsWith('.svg') ? 'image/svg+xml' : fileName.endsWith('.json') ? 'application/json' : 'text/csv' })); a.download = fileName; a.click();
  return `browser download: ${fileName}`;
}
