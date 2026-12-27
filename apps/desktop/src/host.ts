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

/** Rasterize the self-contained graph, including labels, attribution and provenance. */
export async function exportGraphPng(svg: string): Promise<string> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth * 2;
    canvas.height = image.naturalHeight * 2;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      b => b ? resolve(b) : reject(new Error('PNG encoding failed')), 'image/png'));
    if (inTauri()) return callRaw<string>('export_png', new Uint8Array(await blob.arrayBuffer()));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'graph.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return 'browser download: graph.png';
  } finally { URL.revokeObjectURL(url); }
}

/** Save the exam report (.docx bytes), like saveRecord. */
export const saveExamReport = (bytes: Uint8Array): Promise<string> => saveDocx('export_exam_report', 'exam-report.docx', bytes);
/** Save the practicum record (.docx bytes): the desktop host writes it to the exports folder; a plain browser downloads it. */
export const saveRecord = (bytes: Uint8Array): Promise<string> => saveDocx('export_record', 'practicum-record.docx', bytes);
async function saveDocx(cmd: string, fileName: string, bytes: Uint8Array): Promise<string> {
  if (inTauri()) return callRaw<string>(cmd, bytes);
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })); a.download = fileName; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return `browser download: ${fileName}`;
}
