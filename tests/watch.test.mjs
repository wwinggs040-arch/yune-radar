import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WATCH_PREFS,
  WATCH_RADII,
  WATCH_STORAGE_KEY,
  WatchMonitor,
  buildWatchContext,
  describeWatchArea,
  findApproachingTracks,
  loadWatchPrefs,
  matchAlertEntry,
  matchPointToWatch,
  normalizeWatchPrefs,
  saveWatchPrefs,
} from '../src/core/watch.js';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
  };
}

// d3-geo очікує зовнішнє кільце за годинниковою стрілкою у площині [lon, lat].
const ZONE_A = {
  type: 'Feature',
  properties: {
    id: 'zone-a',
    kind: 'raion',
    name: 'Тестовий район',
    oblast: 'Київська область',
    key: 'Тестовий район|Київська область',
    center: [50.5, 30.5],
  },
  geometry: {
    type: 'Polygon',
    coordinates: [[[30, 50], [30, 51], [31, 51], [31, 50], [30, 50]]],
  },
};

const ZONE_B = {
  type: 'Feature',
  properties: {
    id: 'zone-b',
    kind: 'raion',
    name: 'Західний район',
    oblast: 'Львівська область',
    key: 'Західний район|Львівська область',
    center: [49.2, 24.0],
  },
  geometry: {
    type: 'Polygon',
    coordinates: [[[23, 48.5], [23, 49.8], [25, 49.8], [25, 48.5], [23, 48.5]]],
  },
};

const ZONES = [ZONE_A, ZONE_B];

function prefs(over = {}) {
  return normalizeWatchPrefs({ ...DEFAULT_WATCH_PREFS, ...over });
}

function alertEntry(over = {}) {
  return { id: 'a1', level: 'red', name: 'Тестовий район', zoneIds: ['zone-a'], ...over };
}

function track(over = {}) {
  return {
    id: 't1',
    type: 'shahed',
    count: 1,
    lat: 49.88,
    lon: 30.5,
    heading: 0,
    speedKmh: 120,
    lowConfidence: false,
    ...over,
  };
}

test('normalizeWatchPrefs: значення за замовчуванням і санітизація', () => {
  assert.equal(DEFAULT_WATCH_PREFS.mode, 'off');
  assert.equal(DEFAULT_WATCH_PREFS.centerName, 'Київ');
  assert.equal(DEFAULT_WATCH_PREFS.radiusKm, 100);
  assert.equal(DEFAULT_WATCH_PREFS.horizonMin, 10);
  assert.equal(DEFAULT_WATCH_PREFS.yellow, false);
  assert.deepEqual(WATCH_RADII, [25, 50, 100, 150, 200]);

  const empty = normalizeWatchPrefs(null);
  assert.equal(empty.mode, 'off');
  assert.equal(empty.centerLat, 50.4501);
  assert.equal(empty.centerLon, 30.5234);

  const norm = normalizeWatchPrefs({
    mode: 'radius',
    oblast: '  Київська область  ',
    centerName: '  Львів ',
    centerLat: 49.8397,
    centerLon: 24.0297,
    radiusKm: 50,
    horizonMin: 15,
    alerts: false,
    approaches: false,
    yellow: true,
  });
  assert.equal(norm.mode, 'radius');
  assert.equal(norm.oblast, 'Київська область');
  assert.equal(norm.centerName, 'Львів');
  assert.equal(norm.radiusKm, 50);
  assert.equal(norm.horizonMin, 15);
  assert.equal(norm.alerts, false);
  assert.equal(norm.approaches, false);
  assert.equal(norm.yellow, true);

  const fallback = normalizeWatchPrefs({ mode: 'hack', radiusKm: -10, horizonMin: 99, centerLat: 0, centerLon: 0 });
  assert.equal(fallback.mode, 'off');
  assert.equal(fallback.radiusKm, 100);
  assert.equal(fallback.horizonMin, 10);
  assert.equal(fallback.centerLat, 50.4501);
  assert.equal(fallback.centerLon, 30.5234);
  // Довільний радіус у межах 5..500 округлюється й не губиться.
  assert.equal(normalizeWatchPrefs({ radiusKm: 73.4 }).radiusKm, 73);
});

