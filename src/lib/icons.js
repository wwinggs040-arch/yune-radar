/** Інлайнові SVG-іконки інтерфейсу (стиль Lucide) та деталізовані моделі повітряних цілей. */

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
  maximize:
    '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
  minimize:
    '<path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  code: '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>',
  palette:
    '<path d="M12 2a10 10 0 0 0 0 20c1.4 0 2.5-1.1 2.5-2.5 0-.7-.3-1.3-.7-1.8-.4-.4-.6-.9-.6-1.4 0-1.2 1-2.2 2.2-2.2H17a5 5 0 0 0 5-5c0-4-4.5-7.1-10-7.1Z"/><circle cx="13.5" cy="6.5" r=".7" fill="currentColor" stroke="none"/><circle cx="17.5" cy="10.5" r=".7" fill="currentColor" stroke="none"/><circle cx="8.5" cy="7.5" r=".7" fill="currentColor" stroke="none"/><circle cx="6.5" cy="12.5" r=".7" fill="currentColor" stroke="none"/>',
  sparkles:
    '<path d="m12 3 1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3Z"/><path d="m19 14 .8 2.2L22 17l-2.2.8L19 20l-.8-2.2L16 17l2.2-.8L19 14Z"/><path d="m5 14 .6 1.4L7 16l-1.4.6L5 18l-.6-1.4L3 16l1.4-.6L5 14Z"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21.2l7.8-7.7 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/>',
  chart:
    '<path d="M4 4v16h16"/><path d="M8 16v-4M12 16V8M16 16v-6M20 7l-4 4-3-2-5 5"/>',
  snowflake:
    '<path d="M12 2v20M4.2 6.5l15.6 11M19.8 6.5 4.2 17.5"/><path d="m9 3 3 2 3-2M9 21l3-2 3 2M3.5 10l3 1-1 3M20.5 10l-3 1 1 3M3.5 14l3-1-1-3M20.5 14l-3-1 1-3"/>',
  gift:
    '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5"/>',
  crosshair:
    '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.4"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z"/>',
  sun:
    '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  route:
    '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h7a4 4 0 0 0 0-8H9a4 4 0 0 1 0-8h7"/>',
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
 * Деталізовані моделі цілей (вид зверху). Ніс завжди дивиться вгору (на північ).
 * Класи частин:
 *   target-glyph__hole   — темні вирізи (кабіна, сопло, обтічник);
 *   target-glyph__accent — світлі акценти (сенсор, кільце);
 *   target-glyph__flame  — полум’я двигуна (анімується на карті);
 *   target-glyph__arm    — промені/проміжки (FPV).
 */
