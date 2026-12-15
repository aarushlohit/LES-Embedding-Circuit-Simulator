// T06 regression tests: VCD → telemetry must preserve every IEEE 1164 state, never turn unknowns into valid numbers,
// interpret signedness only from explicit metadata, give unique stable channel ids, and reject malformed input.
// Pure-text fixtures (no GHDL needed) plus one real GHDL run. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseVcd, vcdToSamples } from '../vcd.ts';
import { validateSample } from '../../../packages/protocol/index.ts';

const hdr = (vars: string) => `$timescale 1 ns $end\n$scope module tb $end\n${vars}\n$upscope $end\n$enddefinitions $end\n`;
const conv = (text: string, opts?: unknown) => (vcdToSamples as (...a: unknown[]) => ReturnType<typeof vcdToSamples>)(parseVcd(text), 'r1', undefined, opts);
const brief = (ss: ReturnType<typeof vcdToSamples>) => ss.map((s) => [s.channelId.split('.').pop(), s.timeNs, s.quality, s.quality === 'missing' ? null : s.value, (s as { raw?: string }).raw]);

test('scalar std_logic U, X, Z, W, - are emitted as missing with the raw state; L/H as weak 0/1 with raw kept', () => {
  const ss = conv(hdr('$var wire 1 ! s $end') + '#0\nU!\n#1\nX!\n#2\nZ!\n#3\nW!\n#4\n-!\n#5\nL!\n#6\nH!\n#7\n0!\n#8\n1!\n');
  assert.deepEqual(brief(ss), [
    ['s', '0', 'missing', null, 'U'], ['s', '1', 'missing', null, 'X'], ['s', '2', 'missing', null, 'Z'], ['s', '3', 'missing', null, 'W'],
    ['s', '4', 'missing', null, '-'], ['s', '5', 'valid', 0, 'L'], ['s', '6', 'valid', 1, 'H'], ['s', '7', 'valid', 0, '0'], ['s', '8', 'valid', 1, '1']]);
  for (const s of ss) assert.equal(validateSample(s).ok, true);
});

test('vectors: any unknown bit → missing with full raw state; weak bits resolve; VCD left-extension rules', () => {
  const ss = conv(hdr('$var reg 4 # v [3:0] $end') + '#0\nbUUUU #\n#1\nb10U1 #\n#2\nbH0L1 #\n#3\nb1 #\n#4\nbz #\n');
  assert.deepEqual(brief(ss), [['v', '0', 'missing', null, 'UUUU'], ['v', '1', 'missing', null, '10U1'], ['v', '2', 'valid', 9, 'H0L1'],
    ['v', '3', 'valid', 1, '0001'], ['v', '4', 'missing', null, 'zzzz']]);
});

test('signedness comes only from explicit metadata or the VCD integer type; default is unsigned code', () => {
  const text = hdr('$var reg 4 $ n [3:0] $end\n$var integer 32 % i $end') + '#0\nb1110 $\nb11111111111111111111111111111101 %\n';
  const plain = conv(text);
  assert.deepEqual(plain.map((s) => [s.channelId.split('.').pop(), s.value, s.unit]), [['n', 14, 'code'], ['i', -3, 'signed']]);
  const meta = conv(text, { signed: ['tb.n'] });
  assert.deepEqual(meta.map((s) => [s.channelId.split('.').pop(), s.value, s.unit]), [['n', -2, 'signed'], ['i', -3, 'signed']]);
});

test('channel ids are unique and stable even when long hierarchical names share a 64-char prefix', () => {
  const long = 'a_very_long_hierarchy_level_name_that_keeps_going_and_going';
  const text = `$timescale 1 ns $end\n$scope module tb $end\n$scope module ${long} $end\n$var wire 1 ! sig_alpha $end\n$var wire 1 " sig_bravo $end\n$upscope $end\n$upscope $end\n$enddefinitions $end\n#0\n1!\n0"\n`;
  const a = conv(text), b = conv(text);
  assert.equal(new Set(a.map((s) => s.channelId)).size, 2, JSON.stringify(a.map((s) => s.channelId)));
  assert.deepEqual(a.map((s) => s.channelId), b.map((s) => s.channelId));
  for (const s of a) assert.equal(validateSample(s).ok, true);
});

test('malformed or unsupported input is rejected with a diagnostic, never skipped', () => {
  const bad: [string, string][] = [
    ['undeclared id', hdr('$var wire 1 ! s $end') + '#0\n1?\n'],
    ['unterminated declaration', '$timescale 1 ns $end\n$scope module tb $end\n$var wire 1 ! s\n'],
    ['invalid value character', hdr('$var wire 1 ! s $end') + '#0\n2!\n'],
    ['vector wider than declared', hdr('$var reg 2 # v [1:0] $end') + '#0\nb101 #\n'],
    ['real-valued variable', hdr('$var real 64 # r $end') + '#0\nr1.5 #\n'],
    ['time goes backwards', hdr('$var wire 1 ! s $end') + '#5\n1!\n#3\n0!\n'],
    ['change before $enddefinitions', '$timescale 1 ns $end\n$scope module tb $end\n$var wire 1 ! s $end\n#0\n1!\n'],
    ['unknown token', hdr('$var wire 1 ! s $end') + '#0\n1!\n@@@\n'],
  ];
  for (const [what, text] of bad) assert.throws(() => conv(text), (e: Error) => e instanceof Error && e.message.length > 5, what);
});

const ghdl = spawnSync('ghdl', ['--version'], { encoding: 'utf8' });
test('real GHDL 5 fixture: std_logic U/H/L, signed and integer survive conversion', { skip: ghdl.status !== 0 && 'ghdl not on PATH' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'les-vcd-'));
  copyFileSync(new URL('../../../docs/review/repro/vcd_std_logic_probe.vhd', import.meta.url), join(dir, 'u.vhd'));
  for (const a of [['-a', '--std=08', 'u.vhd'], ['-e', '--std=08', 'u_tb'], ['-r', '--std=08', 'u_tb', '--vcd=u.vcd', '--stop-time=5ns']])
    assert.equal(spawnSync('ghdl', a, { cwd: dir }).status, 0, a.join(' '));
  const ss = conv(readFileSync(join(dir, 'u.vcd'), 'utf8'), { signed: ['u_tb.n'] });
  const at = (name: string) => brief(ss.filter((s) => s.channelId.endsWith(`.${name}`)));
  assert.deepEqual(at('s'), [['s', '0', 'missing', null, 'U'], ['s', '3', 'valid', 1, '1'], ['s', '5', 'valid', 0, '0']]);
  assert.deepEqual(at('w'), [['w', '0', 'valid', 1, 'H'], ['w', '3', 'valid', 0, 'L']]);
  assert.deepEqual(at('n').map((r) => r[3]), [-2]);
  assert.deepEqual(at('i').map((r) => r[3]), [-3]);
});
