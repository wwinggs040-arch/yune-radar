import { geoContains } from 'd3-geo';
import {
  ALERT_LEVEL_META,
  ALERT_TYPE_LABELS,
  ALERT_TYPE_PRIORITY,
  CITIES,
} from '../data/meta.js';
import { toFiniteNumber, toTimestamp } from '../lib/format.js';

const LEVEL_RANK = { none: 0, yellow: 1, red: 2 };
const SCOPE_RANK = { oblast: 0, city: 1, raion: 2 };

/** Міста, яких немає в списку підписів, але які можуть з'явитися як "м. X" у даних. */
const EXTRA_CITY_HINTS = [
  { name: 'Нікополь', lat: 47.5667, lon: 34.4064 },
  { name: 'Павлоград', lat: 48.5204, lon: 35.8703 },
  { name: 'Славутич', lat: 51.5194, lon: 30.7361 },
  { name: 'Бровари', lat: 50.5111, lon: 30.7906 },
  { name: 'Буча', lat: 50.5435, lon: 30.2119 },
  { name: 'Ірпінь', lat: 50.5218, lon: 30.2506 },
  { name: 'Біла Церква', lat: 49.795, lon: 30.131 },
  { name: 'Камʼянське', lat: 48.511, lon: 34.602 },
  { name: 'Ковель', lat: 51.217, lon: 24.708 },
  { name: 'Ізмаїл', lat: 45.351, lon: 28.837 },
];

