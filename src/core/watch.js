/**
 * Гнучкі сповіщення за обраною зоною: область, район або радіус навколо місця.
 *
 * Наближення цілей визначається лише за живими координатами джерела та прогнозом
 * руху за курсом/швидкістю (computeTrackForecast). Якщо курсу чи швидкості немає,
 * перевіряється лише поточна позиція цілі.
 */
import { geoBounds, geoContains } from 'd3-geo';
import { DEFAULT_FORECAST_MINUTES, computeTrackForecast, forecastCapability } from './forecast.js';
import { haversineKm } from '../lib/geo.js';

export const WATCH_STORAGE_KEY = 'yune-radar:watch:v1';
export const WATCH_MODES = ['off', 'oblast', 'raion', 'radius'];
export const WATCH_RADII = [25, 50, 100, 150, 200];
export const WATCH_HORIZONS = [5, 10, 15];

export const DEFAULT_WATCH_PREFS = {
  mode: 'off',
  oblast: '',
  raionKey: '',
  centerName: 'Київ',
  centerLat: 50.4501,
  centerLon: 30.5234,
  radiusKm: 100,
  alerts: true,
  approaches: true,
  yellow: false,
  horizonMin: DEFAULT_FORECAST_MINUTES,
};

function validLat(value) {
  return Number.isFinite(value) && value > 40 && value < 57;
}

function validLon(value) {
  return Number.isFinite(value) && value > 18 && value < 46;
}

export function normalizeWatchPrefs(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const mode = WATCH_MODES.includes(src.mode) ? src.mode : 'off';
  const radius = Number(src.radiusKm);
  const horizon = Number(src.horizonMin);
  const lat = Number(src.centerLat);
  const lon = Number(src.centerLon);
  const centerName = typeof src.centerName === 'string' && src.centerName.trim() ? src.centerName.trim().slice(0, 80) : DEFAULT_WATCH_PREFS.centerName;
  return {
    mode,
    oblast: typeof src.oblast === 'string' ? src.oblast.trim() : '',
    raionKey: typeof src.raionKey === 'string' ? src.raionKey.trim() : '',
    centerName,
    centerLat: validLat(lat) ? lat : DEFAULT_WATCH_PREFS.centerLat,
    centerLon: validLon(lon) ? lon : DEFAULT_WATCH_PREFS.centerLon,
    radiusKm: WATCH_RADII.includes(radius)
      ? radius
      : Number.isFinite(radius) && radius > 0
        ? Math.min(500, Math.max(5, Math.round(radius)))
        : DEFAULT_WATCH_PREFS.radiusKm,
    alerts: src.alerts !== false,
    approaches: src.approaches !== false,
    yellow: src.yellow === true,
    horizonMin: WATCH_HORIZONS.includes(horizon) ? horizon : DEFAULT_WATCH_PREFS.horizonMin,
  };
}

export function loadWatchPrefs(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(WATCH_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WATCH_PREFS };
    return normalizeWatchPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_WATCH_PREFS };
  }
}

