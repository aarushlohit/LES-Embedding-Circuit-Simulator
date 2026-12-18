// Experiment manifest schema for the 15 curriculum experiments (LES_MASTER_BLUEPRINT.md §7).
// Lohit Embedded Studio (LES) — Created by AarushLohit.
// A manifest describes an experiment; it never makes it runnable. Availability must match
// docs/validation/capability-matrix.md and is checked by test/manifests.test.ts.

export type Availability = 'runs-in-app' | 'engine-verified-not-in-app' | 'model-only' | 'unavailable';

/** Higher = stronger claim. Used to stop a manifest claiming more than its engine. */
export const AVAILABILITY_RANK: Record<Availability, number> = {
  unavailable: 0, 'model-only': 1, 'engine-verified-not-in-app': 2, 'runs-in-app': 3,
};

export type Engine =
  | 'les-simulator' | 'motor-model' | 'esp32-qemu' | 'arm-unicorn-qemu' | 'lpc2148-mmio-model' | 'ghdl' | 'dsp-host' | 'tflite-host';

/** Strongest availability each engine has actually earned (capability matrix, 2026-12-16). */
export const ENGINE_CEILING: Record<Engine, Availability> = {
  'les-simulator': 'runs-in-app',                    // circuit simulator: behavior simulated per execution mode (see ModeClaim)
  'motor-model': 'model-only',                       // numerical model; RPM is a model output, never a measurement
  'esp32-qemu': 'unavailable',                       // boot/UART/timers only; GPIO, LEDC and ADC are not emulated
  'arm-unicorn-qemu': 'runs-in-app',                 // bundled fixtures via allow-listed arm_run (Exp 7/8); Exp 9 not wired
  'lpc2148-mmio-model': 'runs-in-app',               // Exp 11 fixture via arm_run
  ghdl: 'runs-in-app',
  'dsp-host': 'runs-in-app',                         // Exp 13/15 on seeded synthetic input
  'tflite-host': 'engine-verified-not-in-app',       // host tf.lite, not TFLite Micro
};

export const AVAILABILITY_LABEL: Record<Availability, string> = {
  'runs-in-app': 'Runs', 'engine-verified-not-in-app': 'Tested engine', 'model-only': 'Model', unavailable: 'Not available',
};

export interface ParameterBound { name: string; unit: string; min: number; max: number }
export interface Evidence { testFile: string; mentions: string }
/** Availability per execution mode: a card never claims one mode's evidence for another (IV-07). */
export interface ModeClaim { mode: string; label: string; availability: Availability; source: 'firmware' | 'hdl' | 'behavioral' | 'replay' | 'mock'; note: string }
export interface ReviewerSignOff { reviewer: string; date: string }

export interface ExperimentManifest {
  id: number;
  title: string;
  manualPages: { from: number; to: number };
  board: string;
  engine: Engine;
  availability: Availability;
  availabilityReason: string;
  /** Desktop Simulate-tab entry id, or null when the experiment is not in the app. */
  appEntry: string | null;
  channels: string[];
  parameterBounds: ParameterBound[];
  expectedAssertions: string[];
  knownLimitations: string[];
  evidence: Evidence[];
  modes: ModeClaim[];
  /** null: no faculty review has been performed. */
  reviewerSignOff: ReviewerSignOff | null;
}

export type ValidationResult = { ok: true; manifest: ExperimentManifest } | { ok: false; errors: string[] };

const KEYS = ['id', 'title', 'manualPages', 'board', 'engine', 'availability', 'availabilityReason', 'appEntry', 'channels',
  'parameterBounds', 'expectedAssertions', 'knownLimitations', 'evidence', 'modes', 'reviewerSignOff'] as const;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const isStrList = (v: unknown) => Array.isArray(v) && v.every(isStr);

export function validateManifest(v: unknown): ValidationResult {
  const errors: string[] = [];
  if (!isObj(v)) return { ok: false, errors: ['manifest must be an object'] };
  for (const k of Object.keys(v)) if (!(KEYS as readonly string[]).includes(k)) errors.push(`unknown field "${k}"`);
  for (const k of KEYS) if (!(k in v)) errors.push(`missing field "${k}"`);

  if (!(Number.isInteger(v.id) && (v.id as number) >= 1 && (v.id as number) <= 15)) errors.push('id must be an integer 1–15');
  if (!isStr(v.title)) errors.push('title must be a non-empty string');
  const p = v.manualPages;
  if (!(isObj(p) && Number.isInteger(p.from) && Number.isInteger(p.to) && (p.from as number) >= 1 && (p.to as number) >= (p.from as number)))
    errors.push('manualPages must be {from, to} with 1 ≤ from ≤ to');
  if (!isStr(v.board)) errors.push('board must be a non-empty string');
  if (!(typeof v.engine === 'string' && v.engine in ENGINE_CEILING)) errors.push(`engine must be one of ${Object.keys(ENGINE_CEILING).join(', ')}`);
  if (!(typeof v.availability === 'string' && v.availability in AVAILABILITY_RANK)) errors.push(`availability must be one of ${Object.keys(AVAILABILITY_RANK).join(', ')}`);
  if (!isStr(v.availabilityReason)) errors.push('availabilityReason must be a plain-language sentence');
  if (!(v.appEntry === null || isStr(v.appEntry))) errors.push('appEntry must be a string or null');
  if (!isStrList(v.channels)) errors.push('channels must be a list of strings');
  if (!(Array.isArray(v.parameterBounds) && v.parameterBounds.every((b) => isObj(b) && isStr(b.name) && typeof b.unit === 'string'
    && Number.isFinite(b.min) && Number.isFinite(b.max) && (b.min as number) <= (b.max as number))))
    errors.push('parameterBounds must be [{name, unit, min, max}] with finite min ≤ max');
  if (!(isStrList(v.expectedAssertions) && (v.expectedAssertions as string[]).length > 0)) errors.push('expectedAssertions must be a non-empty list of strings');
  if (!isStrList(v.knownLimitations)) errors.push('knownLimitations must be a list of strings');
  if (!(Array.isArray(v.evidence) && v.evidence.every((e) => isObj(e) && isStr(e.testFile) && isStr(e.mentions))))
    errors.push('evidence must be [{testFile, mentions}]');
  if (!(Array.isArray(v.modes) && v.modes.length > 0 && v.modes.every((m) => isObj(m) && isStr(m.mode) && isStr(m.label) && isStr(m.note) && typeof m.availability === 'string' && m.availability in AVAILABILITY_RANK
    && ['firmware', 'hdl', 'behavioral', 'replay', 'mock'].includes(m.source as string))))
    errors.push('modes must be a non-empty list of {mode, label, availability, source, note}');
  if (!(v.reviewerSignOff === null || (isObj(v.reviewerSignOff) && isStr(v.reviewerSignOff.reviewer) && isStr(v.reviewerSignOff.date))))
    errors.push('reviewerSignOff must be null or {reviewer, date}');
  if (errors.length === 0 && typeof v.engine === 'string' && typeof v.availability === 'string'
    && AVAILABILITY_RANK[v.availability as Availability] > AVAILABILITY_RANK[ENGINE_CEILING[v.engine as Engine]])
    errors.push(`availability ${v.availability} exceeds what engine ${v.engine} has shown`);

  return errors.length ? { ok: false, errors } : { ok: true, manifest: v as unknown as ExperimentManifest };
}