/** Нормалізація назв: нижній регістр, однакові апострофи, без зайвих пробілів. */
export function normalizeName(value = '') {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[’ʼ`´]/g, "'")
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeKey(value = '') {
  return normalizeName(value)
    .split('|')
    .map((part) => part.trim())
    .join('|');
}

function validLevel(level) {
  return level === 'red' || level === 'yellow' ? level : null;
}

function scopedKey(canonical, level) {
  return `${canonical}:${level}`;
}

/**
 * Створює нормалізатор, який знає всі зони карти (райони + Київ + Севастополь)
 * і вміє зіставляти їх із ключами API RadarUA / UkraineAlarm.
 */
export function createAlertNormalizer(zonesFeatures) {
  if (!Array.isArray(zonesFeatures) || !zonesFeatures.length) {
    throw new Error('Для нормалізатора тривог потрібен непорожній список зон');
  }

  const zones = zonesFeatures.map((feature) => ({ ...feature.properties, feature }));
  const zoneById = new Map(zones.map((zone) => [zone.id, zone]));

  const raionByFullKey = new Map();
  const raionByNormName = new Map();
  const oblastByNorm = new Map();
  const cityKeyToZone = new Map();

  for (const zone of zones) {
    if (zone.kind === 'raion') {
      raionByFullKey.set(normalizeKey(zone.key), zone);
      const normName = normalizeName(zone.name);
      if (!raionByNormName.has(normName)) raionByNormName.set(normName, []);
      raionByNormName.get(normName).push(zone);
      const normOblast = normalizeName(zone.oblast);
      if (!oblastByNorm.has(normOblast)) {
        oblastByNorm.set(normOblast, { oblast: zone.oblast, zones: [] });
      }
      oblastByNorm.get(normOblast).zones.push(zone);
    } else if (zone.kind === 'city') {
      cityKeyToZone.set(normalizeName(zone.name), zone);
    }
  }

  // Київ та Севастополь як окремі міські зони
  cityKeyToZone.set('київ', zoneById.get('UA-30'));
  cityKeyToZone.set('kyiv', zoneById.get('UA-30'));
  cityKeyToZone.set('севастополь', zoneById.get('UA-40'));
  cityKeyToZone.set('sevastopol', zoneById.get('UA-40'));

  const cityHints = [...CITIES, ...EXTRA_CITY_HINTS].map((c) => ({
    norm: normalizeName(c.name).replace(/^м\.\s*/, ''),
    lon: c.lon,
    lat: c.lat,
  }));
  const cityResolutionCache = new Map();

  /** Знаходить зону, у якій розташоване місто (для ключів на кшталт "м. Харків"). */
  function resolveCityZone(rawKey) {
    const base = normalizeName(rawKey)
      .replace(/\s+та\s+.*$/i, '')
      .replace(/^м\.\s*/, '')
      .trim();
    if (!base) return null;
    if (cityResolutionCache.has(base)) return cityResolutionCache.get(base);

    const direct = cityKeyToZone.get(base) || cityKeyToZone.get(`м. ${base}`);
    if (direct) {
      cityResolutionCache.set(base, direct);
      return direct;
    }

    const hint = cityHints.find((c) => c.norm === base);
    if (hint) {
      const point = [hint.lon, hint.lat];
      const hit = zones.find((zone) => geoContains(zone.feature, point));
      cityResolutionCache.set(base, hit || null);
      return hit || null;
    }

    // Останній шанс: унікальний район, назва якого починається з назви міста (Нікополь → Нікопольський)
    if (base.length >= 5) {
      const stem = base.slice(0, Math.max(4, base.length - 2));
      const candidates = zones.filter(
        (zone) => zone.kind === 'raion' && normalizeName(zone.name).replace(' район', '').startsWith(stem),
      );
      if (candidates.length === 1) {
        cityResolutionCache.set(base, candidates[0]);
        return candidates[0];
      }
    }

    cityResolutionCache.set(base, null);
    return null;
  }

  /**
   * Розпізнає ключ із alertLevels / alertedRaions / alertedOblasts.
   * Повертає { type: 'oblast', oblast, zones } або { type: 'raion'|'city', zone }.
   */
  function resolveKey(rawKey) {
    const raw = String(rawKey ?? '').trim();
    if (!raw) return null;

    if (raw.includes('|')) {
      const [raionPart, oblastPart] = normalizeKey(raw).split('|');
      const zone = raionByFullKey.get(`${raionPart}|${oblastPart}`);
      if (zone) return { type: 'raion', zone, key: raw };
      // Інколи друга частина може бути відсутня або мати інший розділювач
      const byName = raionByNormName.get(raionPart);
      if (byName?.length === 1) return { type: 'raion', zone: byName[0], key: raw };
      return null;
    }

    const norm = normalizeName(raw);
    const oblast = oblastByNorm.get(norm);
    if (oblast) return { type: 'oblast', oblast: oblast.oblast, zones: oblast.zones, key: raw };

    if (norm.startsWith('м.') || norm.startsWith('м ')) {
      const zone = resolveCityZone(raw);
      if (zone) return { type: 'city', zone, key: raw };
      return null;
    }

    const byName = raionByNormName.get(norm);
    if (byName?.length === 1) return { type: 'raion', zone: byName[0], key: raw };

    const cityZone = resolveCityZone(raw);
    if (cityZone) return { type: 'city', zone: cityZone, key: raw };

    return null;
  }

  return { zones, zoneById, resolveKey };
}

function buildDetailIndex(officialDetails, normalizer) {
  const index = new Map();

  function append(key, entries) {
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(...entries);
  }

  const list = Array.isArray(officialDetails) ? officialDetails : [];
  for (const detail of list) {
    const name = normalizeName(detail?.regionName);
    if (!name) continue;
    const entries = [];
    for (const alert of detail.activeAlerts || []) {
      for (const levelInfo of alert.activeAlertLevels || []) {
        const level = validLevel(levelInfo?.alertLevel);
        if (!level) continue;
        entries.push({
          type: String(alert.type || 'AIR').toUpperCase(),
          level,
          createdAt: toTimestamp(levelInfo.createdAt, null),
        });
      }
    }
    if (!entries.length) continue;

    append(name, entries);

    // "м. Нікополь та Нікопольська територіальна громада" → короткий псевдонім і зона карти
    const short = name.replace(/\s+та\s+.*$/i, '').trim();
    if (short && short !== name) {
      append(short, entries);
      if (normalizer) {
        const resolved = normalizer.resolveKey(short);
        if (resolved?.zone) append(`zone:${resolved.zone.id}`, entries);
      }
    }
  }
  return index;
}

function lookupDetail(index, regionName, level, zoneId = null) {
  const norm = normalizeName(regionName);
  let entries = index.get(norm);
  if (!entries && zoneId) entries = index.get(`zone:${zoneId}`);
  if (!entries) {
    for (const [key, value] of index.entries()) {
      if (key === norm || key.startsWith(`${norm} `) || norm.startsWith(`${key} `)) {
        entries = value;
        break;
      }
    }
  }
  if (!entries?.length) {
    return { type: 'AIR', label: ALERT_TYPE_LABELS.AIR, startedAt: null };
  }

  const matching = entries.filter((entry) => entry.level === level);
  const pool = matching.length ? matching : entries;

  const typeSet = new Set(pool.map((entry) => entry.type));
  let type = 'AIR';
  for (const candidate of ALERT_TYPE_PRIORITY) {
    if (typeSet.has(candidate)) {
      type = candidate;
      break;
    }
  }
  if (!typeSet.has(type)) type = pool[0].type;

  const times = pool.filter((entry) => entry.type === type && Number.isFinite(entry.createdAt)).map((entry) => entry.createdAt);
  const startedAt = times.length ? Math.min(...times) : null;

  return {
    type,
    label: ALERT_TYPE_LABELS[type] || 'Повітряна тривога',
    startedAt,
  };
}

function compareEntries(a, b) {
  const levelDiff = LEVEL_RANK[b.level] - LEVEL_RANK[a.level];
  if (levelDiff) return levelDiff;
  const scopeDiff = SCOPE_RANK[a.scope] - SCOPE_RANK[b.scope];
  if (scopeDiff) return scopeDiff;
  return a.name.localeCompare(b.name, 'uk');
}

/**
 * Перетворює відповідь /api/alerts на зручний для карти та інтерфейсу стан.
 *
 * Джерела істини:
 *  - alertLevels — усі зони (райони/області/міста) з рівнем red|yellow;
 *  - alertedRaions / alertedOblasts — гарантовані активної тривоги (red), навіть якщо
 *    alertLevels відсутній або неповний.
 * Рівень red має вищий пріоритет за yellow.
 */
export function normalizeAlerts(payload, normalizer) {
  const data = payload && typeof payload === 'object' ? payload : {};
  const rawMap = new Map();
  const unmatched = new Set();

  /**
   * @param {string} rawKey
   * @param {string} rawLevel
   * @param {{ keepExistingLevel?: boolean }} [options] — keepExistingLevel не дає
   *   спискам alertedRaions/alertedOblasts перезаписати явний рівень із alertLevels.
   */
  function addRaw(rawKey, rawLevel, { keepExistingLevel = false } = {}) {
    const level = validLevel(rawLevel);
    if (!level) return;
    const resolved = normalizer.resolveKey(rawKey);
    if (!resolved) {
      const key = String(rawKey ?? '').trim();
      if (key) unmatched.add(key);
      return;
    }
    const canonical = resolved.type === 'oblast' ? `oblast:${normalizeName(resolved.oblast)}` : `zone:${resolved.zone.id}`;
    const existing = rawMap.get(canonical);
    if (!existing) {
      rawMap.set(canonical, { canonical, resolved, level, key: String(rawKey).trim() });
    } else if (!keepExistingLevel && LEVEL_RANK[level] > LEVEL_RANK[existing.level]) {
      existing.level = level;
      existing.key = String(rawKey).trim();
    }
  }

  const levels = data.alertLevels && typeof data.alertLevels === 'object' ? data.alertLevels : {};
  for (const [key, level] of Object.entries(levels)) addRaw(key, level);

  // У RadarUA списки alertedRaions / alertedOblasts містять усі охоплені регіони —
  // і червоні, і жовті. Тому вони лише доповнюють alertLevels (як red), але не
  // перезаписують уже відомий рівень із alertLevels.
  for (const key of Array.isArray(data.alertedRaions) ? data.alertedRaions : []) {
    addRaw(key, 'red', { keepExistingLevel: true });
  }
  for (const key of Array.isArray(data.alertedOblasts) ? data.alertedOblasts : []) {
    addRaw(key, 'red', { keepExistingLevel: true });
  }

  const detailIndex = buildDetailIndex(data.officialDetails, normalizer);
  const zoneStates = {};

  for (const item of rawMap.values()) {
    const { resolved, level } = item;
    const scope = resolved.type === 'oblast' ? 'oblast' : resolved.type === 'city' ? 'city' : 'raion';
    const affected = resolved.type === 'oblast' ? resolved.zones : [resolved.zone];
    item.zoneIds = affected.map((zone) => zone.id);

    for (const zone of affected) {
      const state = zoneStates[zone.id] || { level: 'none', via: [] };
      if (LEVEL_RANK[level] > LEVEL_RANK[state.level]) {
        state.level = level;
        state.via = [scope];
      } else if (level === state.level && !state.via.includes(scope)) {
        state.via.push(scope);
      }
      zoneStates[zone.id] = state;
    }
  }

  const entries = [];
  for (const item of rawMap.values()) {
    const { resolved, level, canonical, key } = item;

    if (resolved.type === 'oblast') {
      const detail = lookupDetail(detailIndex, resolved.oblast, level);
      entries.push({
        id: canonical,
        canonical,
        key,
        level,
        scope: 'oblast',
        name: resolved.oblast,
        oblast: resolved.oblast,
        zoneId: null,
        zoneIds: item.zoneIds,
        alertType: detail.type,
        alertLabel: level === 'yellow' ? ALERT_LEVEL_META.yellow.label : detail.label,
        startedAt: detail.startedAt,
      });
      continue;
    }

    const zone = resolved.zone;
    const mappedCityToRaion = resolved.type === 'city' && zone.kind !== 'city';
    const displayName = mappedCityToRaion
      ? resolved.key.replace(/\s+та\s+.*$/i, '').trim()
      : zone.name;
    const detailRegionName = zone.kind === 'city' ? zone.name : displayName;
    const detail = lookupDetail(detailIndex, detailRegionName, level, zone.id);
    const scope = zone.kind === 'city' || resolved.type === 'city' ? 'city' : 'raion';

    entries.push({
      id: canonical,
      canonical,
      key,
      level,
      scope,
      name: displayName,
      oblast: zone.oblast,
      zoneId: zone.id,
      zoneIds: [zone.id],
      alertType: detail.type,
      alertLabel: level === 'yellow' ? ALERT_LEVEL_META.yellow.label : detail.label,
      startedAt: detail.startedAt,
    });
  }

  // Якщо область повністю червона, окремі записи її районів того ж або нижчого рівня не дублюємо.
  const oblastCover = new Map();
  for (const entry of entries) {
    if (entry.scope !== 'oblast') continue;
    for (const zoneId of entry.zoneIds) {
      const prev = oblastCover.get(zoneId);
      if (!prev || LEVEL_RANK[entry.level] > LEVEL_RANK[prev]) oblastCover.set(zoneId, entry.level);
    }
  }
  const visibleEntries = entries.filter((entry) => {
    if (entry.scope === 'oblast') return true;
    const cover = oblastCover.get(entry.zoneId);
    return !cover || LEVEL_RANK[cover] < LEVEL_RANK[entry.level];
  });

  visibleEntries.sort(compareEntries);

  let redZones = 0;
  let yellowZones = 0;
  for (const state of Object.values(zoneStates)) {
    if (state.level === 'red') redZones += 1;
    else if (state.level === 'yellow') yellowZones += 1;
  }

  const proxy = data._proxy && typeof data._proxy === 'object' ? data._proxy : {};
  const generatedAt = Date.now();

  return {
    ok: true,
    zones: zoneStates,
    entries: visibleEntries,
    stats: {
      redZones,
      yellowZones,
      totalActiveZones: redZones + yellowZones,
      entriesRed: visibleEntries.filter((entry) => entry.level === 'red').length,
      entriesYellow: visibleEntries.filter((entry) => entry.level === 'yellow').length,
      totalEntries: visibleEntries.length,
    },
    unmatched: [...unmatched],
    revision: toFiniteNumber(data.revision, null),
    source: data.source || 'ukrainealarm',
    updatedAt: toTimestamp(data.lastUpdated, toTimestamp(data.checkedAt, generatedAt)) || generatedAt,
    fetchedAt: toTimestamp(proxy.fetchedAt, generatedAt) || generatedAt,
    receivedAt: generatedAt,
    stale: Boolean(proxy.stale) || Boolean(data.stale),
    paused: Boolean(data.automaticControl?.paused),
    proxyError: proxy.error || null,
    generatedAt,
  };
}

/** Порожній стан до першого завантаження. */
export function createEmptyAlertsSnapshot() {
  return {
    ok: false,
    zones: {},
    entries: [],
    stats: {
      redZones: 0,
      yellowZones: 0,
      totalActiveZones: 0,
      entriesRed: 0,
      entriesYellow: 0,
      totalEntries: 0,
    },
    unmatched: [],
    revision: null,
    source: 'ukrainealarm',
    updatedAt: null,
    fetchedAt: null,
    receivedAt: null,
    stale: false,
    paused: false,
    proxyError: null,
    loading: true,
    error: null,
    hasData: false,
  };
}

/** Чи є суттєва зміна між двома станами (для повторного рендеру). */
export function alertSnapshotsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (scopedKey(a.stats.redZones, a.stats.yellowZones) !== scopedKey(b.stats.redZones, b.stats.yellowZones)) return false;
  if (a.entries.length !== b.entries.length) return false;
  for (let i = 0; i < a.entries.length; i += 1) {
    const x = a.entries[i];
    const y = b.entries[i];
    if (x.id !== y.id || x.level !== y.level || x.startedAt !== y.startedAt || x.alertLabel !== y.alertLabel) return false;
  }
  return true;
}
