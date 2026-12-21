# Как открыть YUNE RADAR для iPhone (и всех) по обычной ссылке

## Почему ссылка на catbox показала исходный код

Catbox отдаёт `.html` как `text/plain` (защита от фишинга) — поэтому браузер показывает текст файла, а не сайт. Плюс автономный HTML не умеет брать живые данные с чужого домена: API RadarUA не отдаёт CORS-заголовки, поэтому нужен свой сервер-прокси `server.js`.

Правильное решение — **выложить проект целиком (фронтенд + `server.js`) на публичный HTTPS-хостинг**. Тогда iPhone открывает обычную ссылку в Safari: карта, тривоги, цели и звук работают без установки чего-либо. Этот же адрес увидят Android, компьютер и Google.

---

## Вариант 1 — Render.com (бесплатно, проще всего)

Нужен аккаунт GitHub и аккаунт Render (оба бесплатные).

1. **Залей проект на GitHub.** В Termux:

   ```bash
   cd ~/yune-radar
   git init
   git add .
   git commit -m "YUNE RADAR"
   git branch -M main
   ```

   Создай на GitHub пустой репозиторий `yune-radar` (можно приватный) и выполни:

   ```bash
   git remote add origin https://github.com/ТВОЙ_ЛОГИН/yune-radar.git
   git push -u origin main
   ```

   При push Git попросит логин и **Personal Access Token** (Settings → Developer settings → Personal access tokens → Fine-grained tokens, доступ к репозиторию `yune-radar`). Пароль от аккаунта не подойдёт.

2. **Создай сервис на Render:** [dashboard.render.com](https://dashboard.render.com) → **New** → **Blueprint** → выбери репозиторий `yune-radar`. Render сам прочитает `render.yaml` и создаст Web Service:
   - Build: `npm ci --include=dev && npm run build`
   - Start: `npm start`
   - Plan: Free
   - Node: 22

   Если Blueprint не сработал, создай вручную **New → Web Service**, те же команды и план Free.

3. Через 2–3 минуты Render даст HTTPS-адрес вида
   `https://yune-radar-xxxx.onrender.com`. Проверь:
   - `https://yune-radar-xxxx.onrender.com/api/health` — должно быть `{"ok":true,...}`;
   - `https://yune-radar-xxxx.onrender.com/` — открывается карта с живыми данными.

4. (Необязательно) В Render → Environment добавь `PUBLIC_URL=https://yune-radar-xxxx.onrender.com` — тогда canonical/OG/sitemap/JSON-LD будут всегда с правильным доменом.

> **Особенность бесплатного тарифа Render:** сервис засыпает после ~15 минут без посетителей, и первое открытие после сна занимает 30–60 секунд. Дальше работает быстро. Если нужен всегда «тёплый» сервер — платный план Render, Fly.io/Railway или свой VPS (вариант 2). Для проверки и обычного использования бесплатного хватает.

---

## Вариант 2 — свой VPS / любой Docker-хостинг

В проекте есть `Dockerfile`:

```bash
docker build -t yune-radar .
docker run -d --name yune-radar --restart unless-stopped -p 8787:8787 yune-radar
```

Сверху — HTTPS-прокси (пример для Caddy):

```
radar.example.com {
    reverse_proxy 127.0.0.1:8787
}
```

Без Docker: Node.js 20+, `npm ci && npm run build`, затем `PORT=8787 PUBLIC_URL=https://radar.example.com npm start` под systemd/pm2 + nginx/Caddy с TLS.

---

## Как добавить на iPhone как приложение

1. Открой сайт в **Safari**.
2. Поделиться → **«На экран „Домой“»**.
3. Запустится с иконкой YUNE RADAR на весь экран, без адресной строки (уже добавлены `apple-touch-icon`, `apple-mobile-web-app-*` и отступы под вырез/статус-бар).
4. Кнопка звука включает сирену; системные уведомления на iPhone работают в Safari ограниченно (в основном для PWA, добавленного на экран «Домой», и требуют разрешения).

---

## Быстрая проверка на iPhone прямо сейчас (без хостинга)

Пока хостинг не настроен, можно показать сайт с этого телефона через временный HTTPS-туннель:

```bash
ssh -o StrictHostKeyChecking=no -R 80:127.0.0.1:8787 nokey@localhost.run
```

В выводе будет ссылка `https://….lhr.life` — открывай с iPhone. Работает, пока запущен `node server.js` и жива SSH-сессия; адрес каждый раз новый. Для постоянной работы лучше Render/VPS.

---

## Что НЕ подойдёт для «живого» сайта

- **Catbox, GitHub Pages, обычный статический хостинг** — отдают только файлы. Автономный HTML откроется, но живые тривоги/цели не загрузятся: браузер не может напрямую обратиться к `radarua.com` из-за отсутствия CORS, а прокси `server.js` там нет.
- Если очень нужно разделить: фронтенд на GitHub Pages + бэкенд `server.js` на Render, тогда в автономном HTML укажи `?api=https://твой-бэкенд.onrender.com`. Но проще держать всё вместе на Render.
