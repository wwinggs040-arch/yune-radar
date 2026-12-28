import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
const CHROME = '/data/data/com.termux/files/usr/bin/chromium-browser';
const OUT = process.env.E2E_OUT_DIR || '/data/data/com.termux/files/usr/tmp/opencode';
const url = process.argv[2] || 'http://127.0.0.1:8787/';
const dir = await fs.mkdtemp(path.join(OUT, 'cdp-mobile-'));
await fs.mkdir(OUT, { recursive: true });
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9346', `--user-data-dir=${dir}`, '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 80; i += 1) {
  try { const j = await (await fetch('http://127.0.0.1:9346/json/list')).json(); target = j.find((t) => t.type === 'page'); if (target) break; } catch {}
  await sleep(150);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map(); const errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  else if (m.method === 'Runtime.exceptionThrown') errors.push('EXCEPTION: ' + JSON.stringify(m.params.exceptionDetails).slice(0, 800));
  else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('CONSOLE: ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 500));
});
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text + ' ' + JSON.stringify(r.result.exceptionDetails.exception?.description || '').slice(0, 400));
  return r.result?.result?.value;
};
await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true, screenWidth: 390, screenHeight: 844 });
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1' });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ' — ' + detail : ''}`); };

await send('Page.navigate', { url });
for (let i = 0; i < 100; i += 1) { if (await evaluate(`document.querySelectorAll('.zone').length === 138 && !!window.__YUNE_RADAR__?.map`)) break; await sleep(150); }
await sleep(1200);
const base = await evaluate(`(() => {
  const map = window.__YUNE_RADAR__.map;
  const shell = document.getElementById('map-shell').getBoundingClientRect();
  const topbar = document.querySelector('.topbar').getBoundingClientRect();
  const controls = document.querySelector('.map-controls').getBoundingClientRect();
  const layerbar = document.querySelector('.layerbar').getBoundingClientRect();
  const hud = document.querySelector('.map-hud').getBoundingClientRect();
  return {
    zones: document.querySelectorAll('.zone').length,
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    mapTop: Math.round(shell.top), mapH: Math.round(shell.height), mapW: Math.round(shell.width),
    topbarH: Math.round(topbar.height),
    controlsRight: Math.round(390 - controls.right), controlsBottomGap: Math.round(844 - controls.bottom),
    layerbarInMap: Math.round(layerbar.top - shell.top), layerbarBottomGap: Math.round(shell.bottom - layerbar.bottom),
    hudLeft: Math.round(hud.left - shell.left),
    touchAction: getComputedStyle(document.querySelector('.map-svg')).touchAction,
    conn: document.getElementById('conn-status-text').textContent,
    zoom: document.getElementById('map-zoom-value').textContent,
    mobileMeta: document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.content,
    appleIcon: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href'),
  };
})()`);
console.log('mobile base:', JSON.stringify(base));
check('iPhone 390px: карта и зоны загрузились без горизонтального скролла', base.zones === 138 && base.overflowX === 0, JSON.stringify({ zones: base.zones, overflowX: base.overflowX }));
check('iPhone: карта сверху, панель управления не обрезана', base.mapTop === base.topbarH && base.layerbarBottomGap >= 20 && base.controlsBottomGap >= 60, `mapTop=${base.mapTop} topbar=${base.topbarH} controlsBottomGap=${base.controlsBottomGap} layerbarGap=${base.layerbarBottomGap}`);
check('iPhone: тач-жесты включены и LIVE-данные пришли', base.touchAction === 'none' && base.conn === 'LIVE', `touchAction=${base.touchAction} conn=${base.conn}`);
check('iPhone PWA-мета: apple-mobile-web-app-capable + apple-touch-icon', base.mobileMeta === 'yes' && String(base.appleIcon).endsWith('/apple-touch-icon.png'), `${base.mobileMeta} ${base.appleIcon}`);
await send('Page.captureScreenshot', { format: 'png' }).then((r) => fs.writeFile(path.join(OUT, 'iphone-1-overview.png'), Buffer.from(r.result.data, 'base64')));

