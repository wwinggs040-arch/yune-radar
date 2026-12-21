import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compassLabel,
  escapeHtml,
  formatBearing,
  formatDurationSince,
  formatKyivShort,
  formatKyivStamp,
  formatKyivTime,
  formatRelative,
  kyivParts,
  pluralUk,
  toFiniteNumber,
  toTimestamp,
} from '../src/lib/format.js';
import {
  bearingDeg,
  clamp,
  destinationPoint,
  haversineKm,
  isPlausiblePoint,
  lerp,
  normalizeBearing,
} from '../src/lib/geo.js';
import { formatAlertNotificationBody } from '../src/ui/notify.js';
import { targetStaticGlyph, targetGlyphMarkup, icon } from '../src/lib/icons.js';

test('formatKyivTime / formatKyivStamp / formatKyivShort: київський час (зима UTC+2)', () => {
  const ts = Date.parse('2026-12-17T12:34:56.000Z');
  assert.equal(formatKyivTime(ts, true), '14:34:56');
  assert.equal(formatKyivTime(ts, false), '14:34');
  assert.equal(formatKyivStamp(ts, true), '17 грудня, 14:34:56');
  assert.equal(formatKyivStamp(ts, false), '17 грудня, 14:34');
  assert.equal(formatKyivShort(ts), '17.12 14:34');
  assert.equal(formatKyivShort(null), '—');
  assert.equal(formatKyivShort('bad'), '—');

  // Літній час UTC+3
  const summer = Date.parse('2026-07-01T21:05:09.000Z');
  assert.equal(formatKyivTime(summer), '00:05:09');
  assert.equal(formatKyivStamp(summer, false), '2 липня, 00:05');

  const parts = kyivParts(ts);
  assert.deepEqual(
    { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour, minute: parts.minute, second: parts.second },
    { year: 2026, month: 12, day: 17, hour: 14, minute: 34, second: 56 },
  );
});

test('formatDurationSince: хвилини, години, понад добу', () => {
  const now = Date.parse('2026-12-17T12:00:00.000Z');
  assert.equal(formatDurationSince(now - 20_000, now), 'щойно');
  assert.equal(formatDurationSince(now + 5_000, now), 'щойно');
  assert.equal(formatDurationSince(now - 12 * 60_000, now), '12 хв');
  assert.equal(formatDurationSince(now - 60 * 60_000, now), '1 год');
  assert.equal(formatDurationSince(now - (3 * 60 + 5) * 60_000, now), '3 год 05 хв');
  assert.equal(formatDurationSince(now - 23 * 3600_000, now), '23 год');
  assert.equal(formatDurationSince(Date.parse('2026-12-10T10:00:00.000Z'), now), 'з 10 груд.');
  assert.equal(formatDurationSince(Date.parse('2025-12-10T10:00:00.000Z'), now), 'з 10 груд. 2025');
  assert.equal(formatDurationSince(null, now), '—');
  assert.equal(formatDurationSince(0, now), '—');
});

test('formatRelative: щойно / секунди / хвилини / години / дата', () => {
  const now = Date.parse('2026-12-17T12:00:00.000Z');
  assert.equal(formatRelative(now - 1_000, now), 'щойно');
  assert.equal(formatRelative(now - 2_000, now), 'щойно');
  assert.equal(formatRelative(now - 15_000, now), '15 с тому');
  assert.equal(formatRelative(now - 59_000, now), '59 с тому');
  assert.equal(formatRelative(now - 5 * 60_000, now), '5 хв тому');
  assert.equal(formatRelative(now - 59 * 60_000, now), '59 хв тому');
  assert.equal(formatRelative(now - 2 * 3600_000, now), '2 год тому');
  assert.equal(formatRelative(now - 23 * 3600_000, now), '23 год тому');
  assert.equal(formatRelative(Date.parse('2026-12-15T09:30:00.000Z'), now), '15.12 11:30');
  assert.equal(formatRelative(null, now), '—');
  assert.equal(formatRelative(0, now), '—');
});

