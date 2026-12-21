#!/usr/bin/env node
/**
 * YUNE RADAR — власний сервер без залежностей.
 *
 * Що робить:
 *  - віддає зібраний фронтенд із dist/ (gzip, кеш-заголовки, SPA-fallback);
 *  - проксіює публічні API RadarUA (/api/alerts, /api/tracks, /api/ballistic)
 *    з коротким TTL-кешем, об'єднанням одночасних запитів і віддачею останніх
 *    відомих даних, якщо джерело тимчасово недоступне.
 *
 * Запуск:  PORT=8787 node server.js   (або npm start)
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');
const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '0.0.0.0';
const UPSTREAM_ORIGIN = (process.env.UPSTREAM_ORIGIN || 'https://radarua.com').replace(/\/+$/, '');
const UPSTREAM_TIMEOUT_MS = Number(process.env.UPSTREAM_TIMEOUT_MS) || 7000;
/** Публічна адреса сайту для canonical/OG/sitemap (напр. https://yune-radar.example). */
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');

/** Дозволені для проксі ендпоінти та їхній TTL (мс). */
const API_ROUTES = {
  '/api/alerts': { upstream: '/api/alerts', ttlMs: 6000 },
  '/api/tracks': { upstream: '/api/tracks', ttlMs: 3000 },
  '/api/ballistic': { upstream: '/api/ballistic', ttlMs: 15000 },
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

const COMPRESSIBLE = new Set([
  '.html', '.js', '.mjs', '.css', '.json', '.geojson', '.webmanifest', '.svg', '.txt', '.xml',
]);

// ────────────────────────────── API-проксі ──────────────────────────────

/** @type {Map<string, { body: string, status: number, fetchedAt: number, upstreamMs: number }>} */
const apiCache = new Map();
/** @type {Map<string, Promise<{ ok: boolean, entry?: object, error?: string }>>} */
const apiInflight = new Map();

function freshBody(entry) {
  return JSON.stringify({
    ...entry.payload,
    _proxy: {
      fetchedAt: entry.fetchedAt,
      upstreamMs: entry.upstreamMs,
      stale: false,
      error: null,
    },
  });
}

function staleBody(entry, error) {
  const base = entry.payload && typeof entry.payload === 'object' && !Array.isArray(entry.payload) ? entry.payload : { data: entry.payload };
  return JSON.stringify({
    ...base,
    _proxy: {
      fetchedAt: entry.fetchedAt,
      upstreamMs: entry.upstreamMs,
      stale: true,
      error: String(error || 'Джерело тимчасово недоступне'),
    },
  });
}

function errorBody(message) {
  return JSON.stringify({
    error: message,
    _proxy: { fetchedAt: null, stale: true, error: message },
  });
}

async function fetchUpstream(routePath) {
  const url = `${UPSTREAM_ORIGIN}${routePath}`;
  const startedAt = Date.now();
  const response = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'YuneRadar/1.0 (+self-hosted)',
      'Accept-Encoding': 'gzip, br, identity',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Джерело повернуло HTTP ${response.status}`);
  }
  const text = await response.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error('Джерело повернуло не JSON');
  }
  return { payload, upstreamMs: Date.now() - startedAt };
}

/** Повертає актуальний запис кешу для маршруту, оновлюючи його за потреби. */
async function getApiPayload(routeKey) {
  const route = API_ROUTES[routeKey];
  const now = Date.now();
  const cached = apiCache.get(routeKey);

  if (cached && now - cached.fetchedAt < route.ttlMs) {
    return { kind: 'fresh-cache', entry: cached };
  }

  let pending = apiInflight.get(routeKey);
  if (!pending) {
    pending = (async () => {
      try {
        const { payload, upstreamMs } = await fetchUpstream(route.upstream);
        const entry = { payload, fetchedAt: Date.now(), upstreamMs };
        apiCache.set(routeKey, entry);
        return { ok: true, entry };
      } catch (error) {
        const message = error?.name === 'TimeoutError' ? 'Джерело не відповідає (тайм-аут)' : error?.message || 'Помилка з’єднання';
        return { ok: false, error: message };
      } finally {
        apiInflight.delete(routeKey);
      }
    })();
    apiInflight.set(routeKey, pending);
  }

  const outcome = await pending;
  if (!outcome.ok) {
    // Помилка: віддаємо останні відомі дані (навіть застарілі) або 503.
    if (cached) return { kind: 'stale', entry: cached, error: outcome.error };
    return { kind: 'failed', error: outcome.error };
  }
  return { kind: 'fresh-fetch', entry: outcome.entry };
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

async function handleApi(req, res, routeKey) {
  const result = await getApiPayload(routeKey);
  const now = Date.now();

  if (result.kind === 'failed') {
    send(res, 503, errorBody(result.error), { 'X-Yune-Cache': 'MISS', 'Retry-After': '4' });
    return;
  }

  const { entry } = result;
  const ageMs = Math.max(0, now - entry.fetchedAt);
  const commonHeaders = {
    'X-Yune-Cache': result.kind === 'stale' ? 'STALE' : 'HIT',
    'X-Yune-Age': String(ageMs),
    'X-Yune-Fetched-At': String(entry.fetchedAt),
  };

  if (result.kind === 'stale') {
    send(res, 200, staleBody(entry, result.error), commonHeaders);
    return;
  }
  send(res, 200, freshBody(entry), commonHeaders);
}

// ────────────────────────────── Статика ──────────────────────────────

/** Кеш gzip-версій статичних файлів: шлях → { gz, mtimeMs, size } */
const gzipCache = new Map();

function resolveStaticPath(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const relative = decoded.replace(/^\/+/, '');
  const resolved = path.resolve(DIST_DIR, relative);
  if (resolved !== DIST_DIR && !resolved.startsWith(DIST_DIR + path.sep)) return null;
  return resolved;
}

async function statFile(filePath) {
  try {
    const stat = await fsp.stat(filePath);
    return stat.isFile() ? stat : null;
  } catch {
    return null;
  }
}

function requestOrigin(req) {
  if (PUBLIC_URL) return PUBLIC_URL;
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`).split(',')[0].trim();
  const safeHost = /^[a-z0-9.\-:[\]]+$/i.test(hostHeader) ? hostHeader : `localhost:${PORT}`;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return `${proto === 'https' ? 'https' : 'http'}://${safeHost}`;
}