// ── Тап по кнопці «+» (дотик) ─────────────────────────────────────────────
const btn = await evaluate(`(() => { const r = document.getElementById('btn-zoom-in').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
const tap = async (x, y) => {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
  await sleep(40);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(60);
};
for (let i = 0; i < 3; i += 1) { await tap(btn.x, btn.y); await sleep(420); }
await sleep(600);
const zoomed = await evaluate(`(() => {
  const map = window.__YUNE_RADAR__.map;
  const visible = [...document.querySelectorAll('.settlement-label')].filter((el) => el.style.display !== 'none');
  return { k: map.zoomLevel, visible: visible.length, names: visible.slice(0, 5).map((el) => el.textContent), detail: document.getElementById('map-zoom-detail').textContent, tooltipHidden: document.getElementById('tooltip').hidden };
})()`);
console.log('zoomed:', JSON.stringify(zoomed));
check('iPhone: тап по «+» наближає до підписів міст/містечок', zoomed.k > 3 && zoomed.visible > 5 && zoomed.detail === 'містечка', `k=${zoomed.k.toFixed(2)} visible=${zoomed.visible} detail=${zoomed.detail} (${zoomed.names.join(', ')})`);
await send('Page.captureScreenshot', { format: 'png' }).then((r) => fs.writeFile(path.join(OUT, 'iphone-2-settlements.png'), Buffer.from(r.result.data, 'base64')));

// ── Тап по підпису населеного пункту → підказка ───────────────────────────
const place = await evaluate(`(() => {
  const labels = [...document.querySelectorAll('.settlement-label')].filter((el) => el.style.display !== 'none');
  for (const el of labels) {
    const r = el.getBoundingClientRect();
    if (r.left < 5 || r.right > 385 || r.top < 120 || r.bottom > 560) continue;
    const x = r.left + Math.min(r.width - 8, 30); const y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x, y);
    if (hit && (hit === el || el.contains(hit))) return { x, y, name: el.textContent };
  }
  return null;
})()`);
if (place) {
  await tap(place.x, place.y);
  await sleep(350);
  const tip = await evaluate(`({ hidden: document.getElementById('tooltip').hidden, text: document.getElementById('tooltip').innerText.replace(/\\s+/g, ' ') })`);
  check('iPhone: тап по населеному пункту відкриває підказку', !tip.hidden && tip.text.includes('Населений пункт') && tip.text.includes(place.name), `${place.name}: ${tip.text.slice(0, 110)}`);
  const tipRect = await evaluate(`(() => { const r = document.getElementById('tooltip').getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom) }; })()`);
  check('iPhone: підказка не виходить за межі екрана', tipRect.l >= 0 && tipRect.r <= 390 && tipRect.t >= 0 && tipRect.b <= 844, JSON.stringify(tipRect));
  await send('Page.captureScreenshot', { format: 'png' }).then((r) => fs.writeFile(path.join(OUT, 'iphone-3-place-tooltip.png'), Buffer.from(r.result.data, 'base64')));
  // Повторний тап по тому ж населеному пункту закриває підказку
  await tap(place.x, place.y);
  await sleep(300);
  const hiddenAfter = await evaluate(`document.getElementById('tooltip').hidden`);
  check('iPhone: повторний тап по населеному пункту закриває підказку', hiddenAfter === true, `hidden=${hiddenAfter}`);
} else {
  check('iPhone: тап по населеному пункту відкриває підказку', false, 'не знайдено підпис у видимій зоні');
}

// ── Pinch-зум двома пальцями ──────────────────────────────────────────────
const beforePinch = await evaluate(`window.__YUNE_RADAR__.map.zoomLevel`);
const cx = 195, cy = 300;
await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx - 40, y: cy, id: 1, radiusX: 4, radiusY: 4, force: 1 }, { x: cx + 40, y: cy, id: 2, radiusX: 4, radiusY: 4, force: 1 }] });
for (let s = 1; s <= 6; s += 1) {
  const d = 40 + s * 12;
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx - d, y: cy, id: 1, radiusX: 4, radiusY: 4, force: 1 }, { x: cx + d, y: cy, id: 2, radiusX: 4, radiusY: 4, force: 1 }] });
  await sleep(35);
}
await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await sleep(500);
const afterPinch = await evaluate(`window.__YUNE_RADAR__.map.zoomLevel`);
check('iPhone: pinch-зум двома пальцями працює', afterPinch > beforePinch + 0.15, `${beforePinch.toFixed(2)} → ${afterPinch.toFixed(2)}`);

// ── Панорамування одним пальцем ───────────────────────────────────────────
const beforePan = await evaluate(`document.querySelector('.map-geo').getAttribute('transform')`);
await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 250, y: 380, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
for (let s = 1; s <= 5; s += 1) {
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 250 - s * 10, y: 380 - s * 4, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
  await sleep(30);
}
await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await sleep(350);
const afterPan = await evaluate(`document.querySelector('.map-geo').getAttribute('transform')`);
check('iPhone: панорамування одним пальцем працює', afterPan !== beforePan, `${beforePan} → ${afterPan}`);

// ── Тап по зоні: фокус + закріплена підказка ─────────────────────────────
const zoneTap = await evaluate(`(() => {
  const none = [...document.querySelectorAll('.zone.zone--none')];
  const zones = [...none, ...document.querySelectorAll('.zone:not(.zone--none)')];
  for (const z of zones) {
    const r = z.getBoundingClientRect();
    if (r.width < 10) continue;
    const xs = [0.5, 0.35, 0.65, 0.2, 0.8]; const ys = [0.5, 0.35, 0.65, 0.2, 0.8];
    for (const gy of ys) for (const gx of xs) {
      const x = r.left + r.width * gx, y = r.top + r.height * gy;
      if (x < 8 || x > 382 || y < 90 || y > 550) continue;
      if (document.elementFromPoint(x, y) === z) return { x, y, id: z.dataset.id };
    }
  }
  return null;
})()`);
if (zoneTap) {
  await tap(zoneTap.x, zoneTap.y);
  await sleep(900);
  const zoneAfter = await evaluate(`({ hidden: document.getElementById('tooltip').hidden, text: document.getElementById('tooltip').innerText.replace(/\\s+/g, ' ').slice(0, 90), selected: document.querySelectorAll('.zone.is-selected').length, k: window.__YUNE_RADAR__.map.zoomLevel })`);
  check('iPhone: тап по зоні виділяє її та показує закріплену підказку', !zoneAfter.hidden && zoneAfter.selected > 0 && zoneAfter.text.length > 10, JSON.stringify(zoneAfter));
  await send('Page.captureScreenshot', { format: 'png' }).then((r) => fs.writeFile(path.join(OUT, 'iphone-4-zone-tooltip.png'), Buffer.from(r.result.data, 'base64')));
  // Оновлення даних не має скидати виділення зони без тривоги
  await evaluate(`window.__YUNE_RADAR__.state.alertsService.refreshNow()`);
  await sleep(1400);
  const persist = await evaluate(`({ selected: document.querySelectorAll('.zone.is-selected').length, hidden: document.getElementById('tooltip').hidden, selZone: window.__YUNE_RADAR__.state.selectedZoneId })`);
  check('iPhone: опитування даних не скидає виділення зони без тривоги', persist.selected === 1 && persist.hidden === false, JSON.stringify(persist));
} else {
  check('iPhone: тап по зоні виділяє її та показує закріплену підказку', false, 'не знайдено видиму зону');
}

// ── Тап по цілі: відкриває вкладку «Цілі» ─────────────────────────────────
const targetTap = await evaluate(`(() => {
  const ts = [...document.querySelectorAll('.target')].filter((el) => el.style.display !== 'none');
  for (const t of ts) {
    const r = t.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x < 12 || x > 378 || y < 90 || y > 560) continue;
    const hit = document.elementFromPoint(x, y);
    if (hit && (hit === t || t.contains(hit))) return { x, y, id: t.dataset.id };
  }
  return null;
})()`);
if (targetTap) {
  await tap(targetTap.x, targetTap.y);
  await sleep(600);
  const targetAfter = await evaluate(`({ tab: document.getElementById('app').dataset.tab, selected: document.querySelectorAll('.target.is-selected').length, rows: document.querySelectorAll('.target-row.is-active').length })`);
  check('iPhone: тап по цілі вибирає її та відкриває вкладку «Цілі»', targetAfter.tab === 'targets' && targetAfter.selected === 1, JSON.stringify(targetAfter));
} else {
  console.log('  (ціль зараз поза видимою областю — перевірка тапу по цілі пропущена)');
}

// ── Прокрутка сторінки до панелі та кнопки в ній ──────────────────────────
await evaluate(`document.getElementById('panel').scrollIntoView({ block: 'start' })`);
await sleep(500);
await send('Page.captureScreenshot', { format: 'png' }).then((r) => fs.writeFile(path.join(OUT, 'iphone-5-panel.png'), Buffer.from(r.result.data, 'base64')));
const panelInfo = await evaluate(`(() => { const p = document.getElementById('panel').getBoundingClientRect(); return { top: Math.round(p.top), width: Math.round(p.width), overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth, hero: !!document.querySelector('.hero__img') }; })()`);
check('iPhone: панель со списками и артом доступна под картой', panelInfo.width > 300 && panelInfo.overflowX === 0 && panelInfo.hero, JSON.stringify(panelInfo));

// ── v1.2: 3 вкладки та аналітика на iPhone ────────────────────────────────
const mobileTabs = await evaluate(`(() => {
  const tabs = document.getElementById('panel').querySelector('.tabs');
  const tr = tabs.getBoundingClientRect();
  const btns = [...tabs.querySelectorAll('.tab')];
  return {
    count: btns.length,
    overflow: tabs.scrollWidth - tabs.clientWidth,
    allInside: btns.every((b) => { const r = b.getBoundingClientRect(); return r.left >= tr.left - 1 && r.right <= tr.right + 1 && r.width > 40; }),
  };
})()`);
check('iPhone: три вкладки (Тривоги/Цілі/Аналітика) вміщаються без переповнення', mobileTabs.count === 3 && mobileTabs.overflow <= 0 && mobileTabs.allInside, JSON.stringify(mobileTabs));
await evaluate(`document.getElementById('tab-analytics').click()`);
await sleep(350);
const mobileAnalytics = await evaluate(`(() => {
  const body = document.getElementById('analytics-body');
  const r = body.getBoundingClientRect();
  const grid = body.querySelector('.analytics-tiles').getBoundingClientRect();
  return {
    tab: document.getElementById('app').dataset.tab,
    visible: !document.getElementById('panel-analytics').hidden,
    days: body.querySelectorAll('.analytics-day').length,
    cards: body.querySelectorAll('.analytics-card').length,
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    contentOverflow: body.scrollWidth - body.clientWidth,
    tilesInside: grid.left >= r.left - 1 && grid.right <= r.right + 1,
  };
})()`);
console.log('mobile analytics:', JSON.stringify(mobileAnalytics));
check('iPhone: вкладка «Аналітика» показує графіки без горизонтального переповнення', mobileAnalytics.tab === 'analytics' && mobileAnalytics.visible && mobileAnalytics.days === 7 && mobileAnalytics.cards >= 4 && mobileAnalytics.overflowX === 0 && mobileAnalytics.contentOverflow <= 1 && mobileAnalytics.tilesInside, JSON.stringify(mobileAnalytics));
await send('Page.captureScreenshot', { format: 'png' }).then((r) => fs.writeFile(path.join(OUT, 'iphone-8-analytics.png'), Buffer.from(r.result.data, 'base64')));

// ── v1.2: снігопад не блокує дотики ───────────────────────────────────────
const snowInfo = await evaluate(`(() => {
  const layer = document.getElementById('snow-layer');
  const season = !document.getElementById('settings-newyear').hidden;
  return { season, flakes: layer.childElementCount, pointerEvents: getComputedStyle(layer).pointerEvents, hidden: layer.hidden };
})()`);
check('iPhone: шар снігопаду не блокує дотики (лише в сезон)', snowInfo.flakes === 22 && snowInfo.pointerEvents === 'none' && (snowInfo.season ? snowInfo.hidden === false : snowInfo.hidden === true), JSON.stringify(snowInfo));

// ── Налаштування на iPhone ───────────────────────────────────────────────
await evaluate(`document.getElementById('btn-settings').click()`);
await sleep(450);
const settingsMobile = await evaluate(`(() => {
  const dialog = document.getElementById('settings-dialog');
  const card = dialog.querySelector('.settings__card').getBoundingClientRect();
  const body = dialog.querySelector('.settings__body');
  const foot = dialog.querySelector('.settings__foot').getBoundingClientRect();
  return {
    open: dialog.open,
    left: Math.round(card.left), right: Math.round(card.right), top: Math.round(card.top), bottom: Math.round(card.bottom),
    vw: window.innerWidth, vh: window.innerHeight,
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    dev: dialog.querySelector('.dev-card__name')?.textContent,
    scrollable: body.scrollHeight > body.clientHeight,
    footVisible: foot.bottom <= window.innerHeight + 1 && foot.top >= 0,
    themes: dialog.querySelectorAll('[data-theme-option]').length,
    forecastOptions: dialog.querySelectorAll('[data-forecast-option]').length,
    watchModes: dialog.querySelectorAll('[data-watch-mode-option]').length,
    v12Fit: (() => {
      const cardR = card;
      const picker = dialog.querySelector('#forecast-picker').getBoundingClientRect();
      const section = dialog.querySelector('#watch-section').getBoundingClientRect();
      const picks = [...dialog.querySelectorAll('[data-forecast-option]')].map((b) => b.getBoundingClientRect());
      return picker.left >= cardR.left - 1 && picker.right <= cardR.right + 1 && section.left >= cardR.left - 1 && section.right <= cardR.right + 1 && picks.every((p) => p.width > 20 && p.right <= cardR.right + 1);
    })(),
  };
})()`);
console.log('mobile settings:', JSON.stringify(settingsMobile));
check(
  'iPhone: налаштування відкриваються й уміщаються в екран із розробником wwingg4',
  settingsMobile.open && settingsMobile.left >= 0 && settingsMobile.right <= settingsMobile.vw && settingsMobile.top >= 0 && settingsMobile.bottom <= settingsMobile.vh && settingsMobile.overflowX === 0 && settingsMobile.dev === 'wwingg4' && settingsMobile.footVisible,
  JSON.stringify(settingsMobile),
);
check('iPhone: вміст налаштувань прокручується, є 3 теми', settingsMobile.scrollable && settingsMobile.themes === 3);
check('iPhone: елементи v1.2 (прогноз 4 варіанти, зона спостереження) вміщаються в екран', settingsMobile.forecastOptions === 4 && settingsMobile.watchModes === 4 && settingsMobile.v12Fit, JSON.stringify({ forecastOptions: settingsMobile.forecastOptions, watchModes: settingsMobile.watchModes, fit: settingsMobile.v12Fit }));
await send('Page.captureScreenshot', { format: 'png' }).then((r) => fs.writeFile(path.join(OUT, 'iphone-6-settings.png'), Buffer.from(r.result.data, 'base64')));
await evaluate(`document.querySelector('.settings__body').scrollTo({ top: 9999 })`);
await sleep(250);
await send('Page.captureScreenshot', { format: 'png' }).then((r) => fs.writeFile(path.join(OUT, 'iphone-7-settings-about.png'), Buffer.from(r.result.data, 'base64')));
// v1.2: прогноз і зона спостереження на iPhone
await evaluate(`document.querySelector('[data-forecast-option="15"]').click()`);
await sleep(200);
const mobileForecast = await evaluate(`({ pref: window.__YUNE_RADAR__.uiPrefs.forecastMinutes, mapMinutes: window.__YUNE_RADAR__.map.forecastMinutes, stored: JSON.parse(localStorage.getItem('yune-radar:ui:v1') || '{}').forecastMinutes })`);
check('iPhone: горизонт прогнозу 15 хв перемикається та зберігається', mobileForecast.pref === 15 && mobileForecast.mapMinutes === 15 && mobileForecast.stored === 15, JSON.stringify(mobileForecast));
await evaluate(`document.querySelector('[data-watch-mode-option="oblast"]').click()`);
await sleep(250);
const mobileWatch = await evaluate(`(() => {
  const section = document.getElementById('watch-section');
  const sel = document.getElementById('watch-oblast');
  const body = document.querySelector('.settings__body').getBoundingClientRect();
  const r = sel.getBoundingClientRect();
  return {
    mode: section.dataset.watchMode,
    fieldDisplay: getComputedStyle(sel.closest('.watch-field')).display,
    oblast: sel.value,
    options: sel.options.length,
    inside: r.left >= body.left - 1 && r.right <= body.right + 1,
    status: document.getElementById('watch-status').textContent,
    stored: JSON.parse(localStorage.getItem('yune-radar:watch:v1') || '{}').mode,
  };
})()`);
check('iPhone: спостереження за областю вмикається і вміщається в екран', mobileWatch.mode === 'oblast' && mobileWatch.fieldDisplay === 'flex' && mobileWatch.options > 5 && mobileWatch.oblast.length > 2 && mobileWatch.inside && mobileWatch.stored === 'oblast' && mobileWatch.status.includes('Під спостереженням: '), JSON.stringify({ mode: mobileWatch.mode, oblast: mobileWatch.oblast, inside: mobileWatch.inside }));
await evaluate(`document.getElementById('watch-section').scrollIntoView({ block: 'start' })`);
await sleep(250);
await send('Page.captureScreenshot', { format: 'png' }).then((r) => fs.writeFile(path.join(OUT, 'iphone-9-watch.png'), Buffer.from(r.result.data, 'base64')));
await evaluate(`document.querySelector('.settings__body').scrollTo({ top: 0 })`);
await evaluate(`document.querySelector('[data-theme-option="ember"]').click()`);
await sleep(250);
const mobileTheme = await evaluate(`({ theme: document.documentElement.dataset.theme, accent: getComputedStyle(document.documentElement).getPropertyValue('--accent-a').trim() })`);
check('iPhone: тема «Захід» перемикається тапом', mobileTheme.theme === 'ember' && mobileTheme.accent === '#ffb020', JSON.stringify(mobileTheme));
await evaluate(`document.getElementById('settings-reset').click(); document.getElementById('settings-close').click();`);
await sleep(350);
const mobileClosed = await evaluate(`({ open: document.getElementById('settings-dialog').open, theme: document.documentElement.dataset.theme, forecast: JSON.parse(localStorage.getItem('yune-radar:ui:v1') || '{}').forecastMinutes, watch: document.getElementById('watch-section').dataset.watchMode, tab: document.getElementById('app').dataset.tab })`);
check('iPhone: налаштування закриваються, скидання працює', !mobileClosed.open && mobileClosed.theme === 'aurora' && mobileClosed.forecast === 10 && mobileClosed.watch === 'off' && mobileClosed.tab === 'alerts', JSON.stringify(mobileClosed));

check('iPhone: нет ошибок в консоли', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter((r) => !r.ok);
console.log(`\nИтог iPhone-эмуляции: ${results.length - failed.length}/${results.length}`);
chrome.kill('SIGKILL');
await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
process.exit(failed.length ? 1 : 0);
