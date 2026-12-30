import { setupGlass } from './glass.js';
import { createJournal } from '../core/journal.js';
import { freshness } from '../core/freshness.js';
import { createAlertNormalizer, createEmptyAlertsSnapshot, normalizeName } from '../core/alerts.js';
import { AlertsService } from '../core/alerts-service.js';
import { TracksService } from '../core/tracks-service.js';
import { BallisticService } from '../core/ballistic-service.js';
import { sortTracksForList } from '../core/tracks.js';
import {
  DEFAULT_FORECAST_MINUTES,
  computeTrackForecast,
  formatForecastSummary,
  normalizeForecastMinutes,
} from '../core/forecast.js';
import {
  DEFAULT_WATCH_PREFS,
  WATCH_RADII,
  WatchMonitor,
  buildWatchContext,
  describeWatchArea,
  loadWatchPrefs,
  normalizeWatchPrefs,
  saveWatchPrefs,
} from '../core/watch.js';
import {
  appendAnalyticsSample,
  computeAnalytics,
  loadAnalyticsHistory,
  saveAnalyticsHistory,
} from '../core/analytics.js';
import {
  isNewYearSeason,
  markNewYearGreeted,
  newYearGreeting,
  newYearNumber,
  shouldGreetNewYear,
} from '../core/holiday.js';
import { MapView } from '../map/MapView.js';
import { AlertNotifier, formatAlertNotificationBody } from './notify.js';
import { patchKeyedList } from './keyed-list.js';
import {
  ALERT_LEVEL_META,
  CITIES,
  LANDMARKS,
  SCOPE_LABELS,
  TARGET_TYPES,
  TARGET_TYPE_ORDER,
  targetTypeMeta,
} from '../data/meta.js';
import { icon, targetStaticGlyph } from '../lib/icons.js';
import {
  escapeHtml,
  formatBearing,
  formatDurationSince,
  formatKyivShort,
  formatKyivTime,
  formatRelative,
  kyivParts,
  pluralUk,
} from '../lib/format.js';
import { clamp } from '../lib/geo.js';

const KYIV_DATE_FMT = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv',
  day: 'numeric',
  month: 'long',
});

const PLANE_SVG = `<svg class="icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2L17.8 19.2Z"/></svg>`;

const $ = (id) => document.getElementById(id);

// Одиночний HTML-файл (standalone) може вбудувати дані карти в window.__YUNE_EMBED__
// і вказати власну базу API (наприклад, http://127.0.0.1:8787 для file://).
const EMBED = typeof window !== 'undefined' && window.__YUNE_EMBED__ ? window.__YUNE_EMBED__ : null;
const API_BASE = String(EMBED?.apiBase ?? '').replace(/\/+$/, '');
const apiUrl = (path) => `${API_BASE}${path}`;
// База статичних файлів застосунку (Vite base): '/' для Render і '/yune-radar/' для GitHub Pages.
const APP_BASE = String((import.meta.env && import.meta.env.BASE_URL) || '/').replace(/\/?$/, '/');

let journal;
const APP_VERSION = '2.0.0';
const UI_STORAGE_KEY = 'yune-radar:ui:v1';
const FILTERS_STORAGE_KEY = 'yune-radar:filters:v1';
const UI_THEMES = ['aurora', 'cyber', 'ember'];
const APP_TABS = ['alerts', 'targets', 'analytics'];
const TARGET_SIZE_SCALES = { s: 0.84, m: 1, l: 1.22 };
const DEFAULT_UI_PREFS = {
  theme: 'aurora',
  targetSize: 'm',
  trajectories: true,
  settlements: true,
  scan: true,
  motion: true,
  forecastMinutes: DEFAULT_FORECAST_MINUTES,
  snow: true,
};

function loadUiPrefs() {
  try {
    const parsed = JSON.parse(localStorage.getItem(UI_STORAGE_KEY) || '{}');
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_UI_PREFS };
    return {
      theme: UI_THEMES.includes(parsed.theme) ? parsed.theme : DEFAULT_UI_PREFS.theme,
      targetSize: ['s', 'm', 'l'].includes(parsed.targetSize) ? parsed.targetSize : DEFAULT_UI_PREFS.targetSize,
      trajectories: parsed.trajectories !== false,
      settlements: parsed.settlements !== false,
      scan: parsed.scan !== false,
      motion: parsed.motion !== false,
      forecastMinutes: normalizeForecastMinutes(parsed.forecastMinutes ?? DEFAULT_FORECAST_MINUTES, DEFAULT_FORECAST_MINUTES),
      snow: parsed.snow !== false,
    };
  } catch {
    return { ...DEFAULT_UI_PREFS };
  }
}

let uiPrefs = loadUiPrefs();

function saveUiPrefs() {
  try {
    localStorage.setItem(UI_STORAGE_KEY, JSON.stringify(uiPrefs));
  } catch {
    /* приватний режим або переповнене сховище — не критично */
  }
}

function loadFilterPrefs() {
  const fallback = { tab: 'alerts', alertFilter: 'all', alertQuery: '', typeFilters: null };
  try {
    const parsed = JSON.parse(localStorage.getItem(FILTERS_STORAGE_KEY) || '{}');
    if (!parsed || typeof parsed !== 'object') return fallback;
    const tab = APP_TABS.includes(parsed.tab) ? parsed.tab : 'alerts';
    const alertFilter = ['all', 'red', 'yellow'].includes(parsed.alertFilter) ? parsed.alertFilter : 'all';
    const alertQuery = typeof parsed.alertQuery === 'string' ? parsed.alertQuery.slice(0, 120) : '';
    let typeFilters = null;
    if (Array.isArray(parsed.typeFilters)) {
      const valid = [...new Set(parsed.typeFilters.filter((type) => TARGET_TYPE_ORDER.includes(type)))];
      typeFilters = valid.length ? new Set(valid) : null;
    }
    return { tab, alertFilter, alertQuery, typeFilters };
  } catch {
    return fallback;
  }
}

function saveFilterPrefs() {
  try {
    localStorage.setItem(
      FILTERS_STORAGE_KEY,
      JSON.stringify({
        tab: state.tab,
        alertFilter: state.alertFilter,
        alertQuery: state.alertQuery,
        typeFilters: state.typeFilters ? [...state.typeFilters] : null,
      }),
    );
  } catch {
    /* приватний режим або переповнене сховище — не критично */
  }
}

const initialFilters = loadFilterPrefs();

const state = {
  map: null,
  mapReady: false,
  normalizer: null,
  alertsService: null,
  tracksService: null,
  ballisticService: null,
  alerts: createEmptyAlertsSnapshot(),
  tracks: null,
  ballistic: null,
  tab: initialFilters.tab,
  alertFilter: initialFilters.alertFilter,
  alertQuery: initialFilters.alertQuery,
  selectedAlertId: null,
  selectedZoneId: null,
  selectedTargetId: null,
  typeFilters: initialFilters.typeFilters,
  alertById: new Map(),
  zoneEntryById: new Map(),
  zonesFeatures: [],
  watchPrefs: loadWatchPrefs(),
  watchContext: null,
  watchMonitor: new WatchMonitor(),
  analyticsHistory: loadAnalyticsHistory(),
  analytics: null,
};

let notifier = null;
let tooltipPinned = false;
let pinnedSettlementKey = null;
let tickerId = null;
let refreshSpinTimer = null;
let easterBurstTimer = null;
let greetingTimer = null;
let typedBuffer = '';

/* ─────────────────────────── Іконки та дросельовані оновлення ─────────────────────────── */

function hydrateIcons() {
  document.querySelectorAll('[data-icon]').forEach((el) => {
    const name = el.dataset.icon;
    if (el.tagName === 'BUTTON') {
      const label = el.getAttribute('title') || el.getAttribute('aria-label') || '';
      el.innerHTML = `${icon(name, 18)}<span class="sr-only">${escapeHtml(label)}</span>`;
    } else {
      el.innerHTML = icon(name, 16);
    }
  });
}

function setButtonIcon(btn, name, label) {
  btn.innerHTML = `${icon(name, 18)}<span class="sr-only">${escapeHtml(label)}</span>`;
}

