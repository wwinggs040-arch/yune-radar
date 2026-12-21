import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const liveAlerts = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/alerts-live.json'), 'utf8'));
const liveTracks = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/tracks-live.json'), 'utf8'));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function listen(server, port = 0) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server.address().port));
  });
}

function close(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

async function freePort() {
  const s = http.createServer();
  const port = await listen(s);
  await close(s);
  return port;
}

let upstream;
let upstreamOrigin;
let child;
let childErr = '';
let baseUrl;
let port;

const hits = { alerts: 0, tracks: 0, ballistic: 0, unknown: 0 };
let failTracks = false;

before(async () => {
  upstream = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname === '/api/alerts') {
      hits.alerts += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(liveAlerts));
      return;
    }
    if (pathname === '/api/tracks') {
      hits.tracks += 1;
      if (failTracks) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end('{"error":"upstream down"}');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(liveTracks));
      return;
    }
    if (pathname === '/api/ballistic') {
      hits.ballistic += 1;
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end('{"error":"upstream down"}');
      return;
    }
    hits.unknown += 1;
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end('{}');
  });

  const upstreamPort = await listen(upstream);
  upstreamOrigin = `http://127.0.0.1:${upstreamPort}`;
  port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;

  child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      UPSTREAM_ORIGIN: upstreamOrigin,
      UPSTREAM_TIMEOUT_MS: '2000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', (chunk) => {
    childErr += chunk.toString();
  });

  // Чекаємо, поки сервер почне відповідати
  const deadline = Date.now() + 10000;
  let ready = false;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) {
        ready = true;
        break;
      }
    } catch {
      /* ще запускається */
    }
    await sleep(100);
  }
  if (!ready) throw new Error(`Сервер не запустився. stderr: ${childErr}`);
});

after(async () => {
  if (child && !child.killed) {
    child.kill('SIGTERM');
    await sleep(150);
    if (child.exitCode == null) child.kill('SIGKILL');
  }
  if (upstream) await close(upstream);
});

test('GET /api/health: ok, опис джерел і TTL', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/json/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(typeof body.now, 'number');
  assert.equal(body.sources['/api/alerts'].ttlMs, 6000);
  assert.equal(body.sources['/api/tracks'].ttlMs, 3000);
  assert.equal(body.sources['/api/ballistic'].ttlMs, 15000);
});

test('GET /api/alerts: проксіює payload, додає _proxy та кешує в межах TTL', async () => {
  const res1 = await fetch(`${baseUrl}/api/alerts`);
  assert.equal(res1.status, 200);
  assert.equal(res1.headers.get('cache-control'), 'no-store');
  assert.equal(res1.headers.get('x-yune-cache'), 'HIT');
  const fetchedAt = Number(res1.headers.get('x-yune-fetched-at'));
  assert.ok(Number.isFinite(fetchedAt) && fetchedAt > 0);
  const body1 = await res1.json();
  assert.equal(body1.revision, liveAlerts.revision);
  assert.deepEqual(body1.alertedOblasts, liveAlerts.alertedOblasts);
  assert.equal(Object.keys(body1.alertLevels).length, Object.keys(liveAlerts.alertLevels).length);
  assert.equal(body1._proxy.stale, false);
  assert.equal(body1._proxy.error, null);
  assert.equal(body1._proxy.fetchedAt, fetchedAt);
  assert.equal(hits.alerts, 1);

  // Другий запит одразу — з кешу, без звернення до джерела
  const res2 = await fetch(`${baseUrl}/api/alerts`);
  assert.equal(res2.status, 200);
  assert.equal(res2.headers.get('x-yune-cache'), 'HIT');
  const age = Number(res2.headers.get('x-yune-age'));
  assert.ok(age >= 0 && age < 6000);
  await res2.json();
  assert.equal(hits.alerts, 1, 'повторний запит у межах TTL не ходить у джерело');
});

test('GET /api/tracks: свіжі дані, а при збої джерела — останні відомі з _proxy.stale', async () => {
  const res1 = await fetch(`${baseUrl}/api/tracks`);
  assert.equal(res1.status, 200);
  const body1 = await res1.json();
  assert.equal(body1.available, true);
  assert.equal(body1.tracks.length, liveTracks.tracks.length);
  assert.equal(body1._proxy.stale, false);
  assert.equal(hits.tracks, 1);

  // Чекаємо, поки спаде TTL (3000 мс), і ламаємо джерело
  failTracks = true;
  await sleep(3150);

  const res2 = await fetch(`${baseUrl}/api/tracks`);
  assert.equal(res2.status, 200, 'застарілі дані віддаються зі статусом 200');
  assert.equal(res2.headers.get('x-yune-cache'), 'STALE');
  const body2 = await res2.json();
  assert.equal(body2.available, true);
  assert.equal(body2.tracks.length, liveTracks.tracks.length);
  assert.equal(body2._proxy.stale, true);
  assert.ok(body2._proxy.error, 'має бути причина застарілості');
  assert.equal(body2._proxy.fetchedAt, body1._proxy.fetchedAt, 'час першого успішного завантаження зберігається');
  assert.equal(hits.tracks, 2);

  failTracks = false;
});