test('formatBearing / compassLabel', () => {
  assert.equal(compassLabel(0), 'Пн');
  assert.equal(compassLabel(45), 'ПнСх');
  assert.equal(compassLabel(90), 'Сх');
  assert.equal(compassLabel(135), 'ПдСх');
  assert.equal(compassLabel(180), 'Пд');
  assert.equal(compassLabel(225), 'ПдЗх');
  assert.equal(compassLabel(270), 'Зх');
  assert.equal(compassLabel(315), 'ПнЗх');
  assert.equal(compassLabel(350), 'Пн');
  assert.equal(compassLabel(370), 'Пн');
  assert.equal(compassLabel(-10), 'Пн');
  assert.equal(compassLabel(null), '—');
  assert.equal(compassLabel('abc'), '—');

  assert.equal(formatBearing(180), '180° · Пд');
  assert.equal(formatBearing(0), '0° · Пн');
  assert.equal(formatBearing(-90), '270° · Зх');
  assert.equal(formatBearing(45.4), '45° · ПнСх');
  assert.equal(formatBearing(null), '—');
});

test('pluralUk: українські форми множини', () => {
  const z = (n) => pluralUk(n, 'зона', 'зони', 'зон');
  assert.equal(z(1), 'зона');
  assert.equal(z(2), 'зони');
  assert.equal(z(3), 'зони');
  assert.equal(z(4), 'зони');
  assert.equal(z(5), 'зон');
  assert.equal(z(10), 'зон');
  assert.equal(z(11), 'зон');
  assert.equal(z(12), 'зон');
  assert.equal(z(14), 'зон');
  assert.equal(z(21), 'зона');
  assert.equal(z(22), 'зони');
  assert.equal(z(25), 'зон');
  assert.equal(z(101), 'зона');
  assert.equal(z(111), 'зон');
  assert.equal(z(112), 'зон');
  assert.equal(z(0), 'зон');
  assert.equal(z('3'), 'зони');
  assert.equal(z(NaN), 'зон');
});

test('escapeHtml і числові хелпери', () => {
  assert.equal(escapeHtml(`<b class="x">'&'</b>`), '&lt;b class=&quot;x&quot;&gt;&#039;&amp;&#039;&lt;/b&gt;');
  assert.equal(escapeHtml(null), '');
  assert.equal(toFiniteNumber('42', null), 42);
  assert.equal(toFiniteNumber('', null), null);
  assert.equal(toFiniteNumber(undefined, 5), 5);
  assert.equal(toTimestamp('2026-12-17T12:00:00Z', null), Date.parse('2026-12-17T12:00:00Z'));
  assert.equal(toTimestamp(1797500000000, null), 1797500000000);
  assert.equal(toTimestamp('bad', 7), 7);
  assert.equal(toTimestamp(null, 7), 7);
});

test('geo: відстань, азимут, зміщення точки', () => {
  const kyiv = [50.4501, 30.5234];
  const lviv = [49.8397, 24.0297];
  const d = haversineKm(kyiv, lviv);
  assert.ok(d > 440 && d < 490, `Київ–Львів ~468 км, отримано ${d}`);

  const b = bearingDeg(kyiv, [50.4501, 31.5234]); // на схід
  assert.ok(b > 85 && b < 95, `азимут на схід ~90°, отримано ${b}`);

  const dest = destinationPoint(kyiv, 90, 100);
  assert.ok(dest[0] > 50 && dest[0] < 51);
  assert.ok(dest[1] > 31.5 && dest[1] < 33.2);
  const dist = haversineKm(kyiv, dest);
  assert.ok(Math.abs(dist - 100) < 0.5, `очікували ~100 км, отримано ${dist}`);
  assert.ok(bearingDeg(kyiv, dest) > 89 && bearingDeg(kyiv, dest) < 91);

  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(clamp(-1, 0, 3), 0);
  assert.equal(lerp(10, 20, 0.25), 12.5);
  assert.equal(normalizeBearing(-90), 270);
  assert.equal(normalizeBearing(720), 0);
  assert.equal(normalizeBearing(null), null);
  assert.equal(normalizeBearing('x'), null);
  assert.equal(isPlausiblePoint(50.45, 30.52), true);
  assert.equal(isPlausiblePoint(10, 30.52), false);
  assert.equal(isPlausiblePoint(50.45, 100), false);
  assert.equal(isPlausiblePoint(NaN, 30), false);
});

