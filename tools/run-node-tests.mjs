// `npm test`: runs every file from tools/test-files.mjs. Created by AarushLohit.
import { spawnSync } from 'node:child_process';
import { testFiles, ROOT } from './test-files.mjs';
const files = testFiles();
if (!files.length) { console.error('no test files found'); process.exit(1); }
const r = spawnSync('node', ['--test', '--test-concurrency=1', '--test-reporter=spec', ...files], { cwd: ROOT, stdio: 'inherit' });
process.exit(r.status ?? 1);
