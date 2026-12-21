import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createEmptyTracksSnapshot,
  normalizeTrack,
  normalizeTracksPayload,
  sortTracksForList,
} from '../src/core/tracks.js';
import { TARGET_TYPES, normalizeThreatType } from '../src/data/meta.js';
import { isPlausiblePoint } from '../src/lib/geo.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const NOW = Date.parse('2026-12-17T12:00:00.000Z');

function rawTrack(over = {}) {
  return {
    id: 'trk_1',
    threatType: 'shahed',
    lat: 48.45,
    lng: 35.05,
    place: 'Дніпро',
    region: 'Дніпропетровська',
    placeApprox: false,
    count: 1,
    courseBearing: 90,
    speedKmh: 160,
    uncertaintyKm: 5,
    displayClass: 'corroborated_point',
    trackState: 'observed',
    confidence: 0.9,
    opacity: 1,
    sources: ['kpszsu'],
    firstSeenAt: '2026-12-17T11:30:00.000Z',
    lastSeenAt: '2026-12-17T11:55:00.000Z',
    updatedAt: '2026-12-17T11:56:00.000Z',
    trajectory: [
      [48.3, 34.8],
      [48.4, 34.9],
    ],
    ...over,
  };
}

test('normalizeThreatType: псевдоніми та невідомі типи', () => {
  assert.equal(normalizeThreatType('shahed'), 'shahed');
  assert.equal(normalizeThreatType('Shaheds'), 'shahed');
  assert.equal(normalizeThreatType('бпла'), 'shahed');
  assert.equal(normalizeThreatType('ballistic_missile'), 'ballist');
  assert.equal(normalizeThreatType('rocket'), 'raketa');
  assert.equal(normalizeThreatType('missile'), 'raketa');
  assert.equal(normalizeThreatType('kab_drone'), 'kab');
  assert.equal(normalizeThreatType('fpv_drone'), 'fpv');
  assert.equal(normalizeThreatType('recon'), 'rozved');
  assert.equal(normalizeThreatType('щось невідоме'), 'unknown');
  assert.equal(normalizeThreatType(undefined), 'unknown');
});

test('normalizeTrack: повне перетворення полів', () => {
  const t = normalizeTrack(rawTrack({ count: 3, courseBearing: 183, region: 'Запорізька' }), 0, NOW);
  assert.equal(t.id, 'trk_1');
  assert.equal(t.type, 'shahed');
  assert.equal(t.typeLabel, TARGET_TYPES.shahed.label);
  assert.equal(t.color, TARGET_TYPES.shahed.color);
  assert.equal(t.lat, 48.45);
  assert.equal(t.lon, 35.05);
  assert.equal(t.place, 'Дніпро');
  assert.equal(t.region, 'Запорізька');
  assert.equal(t.regionLabel, 'Запорізька обл.');
  assert.equal(t.count, 3);
  assert.equal(t.heading, 183);
  assert.equal(t.directional, true);
  assert.equal(t.speedKmh, 160);
  assert.equal(t.uncertaintyKm, 5);
  assert.equal(t.displayClass, 'corroborated_point');
  assert.equal(t.trackState, 'observed');
  assert.equal(t.lowConfidence, false);
  assert.equal(t.opacity, 1);
  assert.deepEqual(t.sources, ['kpszsu']);
  assert.equal(t.firstSeenAt, Date.parse('2026-12-17T11:30:00.000Z'));
  assert.equal(t.lastSeenAt, Date.parse('2026-12-17T11:55:00.000Z'));
  assert.equal(t.updatedAt, Date.parse('2026-12-17T11:56:00.000Z'));
  assert.deepEqual(t.trajectory, [
    [48.3, 34.8],
    [48.4, 34.9],
  ]);

  // область у назві не дублюється
  assert.equal(normalizeTrack(rawTrack({ region: 'Луганська область' }), 0, NOW).regionLabel, 'Луганська область');
  assert.equal(normalizeTrack(rawTrack({ region: 'Автономна Республіка Крим' }), 0, NOW).regionLabel, 'Автономна Республіка Крим');
  assert.equal(normalizeTrack(rawTrack({ region: '' }), 0, NOW).regionLabel, '');
});

test('normalizeTrack: координати lng/lon, некоректні точки відкидаються', () => {
  assert.equal(normalizeTrack(rawTrack({ lng: undefined, lon: 31.2 }), 0, NOW).lon, 31.2);
  assert.equal(normalizeTrack(rawTrack({ lat: 10 }), 0, NOW), null, 'поза межами України');
  assert.equal(normalizeTrack(rawTrack({ lng: 120 }), 0, NOW), null);
  assert.equal(normalizeTrack(rawTrack({ lat: 'abc' }), 0, NOW), null);
  assert.equal(normalizeTrack(null, 0, NOW), null);
});

