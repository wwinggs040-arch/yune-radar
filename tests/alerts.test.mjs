import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  alertSnapshotsEqual,
  createAlertNormalizer,
  createEmptyAlertsSnapshot,
  normalizeAlerts,
  normalizeName,
} from '../src/core/alerts.js';
import { ALERT_LEVEL_META, ALERT_TYPE_LABELS } from '../src/data/meta.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const zonesGeo = JSON.parse(fs.readFileSync(path.join(root, 'public/data/zones.geojson'), 'utf8'));
const ZONES = zonesGeo.features;
const normalizer = createAlertNormalizer(ZONES);

const POLTAVA_RAIONS = ZONES.filter((z) => z.properties.oblast === 'Полтавська область').map((z) => z.properties.id);
const KYIV_OBLAST_RAIONS = ZONES.filter((z) => z.properties.oblast === 'Київська область').map((z) => z.properties.id);
const LUHANSK_RAIONS = ZONES.filter((z) => z.properties.oblast === 'Луганська область').map((z) => z.properties.id);

const KREMENCHUK = 'Кременчуцький район|Полтавська область';
const POLTAVA = 'Полтавський район|Полтавська область';
const MYRHOROD = 'Миргородський район|Полтавська область';
const BUCHA = 'Бучанський район|Київська область';
const BORYSPIL = 'Бориспільський район|Київська область';
const NIKOPOL = 'Нікопольський район|Дніпропетровська область';

function payload(over = {}) {
  return {
    alertedRaions: [],
    alertedOblasts: [],
    alertLevels: {},
    officialDetails: [],
    revision: 1,
    lastUpdated: '2026-12-17T12:00:00.000Z',
    automaticControl: { paused: false },
    ...over,
  };
}

function zoneIdOf(key) {
  const resolved = normalizer.resolveKey(key);
  assert.ok(resolved, `key should resolve: ${key}`);
  return resolved.zone.id;
}

test('normalizeName: регістр, апострофи, пробіли', () => {
  assert.equal(normalizeName('  Мар’їнський   РАЙОН '), "мар'їнський район");
  assert.equal(normalizeName('Камʼянське'), "кам'янське");
  assert.equal(normalizeName(null), '');
});

test('normalizer: ключі районів, областей і міст', () => {
  const raion = normalizer.resolveKey(KREMENCHUK);
  assert.equal(raion.type, 'raion');
  assert.equal(raion.zone.name, 'Кременчуцький район');

  // Район без області, якщо назва унікальна
  assert.equal(normalizer.resolveKey('Кременчуцький район').zone.id, raion.zone.id);

  const oblast = normalizer.resolveKey('Полтавська область');
  assert.equal(oblast.type, 'oblast');
  assert.equal(oblast.oblast, 'Полтавська область');
  assert.equal(oblast.zones.length, POLTAVA_RAIONS.length);

  const kyiv = normalizer.resolveKey('м. Київ');
  assert.equal(kyiv.type, 'city');
  assert.equal(kyiv.zone.id, 'UA-30');
  assert.equal(normalizer.resolveKey('Київ').zone.id, 'UA-30');
  assert.equal(normalizer.resolveKey('м. Севастополь').zone.id, 'UA-40');

  // Громада з "та ..." зіставляється з районом за координатами міста
  const nikopol = normalizer.resolveKey('м. Нікополь та Нікопольська територіальна громада');
  assert.ok(nikopol?.zone, 'Нікопольська громада має зіставлятися з зоною');
  assert.equal(nikopol.zone.id, zoneIdOf(NIKOPOL));

  assert.equal(normalizer.resolveKey('Атлантида'), null);
  assert.equal(normalizer.resolveKey(''), null);
});

test('normalizeAlerts: порожні дані', () => {
  const snap = normalizeAlerts(payload(), normalizer);
  assert.deepEqual(snap.entries, []);
  assert.deepEqual(snap.zones, {});
  assert.deepEqual(snap.stats, {
    redZones: 0,
    yellowZones: 0,
    totalActiveZones: 0,
    entriesRed: 0,
    entriesYellow: 0,
    totalEntries: 0,
  });
  assert.equal(snap.stale, false);
  assert.equal(snap.paused, false);
  assert.equal(snap.updatedAt, Date.parse('2026-12-17T12:00:00.000Z'));
});

