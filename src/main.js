import './styles/fonts.css';
import './styles/base.css';
import './styles/map.css';
import { startApp } from './ui/app.js';

function showFatalError(error) {
  const loader = document.getElementById('map-loading');
  if (!loader) return;
  loader.hidden = false;
  loader.textContent = '';
  const box = document.createElement('div');
  box.className = 'map-loading__box';
  const title = document.createElement('strong');
  title.style.color = '#eef2fb';
  title.style.fontSize = '14px';
  title.textContent = 'Помилка запуску YUNE RADAR';
  const text = document.createElement('span');
  text.textContent = String(error?.message || error || 'Невідома помилка');
  const retry = document.createElement('button');
  retry.className = 'btn';
  retry.type = 'button';
  retry.textContent = 'Перезавантажити';
  retry.addEventListener('click', () => window.location.reload());
  box.append(title, text, retry);
  loader.append(box);
}

startApp().catch((error) => {
  console.error('[YUNE RADAR] Помилка запуску:', error);
  showFatalError(error);
});
