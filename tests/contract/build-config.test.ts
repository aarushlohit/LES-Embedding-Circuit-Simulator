// Release configuration of class activity: off by default, refused when unsafe. Created by AarushLohit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { telemetryConfig } from '../../tools/apply-build-config.mjs';
test('class activity is configured only by a complete, safe pair of values; the repository ships it off', () => {
  assert.equal(telemetryConfig({}), null); const k = 'k'.repeat(24);
  assert.deepEqual(telemetryConfig({ LES_TELEMETRY_URL: ' https://a.edu ', LES_TELEMETRY_KEY: k }), { url: 'https://a.edu', key: k });
  assert.deepEqual(telemetryConfig({ LES_TELEMETRY_FIREBASE: '1' }), { firebase: true }); assert.deepEqual(telemetryConfig({ LES_TELEMETRY_FIREBASE: '1', LES_TELEMETRY_URL: 'https://a.edu', LES_TELEMETRY_KEY: k }), { url: 'https://a.edu', key: k }, 'an own server wins');
  for (const bad of [{ LES_TELEMETRY_URL: 'http://a.edu', LES_TELEMETRY_KEY: k }, { LES_TELEMETRY_URL: 'https://a.edu', LES_TELEMETRY_KEY: 'short' }, { LES_TELEMETRY_URL: 'https://u:p@a.edu', LES_TELEMETRY_KEY: k }, { LES_TELEMETRY_KEY: k }]) assert.throws(() => telemetryConfig(bad));
  assert.deepEqual(JSON.parse(readFileSync('packaging/telemetry.json', 'utf8')), { url: '', key: '' });
});
