// Build-time switch used ONLY by the desktop E2E build (tests/e2e/build-e2e-app.mjs). Created by AarushLohit.
// The practicum lock is never bypassed: the app, the hashing and the gate are the production code. The E2E build merely ships a different
// salted-hash table, generated per build, so tests can unlock with codes that are not the university's. Two guards keep a test table
// out of a real build: the table must carry the `e2e-test-salt-` marker, and a build that uses one must write to `dist-e2e`, never `dist`.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const E2E_SALT_PREFIX = 'e2e-test-salt-';
export const PRODUCTION_OUT_DIR = 'dist';
export const E2E_OUT_DIR = 'dist-e2e';

export type Alias = { find: RegExp; replacement: string };
export type CodeTableBuild = { alias: Alias[]; outDir: string };

export function codeTableBuild(env: Record<string, string | undefined>, read: (p: string) => string = (p) => readFileSync(p, 'utf8')): CodeTableBuild {
  const p = env.LES_E2E_CODE_TABLE;
  if (!p) return { alias: [], outDir: PRODUCTION_OUT_DIR };
  let salt: unknown;
  try { salt = (JSON.parse(read(p)) as { salt?: unknown }).salt; } catch (e) { throw new Error(`LES_E2E_CODE_TABLE is not a readable JSON table: ${(e as Error).message}`); }
  if (typeof salt !== 'string' || !salt.startsWith(E2E_SALT_PREFIX)) throw new Error(`refusing LES_E2E_CODE_TABLE: its salt must start with "${E2E_SALT_PREFIX}" (only generated test tables may replace the practicum codes)`);
  return { alias: [{ find: /^\.\/practicumCodes\.json$/, replacement: resolve(p) }], outDir: E2E_OUT_DIR };
}
