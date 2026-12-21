/**
 * Збирає компактний довідник населених пунктів України для підписів на карті.
 *
 * Джерело: scripts/raw/settlements-bn.json — дані проєкту bnotezz/ua-settlements
 * (MIT; агрегує КАТОТТГ, OpenStreetMap, Wikidata, ua-name-places).
 * Результат: public/data/settlements.json
 *
 * Запуск: node scripts/build-settlements.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const srcPath = path.join(root, 'scripts', 'raw', 'settlements-bn.json');
const outPath = path.join(root, 'public', 'data', 'settlements.json');

const raw = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
if (!Array.isArray(raw)) throw new Error('Очікувався масив населених пунктів');

const kinds = ['село', 'селище', 'місто'];
const kindIndex = new Map(kinds.map((kind, index) => [kind, index]));
const oblastIndex = new Map();
const districtIndex = new Map();
const oblasts = [];
const districts = [];
const seen = new Set();
const items = [];
let skipped = 0;

for (const place of raw) {
  if (!place || !kindIndex.has(place.type)) continue;
  const loc = place.location;
  if (!Array.isArray(loc) || loc.length !== 2) {
    skipped += 1;
    continue;
  }
  const lon = Number(loc[0]);
  const lat = Number(loc[1]);
  // Лише Україна в сучасних кордонах (включно з Кримом).
  if (!(lat >= 44.2 && lat <= 52.5 && lon >= 21.8 && lon <= 40.5)) {
    skipped += 1;
    continue;
  }
  const name = String(place.name || '').trim();
  const pop = Math.max(0, Math.round(Number(place.population) || 0));
  if (!name || name.length > 60 || pop <= 0) {
    skipped += 1;
    continue;
  }
  const roundedLat = Math.round(lat * 1e4) / 1e4;
  const roundedLon = Math.round(lon * 1e4) / 1e4;
  const key = `${name}|${roundedLat}|${roundedLon}`;
  if (seen.has(key)) {
    skipped += 1;
    continue;
  }
  seen.add(key);

  const intern = (map, list, value) => {
    const text = String(value || '').trim();
    if (!text) return -1;
    if (!map.has(text)) {
      map.set(text, list.length);
      list.push(text);
    }
    return map.get(text);
  };

  items.push([
    name,
    roundedLat,
    roundedLon,
    pop,
    kindIndex.get(place.type),
    intern(oblastIndex, oblasts, place.oblast_name),
    intern(districtIndex, districts, place.district_name),
  ]);
}

// Від найбільших до найменших: пріоритет підписів і швидке відсікання за населенням.
items.sort((a, b) => b[3] - a[3]);

const payload = {
  source: 'bnotezz/ua-settlements (MIT): КАТОТТГ, OpenStreetMap, Wikidata',
  kinds,
  oblasts,
  districts,
  items,
};
const json = JSON.stringify(payload);
fs.writeFileSync(outPath, json);
const gz = zlib.gzipSync(json).length;
const byKind = kinds.map((_, index) => items.filter((item) => item[4] === index).length);
console.log(
  `settlements: ${items.length} (село=${byKind[0]}, селище=${byKind[1]}, місто=${byKind[2]}), пропущено ${skipped}`,
);
console.log(`oblasts: ${oblasts.length}, districts: ${districts.length}`);
console.log(`written ${path.relative(root, outPath)}: ${(json.length / 1024).toFixed(0)} KB (gzip ${(gz / 1024).toFixed(0)} KB)`);
