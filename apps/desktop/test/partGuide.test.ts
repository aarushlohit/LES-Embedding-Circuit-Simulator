// Parts drawer: the list, the "how to use" text and the demo animation. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PARTS, GUIDE, demoState, dropAt } from '../src/partGuide.ts';
import { REGISTRY } from '../../../packages/circuit/registry.ts';

test('the drawer offers every registry part exactly once', () => {
  assert.deepEqual(PARTS.map((p) => p.type).sort(), Object.keys(REGISTRY).sort());
});

test('each guide explains the part and names only its real pins (all of them, except on boards)', () => {
  for (const { type } of PARTS) {
    const g = GUIDE[type]; assert.ok(g, type); assert.ok(g.what.length > 20 && g.steps.length >= 2 && g.tryIt.length > 10, type);
    const real = Object.keys(REGISTRY[type].pins), named = g.pins.flatMap(([names]) => names.split(' '));
    for (const n of named) assert.ok(real.includes(n), `${type}: unknown pin ${n}`);
    if (!REGISTRY[type].board) assert.deepEqual([...named].sort(), [...real].sort(), type);
  }
});

test('demo animation changes over time for moving and lit parts', () => {
  const seen = (type: string) => new Set(Array.from({ length: 16 }, (_, t) => JSON.stringify(demoState(type, t)))).size;
  for (const t of ['wokwi-led', 'wokwi-rgb-led', 'wokwi-7segment', 'wokwi-lcd1602', 'wokwi-servo', 'wokwi-buzzer', 'wokwi-pushbutton', 'wokwi-potentiometer', 'les-counter4', 'les-vibration', 'wokwi-arduino-uno']) assert.ok(seen(t) > 1, t);
  assert.ok(demoState('les-dc-motor', 0).motor!.speed > 0, 'the motor spins');
});

test('a dropped part is centred on the pointer and snapped to the 10 px grid', () => {
  assert.deepEqual(dropAt(503, 407, 40, 56, 200, 220), [280, 160]);
});