function clearChildren(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/* ─────────────────────────── Тултіп ─────────────────────────── */

function positionTooltip(clientX, clientY) {
  const el = $('tooltip');
  const shell = $('map-shell');
  if (el.hidden) return;
  const rect = shell.getBoundingClientRect();
  const ttRect = el.getBoundingClientRect();
  const pad = 10;
  let x = clientX - rect.left + 16;
  let y = clientY - rect.top + 18;
  if (x + ttRect.width > rect.width - pad) x = clientX - rect.left - ttRect.width - 16;
  if (y + ttRect.height > rect.height - pad) y = clientY - rect.top - ttRect.height - 18;
  x = clamp(x, pad, Math.max(pad, rect.width - ttRect.width - pad));
  y = clamp(y, 58, Math.max(58, rect.height - ttRect.height - pad));
  el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

function showTooltip(html, clientX, clientY) {
  const el = $('tooltip');
  if (el.hidden || el._html !== html) {
    el._html = html;
    el.innerHTML = html;
    el.hidden = false;
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
  }
  positionTooltip(clientX, clientY);
}

function hideTooltip(force = false) {
  const el = $('tooltip');
  if (tooltipPinned && !force) return;
  if (force) tooltipPinned = false;
  el.hidden = true;
}

function zoneTooltipHtml(props) {
  const snapshot = state.alerts;
  const zoneState = snapshot.zones?.[props.id];
  const level = zoneState?.level === 'red' || zoneState?.level === 'yellow' ? zoneState.level : 'none';
  const entry = state.zoneEntryById.get(props.id) || null;
  const meta = ALERT_LEVEL_META[level];
  const now = Date.now();
  const rows = [];
  if (entry && level !== 'none') {
    if (entry.scope === 'oblast') rows.push(['Охоплення', 'уся область']);
    if (entry.startedAt) {
      rows.push(['Триває', formatDurationSince(entry.startedAt, now)]);
      rows.push(['Початок', formatKyivShort(entry.startedAt)]);
    } else {
      rows.push(['Початок', 'уточнюється']);
    }
    if (entry.alertLabel) rows.push(['Тип', entry.alertLabel]);
  }
  return `
    <div class="tt">
      <div class="tt__pill tt__pill--${level}"><i class="swatch swatch--${level === 'red' ? 'red' : level === 'yellow' ? 'yellow' : 'idle'}"></i>${escapeHtml(meta.label)}</div>
      <div class="tt__title">${escapeHtml(props.name)}</div>
      ${props.kind === 'raion' ? `<div class="tt__sub">${escapeHtml(props.oblast)}</div>` : ''}
      ${
        rows.length
          ? `<div class="tt__rows" style="margin-top:8px">${rows
              .map(([label, value]) => `<div class="tt__row"><span class="tt__label">${escapeHtml(label)}</span><span class="tt__value">${escapeHtml(value)}</span></div>`)
              .join('')}</div>`
          : ''
      }
      <div class="tt__hint">${escapeHtml(level === 'none' ? 'За даними джерела тривоги в цій зоні немає.' : meta.hint)}</div>
    </div>`;
}

function targetTooltipHtml(track) {
  const meta = targetTypeMeta(track.type);
  const now = Date.now();
  const rows = [];
  rows.push(['Модель', meta.model || meta.label]);
  rows.push(['Кількість', `${track.count} ${pluralUk(track.count, 'одиниця', 'одиниці', 'одиниць')}`]);
  rows.push(['Напрямок', track.heading != null ? formatBearing(track.heading) : 'невідомий']);
  if (track.speedKmh != null) rows.push(['Швидкість', `${Math.round(track.speedKmh)} км/год`]);
  if (track.confidence != null) rows.push(['Впевненість', `${Math.round(track.confidence * 100)}%`]);
  rows.push(['Тип сигналу', track.displayClass === 'region_signal' ? 'сигнал по регіону' : 'точкова ціль']);
  if (track.trackState === 'extrapolated') rows.push(['Стан', 'екстраполяція']);
  rows.push(['Оновлено', formatRelative(track.updatedAt, now)]);
  if (track.firstSeenAt) rows.push(['Вперше', formatKyivShort(track.firstSeenAt)]);
  const forecastMinutes = normalizeForecastMinutes(uiPrefs.forecastMinutes, DEFAULT_FORECAST_MINUTES);
  if (forecastMinutes > 0) {
    const forecast = computeTrackForecast(track, { minutes: forecastMinutes });
    if (forecast) rows.push(['Прогноз', `${formatForecastSummary(forecast)} · пунктир (не спостереження)`]);
  }

  const sources = track.sources.slice(0, 6);
  const moreSources = track.sources.length - sources.length;

  return `
    <div class="tt" style="--tt-color:${meta.color}">
      <div class="tt__head">
        <span class="tt__glyph">${targetStaticGlyph(track.type, meta.color)}</span>
        <div class="tt__heading">
          <div class="tt__title">${escapeHtml(meta.label)}${track.count > 1 ? ` ×${track.count}` : ''}</div>
          <div class="tt__sub">${escapeHtml(track.place)}${track.placeApprox ? ' (орієнтовно)' : ''}${track.regionLabel ? ` · ${escapeHtml(track.regionLabel)}` : ''}</div>
        </div>
      </div>
      <div class="tt__pill tt__pill--target">${track.lowConfidence ? 'Орієнтовне положення' : 'Підтверджена ціль'}</div>
      <div class="tt__rows">
        ${rows.map(([label, value]) => `<div class="tt__row"><span class="tt__label">${escapeHtml(label)}</span><span class="tt__value">${escapeHtml(value)}</span></div>`).join('')}
      </div>
      ${
        sources.length
          ? `<div class="tt__sources">${sources.map((s) => `<span class="tt__source">${escapeHtml(s)}</span>`).join('')}${moreSources > 0 ? `<span class="tt__source">+${moreSources}</span>` : ''}</div>`
          : ''
      }
      <div class="tt__hint">${
        track.displayClass === 'region_signal'
          ? 'Ціль локалізована за сигналом у регіоні — пунктирне коло показує можливу зону неточності.'
          : 'Позиція звірена з кількох джерел. Маркер рухається лише між отриманими координатами.'
      }</div>
    </div>`;
}

function settlementTooltipHtml(place) {
  const rows = [['Тип', place.kind]];
  if (place.pop > 0) rows.push(['Населення', `≈ ${Math.round(place.pop).toLocaleString('uk-UA')}`]);
  if (place.district) rows.push(['Район', place.district]);
  if (place.oblast) rows.push(['Область', place.oblast]);
  return `
    <div class="tt">
      <div class="tt__pill tt__pill--place">Населений пункт</div>
      <div class="tt__title">${escapeHtml(place.name)}</div>
      <div class="tt__rows" style="margin-top:6px">
        ${rows.map(([label, value]) => `<div class="tt__row"><span class="tt__label">${escapeHtml(label)}</span><span class="tt__value">${escapeHtml(value)}</span></div>`).join('')}
      </div>
      <div class="tt__hint">Підписи з’являються з наближенням карти; дрібні села — на більшому зумі.</div>
    </div>`;
}

/* ─────────────────────────── Тости ─────────────────────────── */

function pushToast({ kind = 'info', iconName = 'info', title, text = '', timeout = 6500, passThrough = false }) {
  const stack = $('toast-stack');
  if (!stack) return null;
  const el = document.createElement('div');
  el.className = `toast toast--${kind}${passThrough ? ' toast--pass-through' : ''}`;
  el.setAttribute('role', kind === 'danger' ? 'alert' : 'status');
  el.innerHTML = `<span class="toast__icon">${icon(iconName, 18)}</span><div class="toast__body"><div class="toast__title"></div>${text ? '<div class="toast__text"></div>' : ''}</div><button class="toast__close" type="button" aria-label="Закрити">${icon('x', 14)}</button>`;
  el.querySelector('.toast__title').textContent = title;
  if (text) el.querySelector('.toast__text').textContent = text;
  const close = () => {
    if (!el.isConnected) return;
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 280);
  };
  el.querySelector('.toast__close').addEventListener('click', close);
  stack.appendChild(el);
  while (stack.children.length > 4) stack.firstElementChild.remove();
  if (timeout) setTimeout(close, timeout);
  return el;
}

/* ─────────────────────────── Масштаб карти ─────────────────────────── */

function zoomDetailLabel(k) {
  if (k < 1.25) return 'огляд';
  if (k < 1.9) return 'райони';
  if (k < 2.6) return 'міста';
  if (k < 3.5) return 'містечка';
  return 'села';
}

function updateZoomReadout(k) {
  const value = $('map-zoom-value');
  const detail = $('map-zoom-detail');
  const scale = `×${k < 9.95 ? k.toFixed(1) : Math.round(k)}`;
  const level = zoomDetailLabel(k);
  if (value && value.textContent !== scale) value.textContent = scale;
  if (detail && detail.textContent !== level) detail.textContent = level;
}

/* ─────────────────────────── Статус, HUD, годинник ─────────────────────────── */

function bindDataDialog() {
  const dialog = $('data-dialog');
  const note = $('shelter-note');
  const message = $('note-status');
  const storageKey = 'yune.shelterNote.v1';
  try { note.value = localStorage.getItem(storageKey) || ''; }
  catch { message.textContent = 'Сховище недоступне'; }
  note.oninput = () => { message.textContent = 'Не збережено'; };
  $('note-save').onclick = () => {
    try {
      localStorage.setItem(storageKey, note.value);
      message.textContent = 'Збережено';
    } catch { message.textContent = 'Не вдалося зберегти'; }
  };
  $('note-remove').onclick = () => {
    if (!confirm('Стерти нотатку про укриття?')) return;
    try {
      localStorage.removeItem(storageKey);
      note.value = '';
      message.textContent = 'Стерто';
    } catch { message.textContent = 'Не вдалося стерти'; }
  };
  const legend = $('map-legend');
  legend.open = window.matchMedia('(min-width: 1180px) and (min-height: 700px)').matches;
  legend.addEventListener('keydown', event => {
    if (event.key === 'Escape' && legend.open) {
      event.stopPropagation();
      legend.open = false;
    }
  });
  $('map-hud').onclick = $('conn-status').onclick = () => {
    // У повноекранному режимі діалог має бути всередині карти.
    const parent = fullscreenElement() === $('map-shell') ? $('map-shell') : $('app');
    if (dialog.parentElement !== parent) parent.append(dialog);
    dialog.showModal();
    dialog.scrollTop = 0;
    refreshStatusUi();
  };
  $('data-close').onclick = () => dialog.close();
  $('data-refresh').onclick = () => state.alertsService ? $('btn-refresh').click() : location.reload();
  window.addEventListener('offline', refreshStatusUi);
}

const feedLabels = { live: 'Актуальні', paused: 'Пауза', connecting: 'Очікування', offline: 'Немає зв’язку', stale: 'Застарілі' };

function refreshStatusUi() {
  const { connection: conn, rows } = freshness(state, Date.now(), navigator.onLine !== false);
  if ($('data-dialog').open) {
    const list = $('feed-list');
    for (const row of rows) {
      let line = $('feed-' + row.key);
      if (!line) {
        line = document.createElement('div');
        line.id = 'feed-' + row.key;
        line.innerHTML = '<strong></strong><span></span><time></time>';
        line.firstChild.textContent = row.name;
        list.append(line);
      }
      line.dataset.state = row.status;
      line.children[1].textContent = feedLabels[row.status];
      line.lastChild.textContent = row.at ? formatKyivTime(row.at, true) + ' · ' + formatRelative(row.at) : 'Ще немає даних';
    }
  }
  const pill = $('conn-status');
  const label = { live: 'LIVE', stale: 'ЗАТРИМКА', offline: 'ОФЛАЙН', connecting: 'З’ЄДНАННЯ' }[conn];
  if (pill.dataset.state !== conn || $('conn-status-text').textContent !== label) {
    $('app').dataset.connection = pill.dataset.state = conn;
    $('conn-status-text').textContent = label;
    pill.title = 'Стан джерел та моє укриття';
    pill.setAttribute('aria-label', label + ' · ' + pill.title);
    const hud = $('map-hud');
    hud.classList.remove('is-live', 'is-stale', 'is-offline', 'is-connecting');
    hud.classList.add('is-' + conn);
  }
  const title = $('hud-title');
  const sub = $('hud-sub');
  const problem = rows.filter(r => r.status !== 'live');
  const alertTime = rows[0].at;
  if (conn === 'live') {
    title.textContent = 'ТРИВОГИ · ' + formatKyivTime(alertTime, true);
    sub.textContent = formatRelative(alertTime) + ' · київський час · автооновлення';
  } else {
    title.textContent = conn === 'offline' ? 'НЕМАЄ ЗВ’ЯЗКУ' : conn === 'connecting' ? 'ОЧІКУЄМО ДАНІ' : 'ЗАТРИМКА ДАНИХ';
    sub.textContent = conn === 'offline' ? 'Перевірте офіційні сповіщення' : problem.map(r => r.name).join(' · ');
  }
}

function updateClock(now = Date.now()) {
  const p = kyivParts(now);
  const timeStr = `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}:${String(p.second).padStart(2, '0')}`;
  const timeEl = $('clock-time');
  if (timeEl.textContent !== timeStr) timeEl.textContent = timeStr;
  const dateStr = `${KYIV_DATE_FMT.format(now)} · Київ`;
  const dateEl = $('clock-date');
  if (dateEl.textContent !== dateStr) dateEl.textContent = dateStr;
}

function refreshRelativeTexts(now = Date.now()) {
  document.querySelectorAll('[data-since]').forEach((el) => {
    const value = formatDurationSince(Number(el.dataset.since), now);
    if (el.textContent !== value) el.textContent = value;
  });
  document.querySelectorAll('[data-relative]').forEach((el) => {
    const value = formatRelative(Number(el.dataset.relative), now);
    if (el.textContent !== value) el.textContent = value;
  });
  // «Триває …» у підказці, якщо вона відкрита й прив'язана до часу
  const b = state.ballistic;
  if (b?.active) {
    $('ballistic-sub').textContent = b.updatedAt
      ? `Оновлено ${formatRelative(b.updatedAt, now)} · негайно прямуйте в укриття!`
      : 'Негайно прямуйте в укриття!';
  }
  refreshStatusUi();
}

let seasonMinute;
function tick() {
  const now = Date.now();
  const minute = Math.floor(now / 60000);
  if (seasonMinute !== minute) {
    seasonMinute = minute;
    applySnowLayer();
  }
  updateClock(now);
  refreshRelativeTexts(now);
}

function startTicker() {
  if (tickerId) clearInterval(tickerId);
  tickerId = setInterval(tick, 1000);
}

/* ─────────────────────────── Статистика та вкладки ─────────────────────────── */

function renderStats() {
  const a = state.alerts;
  const t = state.tracks;
  const hasAlerts = Boolean(a.hasData);
  const hasTracks = Boolean(t?.hasData);

  $('stat-red-value').textContent = hasAlerts ? String(a.stats.entriesRed) : '—';
  $('stat-yellow-value').textContent = hasAlerts ? String(a.stats.entriesYellow) : '—';
  $('stat-targets-value').textContent = hasTracks ? String(t.stats.totalUnits) : '—';

  $('stat-red-hint').textContent = hasAlerts
    ? `${a.stats.redZones} ${pluralUk(a.stats.redZones, 'зона', 'зони', 'зон')} на карті`
    : 'областей, районів, міст';
  $('stat-yellow-hint').textContent = hasAlerts
    ? `${a.stats.yellowZones} ${pluralUk(a.stats.yellowZones, 'зона', 'зони', 'зон')} на карті`
    : 'попередження';
  $('stat-targets-hint').textContent = hasTracks
    ? `${t.stats.groups} ${pluralUk(t.stats.groups, 'група', 'групи', 'груп')} · ${t.stats.totalUnits} од.`
    : 'групи · од.';

  $('tab-count-alerts').textContent = hasAlerts ? String(a.stats.totalEntries) : '—';
  $('tab-count-alerts').title = hasAlerts ? `${a.stats.entriesRed} червоних · ${a.stats.entriesYellow} жовтих` : '';
  // Лічильник вкладки «Цілі» = кількість рядків (груп) у списку; велика цифра статистики = загальна кількість одиниць.
  $('tab-count-targets').textContent = hasTracks ? String(t.stats.groups) : '—';
  $('tab-count-targets').title = hasTracks ? `${t.stats.groups} груп · ${t.stats.totalUnits} цілей` : '';
}

function switchTab(tab, { focus = false } = {}) {
  if (!APP_TABS.includes(tab)) return;
  state.tab = tab;
  $('app').dataset.tab = tab;
  for (const name of APP_TABS) {
    const isActive = name === tab;
    const btn = $(`tab-${name}`);
    if (!btn) continue;
    btn.classList.toggle('is-active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
    btn.tabIndex = isActive ? 0 : -1;
    const panel = $(`panel-${name}`);
    if (panel) panel.hidden = !isActive;
    if (isActive && focus) btn.focus({ preventScroll: true });
  }
  if (tab === 'analytics') renderAnalytics();
  saveFilterPrefs();
}

function setAlertFilter(filter) {
  state.alertFilter = filter;
  document.querySelectorAll('#alert-filter [data-filter]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.filter === filter);
  });
  saveFilterPrefs();
}

/* ─────────────────────────── Тривоги: індекси та рендер ─────────────────────────── */

function rebuildZoneEntryIndex() {
  const snapshot = state.alerts;
  state.alertById = new Map(snapshot.entries.map((entry) => [entry.id, entry]));
  const index = new Map();
  for (const entry of snapshot.entries) {
    for (const zoneId of entry.zoneIds) {
      const prev = index.get(zoneId);
      if (!prev) {
        index.set(zoneId, entry);
      } else {
        // Пріоритет: червоний рівень, далі конкретніша зона (район/місто)
        const prevRank = prev.level === 'red' ? 2 : 1;
        const nextRank = entry.level === 'red' ? 2 : 1;
        const prevScope = prev.scope === 'raion' ? 2 : 1;
        const nextScope = entry.scope === 'raion' ? 2 : 1;
        if (nextRank > prevRank || (nextRank === prevRank && nextScope > prevScope)) index.set(zoneId, entry);
      }
    }
  }
  state.zoneEntryById = index;
}

function alertMetaText(entry) {
  const place = entry.scope === 'oblast' ? 'Уся область' : entry.scope === 'city' ? 'Місто' : entry.oblast;
  if (entry.level === 'yellow') return `${place} · попередження про загрозу`;
  const typeText = entry.alertType === 'AIR' ? 'Повітряна тривога' : entry.alertLabel;
  return `${place} · ${typeText}`;
}

function createAlertRow() {
  const el = document.createElement('article');
  el.className = 'alert-row';
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  el.innerHTML = `
    <span class="alert-row__bar" aria-hidden="true"></span>
    <div class="alert-row__body">
      <div class="alert-row__top">
        <h3 class="alert-row__name"></h3>
        <span class="pill"></span>
      </div>
      <div class="alert-row__meta"></div>
      <div class="alert-row__foot">
        <span class="alert-row__timer"></span>
        <span class="alert-row__scope"></span>
      </div>
    </div>`;
  const activate = () => {
    const entry = state.alertById.get(el.dataset.key);
    if (entry) selectAlert(entry);
  };
  el.addEventListener('click', activate);
  el.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      activate();
    }
  });
  return el;
}

