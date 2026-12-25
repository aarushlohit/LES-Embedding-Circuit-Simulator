// Runs every practicum in the real app, as a student does: unlock it with its code, press Start (or Run), read the result on the screen. Created by AarushLohit.
// The sketches must be compiled by the real compiler: a run by the built-in interpreter fails the check.
// usage: node tests/e2e/practicums.e2e.mjs     (needs the app from build-e2e-app.mjs and the engines)
import assert from 'node:assert/strict';
import { createHarness, loadTestCodes, sleep } from './harness.mjs';

const CODES = loadTestCodes(); const h = await createHarness(); const { js, until, click, setInput, check } = h;
const SERIAL = `return [...document.querySelectorAll('pre.serial-mon')].map(p=>p.textContent).join('\\n')`;
const SECTION = `[...document.querySelectorAll('.section')].find(s=>[...s.querySelectorAll('button')].some(b=>/^Run( testbench)?$/.test(b.textContent.trim())))`;
const home = async () => { await js(`[...document.querySelectorAll('.topbar button')].find(b=>b.textContent.trim()==='Home')?.click()`); await until('home', `return !!document.querySelector('.greeting')`); };
/** Open a practicum from its Home card, unlocking it when it is still locked. */
const open = async (chip) => {
  await home(); const n = parseInt(chip, 10);
  assert.ok(await js(`const c=[...document.querySelectorAll('.wokwi-chip')].find(x=>x.textContent.replace('🔒','').trim()==='EXP '+arguments[0]); const b=c?.closest('button'); if(!b||b.disabled) return false; b.click(); return true`, chip), `EXP ${chip} is missing or disabled`);
  const G = `[aria-label="Unlock practicum ${n}"]`; await until('gate or workspace', `return !!document.querySelector('${G}') || !!document.querySelector('.wokwi-split')`);
  if (await js(`return !!document.querySelector('${G}')`)) { await setInput(`${G} input[aria-label="Practicum code"]`, CODES[n].B); await until('Unlock enabled', `return [...document.querySelectorAll('${G} button')].some(b=>b.textContent.trim()==='Unlock'&&!b.disabled)`); assert.ok(await click('Unlock', `document.querySelector('${G}')`)); }
  await until(`practicum ${chip} opens`, `return !document.querySelector('${G}') && !!document.querySelector('.wokwi-split')`);
};
const sketch = (chip, title, want, after) => check(`practicum ${chip}: ${title}`, async () => {
  await open(chip); assert.ok(await click('▶ Start'), 'Start button'); const t0 = Date.now();
  await js(`[...document.querySelectorAll('.subtab')].find(b=>b.textContent.trim()==='Simulator')?.click()`);
  const first = await until('serial output', SERIAL, (t) => want.test(t), 60_000); const ms = Date.now() - t0;
  assert.match(await js('return document.body.textContent'), /Execution: WebAssembly/, 'must run what the real compiler built, not the interpreter'); if (after) await after();
  await h.shot(`practicum-${chip}`); await click('Stop'); return `${want.exec(first)[0]} (${ms} ms to first output)`;
});
const engine = (chip, title, wants, before) => check(`practicum ${chip}: ${title}`, async () => {
  await open(chip); await before?.(); await until('Run button', `return !!${SECTION}`); assert.ok(await js(`const b=[...${SECTION}.querySelectorAll('button')].find(x=>/^Run( testbench)?$/.test(x.textContent.trim())); if(b.disabled) return false; b.click(); return true`), 'Run is disabled');
  const t = await until('result', `return document.querySelector('.wokwi-split').textContent`, (x) => wants.every((w) => w.test(x)), 60_000); await h.shot(`practicum-${chip}`); return wants.map((w) => w.exec(t)[0]).join(', ');
});

try {
  await h.waitDriver(); await check('session starts and a guest signs in', async () => {
    await h.open(); await until('welcome', `return !!document.querySelector('main.welcome h1')`); await setInput('main.welcome input', 'Asha'); assert.ok(await click('Continue as guest (offline)'));
    await until('class question', `return !!document.querySelector('#class-title')`); assert.ok(await click('Batch 2')); assert.ok(await click('Continue')); await until('home', `return !!document.querySelector('.greeting')`);
  });
  await sketch('1', 'dry soil runs the pump', /ADC: 35\d\d \| Pump PWM: 20\d/);
  await sketch('2', 'background task prints', /\[SOFT RT\] Background telemetry logged\./);
  await sketch('3', 'energy meter counts', /Load: 2\.\d\d kW \| Cumulative: 0\.\d+ kWh/);
  await sketch('4', 'temperature node reports 4 °C', /"temp_c":(3\.9|4\.0)\d,"alert":false/);
  await sketch('4b', 'both I2C sensors answer', /BMP280: 24\.\d+ C .*SHT31: 24\.\d+ C/);
  await sketch('5', 'the UNO acknowledges over I2C', /Enter zone bitmask/, async () => { await setInput('input[aria-label="Serial input"]', '3'); assert.ok(await click('Send')); await until('acknowledge', SERIAL, (t) => /Sent 0x03 to Slave 0x08 -> ACK Status: 0/.test(t), 20_000); });
  await sketch('6', 'telemetry reaches the simulated broker', /\{"bat_adc":\d+,"uptime_s":\d+\}/);
  await engine('7', 'MUL, MLA, SUBS', [/R4\s*0x0000004c/i, /R5\s*0x00000000/i, /Z=1/]);
  await engine('8', 'load and store', [/R0\s*0x0002000c/i, /R6\s*0x00020000/i]);
  await engine('9', 'SWI exception on QEMU', [/R2\s*0x40000193/i, /R3\s*0x40000110/i, /R6\s*0x00000042/i]);
  await engine('10', 'traffic light testbench', [/lights\[2:0\]\s*\d\.000 code · min 1\.000 · max 4\.000/, /clk\s*\d\.000 bit · min 0\.000 · max 1\.000/]);
  await engine('11', 'LPC2148 switches and LEDs', [/LED outputs P0\.8/, /●/, /Flags:/]);
  await sketch('12', 'counter is read by the ESP32', /FPGA Hardware Count: [1-9]\d* \| Overflow Flag: 0/);
  await engine('12', 'VHDL counter testbench', [/q\S*\s*\d+\.000 code · min 0\.000 · max 15\.00/], () => h.setSelect('select[aria-label="Choose an experiment"]', 'counter'));
  await sketch('13', 'RMS of the vibration window', /Dynamic RMS Feature: 0\.2\d+/);
  await sketch('14', 'quantized inference', /Quantized Input: \[72, -53\] \| Output Score: 110/);
  await sketch('15', 'the alarm latches', /Alarm: 1/);
  await check('no uncaught JavaScript errors', async () => { await sleep(300); const e = (await js('return window.__lesE2eErrors ?? []')).filter((x) => !/ResizeObserver/.test(x)); assert.deepEqual(e, []); });
} catch { /* recorded by check(); a failure stops the suite */ } finally { await h.finish('practicum'); }
