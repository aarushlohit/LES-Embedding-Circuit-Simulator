// Contract tests for the 15 curriculum experiment manifests (LES_MASTER_BLUEPRINT.md §7, §11 Gate C).
// Availability must never claim more than the engine has actually been shown to do (docs/validation/capability-matrix.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateManifest, AVAILABILITY_RANK, ENGINE_CEILING, type ExperimentManifest } from '../index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const dir = join(here, '..', 'manifests');
const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
const raw = files.map((f) => ({ f, json: JSON.parse(readFileSync(join(dir, f), 'utf8')) as unknown }));
const manifests = raw.map((r) => r.json as ExperimentManifest);

test('there are exactly 15 manifests, exp01.json … exp15.json', () => {
  assert.deepEqual(files, Array.from({ length: 15 }, (_, i) => `exp${String(i + 1).padStart(2, '0')}.json`));
});

test('every manifest validates and its id matches its file name', () => {
  for (const { f, json } of raw) {
    const r = validateManifest(json);
    assert.ok(r.ok, `${f}: ${r.ok ? '' : r.errors.join('; ')}`);
    assert.equal((json as ExperimentManifest).id, Number(f.slice(3, 5)), f);
  }
});

test('ids 1–15 are unique', () => {
  assert.deepEqual(manifests.map((m) => m.id).sort((a, b) => a - b), Array.from({ length: 15 }, (_, i) => i + 1));
});

test('validator rejects bad input instead of accepting it', () => {
  const good = manifests[0];
  assert.equal(validateManifest(null).ok, false);
  assert.equal(validateManifest({ ...good, id: 16 }).ok, false);
  assert.equal(validateManifest({ ...good, availability: 'works' }).ok, false);
  assert.equal(validateManifest({ ...good, availabilityReason: '' }).ok, false);
  assert.equal(validateManifest({ ...good, manualPages: { from: 5, to: 2 } }).ok, false);
  assert.equal(validateManifest({ ...good, parameterBounds: [{ name: 'x', unit: '', min: 2, max: 1 }] }).ok, false);
  assert.equal(validateManifest({ ...good, extra: 1 }).ok, false);
  const { reviewerSignOff: _drop, ...noSignOff } = good; assert.equal(validateManifest(noSignOff).ok, false);
});

test('runs-in-app and engine-verified claims cite at least one test file; every cited file exists and mentions what it proves', () => {
  for (const m of manifests) {
    const claims = m.availability === 'runs-in-app' || m.availability === 'engine-verified-not-in-app';
    if (claims) assert.ok(m.evidence.length > 0, `Exp ${m.id} claims ${m.availability} without evidence`);
    for (const e of m.evidence) {
      const p = join(root, e.testFile);
      assert.ok(existsSync(p), `Exp ${m.id}: ${e.testFile} does not exist`);
      assert.ok(readFileSync(p, 'utf8').includes(e.mentions), `Exp ${m.id}: ${e.testFile} does not contain "${e.mentions}"`);
    }
  }
});

test('no manifest claims more than its engine', () => {
  for (const m of manifests) {
    const ceiling = ENGINE_CEILING[m.engine];
    assert.ok(AVAILABILITY_RANK[m.availability] <= AVAILABILITY_RANK[ceiling], `Exp ${m.id}: ${m.availability} exceeds ${m.engine} ceiling ${ceiling}`);
  }
});

test('in-app claims match the Simulate tab: runs-in-app/model-only ⇔ listed in App.tsx', () => {
  const app = readFileSync(join(root, 'apps/desktop/src/App.tsx'), 'utf8');
  for (const m of manifests) {
    const labs = readFileSync(join(root, 'apps/desktop/src/labs.ts'), 'utf8');
    const listed = [...app.matchAll(/sub: 'Exp ([\d/]+) ·/g)].some((x) => x[1].split('/').map(Number).includes(m.id)) || new RegExp(`\\{ n: ${m.id}, name:`).test(labs);
    const inApp = m.availability === 'runs-in-app' || m.availability === 'model-only';
    assert.equal(listed, inApp, `Exp ${m.id}: availability ${m.availability} but listed in app = ${listed}`);
    assert.equal(m.appEntry !== null, inApp, `Exp ${m.id}: appEntry must be set exactly when it is in the app`);
    if (m.appEntry) assert.ok(app.includes(`id: '${m.appEntry}'`) || readFileSync(join(root, 'apps/desktop/src/labs.ts'), 'utf8').includes(`id: '${m.appEntry}'`), `Exp ${m.id}: appEntry ${m.appEntry} not in App.tsx or labs.ts`);
  }
});

test('the pinned truth from the capability matrix', () => {
  const a = Object.fromEntries(manifests.map((m) => [m.id, m.availability]));
  assert.deepEqual(a, {
    // IV-07: Exp 2-6 now run as simulator labs (labs.ts); Exp 9 has an ARM-card entry. Per-mode claims are in `modes`.
    1: 'model-only', 2: 'runs-in-app', 3: 'runs-in-app', 4: 'runs-in-app', 5: 'runs-in-app', 6: 'runs-in-app',
    7: 'runs-in-app', 8: 'runs-in-app', 9: 'runs-in-app',
    10: 'runs-in-app', 11: 'runs-in-app', 12: 'runs-in-app',
    13: 'runs-in-app', 14: 'runs-in-app', 15: 'runs-in-app',
  });
});

test('no faculty review has been done: every reviewerSignOff is null', () => {
  for (const m of manifests) assert.equal(m.reviewerSignOff, null, `Exp ${m.id}`);
});

test('IV-07 per-mode claims: a mode never claims more than its source supports, and a modeled mode is never labelled firmware', () => {
  for (const m of manifests) {
    assert.ok(m.modes.length > 0, `Exp ${m.id}: no modes`);
    for (const k of m.modes) {
      if (k.source === 'firmware') assert.ok(/firmware|avr|arm|c-deploy|tflm/.test(k.mode), `Exp ${m.id}: ${k.mode} labelled firmware`);
      if (['interpreter', 'wasm', 'modeled-mqtt', 'desktop-card', 'model', 'dsp-host'].includes(k.mode)) assert.notEqual(k.source, 'firmware', `Exp ${m.id}: ${k.mode} is not firmware execution`);
    }
    assert.ok(AVAILABILITY_RANK[m.availability] >= Math.min(...m.modes.map((k) => AVAILABILITY_RANK[k.availability])), `Exp ${m.id}`);
  }
  const by = (id: number, mode: string) => manifests.find((m) => m.id === id)!.modes.find((k) => k.mode === mode);
  assert.equal(by(14, 'desktop-card')!.source, 'behavioral', 'Exp 14 desktop card is the heuristic');
  assert.equal(by(14, 'c-deploy')!.availability, 'engine-verified-not-in-app', 'validated C deploy route stays distinct');
  assert.equal(by(14, 'tflm')!.availability, 'unavailable', 'TFLite Micro stays deferred');
  assert.equal(by(12, 'cosim')!.source, 'hdl'); assert.equal(by(6, 'modeled-mqtt')!.source, 'behavioral');
});
test('IV-07 no manifest is faculty-approved: variants and modeled modes still need review', () => { for (const m of manifests) assert.equal(m.reviewerSignOff, null); });
