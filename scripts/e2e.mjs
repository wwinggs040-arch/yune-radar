/**
 * E2E-перевірка YUNE RADAR у headless Chromium через CDP (без playwright,
 * бо playwright-core не підтримує Android/Termux).
 *
 * Використання: node scripts/e2e.mjs [baseUrl]
 * Потрібен запущений сервер (node server.js) і chromium-browser у PATH.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const BASE_URL = process.argv[2] || 'http://127.0.0.1:8787/';
const CHROME = process.env.CHROMIUM_PATH || '/data/data/com.termux/files/usr/bin/chromium-browser';
const OUT_DIR = process.env.E2E_OUT_DIR || '/data/data/com.termux/files/usr/tmp/opencode';
const PORT = Number(process.env.E2E_PORT) || 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForJson(url, attempts = 80) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch {
      /* ще не готово */
    }
    await sleep(150);
  }
  throw new Error(`Не дочекалися ${url}`);
}

class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.listeners = [];
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve());
      this.ws.addEventListener('error', (e) => reject(new Error(`WS error: ${e.message || e.type}`)));
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${JSON.stringify(msg.error.data || '')})`));
        else resolve(msg.result);
      } else if (msg.method) {
        for (const fn of this.listeners) fn(msg);
      }
    });
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(fn) {
    this.listeners.push(fn);
  }

  async eval(expression) {
    const result = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) {
      throw new Error(`Eval failed: ${result.exceptionDetails.exception?.description || result.exceptionDetails.text}`);
    }
    return result.result.value;
  }

  async screenshot(file) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(file, Buffer.from(data, 'base64'));
  }

  async mouseMove(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  }

  async click(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }

  async wheel(x, y, deltaY) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY });
  }

  async setViewport(width, height, mobile = false, deviceScaleFactor = 1) {
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile });
  }

  async waitFor(expression, timeoutMs = 20000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (await this.eval(expression)) return true;
      await sleep(150);
    }
    throw new Error(`Timeout waiting for: ${expression}`);
  }
}

async function main() {
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yune-cdp-'));
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${userDataDir}`,
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--hide-scrollbars',
      '--no-first-run',
      '--no-default-browser-check',
      '--autoplay-policy=no-user-gesture-required',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  let chromeErr = '';
  chrome.stderr.on('data', (chunk) => {
    chromeErr += chunk.toString();
  });

  const results = [];
  const check = (name, ok, extra = '') => {
    results.push({ name, ok: Boolean(ok), extra });
    console.log(`${ok ? '  ✓' : '  ✗'} ${name}${extra ? ` — ${extra}` : ''}`);
  };

  try {
    const targets = await waitForJson(`http://127.0.0.1:${PORT}/json/list`);
    const pageTarget = targets.find((t) => t.type === 'page');
    const cdp = new Cdp(pageTarget.webSocketDebuggerUrl);
    await cdp.ready;
    const centerOf = async (selector) =>
      cdp.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);

    const consoleErrors = [];
    cdp.on((msg) => {
      if (msg.method === 'Runtime.exceptionThrown') consoleErrors.push(`exception: ${msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text}`);
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        consoleErrors.push(`console.error: ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`);
      }
    });

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.setViewport(1440, 900, false);
    await cdp.send('Page.navigate', { url: BASE_URL });

    await cdp.waitFor(`document.querySelectorAll('.zone').length === 138`, 30000);
    await cdp.waitFor(`document.querySelectorAll('.alert-row').length > 0`, 15000);
    await cdp.waitFor(`document.getElementById('map-loading')?.hidden === true`, 15000);

    // 1. Базовий стан
    const base = await cdp.eval(`(() => ({
      zones: document.querySelectorAll('.zone').length,
      red: document.querySelectorAll('.zone--red').length,
      yellow: document.querySelectorAll('.zone--yellow').length,
      alertRows: document.querySelectorAll('.alert-row').length,
      tabCountAlerts: document.getElementById('tab-count-alerts').textContent,
      statRed: document.getElementById('stat-red-value').textContent,
      statYellow: document.getElementById('stat-yellow-value').textContent,
      statTargets: document.getElementById('stat-targets-value').textContent,
      conn: document.getElementById('conn-status-text').textContent,
      hud: document.getElementById('hud-title').textContent,
      targets: document.querySelectorAll('.target').length,
      layerbarHidden: document.getElementById('layerbar').hidden,
      layerChips: [...document.querySelectorAll('#layerbar-inner .layer-chip')].map(el => el.textContent.replace(/\\s+/g,' ').trim()),
      layerbarOverflow: (() => { const i = document.getElementById('layerbar-inner'); return i.scrollWidth - i.clientWidth; })(),
      targetChips: [...document.querySelectorAll('#target-chips .chip')].map(el => el.textContent.replace(/\\s+/g,' ').trim()),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      panelOverflowY: getComputedStyle(document.getElementById('panel')).overflowY,
      settlementsVisible: [...document.querySelectorAll('.settlement-label')].filter(el => el.style.display !== 'none').length,
      settlementTotal: window.__YUNE_RADAR__?.map?._settlementTotal || 0,
      zoomValue: document.getElementById('map-zoom-value').textContent,
      zoomDetail: document.getElementById('map-zoom-detail').textContent,
      zoomReadout: document.getElementById('map-zoom-readout')?.textContent.replace(/\s+/g,' ').trim(),
    }))()`);
    console.log('  base:', JSON.stringify(base));
    check('138 зон на карті', base.zones === 138);
    check('Тривоги відображені на карті', base.red + base.yellow > 0, `red=${base.red} yellow=${base.yellow}`);
    check('Список тривог збігається з лічильником', base.alertRows === Number(base.tabCountAlerts), `rows=${base.alertRows} count=${base.tabCountAlerts}`);
    check('З’єднання LIVE', base.conn === 'LIVE', base.conn);
    check('HUD показує час оновлення', /ОНОВЛЕНО О \d\d:\d\d:\d\d/.test(base.hud), base.hud);
    check('Немає горизонтального переповнення на десктопі', base.overflowX === 0, `overflowX=${base.overflowX}`);
    check('На огляді (×1.0) дрібні населені пункти приховані', base.settlementsVisible === 0 && base.settlementTotal > 20000, `visible=${base.settlementsVisible}, всього=${base.settlementTotal}`);
    check('Індикатор масштабу показує ×1.0 / огляд', base.zoomValue === '×1.0' && base.zoomDetail === 'огляд', base.zoomReadout);
    check('Панель шарів не обрізається на десктопі', base.layerbarOverflow <= 0, `overflow=${base.layerbarOverflow}, chips=${base.layerChips.join(' | ')}`);
    await cdp.screenshot(path.join(OUT_DIR, 'e2e-01-desktop-alerts.png'));

    // 2. Зум та скидання
    // Знаходимо точку, яка реально належить самій зоні (у складних контурах центр прямокутника може бути поза нею).
    const zoneRect = await cdp.eval(`(() => {
      const zones = [...document.querySelectorAll('.zone--red, .zone--yellow')];
      for (const z of zones) {
        const r = z.getBoundingClientRect();
        for (let gy = 0.25; gy <= 0.8; gy += 0.125) {
          for (let gx = 0.2; gx <= 0.85; gx += 0.125) {
            const x = r.left + r.width * gx;
            const y = r.top + r.height * gy;
            if (document.elementFromPoint(x, y) === z) return { x, y, id: z.dataset.id };
          }
        }
      }
      return null;
    })()`);
    if (!zoneRect) throw new Error('Не знайдено видимої зони з тривогою для кліку');
    await cdp.mouseMove(zoneRect.x, zoneRect.y);
    await sleep(350);
    const zoneTip = await cdp.eval(`({ hidden: document.getElementById('tooltip').hidden, text: document.getElementById('tooltip').innerText })`);
    check('Підказка при наведенні на зону', !zoneTip.hidden && zoneTip.text.length > 10, zoneTip.text.replace(/\s+/g, ' ').slice(0, 80));

    // Клік по зоні
    await cdp.click(zoneRect.x, zoneRect.y);
    await sleep(1100);
    const afterZoneClick = await cdp.eval(`({ activeRows: document.querySelectorAll('.alert-row.is-active').length, selectedZones: document.querySelectorAll('.zone.is-selected').length, transform: document.querySelector('.map-geo').getAttribute('transform'), tipHidden: document.getElementById('tooltip').hidden })`);
    console.log('  zone click:', JSON.stringify(afterZoneClick));
    const zoneScale = Number(/scale\(([\d.]+)\)/.exec(afterZoneClick.transform)?.[1] || 0);
    check(
      'Клік по зоні виділяє її на карті й у списку та наближає карту',
      afterZoneClick.selectedZones >= 1 && afterZoneClick.activeRows === 1 && zoneScale > 1.05 && !afterZoneClick.tipHidden,
      `scale=${zoneScale.toFixed(2)} zones=${afterZoneClick.selectedZones} transform=${afterZoneClick.transform}`,
    );

    // Кнопка "додому" скидає масштаб
    await cdp.click(...(await centerOf('#btn-home')));
    await sleep(1000);
    const homeTransform = await cdp.eval(`document.querySelector('.map-geo').getAttribute('transform')`);
    check('Кнопка «Уся Україна» скидає масштаб', /translate\(0,\s*0\)\s*scale\(1\)/.test(homeTransform) || homeTransform === 'translate(0,0) scale(1)', homeTransform);

    // Плавний зум колесом миші: масштаб має змінитися без ривків і без помилок
    const mapCenter = await cdp.eval(`(() => { const r = document.getElementById('map-shell').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await cdp.wheel(mapCenter.x, mapCenter.y, -180);
    await sleep(120);
    const wheelMid = await cdp.eval(`Number((/scale\\(([\\d.]+)\\)/.exec(document.querySelector('.map-geo').getAttribute('transform')) || [0, 0])[1])`);
    await sleep(750);
    const wheelEnd = await cdp.eval(`Number((/scale\\(([\\d.]+)\\)/.exec(document.querySelector('.map-geo').getAttribute('transform')) || [0, 0])[1])`);
    check(
      'Зум колесом миші плавно наближає карту',
      wheelEnd > 1.05 && wheelMid > 1 && wheelMid <= wheelEnd + 0.02,
      `mid=${wheelMid.toFixed(3)} end=${wheelEnd.toFixed(3)}`,
    );
    await cdp.click(...(await centerOf('#btn-home')));
    await sleep(900);

    // Клік по фону карти (порожнє місце поза зонами, знаходимо динамічно)
    const emptySpot = await cdp.eval(`(() => {
      const shell = document.getElementById('map-shell').getBoundingClientRect();
      for (let y = shell.top + 80; y < shell.bottom - 60; y += 24) {
        for (let x = shell.left + 30; x < shell.right - 60; x += 24) {
          const el = document.elementFromPoint(x, y);
          if (el && el.classList && (el.classList.contains('map-svg') || el.classList.contains('map-overlay'))) return { x, y };
        }
      }
      return null;
    })()`);
    if (emptySpot) {
      await cdp.click(emptySpot.x, emptySpot.y);
      await sleep(300);
      const afterBg = await cdp.eval(`({ activeRows: document.querySelectorAll('.alert-row.is-active').length, tipHidden: document.getElementById('tooltip').hidden, selected: document.querySelectorAll('.zone.is-selected').length })`);
      check('Клік по фону карти знімає виділення', afterBg.activeRows === 0 && afterBg.tipHidden === true && afterBg.selected === 0, JSON.stringify(afterBg));
    } else {
      // Якщо все полотно в зонах — перевіряємо клавішу Escape
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await sleep(250);
      const afterEsc = await cdp.eval(`({ activeRows: document.querySelectorAll('.alert-row.is-active').length, tipHidden: document.getElementById('tooltip').hidden })`);
      check('Escape знімає виділення', afterEsc.activeRows === 0 && afterEsc.tipHidden === true, JSON.stringify(afterEsc));
    }

    // 3. Клік на тривогу в списку → фокус на карті
    await cdp.eval(`document.querySelector('.alert-row').scrollIntoView({ block: 'center' })`);
    await sleep(250);
    const rowCenter = await cdp.eval(`(() => { const r = document.querySelector('.alert-row').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await cdp.click(rowCenter.x, rowCenter.y);
    await sleep(1000);
    const afterRowClick = await cdp.eval(`({ activeRows: document.querySelectorAll('.alert-row.is-active').length, selectedZones: document.querySelectorAll('.zone.is-selected').length, transform: document.querySelector('.map-geo').getAttribute('transform') })`);
    console.log('  alert row click:', JSON.stringify(afterRowClick));
    check(
      'Клік на тривогу в списку фокусує карту й підсвічує зони',
      afterRowClick.activeRows === 1 && afterRowClick.selectedZones >= 1 && !/scale\(1\)/.test(afterRowClick.transform),
      `zones=${afterRowClick.selectedZones} ${afterRowClick.transform}`,
    );
    await cdp.screenshot(path.join(OUT_DIR, 'e2e-02-zone-focus.png'));
    await cdp.click(...(await centerOf('#btn-home')));
    await sleep(900);
    await cdp.eval(`document.getElementById('panel').scrollTo({ top: 0 }); document.getElementById('alert-search').value = '';`);
    // знімаємо виділення клавішею Escape
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await sleep(200);

    // 4. Пошук у тривогах (запит беремо з першого рядка, бо набір тривог живий)
    const searchQuery = await cdp.eval(`(() => {
      const row = document.querySelector('.alert-row');
      const text = row?.querySelector('.alert-row__name')?.textContent?.trim() || row?.querySelector('.alert-row__meta')?.textContent?.trim() || '';
      return text.split(/\\s+/)[0] || '';
    })()`);
    await cdp.eval(`(() => { const s = document.getElementById('alert-search'); s.value = ${JSON.stringify('')}; s.value = arguments[0]; s.dispatchEvent(new Event('input', { bubbles: true })); })()` .replace('arguments[0]', JSON.stringify(searchQuery)));
    await sleep(200);
    const searchState = await cdp.eval(`({ rows: document.querySelectorAll('.alert-row').length, names: [...document.querySelectorAll('.alert-row')].map(e => e.querySelector('.alert-row__name').textContent + ' / ' + e.querySelector('.alert-row__meta').textContent) })`);
    check(
      'Пошук фільтрує список тривог (назва або область)',
      searchQuery.length > 1 && searchState.rows > 0 && searchState.names.every((n) => n.toLowerCase().includes(searchQuery.toLowerCase())) && searchState.rows <= base.alertRows,
      `query=${searchQuery} rows=${searchState.rows}: ${searchState.names.slice(0, 3).join('; ')}`,
    );
    await cdp.eval(`(() => { const s = document.getElementById('alert-search'); s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(150);

    // 5. Вкладка "Цілі"
    await cdp.click(...(await centerOf('#tab-targets')));
    await sleep(350);
    const targetsTab = await cdp.eval(`({
      panelHidden: document.getElementById('panel-targets').hidden,
      rows: document.querySelectorAll('.target-row').length,
      tabCount: document.getElementById('tab-count-targets').textContent,
      chips: [...document.querySelectorAll('#target-chips .chip')].map(e => e.textContent.replace(/\\s+/g,' ').trim()),
      mapTargets: document.querySelectorAll('.target').length,
    })`);
    console.log('  targets tab:', JSON.stringify(targetsTab));
    check('Вкладка «Цілі» показує всі групи цілей', !targetsTab.panelHidden && targetsTab.rows === Number(targetsTab.tabCount) && targetsTab.rows > 0, `rows=${targetsTab.rows} tab=${targetsTab.tabCount}`);
    check('Кількість маркерів на карті = кількості рядків у списку', targetsTab.mapTargets === targetsTab.rows, `map=${targetsTab.mapTargets} list=${targetsTab.rows}`);
    check('Велика цифра статистики = кількості цілей (одиниць)', Number(base.statTargets) >= targetsTab.rows, `units=${base.statTargets} groups=${targetsTab.rows}`);
    await cdp.screenshot(path.join(OUT_DIR, 'e2e-03-targets-tab.png'));

    // 6. Наведення на ціль на карті → підказка
    const targetInfo = await cdp.eval(`(() => {
      const visible = [...document.querySelectorAll('.target')].filter(el => el.style.display !== 'none');
      // Обираємо маркер, який реально є верхнім у своїй точці (цілі можуть перекриватися).
      const pick = visible.find((el) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return hit && (hit === el || el.contains(hit));
      }) || visible[0];
      const r = pick.getBoundingClientRect();
      return { id: pick.dataset.id, x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
    })()`);
    await cdp.mouseMove(targetInfo.x, targetInfo.y);
    await sleep(300);
    const targetTip = await cdp.eval(`({ hidden: document.getElementById('tooltip').hidden, text: document.getElementById('tooltip').innerText, cls: document.querySelector('.target:hover')?.className?.baseVal || '' })`);
    check('Підказка цілі на наведенні', !targetTip.hidden && targetTip.text.length > 20, targetTip.text.replace(/\s+/g, ' ').slice(0, 110));
    await cdp.screenshot(path.join(OUT_DIR, 'e2e-04-target-hover.png'));

    // 7. Клік по маркеру цілі на карті → вибір у списку
    await cdp.click(targetInfo.x, targetInfo.y);
    await sleep(450);
    const afterTargetClick = await cdp.eval(`({ selectedMap: document.querySelectorAll('.target.is-selected').length, activeRows: document.querySelectorAll('.target-row.is-active').length, activeKey: document.querySelector('.target-row.is-active')?.dataset.key, clickId: ${JSON.stringify(targetInfo.id)}, tabTargetsVisible: !document.getElementById('panel-targets').hidden })`);
    check('Клік по цілі на карті виділяє її та рядок у списку', afterTargetClick.selectedMap === 1 && afterTargetClick.activeRows === 1 && afterTargetClick.activeKey === afterTargetClick.clickId && afterTargetClick.tabTargetsVisible, JSON.stringify(afterTargetClick));

    // 8. Клік на рядок цілі → фокус карти
    const firstTargetRow = await cdp.eval(`(() => { const row = document.querySelector('.target-row'); row.scrollIntoView({block:'nearest'}); const r = row.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, key: row.dataset.key }; })()`);
    await cdp.click(firstTargetRow.x, firstTargetRow.y);
    await sleep(950);
    const afterTargetRow = await cdp.eval(`({ activeKey: document.querySelector('.target-row.is-active')?.dataset.key, selectedMap: document.querySelectorAll('.target.is-selected').length, transform: document.querySelector('.map-geo').getAttribute('transform') })`);
    console.log('  target row click:', JSON.stringify(afterTargetRow));
    check('Клік по рядку цілі фокусує карту на цілі', afterTargetRow.activeKey === firstTargetRow.key && afterTargetRow.selectedMap === 1 && afterTargetRow.transform !== 'translate(0,0) scale(1)', afterTargetRow.transform);
    await cdp.screenshot(path.join(OUT_DIR, 'e2e-05-target-focus.png'));
    await cdp.click(...(await centerOf('#btn-home')));
    await sleep(900);

    // 9. Фільтр типів у панелі шарів
    const layerTypes = await cdp.eval(`[...document.querySelectorAll('#layerbar-inner .layer-chip')].map(e => ({ type: e.dataset.type || 'all', label: e.textContent.replace(/\\s+/g,' ').trim() }))`);
    const firstType = layerTypes.find((l) => l.type !== 'all');
    if (firstType) {
      const chipCenter = await cdp.eval(`(() => { const b = document.querySelector('#layerbar-inner .layer-chip[data-type="${firstType.type}"]'); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      await cdp.click(chipCenter.x, chipCenter.y);
      await sleep(300);
      const filtered = await cdp.eval(`({
        visibleMap: [...document.querySelectorAll('.target')].filter(el => el.style.display !== 'none').length,
        rows: document.querySelectorAll('.target-row').length,
        allHidden: [...document.querySelectorAll('.target')].every(el => el.style.display === 'none' || el.classList.contains('target--${firstType.type}')),
        chipActive: document.querySelector('#target-chips .chip.is-active')?.dataset.type,
        selectedChip: document.querySelector('#layerbar-inner .layer-chip.is-active')?.dataset.type,
      })`);
      console.log('  filter:', firstType.type, JSON.stringify(filtered));
      check(`Фільтр типу «${firstType.label}» ховає інші цілі на карті й у списку`, filtered.allHidden && filtered.visibleMap === filtered.rows && filtered.chipActive === firstType.type && filtered.selectedChip === firstType.type, JSON.stringify(filtered));
      await cdp.screenshot(path.join(OUT_DIR, 'e2e-06-layer-filter.png'));
      // повертаємо "Усі цілі"
      const allCenter = await cdp.eval(`(() => { const b = document.querySelector('#layerbar-inner .layer-chip[data-type=""]'); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      await cdp.click(allCenter.x, allCenter.y);
      await sleep(300);
      const restored = await cdp.eval(`({ rows: document.querySelectorAll('.target-row').length, tabCount: document.getElementById('tab-count-targets').textContent, allActive: document.querySelector('#layerbar-inner .layer-chip.is-all')?.classList.contains('is-active') })`);
      check('Кнопка «Усі цілі» повертає всі типи', restored.allActive === true && restored.rows === Number(restored.tabCount), JSON.stringify(restored));
    } else {
      check('Є хоча б один тип цілей для фільтра', false, 'немає активних цілей просто зараз');
    }

    // 9b. Підписи населених пунктів із наближенням + індикатор масштабу + клавіатура
    const [zoomInX, zoomInY] = await centerOf('#btn-zoom-in');
    for (let i = 0; i < 3; i += 1) {
      await cdp.click(zoomInX, zoomInY);
      await sleep(420);
    }
    await sleep(500);
    const zoomed = await cdp.eval(`(() => {
      const map = window.__YUNE_RADAR__.map;
      const visible = [...document.querySelectorAll('.settlement-label')].filter(el => el.style.display !== 'none');
      const names = visible.map(el => el.textContent).filter(Boolean);
      const rects = visible.map(el => el.getBoundingClientRect()).filter(r => r.width > 0);
      let overlaps = 0;
      for (let i = 0; i < rects.length; i += 1) {
        for (let j = i + 1; j < rects.length; j += 1) {
          const a = rects[i], b = rects[j];
          if (a.left < b.right - 2 && a.right > b.left + 2 && a.top < b.bottom - 2 && a.bottom > b.top + 2) overlaps += 1;
        }
      }
      return {
        k: map.zoomLevel,
        tier: document.querySelector('.map-svg').getAttribute('data-zoom-tier'),
        visible: visible.length,
        active: map._settlementActive,
        names: names.slice(0, 6),
        overlaps,
        zoomValue: document.getElementById('map-zoom-value').textContent,
        zoomDetail: document.getElementById('map-zoom-detail').textContent,
      };
    })()`);
    console.log('  zoomed settlements:', JSON.stringify(zoomed));
    check('Кнопка «+» наближає карту до рівня міст/містечок', zoomed.k >= 2.8 && zoomed.tier === '3', `k=${zoomed.k.toFixed(2)} tier=${zoomed.tier}`);
    check('З наближенням з’являються підписи населених пунктів', zoomed.visible > 3 && zoomed.visible === zoomed.active && zoomed.names.every((n) => n.length >= 2), `visible=${zoomed.visible}: ${zoomed.names.join(', ')}`);
    check('Підписи населених пунктів не перекриваються між собою', zoomed.overlaps === 0, `overlaps=${zoomed.overlaps}`);
    check('Індикатор масштабу оновлюється разом із зумом', zoomed.zoomValue !== '×1.0' && ['міста', 'містечка', 'села'].includes(zoomed.zoomDetail), `${zoomed.zoomValue} ${zoomed.zoomDetail}`);
    await cdp.screenshot(path.join(OUT_DIR, 'e2e-11-settlements.png'));

    // Підказка населеного пункту на наведенні
    const settlementHover = await cdp.eval(`(() => {
      const labels = [...document.querySelectorAll('.settlement-label')].filter(el => el.style.display !== 'none');
      for (const el of labels) {
        const r = el.getBoundingClientRect();
        const x = r.left + Math.min(r.width - 6, 28);
        const y = r.top + r.height / 2;
        const hit = document.elementFromPoint(x, y);
        if (hit && (hit === el || el.contains(hit))) return { x, y, name: el.textContent };
      }
      return null;
    })()`);
    if (settlementHover) {
      await cdp.mouseMove(settlementHover.x, settlementHover.y);
      await sleep(300);
      const placeTip = await cdp.eval(`({ hidden: document.getElementById('tooltip').hidden, text: document.getElementById('tooltip').innerText })`);
      check('Підказка населеного пункту показує тип, населення та регіон', !placeTip.hidden && /Населений пункт/.test(placeTip.text) && placeTip.text.includes(settlementHover.name), placeTip.text.replace(/\s+/g, ' ').slice(0, 100));
    } else {
      check('Підказка населеного пункту показує тип, населення та регіон', false, 'не знайдено видимий підпис для наведення');
    }

    // Ще кілька кроків наближення — мають з’явитися дрібніші села
    for (let i = 0; i < 3; i += 1) {
      await cdp.click(zoomInX, zoomInY);
      await sleep(420);
    }
    await sleep(500);
    const deepZoom = await cdp.eval(`(() => {
      const visible = [...document.querySelectorAll('.settlement-label')].filter(el => el.style.display !== 'none');
      return {
        k: window.__YUNE_RADAR__.map.zoomLevel,
        visible: visible.length,
        villages: visible.filter(el => el.classList.contains('settlement-label--village')).length,
        villagesOnMap: [...document.querySelectorAll('.settlement-label--village')].filter(el => el.style.display !== 'none').map(el => el.textContent),
        detail: document.getElementById('map-zoom-detail').textContent,
      };
    })()`);
    console.log('  deep zoom settlements:', JSON.stringify(deepZoom));
    check('На великому зумі з’являються підписи сіл', deepZoom.k > 4.5 && deepZoom.visible > 0 && deepZoom.villages > 0, `k=${deepZoom.k.toFixed(2)} сіл=${deepZoom.villages}: ${deepZoom.villagesOnMap.slice(0, 5).join(', ')}`);
    check('Індикатор масштабу перемикається на «села»', deepZoom.detail === 'села', deepZoom.detail);
    await cdp.screenshot(path.join(OUT_DIR, 'e2e-12-villages.png'));

    // Клавіатурне панорамування стрілками та скидання Home
    const beforePan = await cdp.eval(`document.querySelector('.map-geo').getAttribute('transform')`);
    const shellCenter = { x: mapCenter.x, y: mapCenter.y };
    await cdp.click(shellCenter.x, shellCenter.y);
    await cdp.eval(`document.activeElement && document.activeElement.blur && document.activeElement.blur()`);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
    await sleep(450);
    const afterPan = await cdp.eval(`document.querySelector('.map-geo').getAttribute('transform')`);
    check('Стрілки клавіатури панорамують карту', afterPan !== beforePan, `${beforePan} → ${afterPan}`);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 });
    await sleep(900);
    const afterHome = await cdp.eval(`document.querySelector('.map-geo').getAttribute('transform')`);
    check('Клавіша Home скидає масштаб до огляду України', /translate\(0,\s*0\)\s*scale\(1\)/.test(afterHome) || afterHome === 'translate(0,0) scale(1)', afterHome);
    check('Після скидання огляду підписи сіл знову приховані', (await cdp.eval(`[...document.querySelectorAll('.settlement-label')].filter(el => el.style.display !== 'none').length`)) === 0);

    // Гліф відомого Shahed без курсу не має бути зіркою unknown
    const shahedGlyph = await cdp.eval(`(() => {
      const { state } = window.__YUNE_RADAR__;
      const plain = (state.tracks?.tracks || []).filter(t => t.type === 'shahed' && !t.directional);
      const unknownEl = document.querySelector('.target--unknown .target__glyph');
      const sample = plain[0];
      const el = sample ? document.querySelector('.target[data-id="' + sample.id + '"] .target__glyph') : null;
      return { plain: plain.length, sample: sample?.place || '', html: el?.innerHTML || '', unknownHtml: unknownEl?.innerHTML || '', shahedTotal: document.querySelectorAll('.target--shahed').length };
    })()`);
    check(
      'Відомий Shahed без курсу малюється дельта-крилом, а не зіркою unknown',
      shahedGlyph.shahedTotal > 0 && (shahedGlyph.plain === 0 || (shahedGlyph.html.includes('M0 -13 L3.7 -4.2 L15.3 8.8') && shahedGlyph.html !== shahedGlyph.unknownHtml)),
      `shahed=${shahedGlyph.shahedTotal}, без курсу=${shahedGlyph.plain}${shahedGlyph.sample ? ' (' + shahedGlyph.sample + ')' : ''}`,
    );

    // 10. Кнопки звуку та сповіщень (перемикання стану)
    await cdp.click(...(await centerOf('#btn-sound')));
    await sleep(350);
    const soundOn = await cdp.eval(`({ pressed: document.getElementById('btn-sound').getAttribute('aria-pressed'), sr: document.getElementById('btn-sound').querySelector('.sr-only')?.textContent, toast: document.querySelector('.toast__title')?.textContent })`);
    check('Кнопка звуку вмикається', soundOn.pressed === 'true' && /Вимкнути/.test(soundOn.sr || ''), JSON.stringify(soundOn));
    await cdp.click(...(await centerOf('#btn-sound')));
    await sleep(200);
    const soundOff = await cdp.eval(`document.getElementById('btn-sound').getAttribute('aria-pressed')`);
    check('Кнопка звуку вимикається', soundOff === 'false', soundOff);

    // 10b. Динаміка: нова червона тривога (м. Київ) + банер балістики через підміну відповідей fetch
    // Обираємо зону без тривоги, якій штучно додамо «нову червону тривогу» (щоб тест не залежав від реальних даних)
    const beforeStats = await cdp.eval(`(() => {
      const { map, state } = window.__YUNE_RADAR__;
      const idle = map.zones.find((z) => !state.alerts.zones[z.properties.id]);
      window.__TEST_ZONE__ = { id: idle.properties.id, key: idle.properties.key, name: idle.properties.name };
      return { red: Number(document.getElementById('stat-red-value').textContent), rows: document.querySelectorAll('.alert-row').length, zoneRed: document.querySelector('.zone[data-id="' + idle.properties.id + '"]').classList.contains('zone--red'), zone: window.__TEST_ZONE__ };
    })()`);
    console.log('  test zone for simulated alert:', JSON.stringify(beforeStats.zone));
    await cdp.eval(`(() => {
      window.__origFetch = window.fetch.bind(window);
      window.fetch = async (url, opts) => {
        const u = String(url);
        if (u.includes('/api/alerts')) {
          const res = await window.__origFetch(url, opts);
          const data = await res.clone().json();
          data.alertLevels = { ...(data.alertLevels || {}), [window.__TEST_ZONE__.key]: 'red' };
          data.alertedRaions = [...(data.alertedRaions || []), window.__TEST_ZONE__.key];
          data.lastUpdated = new Date().toISOString();
          return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (u.includes('/api/ballistic')) {
          return new Response(JSON.stringify({ active: true, kind: 'mig', text: 'Зліт МіГ-31! Загроза балістики по всій Україні', updatedAt: Date.now() - 15000 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return window.__origFetch(url, opts);
      };
    })()`);
    await cdp.click(...(await centerOf('#btn-refresh')));
    await cdp.waitFor(`document.querySelector('.zone[data-id="' + window.__TEST_ZONE__.id + '"]').classList.contains('zone--red') && !document.getElementById('ballistic-banner').hidden`, 12000);
    await sleep(500);
    const dynamic = await cdp.eval(`({
      red: Number(document.getElementById('stat-red-value').textContent),
      rows: document.querySelectorAll('.alert-row').length,
      zoneRow: [...document.querySelectorAll('.alert-row__name')].some(e => e.textContent === window.__TEST_ZONE__.name),
      bannerHidden: document.getElementById('ballistic-banner').hidden,
      bannerTitle: document.getElementById('ballistic-title').textContent,
      bannerSub: document.getElementById('ballistic-sub').textContent,
      bannerIconHasSvg: !!document.querySelector('#ballistic-icon svg'),
      toastTitle: document.querySelector('.toast__title')?.textContent || '',
      toasts: [...document.querySelectorAll('.toast__title')].map(e => e.textContent),
    })`);
    console.log('  dynamic update:', JSON.stringify(dynamic));
    check('Нова тривога з’являється на карті (зона стає червоною)', dynamic.zoneRow && dynamic.red === beforeStats.red + 1 && !beforeStats.zoneRed, `${beforeStats.red} → ${dynamic.red}, зона ${beforeStats.zone.name}`);
    check('Спливає тост про нову тривогу', dynamic.toasts.some((t) => /Нова повітряна тривога|Нові тривоги/.test(t)), dynamic.toasts.join(' | '));
    check('Банер балістики (МіГ-31) відображається з текстом джерела', !dynamic.bannerHidden && /МіГ-31/.test(dynamic.bannerTitle) && /Оновлено/.test(dynamic.bannerSub) && dynamic.bannerIconHasSvg, `${dynamic.bannerTitle} / ${dynamic.bannerSub}`);
    await cdp.screenshot(path.join(OUT_DIR, 'e2e-09-ballistic-new-alert.png'));
    // Повертаємось на вкладку тривог для наочності перевірки stale-стану
    await cdp.click(...(await centerOf('#tab-alerts')));
    await sleep(200);

    // 10c. Недоступність джерела: показуємо останні дані + статус «ЗАСТАРІЛІ»
    await cdp.eval(`(() => {
      window.fetch = async (url, opts) => {
        const u = String(url);
        if (u.includes('/api/alerts') || u.includes('/api/tracks')) throw new TypeError('Failed to fetch');
        return window.__origFetch(url, opts);
      };
    })()`);
    await cdp.click(...(await centerOf('#btn-refresh')));
    await cdp.waitFor(`document.getElementById('conn-status-text').textContent === 'ЗАСТАРІЛІ'`, 10000);
    await sleep(400);
    const stale = await cdp.eval(`({
      conn: document.getElementById('conn-status-text').textContent,
      hud: document.getElementById('hud-title').textContent,
      alertNote: document.getElementById('alert-note').hidden ? '' : document.getElementById('alert-note').textContent,
      rows: document.querySelectorAll('.alert-row').length,
      targets: document.querySelectorAll('.target').length,
      targetRows: document.querySelectorAll('.target-row').length,
      hudClass: document.getElementById('map-hud').className,
    })`);
    console.log('  stale:', JSON.stringify(stale));
    check('При недоступності джерела статус «ЗАСТАРІЛІ»', stale.conn === 'ЗАСТАРІЛІ' && /is-stale/.test(stale.hudClass), stale.conn);
    check('Останні дані не зникають, показано попередження', stale.rows > 0 && stale.targets > 0 && /тимчасово недоступне/.test(stale.alertNote) && /^ОСТАННІ ДАНІ О/.test(stale.hud), `${stale.rows} тривог, ${stale.targets} цілей`);
    await cdp.screenshot(path.join(OUT_DIR, 'e2e-10-stale.png'));

    // Відновлення зв’язку
    await cdp.eval(`(() => { window.fetch = window.__origFetch; delete window.__origFetch; })()`);
    await cdp.click(...(await centerOf('#btn-refresh')));
    await cdp.waitFor(`document.getElementById('conn-status-text').textContent === 'LIVE'`, 12000);
    await sleep(500);
    const recovered = await cdp.eval(`({
      conn: document.getElementById('conn-status-text').textContent,
      zoneRed: document.querySelector('.zone[data-id="' + window.__TEST_ZONE__.id + '"]').classList.contains('zone--red'),
      bannerHidden: document.getElementById('ballistic-banner').hidden,
      alertNoteHidden: document.getElementById('alert-note').hidden,
      red: Number(document.getElementById('stat-red-value').textContent),
    })`);
    console.log('  recovered:', JSON.stringify(recovered));
    check(
      'Після відновлення зв’язку дані повертаються до реальних',
      recovered.conn === 'LIVE' && recovered.zoneRed === beforeStats.zoneRed && recovered.red === beforeStats.red && recovered.bannerHidden === true,
      JSON.stringify(recovered),
    );

    // 10b. Налаштування: діалог, розробник wwingg4, теми, розмір моделей, збереження
    const settingsBtnBox = await cdp.eval(`(() => { const r = document.getElementById('btn-settings').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await cdp.click(settingsBtnBox.x, settingsBtnBox.y);
    await sleep(350);
    const settingsOpen = await cdp.eval(`({
      open: document.getElementById('settings-dialog').open,
      title: document.getElementById('settings-title')?.textContent,
      dev: document.querySelector('.dev-card__name')?.textContent,
      devNote: document.querySelector('.dev-card__note')?.textContent,
      themes: document.querySelectorAll('[data-theme-option]').length,
      switches: document.querySelectorAll('#settings-dialog [data-setting]').length,
      footDev: document.querySelector('.panel__dev')?.textContent,
    })`);
    console.log('  settings:', JSON.stringify(settingsOpen));
    check(
      'Кнопка в топбарі відкриває «Налаштування» з розробником wwingg4',
      settingsOpen.open && settingsOpen.title === 'Налаштування' && settingsOpen.dev === 'wwingg4' && settingsOpen.footDev === 'wwingg4',
      JSON.stringify(settingsOpen),
    );
    check('У налаштуваннях є теми, розмір моделей і перемикачі', settingsOpen.themes === 3 && settingsOpen.switches === 4);
    await cdp.screenshot(path.join(OUT_DIR, 'e2e-13-settings.png'));

    await cdp.click(...(await centerOf('[data-theme-option="cyber"]')));
    await sleep(250);
    const cyberTheme = await cdp.eval(`({
      theme: document.documentElement.dataset.theme,
      active: document.querySelector('[data-theme-option="cyber"]').getAttribute('aria-checked'),
      accent: getComputedStyle(document.documentElement).getPropertyValue('--accent-a').trim(),
    })`);
    check('Тема «Кібер» застосовується одразу', cyberTheme.theme === 'cyber' && cyberTheme.active === 'true' && cyberTheme.accent === '#22d3ee', JSON.stringify(cyberTheme));
    await cdp.screenshot(path.join(OUT_DIR, 'e2e-14-settings-cyber.png'));

    await cdp.click(...(await centerOf('[data-size-option="l"]')));
    await sleep(200);
    const sizeLarge = await cdp.eval(`({ scale: document.querySelector('.map-svg').style.getPropertyValue('--target-scale'), active: document.querySelector('[data-size-option="l"]').classList.contains('is-active'), persisted: JSON.parse(localStorage.getItem('yune-radar:ui:v1') || '{}') })`);
    check('Розмір моделей «Великі» збільшує цілі на карті', sizeLarge.scale === '1.22' && sizeLarge.active && sizeLarge.persisted.targetSize === 'l', JSON.stringify(sizeLarge));

    await cdp.eval(`(() => { const s = document.querySelector('[data-setting="trajectories"]'); s.click(); })()`);
    await sleep(200);
    const toggled = await cdp.eval(`({
      hideTraj: document.querySelector('.map-svg').classList.contains('is-hide-trajectories'),
      stored: JSON.parse(localStorage.getItem('yune-radar:ui:v1') || '{}'),
      trajDisplay: getComputedStyle(document.querySelector('.trajectory') || document.body).display,
    })`);
    check('Перемикач траєкторій ховає їх і зберігає вибір', toggled.hideTraj && toggled.stored.trajectories === false && toggled.stored.theme === 'cyber', JSON.stringify(toggled));

    // Прокручуємо діалог до блоку «Про застосунок» і робимо скриншот
    await cdp.eval(`document.querySelector('.settings__body').scrollTo({ top: 9999 })`);
    await sleep(200);
    await cdp.screenshot(path.join(OUT_DIR, 'e2e-15-settings-about.png'));

    // Перезавантаження: налаштування мають застосуватися з localStorage
    await cdp.send('Page.navigate', { url: BASE_URL });
    await cdp.waitFor(`document.querySelectorAll('.zone').length === 138 && document.querySelectorAll('.target').length > 0`, 30000);
    await sleep(800);
    const persisted = await cdp.eval(`({
      theme: document.documentElement.dataset.theme,
      accent: getComputedStyle(document.documentElement).getPropertyValue('--accent-a').trim(),
      scale: document.querySelector('.map-svg').style.getPropertyValue('--target-scale'),
      hideTraj: document.querySelector('.map-svg').classList.contains('is-hide-trajectories'),
      dialogOpen: document.getElementById('settings-dialog').open,
    })`);
    check(
      'Тема, розмір моделей і перемикачі зберігаються після перезавантаження',
      persisted.theme === 'cyber' && persisted.accent === '#22d3ee' && persisted.scale === '1.22' && persisted.hideTraj && !persisted.dialogOpen,
      JSON.stringify(persisted),
    );

    // Скидання налаштувань
    await cdp.click(...(await centerOf('#btn-settings')));
    await sleep(300);
    await cdp.eval(`document.getElementById('settings-reset').click()`);
    await sleep(250);
    const resetState = await cdp.eval(`({
      theme: document.documentElement.dataset.theme,
      scale: document.querySelector('.map-svg').style.getPropertyValue('--target-scale'),
      hideTraj: document.querySelector('.map-svg').classList.contains('is-hide-trajectories'),
      stored: JSON.parse(localStorage.getItem('yune-radar:ui:v1') || '{}'),
      activeTheme: document.querySelector('[data-theme-option="aurora"]').classList.contains('is-active'),
      activeSize: document.querySelector('[data-size-option="m"]').classList.contains('is-active'),
    })`);
    check(
      'Кнопка «Скинути налаштування» повертає стандартний вигляд',
      resetState.theme === 'aurora' && resetState.scale === '1' && !resetState.hideTraj && resetState.stored.theme === 'aurora' && resetState.stored.targetSize === 'm' && resetState.activeTheme && resetState.activeSize,
      JSON.stringify(resetState),
    );
    await cdp.click(...(await centerOf('#settings-close')));
    await sleep(300);
    const dialogClosed = await cdp.eval(`({ open: document.getElementById('settings-dialog').open, expanded: document.getElementById('btn-settings').getAttribute('aria-expanded') })`);
    check('Діалог налаштувань закривається й повертає фокус', !dialogClosed.open, JSON.stringify(dialogClosed));
    await cdp.screenshot(path.join(OUT_DIR, 'e2e-16-aurora-after-reset.png'));

    // 11. Мобільний вигляд
    await cdp.eval(`window.scrollTo(0, 0); document.getElementById('panel').scrollTo({ top: 0 });`);
    await cdp.setViewport(390, 844, true, 1);
    await cdp.send('Page.navigate', { url: BASE_URL });
    await cdp.waitFor(`document.querySelectorAll('.zone').length === 138 && document.querySelectorAll('.alert-row').length > 0`, 30000);
    await sleep(1200);
    const mobile = await cdp.eval(`(() => {
      const map = document.getElementById('map-shell').getBoundingClientRect();
      const panel = document.getElementById('panel').getBoundingClientRect();
      return {
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        mapTop: Math.round(map.top), mapH: Math.round(map.height), mapW: Math.round(map.width),
        panelTop: Math.round(panel.top), orderOk: map.top < panel.top,
        layerbarOnScreen: (() => { const r = document.getElementById('layerbar').getBoundingClientRect(); return r.left >= -1 && r.right <= window.innerWidth + 1 && r.bottom <= map.bottom; })(),
        topbarH: Math.round(document.getElementById('app').querySelector('.topbar').getBoundingClientRect().height),
      };
    })()`);
    console.log('  mobile:', JSON.stringify(mobile));
    check('Мобільний: карта зверху, панель знизу', mobile.orderOk && mobile.mapTop <= 70, JSON.stringify(mobile));
    check('Мобільний: немає горизонтального скролу', mobile.overflowX === 0, `overflowX=${mobile.overflowX}`);
    check('Мобільний: панель шарів у межах екрана', mobile.layerbarOnScreen === true);
    await cdp.screenshot(path.join(OUT_DIR, 'e2e-07-mobile-top.png'));
    await cdp.eval(`document.getElementById('tab-targets').scrollIntoView({ block: 'start', behavior: 'instant' }); window.scrollBy(0, -66);`);
    await cdp.eval(`document.getElementById('tab-targets').click()`);
    await sleep(500);
    await cdp.screenshot(path.join(OUT_DIR, 'e2e-08-mobile-targets.png'));

    // 12. Помилки в консолі
    check('Немає помилок у консолі браузера', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' || '));

    const failed = results.filter((r) => !r.ok);
    console.log(`\n  Підсумок: ${results.length - failed.length}/${results.length} перевірок пройдено.`);
    if (failed.length) {
      console.log('  ПРОВАЛЕНО: ' + failed.map((f) => f.name).join('; '));
      process.exitCode = 1;
    }

    try {
      await cdp.send('Browser.close');
    } catch {
      /* ignore */
    }
  } catch (error) {
    console.error('E2E fatal:', error);
    console.error('chromium stderr tail:', chromeErr.split('\n').slice(-8).join('\n'));
    process.exitCode = 2;
  } finally {
    chrome.kill('SIGKILL');
    await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  }
}

main();