test('loadWatchPrefs / saveWatchPrefs: локальне сховище', () => {
  const storage = memoryStorage();
  assert.equal(loadWatchPrefs(storage).mode, 'off');
  saveWatchPrefs({ ...DEFAULT_WATCH_PREFS, mode: 'oblast', oblast: 'Львівська область' }, storage);
  const loaded = loadWatchPrefs(storage);
  assert.equal(loaded.mode, 'oblast');
  assert.equal(loaded.oblast, 'Львівська область');
  assert.ok(storage.getItem(WATCH_STORAGE_KEY));
  storage.setItem(WATCH_STORAGE_KEY, '{bad');
  assert.equal(loadWatchPrefs(storage).mode, 'off');
});

test('describeWatchArea / buildWatchContext: область, район, радіус', () => {
  const off = buildWatchContext(ZONES, prefs());
  assert.equal(off.active, false);
  assert.equal(off.label, '');
  assert.equal(matchPointToWatch(50.5, 30.5, off), false);
  assert.equal(describeWatchArea(prefs()), '');

  const oblast = buildWatchContext(ZONES, prefs({ mode: 'oblast', oblast: 'Київська область' }));
  assert.equal(oblast.active, true);
  assert.deepEqual([...oblast.zoneIds], ['zone-a']);
  assert.equal(oblast.label, 'Київська область');
  assert.equal(describeWatchArea(prefs({ mode: 'oblast', oblast: 'Київська область' })), 'Київська область');

  const raion = buildWatchContext(ZONES, prefs({ mode: 'raion', raionKey: 'Західний район|Львівська область' }));
  assert.equal(raion.active, true);
  assert.deepEqual([...raion.zoneIds], ['zone-b']);
  assert.equal(describeWatchArea(prefs({ mode: 'raion', raionKey: 'Західний район|Львівська область' })), 'Західний район, Львівська область');

  const radius = buildWatchContext(ZONES, prefs({ mode: 'radius', radiusKm: 100 }));
  assert.equal(radius.active, true);
  assert.deepEqual(radius.center, [50.4501, 30.5234]);
  assert.equal(radius.label, '100 км навколо: Київ');
  // Невідома область/район — контекст неактивний, а не «всі зони».
  assert.equal(buildWatchContext(ZONES, prefs({ mode: 'oblast', oblast: 'Немає такої' })).active, false);
});

test('matchPointToWatch: geoContains для зон і haversine для радіуса', () => {
  const oblast = buildWatchContext(ZONES, prefs({ mode: 'oblast', oblast: 'Київська область' }));
  assert.equal(matchPointToWatch(50.5, 30.5, oblast), true);
  assert.equal(matchPointToWatch(49.2, 24.0, oblast), false);
  assert.equal(matchPointToWatch(NaN, 30.5, oblast), false);

  const radius = buildWatchContext(ZONES, prefs({ mode: 'radius', radiusKm: 50 }));
  assert.equal(matchPointToWatch(50.4501, 30.5234, radius), true);
  assert.equal(matchPointToWatch(50.8, 30.5234, radius), true); // ~39 км — у межах 50 км
  assert.equal(matchPointToWatch(51.2, 30.5234, radius), false); // ~83 км — поза радіусом
  assert.equal(matchPointToWatch(49.84, 24.03, radius), false); // Львів далеко
});

