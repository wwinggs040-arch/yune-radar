import test from 'node:test';
import assert from 'node:assert/strict';
import { append, daysAt, summarize, createJournal } from '../src/core/journal.js';

test('compress minutes, skip duplicates and never infer an all-clear across a gap', () => {
  const rows = [];
  for (const [m, s] of [
    [1, '0'],
    [2, '2'],
    [2, '0'],
    [3, '2'],
    [7, '0'],
  ])
    append(rows, m, s);
  assert.deepEqual(rows, [
    [1, 1, '0'],
    [2, 3, '2'],
    [7, 7, '0'],
  ]);
  assert.deepEqual(summarize(rows, 0), { red: 2, total: 4, starts: 1, end: null, pct: 50 });
  append(rows, 8, '2');
  append(rows, 9, '1');
  assert.equal(summarize(rows, 0).end, 540000);
});
test('Kyiv calendar crosses year and DST boundaries', () => {
  const days = daysAt(Date.parse('2026-12-31T22:30Z'));
  assert.equal(days[29], '2027-01-01');
  assert.equal(days[0], '2026-12-03');
  assert.equal(new Set(daysAt(Date.parse('2026-10-26T06:00Z'))).size, 30);
});
test('record only fresh, mapped readings and take highest district level', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k), setItem: (k, v) => store.set(k, v) };
  const journal = createJournal(['a', 'b'].map((id) => ({ properties: { id, oblast: 'Тест' } })));
  const now = Date.now(),
    day = daysAt(now)[29];
  const snap = { hasData: true, fetchedAt: now, zones: { a: { level: 'red' }, b: { level: 'yellow' } } };
  for (const patch of [
    { stale: true },
    { paused: true },
    { fetchedAt: now - 60000 },
    { unmatched: ['unknown'] },
    { connection: 'offline' },
  ])
    journal.record({ ...snap, ...patch }, now);
  assert.equal(journal.read(day).length, 0);
  journal.record(snap, now);
  assert.equal(journal.read(day)[0][2], '2');
  delete globalThis.localStorage;
});
