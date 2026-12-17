// Help content and the external Agent Prompt (blueprint §16). Pure module: everything here is GENERATED from the
// installed registry, the telemetry contract, the graph channel table and the diagram importer limits. No network,
// no embedded AI. Created by AarushLohit.
import pkg from '../../package.json' with { type: 'json' };
import { REGISTRY, type PinType } from '../../../../packages/circuit/registry.ts';
import { LIMITS } from '../../../../packages/circuit/index.ts';
import { CONTRACT_REVISION, PROTOCOL_VERSION, QUALITIES, MODES, CLOCKS, type Sample } from '../../../../packages/protocol/index.ts';
import { CHANNEL_LABELS } from '../sources/channels.ts';

export const PRODUCT_NAME = 'Lohit Embedded Studio';
export const CREDIT = 'Created by AarushLohit';
export const APP_VERSION: string = (pkg as { version: string }).version;

/** Blueprint §16 prompt sentence, verbatim. A test compares it with LES_MASTER_BLUEPRINT.md. */
export const BLUEPRINT_PROMPT = 'Generate a project for Lohit Embedded Studio, Created by AarushLohit, using only the supplied versioned schemas and supported registry. Include required files, relative paths, valid pins, firmware, graph channels and reproducible instructions. Do not invent support or include host scripts/executables. Request missing context and validate against supplied schemas.';

/** Capability limits of this build, stated plainly (they mirror the Graph Studio notes). */
export const CAPABILITY_LIMITS: string[] = [
  'Arduino UNO sketches are compiled by the real avr-gcc (needs arduino-cli with the arduino:avr core on this computer) and the firmware runs on an ATmega328P emulator. Not emulated: watchdog timer, I2C slave mode, SPI devices.',
  'ESP32 sketches are compiled by a real C++ compiler (clang) against the LES Arduino-ESP32 compatibility layer and run as WebAssembly. This is not ESP32 machine code. FreeRTOS tasks, Bluetooth, web servers and LiquidCrystal_I2C are unsupported (compile error); Wi-Fi and MQTT are simulated; timing is modelled, not cycle-accurate.',
  'The built-in interpreter supports only a subset of C++ and is used only when you select it, or when the compiler toolchain is not installed. A failed compile is an error: LES never silently switches engine.',
  'The compilers are not bundled with the app yet: install them (see docs/validation/wasm-api.md). Libraries are limited to an approved list that is installed once and then works offline.',
  'The DC motor (motor.*) is a labelled numerical model driven by manual inputs, not by firmware.',
  'VHDL (GHDL), RC transient (ngspice) and ARM (Unicorn/QEMU) runs use bundled designs only and require those external tools on the machine.',
  'No hardware flashing. Nothing is uploaded; LES has no embedded AI and makes no API calls.',
];

export const AUTOFIX_HELP = 'On the "Check circuit" tab, press "Check circuit". LES checks the wiring with fixed electrical rules and Ohm\'s law (no generative AI) and lists problems in plain words. Only clear-cut problems (LED reversed, LED without a resistor, LED resistor too small) get a "Fix" button; you see a preview and must confirm, and one fix is one undo step. It never changes your firmware, and it does not guess when the intent is unclear.';

/** project.json as the Projects tab writes it today (schemaVersion 1). Shared with App so docs and behaviour cannot drift. */
export function projectManifest(name: string, createdWith = `${PRODUCT_NAME} ${APP_VERSION}`) {
  return { schemaVersion: 1, name, createdWith, credit: CREDIT, files: { diagram: 'diagram.json' }, engine: 'avr', board: 'arduino-uno' };
}

/** Example diagrams. Each one is verified by test to pass importWokwi with no diagnostics. */
export const EXAMPLES: { name: string; description: string; diagram: Record<string, unknown> }[] = [
  { name: 'uno-led-d13', description: 'Arduino Uno pin 13 → 220 Ω resistor → red LED → GND (the Circuit tab default).',
    diagram: { version: 1, author: 'AarushLohit', parts: [
      { type: 'wokwi-arduino-uno', id: 'uno', top: 0, left: 0, attrs: {} },
      { type: 'wokwi-led', id: 'led1', top: -80, left: 250, attrs: { color: 'red' } },
      { type: 'wokwi-resistor', id: 'r1', top: -30, left: 180, attrs: { value: '220' } }],
    connections: [['uno:13', 'r1:1', 'green', []], ['r1:2', 'led1:A', 'green', []], ['led1:C', 'uno:GND.1', 'black', []]] } },
  { name: 'uno-led-a0', description: 'Two parts wired with a routed wire; shows rotate and route tokens.',
    diagram: { version: 1, author: 'AarushLohit', parts: [
      { type: 'wokwi-arduino-uno', id: 'uno', top: 0, left: 0, attrs: {} },
      { type: 'wokwi-resistor', id: 'r1', top: -40, left: 120, rotate: 90, attrs: { value: '1000' } },
      { type: 'wokwi-led', id: 'led1', top: -90, left: 200, attrs: { color: 'green' } }],
    connections: [['uno:A0', 'r1:1', 'orange', ['v-20', 'h40']], ['r1:2', 'led1:A', 'green', []], ['led1:C', 'uno:GND.2', 'black', ['*']]] } },
];

const EXAMPLE_SAMPLE: Sample = { runId: 'avr-example-1', channelId: 'gpio.D13', seq: 0, timeNs: '0', clock: 'simulation', value: 0, unit: 'V', quality: 'valid', source: 'firmware' };

export type AgentContext = ReturnType<typeof buildAgentContext>;