export function saveWatchPrefs(prefs, storage = globalThis.localStorage) {
  const normalized = normalizeWatchPrefs(prefs);
  try {
    storage?.setItem?.(WATCH_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    /* приватний режим або переповнене сховище — не критично */
  }
  return normalized;
}

/** Опис обраної зони для інтерфейсу та сповіщень. */
export function describeWatchArea(prefsInput) {
  const prefs = normalizeWatchPrefs(prefsInput);
  if (prefs.mode === 'oblast' && prefs.oblast) return prefs.oblast;
  if (prefs.mode === 'raion' && prefs.raionKey) return prefs.raionKey.split('|').join(', ');
  if (prefs.mode === 'radius') return `${prefs.radiusKm} км навколо: ${prefs.centerName}`;
  return '';
}

/**
 * Готує контекст зони з геометрії зон карти.
 * @param {Array} zonesFeature — features із zones.geojson
 * @param {object} prefsInput
 */
export function buildWatchContext(zonesFeature, prefsInput) {
  const prefs = normalizeWatchPrefs(prefsInput);
  const features = Array.isArray(zonesFeature) ? zonesFeature.filter((f) => f && f.properties && f.geometry) : [];
  const featureById = new Map(features.map((f) => [f.properties.id, f]));
  // Рамки зон для швидкого відсіювання точок перед дорогим geoContains.
  const bboxById = new Map();
  for (const feature of features) {
    try {
      bboxById.set(feature.properties.id, geoBounds(feature));
    } catch {
      /* пошкоджена геометрія — зона просто не братиме участі у відсіюванні */
    }
  }
  let selected = [];
  let center = null;

  if (prefs.mode === 'oblast' && prefs.oblast) {
    selected = features.filter((f) => f.properties.oblast === prefs.oblast);
  } else if (prefs.mode === 'raion' && prefs.raionKey) {
    selected = features.filter((f) => f.properties.key === prefs.raionKey);
  } else if (prefs.mode === 'radius') {
    center = [prefs.centerLat, prefs.centerLon];
  }

  const zoneIds = new Set(selected.map((f) => f.properties.id));
  const active = prefs.mode === 'radius' ? Boolean(center) : selected.length > 0;
  const label = active ? describeWatchArea(prefs) : '';

  return {
    prefs,
    mode: prefs.mode,
    active,
    zoneIds,
    features: selected,
    featureById,
    bboxById,
    center,
    radiusKm: prefs.radiusKm,
    label,
  };
}

function pointInBbox(lon, lat, bbox) {
  if (!Array.isArray(bbox) || bbox.length < 4) return true;
  const [[west, south], [east, north]] = bbox;
  return lon >= west - 0.001 && lon <= east + 0.001 && lat >= south - 0.001 && lat <= north + 0.001;
}

/** Чи належить точка [lat, lon] обраній зоні (для радіуса — чи в межах кола). */
export function matchPointToWatch(lat, lon, context) {
  if (!context?.active) return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (context.mode === 'radius') {
    return Boolean(context.center) && haversineKm(context.center, [lat, lon]) <= context.radiusKm;
  }
  const point = [lon, lat];
  return context.features.some((feature) => {
    if (!pointInBbox(lon, lat, context.bboxById?.get(feature.properties.id))) return false;
    try {
      return geoContains(feature, point);
    } catch {
      return false;
    }
  });
}

/** Чи стосується запис тривоги обраній зоні. */
export function matchAlertEntry(entry, context, zonePropsById = null) {
  if (!context?.active || !entry) return false;
  const zoneIds = Array.isArray(entry.zoneIds) ? entry.zoneIds : [];
  if (context.mode !== 'radius') {
    return zoneIds.some((id) => context.zoneIds.has(id));
  }
  if (!context.center) return false;
  const [lat, lon] = context.center;
  for (const id of zoneIds) {
    const feature = context.featureById.get(id);
    if (!feature) continue;
    const center = feature.properties?.center;
    if (Array.isArray(center) && center.length >= 2) {
      // Невеликий допуск: тривога оголошена на весь район, навіть якщо його центр трохи далі.
      if (haversineKm(context.center, [Number(center[0]), Number(center[1])]) <= context.radiusKm + 15) return true;
    }
    if (!pointInBbox(lon, lat, context.bboxById?.get(id))) continue;
    try {
      if (geoContains(feature, [lon, lat])) return true;
    } catch {
      /* ignore */
    }
  }
  // Якщо індексу зон немає, але запис прямо вказує назву/область — не вгадуємо.
  void zonePropsById;
  return false;
}

/**
 * Знаходить цілі, що вже в обраній зоні або за прогнозом курсу/швидкості потраплять туди
 * протягом horizonMin хвилин.
 */
export function findApproachingTracks(tracks, context, { horizonMin = context?.prefs?.horizonMin || DEFAULT_FORECAST_MINUTES } = {}) {
  if (!context?.active) return [];
  const horizon = Math.max(1, Math.min(30, Number(horizonMin) || DEFAULT_FORECAST_MINUTES));
  const results = [];
  for (const track of Array.isArray(tracks) ? tracks : []) {
    if (!track || !Number.isFinite(Number(track.lat)) || !Number.isFinite(Number(track.lon))) continue;
    const lat = Number(track.lat);
    const lon = Number(track.lon);
    const insideNow = matchPointToWatch(lat, lon, context);
    let etaMin = insideNow ? 0 : null;
    let forecast = null;
    if (!insideNow && forecastCapability(track)) {
      // Крок 0,5 хв, щоб не пропустити швидку ціль (балістику) на малому радіусі.
      forecast = computeTrackForecast(track, { minutes: horizon, stepMinutes: 0.5 });
      if (forecast) {
        for (const point of forecast.points) {
          if (point.minutes <= 0) continue;
          if (matchPointToWatch(point.lat, point.lon, context)) {
            etaMin = point.minutes;
            break;
          }
        }
      }
    }
    if (etaMin != null) {
      results.push({ track, etaMin, insideNow, forecast });
    }
  }
  results.sort((a, b) => a.etaMin - b.etaMin || (b.track.count || 1) - (a.track.count || 1));
  return results;
}

/**
 * Відстежує нові події для сповіщень і не дає спамити однаковими повідомленнями.
 * Перше завантаження тривог лише запам'ятовується (без сповіщень), а цілі
 * перевіряються одразу — якщо ціль уже в зоні або наближається, користувач дізнається.
 */
export class WatchMonitor {
  constructor() {
    this.seenAlerts = new Set();
    this.alertsInitialized = false;
    this.trackState = new Map();
    this.lastApproaching = [];
    this.alertCooldownMs = 30 * 60 * 1000;
  }

  reset() {
    this.seenAlerts.clear();
    this.alertsInitialized = false;
    this.trackState.clear();
    this.lastApproaching = [];
  }

  evaluateAlerts(entries, context, { zonePropsById = null } = {}) {
    if (!context?.active || !context.prefs.alerts) {
      this.seenAlerts.clear();
      this.alertsInitialized = false;
      return [];
    }
    const levels = context.prefs.yellow ? new Set(['red', 'yellow']) : new Set(['red']);
    const activeKeys = new Set();
    const events = [];
    for (const entry of Array.isArray(entries) ? entries : []) {
      if (!entry || !levels.has(entry.level)) continue;
      if (!matchAlertEntry(entry, context, zonePropsById)) continue;
      const key = `${entry.id}:${entry.level}`;
      activeKeys.add(key);
      if (this.seenAlerts.has(key)) continue;
      this.seenAlerts.add(key);
      if (this.alertsInitialized) events.push({ kind: 'alert', entry });
    }
    for (const key of [...this.seenAlerts]) {
      if (!activeKeys.has(key)) this.seenAlerts.delete(key);
    }
    this.alertsInitialized = true;
    return events;
  }

  evaluateTracks(tracks, context, { now = Date.now(), horizonMin = context?.prefs?.horizonMin, silent = false } = {}) {
    if (!context?.active || !context.prefs.approaches) {
      this.trackState.clear();
      this.lastApproaching = [];
      return [];
    }
    const approaching = findApproachingTracks(tracks, context, { horizonMin });
    this.lastApproaching = approaching;
    const currentIds = new Set();
    const events = [];
    for (const item of approaching) {
      const id = item.track.id;
      currentIds.add(id);
      const prev = this.trackState.get(id);
      const firstEpisode = !prev;
      const justEntered = Boolean(prev && !prev.insideNow && item.insideNow);
      let notifiedAt = prev?.notifiedAt || 0;
      // silent — запам’ятати поточний стан без сповіщень (наприклад, після зміни зони в налаштуваннях).
      if (!silent && (firstEpisode || justEntered) && now - notifiedAt >= this.alertCooldownMs) {
        events.push({ kind: 'approach', ...item });
        notifiedAt = now;
      }
      this.trackState.set(id, { notifiedAt, insideNow: item.insideNow });
    }
    for (const id of [...this.trackState.keys()]) {
      if (!currentIds.has(id)) this.trackState.delete(id);
    }
    return events;
  }
}
