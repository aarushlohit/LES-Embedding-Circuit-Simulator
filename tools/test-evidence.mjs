// Bind engine results to the exact source tree including local edits. Created by AarushLohit
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export function evidenceKey() {
  const cwd = fileURLToPath(new URL('..', import.meta.url));
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z', '--',
    'apps', 'engines', 'firmware', 'packages', 'tests', 'tools', 'workers', 'package.json', 'package-lock.json'],
    { cwd, encoding: 'utf8' }).split('\0').filter(Boolean).sort();
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(file).update('\0').update(createHash('sha256').update(readFileSync(join(cwd, file))).digest());
  }
  return hash.digest('hex');
}

export function missingEvidence(results, key, required) {
  if (!results) return 'no recorded test:release run';
  if (!key || results.evidenceKey !== key) return 'source changed or evidence predates source fingerprinting';
  if (results.node?.exit !== 0 || !Array.isArray(results.tests)) return 'incomplete Node run';
  for (const file of required) {
    if (!results.tests.some(t => t.file.startsWith(file))) return 'no results for ' + file;
  }
  return null;
}