test('normalizeTrack: курс null → без напрямку; від’ємний кут нормалізується', () => {
  const noCourse = normalizeTrack(rawTrack({ courseBearing: null }), 0, NOW);
  assert.equal(noCourse.heading, null);
  assert.equal(noCourse.directional, false);

  const missingCourse = normalizeTrack(rawTrack({ courseBearing: undefined }), 0, NOW);
  assert.equal(missingCourse.heading, null);

  const negative = normalizeTrack(rawTrack({ courseBearing: -90 }), 0, NOW);
  assert.equal(negative.heading, 270);
  assert.equal(negative.directional, true);

  const over = normalizeTrack(rawTrack({ courseBearing: 725 }), 0, NOW);
  assert.equal(over.heading, 5);

  // heading як альтернативне поле
  assert.equal(normalizeTrack(rawTrack({ courseBearing: undefined, heading: 45 }), 0, NOW).heading, 45);
});

test('normalizeTrack: кількість, швидкість, невизначеність, прозорість', () => {
  assert.equal(normalizeTrack(rawTrack({ count: 0 }), 0, NOW).count, 1);
  assert.equal(normalizeTrack(rawTrack({ count: -5 }), 0, NOW).count, 1);
  assert.equal(normalizeTrack(rawTrack({ count: 2.6 }), 0, NOW).count, 3);
  assert.equal(normalizeTrack(rawTrack({ count: 5000 }), 0, NOW).count, 999);
  assert.equal(normalizeTrack(rawTrack({ count: undefined }), 0, NOW).count, 1);

  assert.equal(normalizeTrack(rawTrack({ speedKmh: 0 }), 0, NOW).speedKmh, null);
  assert.equal(normalizeTrack(rawTrack({ speedKmh: -20 }), 0, NOW).speedKmh, null);
  assert.equal(normalizeTrack(rawTrack({ speedKmh: null }), 0, NOW).speedKmh, null);

  assert.equal(normalizeTrack(rawTrack({ uncertaintyKm: -3 }), 0, NOW).uncertaintyKm, 0);
  assert.equal(normalizeTrack(rawTrack({ uncertaintyKm: null }), 0, NOW).uncertaintyKm, 0);

  assert.equal(normalizeTrack(rawTrack({ opacity: 0.1 }), 0, NOW).opacity, 0.35);
  assert.equal(normalizeTrack(rawTrack({ opacity: 0.8 }), 0, NOW).opacity, 0.8);
  assert.equal(normalizeTrack(rawTrack({ opacity: 5 }), 0, NOW).opacity, 1);
});

test('normalizeTrack: region_signal, низька впевненість, екстраполяція', () => {
  const region = normalizeTrack(rawTrack({ displayClass: 'region_signal', uncertaintyKm: 40 }), 0, NOW);
  assert.equal(region.displayClass, 'region_signal');
  assert.equal(region.lowConfidence, true);
  assert.equal(region.uncertaintyKm, 40);

  const lowConf = normalizeTrack(rawTrack({ confidence: 0.4 }), 0, NOW);
  assert.equal(lowConf.lowConfidence, true);

  const okConf = normalizeTrack(rawTrack({ confidence: 0.5 }), 0, NOW);
  assert.equal(okConf.lowConfidence, false);

  const extrapolated = normalizeTrack(rawTrack({ trackState: 'extrapolated' }), 0, NOW);
  assert.equal(extrapolated.trackState, 'extrapolated');

  const weirdState = normalizeTrack(rawTrack({ trackState: 'щось' }), 0, NOW);
  assert.equal(weirdState.trackState, 'observed');
});

test('normalizeTrack: траєкторія чиститься від некоректних і повторюваних точок', () => {
  const trajectory = [
    [48.1, 34.1],
    [48.1, 34.1], // дубль
    [10, 34.2], // поза межами
    'bad',
    [48.2],
    [48.2, 34.2],
    [null, null],
    [48.3, '34.3'],
  ];
  const t = normalizeTrack(rawTrack({ trajectory }), 0, NOW);
  assert.deepEqual(t.trajectory, [
    [48.1, 34.1],
    [48.2, 34.2],
    [48.3, 34.3],
  ]);
  assert.deepEqual(normalizeTrack(rawTrack({ trajectory: null }), 0, NOW).trajectory, []);
});

test('normalizeTrack: джерела очищуються, порожні місце і час оновлення', () => {
  const t = normalizeTrack(
    rawTrack({
      place: '   ',
      sources: ['kpszsu', ' kpszsu ', '', null, 'radar_top_ua'],
      updatedAt: null,
      lastSeenAt: null,
    }),
    7,
    NOW,
  );
  assert.equal(t.place, 'Місце невідоме');
  assert.deepEqual(t.sources, ['kpszsu', 'radar_top_ua']);
  assert.equal(t.updatedAt, NOW);
  assert.equal(t.firstSeenAt, Date.parse('2026-12-17T11:30:00.000Z'));

  const fallbackId = normalizeTrack(rawTrack({ id: undefined }), 4, NOW);
  assert.equal(fallbackId.id, 'track-4');

  const fromLastSeen = normalizeTrack(rawTrack({ updatedAt: null }), 0, NOW);
  assert.equal(fromLastSeen.updatedAt, fromLastSeen.lastSeenAt);
});