const DIRECTIONAL_GLYPHS = {
  // Shahed / Герань: дельта-крило з темним обтічником, ребрами та полум’ям двигуна.
  shahed:
    '<path class="target-glyph__flame" d="M0 11.6 C2.2 14.8 1.5 18.8 0 22.4 C-1.5 18.8 -2.2 14.8 0 11.6 Z"/>' +
    '<path d="M0 -17.2 C1.5 -13 2.7 -8.8 3.3 -4.6 L9.2 4.2 L15 9.8 L13.8 13.4 L5.2 9.8 L3.4 13.8 L1.2 12.4 L2.2 8.2 L0 7.3 L-2.2 8.2 L-1.2 12.4 L-3.4 13.8 L-5.2 9.8 L-13.8 13.4 L-15 9.8 L-9.2 4.2 L-3.3 -4.6 C-2.7 -8.8 -1.5 -13 0 -17.2 Z"/>' +
    '<path class="target-glyph__hole" d="M0 -12.4 C0.7 -9.6 1.1 -6.8 1.3 -4 L0.8 -1.2 L0 0 L-0.8 -1.2 L-1.3 -4 C-1.1 -6.8 -0.7 -9.6 0 -12.4 Z"/>' +
    '<circle class="target-glyph__hole" cx="0" cy="-8.4" r="1.15"/>' +
    '<path class="target-glyph__accent" d="M-1.1 11.2 L0 9.2 L1.1 11.2 L0 14.8 Z"/>',
  // Lancet / баражуючий боєприпас: Х-подібні крила, передні канарди та V-хвіст.
  lancet:
    '<path class="target-glyph__flame" d="M0 12.6 C1.6 15.4 1.2 18.6 0 21.2 C-1.2 18.6 -1.6 15.4 0 12.6 Z"/>' +
    '<path d="M0 -17.4 C1.4 -14.8 2.2 -11.6 2.4 -8 L2.4 -4.2 L8.6 -2.2 L8.6 0.2 L2.4 0.4 L2.4 4.6 L11.4 10.2 L11.4 12.8 L2.2 8.8 L1.8 12.6 L3.6 15.6 L3.6 17.8 L0 16.2 L-3.6 17.8 L-3.6 15.6 L-1.8 12.6 L-2.2 8.8 L-11.4 12.8 L-11.4 10.2 L-2.4 4.6 L-2.4 0.4 L-8.6 0.2 L-8.6 -2.2 L-2.4 -4.2 L-2.4 -8 C-2.2 -11.6 -1.4 -14.8 0 -17.4 Z"/>' +
    '<circle class="target-glyph__hole" cx="0" cy="-10.6" r="1.2"/>' +
    '<path class="target-glyph__accent" d="M-1.1 11.4 L0 9.6 L1.1 11.4 L0 14.2 Z"/>',
  // Балістика (Іскандер / Кинджал): довгий корпус, носовий конус, ґратчасті стабілізатори.
  ballist:
    '<path class="target-glyph__flame" d="M0 11.8 C2.6 15 1.9 19.2 0 22.8 C-1.9 19.2 -2.6 15 0 11.8 Z"/>' +
    '<path d="M0 -17.8 C2.2 -14.6 3.5 -10.4 3.8 -6.2 L3.8 -3.6 L6.8 -1.4 L6.8 1 L3.7 0.2 L3.7 5.2 L8.8 9.2 L8.8 11.6 L3.5 9.2 L3.3 12.6 L1.7 13.8 L1.3 10.4 L-1.3 10.4 L-1.7 13.8 L-3.3 12.6 L-3.5 9.2 L-8.8 11.6 L-8.8 9.2 L-3.7 5.2 L-3.7 0.2 L-6.8 1 L-6.8 -1.4 L-3.8 -3.6 L-3.8 -6.2 C-3.5 -10.4 -2.2 -14.6 0 -17.8 Z"/>' +
    '<circle class="target-glyph__hole" cx="0" cy="-6.2" r="1.35"/>' +
    '<path class="target-glyph__hole" d="M0 -11 L1 -7.6 L0 -5.8 L-1 -7.6 Z"/>' +
    '<path class="target-glyph__accent" d="M-1.2 12.6 L0 10.4 L1.2 12.6 L0 15.8 Z"/>',
  // Крилата ракета (Калібр / Х-101): крила в середній частині, повітрозабірник і сопло.
  raketa:
    '<path class="target-glyph__flame" d="M0 11.6 C2.2 14.4 1.6 18 0 21.4 C-1.6 18 -2.2 14.4 0 11.6 Z"/>' +
    '<path d="M0 -17.4 C2.6 -13.4 3.5 -8.2 3.5 -3.2 L3.5 2.2 L6.2 2.2 L6.2 4.6 L3.5 5.2 L3.5 8.2 L13.8 12.6 L13.8 15.4 L3.5 12.4 L2.6 15.4 L0 13.6 L-2.6 15.4 L-3.5 12.4 L-13.8 15.4 L-13.8 12.6 L-3.5 8.2 L-3.5 5.2 L-6.2 4.6 L-6.2 2.2 L-3.5 2.2 L-3.5 -3.2 C-3.5 -8.2 -2.6 -13.4 0 -17.4 Z"/>' +
    '<circle class="target-glyph__hole" cx="0" cy="-9.6" r="1.25"/>' +
    '<path class="target-glyph__hole" d="M0 -5.8 L1.1 -2.6 L0 -0.8 L-1.1 -2.6 Z"/>' +
    '<path class="target-glyph__accent" d="M-1.3 3.2 L1.3 3.2 L0 7.4 Z"/>',
  // КАБ з УМПК: товстий корпус бомби, крила-планер, хвостове оперення.
  kab:
    '<path class="target-glyph__flame" d="M0 13.2 C1.5 15.4 1.1 18.2 0 20.4 C-1.1 18.2 -1.5 15.4 0 13.2 Z"/>' +
    '<path d="M0 -14 C3.8 -12.4 5.7 -8.6 5.7 -3.6 L5.7 2.4 L3.7 3.2 L3.7 6.4 L11.4 9.8 L11.4 12.4 L3.5 10.8 L3.5 14 L1.7 15.4 L1.4 12.2 L-1.4 12.2 L-1.7 15.4 L-3.5 14 L-3.5 10.8 L-11.4 12.4 L-11.4 9.8 L-3.7 6.4 L-3.7 3.2 L-5.7 2.4 L-5.7 -3.6 C-5.7 -8.6 -3.8 -12.4 0 -14 Z"/>' +
    '<circle class="target-glyph__hole" cx="0" cy="-6.4" r="1.7"/>' +
    '<path class="target-glyph__hole" d="M0 -12.4 L1.6 -9.4 L0 -7.8 L-1.6 -9.4 Z"/>' +
    '<path class="target-glyph__accent" d="M-1.3 12.2 L1.3 12.2 L0 16.2 Z"/>',
  // FPV-квадрокоптер: чотири мотори із захистом, Х-рама, камера.
  fpv:
    '<circle cx="-9.8" cy="-9.8" r="5.9"/>' +
    '<circle cx="9.8" cy="-9.8" r="5.9"/>' +
    '<circle cx="-9.8" cy="9.8" r="5.9"/>' +
    '<circle cx="9.8" cy="9.8" r="5.9"/>' +
    '<circle class="target-glyph__hole" cx="-9.8" cy="-9.8" r="2.7"/>' +
    '<circle class="target-glyph__hole" cx="9.8" cy="-9.8" r="2.7"/>' +
    '<circle class="target-glyph__hole" cx="-9.8" cy="9.8" r="2.7"/>' +
    '<circle class="target-glyph__hole" cx="9.8" cy="9.8" r="2.7"/>' +
    '<path class="target-glyph__arm" d="M-9.8 -9.8 L-2.4 -2.4 M9.8 -9.8 L2.4 -2.4 M-9.8 9.8 L-2.4 2.4 M9.8 9.8 L2.4 2.4"/>' +
    '<circle class="target-glyph__hole" cx="0" cy="0" r="3.8"/>' +
    '<circle class="target-glyph__accent" cx="0" cy="0" r="1.8"/>' +
    '<path class="target-glyph__accent" d="M0 -4.6 L0.8 -2.4 L-0.8 -2.4 Z"/>',
  // Розвідник (Орлан / ZALA): довгі прямі крила, V-подібне хвостове оперення, оптичний блок.
  rozved:
    '<path d="M0 -16.2 C1.4 -13.8 2.2 -10.4 2.4 -6.2 L2.4 -1.8 L15.8 -3.6 L15.8 0.2 L2.2 2.8 L2 6.6 L6.8 11.6 L6 14.2 L0 11.2 L-6 14.2 L-6.8 11.6 L-2 6.6 L-2.2 2.8 L-15.8 0.2 L-15.8 -3.6 L-2.4 -1.8 L-2.4 -6.2 C-2.2 -10.4 -1.4 -13.8 0 -16.2 Z"/>' +
    '<circle class="target-glyph__hole" cx="0" cy="-7.2" r="1.5"/>' +
    '<path class="target-glyph__hole" d="M0 -3.6 L1.5 0 L0 3.8 L-1.5 0 Z"/>' +
    '<circle class="target-glyph__accent" cx="0" cy="8.4" r="1.1"/>',
  unknown:
    '<path d="M0 -16.2 L4.2 -4.2 L16.2 0 L4.2 4.2 L0 16.2 L-4.2 4.2 L-16.2 0 L-4.2 -4.2 Z"/>' +
    '<circle class="target-glyph__hole" cx="0" cy="0" r="2.6"/>' +
    '<path class="target-glyph__accent" d="M0 -6.4 L1.6 -1.6 L6.4 0 L1.6 1.6 L0 6.4 L-1.6 1.6 L-6.4 0 L-1.6 -1.6 Z"/>',
};

