import { CARDINALS } from '../data/meta.js';

const KYIV_TZ = 'Europe/Kyiv';

const MONTHS_GEN = [
  'січня', 'лютого', 'березня', 'квітня', 'травня', 'червня',
  'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня',
];

const MONTHS_SHORT = [
  'січ.', 'лют.', 'бер.', 'квіт.', 'трав.', 'черв.',
  'лип.', 'серп.', 'вер.', 'жовт.', 'лист.', 'груд.',
];

const partsFormatter = new Intl.DateTimeFormat('uk-UA', {
  timeZone: KYIV_TZ,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const pad2 = (value) => String(value).padStart(2, '0');

/** Розкладає позначку часу на компоненти за київським часом. */
export function kyivParts(ts = Date.now()) {
  const date = ts instanceof Date ? ts : new Date(ts);
  const parts = {};
  for (const part of partsFormatter.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return parts;
}

/** "13:45:07" або "13:45" за київським часом. */
export function formatKyivTime(ts = Date.now(), withSeconds = true) {
  const p = kyivParts(ts);
  return withSeconds ? `${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}` : `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** "17 грудня, 13:45:07" за київським часом. */
export function formatKyivStamp(ts = Date.now(), withSeconds = true) {
  const p = kyivParts(ts);
  const time = withSeconds ? `${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}` : `${pad2(p.hour)}:${pad2(p.minute)}`;
  return `${p.day} ${MONTHS_GEN[p.month - 1]}, ${time}`;
}

/** "17.12 13:45" — компактно для підказок. */
export function formatKyivShort(ts) {
  if (ts == null || ts === '' || !Number.isFinite(Number(ts))) return '—';
  const p = kyivParts(Number(ts));
  return `${pad2(p.day)}.${pad2(p.month)} ${pad2(p.hour)}:${pad2(p.minute)}`;
}

/**
 * Тривалість від startedAt до now:
 * "12 хв", "3 год 05 хв", а якщо триває понад добу — "з 1 лист." / "з 10 груд. 2022".
 */
export function formatDurationSince(startedAt, now = Date.now()) {
  const start = Number(startedAt);
  if (!Number.isFinite(start) || start <= 0) return '—';
  const diff = Math.max(0, now - start);
  const totalMin = Math.floor(diff / 60000);
  if (totalMin < 1) return 'щойно';
  if (totalMin < 60) return `${totalMin} хв`;
  if (totalMin < 24 * 60) {
    const hours = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    return mins ? `${hours} год ${pad2(mins)} хв` : `${hours} год`;
  }
  const s = kyivParts(start);
  const n = kyivParts(now);
  const base = `з ${s.day} ${MONTHS_SHORT[s.month - 1]}`;
  return s.year === n.year ? base : `${base} ${s.year}`;
}

/** "щойно", "12 с тому", "3 хв тому", "2 год тому", далі — дата. */
export function formatRelative(ts, now = Date.now()) {
  const value = Number(ts);
  if (!Number.isFinite(value) || value <= 0) return '—';
  const diffSec = Math.max(0, Math.floor((now - value) / 1000));
  if (diffSec <= 2) return 'щойно';
  if (diffSec < 60) return `${diffSec} с тому`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min} хв тому`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} год тому`;
  return formatKyivShort(value);
}

/** Напрямок за азимутом: 180 → "Пд". */
export function compassLabel(deg) {
  if (deg == null || deg === '') return '—';
  const value = Number(deg);
  if (!Number.isFinite(value)) return '—';
  const index = Math.round((((value % 360) + 360) % 360) / 45) % 8;
  return CARDINALS[index];
}

/** "180° · Пд" або "—" якщо курсу немає. */
export function formatBearing(deg) {
  if (deg == null || deg === '') return '—';
  const value = Number(deg);
  if (!Number.isFinite(value)) return '—';
  return `${Math.round(((value % 360) + 360) % 360)}° · ${compassLabel(value)}`;
}

export function escapeHtml(value = '') {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

/** Українське відмінювання після числа: pluralUk(2, 'район', 'райони', 'районів') → 'райони'. */
export function pluralUk(n, one, few, many) {
  const abs = Math.abs(Number(n) || 0);
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

export function toFiniteNumber(value, fallback = null) {
  if (value == null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function toTimestamp(value, fallback = null) {
  if (value == null) return fallback;
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : fallback;
}
