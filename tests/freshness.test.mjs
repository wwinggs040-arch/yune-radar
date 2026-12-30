import test from 'node:test';
import assert from 'node:assert/strict';
import { freshness } from '../src/core/freshness.js';

const now = 1000000;
const live = { hasData: true, connection: 'live', fetchedAt: now };
const state = { alerts: live, tracks: live, ballistic: live };
test('LIVE потребує всіх трьох джерел', () => {
  assert.equal(freshness(state, now, true).connection, 'live');
  assert.equal(freshness({ ...state, ballistic: null }, now, true).connection, 'connecting');
  for (const key of Object.keys(state)) {
    for (const patch of [{ stale: true }, { fetchedAt: now - 100000 }, { connection: 'offline' }]) {
      assert.equal(freshness({ ...state, [key]: { ...live, ...patch } }, now, true).connection, 'stale');
    }
  }
});
test('пауза джерела й втрата мережі', () => {
  assert.equal(freshness({ ...state, alerts: { ...live, paused: true } }, now, true).connection, 'stale');
  assert.equal(freshness(state, now, false).connection, 'offline');
});
