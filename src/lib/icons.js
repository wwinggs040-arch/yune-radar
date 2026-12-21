/** Інлайнові SVG-іконки інтерфейсу (стиль Lucide) та силуети повітряних цілей. */

const STROKE_ICONS = {
  layers:
    '<path d="m12 2 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  home: '<path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  locate:
    '<circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
  bell:
    '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21a2 2 0 0 0 4 0"/>',
  bellOff:
    '<path d="M18 8a6 6 0 0 0-9.3-5.2"/><path d="M6 9c0 6-3 6-3 8h13"/><path d="M10 21a2 2 0 0 0 4 0"/><path d="m2 2 20 20"/>',
  volume:
    '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>',
  volumeOff:
    '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="m22 9-6 6M16 9l6 6"/>',
  refresh:
    '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  alert:
    '<path d="M10.3 3.6 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.6a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
  radar:
    '<path d="M19.1 4.9A10 10 0 1 0 12 22"/><path d="M15.5 8.5A5 5 0 1 0 12 17"/><path d="M12 12 21 3"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="2.6"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  rocket:
    '<path d="M4.5 16.5c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.7-.8.7-2.1-.1-2.9a2.2 2.2 0 0 0-2.9-.1Z"/><path d="m12 15-3-3a22 22 0 0 1 2-4 13 13 0 0 1 11-6c0 2.7-.8 7.5-6 11a22 22 0 0 1-4 2Z"/><path d="M9 12H4s.6-3 2-4c1.6-1 5 0 5 0"/><path d="M12 15v5s3-.6 4-2c1-1.6 0-5 0-5"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
  sliders:
    '<path d="M4 6h9"/><path d="M17 6h3"/><circle cx="15" cy="6" r="2"/><path d="M4 12h3"/><path d="M11 12h9"/><circle cx="9" cy="12" r="2"/><path d="M4 18h9"/><path d="M17 18h3"/><circle cx="15" cy="18" r="2"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  wifi: '<path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><path d="M12 19.5h.01"/><path d="M2 9a15 15 0 0 1 20 0"/>',
};

const FILL_ICONS = {
  play: '<path d="M7 4.5v15l12-7.5L7 4.5Z"/>',
};

/** Іконка інтерфейсу як SVG-рядок. */
export function icon(name, size = 18, className = '') {
  const stroke = STROKE_ICONS[name] || STROKE_ICONS.info;
  return `<svg class="icon ${className}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${stroke}</svg>`;
}

/** Іконка для вставки в уже наявний <svg> (без зовнішнього тега). */
export function iconBody(name) {
  return STROKE_ICONS[name] || STROKE_ICONS.info;
}

/**
 * Силуети цілей. Ніс завжди дивиться вгору (на північ) до повороту.
 * Напрямні гліфи використовуються, коли відомий курс; нейтральні — коли курсу немає.
 */
const DIRECTIONAL_GLYPHS = {
  shahed:
    '<path d="M0 -15 C1.8 -10.4 2.7 -5.6 3.3 -1.2 L13.6 9.6 L12.4 13.2 L3.3 8.2 L1.9 13.6 L0 11.8 L-1.9 13.6 L-3.3 8.2 L-12.4 13.2 L-13.6 9.6 L-3.3 -1.2 C-2.7 -5.6 -1.8 -10.4 0 -15 Z"/>',
  ballist:
    '<path d="M0 -16 C3 -11.5 4.2 -5.5 4.2 1.5 L4.2 7.8 L9.6 13.2 L9.6 15.8 L4.2 12.8 L3.6 15.4 L0 13.8 L-3.6 15.4 L-4.2 12.8 L-9.6 15.8 L-9.6 13.2 L-4.2 7.8 L-4.2 1.5 C-4.2 -5.5 -3 -11.5 0 -16 Z"/><circle class="target-glyph__hole" cx="0" cy="-1.5" r="1.7"/>',
  raketa:
    '<path d="M0 -16 C2.4 -11.6 3.2 -6 3.4 0 L3.8 5.4 L12.2 10 L12.2 12.6 L3.7 9.8 L2.4 14 L0 12.8 L-2.4 14 L-3.7 9.8 L-12.2 12.6 L-12.2 10 L-3.8 5.4 L-3.4 0 C-3.2 -6 -2.4 -11.6 0 -16 Z"/>',
  kab:
    '<path d="M0 -14 C4 -9 5.8 -2.5 5.8 3 C5.8 7 3.8 9.8 2.4 11 L2.4 14.6 L5.4 17.4 L4.8 19 L0 16.6 L-4.8 19 L-5.4 17.4 L-2.4 14.6 L-2.4 11 C-3.8 9.8 -5.8 7 -5.8 3 C-5.8 -2.5 -4 -9 0 -14 Z"/>',
  fpv:
    '<circle cx="-8" cy="-8" r="3.5"/><circle cx="8" cy="-8" r="3.5"/><circle cx="-8" cy="8" r="3.5"/><circle cx="8" cy="8" r="3.5"/><path class="target-glyph__arm" d="M-8 -8 L-2.2 -2.2 M8 -8 L2.2 -2.2 M-8 8 L-2.2 2.2 M8 8 L2.2 2.2"/><path d="M0 -3 L3 0 L0 3 L-3 0 Z"/>',
  rozved:
    '<path d="M0 -15 L2 -6.5 L14.2 1.6 L14.2 4 L2.4 1.4 L1.7 9 L5.8 12.8 L5.2 14.6 L0 12 L-5.2 14.6 L-5.8 12.8 L-1.7 9 L-2.4 1.4 L-14.2 4 L-14.2 1.6 L-2 -6.5 Z"/><circle class="target-glyph__hole" cx="0" cy="-4.5" r="1.5"/>',
  unknown:
    '<path d="M0 -16 L11.5 1 L6.4 15 L0 10.4 L-6.4 15 L-11.5 1 Z"/><circle class="target-glyph__hole" cx="0" cy="0.5" r="2.2"/>',
};