function escapeAttr(value) {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Додає canonical, Open Graph, Twitter Card та JSON-LD з актуальною публічною адресою. */
function renderSeoHtml(html, req) {
  const origin = requestOrigin(req);
  const url = `${origin}/`;
  const image = `${origin}/img/og-cover.png`;
  const title = 'YUNE RADAR — Повітряні тривоги України онлайн';
  const description =
    'YUNE RADAR — жива карта повітряних тривог України: червоні та жовті рівні по районах, шахеди, ракети, балістика й КАБи в реальному часі.';
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${url}#website`,
        url,
        name: 'YUNE RADAR',
        alternateName: 'Yune Radar — повітряні тривоги України',
        inLanguage: 'uk',
        description,
      },
      {
        '@type': 'WebApplication',
        '@id': `${url}#app`,
        name: 'YUNE RADAR',
        url,
        applicationCategory: 'UtilitiesApplication',
        operatingSystem: 'Any',
        browserRequirements: 'Requires JavaScript',
        inLanguage: 'uk',
        description,
        image,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'UAH' },
      },
    ],
  };
  const tags = [
    `<link rel="canonical" href="${escapeAttr(url)}" />`,
    `<meta property="og:url" content="${escapeAttr(url)}" />`,
    '<meta property="og:site_name" content="YUNE RADAR" />',
    '<meta property="og:locale" content="uk_UA" />',
    `<meta property="og:image" content="${escapeAttr(image)}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta property="og:image:alt" content="YUNE RADAR — радар повітряних тривог України" />',
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeAttr(title)}" />`,
    `<meta name="twitter:description" content="${escapeAttr(description)}" />`,
    `<meta name="twitter:image" content="${escapeAttr(image)}" />`,
    `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`,
  ].join('\n    ');
  return html.replace('<!--YUNE_SEO-->', tags);
}

function sendText(res, status, contentType, body, extraHeaders = {}) {
  const buf = Buffer.from(body, 'utf8');
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': buf.length,
    'Cache-Control': 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(buf);
}