test('matchAlertEntry: тривога зони/району/радіуса', () => {
  const oblast = buildWatchContext(ZONES, prefs({ mode: 'oblast', oblast: 'Київська область' }));
  assert.equal(matchAlertEntry(alertEntry(), oblast), true);
  assert.equal(matchAlertEntry(alertEntry({ zoneIds: ['zone-b'] }), oblast), false);
  assert.equal(matchAlertEntry(alertEntry({ zoneIds: [] }), oblast), false);

  const raion = buildWatchContext(ZONES, prefs({ mode: 'raion', raionKey: 'Західний район|Львівська область' }));
  assert.equal(matchAlertEntry(alertEntry({ zoneIds: ['zone-b'] }), raion), true);
  assert.equal(matchAlertEntry(alertEntry({ zoneIds: ['zone-a'] }), raion), false);

  const radius = buildWatchContext(ZONES, prefs({ mode: 'radius', radiusKm: 100 }));
  // Центр zone-a близько до Києва (в межах 100 км + 15 км допуску)
  assert.equal(matchAlertEntry(alertEntry({ zoneIds: ['zone-a'] }), radius), true);
  // zone-b далеко від Києва
  assert.equal(matchAlertEntry(alertEntry({ zoneIds: ['zone-b'] }), radius), false);
  assert.equal(matchAlertEntry(alertEntry({ zoneIds: [] }), radius), false);
});

test('findApproachingTracks: у зоні зараз або за прогнозом курсу/швидкості', () => {
  const oblast = buildWatchContext(ZONES, prefs({ mode: 'oblast', oblast: 'Київська область' }));

  // Ціль південніше зони, курс на північ 120 км/год: за 10 хв ~20 км, встигає зайти в зону.
  const approaching = findApproachingTracks([track()], oblast, { horizonMin: 10 });
  assert.equal(approaching.length, 1);
  assert.equal(approaching[0].insideNow, false);
  assert.ok(approaching[0].etaMin > 5 && approaching[0].etaMin < 8, `eta=${approaching[0].etaMin}`);
  assert.ok(approaching[0].forecast);

  // На горизонті 5 хв (10 км) ще не дістає до зони.
  assert.equal(findApproachingTracks([track()], oblast, { horizonMin: 5 }).length, 0);

  // Ціль уже в зоні — eta 0, навіть без курсу/швидкості.
  const inside = findApproachingTracks([track({ lat: 50.5, lon: 30.5, heading: null, speedKmh: null })], oblast, { horizonMin: 10 });
  assert.equal(inside.length, 1);
  assert.equal(inside[0].insideNow, true);
  assert.equal(inside[0].etaMin, 0);

  // Далека ціль без курсу не вважається наближенням.
  assert.equal(findApproachingTracks([track({ lat: 49.2, lon: 24.0, heading: null, speedKmh: null })], oblast, { horizonMin: 15 }).length, 0);
  // Ціль летить на південь — не наближається.
  assert.equal(findApproachingTracks([track({ heading: 180 })], oblast, { horizonMin: 15 }).length, 0);
  assert.deepEqual(findApproachingTracks([track()], buildWatchContext(ZONES, prefs()), { horizonMin: 10 }), []);
});

test('WatchMonitor.evaluateAlerts: перший знімок без спаму, дедуплікація, рівні', () => {
  const context = buildWatchContext(ZONES, prefs({ mode: 'oblast', oblast: 'Київська область' }));
  const monitor = new WatchMonitor();
  const initial = monitor.evaluateAlerts([alertEntry({ id: 'a1' })], context);
  assert.deepEqual(initial, []); // перший знімок лише запам’ятовується

  assert.deepEqual(monitor.evaluateAlerts([alertEntry({ id: 'a1' })], context), []);
  const fresh = monitor.evaluateAlerts([alertEntry({ id: 'a1' }), alertEntry({ id: 'a2' })], context);
  assert.equal(fresh.length, 1);
  assert.equal(fresh[0].kind, 'alert');
  assert.equal(fresh[0].entry.id, 'a2');
  assert.deepEqual(monitor.evaluateAlerts([alertEntry({ id: 'a1' }), alertEntry({ id: 'a2' })], context), []);

  // Тривога зникла і з’явилася знову — нова подія.
  monitor.evaluateAlerts([alertEntry({ id: 'a1' })], context);
  const again = monitor.evaluateAlerts([alertEntry({ id: 'a1' }), alertEntry({ id: 'a2' })], context);
  assert.equal(again.length, 1);
  assert.equal(again[0].entry.id, 'a2');

  // Жовтий рівень ігнорується, доки не увімкнено prefs.yellow.
  assert.deepEqual(monitor.evaluateAlerts([alertEntry({ id: 'a1' }), alertEntry({ id: 'y1', level: 'yellow' })], context), []);
  const yellowContext = buildWatchContext(ZONES, prefs({ mode: 'oblast', oblast: 'Київська область', yellow: true }));
  const yellowMonitor = new WatchMonitor();
  assert.deepEqual(yellowMonitor.evaluateAlerts([alertEntry({ id: 'y1', level: 'yellow' })], yellowContext), []);
  const yEvent = yellowMonitor.evaluateAlerts([alertEntry({ id: 'y1', level: 'yellow' }), alertEntry({ id: 'y2', level: 'yellow' })], yellowContext);
  assert.equal(yEvent.length, 1);
  assert.equal(yEvent[0].entry.id, 'y2');

  // Сповіщення про тривоги вимкнено — нічого не повертаємо.
  const noAlerts = buildWatchContext(ZONES, prefs({ mode: 'oblast', oblast: 'Київська область', alerts: false }));
  const offMonitor = new WatchMonitor();
  assert.deepEqual(offMonitor.evaluateAlerts([alertEntry({ id: 'a1' })], noAlerts), []);
  assert.deepEqual(offMonitor.evaluateAlerts([alertEntry({ id: 'a2' })], noAlerts), []);
});

