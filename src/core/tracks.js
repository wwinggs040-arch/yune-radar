import { TARGET_TYPES, TARGET_TYPE_ORDER, normalizeThreatType, targetTypeMeta } from '../data/meta.js';
import { clamp, isPlausiblePoint, normalizeBearing } from '../lib/geo.js';
import { toFiniteNumber, toTimestamp } from '../lib/format.js';

function parseTrajectory(rawTrajectory) {
  if (!Array.isArray(rawTrajectory)) return [];
  const points = [];
  for (const point of rawTrajectory) {
    if (!Array.isArray(point) || point.length < 2) continue;
    const lat = Number(point[0]);
    const lon = Number(point[1]);
    if (!isPlausiblePoint(lat, lon)) continue;
    const prev = points[points.length - 1];
    if (prev && Math.abs(prev[0] - lat) < 1e-5 && Math.abs(prev[1] - lon) < 1e-5) continue;
    points.push([lat, lon]);
    if (points.length >= 32) break;
  }
  return points;
}

function regionToLabel(region) {
  const value = String(region ?? '').trim();
  if (!value) return '';
  if (/область|крим|севастополь/i.test(value)) return value;
  return `${value} обл.`;
}

/** Нормалізує один трек із /api/tracks. Нічого не додає й не вигадує: лише перевіряє та форматує. */
export function normalizeTrack(raw, index = 0, now = Date.now()) {
  if (!raw || typeof raw !== 'object') return null;
  const lat = Number(raw.lat);
  const lon = Number(raw.lng ?? raw.lon);
  if (!isPlausiblePoint(lat, lon)) return null;

  const type = normalizeThreatType(raw.threatType ?? raw.type);
  const meta = targetTypeMeta(type);
  const trajectory = parseTrajectory(raw.trajectory);
  const courseRaw = raw.courseBearing ?? raw.heading ?? raw.course;
  const heading = normalizeBearing(courseRaw);
  const speedValue = toFiniteNumber(raw.speedKmh ?? raw.speed, null);
  const speedKmh = speedValue != null && speedValue > 0 ? speedValue : null;
  const count = clamp(Math.round(toFiniteNumber(raw.count, 1) ?? 1), 1, 999);
  const displayClass = raw.displayClass === 'region_signal' ? 'region_signal' : 'corroborated_point';
  const trackState = raw.trackState === 'extrapolated' ? 'extrapolated' : 'observed';
  const confidence = toFiniteNumber(raw.confidence, null);
  const uncertaintyKm = Math.max(0, toFiniteNumber(raw.uncertaintyKm, 0) ?? 0);
  const lowConfidence = displayClass === 'region_signal' || (confidence != null && confidence < 0.5);
  const opacity = clamp(toFiniteNumber(raw.opacity, 1) ?? 1, 0.35, 1);
  const sources = Array.isArray(raw.sources)
    ? [...new Set(raw.sources.filter((source) => typeof source === 'string' && source.trim()).map((source) => source.trim()))]
    : [];

  return {
    id: String(raw.id ?? `track-${index}`),
    type,
    typeLabel: meta.label,
    color: meta.color,
    lat,
    lon,
    place: String(raw.place ?? '').trim() || 'Місце невідоме',
    region: String(raw.region ?? '').trim(),
    regionLabel: regionToLabel(raw.region),
    placeApprox: Boolean(raw.placeApprox),
    inbound: typeof raw.inbound === 'boolean' ? raw.inbound : null,
    count,
    heading,
    directional: heading != null,
    speedKmh,
    uncertaintyKm,
    displayClass,
    trackState,
    confidence,
    lowConfidence,
    opacity,
    sources,
    jet: Boolean(raw.jet),
    firstSeenAt: toTimestamp(raw.firstSeenAt, null),
    lastSeenAt: toTimestamp(raw.lastSeenAt, null),
    updatedAt: toTimestamp(raw.updatedAt, toTimestamp(raw.lastSeenAt, now)) || now,
    trajectory,
  };
}

function summarizeTracks(tracks) {
  const byType = {};
  for (const type of TARGET_TYPE_ORDER) {
    byType[type] = { groups: 0, units: 0 };
  }
  let totalUnits = 0;
  for (const track of tracks) {
    const bucket = byType[track.type] || (byType[track.type] = { groups: 0, units: 0 });
    bucket.groups += 1;
    bucket.units += track.count;
    totalUnits += track.count;
  }
  return { groups: tracks.length, totalUnits, byType };
}

/**
 * Нормалізує відповідь /api/tracks.
 * Повертає треки, статистику та час оновлення; кидає помилку, якщо структура некоректна.
 */
export function normalizeTracksPayload(payload, now = Date.now()) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.tracks)) {
    throw new Error('Некоректна відповідь джерела цілей');
  }
  const tracks = payload.tracks
    .map((raw, index) => normalizeTrack(raw, index, now))
    .filter(Boolean);
  const stats = summarizeTracks(tracks);
  const proxy = payload._proxy && typeof payload._proxy === 'object' ? payload._proxy : {};

  return {
    ok: true,
    tracks,
    launchers: Array.isArray(payload.launchers) ? payload.launchers : [],
    stats,
    updatedAt: toTimestamp(payload.updatedAt, toTimestamp(proxy.fetchedAt, now)) || now,
    fetchedAt: toTimestamp(proxy.fetchedAt, now) || now,
    receivedAt: now,
    stale: Boolean(proxy.stale),
    proxyError: proxy.error || null,
  };
}

export function createEmptyTracksSnapshot() {
  const byType = {};
  for (const type of TARGET_TYPE_ORDER) byType[type] = { groups: 0, units: 0 };
  return {
    ok: false,
    tracks: [],
    launchers: [],
    stats: { groups: 0, totalUnits: 0, byType },
    updatedAt: null,
    fetchedAt: null,
    receivedAt: null,
    stale: false,
    proxyError: null,
    loading: true,
    error: null,
    hasData: false,
  };
}

/** Сортування для списку цілей: у порядку типів RadarUA (шахеди → балістика → крилаті → КАБ → FPV → розвідники → невідомі), далі за кількістю та свіжістю. */
export function sortTracksForList(tracks) {
  return [...tracks].sort((a, b) => {
    const orderDiff = (TARGET_TYPES[a.type]?.order ?? 99) - (TARGET_TYPES[b.type]?.order ?? 99);
    if (orderDiff) return orderDiff;
    const unitDiff = b.count - a.count;
    if (unitDiff) return unitDiff;
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });
}

export { TARGET_TYPE_ORDER };
