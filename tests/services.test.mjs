import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PollingService } from '../src/core/polling.js';
import { AlertsService } from '../src/core/alerts-service.js';
import { TracksService } from '../src/core/tracks-service.js';
import { BallisticService } from '../src/core/ballistic-service.js';
import { createAlertNormalizer } from '../src/core/alerts.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const zonesGeo = JSON.parse(fs.readFileSync(path.join(root, 'public/data/zones.geojson'), 'utf8'));
const normalizer = createAlertNormalizer(zonesGeo.features);
const liveAlerts = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/alerts-live.json'), 'utf8'));
const liveTracks = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/tracks-live.json'), 'utf8'));

const KREMENCHUK = 'Кременчуцький район|Полтавська область';
const POLTAVA = 'Полтавський район|Полтавська область';
const originalFetch = globalThis.fetch;

test.afterEach(() => {
  globalThis.fetch = originalFetch;
});

function alertsPayload(over = {}) {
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

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

// ─────────────────────────── PollingService ───────────────────────────

class DummyService extends PollingService {
  constructor(over = {}) {
    super({
      url: '/api/dummy',
      intervalMs: 100000,
      timeoutMs: 500,
      initialSnapshot: { hasData: false, loading: true, error: null, connection: 'connecting', items: [] },
      ...over,
    });
  }
  applyPayload(data) {
    this._setSnapshot({ hasData: true, loading: false, error: null, connection: 'live', items: data.items });
  }
}

test('PollingService: одночасні fetchNow об’єднуються в один запит', async () => {
  let calls = 0;
  let resolveFetch;
  globalThis.fetch = () => {
    calls += 1;
    return new Promise((resolve) => {
      resolveFetch = resolve;
    });
  };
  const service = new DummyService();
  const p1 = service.fetchNow();
  const p2 = service.fetchNow();
  assert.equal(p1, p2);
  assert.equal(service.snapshot.loading, true);
  assert.equal(calls, 1);

  resolveFetch(jsonResponse({ items: [1, 2, 3] }));
  await p1;
  assert.equal(calls, 1);
  assert.deepEqual(service.snapshot.items, [1, 2, 3]);
  assert.equal(service.snapshot.hasData, true);
  assert.equal(service.snapshot.loading, false);
  assert.equal(service.snapshot.error, null);
});

test('PollingService: передає заголовки, no-store та AbortSignal', async () => {
  let seen = null;
  globalThis.fetch = async (url, init) => {
    seen = { url, init };
    return jsonResponse({ items: [] });
  };
  const service = new DummyService();
  await service.fetchNow();
  assert.equal(seen.url, '/api/dummy');
  assert.equal(seen.init.headers.Accept, 'application/json');
  assert.equal(seen.init.cache, 'no-store');
  assert.ok(seen.init.signal instanceof AbortSignal);
});

test('PollingService: помилка не стирає останні дані, наступний запит відновлює стан', async () => {
  const updates = [];
  globalThis.fetch = async () => jsonResponse({ items: ['a'] });
  const service = new DummyService({ onUpdate: (s) => updates.push(s) });
  await service.fetchNow();
  assert.deepEqual(service.snapshot.items, ['a']);

  globalThis.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };
  await service.fetchNow();
  assert.deepEqual(service.snapshot.items, ['a'], 'старі дані зберігаються');
  assert.equal(service.snapshot.hasData, true);
  assert.equal(service.snapshot.error, 'Failed to fetch');
  assert.equal(service.snapshot.connection, 'offline');

  globalThis.fetch = async () => jsonResponse({ items: ['a', 'b'] });
  await service.fetchNow();
  assert.deepEqual(service.snapshot.items, ['a', 'b']);
  assert.equal(service.snapshot.connection, 'live');
  assert.equal(service.snapshot.error, null);
  assert.ok(updates.length >= 3);
});

