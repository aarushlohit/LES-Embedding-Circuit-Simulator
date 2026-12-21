// Student identity asked at record export: name + register number (URK…). Never stored or uploaded. Created by AarushLohit.
import { cleanName } from './user.ts';
export type StudentResult = { ok: true; name: string; reg: string } | { ok: false; error: string };
export const REG_PATTERN = /^URK[A-Z0-9]{4,12}$/;
export function validateStudent(name: string, reg: string): StudentResult {
  const n = cleanName(name); if (!n) return { ok: false, error: 'Enter your name.' };
  const r = reg.trim(); if (!REG_PATTERN.test(r)) return { ok: false, error: 'Register number must start with URK in capitals, followed by letters/digits, for example URK25CS6024.' };
  return { ok: true, name: n, reg: r };
}
