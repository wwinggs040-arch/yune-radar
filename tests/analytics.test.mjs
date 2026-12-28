import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANALYTICS_SAMPLE_GAP_MS,
  ANALYTICS_STORAGE_KEY,
  alertNightBreakdown,
  appendAnalyticsSample,
  buildWeekBuckets,
  computeAnalytics,
  isNightHour,
  isNightKyiv,
  kyivDateKey,
  loadAnalyticsHistory,
  normalizeHistory,
  saveAnalyticsHistory,
  targetNightBreakdown,
  targetsByType,
  topOblasts,
} from '../src/core/analytics.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.parse('2026-12-27T12:00:00Z'); // 14:00 за Києвом

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
  };
}

function alertEntry(over = {}) {
  return {
    id: 'a1',
    level: 'red',
    name: 'Київська область',
    oblast: 'Київська область',
    zoneIds: ['z1'],
    startedAt: Date.parse('2026-12-27T20:30:00Z'), // 22:30 Київ — ніч
    ...over,
  };
}

function track(over = {}) {
  return {
    id: 't1',
    type: 'shahed',
    count: 1,
    lat: 50,
    lon: 30,
    firstSeenAt: Date.parse('2026-12-27T20:30:00Z'), // ніч
    updatedAt: NOW,
    ...over,
  };
}

test('isNightHour / isNightKyiv / kyivDateKey: ніч 22:00–06:00 за Києвом', () => {
  for (const h of [22, 23, 0, 3, 5]) assert.equal(isNightHour(h), true);
  for (const h of [6, 12, 21]) assert.equal(isNightHour(h), false);
  assert.equal(isNightHour(NaN), false);

  assert.equal(isNightKyiv(Date.parse('2026-12-27T20:30:00Z')), true); // 22:30 Kyiv
  assert.equal(isNightKyiv(Date.parse('2026-12-27T04:00:00Z')), false); // 06:00 Kyiv — вже день
  assert.equal(isNightKyiv(Date.parse('2026-12-27T02:30:00Z')), true); // 04:30 Kyiv
  assert.equal(isNightKyiv(0), false);
  // 22:30 UTC 27 грудня — це вже 00:30 28 грудня за Києвом
  assert.equal(kyivDateKey(Date.parse('2026-12-27T22:30:00Z')), '2026-12-28');
  assert.equal(kyivDateKey(Date.parse('2026-12-27T12:00:00Z')), '2026-12-27');
});

test('appendAnalyticsSample / normalizeHistory: знімки, інтервал 5 хв, лише 7 днів', () => {
  let history = appendAnalyticsSample([], { red: 3, yellow: 1, targets: 5, groups: 2 }, NOW);
  assert.equal(history.length, 1);
  assert.deepEqual(history[0], { t: NOW, red: 3, yellow: 1, targets: 5, groups: 2 });

  // У межах 5 хв — оновлюємо останній знімок, час першого знімка зберігаємо.
  history = appendAnalyticsSample(history, { red: 4, yellow: 2, targets: 6, groups: 3 }, NOW + 60 * 1000);
  assert.equal(history.length, 1);
  assert.deepEqual(history[0], { t: NOW, red: 4, yellow: 2, targets: 6, groups: 3 });

  history = appendAnalyticsSample(history, { red: 5, yellow: 0, targets: 1, groups: 1 }, NOW + ANALYTICS_SAMPLE_GAP_MS + 1);
  assert.equal(history.length, 2);
  assert.equal(history[1].red, 5);

  const mixed = normalizeHistory(
    [
      { t: NOW - 8 * DAY, red: 9 },
      { t: NOW - 2 * DAY, red: 2 },
      { t: NOW - 2 * DAY, red: 2 }, // дубль
      { t: NOW + DAY, red: 9 }, // майбутнє поза допуском
      { t: 'bad', red: 1 },
      null,
    ],
    NOW,
  );
  assert.equal(mixed.length, 1);
  assert.equal(mixed[0].red, 2);
  assert.equal(normalizeHistory({ samples: [{ t: NOW - HOUR, red: -5, yellow: 'x' }] }, NOW)[0].red, 0);
  assert.deepEqual(normalizeHistory(null, NOW), []);
});

test('loadAnalyticsHistory / saveAnalyticsHistory: локальне сховище', () => {
  const storage = memoryStorage();
  assert.deepEqual(loadAnalyticsHistory(storage, NOW), []);
  const history = appendAnalyticsSample([], { red: 2, yellow: 1, targets: 4, groups: 1 }, NOW);
  saveAnalyticsHistory(history, storage);
  assert.ok(storage.getItem(ANALYTICS_STORAGE_KEY));
  assert.deepEqual(loadAnalyticsHistory(storage, NOW), history);
  storage.setItem(ANALYTICS_STORAGE_KEY, '{bad json');
  assert.deepEqual(loadAnalyticsHistory(storage, NOW), []);
});

test('alertNightBreakdown / targetNightBreakdown: ніч, день, невідомо', () => {
  const alerts = alertNightBreakdown([
    alertEntry({ id: 'a', startedAt: Date.parse('2026-12-27T20:30:00Z') }), // ніч
    alertEntry({ id: 'b', startedAt: Date.parse('2026-12-27T10:00:00Z') }), // день
    alertEntry({ id: 'c', startedAt: undefined }),
  ]);
  assert.deepEqual(alerts, { night: 1, day: 1, unknown: 1, total: 3 });

  const targets = targetNightBreakdown([
    track({ id: 't1', count: 3, firstSeenAt: Date.parse('2026-12-27T20:30:00Z') }), // ніч, 3 од.
    track({ id: 't2', count: 2, firstSeenAt: Date.parse('2026-12-27T10:00:00Z') }), // день, 2 од.
    track({ id: 't3', count: 1, firstSeenAt: undefined, updatedAt: undefined }),
  ]);
  assert.deepEqual(targets, { night: 3, day: 2, unknown: 1, total: 6 });
});