async function handleStatic(req, res, urlPath) {
  let filePath = resolveStaticPath(urlPath);
  if (!filePath) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad request');
    return;
  }

  let stat = await statFile(filePath);
  let isSpaFallback = false;

  if (!stat) {
    const hasExtension = path.extname(filePath) !== '';
    if (hasExtension || path.basename(filePath).startsWith('.')) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    // SPA-маршрут → index.html
    filePath = path.join(DIST_DIR, 'index.html');
    stat = await statFile(filePath);
    isSpaFallback = true;
    if (!stat) {
      res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h1>YUNE RADAR</h1><p>Фронтенд ще не зібрано. Виконайте <code>npm run build</code>.</p>');
      return;
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const rel = path.relative(DIST_DIR, filePath).split(path.sep).join('/');
  const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;

  let cacheControl = 'no-cache';
  if (rel.startsWith('assets/')) cacheControl = 'public, max-age=31536000, immutable';
  else if (rel.startsWith('fonts/') || rel.startsWith('img/') || ext === '.woff2' || ext === '.webp' || ext === '.png' || ext === '.jpg') {
    cacheControl = 'public, max-age=604800';
  } else if (ext === '.geojson') cacheControl = 'public, max-age=3600';
  if (isSpaFallback) cacheControl = 'no-cache';

  const headers = {
    'Content-Type': mime,
    'Cache-Control': cacheControl,
    ETag: etag,
    'X-Content-Type-Options': 'nosniff',
  };

  // HTML віддаємо з canonical/OG/JSON-LD, підставленими під поточний публічний домен.
  if (ext === '.html') {
    const raw = await fsp.readFile(filePath, 'utf8');
    const buf = Buffer.from(renderSeoHtml(raw, req), 'utf8');
    const htmlEtag = `W/"${buf.length.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
    headers.ETag = htmlEtag;
    if (req.headers['if-none-match'] === htmlEtag) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    headers.Vary = 'Accept-Encoding';
    if (/\bgzip\b/.test(String(req.headers['accept-encoding'] || '')) && buf.length > 600) {
      const gz = zlib.gzipSync(buf, { level: 6 });
      headers['Content-Encoding'] = 'gzip';
      headers['Content-Length'] = gz.length;
      res.writeHead(200, headers);
      if (req.method === 'HEAD') res.end();
      else res.end(gz);
      return;
    }
    headers['Content-Length'] = buf.length;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') res.end();
    else res.end(buf);
    return;
  }

  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers);
    res.end();
    return;
  }

  const acceptsGzip = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
  const compressible = COMPRESSIBLE.has(ext) && stat.size > 600;

  res.setHeader('Vary', 'Accept-Encoding');

  if (compressible && acceptsGzip) {
    let cached = gzipCache.get(filePath);
    if (!cached || cached.mtimeMs !== stat.mtimeMs || cached.size !== stat.size) {
      const raw = await fsp.readFile(filePath);
      const gz = zlib.gzipSync(raw, { level: 6 });
      cached = { gz, mtimeMs: stat.mtimeMs, size: stat.size };
      gzipCache.set(filePath, cached);
    }
    headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = cached.gz.length;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') res.end();
    else res.end(cached.gz);
    return;
  }

  headers['Content-Length'] = stat.size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

// ────────────────────────────── Сервер ──────────────────────────────

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    const pathname = url.pathname;

    // API відкрите для читання з будь-якого origin: це дозволяє автономному
    // HTML-файлу (file://, Origin: null) брати живі дані з локального сервера.
    if (pathname.startsWith('/api/')) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Accept, Content-Type');
      res.setHeader('Access-Control-Max-Age', '600');
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      send(res, 405, errorBody('Метод не підтримується'), { Allow: 'GET, HEAD' });
      return;
    }

    if (pathname === '/api/health') {
      const now = Date.now();
      const sources = {};
      for (const [key, route] of Object.entries(API_ROUTES)) {
        const entry = apiCache.get(key);
        sources[key] = entry
          ? { cached: true, ageMs: now - entry.fetchedAt, fresh: now - entry.fetchedAt < route.ttlMs, ttlMs: route.ttlMs }
          : { cached: false, ttlMs: route.ttlMs };
      }
      send(res, 200, JSON.stringify({ ok: true, now, uptimeSec: Math.round(process.uptime()), sources }));
      return;
    }

    if (Object.prototype.hasOwnProperty.call(API_ROUTES, pathname)) {
      await handleApi(req, res, pathname);
      return;
    }

    if (pathname.startsWith('/api/')) {
      send(res, 404, errorBody('Невідомий метод API'));
      return;
    }

    if (pathname === '/robots.txt') {
      const origin = requestOrigin(req);
      sendText(
        res,
        200,
        'text/plain; charset=utf-8',
        `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`,
      );
      return;
    }

    if (pathname === '/sitemap.xml') {
      const origin = requestOrigin(req);
      const lastmod = new Date().toISOString().slice(0, 10);
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${escapeAttr(`${origin}/`)}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>hourly</changefreq>\n    <priority>1.0</priority>\n  </url>\n</urlset>\n`;
      sendText(res, 200, 'application/xml; charset=utf-8', xml);
      return;
    }

    await handleStatic(req, res, pathname === '/' ? '/index.html' : pathname);
  } catch (error) {
    console.error('[yune-radar] server error:', error);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal server error');
    } else {
      res.destroy();
    }
  }
});

server.keepAliveTimeout = 65000;
server.headersTimeout = 70000;
server.requestTimeout = 30000;

server.listen(PORT, HOST, () => {
  const distReady = fs.existsSync(path.join(DIST_DIR, 'index.html'));
  console.log(`\n  ✦ YUNE RADAR сервер запущено`);
  console.log(`  → http://localhost:${PORT}`);
  console.log(`  → джерело: ${UPSTREAM_ORIGIN}`);
  console.log(`  → фронтенд: ${distReady ? 'dist/ знайдено' : 'dist/ ще не зібрано (npm run build)'}\n`);
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`[yune-radar] Порт ${PORT} вже зайнятий. Спробуйте: PORT=${PORT + 1} npm start`);
  } else {
    console.error('[yune-radar] Помилка сервера:', error);
  }
  process.exit(1);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