function updateAlertRow(el, entry) {
  const active = state.selectedAlertId === entry.id;
  el.className = `alert-row alert-row--${entry.level}${active ? ' is-active' : ''}`;
  el.setAttribute('aria-pressed', String(active));
  el.dataset.entryId = entry.id;
  el.querySelector('.alert-row__name').textContent = entry.name;

  const pill = el.querySelector('.pill');
  let pillText;
  if (entry.level === 'red') {
    pillText = entry.alertType === 'AIR' ? 'Тривога' : entry.alertLabel;
  } else {
    pillText = 'Жовтий рівень';
  }
  pill.textContent = pillText;
  pill.className = `pill pill--${entry.level}`;
  pill.title = entry.alertLabel || ALERT_LEVEL_META[entry.level].label;

  el.querySelector('.alert-row__meta').textContent = alertMetaText(entry);

  const timerEl = el.querySelector('.alert-row__timer');
  if (Number.isFinite(entry.startedAt) && entry.startedAt > 0) {
    if (timerEl.dataset.sinceKey !== String(entry.startedAt)) {
      timerEl.dataset.sinceKey = String(entry.startedAt);
      timerEl.innerHTML = `${icon('clock', 12)}<span data-since="${entry.startedAt}">${escapeHtml(formatDurationSince(entry.startedAt, Date.now()))}</span>`;
    }
    timerEl.classList.remove('alert-row__timer--muted');
  } else {
    delete timerEl.dataset.sinceKey;
    timerEl.classList.add('alert-row__timer--muted');
    timerEl.textContent = 'Час початку уточнюється';
  }

  const scopeEl = el.querySelector('.alert-row__scope');
  scopeEl.textContent = SCOPE_LABELS[entry.scope] || 'район';
}

function renderAlertNote() {
  const snap = state.alerts;
  const note = $('alert-note');
  let text = '';
  let danger = false;
  if (snap.paused) {
    text = 'Автоматичне оновлення тривог призупинено джерелом — показано останні офіційні дані.';
    danger = true;
  } else if (snap.hasData && snap.stale) {
    text = 'Джерело тривог тимчасово недоступне — показано останні отримані дані.';
    danger = true;
  } else if (snap.hasData && snap.stats.entriesYellow > 0) {
    text = 'Жовтий рівень — попередження про можливу загрозу. Червоний — негайно в укриття.';
  }
  note.hidden = !text;
  note.textContent = text;
  note.classList.toggle('alert-note--danger', danger);
}

function listStateHtml({ variant = '', iconName = 'shield', title, text, action = null }) {
  return `<div class="list-state ${variant}">
    <span class="list-state__icon">${icon(iconName, 22)}</span>
    <div class="list-state__title">${escapeHtml(title)}</div>
    <div class="list-state__text">${escapeHtml(text)}</div>
    ${action ? `<button class="btn" type="button" data-action="${escapeHtml(action.name)}">${escapeHtml(action.label)}</button>` : ''}
  </div>`;
}

function renderAlerts() {
  const snap = state.alerts;
  const list = $('alert-list');
  renderAlertNote();

  if (!snap.hasData) {
    if (snap.error) {
      list.innerHTML = listStateHtml({
        variant: 'list-state--danger',
        iconName: 'alert',
        title: 'Не вдалося отримати тривоги',
        text: `${snap.error}. Перевірте з’єднання або спробуйте ще раз.`,
        action: { name: 'retry-alerts', label: 'Спробувати ще раз' },
      });
    } else {
      list.innerHTML = '<div class="skeleton-row"></div><div class="skeleton-row"></div><div class="skeleton-row"></div><div class="skeleton-row"></div>';
    }
    return;
  }

  const q = normalizeName(state.alertQuery);
  const filtered = snap.entries.filter((entry) => {
    if (state.alertFilter !== 'all' && entry.level !== state.alertFilter) return false;
    if (!q) return true;
    return normalizeName(entry.name).includes(q) || normalizeName(entry.oblast).includes(q);
  });

  if (!filtered.length) {
    const hasAny = snap.entries.length > 0;
    list.innerHTML = hasAny
      ? listStateHtml({
          variant: 'list-state--idle',
          iconName: 'info',
          title: 'Нічого не знайдено',
          text: 'Спробуйте змінити фільтр або пошуковий запит.',
          action: { name: 'reset-alert-filter', label: 'Скинути фільтри' },
        })
      : listStateHtml({
          iconName: 'shield',
          title: 'Тривог немає — все спокійно',
          text: 'За даними RadarUA та UkraineAlarm активних тривог зараз немає. Yune на зв’язку ♡',
        });
    return;
  }

  patchKeyedList(list, filtered, {
    key: (entry) => entry.id,
    create: createAlertRow,
    update: updateAlertRow,
  });
}

