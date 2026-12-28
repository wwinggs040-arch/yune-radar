/**
 * Аналітика YUNE RADAR: нічна (22:00–06:00 за Києвом) та тижнева активність.
 *
 * Тижнева історія формується з локальних знімків живих даних, які зберігаються
 * на пристрої користувача (localStorage). Жодних вигаданих історичних значень:
 * якщо даних за день немає, показується 0 і позначка, що історія лише накопичується.
 */
import { TARGET_TYPE_ORDER, TARGET_TYPES, targetTypeMeta } from '../data/meta.js';
import { kyivParts } from '../lib/format.js';

export const ANALYTICS_STORAGE_KEY = 'yune-radar:analytics:v1';
export const ANALYTICS_SAMPLE_GAP_MS = 5 * 60 * 1000;
export const ANALYTICS_MAX_SAMPLES = 2016; // 7 днів із кроком ~5 хв
export const ANALYTICS_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const WEEKDAYS_SHORT = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

function pad2(value) {
  return String(value).padStart(2, '0');
}

export function isNightHour(hour) {
  const h = Number(hour);
  if (!Number.isFinite(h)) return false;
  return h >= 22 || h < 6;
}

export function isNightKyiv(ts) {
  if (!Number.isFinite(Number(ts)) || Number(ts) <= 0) return false;
  return isNightHour(kyivParts(Number(ts)).hour);
}

export function kyivDateKey(ts) {
  const p = kyivParts(Number(ts));
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

function weekdayShort(ts) {
  const p = kyivParts(Number(ts));
  // Дата за Києвом, але день тижня беремо з календарної дати (UTC-полудень) без зсувів.
  return WEEKDAYS_SHORT[new Date(Date.UTC(p.year, p.month - 1, p.day, 12)).getUTCDay()];
}

function toCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function normalizeSample(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const t = Number(raw.t ?? raw.ts);
  if (!Number.isFinite(t) || t <= 0) return null;
  return {
    t,
    red: Math.round(toCount(raw.red)),
    yellow: Math.round(toCount(raw.yellow)),
    targets: Math.round(toCount(raw.targets)),
    groups: Math.round(toCount(raw.groups)),
  };
}

export function normalizeHistory(raw, now = Date.now()) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.samples) ? raw.samples : [];
  const cutoff = now - ANALYTICS_WINDOW_MS;
  const upper = now + 5 * 60 * 1000;
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const sample = normalizeSample(item);
    if (!sample) continue;
    if (sample.t < cutoff || sample.t > upper) continue;
    const key = String(sample.t);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(sample);
  }
  out.sort((a, b) => a.t - b.t);
  return out.length > ANALYTICS_MAX_SAMPLES ? out.slice(-ANALYTICS_MAX_SAMPLES) : out;
}

/** Додає знімок стану; якщо з попереднього минуло менше minGapMs — оновлює останній. */
export function appendAnalyticsSample(history, values, now = Date.now(), { minGapMs = ANALYTICS_SAMPLE_GAP_MS, maxSamples = ANALYTICS_MAX_SAMPLES } = {}) {
  const next = normalizeHistory(history, now).map((s) => ({ ...s }));
  const sample = {
    t: now,
    red: Math.round(toCount(values?.red)),
    yellow: Math.round(toCount(values?.yellow)),
    targets: Math.round(toCount(values?.targets)),
    groups: Math.round(toCount(values?.groups)),
  };
  const last = next[next.length - 1];
  if (last && now - last.t < minGapMs) {
    next[next.length - 1] = { ...sample, t: last.t };
  } else {
    next.push(sample);
  }
  return next.length > maxSamples ? next.slice(-maxSamples) : next;
}

export function loadAnalyticsHistory(storage = globalThis.localStorage, now = Date.now()) {
  try {
    const raw = storage?.getItem?.(ANALYTICS_STORAGE_KEY);
    if (!raw) return [];
    return normalizeHistory(JSON.parse(raw), now);
  } catch {
    return [];
  }
}