test('normalizeTracksPayload: статистика, фільтрація, _proxy', () => {
  const payload = {
    available: true,
    tracks: [
      rawTrack({ id: 'a', threatType: 'shahed', count: 3 }),
      rawTrack({ id: 'b', threatType: 'shahed', count: 2 }),
      rawTrack({ id: 'c', threatType: 'ballist', count: 1 }),
      rawTrack({ id: 'bad', lat: 0, lng: 0 }),
    ],
    launchers: [{ id: 'l1' }],
    updatedAt: '2026-12-17T11:57:00.000Z',
    _proxy: { fetchedAt: 1797500000000, stale: true, error: 'тайм-аут' },
  };
  const out = normalizeTracksPayload(payload, NOW);

  assert.equal(out.ok, true);
  assert.equal(out.tracks.length, 3);
  assert.equal(out.launchers.length, 1);
  assert.equal(out.stats.groups, 3);
  assert.equal(out.stats.totalUnits, 6);
  assert.deepEqual(out.stats.byType.shahed, { groups: 2, units: 5 });
  assert.deepEqual(out.stats.byType.ballist, { groups: 1, units: 1 });
  assert.deepEqual(out.stats.byType.raketa, { groups: 0, units: 0 });
  assert.equal(out.updatedAt, Date.parse('2026-12-17T11:57:00.000Z'));
  assert.equal(out.fetchedAt, 1797500000000);
  assert.equal(out.receivedAt, NOW);
  assert.equal(out.stale, true);
  assert.equal(out.proxyError, 'тайм-аут');

  assert.throws(() => normalizeTracksPayload({ available: true, tracks: 'nope' }, NOW));
  assert.throws(() => normalizeTracksPayload(null, NOW));

  const empty = createEmptyTracksSnapshot();
  assert.equal(empty.hasData, false);
  assert.equal(empty.stats.totalUnits, 0);
  assert.equal(empty.stats.groups, 0);
  for (const type of Object.keys(TARGET_TYPES)) {
    assert.deepEqual(empty.stats.byType[type], { groups: 0, units: 0 });
  }
});

test('sortTracksForList: порядок типів, кількість, свіжість', () => {
  const mk = (id, type, count, updatedAt) => ({ id, type, count, updatedAt });
  const sorted = sortTracksForList([
    mk('unk', 'unknown', 5, 300),
    mk('kab', 'kab', 4, 300),
    mk('rak', 'raketa', 1, 300),
    mk('sh1', 'shahed', 1, 500),
    mk('sh2', 'shahed', 3, 100),
    mk('sh3', 'shahed', 3, 200),
    mk('bal', 'ballist', 1, 300),
    mk('roz', 'rozved', 2, 300),
    mk('fpv', 'fpv', 2, 300),
  ]);
  assert.deepEqual(
    sorted.map((t) => t.id),
    ['sh3', 'sh2', 'sh1', 'bal', 'rak', 'kab', 'fpv', 'roz', 'unk'],
  );
});

test('живий зліпок /api/tracks: усі треки коректні та в межах України', () => {
  const live = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/tracks-live.json'), 'utf8'));
  assert.equal(live.available, true);
  const out = normalizeTracksPayload(live, NOW);
  assert.ok(out.tracks.length > 0);
  assert.equal(out.tracks.length, live.tracks.length, 'кожен реальний трек має пройти нормалізацію');
  assert.ok(out.stats.totalUnits >= out.stats.groups);
  const unitsSum = out.tracks.reduce((sum, t) => sum + t.count, 0);
  assert.equal(unitsSum, out.stats.totalUnits);
  const groupsSum = Object.values(out.stats.byType).reduce((sum, b) => sum + b.groups, 0);
  assert.equal(groupsSum, out.stats.groups);

  const seen = new Set();
  for (const t of out.tracks) {
    assert.ok(!seen.has(t.id), `дубль id ${t.id}`);
    seen.add(t.id);
    assert.ok(isPlausiblePoint(t.lat, t.lon), `точка ${t.id} поза Україною`);
    assert.ok(t.count >= 1);
    assert.equal(t.directional, t.heading != null);
    if (t.heading != null) assert.ok(t.heading >= 0 && t.heading < 360);
    for (const [lat, lon] of t.trajectory) {
      assert.ok(isPlausiblePoint(lat, lon), `точка траєкторії ${t.id} некоректна`);
    }
    assert.ok(t.opacity >= 0.35 && t.opacity <= 1);
  }

  // Порівнюємо з реальними даними: жодних вигаданих координат
  for (const raw of live.tracks) {
    const norm = out.tracks.find((t) => t.id === raw.id);
    assert.ok(norm, `трек ${raw.id} має бути присутній`);
    assert.equal(norm.lat, Number(raw.lat));
    assert.equal(norm.lon, Number(raw.lng));
    assert.equal(norm.count, raw.count);
    assert.equal(norm.type, normalizeThreatType(raw.threatType));
  }
});
