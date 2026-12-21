/**
 * Збирає YUNE RADAR в один автономний HTML-файл (без зовнішніх запитів до
 * скриптів/стилів/шрифтів/зображень/геоданих):
 *   - JS-бандл і CSS вбудовуються інлайном;
 *   - шрифти, аніме-арт, зони та довідник населених пунктів — у data URI / window.__YUNE_EMBED__;
 *   - живі дані беруться з API: з того ж origin (якщо файл відкрито через сервер)
 *     або з http://127.0.0.1:8787 (якщо відкрито як file://; можна змінити через ?api=http://host:port).
 *
 * Запуск: node scripts/build-standalone.mjs
 * Результат: dist/yune-radar.html (+ копія ../yune-radar.html для зручності).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const publicDir = path.join(root, 'public');
const distDir = path.join(root, 'dist');

const MIME = {
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

function dataUri(filePath) {
  const mime = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
  return `data:${mime};base64,${fs.readFileSync(filePath).toString('base64')}`;
}

function safeJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

function inlineCssAssets(css) {
  return css.replace(/url\((['"]?)(\/[^)'"]+)\1\)/g, (match, quote, url) => {
    const filePath = path.join(publicDir, url.replace(/^\/+/, ''));
    if (!fs.existsSync(filePath)) return match;
    return `url("${dataUri(filePath)}")`;
  });
}

async function main() {
  const result = await build({
    configFile: false,
    root,
    publicDir: false,
    logLevel: 'silent',
    build: {
      write: false,
      target: 'es2020',
      cssCodeSplit: false,
      sourcemap: false,
      minify: 'esbuild',
      rollupOptions: {
        input: path.join(root, 'src', 'main.js'),
        output: { format: 'es', inlineDynamicImports: true },
      },
    },
  });
  const output = (Array.isArray(result) ? result[0] : result).output;
  const jsChunk = output.find((item) => item.type === 'chunk');
  const cssAsset = output.find((item) => item.type === 'asset' && item.fileName.endsWith('.css'));
  if (!jsChunk || !cssAsset) throw new Error('Не вдалося отримати JS/CSS бандл для standalone-збірки');

  const css = inlineCssAssets(String(cssAsset.source));
  const js = String(jsChunk.code).replace(/<\/script/gi, '<\\/script');

  const zones = JSON.parse(fs.readFileSync(path.join(publicDir, 'data', 'zones.geojson'), 'utf8'));
  const settlements = JSON.parse(fs.readFileSync(path.join(publicDir, 'data', 'settlements.json'), 'utf8'));

  const favicon = dataUri(path.join(publicDir, 'favicon.png'));
  let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

  // Прибираємо зовнішні посилання, які в автономному файлі не потрібні.
  html = html
    .replace(/^\s*<link rel="manifest"[^>]*>\s*$/gm, '')
    .replace(/^\s*<link rel="apple-touch-icon"[^>]*>\s*$/gm, '')
    .replace(/^\s*<link rel="preload"[^>]*>\s*$/gm, '')
    .replace(/<!--YUNE_SEO-->/, '')
    .replace(/<link rel="icon"[^>]*>/, `<link rel="icon" type="image/png" sizes="64x64" href="${favicon}" />`)
    .replace(/href="\/"/, 'href=""')
    .replace(/src="\/img\/([^"]+)"/g, (match, name) => {
      const filePath = path.join(publicDir, 'img', name);
      return fs.existsSync(filePath) ? `src="${dataUri(filePath)}"` : match;
    });

  html = html.replace('</head>', () => `    <style>${css}</style>\n  </head>`);

  const embedScript = `<script>
window.__YUNE_EMBED__ = {
  zones: ${safeJson(zones)},
  settlements: ${safeJson(settlements)},
  apiBase: ''
};
(function () {
  try {
    if (location.protocol === 'file:') {
      var fromQuery = new URLSearchParams(location.search).get('api');
      window.__YUNE_EMBED__.apiBase = fromQuery || 'http://127.0.0.1:8787';
    }
  } catch (error) {}
})();
</script>
<script type="module">${js}</script>`;

  const scriptTag = /<script type="module" src="\/src\/main\.js"><\/script>/;
  if (!scriptTag.test(html)) throw new Error('У шаблоні index.html не знайдено точку входу /src/main.js');
  // Функція-замінник, щоб символи $&, $' у мініфікованому JS не трактувалися як шаблони replace.
  html = html.replace(scriptTag, () => embedScript);

  fs.mkdirSync(distDir, { recursive: true });
  const outPath = path.join(distDir, 'yune-radar.html');
  fs.writeFileSync(outPath, html);
  const homeCopy = path.resolve(root, '..', 'yune-radar.html');
  fs.writeFileSync(homeCopy, html);

  const sizeMb = (Buffer.byteLength(html) / (1024 * 1024)).toFixed(2);
  console.log(`standalone: ${outPath} (${sizeMb} MB)`);
  console.log(`copy:       ${homeCopy}`);
  console.log(`embedded:   zones=${zones.features?.length || 0}, settlements=${settlements.items?.length || 0}`);
}

main().catch((error) => {
  console.error('build-standalone failed:', error);
  process.exit(1);
});