test('normalizeAlerts: alertedRaions не перезаписує жовтий рівень із alertLevels, але додає відсутні як red', () => {
  const snap = normalizeAlerts(
    payload({
      alertLevels: {
        [KREMENCHUK]: 'red',
        [POLTAVA]: 'yellow',
        [MYRHOROD]: 'yellow',
      },
      alertedRaions: [KREMENCHUK, POLTAVA, MYRHOROD, BUCHA],
    }),
    normalizer,
  );

  assert.equal(snap.zones[zoneIdOf(KREMENCHUK)].level, 'red');
  assert.equal(snap.zones[zoneIdOf(POLTAVA)].level, 'yellow');
  assert.equal(snap.zones[zoneIdOf(MYRHOROD)].level, 'yellow', 'alertedRaions не робить жовтий район червоним');
  assert.equal(snap.zones[zoneIdOf(BUCHA)].level, 'red', 'район поза alertLevels додається як червоний');
  assert.equal(snap.stats.redZones, 2);
  assert.equal(snap.stats.yellowZones, 2);
  assert.equal(snap.stats.entriesRed, 2);
  assert.equal(snap.stats.entriesYellow, 2);
  assert.equal(snap.stats.totalEntries, 4);

  // червоні — першими
  assert.deepEqual(snap.entries.map((e) => e.level), ['red', 'red', 'yellow', 'yellow']);
  const yellow = snap.entries.find((e) => e.name === 'Полтавський район');
  assert.equal(yellow.level, 'yellow');
  assert.equal(yellow.oblast, 'Полтавська область');
  assert.equal(yellow.scope, 'raion');
  assert.equal(yellow.zoneId, zoneIdOf(POLTAVA));
  assert.deepEqual(yellow.zoneIds, [zoneIdOf(POLTAVA)]);
  assert.equal(yellow.alertLabel, ALERT_LEVEL_META.yellow.label);
  assert.equal(yellow.startedAt, null);

  const red = snap.entries.find((e) => e.name === 'Кременчуцький район');
  assert.equal(red.id, `zone:${zoneIdOf(KREMENCHUK)}`);
  assert.equal(red.alertType, 'AIR');
  assert.equal(red.alertLabel, ALERT_TYPE_LABELS.AIR);
});

test('normalizeAlerts: некоректні рівні ігноруються, невідомі ключі потрапляють в unmatched', () => {
  const snap = normalizeAlerts(
    payload({
      alertLevels: {
        [KREMENCHUK]: 'orange',
        'Невідома зона': 'red',
        [POLTAVA]: 'yellow',
      },
    }),
    normalizer,
  );
  assert.equal(snap.entries.length, 1);
  assert.equal(snap.entries[0].name, 'Полтавський район');
  assert.deepEqual(snap.unmatched, ['Невідома зона']);
});

test('normalizeAlerts: червона область розгортається на всі райони та поглинає райони того ж рівня', () => {
  const snap = normalizeAlerts(
    payload({
      alertLevels: {
        'Київська область': 'red',
        [BUCHA]: 'red',
        [BORYSPIL]: 'yellow',
      },
    }),
    normalizer,
  );

  assert.equal(KYIV_OBLAST_RAIONS.length, 7);
  for (const id of KYIV_OBLAST_RAIONS) {
    assert.equal(snap.zones[id]?.level, 'red', `район ${id} має бути червоним`);
  }
  // Київ — окремий регіон, він не входить у Київську область
  assert.equal(snap.zones['UA-30'], undefined);

  assert.equal(snap.entries.length, 1, 'райони не дублюються, якщо область уже червона');
  const entry = snap.entries[0];
  assert.equal(entry.scope, 'oblast');
  assert.equal(entry.name, 'Київська область');
  assert.equal(entry.zoneId, null);
  assert.deepEqual([...entry.zoneIds].sort(), [...KYIV_OBLAST_RAIONS].sort());
  assert.equal(snap.stats.redZones, KYIV_OBLAST_RAIONS.length);
  assert.equal(snap.stats.yellowZones, 0);
  assert.equal(snap.stats.entriesRed, 1);
  assert.equal(snap.stats.entriesYellow, 0);
});