test('GET /api/ballistic: без кешу та з помилкою джерела → 503 з _proxy', async () => {
  const res = await fetch(`${baseUrl}/api/ballistic`);
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('retry-after'), '4');
  assert.equal(res.headers.get('x-yune-cache'), 'MISS');
  const body = await res.json();
  assert.equal(body._proxy.stale, true);
  assert.ok(body.error);
  assert.equal(hits.ballistic, 1);
});

test('невалідні API-запити: 404 для невідомого маршруту, 405 для POST', async () => {
  const nope = await fetch(`${baseUrl}/api/nope`);
  assert.equal(nope.status, 404);
  const nopeBody = await nope.json();
  assert.ok(nopeBody.error);

  const post = await fetch(`${baseUrl}/api/alerts`, { method: 'POST' });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
  const postBody = await post.json();
  assert.ok(postBody.error);
  assert.equal(hits.unknown, 0, 'невідомі маршрути не йдуть у джерело');
});

test('статика: index.html з gzip/ETag, SPA-fallback, геодата, 404 для відсутніх файлів', async () => {
  const res = await fetch(`${baseUrl}/`, { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('cache-control'), 'no-cache');
  assert.equal(res.headers.get('vary'), 'Accept-Encoding');
  const html = await res.text();
  assert.match(html, /YUNE RADAR/);
  const etag = res.headers.get('etag');
  assert.ok(etag);

  const notModified = await fetch(`${baseUrl}/`, { headers: { 'If-None-Match': etag } });
  assert.equal(notModified.status, 304);
  await notModified.arrayBuffer();

  const spa = await fetch(`${baseUrl}/some/client/route`);
  assert.equal(spa.status, 200);
  assert.match(spa.headers.get('content-type'), /text\/html/);
  assert.match(await spa.text(), /YUNE RADAR/);

  const geo = await fetch(`${baseUrl}/data/zones.geojson`);
  assert.equal(geo.status, 200);
  assert.match(geo.headers.get('content-type'), /application\/geo\+json/);
  assert.equal(geo.headers.get('cache-control'), 'public, max-age=3600');
  const geoBody = await geo.json();
  assert.equal(geoBody.features.length, 138);

  const manifest = await fetch(`${baseUrl}/manifest.webmanifest`);
  assert.equal(manifest.status, 200);
  assert.match(manifest.headers.get('content-type'), /application\/manifest\+json/);
  await manifest.text();

  const missing = await fetch(`${baseUrl}/missing-file.js`);
  assert.equal(missing.status, 404);
  await missing.text();

  // Спроба вийти за межі dist/
  const traversal = await fetch(`${baseUrl}/..%2fserver.js`);
  assert.ok(traversal.status === 400 || traversal.status === 404, `traversal status ${traversal.status}`);
  // і не віддає вміст server.js
  const traversalText = await traversal.text();
  assert.ok(!traversalText.includes('API_ROUTES'));
});

test('SEO: canonical, Open Graph, JSON-LD, robots.txt і sitemap.xml', async () => {
  const res = await fetch(`${baseUrl}/`);
  const html = await res.text();
  assert.match(html, new RegExp(`<link rel="canonical" href="${baseUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/"`));
  assert.match(html, /<meta property="og:title" content="YUNE RADAR/);
  assert.match(html, new RegExp(`<meta property="og:image" content="${baseUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/img/og-cover\\.png"`));
  assert.match(html, /<meta name="twitter:card" content="summary_large_image"/);
  const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ldMatch, 'JSON-LD присутній');
  const ld = JSON.parse(ldMatch[1]);
  const graph = ld['@graph'];
  assert.equal(ld['@context'], 'https://schema.org');
  assert.ok(graph.some((node) => node['@type'] === 'WebSite' && node.name === 'YUNE RADAR' && node.url === `${baseUrl}/`));
  assert.ok(graph.some((node) => node['@type'] === 'WebApplication' && node.name === 'YUNE RADAR'));
  assert.ok(!html.includes('<!--YUNE_SEO-->'), 'плейсхолдер замінений');

  const spa = await fetch(`${baseUrl}/radar`);
  assert.match(await spa.text(), /application\/ld\+json/, 'SPA-fallback теж має SEO-теги');

  const robots = await fetch(`${baseUrl}/robots.txt`);
  assert.equal(robots.status, 200);
  assert.match(robots.headers.get('content-type'), /text\/plain/);
  const robotsText = await robots.text();
  assert.match(robotsText, /User-agent: \*/);
  assert.match(robotsText, /Disallow: \/api\//);
  assert.ok(robotsText.includes(`Sitemap: ${baseUrl}/sitemap.xml`));

  const sitemap = await fetch(`${baseUrl}/sitemap.xml`);
  assert.equal(sitemap.status, 200);
  assert.match(sitemap.headers.get('content-type'), /application\/xml/);
  const sitemapText = await sitemap.text();
  assert.ok(sitemapText.includes(`<loc>${baseUrl}/</loc>`));

  const og = await fetch(`${baseUrl}/img/og-cover.png`);
  assert.equal(og.status, 200);
  assert.match(og.headers.get('content-type'), /image\/png/);
  await og.arrayBuffer();
});
