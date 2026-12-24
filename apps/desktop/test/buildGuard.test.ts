// IV-11: a slow compile that finishes after Stop or a project switch must not launch a worker or change UI state. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BuildGuard, StaleBuild, guarded } from '../src/buildGuard.ts';

const delayed = <T,>(v: T, ms: number) => new Promise<T>((r) => setTimeout(() => r(v), ms));
/** The same control flow as useSim.start(): await a compile, then launch only if still current. */
async function startBuild(g: BuildGuard, compile: Promise<string>, log: string[]) {
  const token = g.begin();
  try { const hex = await guarded(g, token, compile); if (!g.isCurrent(token)) return; log.push(`launch:${hex}`); }
  catch (e) { if (e instanceof StaleBuild) { log.push('discarded'); return; } throw e; }
}

test('IV-11 a compile finishing after Stop is discarded', async () => {
  const g = new BuildGuard(); const log: string[] = [];
  const p = startBuild(g, delayed('OLD-SKETCH', 30), log);
  g.cancel(); await p;
  assert.deepEqual(log, ['discarded']);
});
test('IV-11 a compile finishing after a project switch cannot launch into the new project; the new build wins', async () => {
  const g = new BuildGuard(); const log: string[] = [];
  const a = startBuild(g, delayed('AVR-OLD', 60), log);
  g.cancel(); // project switch -> sim.stop()
  const b = startBuild(g, delayed('ESP-NEW', 10), log);
  await Promise.all([a, b]);
  assert.deepEqual(log, ['launch:ESP-NEW', 'discarded']);
});
test('IV-11 an uncancelled build still launches', async () => {
  const g = new BuildGuard(); const log: string[] = [];
  await startBuild(g, delayed('OK', 5), log);
  assert.deepEqual(log, ['launch:OK']);
});
test('IV-11 useSim wires the guard: every await of a host compile is guarded, Stop and unmount cancel, Stop is enabled while building', () => {
  const u = readFileSync(new URL('../src/useSim.ts', import.meta.url), 'utf8');
  assert.match(u, /guarded\(guard, token, call<AvrBuild>/);
  assert.match(u, /guarded\(guard, token, call<WasmBuild>/);
  assert.match(u, /const stop = useCallback\(\(\) => \{\s*guard\.cancel\(\)/);
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /onClick=\{sim\.stop\} disabled=\{sim\.status === 'idle' && !sim\.building\}/);
  assert.match(app, /onOpened: \(n: string\) => \{ sim\.stop\(\);/);
});