test('normalizeAlerts: жовта область + червоний район → видно обидва записи, район червоний', () => {
  const snap = normalizeAlerts(
    payload({
      alertLevels: {
        'Полтавська область': 'yellow',
        [KREMENCHUK]: 'red',
      },
    }),
    normalizer,
  );

  for (const id of POLTAVA_RAIONS) {
    const level = snap.zones[id]?.level;
    assert.ok(level === 'yellow' || level === 'red', `район ${id} має мати рівень`);
  }
  assert.equal(snap.zones[zoneIdOf(KREMENCHUK)].level, 'red');
  assert.equal(snap.zones[zoneIdOf(KREMENCHUK)].via[0], 'raion');
  assert.equal(snap.stats.redZones, 1);
  assert.equal(snap.stats.yellowZones, POLTAVA_RAIONS.length - 1);
  assert.equal(snap.stats.totalActiveZones, POLTAVA_RAIONS.length);
  assert.equal(snap.entries.length, 2);

  const oblast = snap.entries.find((e) => e.scope === 'oblast');
  const raion = snap.entries.find((e) => e.scope === 'raion');
  assert.equal(oblast.level, 'yellow');
  assert.equal(oblast.alertLabel, ALERT_LEVEL_META.yellow.label);
  assert.equal(raion.level, 'red');
  assert.equal(raion.name, 'Кременчуцький район');
  // червоний запис — перший
  assert.equal(snap.entries[0].level, 'red');
});

test('normalizeAlerts: alertedRaions та alertedOblasts працюють навіть без alertLevels', () => {
  const snap = normalizeAlerts(
    payload({
      alertedRaions: [KREMENCHUK],
      alertedOblasts: ['Луганська область'],
    }),
    normalizer,
  );

  assert.equal(snap.zones[zoneIdOf(KREMENCHUK)].level, 'red');
  for (const id of LUHANSK_RAIONS) assert.equal(snap.zones[id]?.level, 'red');
  assert.equal(snap.stats.redZones, LUHANSK_RAIONS.length + 1);
  assert.equal(snap.entries.length, 2);
  assert.equal(snap.entries[0].scope, 'oblast');
  assert.equal(snap.entries[0].name, 'Луганська область');
  assert.equal(snap.entries[1].name, 'Кременчуцький район');
});

test('normalizeAlerts: міські зони Києва та Севастополя', () => {
  const snap = normalizeAlerts(
    payload({
      alertLevels: { 'м. Київ': 'red', 'м. Севастополь': 'yellow' },
    }),
    normalizer,
  );
  assert.equal(snap.zones['UA-30'].level, 'red');
  assert.equal(snap.zones['UA-40'].level, 'yellow');
  assert.equal(snap.entries.length, 2);
  const kyiv = snap.entries.find((e) => e.id === 'zone:UA-30');
  const sev = snap.entries.find((e) => e.id === 'zone:UA-40');
  assert.equal(kyiv.name, 'м. Київ');
  assert.equal(kyiv.scope, 'city');
  assert.equal(kyiv.zoneId, 'UA-30');
  assert.equal(kyiv.oblast, 'м. Київ');
  assert.equal(sev.name, 'м. Севастополь');
  assert.equal(sev.scope, 'city');
  assert.equal(sev.oblast, 'м. Севастополь');

  // Псевдонім без "м." веде до тієї ж зони
  const alias = normalizeAlerts(payload({ alertLevels: { Київ: 'red' } }), normalizer);
  assert.equal(alias.zones['UA-30'].level, 'red');
  assert.equal(alias.entries.length, 1);
});

