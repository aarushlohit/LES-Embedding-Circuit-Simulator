// Open a portable .lesproj project file. Created by AarushLohit.
// The archive is validated by the desktop host before anything is saved; the project is then opened through the
// normal loader, which re-checks diagram.json with importWokwi.
import { callRaw } from './host.ts';

const MAX_BYTES = 16 * 1024 * 1024;
type Preview = { name: string; notStored: string[]; requiredCapabilities: string[] };

/** Stores the file as a project. `name` is set only when something was added. */
export async function importProjectFile(f: File): Promise<{ text: string; name?: string }> {
  if (f.size > MAX_BYTES) return { text: 'Open failed: file is larger than 16 MB.' };
  try {
    const bytes = new Uint8Array(await f.arrayBuffer());
    // Optional payloads (firmware/, assets/, results/, README) are validated but NOT stored: refuse unless the user explicitly accepts the loss (IV-06).
    const pv = await callRaw<Preview>('project_preview_lesproj', bytes);
    if (pv.notStored.length && !window.confirm(`“${pv.name}” contains files LES cannot keep yet:\n\n${pv.notStored.join('\n')}\n\nImporting stores only the circuit, sources and tuning. Your original .lesproj file is not changed: keep it. Import anyway?`)) return { text: `Import cancelled: ${pv.notStored.length} file(s) would not be kept.` };
    const r = await callRaw<Preview>('project_import_lesproj', bytes);
    return { name: r.name, text: `Added project “${r.name}”.${r.notStored.length ? ` Not kept (not supported yet): ${r.notStored.join(', ')}.` : ''}` };
  } catch (e) { return { text: `Open failed: ${e}` }; }
}