const NEUTRAL_GLYPHS = {
  // Нейтральні (без відомого курсу) моделі зберігають тип цілі: відомий Shahed
  // ніколи не має виглядати як «невідома ціль» (чотирипроменева зірка).
  shahed:
    '<path d="M0 -13 L3.7 -4.2 L15.3 8.8 L13.8 12.6 L4.4 8.6 L2.1 13.8 L0 12.1 L-2.1 13.8 L-4.4 8.6 L-13.8 12.6 L-15.3 8.8 L-3.7 -4.2 Z"/>' +
    '<circle class="target-glyph__hole" cx="0" cy="-2.6" r="1.6"/>' +
    '<path class="target-glyph__hole" d="M0 1.8 L1.5 6.2 L0 8.8 L-1.5 6.2 Z"/>',
  lancet:
    '<path d="M0 -15 C1.8 -10.8 2.6 -5.8 2.6 -1.2 L11 3.4 L11 6 L2.6 3.8 L2.4 9.6 L0 12.4 L-2.4 9.6 L-2.6 3.8 L-11 6 L-11 3.4 L-2.6 -1.2 C-2.6 -5.8 -1.8 -10.8 0 -15 Z"/>' +
    '<circle class="target-glyph__hole" cx="0" cy="-4.2" r="1.4"/>' +
    '<circle class="target-glyph__hole" cx="0" cy="5.2" r="1.3"/>' +
    '<circle class="target-glyph__accent" cx="0" cy="-10.4" r="1"/>',
  ballist:
    '<path d="M0 -15.8 C2.6 -12.2 3.9 -7.6 3.9 -2.6 L3.9 2.2 L6.9 5.4 L6.9 8 L3.7 5.8 L3.3 10.8 L1.5 12.2 L1.2 8.8 L-1.2 8.8 L-1.5 12.2 L-3.3 10.8 L-3.7 5.8 L-6.9 8 L-6.9 5.4 L-3.9 2.2 L-3.9 -2.6 C-3.9 -7.6 -2.6 -12.2 0 -15.8 Z"/>' +
    '<circle class="target-glyph__hole" cx="0" cy="-2.6" r="1.4"/>' +
    '<path class="target-glyph__hole" d="M0 -9.4 L0.9 -6.6 L0 -5 L-0.9 -6.6 Z"/>',
  raketa:
    '<path d="M0 -15.8 C2.7 -11.8 3.7 -6.8 3.7 -1.6 L3.7 1.4 L13.6 7.2 L13.6 9.8 L3.7 7.6 L3.7 10.2 L5.4 13.6 L5.4 15.6 L0 13.4 L-5.4 15.6 L-5.4 13.6 L-3.7 10.2 L-3.7 7.6 L-13.6 9.8 L-13.6 7.2 L-3.7 1.4 L-3.7 -1.6 C-3.7 -6.8 -2.7 -11.8 0 -15.8 Z"/>' +
    '<circle class="target-glyph__hole" cx="0" cy="-7.6" r="1.4"/>' +
    '<path class="target-glyph__accent" d="M-1.3 1.8 L1.3 1.8 L0 5.4 Z"/>',
  kab:
    '<path d="M0 -14 C4.2 -11 6.1 -7.2 6.1 -2.6 L6.1 2 L13.8 5.4 L13.8 8 L6.1 6.4 L6.1 10.6 L3.7 13.4 L0 11.8 L-3.7 13.4 L-6.1 10.6 L-6.1 6.4 L-13.8 8 L-13.8 5.4 L-6.1 2 L-6.1 -2.6 C-6.1 -7.2 -4.2 -11 0 -14 Z"/>' +
    '<circle class="target-glyph__hole" cx="0" cy="-3.4" r="1.7"/>' +
    '<path class="target-glyph__hole" d="M0 0.4 L1.8 3.8 L0 7.2 L-1.8 3.8 Z"/>',
  fpv: DIRECTIONAL_GLYPHS.fpv,
  rozved:
    '<path d="M0 -11.8 C1.8 -7.6 2.8 -2.8 2.8 1.4 L15.8 1.4 L15.8 4.2 L2.6 4.8 L2 8.6 L6.4 12.2 L5.8 14.4 L0 11.8 L-5.8 14.4 L-6.4 12.2 L-2 8.6 L-2.6 4.8 L-15.8 4.2 L-15.8 1.4 L-2.8 1.4 C-2.8 -2.8 -1.8 -7.6 0 -11.8 Z"/>' +
    '<circle class="target-glyph__hole" cx="0" cy="7.2" r="1.6"/>' +
    '<circle class="target-glyph__hole" cx="0" cy="-3" r="1.4"/>',
  unknown:
    '<path d="M0 -11 L3.2 -3.2 L11 0 L3.2 3.2 L0 11 L-3.2 3.2 L-11 0 L-3.2 -3.2 Z"/>' +
    '<circle class="target-glyph__hole" cx="0" cy="0" r="2.4"/>' +
    '<path class="target-glyph__accent" d="M0 -5.6 L1.4 -1.4 L5.6 0 L1.4 1.4 L0 5.6 L-1.4 1.4 L-5.6 0 L-1.4 -1.4 Z"/>',
};

/** Розмітка моделі цілі: directional=true, якщо відомий курс. */
export function targetGlyphMarkup(type, directional) {
  const key = Object.prototype.hasOwnProperty.call(DIRECTIONAL_GLYPHS, type) ? type : 'unknown';
  if (key === 'fpv') return DIRECTIONAL_GLYPHS.fpv;
  if (!directional) return NEUTRAL_GLYPHS[key] || NEUTRAL_GLYPHS.unknown;
  return DIRECTIONAL_GLYPHS[key];
}

/** Маленька статична модель цілі для списків (не повертається). */
export function targetStaticGlyph(type, color = 'currentColor') {
  const directional = !['fpv', 'unknown'].includes(type);
  return `<svg class="static-glyph" viewBox="-17 -19 34 44" width="25" height="32" aria-hidden="true" style="color:${color}">${targetGlyphMarkup(type, directional)}</svg>`;
}
