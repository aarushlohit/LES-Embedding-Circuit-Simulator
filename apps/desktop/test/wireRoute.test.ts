// Wires keep the path the user dragged: route tokens (Wokwi h<n>/v<n>) recorded from the drag and drawn orthogonally. Created by AarushLohit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeFromDrag, routePoints, polylinePath } from '../src/wireRoute.ts';

type P = [number, number];
const line = (a: P, b: P, n = 20): P[] => Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);

test('a straight drag records no route (keeps the normal wire)', () => {
  assert.deepEqual(routeFromDrag(line([0, 0], [300, 40])), []);
});

test('a snake drag keeps its bends: right, down, back left', () => {
  const pts = [...line([0, 0], [200, 0]), ...line([200, 0], [200, 120]), ...line([200, 120], [20, 120])];
  const route = routeFromDrag(pts);
  assert.deepEqual(route, ['h200', 'v120']);
  const poly = routePoints([0, 0], route, [20, 120])!;
  assert.deepEqual(poly, [[0, 0], [200, 0], [200, 120], [20, 120]]);
});

test('route tokens are valid Wokwi tokens and never exceed 64, even for a noisy long drag', () => {
  const pts: P[] = []; for (let i = 0; i < 600; i++) pts.push([i * 3 + ((i * 7) % 13), Math.sin(i / 9) * 90 + ((i * 11) % 9)]);
  const route = routeFromDrag(pts);
  assert.ok(route.length <= 64);
  for (const t of route) assert.match(t, /^[vh]-?\d{1,6}$/);
});

test('routePoints finishes at the end pin with an orthogonal elbow and rejects "*" routes', () => {
  const poly = routePoints([0, 0], ['h50'], [80, 60])!;
  assert.deepEqual(poly[poly.length - 1], [80, 60]);
  for (let i = 1; i < poly.length; i++) assert.ok(poly[i][0] === poly[i - 1][0] || poly[i][1] === poly[i - 1][1]);
  assert.equal(routePoints([0, 0], ['*'], [10, 10]), null);
  assert.equal(routePoints([0, 0], ['h10', 'x5'], [10, 10]), null);
});

test('polylinePath draws every point with rounded corners', () => {
  const d = polylinePath([[0, 0], [100, 0], [100, 100]]);
  assert.match(d, /^M0 0 /); assert.ok(d.includes('Q100 0')); assert.ok(d.endsWith('100 100'));
});