function focusAlertRowInPanel(entryId) {
  if (window.innerWidth <= 960) return;
  const row = Array.from($('alert-list').children).find((el) => el.dataset.key === entryId);
  row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function ensureAlertVisible(entry) {
  const q = normalizeName(state.alertQuery);
  const matchesQuery = !q || normalizeName(entry.name).includes(q) || normalizeName(entry.oblast).includes(q);
  const matchesFilter = state.alertFilter === 'all' || state.alertFilter === entry.level;
  if (matchesQuery && matchesFilter) return;
  setAlertFilter('all');
  state.alertQuery = '';
  const search = $('alert-search');
  if (search.value) search.value = '';
}

function scrollMapIntoView() {
  if (window.innerWidth <= 960) {
    $('map-shell').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function selectAlert(entry) {
  state.selectedAlertId = entry.id;
  state.selectedZoneId = entry.zoneId || null;
  state.selectedTargetId = null;
  state.map?.setSelectedTarget(null);
  tooltipPinned = false;
  pinnedSettlementKey = null;
  hideTooltip(true);
  if (state.mapReady) {
    state.map.setSelectedZones(entry.zoneIds);
    state.map.focusZones(entry.zoneIds);
  }
  renderAlerts();
  focusAlertRowInPanel(entry.id);
  scrollMapIntoView();
}

function clearZoneSelection() {
  tooltipPinned = false;
  pinnedSettlementKey = null;
  hideTooltip(true);
  const hadSelection = state.selectedZoneId || state.selectedAlertId;
  state.selectedZoneId = null;
  state.selectedAlertId = null;
  state.map?.setSelectedZones([]);
  if (hadSelection) renderAlerts();
}

/* ─────────────────────────── Цілі: фільтри та рендер ─────────────────────────── */

function presentTypes() {
  const stats = state.tracks?.stats?.byType || {};
  return TARGET_TYPE_ORDER.filter((type) => (stats[type]?.units || 0) > 0);
}

function isTypeActive(type) {
  return state.typeFilters === null || state.typeFilters.has(type);
}

function toggleTypeFilter(type) {
  if (!type) {
    state.typeFilters = null;
  } else if (state.typeFilters === null) {
    state.typeFilters = new Set([type]);
  } else {
    const next = new Set(state.typeFilters);
    if (next.has(type)) next.delete(type);
    else next.add(type);
    const present = presentTypes();
    const coversAll = present.length > 0 && present.every((t) => next.has(t));
    state.typeFilters = next.size === 0 || coversAll ? null : next;
  }
  applyTypeFilters();
}

/* ─────────────────────────── Аналітика: ніч / тиждень ─────────────────────────── */

function recordAnalyticsSample() {
  const a = state.alerts;
  const t = state.tracks;
  const hasAlerts = Boolean(a?.hasData);
  const hasTracks = Boolean(t?.hasData);
  if (!hasAlerts && !hasTracks) return;
  state.analyticsHistory = appendAnalyticsSample(
    state.analyticsHistory,
    {
      red: hasAlerts ? a.stats.entriesRed : 0,
      yellow: hasAlerts ? a.stats.entriesYellow : 0,
      targets: hasTracks ? t.stats.totalUnits : 0,
      groups: hasTracks ? t.stats.groups : 0,
    },
    Date.now(),
  );
  saveAnalyticsHistory(state.analyticsHistory);
}

function analyticsBarRow({ label, night, day, nightPct, dayPct, color = 'var(--accent-b)' }) {
  return `<div class="analytics-split">
    <div class="analytics-split__head">
      <span class="analytics-split__label">${escapeHtml(label)}</span>
      <span class="analytics-split__total">${night + day}</span>
    </div>
    <div class="analytics-split__bar" role="img" aria-label="${escapeHtml(label)}: ніч ${night}, день ${day}">
      <i class="analytics-split__night" style="width:${nightPct}%"></i>
      <i class="analytics-split__day" style="width:${dayPct}%;background:${color}"></i>
    </div>
    <div class="analytics-split__legend">
      <span><i class="analytics-dot analytics-dot--night"></i>${icon('moon', 11)} Ніч 22:00–06:00 · <strong>${night}</strong> (${nightPct}%)</span>
      <span><i class="analytics-dot analytics-dot--day"></i>${icon('sun', 11)} День · <strong>${day}</strong> (${dayPct}%)</span>
      ${night + day === 0 ? '<span class="analytics-muted">Немає даних зараз</span>' : ''}
    </div>
  </div>`;
}

function renderAnalytics() {
  const body = $('analytics-body');
  if (!body) return;
  if (!state.alerts.hasData || !state.tracks?.hasData) {
    body.textContent = 'Для повного зведення потрібні дані тривог і цілей. Історію тривог можна переглянути в архіві на карті.';
    return;
  }
  const now = Date.now();
  const analytics = computeAnalytics({
    alerts: state.alerts,
    tracks: state.tracks,
    history: state.analyticsHistory,
    now,
  });
  state.analytics = analytics;
  const { current, nightDay, byType, topOblasts: oblasts, week } = analytics;
  const share = (part, total) => (total > 0 ? Math.round((part / total) * 100) : 0);

  const alertSplit = nightDay.alerts;
  const targetSplit = nightDay.targets;
  const alertKnown = alertSplit.night + alertSplit.day;
  const targetKnown = targetSplit.night + targetSplit.day;

  const daysHtml = week.days
    .map((day) => {
      const height = week.peakRed > 0 ? Math.max(day.red > 0 ? 8 : 3, Math.round((day.red / week.peakRed) * 100)) : 3;
      const title = `${day.label}, ${day.day}.${String(day.month).padStart(2, '0')}: макс. червоних ${day.red}, жовтих ${day.yellow}, цілей ${day.targets}, знімків ${day.samples}`;
      return `<div class="analytics-day${day.hasData ? '' : ' is-empty'}${week.peakRed > 0 && day.red === week.peakRed ? ' is-peak' : ''}" title="${escapeHtml(title)}">
        <div class="analytics-day__plot"><i style="height:${height}%"></i></div>
        <div class="analytics-day__value">${day.red || '·'}</div>
        <div class="analytics-day__label">${escapeHtml(day.label)}<span>${day.day}</span></div>
      </div>`;
    })
    .join('');

  const maxType = Math.max(1, ...byType.map((item) => item.units));
  const typesHtml = byType.length
    ? byType
        .map(
          (item) => `<div class="analytics-row">
            <span class="analytics-row__name"><i class="analytics-dot" style="background:${item.color}"></i>${escapeHtml(item.short || item.label)}</span>
            <span class="analytics-row__bar"><i style="width:${Math.max(6, Math.round((item.units / maxType) * 100))}%;background:${item.color}"></i></span>
            <span class="analytics-row__value">${item.units} <small>од. · ${item.groups} гр.</small></span>
          </div>`,
        )
        .join('')
    : '<p class="analytics-empty">Зараз повітряних цілей немає.</p>';

  const maxOblast = Math.max(1, ...oblasts.map((item) => item.total));
  const oblastsHtml = oblasts.length
    ? oblasts
        .map(
          (item) => `<div class="analytics-row">
            <span class="analytics-row__name">${escapeHtml(item.oblast)}</span>
            <span class="analytics-row__bar"><i style="width:${Math.max(8, Math.round((item.total / maxOblast) * 100))}%;background:linear-gradient(90deg,#ff4d6b,#f6b23c)"></i></span>
            <span class="analytics-row__value">${item.red} <small>черв. · ${item.yellow} жовт.</small></span>
          </div>`,
        )
        .join('')
    : '<p class="analytics-empty">Активних тривог зараз немає.</p>';

  body.innerHTML = `
    <div class="analytics__note">${icon('info', 13)}<span>Ніч — це 22:00–06:00 за київським часом. Тижнева історія накопичується лише на цьому пристрої із живих даних.</span></div>
    <div class="analytics-tiles">
      <div class="analytics-tile analytics-tile--red"><span class="analytics-tile__label">Червоні тривоги</span><strong>${current.redEntries}</strong><small>${current.redZones} ${pluralUk(current.redZones, 'зона', 'зони', 'зон')} на карті</small></div>
      <div class="analytics-tile analytics-tile--amber"><span class="analytics-tile__label">Жовтий рівень</span><strong>${current.yellowEntries}</strong><small>${current.yellowZones} ${pluralUk(current.yellowZones, 'зона', 'зони', 'зон')} на карті</small></div>
      <div class="analytics-tile analytics-tile--cyan"><span class="analytics-tile__label">Цілі в повітрі</span><strong>${current.targetsUnits}</strong><small>${current.targetGroups} ${pluralUk(current.targetGroups, 'група', 'групи', 'груп')}</small></div>
    </div>

    <section class="analytics-card" aria-label="Ніч і день">
      <h3 class="analytics-card__title">${icon('moon', 15)} Ніч проти дня</h3>
      ${analyticsBarRow({
        label: 'Тривоги за часом початку',
        night: alertSplit.night,
        day: alertSplit.day,
        nightPct: share(alertSplit.night, alertKnown),
        dayPct: share(alertSplit.day, alertKnown),
        color: 'linear-gradient(90deg, #f6b23c, #ff8a3c)',
      })}
      ${analyticsBarRow({
        label: 'Цілі за часом першої появи (одиниці)',
        night: targetSplit.night,
        day: targetSplit.day,
        nightPct: share(targetSplit.night, targetKnown),
        dayPct: share(targetSplit.day, targetKnown),
        color: 'linear-gradient(90deg, #4cc9ff, #7c8cff)',
      })}
      ${alertSplit.unknown || targetSplit.unknown ? `<p class="analytics-muted">Без часу початку/появи: тривог ${alertSplit.unknown}, цілей ${targetSplit.unknown}.</p>` : ''}
    </section>

    <section class="analytics-card" aria-label="Тижнева історія">
      <h3 class="analytics-card__title">${icon('chart', 15)} Останні 7 днів</h3>
      <div class="analytics-week" role="img" aria-label="Максимум червоних тривог за останні 7 днів">${daysHtml}</div>
      <div class="analytics-week__meta">
        <span>Пік: <strong>${week.peakRed}</strong> ${pluralUk(week.peakRed, 'тривога', 'тривоги', 'тривог')}</span>
        <span>Середнє: <strong>${week.avgPeakRed}</strong>/день</span>
        <span>Нічна частка: <strong>${week.nightShare}%</strong></span>
      </div>
      ${
        week.hasHistory
          ? `<p class="analytics-muted">Знімків у локальній історії: ${week.sampleCount}. Висота стовпчика — максимум червоних тривог за день.</p>`
          : '<p class="analytics-empty">Історія лише починає накопичуватися — залиште вкладку відкритою, і тут з’являться дані за тиждень.</p>'
      }
    </section>

    <section class="analytics-card" aria-label="Типи цілей">
      <h3 class="analytics-card__title">${icon('radar', 15)} Типи цілей зараз</h3>
      <div class="analytics-rows">${typesHtml}</div>
    </section>

    <section class="analytics-card" aria-label="Найактивніші області">
      <h3 class="analytics-card__title">${icon('alert', 15)} Найактивніші області</h3>
      <div class="analytics-rows">${oblastsHtml}</div>
    </section>

    <p class="analytics__updated">Оновлено ${escapeHtml(formatKyivTime(now))} · київський час · дані RadarUA та UkraineAlarm</p>`;
}

/* ─────────────────────────── Сповіщення за зоною ─────────────────────────── */

function watchOblastList() {
  const set = new Set();
  for (const feature of state.zonesFeatures) {
    const oblast = feature.properties?.oblast;
    if (oblast) set.add(oblast);
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'uk'));
}

function populateWatchSelects() {
  const features = state.zonesFeatures;
  const oblastSel = $('watch-oblast');
  const citySel = $('watch-city');
  if (citySel && !citySel.options.length) {
    const cities = [...CITIES].sort((a, b) => a.name.localeCompare(b.name, 'uk'));
    citySel.innerHTML = cities
      .map((city) => `<option value="${city.lat},${city.lon}">${escapeHtml(city.name)}</option>`)
      .join('');
  }
  const radiusSel = $('watch-radius');
  if (radiusSel && !radiusSel.options.length) {
    const radii = [...new Set([...WATCH_RADII, state.watchPrefs.radiusKm])].sort((a, b) => a - b);
    radiusSel.innerHTML = radii.map((km) => `<option value="${km}">${km} км</option>`).join('');
  }
  if (!features.length || !oblastSel) return;
  const oblasts = watchOblastList();
  if (oblastSel.options.length !== oblasts.length) {
    oblastSel.innerHTML = oblasts.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
  }
  const raionSel = $('watch-raion');
  if (raionSel) {
    const oblast = state.watchPrefs.oblast || oblasts[0] || '';
    const raions = features
      .filter((feature) => feature.properties?.kind === 'raion' && feature.properties.oblast === oblast)
      .sort((a, b) => a.properties.name.localeCompare(b.properties.name, 'uk'));
    const current = raions.some((feature) => feature.properties.key === state.watchPrefs.raionKey)
      ? state.watchPrefs.raionKey
      : raions[0]?.properties.key || '';
    const signature = `${oblast}:${raions.length}:${raions[0]?.properties.key || ''}`;
    if (raionSel.dataset.signature !== signature) {
      raionSel.dataset.signature = signature;
      raionSel.innerHTML = raions.length
        ? raions
            .map((feature) => `<option value="${escapeHtml(feature.properties.key)}">${escapeHtml(feature.properties.name)}</option>`)
            .join('')
        : '<option value="">Немає районів</option>';
      raionSel.disabled = !raions.length;
    }
    raionSel.value = current;
  }
}

function syncWatchUi() {
  const section = $('watch-section');
  if (!section) return;
  const prefs = state.watchPrefs;
  section.dataset.watchMode = prefs.mode;
  document.querySelectorAll('[data-watch-mode-option]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.watchModeOption === prefs.mode);
  });
  populateWatchSelects();
  const oblastSel = $('watch-oblast');
  if (oblastSel && prefs.oblast) oblastSel.value = prefs.oblast;
  const raionSel = $('watch-raion');
  if (raionSel && prefs.raionKey) raionSel.value = prefs.raionKey;
  const citySel = $('watch-city');
  if (citySel) citySel.value = `${prefs.centerLat},${prefs.centerLon}`;
  const radiusSel = $('watch-radius');
  if (radiusSel) {
    if (![...radiusSel.options].some((opt) => Number(opt.value) === prefs.radiusKm)) {
      const opt = document.createElement('option');
      opt.value = String(prefs.radiusKm);
      opt.textContent = `${prefs.radiusKm} км`;
      radiusSel.appendChild(opt);
    }
    radiusSel.value = String(prefs.radiusKm);
  }
  document.querySelectorAll('[data-watch-horizon]').forEach((btn) => {
    btn.classList.toggle('is-active', Number(btn.dataset.watchHorizon) === prefs.horizonMin);
  });
  document.querySelectorAll('[data-watch-option]').forEach((input) => {
    const key = input.dataset.watchOption;
    if (key in prefs) input.checked = Boolean(prefs[key]);
  });
}

function rebuildWatchContext() {
  state.watchContext = buildWatchContext(state.zonesFeatures, state.watchPrefs);
}

function updateWatchStatus() {
  const el = $('watch-status');
  if (!el) return;
  const prefs = state.watchPrefs;
  const context = state.watchContext;
  if (prefs.mode === 'off' || !context?.active) {
    el.textContent = 'Спостереження вимкнено.';
    el.classList.remove('is-active');
    return;
  }
  const approaching = state.watchMonitor.lastApproaching || [];
  const count = approaching.length;
  el.textContent = `Під спостереженням: ${describeWatchArea(prefs)}. Зараз у зоні або наближаються за прогнозом ≤${prefs.horizonMin} хв: ${count} ${pluralUk(count, 'ціль', 'цілі', 'цілей')}.`;
  el.classList.add('is-active');
}

function handleWatchAlertEvents(events) {
  for (const event of events) {
    if (event.kind !== 'alert') continue;
    const entry = event.entry;
    const area = describeWatchArea(state.watchPrefs);
    const isYellow = entry.level === 'yellow';
    const levelLabel = isYellow ? 'Жовтий рівень' : 'Повітряна тривога';
    if (!isYellow) notifier?.playSiren();
    notifier?.notify(
      `${levelLabel}: ${entry.name}`,
      `Зона спостереження «${area}». ${isYellow ? 'Попередження про загрозу — будьте уважні.' : 'Негайно прямуйте в укриття!'}`,
      { tag: `yune-watch-alert-${entry.id}` },
    );
    pushToast({
      kind: isYellow ? 'warning' : 'danger',
      iconName: 'crosshair',
      title: isYellow ? 'Жовтий рівень у зоні спостереження' : 'Тривога в зоні спостереження',
      text: `${entry.name} · ${area}. ${isYellow ? 'Будьте уважні.' : 'Негайно прямуйте в укриття!'}`,
      timeout: 10000,
    });
  }
}

function checkWatchAlerts() {
  const context = state.watchContext;
  if (!context?.active) return;
  const events = state.watchMonitor.evaluateAlerts(state.alerts.hasData ? state.alerts.entries : [], context);
  handleWatchAlertEvents(events);
}

function handleWatchTrackEvents(events) {
  for (const event of events) {
    if (event.kind !== 'approach') continue;
    const { track, etaMin, insideNow } = event;
    const meta = targetTypeMeta(track.type);
    const area = describeWatchArea(state.watchPrefs);
    const units = track.count > 1 ? ` ×${track.count}` : '';
    const etaText = insideNow ? '' : ` Орієнтовно через ${Math.max(1, Math.round(etaMin))} хв за курсом і швидкістю джерела (прогноз).`;
    if (insideNow) notifier?.playSiren({ urgent: true });
    notifier?.notify(
      insideNow ? `Ціль у зоні спостереження: ${meta.label}` : `Ціль наближається: ${meta.label}`,
      `${meta.label}${units} · ${track.place}${insideNow ? '' : ' → '}${insideNow ? '' : area}.${etaText} ${insideNow ? 'Ціль зараз у межах обраної зони — будьте уважні.' : 'Це прогноз, а не спостереження.'}`,
      { tag: `yune-watch-track-${track.id}` },
    );
    pushToast({
      kind: insideNow ? 'danger' : 'warning',
      iconName: 'crosshair',
      title: insideNow ? 'Ціль у зоні спостереження' : 'Ціль наближається до зони',
      text: `${meta.label}${units} · ${track.place}${insideNow ? '' : ` → ${area} · ≈${Math.max(1, Math.round(etaMin))} хв (прогноз)`}. ${insideNow ? 'Будьте уважні!' : 'За курсом і швидкістю джерела.'}`,
      timeout: 10000,
    });
  }
}

function checkWatchTracks({ silent = false } = {}) {
  const context = state.watchContext;
  if (!context?.active) {
    state.watchMonitor.lastApproaching = [];
    return;
  }
  const events = state.watchMonitor.evaluateTracks(state.tracks?.hasData ? state.tracks.tracks : [], context, {
    horizonMin: state.watchPrefs.horizonMin,
    silent,
  });
  if (!silent) handleWatchTrackEvents(events);
}

function setWatchPrefs(patch) {
  const next = normalizeWatchPrefs({ ...state.watchPrefs, ...patch });
  if (['oblast', 'raion'].includes(next.mode) && !next.oblast) {
    next.oblast = watchOblastList()[0] || '';
  }
  if (next.mode === 'raion') {
    const raions = state.zonesFeatures.filter(
      (feature) => feature.properties?.kind === 'raion' && feature.properties.oblast === next.oblast,
    );
    if (!raions.some((feature) => feature.properties.key === next.raionKey)) {
      next.raionKey = raions[0]?.properties.key || '';
    }
  }
  state.watchPrefs = next;
  saveWatchPrefs(next);
  rebuildWatchContext();
  syncWatchUi();
  // Налаштування змінилися — переоцінюємо зону без старої дедуплікації.
  // Поточні тривоги й цілі лише запам’ятовуються (без повторних сповіщень і сирени),
  // а статус одразу показує, скільки цілей зараз у зоні або наближається.
  state.watchMonitor.reset();
  checkWatchAlerts();
  checkWatchTracks({ silent: true });
  updateWatchStatus();
}

function applyTypeFilters() {
  state.map?.setVisibleTypes(state.typeFilters);
  renderTargetChips();
  renderLayerbar();
  renderTargets();
  saveFilterPrefs();
}

function chipInnerHtml(type, meta) {
  return type ? `<span class="chip__glyph">${targetStaticGlyph(type, meta.color)}</span>` : '<span class="chip__dot"></span>';
}

// Зберігаємо фокус і прокрутку фільтрів між оновленнями.
function updateFilterButtons(container, markup) {
  if (container._markup === markup) return;
  const focused = container.contains(document.activeElement) ? document.activeElement.dataset.type : null;
  const scroll = container.scrollLeft;
  container.innerHTML = markup;
  container._markup = markup;
  container.scrollLeft = scroll;
  if (focused != null) {
    const buttons = [...container.querySelectorAll('button')];
    (buttons.find(btn => btn.dataset.type === focused) || buttons[0])?.focus({ preventScroll: true });
  }
}

function renderTargetChips() {
  const container = $('target-chips');
  const snap = state.tracks;
  if (!snap?.hasData || snap.stats.totalUnits === 0) {
    container.hidden = true;
    updateFilterButtons(container, '');
    return;
  }
  container.hidden = false;
  const types = presentTypes();
  const allActive = state.typeFilters === null;
  const parts = [
    `<button class="chip chip--all${allActive ? ' is-active' : ''}" type="button" data-type="" aria-pressed="${allActive}" style="--chip-color:#ffffff">
      <span class="chip__dot"></span><span>Усі</span><span class="chip__count">${snap.stats.totalUnits}</span>
    </button>`,
  ];
  for (const type of types) {
    const meta = TARGET_TYPES[type];
    const units = snap.stats.byType[type]?.units || 0;
    const active = allActive || state.typeFilters.has(type);
    parts.push(
      `<button class="chip${active ? ' is-active' : ''}" type="button" data-type="${type}" aria-pressed="${active}" style="--chip-color:${meta.color}" title="${escapeHtml(meta.description)}">
        ${chipInnerHtml(type, meta)}<span>${escapeHtml(meta.short)}</span><span class="chip__count">${units}</span>
      </button>`,
    );
  }
  updateFilterButtons(container, parts.join(''));
}

function renderLayerbar() {
  const container = $('layerbar-inner');
  const snap = state.tracks;
  if (!snap?.hasData || snap.stats.totalUnits === 0) {
    updateFilterButtons(container, '');
    $('layerbar').hidden = true;
    return;
  }
  $('layerbar').hidden = false;
  const types = presentTypes();
  const allActive = state.typeFilters === null;
  const parts = [
    `<button class="layer-chip is-all${allActive ? ' is-active' : ''}" type="button" data-type="" aria-pressed="${allActive}" style="--chip-color:#ffffff" title="Показати всі типи цілей">
      <span class="layer-chip__dot"></span><span>Усі цілі</span><span class="layer-chip__count">${snap.stats.totalUnits}</span>
    </button>`,
  ];
  for (const type of types) {
    const meta = TARGET_TYPES[type];
    const units = snap.stats.byType[type]?.units || 0;
    const active = allActive || state.typeFilters.has(type);
    parts.push(
      `<button class="layer-chip${active ? ' is-active' : ''}${active ? '' : ' is-off'}" type="button" data-type="${type}" aria-pressed="${active}" style="--chip-color:${meta.color}" title="${escapeHtml(meta.label)}">
        ${chipInnerHtml(type, meta).replace('chip__glyph', 'layer-chip__glyph')}<span>${escapeHtml(meta.short)}</span><span class="layer-chip__count">${units}</span>
      </button>`,
    );
  }
  updateFilterButtons(container, parts.join(''));
}

function createTargetRow() {
  const el = document.createElement('article');
  el.className = 'target-row';
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  el.innerHTML = `
    <div class="target-row__icon" aria-hidden="true"></div>
    <div class="target-row__body">
      <div class="target-row__top">
        <h3 class="target-row__title"></h3>
        <span class="target-row__bearing"></span>
      </div>
      <div class="target-row__place"></div>
      <div class="target-row__meta"></div>
    </div>`;
  const activate = () => {
    const track = state.tracks?.tracks?.find((t) => t.id === el.dataset.key);
    if (track) selectTarget(track, { focusMap: true });
  };
  el.addEventListener('click', activate);
  el.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      activate();
    }
  });
  return el;
}

