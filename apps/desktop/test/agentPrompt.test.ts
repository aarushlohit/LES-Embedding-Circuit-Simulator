// Help / external Agent Prompt (blueprint §16): content is generated from the real registry, contract and channels. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as H from '../src/help/agentPrompt.ts';
import { REGISTRY } from '../../../packages/circuit/registry.ts';
import { importWokwi, LIMITS } from '../../../packages/circuit/index.ts';
import { CONTRACT_REVISION, QUALITIES, validateSample } from '../../../packages/protocol/index.ts';
import { CHANNEL_LABELS } from '../src/sources/channels.ts';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
// The specification's prompt sentence (§16), word for word. It is a fixed requirement: change it here only if the specification changes.
const bpSentence = 'Generate a project for Lohit Embedded Studio, Created by AarushLohit, using only the supplied versioned schemas and supported registry. Include required files, relative paths, valid pins, firmware, graph channels and reproducible instructions. Do not invent support or include host scripts/executables. Request missing context and validate against supplied schemas.';

test('prompt contains the blueprint §16 sentence verbatim and the attribution', () => {
  assert.equal(H.BLUEPRINT_PROMPT, bpSentence);
  const p = H.buildAgentPrompt();
  assert.ok(p.includes(bpSentence), 'blueprint sentence must appear verbatim');
  assert.ok(p.startsWith(bpSentence), 'blueprint sentence comes first, context follows');
  assert.ok(p.includes('Lohit Embedded Studio') && p.includes('Created by AarushLohit'));
});

test('version string comes from apps/desktop/package.json', () => {
  const c = H.buildAgentContext();
  assert.equal(c.appVersion, pkg.version);
  assert.ok(H.buildAgentPrompt().includes(pkg.version));
  assert.equal(H.contextFileName(), `les-agent-context-${pkg.version}.json`);
});

test('context lists exactly the registry parts and their pins (no more, no fewer)', () => {
  const c = H.buildAgentContext();
  assert.deepEqual(c.registry.map((r) => r.type).sort(), Object.keys(REGISTRY).sort());
  for (const r of c.registry) {
    const def = REGISTRY[r.type];
    assert.equal(r.modelId, def.modelId); assert.equal(r.fidelity, def.fidelity);
    assert.deepEqual(Object.fromEntries(r.pins.map((p) => [p.name, p.type])), def.pins);
    assert.deepEqual(r.attrs, def.attrs);
  }
  const p = H.buildAgentPrompt();
  for (const [type, def] of Object.entries(REGISTRY)) {
    const line = p.split('\n').find((l) => l.includes(`\`${type}\``));
    assert.ok(line, `prompt must list ${type}`);
    for (const pin of Object.keys(def.pins)) assert.ok(line.includes(`\`${pin}\``), `${type} line must list pin ${pin}`);
  }
  // nothing outside the registry is presented as a supported part
  const listed = [...p.matchAll(/`(wokwi-[a-z0-9-]+)`/g)].map((m) => m[1]);
  for (const t of listed) assert.ok(Object.hasOwn(REGISTRY, t), `prompt mentions unsupported part ${t}`);
});

test('every example diagram embedded in the context passes importWokwi without errors', () => {
  const c = H.buildAgentContext();
  assert.ok(c.examples.length >= 1);
  for (const ex of c.examples) {
    const r = importWokwi(JSON.stringify(ex.diagram));
    assert.ok(r.ok, `${ex.name}: ${JSON.stringify(r.diagnostics)}`);
    assert.deepEqual(r.diagnostics, [], `${ex.name} must import without warnings`);
  }
  // the exported context file round-trips and its examples still import
  const file = JSON.parse(H.buildContextFile());
  for (const ex of file.examples) assert.ok(importWokwi(JSON.stringify(ex.diagram)).ok);
});

test('diagram format limits, telemetry contract and graph channels come from the code', () => {
  const c = H.buildAgentContext();
  assert.deepEqual(c.diagramFormat.limits, LIMITS);
  assert.equal(c.telemetry.contractRevision, CONTRACT_REVISION);
  assert.deepEqual(c.telemetry.qualities, [...QUALITIES]);
  assert.ok(validateSample(c.telemetry.exampleSample).ok, 'example sample must satisfy the contract validator');
  assert.deepEqual(c.telemetry.sampleFields, Object.keys(c.telemetry.exampleSample));
  assert.deepEqual(c.graphChannels.fixed.map((x) => x.id).sort(), Object.keys(CHANNEL_LABELS).sort());
  const p = H.buildAgentPrompt();
  assert.ok(p.includes(`maxParts ${LIMITS.maxParts}`) && p.includes(`maxWires ${LIMITS.maxWires}`));
  for (const q of QUALITIES) assert.ok(p.includes(q));
});

test('capability limits are stated honestly; AutoFix help matches the implemented deterministic checker', () => {
  const p = H.buildAgentPrompt();
  assert.match(p, /compiled by the real avr-gcc/);
  assert.match(p, /never silently switches engine/);
  assert.match(H.AUTOFIX_HELP, /Check circuit/); assert.match(H.AUTOFIX_HELP, /no generative AI/); assert.match(H.AUTOFIX_HELP, /never changes your firmware/);
  assert.ok(!/api key|https?:\/\//i.test(p), 'prompt must not reference network services');
});