const NEUTRAL_GLYPHS = {
  // Нейтральні (без відомого курсу) силуети зберігають тип цілі: відомий Shahed
  // ніколи не має виглядати як «невідома ціль» (чотирипроменева зірка).
  shahed:
    '<path d="M0 -10.5 L13.2 8.2 L4.5 4.8 L0 10.6 L-4.5 4.8 L-13.2 8.2 Z"/>',
  ballist:
    '<path d="M0 -12.5 C4.3 -10 5.9 -4.4 5.9 1.2 L5.9 6.5 L10.9 10.4 L10.1 13.1 L5.1 10 L4.1 12.8 L0 11.2 L-4.1 12.8 L-5.1 10 L-10.1 13.1 L-10.9 10.4 L-5.9 6.5 L-5.9 1.2 C-5.9 -4.4 -4.3 -10 0 -12.5 Z"/><circle class="target-glyph__hole" cx="0" cy="-1.4" r="1.8"/>',
  raketa:
    '<path d="M0 -14.2 C2.8 -10 3.6 -4 3.6 0.8 L3.9 5.7 L12.6 9.7 L12.6 12.3 L3.9 9.9 L2.4 14.2 L0 12.8 L-2.4 14.2 L-3.9 9.9 L-12.6 12.3 L-12.6 9.7 L-3.9 5.7 L-3.6 0.8 C-3.6 -4 -2.8 -10 0 -14.2 Z"/>',
  kab:
    '<path d="M0 -13 C4.7 -8.2 6.3 -1.5 5.7 4.3 C5.3 7.1 3.7 8.9 2.2 9.9 L2.2 12.7 L5.9 16.3 L5.1 18.1 L0 15.7 L-5.1 18.1 L-5.9 16.3 L-2.2 12.7 L-2.2 9.9 C-3.7 8.9 -5.3 7.1 -5.7 4.3 C-6.3 -1.5 -4.7 -8.2 0 -13 Z"/>',
  rozved:
    '<path d="M0 -8.6 L2.5 -2.2 L15.2 -0.4 L15.2 2.3 L2.5 2.3 L1.8 8.5 L5.9 11.9 L5.3 13.9 L0 11.3 L-5.3 13.9 L-5.9 11.9 L-1.8 8.5 L-2.5 2.3 L-15.2 2.3 L-15.2 -0.4 L-2.5 -2.2 Z"/><circle class="target-glyph__hole" cx="0" cy="0.7" r="1.5"/>',
  fpv: DIRECTIONAL_GLYPHS.fpv,
  unknown:
    '<path d="M0 -11 L3.2 -3.2 L11 0 L3.2 3.2 L0 11 L-3.2 3.2 L-11 0 L-3.2 -3.2 Z"/><circle class="target-glyph__hole" cx="0" cy="0" r="2.4"/>',
};


/** Розмітка гліфа цілі: directional=true, якщо відомий курс. */
export function targetGlyphMarkup(type, directional) {
  const key = Object.prototype.hasOwnProperty.call(DIRECTIONAL_GLYPHS, type) ? type : 'unknown';
  if (key === 'fpv') return DIRECTIONAL_GLYPHS.fpv;
  if (!directional) return NEUTRAL_GLYPHS[key] || NEUTRAL_GLYPHS.unknown;
  return DIRECTIONAL_GLYPHS[key];
}

/** Маленька статична іконка типу цілі для списків (не повертається). */
export function targetStaticGlyph(type, color = 'currentColor') {
  const directional = !['fpv', 'unknown'].includes(type);
  return `<svg class="static-glyph" viewBox="-16 -18 32 36" width="26" height="28" aria-hidden="true" style="color:${color}">${targetGlyphMarkup(type, directional)}</svg>`;
}