function updateTargetRow(el, track) {
  const meta = targetTypeMeta(track.type);
  const active = state.selectedTargetId === track.id;
  el.className = `target-row target-row--${track.type}${active ? ' is-active' : ''}`;
  el.style.setProperty('--row-color', meta.color);
  el.setAttribute('aria-pressed', String(active));

  const iconEl = el.querySelector('.target-row__icon');
  if (iconEl.dataset.sig !== track.type) {
    iconEl.dataset.sig = track.type;
    iconEl.innerHTML = targetStaticGlyph(track.type, meta.color);
    iconEl.title = meta.model || meta.label;
  }

  const titleEl = el.querySelector('.target-row__title');
  const titleText = `${meta.label}${track.count > 1 ? `<span class="target-row__count">×${track.count}</span>` : ''}`;
  if (titleEl.dataset.sig !== titleText) {
    titleEl.dataset.sig = titleText;
    titleEl.innerHTML = titleText;
  }

  const bearingEl = el.querySelector('.target-row__bearing');
  let bearingText;
  if (track.heading != null) {
    bearingText = `${icon('compass', 11)} ${formatBearing(track.heading)}`;
  } else {
    bearingText = track.type === 'fpv' || track.type === 'unknown' ? 'без напрямку' : 'курс невідомий';
  }
  if (bearingEl.dataset.sig !== bearingText) {
    bearingEl.dataset.sig = bearingText;
    bearingEl.innerHTML = track.heading != null ? `<span style="display:inline-flex;align-items:center;gap:3px">${bearingText}</span>` : escapeHtml(bearingText);
  }

  const placeEl = el.querySelector('.target-row__place');
  const placeHtml = `${icon('pin', 12)}<span>${escapeHtml(track.place)}${track.placeApprox ? ' <span class="target-row__approx">(орієнтовно)</span>' : ''}</span>${track.regionLabel ? `<span class="target-row__approx">· ${escapeHtml(track.regionLabel)}</span>` : ''}`;
  if (placeEl.dataset.sig !== placeHtml) {
    placeEl.dataset.sig = placeHtml;
    placeEl.innerHTML = placeHtml;
  }

  const metaEl = el.querySelector('.target-row__meta');
  const tags = [];
  if (meta.model) tags.push(`<span class="tag tag--model" title="Модель цілі">${escapeHtml(meta.model)}</span>`);
  if (track.displayClass === 'region_signal') tags.push('<span class="tag tag--approx" title="Сигнал по регіону — положення орієнтовне">орієнтовно</span>');
  if (track.trackState === 'extrapolated') tags.push('<span class="tag tag--extra" title="Екстрапольована позиція">екстраполяція</span>');
  if (track.speedKmh != null) tags.push(`<span>${Math.round(track.speedKmh)} км/год</span>`);
  const forecastMinutes = normalizeForecastMinutes(uiPrefs.forecastMinutes, DEFAULT_FORECAST_MINUTES);
  if (forecastMinutes > 0) {
    const forecast = computeTrackForecast(track, { minutes: forecastMinutes });
    if (forecast) {
      tags.push(
        `<span class="tag tag--forecast" title="Прогноз за курсом і швидкістю джерела: ${escapeHtml(formatForecastSummary(forecast))}. Це не спостережені дані.">прогноз ≈${forecastMinutes} хв</span>`,
      );
    }
  }
  const metaHtml = `${tags.join('')}<span data-relative="${track.updatedAt}">${escapeHtml(formatRelative(track.updatedAt, Date.now()))}</span>`;
  if (metaEl.dataset.sig !== metaHtml) {
    // data-relative оновлюється щосекунди, тому сигнатуру зберігаємо без часу
    const sig = tags.join('');
    if (metaEl.dataset.sig !== sig) {
      metaEl.dataset.sig = sig;
      metaEl.innerHTML = metaHtml;
    }
  }
}