export function saveAnalyticsHistory(history, storage = globalThis.localStorage) {
  try {
    storage?.setItem?.(ANALYTICS_STORAGE_KEY, JSON.stringify(history));
  } catch {
    /* приватний режим або переповнене сховище — не критично */
  }
  return history;
}

/** Розподіл активних тривог за часом початку: ніч / день / невідомо. */
export function alertNightBreakdown(entries) {
  const out = { night: 0, day: 0, unknown: 0, total: 0 };
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!entry) continue;
    out.total += 1;
    const startedAt = Number(entry.startedAt);
    if (!Number.isFinite(startedAt) || startedAt <= 0) out.unknown += 1;
    else if (isNightKyiv(startedAt)) out.night += 1;
    else out.day += 1;
  }
  return out;
}

/** Розподіл цілей за часом першої появи (одиниці): ніч / день / невідомо. */
export function targetNightBreakdown(tracks) {
  const out = { night: 0, day: 0, unknown: 0, total: 0 };
  for (const track of Array.isArray(tracks) ? tracks : []) {
    if (!track) continue;
    const units = Math.max(1, Math.round(toCount(track.count) || 1));
    out.total += units;
    const ts = Number(track.firstSeenAt || track.updatedAt);
    if (!Number.isFinite(ts) || ts <= 0) out.unknown += units;
    else if (isNightKyiv(ts)) out.night += units;
    else out.day += units;
  }
  return out;
}

/** Типи цілей зараз (одиниці та групи), у порядку RadarUA. */
export function targetsByType(tracks, stats = null) {
  const buckets = new Map();
  const byTypeStats = stats?.byType || null;
  if (byTypeStats) {
    for (const type of TARGET_TYPE_ORDER) {
      const bucket = byTypeStats[type] || {};
      if ((bucket.units || 0) > 0) {
        const meta = targetTypeMeta(type);
        buckets.set(type, { type, label: meta.label, short: meta.short, color: meta.color, units: bucket.units || 0, groups: bucket.groups || 0 });
      }
    }
  } else {
    for (const track of Array.isArray(tracks) ? tracks : []) {
      if (!track) continue;
      const type = TARGET_TYPE_ORDER.includes(track.type) ? track.type : 'unknown';
      const prev = buckets.get(type) || { units: 0, groups: 0 };
      prev.units += Math.max(1, Math.round(toCount(track.count) || 1));
      prev.groups += 1;
      buckets.set(type, prev);
    }
    for (const [type, bucket] of buckets) {
      const meta = targetTypeMeta(type);
      buckets.set(type, { type, label: meta.label, short: meta.short, color: meta.color, units: bucket.units, groups: bucket.groups });
    }
  }
  return TARGET_TYPE_ORDER.map((type) => buckets.get(type)).filter(Boolean);
}

const UNKNOWN_OBLAST = 'Інші / невідомо';

/** Найактивніші області за поточними тривогами. */
export function topOblasts(entries, limit = 6) {
  const map = new Map();
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!entry) continue;
    const key = String(entry.oblast || entry.name || UNKNOWN_OBLAST).trim() || UNKNOWN_OBLAST;
    const bucket = map.get(key) || { oblast: key, red: 0, yellow: 0, total: 0 };
    if (entry.level === 'red') bucket.red += 1;
    else if (entry.level === 'yellow') bucket.yellow += 1;
    bucket.total += 1;
    map.set(key, bucket);
  }
  return [...map.values()]
    .sort((a, b) => b.red - a.red || b.total - a.total || a.oblast.localeCompare(b.oblast, 'uk'))
    .slice(0, limit);
}

