import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FORECAST_MINUTES,
  canForecast,
  computeTrackForecast,
  forecastCapability,
  formatForecastSummary,
  normalizeForecastMinutes,
} from '../src/core/forecast.js';

test('normalizeForecastMinutes: 0/off, 5/10/15 і некоректні значення', () => {
  assert.equal(DEFAULT_FORECAST_MINUTES, 10);
  for (const off of [0, '0', false, 'off']) assert.equal(normalizeForecastMinutes(off), 0);
  assert.equal(normalizeForecastMinutes(5), 5);
  assert.equal(normalizeForecastMinutes('10'), 10);
  assert.equal(normalizeForecastMinutes(15), 15);
  assert.equal(normalizeForecastMinutes(7), DEFAULT_FORECAST_MINUTES);
  assert.equal(normalizeForecastMinutes(null, 5), 5);
  assert.equal(normalizeForecastMinutes(undefined, 15), 15);
});

test('forecastCapability: прогноз лише за наявності курсу й швидкості', () => {
  assert.equal(forecastCapability(null), null);
  assert.equal(forecastCapability({ lat: 50, lon: 30, heading: null, speedKmh: 120 }), null);
  assert.equal(forecastCapability({ lat: 50, lon: 30, heading: 90, speedKmh: null }), null);
  assert.equal(forecastCapability({ lat: 50, lon: 30, heading: 90, speedKmh: 0 }), null);
  assert.equal(forecastCapability({ lat: NaN, lon: 30, heading: 90, speedKmh: 120 }), null);
  assert.equal(canForecast({ heading: 90 }), false);
  const cap = forecastCapability({ lat: 50, lon: 30, heading: -90, speedKmh: 120 });
  assert.deepEqual(cap, { lat: 50, lon: 30, heading: 270, speedKmh: 120 });
  assert.equal(canForecast({ heading: 90, speedKmh: 120 }), false); // без координат
});

test('computeTrackForecast: пунктир на 10 хв за курсом і швидкістю', () => {
  const track = { lat: 50, lon: 30, heading: 90, speedKmh: 120, lowConfidence: false };
  const f = computeTrackForecast(track, { minutes: 10, stepMinutes: 5 });
  assert.ok(f);
  assert.equal(f.minutes, 10);
  assert.equal(f.heading, 90);
  assert.equal(f.speedKmh, 120);
  assert.ok(Math.abs(f.distanceKm - 20) < 1e-9);
  assert.equal(f.points.length, 3);
  assert.equal(f.points[0].minutes, 0);
  assert.equal(f.points[1].minutes, 5);
  assert.equal(f.points[2].minutes, 10);
  assert.deepEqual(f.start, [50, 30]);
  assert.ok(f.end[1] > 30.2, 'на схід довгота має зрости');
  assert.ok(Math.abs(f.end[0] - 50) < 0.01, 'на схід широта майже не змінюється');
  assert.equal(f.approximate, false);
  assert.equal(computeTrackForecast(track, { minutes: 0 }), null);
  assert.equal(computeTrackForecast({ lat: 50, lon: 30, heading: 90 }, { minutes: 10 }), null);
  assert.equal(computeTrackForecast({ lat: 50, lon: 30, heading: 90, speedKmh: 120, lowConfidence: true }, { minutes: 10 }).approximate, true);
});

test('formatForecastSummary: чесний підпис прогнозу', () => {
  const f = computeTrackForecast({ lat: 50, lon: 30, heading: 0, speedKmh: 90 }, { minutes: 10 });
  assert.equal(formatForecastSummary(f), 'через 10 хв ≈ +15 км');
  assert.equal(formatForecastSummary(null), '');
});