function renderTargetNote() {
  const snap = state.tracks;
  const note = $('target-note');
  let text = '';
  let danger = false;
  if (snap?.hasData && snap.stale) {
    text = 'Джерело цілей тимчасово недоступне — показано останні отримані координати.';
    danger = true;
  } else if (snap?.hasData && snap.tracks.some((track) => track.lowConfidence)) {
    text = 'Позначка «орієнтовно» — сигнал по регіону: положення цілі може бути неточним.';
  }
  note.hidden = !text;
  note.textContent = text;
  note.classList.toggle('target-note--danger', danger);
}

function renderTargets() {
  const snap = state.tracks;
  const list = $('target-list');
  renderTargetNote();

  if (!snap || !snap.hasData) {
    if (snap?.error) {
      list.innerHTML = listStateHtml({
        variant: 'list-state--danger',
        iconName: 'alert',
        title: 'Не вдалося отримати цілі',
        text: `${snap.error}. Спробуйте оновити дані трохи пізніше.`,
        action: { name: 'retry-tracks', label: 'Спробувати ще раз' },
      });
    } else {
      list.innerHTML = '<div class="skeleton-row"></div><div class="skeleton-row"></div><div class="skeleton-row"></div>';
    }
    return;
  }

  const all = sortTracksForList(snap.tracks);
  const filtered = state.typeFilters ? all.filter((track) => state.typeFilters.has(track.type)) : all;

  if (!filtered.length) {
    const hasAny = all.length > 0;
    list.innerHTML = hasAny
      ? listStateHtml({
          variant: 'list-state--idle',
          iconName: 'radar',
          title: 'Немає цілей обраних типів',
          text: 'Увімкніть інші типи цілей або покажіть усі.',
          action: { name: 'reset-type-filter', label: 'Показати всі цілі' },
        })
      : listStateHtml({
          variant: 'list-state--idle',
          iconName: 'radar',
          title: 'Цілей не виявлено',
          text: 'За даними RadarUA, повітряних цілей над Україною зараз немає. Радар сканує небо 24/7.',
        });
    return;
  }

  patchKeyedList(list, filtered, {
    key: (track) => track.id,
    create: createTargetRow,
    update: updateTargetRow,
  });
}

