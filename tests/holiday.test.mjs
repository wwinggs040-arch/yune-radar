import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NEWYEAR_GREETING_KEY,
  isNewYearSeason,
  markNewYearGreeted,
  newYearDateKey,
  newYearGreeting,
  newYearNumber,
  shouldGreetNewYear,
} from '../src/core/holiday.js';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    dump: () => Object.fromEntries(map),
  };
}

const IN_SEASON = Date.parse('2026-12-20T12:00:00Z');
const IN_SEASON_NEXT_DAY = Date.parse('2026-12-21T12:00:00Z');
const JAN_IN_SEASON = Date.parse('2027-01-10T12:00:00Z');
const OUT_SEASON_BEFORE = Date.parse('2026-12-10T12:00:00Z');
const OUT_SEASON_AFTER = Date.parse('2027-01-20T12:00:00Z');

test('isNewYearSeason: 15 грудня — 14 січня за Києвом', () => {
  assert.equal(isNewYearSeason(IN_SEASON), true);
  assert.equal(isNewYearSeason(JAN_IN_SEASON), true);
  assert.equal(isNewYearSeason(OUT_SEASON_BEFORE), false);
  assert.equal(isNewYearSeason(OUT_SEASON_AFTER), false);
  // 14 січня 23:30 за Києвом (21:30 UTC) — ще сезон; 15 січня 00:30 (22:30 UTC 14-го) — уже ні.
  assert.equal(isNewYearSeason(Date.parse('2027-01-14T21:30:00Z')), true);
  assert.equal(isNewYearSeason(Date.parse('2027-01-14T22:30:00Z')), false);
  // 14 грудня 23:30 за Києвом — ще не сезон; 15 грудня 00:30 — вже так.
  assert.equal(isNewYearSeason(Date.parse('2026-12-14T21:30:00Z')), false);
  assert.equal(isNewYearSeason(Date.parse('2026-12-14T22:30:00Z')), true);
});

test('newYearNumber і newYearGreeting: рік залежить від місяця', () => {
  assert.equal(newYearNumber(IN_SEASON), 2027);
  assert.equal(newYearNumber(JAN_IN_SEASON), 2027);
  assert.equal(newYearNumber(OUT_SEASON_BEFORE), null);
  const g = newYearGreeting(IN_SEASON);
  assert.equal(g.year, 2027);
  assert.equal(g.title, 'З Новим 2027 роком!');
  assert.match(g.text, /Yune RADAR/);
  assert.equal(newYearGreeting(OUT_SEASON_AFTER), null);
  assert.equal(newYearDateKey(IN_SEASON), '2026-12-20');
});

test('shouldGreetNewYear / markNewYearGreeted: привітання один раз на добу', () => {
  const storage = memoryStorage();
  assert.equal(shouldGreetNewYear(OUT_SEASON_BEFORE, storage), false);
  assert.equal(shouldGreetNewYear(IN_SEASON, storage), true);
  assert.equal(markNewYearGreeted(IN_SEASON, storage), '2026-12-20');
  assert.equal(storage.getItem(NEWYEAR_GREETING_KEY), '2026-12-20');
  assert.equal(shouldGreetNewYear(IN_SEASON, storage), false);
  assert.equal(shouldGreetNewYear(IN_SEASON_NEXT_DAY, storage), true);
});

test('shouldGreetNewYear: пошкоджене сховище не ламає привітання', () => {
  const badStorage = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
  };
  assert.equal(shouldGreetNewYear(IN_SEASON, badStorage), true);
  assert.doesNotThrow(() => markNewYearGreeted(IN_SEASON, badStorage));
});
