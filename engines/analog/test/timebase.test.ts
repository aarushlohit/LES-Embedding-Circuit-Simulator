// T07 regression: SPICE output times must never collapse or be silently shifted at the 1 ns contract resolution (ADR 0008).
// Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runSpice, toSamples, ngspiceBinary } from '../index.ts';

const have = spawnSync(ngspiceBinary(), ['-v'], { encoding: 'utf8' }).status === 0;
const rc = (tau: number) => runSpice({ title: 'rc', analysis: { kind: 'tran', stepS: tau / 200, stopS: 5 * tau, maxStepS: tau / 1000, uic: true }, ics: { c: 0 }, probes: ['v(c)'],
  elements: [{ kind: 'V', name: 's', a: 'in', b: '0', dc: 5 }, { kind: 'R', name: '1', a: 'in', b: 'c', value: 1000 }, { kind: 'C', name: '1', a: 'c', b: '0', value: tau / 1000 }] });

test('tau = 1 ps: conversion is refused with a resolution diagnostic instead of collapsing 5008 instants onto t = 0', { skip: !have && 'ngspice missing' }, () => {
  assert.throws(() => toSamples(rc(1e-12), 'r'), /finer than the 1 ns|1 ns resolution/);
});

test('tau = 1 µs: 12 colliding instants and 0.5 ns shifts are refused, not rounded', { skip: !have && 'ngspice missing' }, () => {
  assert.throws(() => toSamples(rc(1e-6), 'r'), /1 ns/);
});

test('tau = 1 ms: representable run converts with strictly increasing exact timestamps', { skip: !have && 'ngspice missing' }, () => {
  const r = rc(1e-3); const s = toSamples(r, 'r').filter((x) => x.channelId.startsWith('spice.v'));
  assert.equal(s.length, r.rows.length);
  for (let i = 1; i < s.length; i++) assert.ok(BigInt(s[i].timeNs) > BigInt(s[i - 1].timeNs), `t[${i}]`);
});