function focusTargetRowInPanel(trackId) {
  const row = Array.from($('target-list').children).find((el) => el.dataset.key === trackId);
  if (row && window.innerWidth > 960) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function selectTarget(track, { focusMap = false } = {}) {
  if (state.selectedAlertId || state.selectedZoneId) {
    state.selectedAlertId = null;
    state.selectedZoneId = null;
    state.map?.setSelectedZones([]);
    renderAlerts();
  }
  state.selectedTargetId = track.id;
  tooltipPinned = false;
  pinnedSettlementKey = null;
  hideTooltip(true);
  state.map?.setSelectedTarget(track.id);
  switchTab('targets');
  // Якщо ціль прихована фільтром типів — показуємо всі типи, щоб рядок був у списку
  if (state.typeFilters && !state.typeFilters.has(track.type)) {
    state.typeFilters = null;
    applyTypeFilters();
  } else {
    renderTargets();
  }
  focusTargetRowInPanel(track.id);
  if (focusMap) {
    state.map?.focusTrack(track);
    scrollMapIntoView();
  }
}

/* ─────────────────────────── Балістика ─────────────────────────── */

function renderBallistic() {
  const b = state.ballistic;
  const banner = $('ballistic-banner');
  if (!b?.active) {
    banner.hidden = true;
    return;
  }
  const isMig = b.kind === 'mig';
  $('ballistic-icon').innerHTML = isMig ? PLANE_SVG : icon('rocket', 22);
  $('ballistic-title').textContent = b.text || (isMig ? 'Зліт МіГ-31 — загроза балістики' : 'Загроза балістичного обстрілу');
  $('ballistic-sub').textContent = b.updatedAt
    ? `Оновлено ${formatRelative(b.updatedAt, Date.now())} · негайно прямуйте в укриття!`
    : 'Негайно прямуйте в укриття!';
  banner.hidden = false;
}

function handleBallisticActivated(next) {
  notifier?.playSiren({ urgent: true });
  notifier?.notify('Загроза балістики!', next.text || 'Загроза балістичного обстрілу. Негайно прямуйте в укриття!', { tag: 'yune-ballistic' });
  pushToast({
    kind: 'danger',
    iconName: 'rocket',
    title: 'Загроза балістики!',
    text: next.text || 'Повітряна тривога — негайно прямуйте в укриття!',
    timeout: 12000,
  });
}

/* ─────────────────────────── Сповіщення про тривоги ─────────────────────────── */

function handleNewRed(newRed, { allClear }) {
  if (allClear) {
    notifier?.playAllClear();
    notifier?.notify('Відбій тривоги', 'Червоні тривоги скасовано. Можна залишити укриття, але будьте уважні.', { tag: 'yune-alerts' });
    pushToast({ kind: 'success', iconName: 'shield', title: 'Відбій тривоги', text: 'Червоні тривоги скасовано.' });
    return;
  }
  if (!newRed.length) return;
  const names = newRed.map((entry) => entry.name);
  notifier?.playSiren();
  const title = newRed.length === 1 ? `Повітряна тривога: ${names[0]}` : `Нова тривога: ${newRed.length} ${pluralUk(newRed.length, 'зона', 'зони', 'зон')}`;
  notifier?.notify(title, formatAlertNotificationBody(newRed, false), { tag: 'yune-alerts' });
  const shown = names.slice(0, 4).join(', ');
  const rest = names.length > 4 ? ` та ще ${names.length - 4}` : '';
  pushToast({
    kind: 'danger',
    iconName: 'alert',
    title: newRed.length === 1 ? 'Нова повітряна тривога' : `Нові тривоги: ${newRed.length}`,
    text: `${shown}${rest}. Негайно прямуйте в укриття!`,
    timeout: 10000,
  });
}

/* ─────────────────────────── Оновлення стану від сервісів ─────────────────────────── */

function onAlertsUpdate(snapshot) {
  state.alerts = snapshot;
  journal?.record(snapshot);
  rebuildZoneEntryIndex();
  if (state.mapReady) state.map.setAlerts(snapshot.zones);

  if (state.selectedAlertId && !state.alertById.has(state.selectedAlertId)) {
    state.selectedAlertId = null;
    state.selectedZoneId = null;
    state.map?.setSelectedZones([]);
  } else if (state.selectedAlertId) {
    // Тривога ще активна — синхронізуємо підсвічування зон (склад області міг змінитися)
    const entry = state.alertById.get(state.selectedAlertId);
    if (entry) state.map?.setSelectedZones(entry.zoneIds);
  }
  // Зона без тривоги теж може бути виділена кліком — не скидаємо її на кожному опитуванні.
  // Прибираємо виділення лише якщо такої зони взагалі немає в довіднику.
  if (state.selectedZoneId && state.normalizer && !state.normalizer.zoneById?.has?.(state.selectedZoneId)) {
    state.selectedZoneId = null;
    if (!state.selectedAlertId) state.map?.setSelectedZones([]);
  }
  renderAlerts();
  renderStats();
  refreshStatusUi();
  checkWatchAlerts();
  recordAnalyticsSample();
  if (state.tab === 'analytics') renderAnalytics();
}

function onTracksUpdate(snapshot) {
  state.tracks = snapshot;
  if (state.mapReady) state.map.setTracks(snapshot.hasData ? snapshot.tracks : []);
  if (state.selectedTargetId && !snapshot.tracks.some((track) => track.id === state.selectedTargetId)) {
    state.selectedTargetId = null;
    state.map?.setSelectedTarget(null);
  }
  // Якщо увімкнені фільтри типів, а якийсь тип зник із даних — прибираємо його з фільтра;
  // коли не залишилось жодного або вибрано всі наявні — показуємо всі цілі.
  if (state.typeFilters) {
    const present = presentTypes();
    const presentSet = new Set(present);
    const next = new Set([...state.typeFilters].filter((type) => presentSet.has(type)));
    const normalized = next.size === 0 || next.size === presentSet.size ? null : next;
    if (normalized === null || normalized.size !== state.typeFilters.size) {
      state.typeFilters = normalized;
      state.map?.setVisibleTypes(state.typeFilters);
      saveFilterPrefs();
    }
  }
  renderTargetChips();
  renderLayerbar();
  renderTargets();
  renderStats();
  refreshStatusUi();
  checkWatchTracks();
  updateWatchStatus();
  recordAnalyticsSample();
  if (state.tab === 'analytics') renderAnalytics();
}

function onBallisticUpdate(snapshot) {
  if (snapshot.active && !state.ballistic?.active) {
    document.querySelectorAll('.yr-box[open]').forEach(dialog => dialog.close());
  }
  state.ballistic = snapshot;
  renderBallistic();
  refreshStatusUi();
}

/* ─────────────────────────── Кнопки та події ─────────────────────────── */

/* ─────────────────────────── Налаштування інтерфейсу ─────────────────────────── */

function syncSettingsUi() {
  document.querySelectorAll('[data-theme-option]').forEach((btn) => {
    const active = btn.dataset.themeOption === uiPrefs.theme;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-checked', String(active));
  });
  document.querySelectorAll('[data-size-option]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.sizeOption === uiPrefs.targetSize);
  });
  document.querySelectorAll('[data-setting]').forEach((input) => {
    const key = input.dataset.setting;
    if (key in uiPrefs) input.checked = Boolean(uiPrefs[key]);
  });
  document.querySelectorAll('[data-forecast-option]').forEach((btn) => {
    const active = Number(btn.dataset.forecastOption) === normalizeForecastMinutes(uiPrefs.forecastMinutes, DEFAULT_FORECAST_MINUTES);
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  document.querySelectorAll('[data-extra-setting]').forEach((input) => {
    const key = input.dataset.extraSetting;
    if (key in uiPrefs) input.checked = Boolean(uiPrefs[key]);
  });
  const soundInput = $('setting-sound');
  if (soundInput && notifier) soundInput.checked = Boolean(notifier.soundEnabled);
  const notifyInput = $('setting-notifications');
  if (notifyInput && notifier) {
    notifyInput.checked = Boolean(notifier.notificationsEnabled);
    notifyInput.disabled = notifier.notificationsSupported === false;
  }
  syncWatchUi();
}

function applySnowLayer() {
  const layer = $('snow-layer');
  const year = newYearNumber();
  const active = !!year && uiPrefs.snow && uiPrefs.motion;
  if (active && !layer?.childElementCount) setupSnow();
  if (layer) layer.hidden = !active;
  $('app')?.classList.toggle('is-newyear-season', !!year);
  const banner = $('winter-title');
  if (banner && year) {
    const label = `З Новим ${year} роком!`;
    if (banner.textContent !== label) banner.textContent = label;
  }
  const seasonSection = $('settings-newyear');
  if (seasonSection) seasonSection.hidden = !year;
}

function setupSnow() {
  const layer = $('snow-layer');
  if (!layer || layer.childElementCount) return;
  // Детермінований «випадковий» розподіл, щоб сніжинки не стрибали між перезавантаженнями.
  let seed = 20261231;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const count = 56;
  for (let i = 0; i < count; i += 1) {
    const flake = document.createElement('span');
    flake.className = 'snow-flake';
    const size = i % 4 ? 2 + Math.round(rand() * 2) : 9 + Math.round(rand() * 7);
    const duration = 10 + rand() * 13;
    const delay = -rand() * duration;
    const left = Math.round(rand() * 100);
    const drift = Math.round((rand() - 0.5) * 90);
    if (i % 4 === 0) flake.textContent = i % 8 ? '❄︎' : '❅';
    else flake.classList.add('snow-flake--dot');
    flake.style.left = `${left}%`;
    flake.style.fontSize = `${size}px`;
    flake.style.animationDuration = `${duration.toFixed(2)}s`;
    flake.style.animationDelay = `${delay.toFixed(2)}s`;
    flake.style.setProperty('--drift', `${drift}px`);
    flake.style.setProperty('--spin', `${Math.round((rand() - 0.5) * 540)}deg`);
    flake.style.opacity = `${(0.35 + rand() * 0.5).toFixed(2)}`;
    layer.appendChild(flake);
  }
}

function triggerFestiveBurst() {
  const app = $('app');
  if (!app) return;
  app.classList.remove('is-festive');
  void app.offsetWidth;
  app.classList.add('is-festive');
  clearTimeout(easterBurstTimer);
  easterBurstTimer = setTimeout(() => app.classList.remove('is-festive'), 2800);
}

function showNewYearGreeting({ manual = false } = {}) {
  const now = Date.now();
  const greeting = newYearGreeting(now);
  if (!greeting) return false;
  markNewYearGreeted(now);
  triggerFestiveBurst();
  if (greetingTimer) clearTimeout(greetingTimer);
  pushToast({
    kind: 'info',
    iconName: 'gift',
    title: greeting.title,
    text: greeting.text,
    timeout: manual ? 7000 : 3500,
    passThrough: !manual,
  });
  greetingTimer = null;
  return true;
}

function applyUiPrefs() {
  document.documentElement.dataset.theme = uiPrefs.theme;
  const app = $('app');
  if (app) app.dataset.motion = uiPrefs.motion ? 'on' : 'off';
  const shell = $('map-shell');
  if (shell) shell.dataset.scan = uiPrefs.scan ? 'on' : 'off';
  const svg = document.querySelector('.map-svg');
  if (svg) {
    svg.style.setProperty('--target-scale', String(TARGET_SIZE_SCALES[uiPrefs.targetSize] || 1));
    svg.classList.toggle('is-hide-trajectories', !uiPrefs.trajectories);
    svg.classList.toggle('is-hide-settlements', !uiPrefs.settlements);
  }
  if (state.mapReady && state.map) {
    state.map.setForecastMinutes(uiPrefs.forecastMinutes);
    state.map.setMotion(uiPrefs.motion && app.dataset.eco !== 'true');
    state.map.setVisibleTypes(state.typeFilters);
  }
  applySnowLayer();
  syncSettingsUi();
}

function openSettings() {
  const dialog = $('settings-dialog');
  if (!dialog || dialog.open) return;
  syncSettingsUi();
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
  $('btn-settings')?.setAttribute('aria-expanded', 'true');
  document.documentElement.classList.add('has-settings-open');
}

function closeSettings() {
  const dialog = $('settings-dialog');
  if (!dialog || !dialog.open) return;
  if (typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
}

function setNotifierPref(key, value) {
  uiPrefs[key] = Boolean(value);
  applyUiPrefs();
  saveUiPrefs();
}

async function toggleSound(next) {
  await notifier.setSound(next);
  updatePrefsUi();
  pushToast(
    next
      ? { kind: 'info', iconName: 'volume', title: 'Звук сирени увімкнено', text: 'Короткий сигнал пролунає, коли з’явиться нова червона тривога або балістична загроза.' }
      : { kind: 'info', iconName: 'volumeOff', title: 'Звук вимкнено', text: 'Ви й надалі бачитимете сповіщення на екрані.' },
  );
}

async function toggleNotifications(next) {
  const result = await notifier.setNotifications(next);
  updatePrefsUi();
  if (!result.ok) {
    pushToast({ kind: 'warning', iconName: 'bellOff', title: 'Сповіщення не увімкнено', text: result.reason || 'Немає дозволу на сповіщення.' });
    return;
  }
  pushToast(
    next
      ? { kind: 'success', iconName: 'bell', title: 'Сповіщення браузера увімкнено', text: 'Ви отримаєте системне повідомлення про нову тривогу, відбій або балістичну загрозу.' }
      : { kind: 'info', iconName: 'bellOff', title: 'Сповіщення браузера вимкнено' },
  );
}

/* ─────────────────────────── Повноекранний режим ─────────────────────────── */

function fullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function supportsFullscreen() {
  const el = document.documentElement;
  return Boolean(el && (typeof el.requestFullscreen === 'function' || typeof el.webkitRequestFullscreen === 'function'));
}

function updateFullscreenButton() {
  const btn = $('btn-fullscreen');
  if (!btn) return;
  const active = Boolean(fullscreenElement());
  setButtonIcon(btn, active ? 'minimize' : 'maximize', active ? 'Вийти з повного екрана' : 'На весь екран');
  btn.title = active ? 'Вийти з повного екрана' : 'На весь екран';
  btn.setAttribute('aria-pressed', String(active));
}

async function toggleFullscreen() {
  const shell = $('map-shell');
  try {
    if (fullscreenElement()) {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    } else if (shell?.requestFullscreen) {
      await shell.requestFullscreen();
    } else if (shell?.webkitRequestFullscreen) {
      shell.webkitRequestFullscreen();
    }
  } catch {
    pushToast({ kind: 'warning', iconName: 'info', title: 'Повний екран недоступний', text: 'Браузер не дозволив перейти в повноекранний режим.' });
  }
}

function updatePrefsUi() {
  const soundBtn = $('btn-sound');
  soundBtn.setAttribute('aria-pressed', String(notifier.soundEnabled));
  setButtonIcon(soundBtn, notifier.soundEnabled ? 'volume' : 'volumeOff', notifier.soundEnabled ? 'Вимкнути звук сирени' : 'Увімкнути звук сирени');
  soundBtn.title = notifier.soundEnabled ? 'Звук сирени увімкнено — вимкнути' : 'Увімкнути звук сирени';

  const notifyBtn = $('btn-notify');
  notifyBtn.setAttribute('aria-pressed', String(notifier.notificationsEnabled));
  setButtonIcon(notifyBtn, notifier.notificationsEnabled ? 'bell' : 'bellOff', notifier.notificationsEnabled ? 'Вимкнути сповіщення браузера' : 'Увімкнути сповіщення браузера');
  notifyBtn.title = notifier.notificationsEnabled ? 'Сповіщення браузера увімкнено — вимкнути' : 'Увімкнути сповіщення браузера';
  syncSettingsUi();
}

function bindUi() {
  // Налаштування
  const settingsDialog = $('settings-dialog');
  $('btn-settings').addEventListener('click', openSettings);
  $('settings-close').addEventListener('click', closeSettings);
  settingsDialog.addEventListener('close', () => {
    $('btn-settings')?.setAttribute('aria-expanded', 'false');
    document.documentElement.classList.remove('has-settings-open');
  });
  settingsDialog.addEventListener('cancel', () => {
    // Нативний Escape закриє діалог; прибираємо клас одразу.
    document.documentElement.classList.remove('has-settings-open');
  });
  settingsDialog.addEventListener('click', (event) => {
    if (event.target === settingsDialog) closeSettings();
  });
  $('theme-picker').addEventListener('click', (event) => {
    const btn = event.target.closest('[data-theme-option]');
    if (!btn) return;
    uiPrefs.theme = btn.dataset.themeOption;
    applyUiPrefs();
    saveUiPrefs();
  });
  $('target-size-picker').addEventListener('click', (event) => {
    const btn = event.target.closest('[data-size-option]');
    if (!btn) return;
    uiPrefs.targetSize = btn.dataset.sizeOption;
    applyUiPrefs();
    saveUiPrefs();
  });
  settingsDialog.querySelectorAll('[data-setting]').forEach((input) => {
    input.addEventListener('change', () => {
      const key = input.dataset.setting;
      if (!(key in uiPrefs)) return;
      uiPrefs[key] = input.checked;
      applyUiPrefs();
      saveUiPrefs();
    });
  });
  $('forecast-picker')?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-forecast-option]');
    if (!btn) return;
    uiPrefs.forecastMinutes = normalizeForecastMinutes(Number(btn.dataset.forecastOption), DEFAULT_FORECAST_MINUTES);
    applyUiPrefs();
    saveUiPrefs();
    renderTargets();
  });
  settingsDialog.querySelectorAll('[data-extra-setting]').forEach((input) => {
    input.addEventListener('change', () => {
      const key = input.dataset.extraSetting;
      if (!(key in uiPrefs)) return;
      uiPrefs[key] = input.checked;
      applyUiPrefs();
      saveUiPrefs();
    });
  });

  // Сповіщення за зоною
  $('watch-mode-picker')?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-watch-mode-option]');
    if (!btn) return;
    setWatchPrefs({ mode: btn.dataset.watchModeOption });
  });
  $('watch-oblast')?.addEventListener('change', (event) => {
    setWatchPrefs({ oblast: event.target.value, raionKey: '' });
  });
  $('watch-raion')?.addEventListener('change', (event) => {
    setWatchPrefs({ raionKey: event.target.value });
  });
  $('watch-city')?.addEventListener('change', (event) => {
    const [lat, lon] = String(event.target.value).split(',').map(Number);
    const city = CITIES.find((item) => item.lat === lat && item.lon === lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    setWatchPrefs({ centerLat: lat, centerLon: lon, centerName: city?.name || 'Місто' });
  });
  $('watch-radius')?.addEventListener('change', (event) => {
    setWatchPrefs({ radiusKm: Number(event.target.value) });
  });
  $('watch-horizon-picker')?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-watch-horizon]');
    if (!btn) return;
    setWatchPrefs({ horizonMin: Number(btn.dataset.watchHorizon) });
  });
  settingsDialog.querySelectorAll('[data-watch-option]').forEach((input) => {
    input.addEventListener('change', () => {
      const key = input.dataset.watchOption;
      if (!(key in state.watchPrefs)) return;
      setWatchPrefs({ [key]: input.checked });
    });
  });

  $('setting-sound').addEventListener('change', (event) => toggleSound(event.target.checked));
  $('setting-notifications').addEventListener('change', (event) => toggleNotifications(event.target.checked));
  $('settings-reset').addEventListener('click', () => {
    uiPrefs = { ...DEFAULT_UI_PREFS };
    applyUiPrefs();
    saveUiPrefs();
    state.watchPrefs = { ...DEFAULT_WATCH_PREFS };
    saveWatchPrefs(state.watchPrefs);
    rebuildWatchContext();
    syncWatchUi();
    state.watchMonitor.reset();
    updateWatchStatus();
    state.alertFilter = 'all';
    state.alertQuery = '';
    const search = $('alert-search');
    if (search) search.value = '';
    setAlertFilter('all');
    state.typeFilters = null;
    applyTypeFilters();
    switchTab('alerts');
    pushToast({ kind: 'info', iconName: 'refresh', title: 'Налаштування скинуто', text: 'Вигляд, карта, фільтри й спостереження повернулися до стандартних.' });
  });

  // Повноекранний режим
  const fullscreenBtn = $('btn-fullscreen');
  if (supportsFullscreen()) {
    fullscreenBtn.addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', updateFullscreenButton);
    document.addEventListener('webkitfullscreenchange', updateFullscreenButton);
    updateFullscreenButton();
  } else {
    fullscreenBtn.hidden = true;
  }

  // Вкладки
  document.querySelector('.tabs').addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const index = APP_TABS.indexOf(state.tab);
    const keys = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: APP_TABS.length - 1 };
    if (!Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    switchTab(APP_TABS[(keys[event.key] + APP_TABS.length) % APP_TABS.length], { focus: true });
  });
  $('tab-alerts').addEventListener('click', () => switchTab('alerts'));
  $('tab-targets').addEventListener('click', () => switchTab('targets'));
  $('tab-analytics').addEventListener('click', () => switchTab('analytics'));

  // Швидка статистика
  $('stat-red').addEventListener('click', () => {
    switchTab('alerts');
    setAlertFilter('red');
    renderAlerts();
    $('panel').scrollTo({ top: $('panel-alerts').offsetTop - 80, behavior: 'smooth' });
    if (window.innerWidth <= 960) $('panel-alerts').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('stat-yellow').addEventListener('click', () => {
    switchTab('alerts');
    setAlertFilter('yellow');
    renderAlerts();
    if (window.innerWidth <= 960) $('panel-alerts').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('stat-targets').addEventListener('click', () => {
    switchTab('targets');
    if (window.innerWidth <= 960) $('panel-targets').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // Фільтр тривог
  $('alert-filter').addEventListener('click', (event) => {
    const btn = event.target.closest('[data-filter]');
    if (!btn) return;
    setAlertFilter(btn.dataset.filter);
    renderAlerts();
  });
  $('alert-search').addEventListener('input', (event) => {
    state.alertQuery = event.target.value;
    saveFilterPrefs();
    renderAlerts();
  });

  // Делеговані кліки у списках (кнопки станів)
  $('alert-list').addEventListener('click', (event) => {
    const btn = event.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'retry-alerts' || action === 'retry-tracks') {
      state.alertsService?.refreshNow();
      state.tracksService?.refreshNow();
    } else if (action === 'reset-alert-filter') {
      setAlertFilter('all');
      state.alertQuery = '';
      $('alert-search').value = '';
      saveFilterPrefs();
      renderAlerts();
    }
  });
  $('target-list').addEventListener('click', (event) => {
    const btn = event.target.closest('[data-action]');
    if (!btn) return;
    if (btn.dataset.action === 'retry-tracks') {
      state.tracksService?.refreshNow();
    } else if (btn.dataset.action === 'reset-type-filter') {
      state.typeFilters = null;
      applyTypeFilters();
    }
  });

  // Фільтри типів цілей (список і панель на карті)
  $('target-chips').addEventListener('click', (event) => {
    const btn = event.target.closest('[data-type]');
    if (!btn) return;
    toggleTypeFilter(btn.dataset.type || null);
  });
  $('layerbar-inner').addEventListener('click', (event) => {
    const btn = event.target.closest('[data-type]');
    if (!btn) return;
    toggleTypeFilter(btn.dataset.type || null);
  });

  // Кнопки верхньої панелі
  $('btn-sound').addEventListener('click', () => toggleSound(!notifier.soundEnabled));
  $('btn-notify').addEventListener('click', () => toggleNotifications(!notifier.notificationsEnabled));

  $('btn-refresh').addEventListener('click', () => {
    const btn = $('btn-refresh');
    $('data-refresh').disabled = true;
    $('data-refresh').textContent = 'Оновлюємо…';
    btn.classList.add('is-spinning');
    clearTimeout(refreshSpinTimer);
    Promise.allSettled([state.alertsService?.refreshNow(), state.tracksService?.refreshNow(), state.ballisticService?.refreshNow()]).finally(() => {
      $('data-refresh').disabled = false;
      $('data-refresh').textContent = 'Оновити всі джерела';
      refreshSpinTimer = setTimeout(() => btn.classList.remove('is-spinning'), 500);
    });
  });

  // Керування картою
  $('btn-zoom-in').addEventListener('click', () => state.map?.zoomBy(1.5));
  $('btn-zoom-out').addEventListener('click', () => state.map?.zoomBy(1 / 1.5));
  $('btn-home').addEventListener('click', () => {
    state.map?.resetView();
    clearZoneSelection();
  });

  // Новорічний великодок: клік по логотипу (не переходить на іншу сторінку).
  document.querySelector('.brand')?.addEventListener('click', (event) => {
    event.preventDefault();
    window.scrollTo({ top: 0, behavior: uiPrefs.motion ? 'smooth' : 'auto' });
    if (isNewYearSeason()) showNewYearGreeting({ manual: true });
  });

  // Гарячі клавіші
  window.addEventListener('keydown', (event) => {
    if (document.querySelector('dialog[open]')) return;
    const target = event.target;
    const typing = target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
    if (event.key === 'Escape') {
      clearZoneSelection();
      return;
    }
    if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key.length === 1 && /[a-zа-яіїєґ]/i.test(event.key)) {
      typedBuffer = `${typedBuffer}${event.key.toLowerCase()}`.slice(-16);
      if (typedBuffer.endsWith('yune')) {
        typedBuffer = '';
        if (isNewYearSeason()) showNewYearGreeting({ manual: true });
        return;
      }
    }
    if (event.key === 'f' || event.key === 'F') {
      if (supportsFullscreen()) {
        event.preventDefault();
        toggleFullscreen();
      }
      return;
    }
    if (event.key === '1') switchTab('alerts');
    else if (event.key === '2') switchTab('targets');
    else if (event.key === '3') switchTab('analytics');
    else if (event.key === '+' || event.key === '=') state.map?.zoomBy(1.5);
    else if (event.key === '-' || event.key === '_') state.map?.zoomBy(1 / 1.5);
    else if (event.key === '0' || event.key === 'Home') {
      event.preventDefault();
      state.map?.resetView();
    } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      // Не перехоплюємо стрілки, коли фокус у панелі зі списками.
      if (target instanceof HTMLElement && target.closest('.panel')) return;
      event.preventDefault();
      const step = event.shiftKey ? 200 : 96;
      if (event.key === 'ArrowLeft') state.map?.panBy(step, 0);
      else if (event.key === 'ArrowRight') state.map?.panBy(-step, 0);
      else if (event.key === 'ArrowUp') state.map?.panBy(0, step);
      else state.map?.panBy(0, -step);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.mapReady) {
      state.alertsService?.refreshNow();
      state.tracksService?.refreshNow();
      state.ballisticService?.refreshNow();
    }
  });
  // Safari can restore a page from the back/forward cache without a new load.
  window.addEventListener('pageshow', event => {
    if (event.persisted && state.mapReady) {
      refreshStatusUi();
      state.alertsService?.refreshNow();
      state.tracksService?.refreshNow();
      state.ballisticService?.refreshNow();
    }
  });
  window.addEventListener('online', () => {
    if (!state.mapReady) return;
    state.alertsService?.refreshNow();
    state.tracksService?.refreshNow();
    state.ballisticService?.refreshNow();
  });
}

/* ─────────────────────────── Запуск ─────────────────────────── */

function showMapLoadError(error) {
  const el = $('map-loading');
  if (!el) return;
  el.innerHTML = `<div class="map-loading__box">
    <span class="list-state__icon" style="background:rgba(255,59,92,.12);color:#ff3b5c">${icon('alert', 22)}</span>
    <strong style="color:#eef2fb;font-size:14px">Не вдалося завантажити карту</strong>
    <span>${escapeHtml(error?.message || 'Помилка завантаження геометрії зон')}</span>
    <button class="btn" type="button" id="btn-retry-geo">Спробувати ще раз</button>
  </div>`;
  $('btn-retry-geo')?.addEventListener('click', () => window.location.reload());
}

async function loadZones() {
  if (EMBED?.zones) return EMBED.zones;
  const response = await fetch(`${APP_BASE}data/zones.geojson`, { headers: { Accept: 'application/geo+json, application/json' } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const geo = await response.json();
  if (!Array.isArray(geo?.features) || !geo.features.length) throw new Error('Порожній файл зон');
  return geo;
}

async function loadSettlements() {
  if (EMBED?.settlements) return EMBED.settlements;
  try {
    const response = await fetch(`${APP_BASE}data/settlements.json`, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    return data && Array.isArray(data.items) ? data : null;
  } catch (error) {
    // Без довідника населених пунктів карта працює: підписи міст лишаються.
    console.warn('[YUNE RADAR] Довідник населених пунктів недоступний:', error?.message || error);
    return null;
  }
}

export async function startApp() {
  hydrateIcons();
  bindDataDialog();
  notifier = new AlertNotifier();
  uiPrefs = loadUiPrefs();
  applyUiPrefs();
  updatePrefsUi();

  state.tracksService = null;
  state.alerts = createEmptyAlertsSnapshot();
  setAlertFilter(state.alertFilter);
  const searchInput = $('alert-search');
  if (searchInput) searchInput.value = state.alertQuery;
  switchTab(state.tab);
  tick();
  startTicker();
  renderAlerts();
  renderStats();
  refreshStatusUi();

  let zones;
  try {
    zones = (await loadZones()).features;
  } catch (error) {
    showMapLoadError(error);
    return;
  }
  state.normalizer = createAlertNormalizer(zones);
  state.zonesFeatures = zones;
  rebuildWatchContext();
  syncWatchUi();
  updateWatchStatus();

  const map = new MapView({
    container: $('map-canvas'),
    zones,
    cities: CITIES,
    landmarks: LANDMARKS,
    handlers: {
      onZoomStart: () => {
        hideTooltip(true);
        pinnedSettlementKey = null;
      },
      onSettlementHover: (place, event) => {
        if (tooltipPinned) return;
        showTooltip(settlementTooltipHtml(place), event.clientX, event.clientY);
      },
      onSettlementLeave: () => {
        if (!tooltipPinned) hideTooltip();
      },
      onSettlementClick: (place, event) => {
        // Тап/клік по населеному пункту закріплює підказку; повторний тап по ньому ж — закриває.
        const key = `${place.name}|${place.lat}|${place.lon}`;
        const sameOpen = tooltipPinned && !state.selectedZoneId && pinnedSettlementKey === key;
        clearZoneSelection();
        if (sameOpen) return;
        tooltipPinned = true;
        pinnedSettlementKey = key;
        showTooltip(settlementTooltipHtml(place), event.clientX, event.clientY);
      },
      onZoomChange: (k) => updateZoomReadout(k),
      onZoneHover: (props, event) => {
        if (tooltipPinned) return;
        showTooltip(zoneTooltipHtml(props), event.clientX, event.clientY);
      },
      onZoneLeave: () => {
        if (!tooltipPinned) hideTooltip();
      },
      onZoneClick: (props, event) => {
        state.selectedZoneId = props.id;
        const entry = state.zoneEntryById.get(props.id) || null;
        state.selectedAlertId = entry?.id || null;
        tooltipPinned = true;
        pinnedSettlementKey = null;
        const highlight = entry ? entry.zoneIds : [props.id];
        map.setSelectedZones(highlight);
        map.focusZones(highlight);
        if (entry) {
          ensureAlertVisible(entry);
          switchTab('alerts');
          renderAlerts();
          focusAlertRowInPanel(entry.id);
        } else {
          renderAlerts();
        }
        showTooltip(zoneTooltipHtml(props), event.clientX, event.clientY);
      },
      onBackgroundClick: () => {
        clearZoneSelection();
      },
      onTargetHover: (track, event) => {
        tooltipPinned = false;
        showTooltip(targetTooltipHtml(track), event.clientX, event.clientY);
      },
      onTargetLeave: () => {
        if (!tooltipPinned) hideTooltip();
      },
      onTargetClick: (track) => {
        hideTooltip(true);
        pinnedSettlementKey = null;
        selectTarget(track, { focusMap: false });
      },
    },
  });
  state.map = map;
  state.mapReady = true;
  $('map-loading').hidden = true;
  applyUiPrefs();

  const alertsService = new AlertsService({
    normalizer: state.normalizer,
    onUpdate: onAlertsUpdate,
    onNewRed: handleNewRed,
    apiBase: API_BASE,
  });
  const tracksService = new TracksService({ onUpdate: onTracksUpdate, apiBase: API_BASE });
  const ballisticService = new BallisticService({
    onUpdate: onBallisticUpdate,
    onActivated: handleBallisticActivated,
    apiBase: API_BASE,
  });
  state.alertsService = alertsService;
  state.tracksService = tracksService;
  state.ballisticService = ballisticService;
  state.tracks = tracksService.snapshot;
  state.ballistic = ballisticService.snapshot;

  bindUi();
  journal = createJournal(zones);
  setupGlass(state, journal, clearZoneSelection);
  renderAlerts();
  renderTargetChips();
  renderLayerbar();
  renderTargets();
  renderStats();
  refreshStatusUi();

  alertsService.start();
  tracksService.start();
  ballisticService.start();

  // Другорядний довідник не повинен затримувати карту чи перше опитування.
  loadSettlements().then((data) => {
    map.setSettlements(data);
    $('map-shell').dispatchEvent(new Event('yr-places'));
  });

  // Новорічне привітання — один раз на добу в святковий сезон.
  if (isNewYearSeason() && shouldGreetNewYear()) {
    setTimeout(() => {
      if (shouldGreetNewYear()) showNewYearGreeting();
    }, 1400);
  }

  // Невеличкий бонус для розробки/перевірки: доступитися до стану з консолі.
  window.__YUNE_RADAR__ = {
    state,
    map,
    services: { alertsService, tracksService, ballisticService },
    version: APP_VERSION,
    get uiPrefs() {
      return { ...uiPrefs };
    },
    get watchPrefs() {
      return { ...state.watchPrefs };
    },
    triggerNewYearGreeting() {
      return showNewYearGreeting({ manual: true });
    },
    renderAnalytics,
    setWatchPrefs,
  };
}

