import '../styles/glass.css';
import { setupArchive } from './archive.js';
import { escapeHtml as esc } from '../lib/format.js';

const $ = (id) => document.getElementById(id);
const norm = (s) => s.toLowerCase().replace(/[’'ʼ\s.-]/g, '');
const read = (k) => {
  try {
    return JSON.parse(localStorage.getItem('yr2:' + k));
  } catch {
    return null;
  }
};
const save = (k, v) => {
  try {
    localStorage.setItem('yr2:' + k, JSON.stringify(v));
  } catch {}
};
let promptEvent;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  promptEvent = e;
});

export function setupGlass(state, journal, clearSelection) {
  const map = state.map,
    app = $('app'),
    shell = $('map-shell');
  const defaults = {
    skin: 'Glass',
    art: 'classic',
    clarity: 44,
    frost: 18,
    power: 'auto',
    water: true,
    rememberView: true,
  };
  let prefs = { ...defaults, ...read('glass') };
  const image = document.querySelector('.hero__img'),
    original = image.src;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let slow = false;
  function effects() {
    const eco =
      prefs.power === 'eco' ||
      (prefs.power === 'auto' &&
        (slow ||
          reduced.matches ||
          navigator.connection?.saveData ||
          navigator.deviceMemory <= 2 ||
          navigator.hardwareConcurrency <= 2));
    app.dataset.eco = String(!!eco);
    map.setMotion(!eco && app.dataset.motion !== 'off');
  }
  function style() {
    for (const k of Object.keys(defaults)) {
      const el = $(k);
      el[el.type === 'checkbox' ? 'checked' : 'value'] = prefs[k];
    }
    app.dataset.skin = prefs.skin;
    app.dataset.art = prefs.art;
    app.dataset.water = prefs.water;
    app.style.setProperty('--yr-alpha', 1 - prefs.clarity / 100);
    app.style.setProperty('--yr-blur', prefs.frost + 'px');
    const src = prefs.art === 'portrait' ? document.querySelector('.brand__avatar img').src : original;
    if (image.src !== src) image.src = src;
    effects();
  }
  for (const k of Object.keys(defaults))
    $(k).oninput = (e) => {
      const el = e.target;
      prefs[k] = el.type === 'checkbox' ? el.checked : el.value;
      if (!prefs.rememberView) save('view', null);
      else if (k === 'rememberView') view();
      style();
      save('glass', prefs);
    };
  $('settings-reset').addEventListener('click', () => {
    prefs = { ...defaults };
    save('glass', prefs);
    save('view', null);
    style();
    map.resetView();
  });
  reduced.addEventListener?.('change', effects);
  style();
  $('installYune').onclick = async () => {
    if (promptEvent) {
      const event = promptEvent;
      promptEvent = null;
      await event.prompt();
    } else $('installHelp').hidden = !$('installHelp').hidden;
  };
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone)
    $('installYune').hidden = true;

  function toggle(id, cls, a, b) {
    $(id).onclick = () => {
      const on = app.classList.toggle(cls);
      $(id).title = on ? b : a;
      $(id).setAttribute('aria-label', $(id).title);
      $(id).setAttribute('aria-pressed', on);
      if (id === 'focusMap') window.scrollTo(0, 0);
    };
  }
  toggle('collapse', 'fold', 'Згорнути панель', 'Розгорнути панель');
  toggle('focusMap', 'clean', 'Чиста карта', 'Повернути панелі');
  window.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape' && app.classList.contains('clean')) $('focusMap').click();
    if (e.key === '/' && !e.target.matches('input,textarea,select')) {
      e.preventDefault();
      $('findPlace').click();
    }
  });
  for (const box of shell.querySelectorAll('.yr-box')) {
    box.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) box.close();
    });
  }
  let open;
  function archive(name) {
    open ??= setupArchive(state, journal);
    open(name);
  }
  $('openArchive').onclick = () => archive(state.normalizer.zoneById.get(state.selectedZoneId)?.oblast);

  const marker = document.createElement('div');
  marker.className = 'yr-pin';
  marker.hidden = true;
  shell.append(marker);
  let place;
  function removePin() {
    place = null;
    marker.hidden = true;
  }
  $('btn-home').addEventListener('click', removePin);
  $('map-canvas').addEventListener('click', removePin);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Home') removePin();
  });
  const finder = $('finder'),
    input = $('placeQuery'),
    list = $('placeResults');
  const saved = read('fav');
  const fav = new Set(Array.isArray(saved) ? saved.filter((n) => journal.names.includes(n)) : []);
  let hits = [];
  function search() {
    const q = norm(input.value);
    hits = [];
    const data = map.settlements;
    const areas = journal.names
      .filter((n) => norm(n).includes(q))
      .sort((a, b) => Number(fav.has(b)) - Number(fav.has(a)));
    let html = areas.length ? '<small>ОБЛАСТІ ТА МІСТА · ★ ОБРАНІ</small>' : '';
    for (const n of areas) {
      const id = journal.names.indexOf(n);
      html += `<div class="yr-row"><button data-fav="${id}" aria-label="Обране · ${esc(n)}" aria-pressed="${fav.has(n)}">${fav.has(n) ? '★' : '☆'}</button><button data-region="${id}">${esc(n)}</button><button data-info="${id}">Історія</button></div>`;
    }
    if (q) {
      if (!data) html += '<p>Довідник ще недоступний. Спробуйте пізніше.</p>';
      else {
        const exact = [],
          prefix = [],
          rest = [];
        for (const r of data.items) {
          const name = norm(r[0]);
          if (name === q) exact.push(r);
          else if (name.startsWith(q)) prefix.push(r);
          else if (name.includes(q)) rest.push(r);
        }
        const results = exact.concat(prefix, rest);
        hits = results.slice(0, Math.max(60, exact.length));
        if (hits.length)
          html += '<small>НАСЕЛЕНІ ПУНКТИ · ' + hits.length + ' З ' + results.length + '</small>';
        hits.forEach(([name, , , pop, type, area, district], i) => {
          const detail = [data.districts[district], data.oblasts[area]].filter(Boolean).join(' · ');
          html += `<button class="yr-hit" data-hit="${i}">${esc(data.kinds[type] || '')} <b>${esc(name)}</b><span>${esc(detail)}</span></button>`;
        });
      }
    }
    list.innerHTML = html || '<p>Збігів немає. Перевірте назву.</p>';
  }
  $('findPlace').onclick = () => {
    input.value = '';
    search();
    finder.showModal();
    finder.scrollTop = 0;
    input.focus();
  };
  input.oninput = search;
  shell.addEventListener('yr-places', () => {
    if (finder.open) search();
  });
  input.onkeydown = (e) => {
    if (e.key === 'Enter') (list.querySelector('[data-hit]') || list.querySelector('[data-region]'))?.click();
  };
  list.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const { fav: id, region, hit, info } = b.dataset;
    if (id !== undefined) {
      const n = journal.names[id];
      fav.has(n) ? fav.delete(n) : fav.add(n);
      save('fav', [...fav]);
      search();
      return;
    }
    finder.close();
    if (info !== undefined) return archive(journal.names[info]);
    removePin();
    clearSelection();
    if (hit !== undefined) {
      const [, lat, lon] = hits[hit];
      place = [lon, lat];
      marker.textContent = hits[hit][0];
      map.focusPlace(lon, lat);
    } else {
      const ids = state.zonesFeatures
        .filter((f) => f.properties.oblast === journal.names[region])
        .map((f) => f.properties.id);
      map.setSelectedZones(ids);
      map.focusZones(ids);
    }
  };

  function view() {
    const { width, height, transform: t, projection } = map;
    const [lon, lat] = projection.invert(t.invert([width / 2, height / 2]));
    if (place) {
      const [x, y] = t.apply(projection(place));
      marker.hidden = x < 0 || x > width || y < 40 || y > height;
      marker.style.left = x + 'px';
      marker.style.top = y + 'px';
    }
    const kmPerPx = (6371 * Math.cos((lat * Math.PI) / 180)) / projection.scale() / t.k;
    const km = [500, 200, 100, 50, 20, 10, 5, 2, 1].find((v) => v / kmPerPx <= 80) || 1;
    $('ruler').style.width = km / kmPerPx + 'px';
    $('ruler').textContent = km + ' км';
    if (prefs.rememberView) save('view', [lon, lat, t.k]);
  }
  const stored = read('view');
  map.handlers.onZoomEnd = view;
  if (
    prefs.rememberView &&
    Array.isArray(stored) &&
    stored.length === 3 &&
    stored.every(Number.isFinite) &&
    stored[2] > 1 &&
    stored[2] <= 10
  )
    map.focusPlace(...stored, 0);
  view();
  // Only sample frames during gestures. Drop costly decoration on sustained slow frames.
  const start = map.handlers.onZoomStart;
  let sampling = false;
  map.handlers.onZoomStart = () => {
    start?.();
    if (sampling || prefs.power !== 'auto' || app.dataset.eco === 'true') return;
    sampling = true;
    let frames = 0,
      begin;
    function check(t) {
      if (!shell.classList.contains('is-moving') || document.hidden) {
        sampling = false;
        return;
      }
      begin ??= t;
      if (++frames === 14) {
        sampling = false;
        if (t - begin > 405) {
          slow = true;
          effects();
        }
      } else requestAnimationFrame(check);
    }
    requestAnimationFrame(check);
  };
}
