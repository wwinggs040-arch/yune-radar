/**
 * Прогноз руху повітряних цілей.
 *
 * Прогноз будується ВИКЛЮЧНО з наданих джерелом курсу (heading) та швидкості (speedKmh).
 * Це не спостережені дані: якщо курсу або швидкості немає, прогноз не будується.
 */
import { destinationPoint } from '../lib/geo.js';

export const FORECAST_MINUTES = [5, 10, 15];
export const DEFAULT_FORECAST_MINUTES = 10;
const MINUTES_SET = new Set(FORECAST_MINUTES);

/** Допустимі значення налаштування: 0 (вимкнено), 5, 10, 15 хвилин. */
export function normalizeForecastMinutes(value, fallback = DEFAULT_FORECAST_MINUTES) {
  if (value === 0 || value === '0' || value === false || value === 'off') return 0;
  const n = Number(value);
  if (MINUTES_SET.has(n)) return n;
  return fallback;
}

/** Повертає валідні курс/швидкість треку або null, якщо прогноз неможливий. */
export function forecastCapability(track) {
  if (!track || typeof track !== 'object') return null;
  const lat = Number(track.lat);
  const lon = Number(track.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const headingRaw = track.heading;
  if (headingRaw == null || headingRaw === '' || !Number.isFinite(Number(headingRaw))) return null;
  const speedKmh = Number(track.speedKmh);
  if (!Number.isFinite(speedKmh) || speedKmh <= 0) return null;
  return {
    lat,
    lon,
    heading: ((Number(headingRaw) % 360) + 360) % 360,
    speedKmh,
  };
}

export function canForecast(track) {
  return forecastCapability(track) !== null;
}

/**
 * Точки прогнозованої траєкторії на `minutes` хвилин уперед.
 *
 * @param {object} track нормалізований трек (або сирий об'єкт із lat/lon/heading/speedKmh)
 * @param {{ minutes?: number, stepMinutes?: number }} options
 * @returns {null | {
 *   minutes: number, heading: number, speedKmh: number,
 *   start: [number, number], end: [number, number], distanceKm: number,
 *   points: Array<{ lat: number, lon: number, minutes: number, distanceKm: number }>,
 *   approximate: boolean,
 * }}
 */
export function computeTrackForecast(track, { minutes = DEFAULT_FORECAST_MINUTES, stepMinutes = 1 } = {}) {
  const cap = forecastCapability(track);
  const duration = Number(minutes);
  if (!cap || !Number.isFinite(duration) || duration <= 0) return null;

  const stepRaw = Number(stepMinutes);
  const step = Number.isFinite(stepRaw) && stepRaw > 0 ? Math.min(duration, Math.max(0.1, stepRaw)) : 1;
  const totalKm = (cap.speedKmh * duration) / 60;
  const start = [cap.lat, cap.lon];
  const points = [{ lat: cap.lat, lon: cap.lon, minutes: 0, distanceKm: 0 }];

  for (let t = step; t < duration - 1e-9; t += step) {
    const [lat, lon] = destinationPoint(start, cap.heading, (cap.speedKmh * t) / 60);
    points.push({ lat, lon, minutes: t, distanceKm: totalKm * (t / duration) });
  }
  const [endLat, endLon] = destinationPoint(start, cap.heading, totalKm);
  points.push({ lat: endLat, lon: endLon, minutes: duration, distanceKm: totalKm });

  return {
    minutes: duration,
    heading: cap.heading,
    speedKmh: cap.speedKmh,
    start,
    end: [endLat, endLon],
    distanceKm: totalKm,
    points,
    approximate: Boolean(track.lowConfidence),
  };
}

/** Короткий підпис прогнозу для підказок і списку: «через 10 хв ≈ +27 км». */
export function formatForecastSummary(forecast) {
  if (!forecast) return '';
  const minutes = Math.round(forecast.minutes);
  const km = Math.round(forecast.distanceKm);
  return `через ${minutes} хв ≈ +${km} км`;
}
