import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePlotLine, PlotLines } from '../plotter.ts';

test('plain numbers separated by comma, space and tab', () => { assert.deepEqual(parsePlotLine('1.5,2 -3\t4e2'), { labels: [null, null, null, null], values: [1.5, 2, -3, 400] }); });
test('labelled values (label:value and label=value), text-only tokens ignored', () => { assert.deepEqual(parsePlotLine('temp:23.5, hum=40 ok'), { labels: ['temp', 'hum'], values: [23.5, 40] }); });
test('lines without numbers are not plotted', () => { assert.equal(parsePlotLine('Hello world'), null); assert.equal(parsePlotLine(''), null); });
test('at most 8 series per line', () => { assert.equal(parsePlotLine('1 2 3 4 5 6 7 8 9 10')!.values.length, 8); });
test('incremental splitting keeps the unfinished line for the next call', () => { const p = new PlotLines(); assert.deepEqual(p.feed('1\n2\n3'), ['1', '2']); assert.deepEqual(p.feed('4\r\n5'), ['34']); assert.deepEqual(p.feed('\n'), ['5']); });