test('targetsByType / topOblasts: поточні типи та активні області', () => {
  const byType = targetsByType(
    [],
    {
      byType: {
        shahed: { groups: 2, units: 5 },
        lancet: { groups: 1, units: 1 },
        ballist: { groups: 0, units: 0 },
      },
    },
  );
  assert.deepEqual(byType.map((item) => [item.type, item.units, item.groups]), [
    ['shahed', 5, 2],
    ['lancet', 1, 1],
  ]);
  assert.equal(byType[0].label, 'Shahed / БпЛА');
  // Без готової статистики рахуємо з треків.
  const fromTracks = targetsByType([track({ type: 'shahed', count: 2 }), track({ id: 't2', type: 'fpv', count: 1 })]);
  assert.deepEqual(fromTracks.map((item) => [item.type, item.units]), [
    ['shahed', 2],
    ['fpv', 1],
  ]);

  const top = topOblasts([
    alertEntry({ id: '1', oblast: 'Київська область', level: 'red' }),
    alertEntry({ id: '2', oblast: 'Київська область', level: 'yellow' }),
    alertEntry({ id: '3', oblast: 'Львівська область', level: 'red' }),
    alertEntry({ id: '4', oblast: 'Одеська область', level: 'yellow' }),
  ]);
  assert.equal(top[0].oblast, 'Київська область');
  assert.deepEqual([top[0].red, top[0].yellow, top[0].total], [1, 1, 2]);
  assert.equal(top[1].oblast, 'Львівська область');
  assert.equal(topOblasts([], 6).length, 0);
});

test('buildWeekBuckets: 7 днів за Києвом, піки та середнє', () => {
  const history = [
    { t: NOW - 6 * DAY, red: 2, yellow: 1, targets: 3, groups: 2 },
    { t: NOW - 6 * DAY + 2 * HOUR, red: 5, yellow: 2, targets: 7, groups: 3 },
    { t: NOW - 1 * DAY, red: 4, yellow: 0, targets: 2, groups: 1 },
    { t: NOW - HOUR, red: 1, yellow: 0, targets: 2, groups: 1 },
  ];
  const week = buildWeekBuckets(history, {
    now: NOW,
    current: { red: 6, yellow: 3, targets: 9 },
  });
  assert.equal(week.days.length, 7);
  assert.equal(week.days[6].key, '2026-12-27');
  assert.equal(week.days[0].key, '2026-12-21');
  assert.equal(week.sampleCount, 4);
  assert.equal(week.hasHistory, true);
  assert.equal(week.days[0].red, 5);
  assert.equal(week.days[0].samples, 2);
  assert.equal(Math.round(week.days[0].avgRed * 10) / 10, 3.5);
  assert.equal(week.days[5].red, 4);
  // Поточний стан враховано у сьогоднішньому стовпчику.
  assert.equal(week.days[6].red, 6);
  assert.equal(week.days[6].yellow, 3);
  assert.equal(week.days[6].targets, 9);
  assert.equal(week.peakRed, 6);
  assert.equal(week.avgPeakRed, Math.round(((5 + 4 + 6) / 7) * 10) / 10);
  assert.equal(week.nightShare, 0); // усі тестові знімки — вдень за Києвом

  const empty = buildWeekBuckets([], { now: NOW });
  assert.equal(empty.hasHistory, false);
  assert.equal(empty.peakRed, 0);
  assert.equal(empty.nightShare, 0);
  assert.equal(empty.days.every((d) => d.red === 0 && d.hasData === false), true);
});

test('computeAnalytics: зведення без вигаданих даних', () => {
  const alerts = {
    hasData: true,
    entries: [
      alertEntry({ id: 'a', level: 'red', oblast: 'Київська область' }),
      alertEntry({ id: 'b', level: 'yellow', oblast: 'Львівська область', startedAt: Date.parse('2026-12-27T10:00:00Z') }),
    ],
    stats: { entriesRed: 1, entriesYellow: 1, redZones: 2, yellowZones: 1 },
  };
  const tracks = {
    hasData: true,
    tracks: [track({ id: 't1', type: 'shahed', count: 2 })],
    stats: { totalUnits: 2, groups: 1, byType: { shahed: { units: 2, groups: 1 } } },
  };
  const history = [{ t: NOW - HOUR, red: 3, yellow: 1, targets: 2, groups: 1 }];
  const result = computeAnalytics({ alerts, tracks, history, now: NOW });
  assert.equal(result.hasAlerts, true);
  assert.equal(result.hasTracks, true);
  assert.deepEqual(result.current, {
    redEntries: 1,
    yellowEntries: 1,
    redZones: 2,
    yellowZones: 1,
    targetsUnits: 2,
    targetGroups: 1,
  });
  assert.equal(result.nightDay.alerts.night, 1);
  assert.equal(result.nightDay.alerts.day, 1);
  assert.equal(result.nightDay.targets.night, 2);
  assert.equal(result.byType[0].type, 'shahed');
  assert.equal(result.topOblasts.length, 2);
  assert.equal(result.week.sampleCount, 1);

  const empty = computeAnalytics({ alerts: null, tracks: null, history: [], now: NOW });
  assert.equal(empty.hasAlerts, false);
  assert.equal(empty.hasTracks, false);
  assert.equal(empty.current.targetsUnits, 0);
  assert.equal(empty.week.hasHistory, false);
  assert.deepEqual(empty.byType, []);
  assert.deepEqual(empty.topOblasts, []);
});
