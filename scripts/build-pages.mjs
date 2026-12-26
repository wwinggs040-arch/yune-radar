/**
 * Збірка статичної копії для GitHub Pages (https://wwinggs040-arch.github.io/yune-radar/).
 *
 * Відмінності від звичайного `npm run build` для Render:
 *  - base = '/yune-radar/' (сайт живе в підкаталозі GitHub Pages);
 *  - window.__YUNE_EMBED__.apiBase вказує на живий API Render
 *    (https://yune-radar.onrender.com), бо на GitHub Pages немає Node-сервера;
 *  - manifest і посилання в підкаталозі переписуються під base.
 *
 * Запуск: npm run pages
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, '.pages-dist');
const BASE = '/yune-radar/';
const API_BASE = (process.env.PAGES_API_BASE || 'https://yune-radar.onrender.com').replace(/\/+$/, '');

fs.rmSync(outDir, { recursive: true, force: true });

const res = spawnSync(
  process.execPath,
  [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', `--base=${BASE}`, `--outDir=${outDir}`],
  { cwd: root, stdio: 'inherit', env: process.env },
);
if (res.status !== 0) {
  console.error('build-pages failed: vite build exited with', res.status);
  process.exit(res.status || 1);
}

// index.html: посилання на головну + база API Render.
const indexPath = path.join(outDir, 'index.html');
let html = fs.readFileSync(indexPath, 'utf8');
html = html.replace(/href="\/"/g, `href="${BASE}"`);
const embed = `<script>window.__YUNE_EMBED__ = { apiBase: ${JSON.stringify(API_BASE)} };</script>`;
if (!html.includes('__YUNE_EMBED__')) html = html.replace('</head>', `    ${embed}\n  </head>`);
fs.writeFileSync(indexPath, html);

// manifest.webmanifest: start_url/scope/id та іконки в підкаталозі Pages.
const manifestPath = path.join(outDir, 'manifest.webmanifest');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
manifest.start_url = BASE;
manifest.scope = BASE;
manifest.id = BASE;
manifest.icons = (manifest.icons || []).map((icon) => ({
  ...icon,
  src: icon.src.startsWith('/') && !icon.src.startsWith(BASE) ? `${BASE.slice(0, -1)}${icon.src}` : icon.src,
}));
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

// GitHub Pages: без Jekyll-обробки.
fs.writeFileSync(path.join(outDir, '.nojekyll'), '');

const totalBytes = (function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).reduce((sum, entry) => {
    const p = path.join(dir, entry.name);
    return sum + (entry.isDirectory() ? walk(p) : fs.statSync(p).size);
  }, 0);
})(outDir);
console.log(`pages: ${outDir} (${(totalBytes / 1048576).toFixed(2)} MB), base=${BASE}, api=${API_BASE}`);
