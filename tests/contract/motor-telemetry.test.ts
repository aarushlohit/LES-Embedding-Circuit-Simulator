// Cross-language contract: the Rust motor engine's output must satisfy the TS protocol validator.
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { parseSampleLine, isGenuine } from '../../packages/protocol/index.ts';

const BIN = fileURLToPath(new URL('../../engines/motor/target/release/les-motor-run', import.meta.url)) + (process.platform === 'win32' ? '.exe' : '');
const skip = existsSync(BIN) ? false : 'build first: cargo build --release --manifest-path engines/motor/Cargo.toml';

test('motor JSONL is contract-valid, behavioral, estimated, monotonic per channel', { skip }, () => {
  const r = spawnSync(BIN, ['c1', '12', '191', '0.05', '1'], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  const lines = r.stdout.trim().split('\n');
  assert.ok(lines.length > 100);
  const last: Record<string, { seq: number; t: bigint }> = {};
  for (const l of lines) {
    const p = parseSampleLine(l); assert.ok(p.ok, l);
    const s = p.value;
    assert.equal(s.source, 'behavioral'); assert.equal(s.quality, 'estimated'); assert.ok(isGenuine(s));
    const prev = last[s.channelId];
    if (prev) { assert.equal(s.seq, prev.seq + 1); assert.ok(BigInt(s.timeNs) > prev.t); }
    last[s.channelId] = { seq: s.seq, t: BigInt(s.timeNs) };
  }
  assert.deepEqual(Object.keys(last).sort(), ['motor.current', 'motor.rpm', 'motor.torque']);
});
test('motor binary rejects bad usage and does not emit fake data', { skip }, () => {
  const r = spawnSync(BIN, ['only-one-arg'], { encoding: 'utf8' });
  assert.notEqual(r.status, 0); assert.equal(r.stdout, '');
});
