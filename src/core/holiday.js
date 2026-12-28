/**
 * Новорічні великодки: сезон, привітання та збереження факту привітання.
 * Дати рахуються за київським часом.
 */
import { kyivParts } from '../lib/format.js';

export const NEWYEAR_GREETING_KEY = 'yune-radar:newyear:last-greeting';

/** Святковий сезон: 15 грудня — 14 січня включно (за Києвом). */
export function isNewYearSeason(now = Date.now()) {
  const p = kyivParts(Number(now));
  if (!Number.isFinite(p.month)) return false;
  if (p.month === 12 && p.day >= 15) return true;
  if (p.month === 1 && p.day <= 14) return true;
  return false;
}

/** Рік, який святкуємо: у грудні — наступний, у січні — поточний. */
export function newYearNumber(now = Date.now()) {
  if (!isNewYearSeason(now)) return null;
  const p = kyivParts(Number(now));
  return p.month === 12 ? p.year + 1 : p.year;
}

export function newYearDateKey(now = Date.now()) {
  const p = kyivParts(Number(now));
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function newYearGreeting(now = Date.now()) {
  const year = newYearNumber(now);
  if (!year) return null;
  return {
    year,
    title: `З Новим ${year} роком!`,
    text: 'Yune RADAR вітає тебе! Нехай небо буде мирним, а тривоги — лише навчальними. Бережи себе та близьких ♡',
  };
}

/** Чи час вітати сьогодні (один раз на добу). */
export function shouldGreetNewYear(now = Date.now(), storage = globalThis.localStorage) {
  if (!isNewYearSeason(now)) return false;
  try {
    return storage?.getItem?.(NEWYEAR_GREETING_KEY) !== newYearDateKey(now);
  } catch {
    return true;
  }
}

export function markNewYearGreeted(now = Date.now(), storage = globalThis.localStorage) {
  try {
    storage?.setItem?.(NEWYEAR_GREETING_KEY, newYearDateKey(now));
  } catch {
    /* ignore */
  }
  return newYearDateKey(now);
}
