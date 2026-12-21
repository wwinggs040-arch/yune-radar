/**
 * Збирає public/data/zones.geojson — 136 районів + Київ і Севастополь як окремі зони.
 * Райони спрощуються через TopoJSON (спільні кордони не рвуться), щоб карта швидко
 * працювала на телефонах. Запуск: npm run geo
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { topology } from 'topojson-server';
import { presimplify, simplify } from 'topojson-simplify';
import { feature } from 'topojson-client';
import { geoCentroid, geoContains, geoArea } from 'd3-geo';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rawDir = path.join(root, 'scripts/raw');
const outFile = path.join(root, 'public/data/zones.geojson');

const SIMPLIFY_MIN_WEIGHT = 0.00012; // ~1 км² у градусах²; зберігає дрібні райони

const rayonsRaw = JSON.parse(fs.readFileSync(path.join(rawDir, 'rayony.geojson'), 'utf8'));
const oblastsRaw = JSON.parse(fs.readFileSync(path.join(rawDir, 'ukraine-oblasts.geojson'), 'utf8'));

const oblastByIso = new Map(oblastsRaw.features.map((f) => [f.properties.shapeISO, f]));

const UA_OBLAST_NAMES = {
  'UA-05': 'Вінницька область',
  'UA-07': 'Волинська область',
  'UA-09': 'Луганська область',
  'UA-12': 'Дніпропетровська область',
  'UA-14': 'Донецька область',
  'UA-18': 'Житомирська область',
  'UA-21': 'Закарпатська область',
  'UA-23': 'Запорізька область',
  'UA-26': 'Івано-Франківська область',
  'UA-30': 'м. Київ',
  'UA-32': 'Київська область',
  'UA-35': 'Кіровоградська область',
  'UA-40': 'м. Севастополь',
  'UA-43': 'Автономна Республіка Крим',
  'UA-46': 'Львівська область',
  'UA-48': 'Миколаївська область',
  'UA-51': 'Одеська область',
  'UA-53': 'Полтавська область',
  'UA-56': 'Рівненська область',
  'UA-59': 'Сумська область',
  'UA-61': 'Тернопільська область',
  'UA-63': 'Харківська область',
  'UA-65': 'Херсонська область',
  'UA-68': 'Хмельницька область',
  'UA-71': 'Черкаська область',
  'UA-74': 'Чернігівська область',
  'UA-77': 'Чернівецька область',
};

const round = (v, d = 5) => Number(v.toFixed(d));
const slug = (s) => s.toLowerCase().replace(/[^a-zа-яіїєґ0-9]+/gi, '-').replace(/^-|-$/g, '');

const rayons = rayonsRaw.features.map((f, index) => {
  const centroid = geoCentroid(f);
  const oblastFeature = oblastsRaw.features.find((o) => geoContains(o, centroid));
  if (!oblastFeature) throw new Error(`Не знайдено область для ${f.properties.rayon}`);
  const oblastId = oblastFeature.properties.shapeISO;
  const oblastName = UA_OBLAST_NAMES[oblastId];
  const name = f.properties.rayon;
  // Для центру району беремо центр найбільшої частини (для багаточастинних полігонів)
  let center = centroid;
  if (f.geometry.type === 'MultiPolygon') {
    let best = null;
    let bestArea = -1;
    for (const coords of f.geometry.coordinates) {
      const part = { type: 'Polygon', coordinates: coords };
      const area = geoArea(part);
      if (area > bestArea) {
        bestArea = area;
        best = geoCentroid(part);
      }
    }
    if (best) center = best;
  }
  const [cLon, cLat] = center;
  return {
    type: 'Feature',
    properties: {
      id: `r${String(index + 1).padStart(3, '0')}`,
      slug: slug(name.replace(' район', '')),
      kind: 'raion',
      name,
      oblast: oblastName,
      oblastId,
      key: `${name}|${oblastName}`,
      center: [round(cLat, 4), round(cLon, 4)],
    },
    geometry: f.geometry,
  };
});

if (rayons.length !== 136) throw new Error(`Очікувалось 136 районів, отримано ${rayons.length}`);

// Спрощення зі збереженням спільної топології
let topo = topology({ zones: { type: 'FeatureCollection', features: rayons } });
topo = presimplify(topo);
topo = simplify(topo, SIMPLIFY_MIN_WEIGHT);
const simplified = feature(topo, topo.objects.zones).features;

// Київ і Севастополь — окремі міські зони (не входять до 136 районів)
const cityDefs = [
  { iso: 'UA-30', key: 'м. Київ', name: 'м. Київ', oblast: 'м. Київ', center: [50.4501, 30.5234] },
  { iso: 'UA-40', key: 'м. Севастополь', name: 'м. Севастополь', oblast: 'м. Севастополь', center: [44.6167, 33.5254] },
];
const cities = cityDefs.map((c) => {
  const src = oblastByIso.get(c.iso);
  if (!src) throw new Error(`Немає полігону ${c.iso}`);
  return {
    type: 'Feature',
    properties: {
      id: c.iso,
      slug: slug(c.key),
      kind: 'city',
      name: c.name,
      oblast: c.oblast,
      oblastId: c.iso,
      key: c.key,
      center: c.center,
    },
    geometry: src.geometry,
  };
});

const zones = {
  type: 'FeatureCollection',
  name: 'yune-radar-zones',
  metadata: {
    generatedAt: new Date().toISOString(),
    source: 'slawomirmatuszak/ukrainian_geodata (CC BY 4.0) + geoBoundaries (public domain)',
    zones: simplified.length + cities.length,
  },
  features: [...simplified.map((f) => ({ ...f, geometry: f.geometry })), ...cities],
};

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(zones));
const kb = (fs.statSync(outFile).size / 1024).toFixed(0);
console.log(`zones.geojson: ${zones.features.length} зон (${simplified.length} районів + ${cities.length} міста), ${kb} КБ`);

// Самоперевірка: кожен район має унікальний ключ і коректний центр
const keys = new Set();
for (const f of zones.features) {
  if (keys.has(f.properties.key)) throw new Error(`Дубльований ключ: ${f.properties.key}`);
  keys.add(f.properties.key);
  const [lat, lon] = f.properties.center;
  if (!(lat > 44 && lat < 53 && lon > 22 && lon < 41)) {
    throw new Error(`Підозрілий центр ${f.properties.name}: ${f.properties.center}`);
  }
}
console.log('OK: усі зони мають унікальні ключі та корректні координати');