export function buildAgentContext() {
  return {
    kind: 'les-agent-context', contextSchemaVersion: 1,
    product: PRODUCT_NAME, credit: CREDIT, appVersion: APP_VERSION,
    prompt: BLUEPRINT_PROMPT,
    registry: Object.entries(REGISTRY).map(([type, d]) => ({
      type, modelId: d.modelId, fidelity: d.fidelity,
      pins: Object.entries(d.pins).map(([name, t]) => ({ name, type: t as PinType })), attrs: { ...d.attrs } })),
    diagramFormat: {
      name: 'diagram.json — Wokwi-style version 1 subset (LES importer; not verified against Wokwi)',
      rules: [
        'Root object with "version": 1, optional "author" string, "parts" array and "connections" array. Other top-level keys are preserved but ignored.',
        'part: { "type": <registry type>, "id": [A-Za-z0-9_-]{1,64} unique, "top": number, "left": number, "rotate"?: degrees, "attrs"?: object }. Other part keys are dropped with a warning.',
        'attrs values are strings or numbers; names must match the registry attrs for that type (unknown attrs warn and are ignored).',
        'connection: [ "partId:pin", "partId:pin", colour?, route? ]. Pins must exist in the registry for that part. A wire may not join a pin to itself.',
        'colour: CSS colour keyword or #hex. route: array of "v<number>", "h<number>" or "*".',
        'Strict JSON: no duplicate keys, no __proto__/constructor/prototype keys, finite numbers only.',
      ],
      limits: { ...LIMITS },
    },
    projectFormat: {
      files: { 'project.json': projectManifest('example-project'), 'diagram.json': '<diagram in the format above>' },
      notes: 'Projects are stored as project.json + diagram.json (+ tuning.json). A project can be exported/opened as a .lesproj ZIP (Projects tab); on import, firmware/, assets/, results/ and README.md are validated but not stored yet, and other blueprint §16 files (simulation.json, instruments.json, environment.json, libraries.json, history/) are refused. Firmware is never compiled or executed.',
    },
    telemetry: {
      protocolVersion: PROTOCOL_VERSION, contractRevision: CONTRACT_REVISION,
      sampleFields: Object.keys(EXAMPLE_SAMPLE), optionalFields: ['raw'],
      qualities: [...QUALITIES], sources: [...MODES], clocks: [...CLOCKS], exampleSample: EXAMPLE_SAMPLE,
    },
    graphChannels: {
      fixed: Object.entries(CHANNEL_LABELS).map(([id, label]) => ({ id, label })),
      families: [
        { pattern: 'spice.<vector>', origin: 'ngspice RC transient (e.g. spice.v_c, spice.i_Vs)' },
        { pattern: 'hdl.<scope>.<signal>', origin: 'GHDL VCD of a bundled testbench' },
      ],
    },
    capabilityLimits: [...CAPABILITY_LIMITS],
    examples: EXAMPLES.map((e) => ({ ...e })),
  };
}

const pinList = (pins: { name: string; type: string }[]) => pins.map((p) => `\`${p.name}\` (${p.type})`).join(', ');

/** The copyable prompt: blueprint sentence first, then the generated context. */
export function buildAgentPrompt(ctx: AgentContext = buildAgentContext()): string {
  const L = ctx.diagramFormat.limits;
  return [
    ctx.prompt, '',
    `--- Context: ${ctx.product} ${ctx.appVersion} (${ctx.credit}) ---`, '',
    '## Supported parts (registry — use no other types or pins)',
    ...ctx.registry.map((r) => `- \`${r.type}\` → ${r.modelId}, fidelity ${r.fidelity}; attrs: ${Object.keys(r.attrs).length ? Object.entries(r.attrs).map(([k, t]) => `${k} (${t})`).join(', ') : 'none'}; pins: ${pinList(r.pins)}`),
    '', `## ${ctx.diagramFormat.name}`, ...ctx.diagramFormat.rules.map((r) => `- ${r}`),
    `- Limits: ${Object.entries(L).map(([k, v]) => `${k} ${v}`).join(', ')}.`,
    '', '## Project files', ...Object.entries(ctx.projectFormat.files).map(([f, v]) => `- ${f}: ${typeof v === 'string' ? v : JSON.stringify(v)}`), `- ${ctx.projectFormat.notes}`,
    '', `## Telemetry contract v${ctx.telemetry.protocolVersion} (revision ${ctx.telemetry.contractRevision})`,
    `- Sample fields: ${ctx.telemetry.sampleFields.join(', ')}; optional: ${ctx.telemetry.optionalFields.join(', ')}.`,
    `- quality: ${ctx.telemetry.qualities.join(' | ')}; source: ${ctx.telemetry.sources.join(' | ')}; clock: ${ctx.telemetry.clocks.join(' | ')}.`,
    '', '## Graph channels',
    ...ctx.graphChannels.fixed.map((c) => `- ${c.id} — ${c.label}`),
    ...ctx.graphChannels.families.map((f) => `- ${f.pattern} — ${f.origin}`),
    '', '## Capability limits of this build', ...ctx.capabilityLimits.map((l) => `- ${l}`),
    '', '## Example diagram.json (validated by the LES importer)',
    ...ctx.examples.flatMap((e) => [`### ${e.name}: ${e.description}`, JSON.stringify(e.diagram, null, 2)]),
  ].join('\n');
}

export const contextFileName = () => `les-agent-context-${APP_VERSION}.json`;
export const buildContextFile = (ctx: AgentContext = buildAgentContext()) => JSON.stringify(ctx, null, 2);