test('normalizeAlerts: officialDetails дають тип тривоги та час початку', () => {
  const createdArt = '2026-12-17T09:00:00.000Z';
  const createdAir = '2026-12-17T10:15:00.000Z';
  const snap = normalizeAlerts(
    payload({
      alertLevels: { [KREMENCHUK]: 'red', [POLTAVA]: 'red', [MYRHOROD]: 'yellow' },
      officialDetails: [
        {
          regionName: 'Кременчуцький район',
          activeAlerts: [
            {
              type: 'ARTILLERY',
              activeAlertLevels: [{ alertLevel: 'red', createdAt: createdArt }],
            },
          ],
        },
        {
          regionName: 'Полтавський район',
          activeAlerts: [
            {
              type: 'ARTILLERY',
              activeAlertLevels: [{ alertLevel: 'red', createdAt: createdArt }],
            },
            {
              type: 'AIR',
              activeAlertLevels: [
                { alertLevel: 'red', createdAt: '2026-12-17T10:45:00.000Z' },
                { alertLevel: 'red', createdAt: createdAir },
              ],
            },
          ],
        },
        {
          regionName: 'Миргородський район',
          activeAlerts: [
            { type: 'AIR', activeAlertLevels: [{ alertLevel: 'yellow', createdAt: createdAir }] },
          ],
        },
      ],
    }),
    normalizer,
  );

  const krem = snap.entries.find((e) => e.name === 'Кременчуцький район');
  assert.equal(krem.alertType, 'ARTILLERY');
  assert.equal(krem.alertLabel, 'Артилерійський обстріл');
  assert.equal(krem.startedAt, Date.parse(createdArt));

  // AIR має вищий пріоритет за ARTILLERY; час початку — найраніший серед AIR
  const pol = snap.entries.find((e) => e.name === 'Полтавський район');
  assert.equal(pol.alertType, 'AIR');
  assert.equal(pol.alertLabel, 'Повітряна тривога');
  assert.equal(pol.startedAt, Date.parse(createdAir));

  const myr = snap.entries.find((e) => e.name === 'Миргородський район');
  assert.equal(myr.level, 'yellow');
  assert.equal(myr.alertLabel, ALERT_LEVEL_META.yellow.label);
  assert.equal(myr.startedAt, Date.parse(createdAir));
});

test('normalizeAlerts: деталі громади "м. Нікополь та ..." застосовуються до Нікопольського району', () => {
  const created = '2026-12-17T09:56:47.460Z';
  const nikopolId = zoneIdOf(NIKOPOL);
  const snap = normalizeAlerts(
    payload({
      alertLevels: { [NIKOPOL]: 'red' },
      officialDetails: [
        {
          regionName: 'м. Нікополь та Нікопольська територіальна громада',
          activeAlerts: [
            { type: 'AIR', activeAlertLevels: [{ alertLevel: 'red', createdAt: created }] },
          ],
        },
      ],
    }),
    normalizer,
  );
  const entry = snap.entries.find((e) => e.zoneId === nikopolId);
  assert.ok(entry);
  assert.equal(entry.startedAt, Date.parse(created));
  assert.equal(entry.alertType, 'AIR');
});

test('normalizeAlerts: ключ самої громади зіставляється з раионом', () => {
  const created = '2026-12-17T09:56:47.460Z';
  const nikopolId = zoneIdOf(NIKOPOL);
  const snap = normalizeAlerts(
    payload({
      alertLevels: { 'м. Нікополь та Нікопольська територіальна громада': 'red' },
      officialDetails: [
        {
          regionName: 'м. Нікополь та Нікопольська територіальна громада',
          activeAlerts: [
            { type: 'AIR', activeAlertLevels: [{ alertLevel: 'red', createdAt: created }] },
          ],
        },
      ],
    }),
    normalizer,
  );
  assert.equal(snap.zones[nikopolId]?.level, 'red');
  assert.equal(snap.entries.length, 1);
  assert.equal(snap.entries[0].zoneId, nikopolId);
  assert.equal(snap.entries[0].name, 'м. Нікополь');
  assert.equal(snap.entries[0].startedAt, Date.parse(created));
});

