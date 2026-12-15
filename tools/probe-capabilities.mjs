// Records what THIS machine can actually do. Writes docs/validation/capability-probe.json.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import os from 'node:os';
const t = (cmd, args = ['--version']) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return (r.error || r.status !== 0) ? { present: false } : { present: true, version: (r.stdout || r.stderr).split('\n')[0].trim().slice(0, 120) }; };
const tools = {
  'avr-gcc': t('avr-gcc'), 'avr-objcopy': t('avr-objcopy'), 'arduino-cli': t('arduino-cli', ['version']),
  'qemu-system-xtensa': t('qemu-system-xtensa'), 'qemu-system-arm': t('qemu-system-arm'),
  'arm-none-eabi-gcc': t('arm-none-eabi-gcc'), 'xtensa-esp32-elf-gcc': t('xtensa-esp32-elf-gcc'),
  ghdl: t('ghdl'), ngspice: t('ngspice'), 'cargo-tauri': t('cargo', ['tauri', '--version']), node: t('node'), cargo: t('cargo'), python3: t('python3'),
};
const p = (k) => tools[k].present;
const cap = (status, why) => ({ status, why });
const out = {
  generatedAt: new Date().toISOString(), host: { platform: os.platform(), arch: os.arch(), release: os.release() }, tools,
  capabilities: {
    'avr-firmware-emulation': p('avr-gcc') ? cap('available', 'avr-gcc + avr8js (npm) executed; see engines/avr tests') : cap('blocked', 'avr-gcc missing'),
    'esp32-firmware-emulation': cap('blocked', p('qemu-system-xtensa') && p('xtensa-esp32-elf-gcc') ? 'toolchain present but peripheral (ADC/PWM/timer) tests not yet written' : 'no Xtensa QEMU or ESP32 compiler on this host; irrigation uses explicitly BEHAVIORAL model'),
    'arm7-lpc2148': cap('blocked', p('arm-none-eabi-gcc') && p('qemu-system-arm') ? 'toolchain present; LPC2148 MMIO model not implemented' : 'no ARM toolchain/QEMU on this host; LPC2148 peripherals not verified anywhere'),
    'vhdl': p('ghdl') ? cap('available-untested', 'ghdl present, no testbench yet') : cap('blocked', 'ghdl missing'),
    'analog-spice': p('ngspice') ? cap('available-untested', 'ngspice present, no netlist tests yet') : cap('blocked', 'ngspice missing'),
    'tinyml': cap('not-investigated', 'Gate A item 6 deferred'),
    'desktop-packaging': p('cargo-tauri') ? cap('available-untested', 'tauri-cli present') : cap('blocked', 'tauri-cli not installed; only this Linux host available, no Windows/macOS runners'),
  },
};
writeFileSync(new URL('../docs/validation/capability-probe.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
for (const [k, v] of Object.entries(out.capabilities)) console.log(k.padEnd(28), v.status.padEnd(18), v.why);
