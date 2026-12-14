import test from 'node:test';
import assert from 'node:assert/strict';
import { nextZoom, PRESETS, validZoom } from '../public/js/zoom.js';
import { platformSeries, visibleRange } from '../public/js/metrics.js';
import { sparkline } from '../public/js/charts.js';

test('Zoom wie in Sendma mit festen Grenzen und Rückweg zu 100 %', () => {
  assert.deepEqual(PRESETS, [80, 90, 100, 110, 120]);
  const steps = [70, 80, 85, 90, 95, 100, 105, 110, 120, 130, 150];
  steps.forEach((value, i) => {
    assert.equal(nextZoom(value, '+'), steps[i + 1] ?? 150);
    assert.equal(nextZoom(value, '-'), steps[i - 1] ?? 70);
    assert.equal(nextZoom(value, '0'), 100);
  });
});

test('Gespeicherte Prozentwerte prüfen', () => {
  assert.equal(validZoom('105'), 105);
  for (const value of ['abc', null, 0, '500', -1]) assert.equal(validZoom(value), 100);
});

test('Zuwachs berücksichtigt Nullwerte, Verluste und verschiedene Starttage', () => {
  const series = platformSeries([
    { platform: 'a', series: { followers: [null, 0, 3, 2] } },
    { platform: 'a', series: { followers: [null, null, 30, 25] } },
    { platform: 'b', series: { followers: [null, null, null, null] } },
  ], 'followers', 4);
  assert.deepEqual(series.get('a'), [null, 0, 3, -3]);
  assert.deepEqual(series.get('b'), [null, null, null, null]);
});

test('Zeitraum reicht vom ersten bis zum letzten Messpunkt aller sichtbaren Kanäle', () => {
  const labels = ['a', 'b', 'c', 'd', 'e'];
  const values = [null, 0, null, null, null];
  const range = visibleRange(labels, [{ values }, { values: [null, null, null, 4, null] }]);
  assert.deepEqual(range.labels, ['b', 'c', 'd']);
  assert.deepEqual(range.series[0].values, [0, null, null]);
  assert.deepEqual(visibleRange(labels, []), { labels: [], series: [] });
});

test('Reichweite wird summiert und fehlende Werte bleiben leer', () => {
  const series = platformSeries([
    { platform: 'a', series: { reach: [null, 0, 4] } },
    { platform: 'a', series: { reach: [null, null, 5] } },
  ], 'reach', 3);
  assert.deepEqual(series.get('a'), [null, 0, 9]);
});

test('Miniaturkurven nutzen bei wenigen Messungen die volle Breite', () => {
  assert.equal(sparkline([null, 0]), '');
  const svg = sparkline([null, null, 0, 2, null], { width: 100 });
  assert.match(svg, /M0,50 C/);
  assert.match(svg, /100\.0+,6\.0+/);
  assert.doesNotMatch(svg, /NaN|Infinity/);
});
