import { geoPath, geoMercator } from 'd3-geo';
import { daysAt, summarize } from '../core/journal.js';
import { formatKyivShort, escapeHtml } from '../lib/format.js';

const $ = (id) => document.getElementById(id);
const label = (name) => name.replace(' область', '').replace('Автономна Республіка', 'АР');
const date = (d) => d.slice(8) + '.' + d.slice(5, 7);
const duration = (n) => (n < 60 ? n + ' хв' : Math.floor(n / 60) + ' год ' + (n % 60) + ' хв');

export function setupArchive(state, journal) {
  const box = $('archive'),
    names = journal.names;
  const opts = names.map((n, i) => `<option value="${i}">${escapeHtml(label(n))}</option>`).join('');
  box.innerHTML = `<header><div><small>YUNE  /  АРХІВ</small><h2 id="archiveTitle">Історія тривог</h2></div><button data-close aria-label="Закрити архів">×</button></header>
    <div class="yr-switch"><button data-period="1">24 години</button><button data-period="7">7 днів</button><button data-period="30">30 днів</button></div>
    <div class="yr-map"><svg id="pastMap" viewBox="0 0 650 430" role="img" aria-label="Архів станів за областями"></svg>
    <strong id="pastTime"></strong></div>
    <input id="scrub" type="range" aria-label="Час у межах останньої доби">
    <p id="pastKey"></p>
    <div class="yr-pair">${[0, 1].map((i) => `<div><select id="area${i}" aria-label="Область ${i + 1}">${opts}</select><div id="stats${i}"></div></div>`).join('')}</div>
    <p id="coverage"></p>
    <small>КАЛЕНДАР · ПЕРША ОБЛАСТЬ</small><div id="calendar"></div><p id="dayInfo"></p>
    <p id="archiveNote">Локальні спостереження за київським часом. Одна вибірка на хвилину, поки сайт отримує свіжі дані. Рівень області відповідає найвищому рівню серед її районів. Початки й відбої враховано лише між сусідніми хвилинами. Пропуски не означають відбій.</p>`;
  const features = state.zonesFeatures;
  const path = geoPath(
    geoMercator().fitExtent(
      [
        [10, 12],
        [640, 418],
      ],
      { type: 'FeatureCollection', features },
    ),
  );
  const shapes = names.map((name, i) => {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute(
      'd',
      features
        .filter((f) => f.properties.oblast === name)
        .map((f) => path(f))
        .join(''),
    );
    const title = document.createElementNS(p.namespaceURI, 'title');
    title.textContent = name;
    p.append(title);
    p.onclick = () => {
      $('area0').value = i;
      render();
    };
    $('pastMap').append(p);
    return p;
  });
  $('area0').value = names.indexOf('м. Київ');
  $('area1').value = names.indexOf('Київська область');
  let days,
    all,
    period = 1,
    now,
    rows;
  const slider = $('scrub');
  const heat = (p) => (p === null ? '#292a30' : `hsl(${215 - p * 2.15} 71% ${25 + p * 0.41}%)`);
  function paint() {
    const m = +slider.value;
    const sample = rows.find((r) => m >= r[0] && m <= r[1]);
    const t = m * 60000;
    slider.setAttribute('aria-valuetext', formatKyivShort(t) + (sample ? '' : ' · Немає даних'));
    $('pastTime').textContent =
      period === 1 ? formatKyivShort(t) + (sample ? '' : ' · Немає даних') : 'Частка часу з тривогою';
    shapes.forEach((p, i) => {
      const pct = period === 1 ? null : summarize(rows, i).pct;
      p.setAttribute(
        'fill',
        period === 1 ? (sample ? ['#454954', '#eeba52', '#ef5364'][sample[2][i]] : '#292a30') : heat(pct),
      );
      p.classList.toggle('chosen', i === +$('area0').value);
    });
  }
  function render() {
    rows =
      period === 1
        ? all
            .flat()
            .filter((r) => r[1] > now - 1440)
            .map(([a, b, c]) => [Math.max(a, now - 1439), b, c])
        : all.slice(-period).flat();
    slider.hidden = period !== 1;
    box
      .querySelectorAll('[data-period]')
      .forEach((b) => b.setAttribute('aria-pressed', +b.dataset.period === period));
    $('pastKey').textContent =
      period === 1
        ? 'Червоний — тривога · жовтий — попередження · сірий — без тривоги за наявності даних'
        : 'Синій 0% → червоний 100% спостережених хвилин із тривогою · сірий — немає даних';
    for (const n of [0, 1]) {
      const i = +$('area' + n).value,
        s = summarize(rows, i);
      $('stats' + n).innerHTML = s.total
        ? `<b>${duration(s.red)}</b> · ${s.pct}%<br>Зафіксовано початків · ${s.starts}<br>Останній відбій · ${s.end ? formatKyivShort(s.end) : '—'}`
        : 'Немає спостережень';
      $('coverage').textContent = journal.unavailable
        ? 'Локальне сховище недоступне або заповнене.'
        : 'Час спостереження за період · ' + duration(s.total);
    }
    const cal = $('calendar');
    cal.replaceChildren();
    days.forEach((day, j) => {
      const s = summarize(all[j], +$('area0').value);
      const b = document.createElement('button');
      b.textContent = day.slice(8);
      b.style.background = heat(s.pct);
      b.title = date(day) + ' · ' + (s.total ? duration(s.red) + ' з ' + duration(s.total) : 'немає даних');
      b.setAttribute('aria-label', b.title);
      b.onclick = () => {
        $('dayInfo').textContent = b.title;
      };
      cal.append(b);
    });
    $('dayInfo').textContent = date(days[0]) + ' — ' + date(days[29]) + ' · Оберіть день для деталей';
    paint();
  }
  slider.oninput = paint;
  box.querySelectorAll('select').forEach((s) => (s.onchange = render));
  box.querySelectorAll('[data-period]').forEach(
    (b) =>
      (b.onclick = () => {
        period = +b.dataset.period;
        render();
      }),
  );
  return (name) => {
    if (names.includes(name)) {
      $('area0').value = names.indexOf(name);
      if ($('area1').value === $('area0').value)
        $('area1').value = names.indexOf(name === 'м. Київ' ? 'Київська область' : 'м. Київ');
    }
    now = Math.floor(Date.now() / 60000);
    days = daysAt(Date.now());
    all = days.map(journal.read);
    slider.min = now - 1439;
    slider.max = now;
    slider.value = Math.max(now - 1439, all.flat().at(-1)?.[1] ?? now);
    render();
    box.showModal();
    box.scrollTop = 0;
  };
}