test('PollingService: HTTP-помилка та не-JSON відповідь дають зрозумілу помилку', async () => {
  globalThis.fetch = async () => new Response('nope', { status: 502, headers: { 'Content-Type': 'text/plain' } });
  const service = new DummyService();
  await service.fetchNow();
  assert.match(service.snapshot.error, /HTTP 502/);
  assert.equal(service.snapshot.connection, 'offline');

  globalThis.fetch = async () => new Response('<html></html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
  await service.fetchNow();
  assert.match(service.snapshot.error, /HTTP 200/);
});

test('PollingService: тайм-аут через AbortController', async () => {
  globalThis.fetch = (url, { signal }) =>
    new Promise((_, reject) => {
      signal.addEventListener('abort', () => {
        const err = new Error('The operation was aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });
  const service = new DummyService({ timeoutMs: 25 });
  await service.fetchNow();
  assert.equal(service.snapshot.error, 'Джерело не відповідає (тайм-аут)');
  assert.equal(service.snapshot.connection, 'offline');
});

test('PollingService: refreshNow до старту нічого не робить', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return jsonResponse({ items: [] });
  };
  const service = new DummyService();
  await service.refreshNow();
  assert.equal(calls, 0);
  service.stop();
});

// ─────────────────────────── AlertsService ───────────────────────────

test('AlertsService: перший зліпок не сповіщає, нова червона тривога та відбій — сповіщають', () => {
  const updates = [];
  const events = [];
  const service = new AlertsService({
    normalizer,
    onUpdate: (s) => updates.push(s),
    onNewRed: (newRed, info) => events.push({ newRed, ...info }),
  });

  // 1. Перший зліпок із тривогою — без сповіщень (це не «нова» тривога)
  service.applyPayload(alertsPayload({ revision: 10, alertLevels: { [KREMENCHUK]: 'red' } }));
  assert.equal(service.snapshot.hasData, true);
  assert.equal(service.snapshot.connection, 'live');
  assert.equal(service.snapshot.loading, false);
  assert.equal(service.snapshot.error, null);
  assert.equal(service.snapshot.stats.redZones, 1);
  assert.equal(events.length, 0, 'перший знімок не має викликати onNewRed');
  assert.ok(updates.length >= 1);

  // 2. Додалася ще одна червона тривога — рівно один onNewRed
  service.applyPayload(alertsPayload({ revision: 11, alertLevels: { [KREMENCHUK]: 'red', [POLTAVA]: 'red' } }));
  assert.equal(events.length, 1);
  assert.equal(events[0].allClear, false);
  assert.equal(events[0].newRed.length, 1);
  assert.equal(events[0].newRed[0].name, 'Полтавський район');
  assert.equal(events[0].snapshot.stats.redZones, 2);

  // 3. Той самий стан — без нових подій
  service.applyPayload(alertsPayload({ revision: 12, alertLevels: { [KREMENCHUK]: 'red', [POLTAVA]: 'red' } }));
  assert.equal(events.length, 1);

  // 4. Усі червоні зникли (лишився жовтий) — відбій
  service.applyPayload(alertsPayload({ revision: 13, alertLevels: { [KREMENCHUK]: 'yellow' } }));
  assert.equal(events.length, 2);
  assert.equal(events[1].allClear, true);
  assert.equal(events[1].newRed.length, 0);
  assert.equal(service.snapshot.stats.redZones, 0);
  assert.equal(service.snapshot.stats.yellowZones, 1);

  // 5. Знову червона — нова тривога
  service.applyPayload(alertsPayload({ revision: 14, alertLevels: { [KREMENCHUK]: 'red' } }));
  assert.equal(events.length, 3);
  assert.equal(events[2].allClear, false);
  assert.equal(events[2].newRed.length, 1);
});

test('AlertsService: жовтий рівень і перехід yellow→red', () => {
  const events = [];
  const service = new AlertsService({
    normalizer,
    onNewRed: (newRed, info) => events.push({ ids: newRed.map((e) => e.id), ...info }),
  });
  service.applyPayload(alertsPayload({ revision: 1, alertLevels: { [KREMENCHUK]: 'yellow' } }));
  assert.equal(events.length, 0);

  service.applyPayload(alertsPayload({ revision: 2, alertLevels: { [KREMENCHUK]: 'red' } }));
  assert.equal(events.length, 1);
  assert.equal(events[0].allClear, false);
  assert.equal(events[0].ids.length, 1);
});

test('AlertsService: запізніла ревізія ігнорується, рівна — приймається', () => {
  const updates = [];
  const service = new AlertsService({ normalizer, onUpdate: (s) => updates.push(s) });
  service.applyPayload(alertsPayload({ revision: 100, alertLevels: { [KREMENCHUK]: 'red', [POLTAVA]: 'red' } }));
  const countAfterFirst = updates.length;

  service.applyPayload(alertsPayload({ revision: 99, alertLevels: { [KREMENCHUK]: 'red' } }));
  assert.equal(updates.length, countAfterFirst, 'старіша ревізія не оновлює стан');
  assert.equal(service.snapshot.stats.redZones, 2);

  service.applyPayload(alertsPayload({ revision: 100, alertLevels: { [KREMENCHUK]: 'red', [POLTAVA]: 'red' } }));
  assert.equal(updates.length, countAfterFirst + 1, 'однакова ревізія приймається');
});

test('AlertsService: _proxy.stale → connection stale; наступний свіжий зліпок → live', () => {
  const service = new AlertsService({ normalizer });
  service.applyPayload(
    alertsPayload({
      revision: 5,
      alertLevels: { [KREMENCHUK]: 'red' },
      _proxy: { stale: true, error: 'Джерело не відповідає', fetchedAt: 1797500000000 },
    }),
  );
  assert.equal(service.snapshot.connection, 'stale');
  assert.equal(service.snapshot.stale, true);
  assert.equal(service.snapshot.proxyError, 'Джерело не відповідає');
  assert.equal(service.snapshot.fetchedAt, 1797500000000);
  assert.equal(service.snapshot.hasData, true);

  service.applyPayload(alertsPayload({ revision: 5, alertLevels: { [KREMENCHUK]: 'red' } }));
  assert.equal(service.snapshot.connection, 'live');
  assert.equal(service.snapshot.stale, false);
  assert.equal(service.snapshot.proxyError, null);
});

test('AlertsService: пауза автоматичного контролю зберігає останній офіційний зліпок', () => {
  const service = new AlertsService({ normalizer });
  service.applyPayload(alertsPayload({ revision: 7, alertLevels: { [KREMENCHUK]: 'red' } }));
  assert.equal(service.snapshot.paused, false);

  // Під час паузи джерело може надіслати порожні рівні — не втрачаємо дані
  service.applyPayload(
    alertsPayload({
      revision: 8,
      alertLevels: {},
      automaticControl: { paused: true },
    }),
  );
  assert.equal(service.snapshot.paused, true);
  assert.equal(service.snapshot.entries.length, 1);
  assert.equal(service.snapshot.stats.redZones, 1);
  assert.equal(service.snapshot.connection, 'live');

  // Пауза + застарілий проксі-кеш → stale
  service.applyPayload(
    alertsPayload({
      revision: 8,
      automaticControl: { paused: true },
      _proxy: { stale: true, error: 'тайм-аут', fetchedAt: 123 },
    }),
  );
  assert.equal(service.snapshot.paused, true);
  assert.equal(service.snapshot.stale, true);
  assert.equal(service.snapshot.connection, 'live', 'для paused-знімка connection лишається live');

  // Пауза знята — приймається новий зліпок
  service.applyPayload(alertsPayload({ revision: 9, alertLevels: { [POLTAVA]: 'red' }, automaticControl: { paused: false } }));
  assert.equal(service.snapshot.paused, false);
  assert.equal(service.snapshot.entries.length, 1);
  assert.equal(service.snapshot.entries[0].name, 'Полтавський район');
});

test('AlertsService: некоректний payload кидає помилку, handleError зберігає дані', () => {
  const service = new AlertsService({ normalizer });
  assert.throws(() => service.applyPayload({ foo: 1 }), /некоректні дані/);
  assert.throws(() => service.applyPayload(null));

  service.applyPayload(alertsPayload({ revision: 3, alertLevels: { [KREMENCHUK]: 'red' } }));
  service.handleError(new Error('Джерело не відповідає (тайм-аут)'));
  assert.equal(service.snapshot.connection, 'offline');
  assert.equal(service.snapshot.stale, true);
  assert.equal(service.snapshot.error, 'Джерело не відповідає (тайм-аут)');
  assert.equal(service.snapshot.entries.length, 1, 'дані не зникають при помилці');
  assert.equal(service.snapshot.hasData, true);
});

test('AlertsService: живий зліпок RadarUA проходить без помилок', () => {
  const service = new AlertsService({ normalizer });
  service.applyPayload({ ...liveAlerts, _proxy: { fetchedAt: Date.now(), stale: false, error: null } });
  assert.equal(service.snapshot.hasData, true);
  assert.equal(service.snapshot.connection, 'live');
  assert.ok(service.snapshot.stats.redZones > 0);
  assert.ok(service.snapshot.entries.length > 0);
});

// ─────────────────────────── TracksService ───────────────────────────

test('TracksService: валідний payload, stale-проксі та помилка', () => {
  const updates = [];
  const service = new TracksService({ onUpdate: (s) => updates.push(s) });
  assert.equal(service.snapshot.hasData, false);

  service.applyPayload({
    ...liveTracks,
    _proxy: { fetchedAt: 1797500000000, stale: false, error: null },
  });
  const snap = service.snapshot;
  assert.equal(snap.hasData, true);
  assert.equal(snap.loading, false);
  assert.equal(snap.connection, 'live');
  assert.equal(snap.error, null);
  assert.equal(snap.tracks.length, liveTracks.tracks.length);
  assert.equal(snap.fetchedAt, 1797500000000);
  assert.equal(snap.stats.groups, liveTracks.tracks.length);
  assert.ok(snap.stats.totalUnits >= snap.stats.groups);

  service.applyPayload({
    ...liveTracks,
    _proxy: { fetchedAt: 1797500005000, stale: true, error: 'Джерело не відповідає' },
  });
  assert.equal(service.snapshot.connection, 'stale');
  assert.equal(service.snapshot.stale, true);
  assert.equal(service.snapshot.proxyError, 'Джерело не відповідає');
  assert.equal(service.snapshot.fetchedAt, 1797500005000);

  assert.throws(() => service.applyPayload({ available: false, tracks: [] }), /недоступне/);
  assert.throws(() => service.applyPayload({ tracks: [] }), /недоступне/);

  service.handleError(new Error('Failed to fetch'));
  assert.equal(service.snapshot.connection, 'offline');
  assert.equal(service.snapshot.stale, true);
  assert.equal(service.snapshot.error, 'Failed to fetch');
  assert.equal(service.snapshot.tracks.length, liveTracks.tracks.length, 'треки не зникають');
  assert.ok(updates.length >= 3);
});

test('TracksService: порожній список цілей — це валідні дані (available: true)', () => {
  const service = new TracksService();
  service.applyPayload({ available: true, tracks: [], launchers: [] });
  assert.equal(service.snapshot.hasData, true);
  assert.equal(service.snapshot.connection, 'live');
  assert.equal(service.snapshot.tracks.length, 0);
  assert.equal(service.snapshot.stats.totalUnits, 0);
});

// ─────────────────────────── BallisticService ───────────────────────────

test('BallisticService: активація спрацьовує лише на перехід false→true після першого знімка', () => {
  const activations = [];
  const updates = [];
  const service = new BallisticService({ onUpdate: (s) => updates.push(s), onActivated: (s) => activations.push(s) });

  assert.equal(service.snapshot.hasData, false);
  assert.equal(service.snapshot.active, false);

  // Перший знімок active:true — без onActivated (немає попереднього стану)
  service.applyPayload({ active: true, kind: 'mig', text: 'Зліт МіГ-31', updatedAt: '2026-12-17T11:50:00.000Z' });
  assert.equal(service.snapshot.active, true);
  assert.equal(service.snapshot.kind, 'mig');
  assert.equal(service.snapshot.text, 'Зліт МіГ-31');
  assert.equal(service.snapshot.connection, 'live');
  assert.equal(service.snapshot.updatedAt, Date.parse('2026-12-17T11:50:00.000Z'));
  assert.equal(activations.length, 0);

  // Повторно active:true — без повторної активації
  service.applyPayload({ active: true, kind: 'mig', text: 'Зліт МіГ-31' });
  assert.equal(activations.length, 0);

  // false → true — активація
  service.applyPayload({ active: false });
  assert.equal(service.snapshot.active, false);
  assert.equal(service.snapshot.kind, null);
  service.applyPayload({ active: true, kind: 'ballistic', text: 'Загроза балістики', message: '' });
  assert.equal(activations.length, 1);
  assert.equal(activations[0].kind, 'ballistic');
  assert.equal(activations[0].text, 'Загроза балістики');

  // stale-проксі
  service.applyPayload({ active: true, _proxy: { stale: true, error: 'тайм-аут' } });
  assert.equal(service.snapshot.connection, 'stale');
  assert.equal(service.snapshot.stale, true);

  assert.throws(() => service.applyPayload(null), /некоректні дані/);
  assert.throws(() => service.applyPayload({ active: 'yes' }), /некоректні дані/);

  service.handleError(new Error('Failed to fetch'));
  assert.equal(service.snapshot.connection, 'offline');
  assert.equal(service.snapshot.stale, true);
  assert.equal(service.snapshot.active, true, 'останній відомий стан не змінюється');
  assert.ok(updates.length > 0);
});
