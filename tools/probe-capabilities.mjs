// Records what THIS machine can actually do. Writes docs/validation/capability-probe.json.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import os from 'node:os';
const t = (cmd, args = ['--version']) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return (r.error || r.status !== 0) ? { present: false } : { present: true, version: (r.stdout || r.stderr).split('\n')[0].trim().slice(0, 120) }; };
const tools = {
  'avr-gcc': t('avr-gcc'), 'avr-objcopy': t('avr-objcopy'), 'arduino-cli': t('arduino-cli', ['version']),
  'qemu-system-xtensa': t('qemu-system-xtensa'), 'qemu-system-arm': t('qemu-system-arm'),
  'arm-none-eabi-gcc': t('arm-none-eabi-gcc'), 'xtensa-esp32-elf-gcc': t('xtensa-esp32-elf-gcc'),
  ghdl: t('ghdl'), 'arduino-cli-esp32': t('arduino-cli', ['core', 'list']), unicorn: t(process.env.LES_EMU_PY ?? 'python3', ['-c', 'import unicorn;print("unicorn",unicorn.__version__)']), tensorflow: t(process.env.LES_PY ?? 'python3', ['-c', 'import os;os.environ["TF_CPP_MIN_LOG_LEVEL"]="3";import tensorflow as tf;print("tensorflow",tf.__version__)']), ngspice: t('ngspice'), 'cargo-tauri': t('cargo', ['tauri', '--version']), node: t('node'), cargo: t('cargo'), python3: t('python3'),
};
const p = (k) => tools[k].present;
const cap = (status, why) => ({ status, why });
const out = {
  generatedAt: new Date().toISOString(), host: { platform: os.platform(), arch: os.arch(), release: os.release() }, tools,
  capabilities: {
    'avr-firmware-emulation': p('avr-gcc') ? cap('available', 'avr-gcc + avr8js (npm) executed; see engines/avr tests') : cap('blocked', 'avr-gcc missing'),
    'esp32-firmware-emulation': p('qemu-system-xtensa') && p('arduino-cli') ? cap('partial', 'boot/UART/timers verified; GPIO, LEDC, ADC unsupported in Espressif QEMU (engines/esp32 tests)') : cap('blocked', 'Espressif QEMU or arduino-cli missing'),
    'arm-instruction': p('arm-none-eabi-gcc') && p('unicorn') ? cap('available', 'Unicorn ARM926 + QEMU cross-check; NOT ARM7TDMI (engines/arm tests)') : cap('blocked', 'ARM toolchain or unicorn missing'),
    'lpc2148-gpio': p('unicorn') ? cap('behavioral-model', 'LES MMIO model, unverified against datasheet') : cap('blocked', 'unicorn missing'),
    'vhdl': p('ghdl') ? cap('available', 'GHDL testbenches + VCD telemetry (engines/vhdl tests)') : cap('blocked', 'ghdl missing'),
    'analog-spice': p('ngspice') ? cap('available', 'ngspice DC/RC/diode/BJT reference tests (engines/analog)') : cap('blocked', 'ngspice missing'),
    'tinyml': p('tensorflow') ? cap('host-only', 'INT8 conversion + host TFLite interpreter; TFLite Micro not built') : cap('blocked', 'tensorflow missing'),
    'desktop-packaging': p('cargo-tauri') ? cap('linux-x64-only', 'tauri-cli present; Windows/macOS untested') : cap('blocked', 'tauri-cli not installed; only this Linux host available, no Windows/macOS runners'),
  },
};
writeFileSync(new URL('../docs/validation/capability-probe.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
for (const [k, v] of Object.entries(out.capabilities)) console.log(k.padEnd(28), v.status.padEnd(18), v.why);