test('formatAlertNotificationBody: нова тривога та відбій', () => {
  const entries = [{ name: 'м. Київ' }, { name: 'Бучанський район' }];
  assert.equal(
    formatAlertNotificationBody(entries, false),
    'м. Київ, Бучанський район. Негайно прямуйте в укриття!',
  );
  const many = ['A', 'B', 'C', 'D', 'E', 'F'].map((name) => ({ name }));
  assert.equal(formatAlertNotificationBody(many, false), 'A, B, C, D та ще 2. Негайно прямуйте в укриття!');
  assert.equal(
    formatAlertNotificationBody(entries, true),
    'Червоні тривоги скасовано. Можна залишити укриття, але будьте уважні.',
  );
});

test('іконки: статичні гліфи та іконки інтерфейсу — валідний SVG', () => {
  for (const type of ['shahed', 'ballist', 'raketa', 'kab', 'fpv', 'rozved', 'unknown']) {
    const glyph = targetStaticGlyph(type, '#f8fafc');
    assert.match(glyph, /^<svg /);
    assert.match(glyph, /<\/svg>$/);
    const markup = targetGlyphMarkup(type, true);
    assert.ok(markup.length > 20);
  }
  for (const name of ['volume', 'volumeOff', 'bell', 'bellOff', 'clock', 'shield', 'alert', 'info', 'radar', 'rocket', 'pin', 'compass', 'x', 'refresh', 'sliders', 'palette', 'maximize', 'minimize', 'heart', 'code', 'sparkles', 'eye', 'wifi']) {
    const svg = icon(name, 18);
    assert.match(svg, /^<svg /, `іконка ${name}`);
    assert.match(svg, /<\/svg>$/, `іконка ${name}`);
  }
});

test('гліфи без курсу: відомий тип не підміняється невідомою зіркою', () => {
  const unknownNeutral = targetGlyphMarkup('unknown', false);
  assert.match(unknownNeutral, /M0 -11 L3\.2 -3\.2 L11 0/);
  const seen = new Set([unknownNeutral]);
  for (const type of ['shahed', 'ballist', 'raketa', 'kab', 'fpv', 'rozved']) {
    const neutral = targetGlyphMarkup(type, false);
    assert.match(neutral, /^(<path |<circle )/, `нейтральний гліф ${type}`);
    assert.notEqual(neutral, unknownNeutral, `${type} без курсу не має виглядати як unknown`);
    assert.ok(!seen.has(neutral), `гліфи типів мають відрізнятися (${type})`);
    seen.add(neutral);
  }
  // Регресія: Shahed без відомого курсу (нейтральний) — це дельта-крило, а не зірка unknown.
  assert.match(targetGlyphMarkup('shahed', false), /M0 -13 L3\.7 -4\.2 L15\.3 8\.8/);
  assert.match(targetGlyphMarkup('shahed', true), /M0 -17\.2 C1\.5 -13/, 'Shahed з курсом — напрямний силует');
  // Моделі з курсом мають полум’я двигуна та акценти, а FPV — раму й мотори.
  for (const type of ['shahed', 'ballist', 'raketa', 'kab']) {
    assert.match(targetGlyphMarkup(type, true), /target-glyph__flame/, `${type}: полум’я двигуна`);
  }
  assert.match(targetGlyphMarkup('fpv', false), /target-glyph__arm/, 'FPV: промені рами');
  assert.match(targetStaticGlyph('ballist', '#fff'), /viewBox="-17 -19 34 44"/);
  assert.notEqual(targetGlyphMarkup('shahed', true), unknownNeutral);
  // Невідомий тип усе ще має власну нейтральну зірку.
  assert.equal(targetGlyphMarkup('nonsense', false), unknownNeutral);
});
