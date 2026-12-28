/**
 * Довідкові дані YUNE RADAR: типи цілей, рівні тривог, міста для підписів.
 * Кольори та підписи типів цілей відповідають довіднику RadarUA.
 */

export const TARGET_TYPES = {
  shahed: {
    order: 0,
    label: 'Shahed / БпЛА',
    short: 'Шахеди',
    model: 'Shahed-136 / Герань-2',
    description: 'Ударні безпілотники типу Shahed та інші БпЛА',
    color: '#f8fafc',
    soft: 'rgba(248, 250, 252, 0.10)',
    glow: 'rgba(248, 250, 252, 0.50)',
    layer: 'shahed',
  },
  lancet: {
    order: 1,
    label: 'Баражуючий боєприпас',
    short: 'Lancet',
    model: 'Ланцет / баражуючий боєприпас',
    description: 'Баражуючі боєприпаси та ударні дрони нового типу',
    color: '#ff9f6b',
    soft: 'rgba(255, 159, 107, 0.14)',
    glow: 'rgba(255, 159, 107, 0.65)',
    layer: 'lancet',
  },
  ballist: {
    order: 2,
    label: 'Балістика',
    short: 'Балістика',
    model: 'Іскандер / Кинджал',
    description: 'Балістичні ракети',
    color: '#ff3d5e',
    soft: 'rgba(255, 61, 94, 0.14)',
    glow: 'rgba(255, 61, 94, 0.70)',
    layer: 'ballist',
  },
  raketa: {
    order: 3,
    label: 'Крилата ракета',
    short: 'Крилаті',
    model: 'Калібр / Х-101',
    description: 'Крилаті ракети',
    color: '#ff2d87',
    soft: 'rgba(255, 45, 135, 0.14)',
    glow: 'rgba(255, 45, 135, 0.70)',
    layer: 'raketa',
  },
  kab: {
    order: 4,
    label: 'КАБ',
    short: 'КАБ',
    model: 'КАБ з УМПК',
    description: 'Керовані авіаційні бомби',
    color: '#ffd23f',
    soft: 'rgba(255, 210, 63, 0.12)',
    glow: 'rgba(255, 210, 63, 0.60)',
    layer: 'kab',
  },
  fpv: {
    order: 5,
    label: 'FPV-дрон',
    short: 'FPV',
    model: 'FPV-квадрокоптер',
    description: 'FPV-дрони',
    color: '#d09a62',
    soft: 'rgba(208, 154, 98, 0.14)',
    glow: 'rgba(208, 154, 98, 0.60)',
    layer: 'fpv',
  },
  rozved: {
    order: 6,
    label: 'Розвідник',
    short: 'Розвідники',
    model: 'Орлан / ZALA',
    description: 'Розвідувальні БпЛА',
    color: '#4cc9ff',
    soft: 'rgba(76, 201, 255, 0.14)',
    glow: 'rgba(76, 201, 255, 0.65)',
    layer: 'rozved',
  },
  unknown: {
    order: 7,
    label: 'Невідома ціль',
    short: 'Невідомі',
    model: 'Невстановлений тип',
    description: 'Невідома або непідтверджена повітряна ціль',
    color: '#b39bff',
    soft: 'rgba(179, 155, 255, 0.14)',
    glow: 'rgba(179, 155, 255, 0.65)',
    layer: 'unknown',
  },
};

export const TARGET_TYPE_ORDER = ['shahed', 'lancet', 'ballist', 'raketa', 'kab', 'fpv', 'rozved', 'unknown'];

/** Псевдоніми, які можуть траплятися в різних версіях джерела. */
const THREAT_ALIASES = {
  shahed: 'shahed',
  shaheds: 'shahed',
  drone: 'shahed',
  drones: 'shahed',
  drone_shahed: 'shahed',
  geran: 'shahed',
  geranium: 'shahed',
  uav: 'shahed',
  'бпла': 'shahed',
  'шахед': 'shahed',
  'герань': 'shahed',
  'герань-2': 'shahed',
  lancet: 'lancet',
  lancets: 'lancet',
  loitering: 'lancet',
  barrage: 'lancet',
  'ланцет': 'lancet',
  ballist: 'ballist',
  ballistic: 'ballist',
  ballistic_missile: 'ballist',
  iskander: 'ballist',
  'балістика': 'ballist',
  raketa: 'raketa',
  rocket: 'raketa',
  cruise: 'raketa',
  cruise_missile: 'raketa',
  missile: 'raketa',
  'крилата': 'raketa',
  kab: 'kab',
  kab_drone: 'kab',
  fpv: 'fpv',
  fpv_drone: 'fpv',
  rozved: 'rozved',
  recon: 'rozved',
  scout: 'rozved',
  mavic: 'rozved',
  mavik: 'rozved',
  orlan: 'rozved',
  zala: 'rozved',
  supercam: 'rozved',
  'розвідник': 'rozved',
  unknown: 'unknown',
  other: 'unknown',
};

export function normalizeThreatType(raw) {
  const key = String(raw ?? '').trim().toLowerCase();
  return THREAT_ALIASES[key] || 'unknown';
}

export function targetTypeMeta(type) {
  return TARGET_TYPES[type] || TARGET_TYPES.unknown;
}

export const ALERT_LEVEL_META = {
  red: {
    key: 'red',
    label: 'Повітряна тривога',
    short: 'Тривога',
    hint: 'Негайно прямуйте в укриття',
    color: '#ff4d6b',
  },
  yellow: {
    key: 'yellow',
    label: 'Жовтий рівень загрози',
    short: 'Жовтий рівень',
    hint: 'Можлива повітряна загроза — будьте напоготові',
    color: '#f6b23c',
  },
  none: {
    key: 'none',
    label: 'Без тривоги',
    short: 'Без тривоги',
    hint: 'За даними радара загрози немає',
    color: '#3ddc97',
  },
};

