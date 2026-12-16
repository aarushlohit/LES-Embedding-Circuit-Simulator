// Tool INVENTORY of this machine, kept separate from VERIFIED capabilities (T18). Created by AarushLohit.
// - inventory: which tools are on PATH and their parsed version. Presence proves nothing about correctness.
// - verified:  derived ONLY from docs/validation/test-results.json written by `npm run test:release`; a capability is
//              "verified" only if every test that covers it ran and passed in that recorded run.
// Writes docs/validation/capability-probe.json.
import { spawnSync } from 'node:child_process';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import os from 'node:os';

const run = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return r.error || r.status !== 0 ? null : `${r.stdout ?? ''}\n${r.stderr ?? ''}`; };
/** Present + version parsed with a tool-specific pattern; `version: null` (not a guessed first line) when it does not match. */
const tool = (cmd, args, re) => { const out = run(cmd, args); if (out === null) return { present: false }; const m = re.exec(out); return { present: true, version: m ? m[1] : null }; };
const PY = process.env.LES_PY ?? 'python3', EMU = process.env.LES_EMU_PY ?? 'python3';
const inventory = {
  'avr-gcc': tool('avr-gcc', ['--version'], /avr-gcc[^\n]*?(\d+\.\d+\.\d+)/),
  'arduino-cli': tool('arduino-cli', ['version'], /Version:\s*([\w.+-]+)/),
  'arduino esp32 core': tool('arduino-cli', ['core', 'list'], /^esp32:esp32\s+(\S+)/m),
  'qemu-system-xtensa': tool(process.env.LES_QEMU_XTENSA ?? 'qemu-system-xtensa', ['--version'], /version\s+([\w.+-]+)/),
  'qemu-system-arm': tool('qemu-system-arm', ['--version'], /version\s+([\w.+-]+)/),
  'arm-none-eabi-gcc': tool(process.env.LES_ARM_GCC ?? 'arm-none-eabi-gcc', ['--version'], /\)\s+(\d+\.\d+\.\d+)/),
  ghdl: tool('ghdl', ['--version'], /GHDL\s+(\d+\.\d+\.\d+)/),
  ngspice: tool('ngspice', ['--version'], /ngspice-(\d+(?:\.\d+)*)/),
  unicorn: tool(EMU, ['-c', 'import unicorn;print("unicorn",unicorn.__version__)'], /unicorn\s+(\S+)/),
  tensorflow: tool(PY, ['-c', 'import os;os.environ["TF_CPP_MIN_LOG_LEVEL"]="3";import tensorflow as tf;print("tensorflow",tf.__version__)'], /tensorflow\s+(\S+)/),
  'cargo-tauri': tool('cargo', ['tauri', '--version'], /tauri-cli\s+(\S+)/),
  node: tool('node', ['--version'], /v(\d+\.\d+\.\d+)/), cargo: tool('cargo', ['--version'], /cargo\s+(\S+)/), python3: tool('python3', ['--version'], /Python\s+(\S+)/),
};

// capability -> test files that must ALL have run and passed, plus the documented scope of what that proves
const CAPS = {
  'avr-firmware-emulation': { files: ['engines/avr/test/'], scope: 'avr8js executes the bundled avr-gcc blink; exact cycle timing; strict Intel HEX. Peripherals beyond Timer0/PORTB not covered.' },
  'esp32-firmware-emulation': { files: ['engines/esp32/test/'], scope: 'boot, UART, timers only; GPIO/LEDC/ADC are pinned as UNSUPPORTED. Determinism is not hardware accuracy.' },
  'arm-instruction (ARM926EJ-S, not ARM7TDMI)': { files: ['engines/arm/test/arm.test.ts'], scope: 'Unicorn + QEMU cross-check of fixtures; ARM7TDMI unaligned/exception semantics differ (pinned).' },
  'lpc2148-gpio-model': { files: ['engines/arm/test/lpc2148-model.test.ts'], scope: 'legacy GPIO P0/P1, PINSEL0/1, memory map per UM10139 Rev.4; fast GPIO, peripherals, MEMMAP remap NOT modelled.' },
  vhdl: { files: ['engines/vhdl/test/'], scope: 'GHDL testbenches + strict VCD (9-state) telemetry.' },
  'analog-spice': { files: ['engines/analog/test/'], scope: 'ngspice reference circuits; runs finer than 1 ns are refused (contract 1.1).' },
  'tinyml (host TFLite, not TFLM)': { files: ['tests/reference/tinyml.test.ts'], scope: 'INT8 conversion verified exactly against an independent fixed-point reference on reference kernels; synthetic data only.' },
  'circuit-import': { files: ['packages/circuit/test/'], scope: 'Wokwi v1 subset; LES registry pin names not verified against Wokwi.' },
  'telemetry-contract': { files: ['packages/protocol/test/', 'apps/desktop/test/'], scope: 'contract 1.1 validation, graph data integrity.' },
};
const resultsPath = new URL('../docs/validation/test-results.json', import.meta.url);
const results = existsSync(resultsPath) ? JSON.parse(readFileSync(resultsPath, 'utf8')) : null;
import { evidenceKey, missingEvidence } from './test-evidence.mjs';
const key = evidenceKey();
const verified = {};
for (const [cap, c] of Object.entries(CAPS)) {
  const why = missingEvidence(results, key, c.files);
  if (why) { verified[cap] = { status: 'not verified', why }; continue; }
  const ts = results.tests.filter((t) => c.files.some((f) => t.file.startsWith(f)));
  const bad = ts.filter((t) => t.outcome !== 'passed');
  verified[cap] = !ts.length ? { status: 'not verified', why: 'no tests recorded for this capability' }
    : bad.length ? { status: 'not verified', why: `${bad.length}/${ts.length} tests did not pass: ${[...new Set(bad.map((b) => b.outcome))].join(', ')}` }
      : { status: 'verified (by implementer)', tests: ts.length, run: `${results.commit}${results.dirty ? ' (dirty tree)' : ''} at ${results.generatedAt}`, scope: c.scope };
}
const out = { generatedAt: new Date().toISOString(), host: { platform: os.platform(), arch: os.arch(), release: os.release() }, inventory, verified,
  note: 'inventory = tools present; verified = only what a recorded test run proved. Neither is independent verification. desktop packaging: Linux x64 debug build only; Windows/macOS untested.' };
writeFileSync(new URL('../docs/validation/capability-probe.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log('INVENTORY'); for (const [k, v] of Object.entries(inventory)) console.log(' ', k.padEnd(20), v.present ? `present ${v.version ?? '(version not parsed)'}` : 'absent');
console.log('VERIFIED (from test results)'); for (const [k, v] of Object.entries(verified)) console.log(' ', k.padEnd(42), v.status, v.why ?? `${v.tests} tests, ${v.run}`);