test('WatchMonitor.evaluateTracks: перша поява сповіщає, далі — без спаму', () => {
  const context = buildWatchContext(ZONES, prefs({ mode: 'oblast', oblast: 'Київська область' }));
  const monitor = new WatchMonitor();
  const now = Date.parse('2026-12-27T12:00:00Z');
  const first = monitor.evaluateTracks([track()], context, { now, horizonMin: 10 });
  assert.equal(first.length, 1);
  assert.equal(first[0].kind, 'approach');
  assert.equal(first[0].track.id, 't1');
  assert.equal(monitor.lastApproaching.length, 1);

  const second = monitor.evaluateTracks([track()], context, { now: now + 5000, horizonMin: 10 });
  assert.equal(second.length, 0);
  assert.equal(monitor.lastApproaching.length, 1);

  monitor.reset();
  assert.equal(monitor.lastApproaching.length, 0);
  const afterReset = monitor.evaluateTracks([track()], context, { now: now + 10000, horizonMin: 10 });
  assert.equal(afterReset.length, 1);

  // Вимкнені сповіщення про наближення — жодних подій.
  const offContext = buildWatchContext(ZONES, prefs({ mode: 'oblast', oblast: 'Київська область', approaches: false }));
  const offMonitor = new WatchMonitor();
  assert.deepEqual(offMonitor.evaluateTracks([track()], offContext, { now, horizonMin: 10 }), []);
  assert.equal(offMonitor.lastApproaching.length, 0);
});

test('WatchMonitor.evaluateTracks: silent запам’ятовує цілі без сповіщень і спаму', () => {
  const context = buildWatchContext(ZONES, prefs({ mode: 'oblast', oblast: 'Київська область' }));
  const monitor = new WatchMonitor();
  const now = Date.parse('2026-12-27T12:00:00Z');
  // Після зміни зони в налаштуваннях поточна ціль не сповіщає одразу…
  assert.deepEqual(monitor.evaluateTracks([track()], context, { now, horizonMin: 10, silent: true }), []);
  assert.equal(monitor.lastApproaching.length, 1);
  // …але наступний звичайний знімок теж не спамить, бо ціль уже відома.
  assert.deepEqual(monitor.evaluateTracks([track()], context, { now: now + 5000, horizonMin: 10 }), []);
  // Коли ціль заходить у зону (insideNow true) — подія наближення спрацьовує.
  const entered = monitor.evaluateTracks([track({ lat: 50.5, lon: 30.5 })], context, { now: now + 20000, horizonMin: 10 });
  assert.equal(entered.length, 1);
  assert.equal(entered[0].kind, 'approach');
  assert.equal(entered[0].track.id, 't1');
  assert.equal(entered[0].insideNow, true);
  // Правило cooldown усе ще працює.
  assert.deepEqual(monitor.evaluateTracks([track({ lat: 50.5, lon: 30.5 })], context, { now: now + 25000, horizonMin: 10 }), []);
});
