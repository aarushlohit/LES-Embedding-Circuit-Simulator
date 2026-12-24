// Single source of truth for which Node test files exist. Used by `npm test` (tools/run-node-tests.mjs) AND the release gate,
// so the gate can never omit a directory that `npm test` runs. Created by AarushLohit.
import { globSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const PATTERNS = ['packages/*/test/*.test.ts', 'packages/*/test/*/*.test.ts', 'engines/*/test/*.test.ts', 'tests/*/*.test.ts', 'apps/*/test/*.test.ts'];
export function testFiles(root = ROOT) {
  return [...new Set(PATTERNS.flatMap((p) => globSync(p, { cwd: root })).map((f) => f.replaceAll('\\', '/')))].sort();
}
