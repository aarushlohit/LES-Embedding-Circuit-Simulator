// Every DLL a packed Windows program needs must be packed beside it or be part of Windows 10/11 itself. Developer machines and CI runners have
// extra runtimes (Visual C++ and others) that a student's laptop may lack, so running the program there proves nothing. Created by AarushLohit.
// usage: node tools/check-windows-dlls.mjs <folder or .exe> [...]   exits 1 and lists what is missing
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Names in the normal and delay-load import tables of a PE file ([] when it is not a PE file). */
export function peImports(b) {
  if (b.length < 64 || b.readUInt16LE(0) !== 0x5a4d) return [];
  const pe = b.readUInt32LE(60); if (pe + 24 > b.length || b.readUInt32LE(pe) !== 0x4550) return [];
  const n = b.readUInt16LE(pe + 6), opt = pe + 24, plus = b.readUInt16LE(opt) === 0x20b, dirs = opt + (plus ? 112 : 96), sec = opt + b.readUInt16LE(pe + 20);
  const off = (rva) => { for (let i = 0; i < n; i++) { const s = sec + i * 40, va = b.readUInt32LE(s + 12), size = Math.max(b.readUInt32LE(s + 8), b.readUInt32LE(s + 16)); if (rva >= va && rva < va + size) return rva - va + b.readUInt32LE(s + 20); } return -1; };
  const text = (o) => b.toString('latin1', o, b.indexOf(0, o)); const out = [];
  const table = (dir, step, at) => { const rva = b.readUInt32LE(dirs + dir * 8); let o = rva ? off(rva) : -1; if (o < 0) return; for (; o + step <= b.length; o += step) { const name = b.readUInt32LE(o + at); if (!name) break; const p = off(name); if (p > 0) out.push(text(p).toLowerCase()); } };
  table(1, 20, 12); if (b.readUInt32LE(dirs - 4) > 13) table(13, 32, 4);
  return [...new Set(out)];
}
// Present in every Windows 10/11 installation. The Visual C++ runtime (vcruntime140, msvcp140, vcomp140) is deliberately NOT here.
const WINDOWS = new Set(`advapi32 avrt bcrypt bcryptprimitives cabinet cfgmgr32 combase comctl32 comdlg32 credui crypt32 cryptbase cryptui d2d1 d3d10 d3d10_1 d3d11 d3d12 d3d9 d3dcompiler_47 dbghelp dcomp dinput8 dnsapi dsound dwmapi dwrite dxgi
 dxva2 gdi32 gdiplus hid imm32 iphlpapi kernel32 kernelbase mf mfplat mfreadwrite mmdevapi mpr msacm32 msi msimg32 msvcrt mswsock ncrypt netapi32 normaliz ntdll ole32 oleacc oleaut32 opengl32 pathcch powrprof propsys psapi rpcrt4 secur32
 setupapi shcore shell32 shlwapi synchronization ucrtbase user32 userenv usp10 uxtheme version winhttp wininet winhvplatform winmm winspool.drv winusb wintrust wldap32 ws2_32 wtsapi32`.split(/\s+/).map((x) => (x.includes('.') ? x : `${x}.dll`)));
const inWindows = (d) => WINDOWS.has(d) || /^(api|ext)-ms-win-/.test(d);
const walk = (p) => (statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => walk(join(p, f))) : [p]);
export function missingDlls(paths) {
  const files = paths.flatMap(walk).filter((f) => /\.(exe|dll|pyd|cm)$/i.test(f)); const here = new Map();
  const beside = (d) => here.get(d) ?? here.set(d, new Set(readdirSync(d).map((f) => f.toLowerCase()))).get(d);
  const progs = files.filter((f) => /\.exe$/i.test(f)).map(dirname); // a DLL is searched for beside the PROGRAM that loads it, not beside the DLL
  const imports = (f) => [...peImports(readFileSync(f)), ...(/(^|[\\/])sdl2\.dll$/i.test(f) ? ['sdl3.dll'] : [])]; // SDL2.dll loads SDL3.dll at run time and does not import it
  return { checked: files.length, missing: files.flatMap((f) => imports(f).filter((d) => !inWindows(d) && !beside(dirname(f)).has(d) && !(/\.(dll|pyd|cm)$/i.test(f) && progs.some((p) => beside(p).has(d) || basename(p) === d))).map((d) => ({ file: f, needs: d }))) };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = missingDlls(process.argv.slice(2)); for (const m of r.missing) console.log(`MISSING ${m.needs}  needed by ${m.file}`);
  console.log(`${r.checked} programs and libraries checked, ${r.missing.length} missing`); process.exit(r.missing.length || !r.checked ? 1 : 0);
}