/** 7 днів (включно з сьогодні) за київським календарем. */
export function buildWeekBuckets(history, { now = Date.now(), current = null } = {}) {
  const samples = normalizeHistory(history, now);
  const days = [];
  const todayKey = kyivDateKey(now);
  for (let i = 6; i >= 0; i -= 1) {
    const ts = now - i * 24 * 60 * 60 * 1000;
    const p = kyivParts(ts);
    days.push({
      key: kyivDateKey(ts),
      label: weekdayShort(ts),
      day: p.day,
      month: p.month,
      red: 0,
      avgRed: 0,
      yellow: 0,
      targets: 0,
      samples: 0,
      hasData: false,
    });
  }
  const byKey = new Map(days.map((d) => [d.key, d]));
  const sums = new Map();
  for (const sample of samples) {
    const key = kyivDateKey(sample.t);
    const day = byKey.get(key);
    if (!day) continue;
    day.hasData = true;
    day.samples += 1;
    day.red = Math.max(day.red, sample.red);
    day.yellow = Math.max(day.yellow, sample.yellow);
    day.targets = Math.max(day.targets, sample.targets);
    ctxSet(sums, key, (s) => ({ red: (s?.red || 0) + sample.red, count: (s?.count || 0) + 1 }));
  }
  // Поточний стан завжди враховуємо в сьогоднішньому стовпчику, навіть якщо знімок ще не збережено.
  if (current && byKey.has(todayKey)) {
    const today = byKey.get(todayKey);
    today.red = Math.max(today.red, toCount(current.red));
    today.yellow = Math.max(today.yellow, toCount(current.yellow));
    today.targets = Math.max(today.targets, toCount(current.targets));
    if (today.red > 0 || today.targets > 0 || today.samples > 0) today.hasData = true;
  }
  for (const day of days) {
    const sum = sums.get(day.key);
    day.avgRed = day.samples ? Math.round(((sum?.red || 0) / (sum?.count || 1)) * 10) / 10 : 0;
  }
  let peakRed = 0;
  let peakTargets = 0;
  let sumPeakRed = 0;
  for (const day of days) {
    peakRed = Math.max(peakRed, day.red);
    peakTargets = Math.max(peakTargets, day.targets);
    sumPeakRed += day.red;
  }
  let nightRed = 0;
  let totalRed = 0;
  for (const sample of samples) {
    totalRed += sample.red;
    if (isNightKyiv(sample.t)) nightRed += sample.red;
  }
  return {
    days,
    peakRed,
    peakTargets,
    avgPeakRed: Math.round((sumPeakRed / 7) * 10) / 10,
    nightShare: totalRed > 0 ? Math.round((nightRed / totalRed) * 100) : 0,
    hasHistory: samples.length > 0,
    sampleCount: samples.length,
  };
}

function ctxSet(map, key, fn) {
  map.set(key, fn(map.get(key)));
}

export function computeAnalytics({ alerts = null, tracks = null, history = [], now = Date.now() } = {}) {
  const hasAlerts = Boolean(alerts?.hasData);
  const hasTracks = Boolean(tracks?.hasData);
  const entries = hasAlerts ? alerts.entries || [] : [];
  const trackList = hasTracks ? tracks.tracks || [] : [];
  const current = {
    redEntries: hasAlerts ? alerts.stats?.entriesRed || 0 : 0,
    yellowEntries: hasAlerts ? alerts.stats?.entriesYellow || 0 : 0,
    redZones: hasAlerts ? alerts.stats?.redZones || 0 : 0,
    yellowZones: hasAlerts ? alerts.stats?.yellowZones || 0 : 0,
    targetsUnits: hasTracks ? tracks.stats?.totalUnits || 0 : 0,
    targetGroups: hasTracks ? tracks.stats?.groups || 0 : 0,
  };
  return {
    updatedAt: now,
    hasAlerts,
    hasTracks,
    current,
    nightDay: {
      alerts: alertNightBreakdown(entries),
      targets: targetNightBreakdown(trackList),
    },
    byType: targetsByType(trackList, tracks?.stats),
    topOblasts: topOblasts(entries),
    week: buildWeekBuckets(history, {
      now,
      current: hasAlerts || hasTracks
        ? { red: current.redEntries, yellow: current.yellowEntries, targets: current.targetsUnits }
        : null,
    }),
  };
}

export { TARGET_TYPES, TARGET_TYPE_ORDER };