test('normalizeAlerts: _proxy, paused та lastUpdated', () => {
  const fetchedAt = 1797500000000;
  const snap = normalizeAlerts(
    payload({
      alertLevels: { [KREMENCHUK]: 'red' },
      automaticControl: { paused: true },
      _proxy: { stale: true, error: 'Джерело не відповідає', fetchedAt },
    }),
    normalizer,
  );
  assert.equal(snap.stale, true);
  assert.equal(snap.proxyError, 'Джерело не відповідає');
  assert.equal(snap.paused, true);
  assert.equal(snap.fetchedAt, fetchedAt);
  assert.equal(snap.receivedAt, snap.generatedAt);
  assert.ok(snap.receivedAt > 0);
});

test('createEmptyAlertsSnapshot та alertSnapshotsEqual', () => {
  const empty = createEmptyAlertsSnapshot();
  assert.equal(empty.hasData, false);
  assert.equal(empty.loading, true);
  assert.equal(empty.stats.totalEntries, 0);

  const a = normalizeAlerts(payload({ alertLevels: { [KREMENCHUK]: 'red' } }), normalizer);
  const b = normalizeAlerts(payload({ alertLevels: { [KREMENCHUK]: 'red' } }), normalizer);
  const c = normalizeAlerts(payload({ alertLevels: { [KREMENCHUK]: 'yellow' } }), normalizer);
  assert.equal(alertSnapshotsEqual(a, b), true);
  assert.equal(alertSnapshotsEqual(a, c), false);
  assert.equal(alertSnapshotsEqual(a, empty), false);
});

test('живий зліпок RadarUA: інваріанти нормалізації', () => {
  const live = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/alerts-live.json'), 'utf8'));
  const snap = normalizeAlerts(live, normalizer);
  const zoneIds = new Set(ZONES.map((z) => z.properties.id));

  assert.equal(snap.ok, true);
  assert.ok(snap.stats.redZones > 0, 'у зліпку є активні тривоги');
  assert.equal(snap.stats.totalEntries, snap.entries.length);
  assert.equal(snap.stats.entriesRed + snap.stats.entriesYellow, snap.entries.length);
  assert.equal(snap.stats.totalActiveZones, snap.stats.redZones + snap.stats.yellowZones);
  assert.equal(snap.stats.redZones + snap.stats.yellowZones, Object.keys(snap.zones).length);
  assert.equal(snap.fetchedAt, snap.generatedAt);
  assert.equal(snap.revision, live.revision);
  assert.deepEqual(snap.unmatched, [], `невідомі ключі: ${snap.unmatched.join(', ')}`);

  const ids = new Set();
  const rank = { yellow: 1, red: 2 };
  for (const entry of snap.entries) {
    assert.ok(!ids.has(entry.id), `дубль id: ${entry.id}`);
    ids.add(entry.id);
    assert.ok(entry.level === 'red' || entry.level === 'yellow');
    assert.ok(['oblast', 'raion', 'city'].includes(entry.scope));
    assert.ok(entry.zoneIds.length > 0, `entry ${entry.id} без зон`);
    for (const id of entry.zoneIds) {
      assert.ok(zoneIds.has(id), `невідома зона ${id}`);
      assert.ok(zoneIds.size > 0);
      // рівень зони не нижчий за рівень запису
      assert.ok(
        rank[snap.zones[id]?.level] >= rank[entry.level],
        `зона ${id} нижча за запис ${entry.id}`,
      );
    }
    if (entry.scope !== 'oblast') {
      assert.ok(entry.zoneId);
    }
  }

  // Жоден район не дублює область того ж або вищого рівня
  const oblastCover = new Map();
  for (const entry of snap.entries) {
    if (entry.scope !== 'oblast') continue;
    for (const id of entry.zoneIds) {
      oblastCover.set(id, Math.max(oblastCover.get(id) || 0, rank[entry.level]));
    }
  }
  for (const entry of snap.entries) {
    if (entry.scope === 'oblast') continue;
    const cover = oblastCover.get(entry.zoneId) || 0;
    assert.ok(cover < rank[entry.level], `район ${entry.name} дублює область`);
  }

  // Записи червоних — попереду жовтих (в межах рівня — області перед районами)
  for (let i = 1; i < snap.entries.length; i += 1) {
    const prev = snap.entries[i - 1];
    const cur = snap.entries[i];
    assert.ok(rank[prev.level] >= rank[cur.level], 'порядок рівнів');
  }
});
