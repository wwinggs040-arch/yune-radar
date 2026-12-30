import { kyivParts } from '../lib/format.js';
import { freshness } from './freshness.js';

const MIN = 60000;
const key = 'yune:journal:2:';
const dayKey = (time) => {
  const { year, month, day } = kyivParts(time);
  return [year, month, day].map((n) => String(n).padStart(2, '0')).join('-');
};

export function daysAt(now) {
  const { year, month, day } = kyivParts(now);
  return Array.from({ length: 30 }, (_, i) => dayKey(Date.UTC(year, month - 1, day - 29 + i, 12)));
}

// One sample per observed minute. Compress adjacent identical states, never bridge gaps.
export function append(rows, minute, code) {
  const prev = rows.at(-1);
  if (prev && minute <= prev[1]) return false;
  if (prev && minute === prev[1] + 1 && code === prev[2]) prev[1] = minute;
  else rows.push([minute, minute, code]);
  return true;
}

export function createJournal(features) {
  const names = [...new Set(features.map((f) => f.properties.oblast))].sort((a, b) =>
    a.localeCompare(b, 'uk'),
  );
  const zones = features.map((f) => [f.properties.id, names.indexOf(f.properties.oblast)]);
  let last = -1,
    today,
    unavailable = false;
  function read(day) {
    try {
      const rows = JSON.parse(localStorage.getItem(key + day) || '[]');
      return rows.filter(
        (r) =>
          Array.isArray(r) &&
          Number.isInteger(r[0]) &&
          Number.isInteger(r[1]) &&
          r[1] >= r[0] &&
          r[1] - r[0] < 1500 &&
          typeof r[2] === 'string' &&
          r[2].length === names.length &&
          /^[012]+$/.test(r[2]),
      );
    } catch {
      unavailable = true;
      return [];
    }
  }
  function record(alerts, now = Date.now()) {
    if (
      freshness({ alerts }, now, globalThis.navigator?.onLine !== false).rows[0].status !== 'live' ||
      alerts.unmatched?.length
    )
      return;
    const minute = Math.floor(alerts.fetchedAt / MIN);
    if (minute === last) return;
    const day = dayKey(alerts.fetchedAt);
    const levels = names.map(() => 0);
    for (const [id, i] of zones) {
      const level = alerts.zones[id]?.level;
      if (level === 'red') levels[i] = 2;
      else if (level === 'yellow' && !levels[i]) levels[i] = 1;
    }
    try {
      if (day !== today) {
        const cutoff = daysAt(now)[0];
        for (const k of Object.keys(localStorage))
          if (k.startsWith(key) && k.slice(key.length) < cutoff) localStorage.removeItem(k);
        today = day;
      }
      const rows = read(day);
      if (append(rows, minute, levels.join(''))) localStorage.setItem(key + day, JSON.stringify(rows));
      last = minute;
    } catch {
      unavailable = true;
    }
  }
  return {
    names,
    record,
    read,
    get unavailable() {
      return unavailable;
    },
  };
}

export function summarize(rows, i) {
  let red = 0,
    total = 0,
    starts = 0,
    end = null,
    prev = null;
  for (const [from, to, code] of rows) {
    const n = to - from + 1,
      active = code[i] === '2';
    total += n;
    if (active) red += n;
    if (prev && prev.to + 1 === from && prev.active !== active) {
      if (active) starts++;
      else end = from * MIN;
    }
    prev = { to, active };
  }
  return { red, total, starts, end, pct: total ? Math.round((red * 100) / total) : null };
}