/** Типи офіційних тривог (UkraineAlarm) → людські підписи. */
export const ALERT_TYPE_LABELS = {
  AIR: 'Повітряна тривога',
  ARTILLERY: 'Артилерійський обстріл',
  URBAN_FIGHTS: 'Вуличні бої',
  NUCLEAR: 'Загроза ядерної аварії',
  CHEMICAL: 'Хімічна загроза',
  MISSILE: 'Ракетна небезпека',
  DRONE: 'Загроза БпЛА',
};

/** Пріоритет типів, якщо в регіоні активні кілька тривог одночасно. */
export const ALERT_TYPE_PRIORITY = ['AIR', 'ARTILLERY', 'URBAN_FIGHTS', 'NUCLEAR', 'CHEMICAL', 'MISSILE', 'DRONE'];

export const SCOPE_LABELS = {
  oblast: 'область',
  raion: 'район',
  city: 'місто',
};

/**
 * Міста для підписів на карті.
 * priority: 1 — видно завжди, 2 — з наближенням (k ≥ 1.25), 3 — на великому зумі (k ≥ 1.8).
 */
export const CITIES = [
  { name: 'Київ', lat: 50.4501, lon: 30.5234, priority: 1, capital: true, dx: 0, dy: -15, anchor: 'middle' },
  { name: 'Львів', lat: 49.8397, lon: 24.0297, priority: 1, dx: 0, dy: -14, anchor: 'middle' },
  { name: 'Харків', lat: 49.9935, lon: 36.2304, priority: 1, dx: 0, dy: -14, anchor: 'middle' },
  { name: 'Дніпро', lat: 48.4647, lon: 35.0462, priority: 1, dx: 0, dy: -14, anchor: 'middle' },
  { name: 'Одеса', lat: 46.4825, lon: 30.7233, priority: 1, dx: 0, dy: 18, anchor: 'middle' },
  { name: 'Запоріжжя', lat: 47.8388, lon: 35.1396, priority: 2, dx: 9, dy: 4, anchor: 'start' },
  { name: 'Полтава', lat: 49.5883, lon: 34.5514, priority: 2, dx: 0, dy: -12, anchor: 'middle' },
  { name: 'Миколаїв', lat: 46.975, lon: 31.9946, priority: 2, dx: 0, dy: -13, anchor: 'middle' },
  { name: 'Чернігів', lat: 51.4982, lon: 31.2893, priority: 2, dx: 9, dy: 4, anchor: 'start' },
  { name: 'Суми', lat: 50.9077, lon: 34.7981, priority: 2, dx: 9, dy: 4, anchor: 'start' },
  { name: 'Херсон', lat: 46.6354, lon: 32.6169, priority: 2, dx: 0, dy: 17, anchor: 'middle' },
  { name: 'Кропивницький', lat: 48.5079, lon: 32.2623, priority: 3, dx: 0, dy: -12, anchor: 'middle' },
  { name: 'Черкаси', lat: 49.4444, lon: 32.0598, priority: 3, dx: 0, dy: -12, anchor: 'middle' },
  { name: 'Житомир', lat: 50.2547, lon: 28.6587, priority: 3, dx: 0, dy: -12, anchor: 'middle' },
  { name: 'Вінниця', lat: 49.2331, lon: 28.4682, priority: 3, dx: 0, dy: -12, anchor: 'middle' },
  { name: 'Хмельницький', lat: 49.4229, lon: 26.9871, priority: 3, dx: 0, dy: -12, anchor: 'middle' },
  { name: 'Рівне', lat: 50.6199, lon: 26.2516, priority: 3, dx: 0, dy: -12, anchor: 'middle' },
  { name: 'Луцьк', lat: 50.7472, lon: 25.3254, priority: 3, dx: 0, dy: -12, anchor: 'middle' },
  { name: 'Тернопіль', lat: 49.5535, lon: 25.5948, priority: 3, dx: 0, dy: -12, anchor: 'middle' },
  { name: 'Івано-Франківськ', lat: 48.9226, lon: 24.7111, priority: 3, dx: 0, dy: -12, anchor: 'middle' },
  { name: 'Ужгород', lat: 48.6208, lon: 22.2879, priority: 3, dx: 0, dy: -12, anchor: 'middle' },
  { name: 'Чернівці', lat: 48.2917, lon: 25.9352, priority: 3, dx: 0, dy: -12, anchor: 'middle' },
  { name: 'Кривий Ріг', lat: 47.9105, lon: 33.3918, priority: 3, dx: 0, dy: -12, anchor: 'middle' },
  { name: 'Кременчук', lat: 49.067, lon: 33.4204, priority: 3, dx: 0, dy: -12, anchor: 'middle' },
  { name: 'Мелітополь', lat: 46.8489, lon: 35.3654, priority: 3, dx: 9, dy: 4, anchor: 'start' },
];

export const LANDMARKS = [
  { name: 'ЧОРНЕ МОРЕ', lat: 45.05, lon: 31.2, kind: 'sea' },
  { name: 'АЗОВСЬКЕ МОРЕ', lat: 46.2, lon: 36.55, kind: 'sea' },
];

export const CARDINALS = ['Пн', 'ПнСх', 'Сх', 'ПдСх', 'Пд', 'ПдЗх', 'Зх', 'ПнЗх'];
