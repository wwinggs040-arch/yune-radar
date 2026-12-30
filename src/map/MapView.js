import water from '../data/water.json';
import borders from '../data/borders.json';
import { geoMercator, geoPath } from 'd3-geo';
import { select } from 'd3-selection';
import { zoom, zoomIdentity } from 'd3-zoom';
import { clamp, destinationPoint } from '../lib/geo.js';
import { targetGlyphMarkup } from '../lib/icons.js';
import { targetTypeMeta } from '../data/meta.js';
import { DEFAULT_FORECAST_MINUTES, computeTrackForecast, normalizeForecastMinutes } from '../core/forecast.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ZOOM_MIN = 1;
const ZOOM_MAX = 10;
const ANIM_MS = 1100;
/** Стала згладжування колеса миші (мс): менше — різкіше, більше — плавніше. */
const WHEEL_SMOOTH_MS = 55;
const WHEEL_STEP = 0.0016;

// Населені пункти: з’являються з наближенням, дрібні села — на великому зумі.
const SETTLEMENT_MIN_ZOOM = 1.9;
const SETTLEMENT_MIN_POP = 25000;
const SETTLEMENT_POP_DECAY = 1.9;
const SETTLEMENT_POOL_SIZE = 120;
const SETTLEMENT_GRID_CELL = 56;
const SETTLEMENT_FONT_PX = [9.5, 10.5, 11.5]; // село, селище, місто

function settlementMinPopulation(k) {
  if (k < SETTLEMENT_MIN_ZOOM) return Infinity;
  return Math.max(1, SETTLEMENT_MIN_POP * Math.exp(-SETTLEMENT_POP_DECAY * (k - SETTLEMENT_MIN_ZOOM)));
}

function easeOutCubic(t) {
  return 1 - (1 - t) ** 3;
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Інтерактивна SVG-карта України: 138 зон (райони + Київ + Севастополь),
 * підписи міст, цілі з постійним розміром маркерів і плавними переходами
 * між реальними координатами джерела.
 */
export class MapView {
  constructor({ container, zones, cities = [], landmarks = [], settlements = null, handlers = {} }) {
    this.container = container;
    this.zones = zones;
    this.cities = cities;
    this.landmarks = landmarks;
    this.settlements = settlements;
    this.handlers = handlers;
    this._zonesCollection = { type: 'FeatureCollection', features: zones };

    this.width = 0;
    this.height = 0;
    this.transform = zoomIdentity;
    this.zoneLevels = new Map();
    this.visibleTypes = null; // null = усі типи
    this.selectedTargetId = null;
    this.selectedZoneIds = new Set();
    this.forecastMinutes = DEFAULT_FORECAST_MINUTES;
    this.motionEnabled = true;

    /** @type {Map<string, object>} */
    this._targets = new Map();
    this._cityEls = [];
    this._landmarkEls = [];
    this._settlementPool = [];
    this._settlementGrid = new Map();
    this._settlementActive = 0;
    this._settlementTotal = 0;
    this._lastLabelsAt = 0;
    this._labelsRefreshRaf = null;
    this._hoveredSettlement = null;
    this._zoneBounds = new Map();
    this._zoneSelection = null;
    this._animating = new Set();
    this._targetFrame = null;
    this._gestureRaf = null;
    this._moving = false;
    this._buttonZoom = null;
    this._destroyed = false;
    this._pointerDown = null;

    // Плавний зум колесом і власні анімації переходів (один rAF-цикл на карту).
    this._wheelTarget = null;
    this._wheelRaf = null;
    this._wheelLast = 0;
    this._motionRaf = null;
    this._abort = new AbortController();

    this._build();
    this._bindZoom();
    this._resizeObserver = new ResizeObserver(() => this._resize());
    this._resizeObserver.observe(container);
    this._resize();
  }

  // ─────────────────────────── Побудова SVG ───────────────────────────

  _build() {
    this.svg = select(this.container)
      .append('svg')
      .attr('class', 'map-svg')
      .attr('role', 'application')
      .attr('aria-label', 'Карта повітряних тривог та цілей України')
      .attr('data-zoom-tier', '1');

    this.svg.append('title').text('Карта повітряних тривог України');

    const defs = this.svg.append('defs');
    defs
      .append('radialGradient')
      .attr('id', 'zone-red-fill')
      .attr('cx', '50%')
      .attr('cy', '46%')
      .attr('r', '72%')
      .html(
        '<stop offset="0%" stop-color="#ff4a66"/><stop offset="58%" stop-color="#e51e44"/><stop offset="100%" stop-color="#bd1236"/>',
      );
    defs
      .append('radialGradient')
      .attr('id', 'zone-yellow-fill')
      .attr('cx', '50%')
      .attr('cy', '46%')
      .attr('r', '72%')
      .html(
        '<stop offset="0%" stop-color="#ffc857"/><stop offset="62%" stop-color="#f2a624"/><stop offset="100%" stop-color="#cf8514"/>',
      );
    defs
      .append('linearGradient')
      .attr('id', 'zone-idle-fill')
      .attr('x1', '0')
      .attr('y1', '0')
      .attr('x2', '0')
      .attr('y2', '1')
      .html('<stop offset="0%" stop-color="#1c2639"/><stop offset="100%" stop-color="#121a2a"/>');

    this.geoLayer = this.svg.append('g').attr('class', 'map-geo');
    this._zonesLayer = this.geoLayer.append('g').attr('class', 'zones-layer');
    this._water = this.geoLayer.append('path').attr('class','yr-water');
    this._borders = this.geoLayer.append('path').attr('class','yr-lines');
    this._trajectoriesLayer = this.geoLayer.append('g').attr('class', 'trajectories-layer');
    // Прогнозовані траєкторії (пунктир) — окремий шар поверх історії руху.
    this._forecastLayer = this.geoLayer.append('g').attr('class', 'forecast-layer');

    this._geoNode = this.geoLayer.node();
    this.overlayLayer = this.svg.append('g').attr('class', 'map-overlay');
    this._landmarksLayer = this.overlayLayer.append('g').attr('class', 'landmarks-layer');
    this._labelsLayer = this.overlayLayer.append('g').attr('class', 'labels-layer');
    this._settlementsLayer = this.overlayLayer.append('g').attr('class', 'settlements-layer');
    this._targetsLayer = this.overlayLayer.append('g').attr('class', 'targets-layer');

    // Статичні підписи морів/країн
    for (const item of this.landmarks) {
      const g = this._landmarksLayer.append('g').attr('class', `landmark-label landmark-label--${item.kind || 'sea'}`);
      const text = g.append('text').attr('text-anchor', 'middle').text(item.name);
      this._landmarkEls.push({ item, g, text });
    }

    // Підписи міст (створюються одразу, позиціонуються після розрахунку проєкції)
    for (const city of this.cities) {
      const g = this._labelsLayer
        .append('g')
        .attr('class', `city-label city-label--p${city.priority || 3}${city.capital ? ' city-label--capital' : ''}`);
      g.append('circle').attr('class', 'city-dot').attr('r', city.capital ? 4 : 2.3);
      g.append('text')
        .attr('x', city.dx ?? 0)
        .attr('y', city.dy ?? -12)
        .attr('text-anchor', city.anchor || 'middle')
        .text(city.name);
      this._cityEls.push({ city, g });
    }

    // Пул підписів населених пунктів: вузли перевикористовуються, показуються лише
    // ті, що пройшли відбір за населенням і не перетинаються з іншими підписами.
    const settlementLayer = this._settlementsLayer.node();
    for (let i = 0; i < SETTLEMENT_POOL_SIZE; i += 1) {
      const g = document.createElementNS(SVG_NS, 'g');
      g.setAttribute('class', 'settlement-label');
      g.setAttribute('aria-hidden', 'true');
      g.style.display = 'none';
      const hit = document.createElementNS(SVG_NS, 'rect');
      hit.setAttribute('class', 'settlement-hit');
      hit.setAttribute('x', '-5');
      hit.setAttribute('y', '-8');
      hit.setAttribute('height', '16');
      hit.setAttribute('width', '44');
      hit.setAttribute('rx', '4');
      const dot = document.createElementNS(SVG_NS, 'circle');
      dot.setAttribute('class', 'settlement-dot');
      dot.setAttribute('r', '1.35');
      const text = document.createElementNS(SVG_NS, 'text');
      text.setAttribute('x', '7');
      text.setAttribute('y', '0');
      text.setAttribute('dy', '0.35em');
      g.append(hit, dot, text);
      settlementLayer.appendChild(g);
      const node = { g, hit, dot, text, item: null, bx: 0, by: 0 };
      g.addEventListener(
        'pointerenter',
        (event) => {
          if (this._moving || event.pointerType === 'touch' || !node.item) return;
          this._hoveredSettlement = node;
          this.handlers.onSettlementHover?.(node.item, event);
        },
        { signal: this._abort.signal },
      );
      g.addEventListener(
        'pointermove',
        (event) => {
          if (this._moving || event.pointerType === 'touch' || !node.item) return;
          this.handlers.onSettlementHover?.(node.item, event);
        },
        { signal: this._abort.signal },
      );
      g.addEventListener(
        'pointerleave',
        (event) => {
          if (this._moving || event.pointerType === 'touch') return;
          if (this._hoveredSettlement === node) this._hoveredSettlement = null;
          this.handlers.onSettlementLeave?.();
        },
        { signal: this._abort.signal },
      );
      // На дотику (iPhone/Android) наведення не існує — підказка відкривається тапом.
      g.addEventListener(
        'click',
        (event) => {
          if (!node.item || this._wasDragged()) return;
          event.stopPropagation();
          this.handlers.onSettlementClick?.(node.item, event);
        },
        { signal: this._abort.signal },
      );
      this._settlementPool.push(node);
    }

    // Зони
    this._zoneSelection = this._zonesLayer
      .selectAll('path.zone')
      .data(this.zones, (d) => d.properties.id)
      .join('path')
      .attr('class', 'zone zone--none')
      .attr('data-id', (d) => d.properties.id)
      .attr('vector-effect', 'non-scaling-stroke');

    this._zoneSelection
      .on('pointerenter', (event, d) => {
        if (this._moving || event.pointerType === 'touch') return;
        this.handlers.onZoneHover?.(d.properties, event);
      })
      .on('pointermove', (event, d) => {
        if (this._moving || event.pointerType === 'touch') return;
        this.handlers.onZoneHover?.(d.properties, event);
      })
      .on('pointerleave', (event, d) => {
        if (this._moving || event.pointerType === 'touch') return;
        this.handlers.onZoneLeave?.(d.properties, event);
      })
      .on('click', (event, d) => {
        if (this._wasDragged(event)) return;
        event.stopPropagation();
        this.handlers.onZoneClick?.(d.properties, event);
      });

    this.svg.on('click', () => {
      if (this._wasDragged()) return;
      this.handlers.onBackgroundClick?.();
    });

    this.svg.on('pointerdown', (event) => {
      this._pointerDown = { x: event.clientX, y: event.clientY };
    });
    this.svg.on('pointercancel', () => { this._pointerDown = null; });
    this.svg.on('pointerup', (event) => {
      if (!this._pointerDown) return;
      this._lastDragDistance = Math.hypot(event.clientX - this._pointerDown.x, event.clientY - this._pointerDown.y);
      this._pointerDown = null;
      // d3-zoom генерує click одразу після pointerup — скидаємо прапорець у наступному кадрі.
      requestAnimationFrame(() => {
        this._lastDragDistance = 0;
      });
    });
  }

  _wasDragged() {
    return (this._lastDragDistance || 0) > 6;
  }

  // ─────────────────────────── Зум і проєкція ───────────────────────────

  _bindZoom() {
    this.zoomBehavior = zoom()
      .scaleExtent([ZOOM_MIN, ZOOM_MAX])
      .clickDistance(6)
      // Колесо обробляємо власним плавним циклом; d3 лишається для панорамування
      // мишею/дотиком і pinch-зуму.
      .filter((event) => event.type !== 'wheel' && event.type !== 'dblclick' && !event.ctrlKey && !event.button)
      .on('start', (event) => {
        // transform() також породжує start/end на кожному кадрі анімації.
        // Життєвий цикл програмного руху завершуємо самостійно.
        if (!event.sourceEvent) return;
        this._stopMotion();
        this.svg.classed('is-panning', event.sourceEvent.type === 'mousedown');
      })
      .on('zoom', (event) => {
        this.transform = event.transform;
        if (!event.sourceEvent) {
          this._applyTransformNow();
          return;
        }
        this._beginZoom();
        if (this._gestureRaf == null) {
          this._gestureRaf = requestAnimationFrame(() => {
            this._gestureRaf = null;
            this._applyTransformNow();
          });
        }
      })
      .on('end', (event) => {
        if (!event.sourceEvent) return;
        this.svg.classed('is-panning', false);
        if (this._gestureRaf != null) {
          cancelAnimationFrame(this._gestureRaf);
          this._gestureRaf = null;
          this._applyTransformNow();
        }
        if (this._moving) this._finishZoom();
      });

    this.svg.call(this.zoomBehavior);

    const node = this.svg.node();
    node.addEventListener(
      'wheel',
      (event) => this._onWheel(event),
      { passive: false, signal: this._abort.signal },
    );
    node.addEventListener(
      'dblclick',
      (event) => {
        event.preventDefault();
        if (event.target.closest?.('.target')) return;
        const rect = node.getBoundingClientRect();
        const px = event.clientX - rect.left;
        const py = event.clientY - rect.top;
        this._zoomAround(1.8, px, py, 280);
      },
      { signal: this._abort.signal },
    );
  }

  /** Плавний зум колесом миші/трекпадом навколо курсора (rAF, ~60 кадрів/с). */
  _onWheel(event) {
    if (!this.projection) return;
    event.preventDefault();
    let delta = event.deltaY;
    if (event.deltaMode === 1) delta *= 16;
    else if (event.deltaMode === 2) delta *= this.height;
    delta = clamp(delta, -240, 240);
    if (!delta) return;

    const rect = this.svg.node().getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    const current = this.transform;
    const prevTarget = this._wheelTarget || current;
    const k = clamp(prevTarget.k * Math.exp(-delta * WHEEL_STEP), ZOOM_MIN, ZOOM_MAX);
    // Точка під курсором лишається нерухомою.
    const worldX = (px - current.x) / current.k;
    const worldY = (py - current.y) / current.k;
    if (k === prevTarget.k && !this._wheelTarget) return;
    this._wheelTarget = this._constrain(zoomIdentity.translate(px - worldX * k, py - worldY * k).scale(k));
    this._beginZoom();
    this._cancelMotion(false);
    if (this._wheelRaf == null) {
      this._wheelLast = 0;
      this._wheelRaf = requestAnimationFrame((now) => this._stepWheel(now));
    }
  }

  _stepWheel(now) {
    this._wheelRaf = null;
    const target = this._wheelTarget;
    if (!target || this._destroyed) return;
    const dt = this._wheelLast ? Math.min(48, now - this._wheelLast) : 16;
    this._wheelLast = now;
    const alpha = !this.motionEnabled || prefersReducedMotion() ? 1 : 1 - Math.exp(-dt / WHEEL_SMOOTH_MS);

    const cur = this.transform;
    let nx = cur.x + (target.x - cur.x) * alpha;
    let ny = cur.y + (target.y - cur.y) * alpha;
    let nk = cur.k + (target.k - cur.k) * alpha;
    const close =
      Math.abs(target.k - nk) < 0.0006 && Math.abs(target.x - nx) < 0.35 && Math.abs(target.y - ny) < 0.35;
    if (close) {
      nx = target.x;
      ny = target.y;
      nk = target.k;
    }

    this.svg.call(this.zoomBehavior.transform, zoomIdentity.translate(nx, ny).scale(nk));

    if (close) {
      this._wheelTarget = null;
      this._finishZoom();
    } else {
      this._wheelRaf = requestAnimationFrame((next) => this._stepWheel(next));
    }
  }

  _constrain(transform) {
    return this.zoomBehavior.constrain()(
      transform, [[0, 0], [this.width, this.height]], this.zoomBehavior.translateExtent(),
    );
  }

  _beginZoom() {
    if (this._moving) return;
    this._moving = true;
    this._hoveredSettlement = null;
    this.container.parentElement?.classList.add('is-moving');
    this.handlers.onZoomStart?.();
  }

  /** Завершення руху камери: оновлюємо підписи та повідомляємо інтерфейс. */
  _finishZoom() {
    this._moving = false;
    this._buttonZoom = null;
    this.container.parentElement?.classList.remove('is-moving');
    if (this._labelsRefreshRaf != null) cancelAnimationFrame(this._labelsRefreshRaf);
    this._labelsRefreshRaf = null;
    this._updateSettlementLabels();
    this.handlers.onZoomEnd?.(this.transform.k);
  }

  /** Скасувати активні анімації камери. */
  _cancelMotion(cancelWheel = true) {
    this._buttonZoom = null;
    if (this._motionRaf != null) {
      cancelAnimationFrame(this._motionRaf);
      this._motionRaf = null;
    }
    if (cancelWheel && this._wheelRaf != null) {
      cancelAnimationFrame(this._wheelRaf);
      this._wheelRaf = null;
    }
    if (cancelWheel) this._wheelTarget = null;
  }

  _stopMotion() {
    this._cancelMotion(true);
  }

  _resize() {
    if (this._destroyed) return;
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(280, Math.round(rect.width));
    const height = Math.max(280, Math.round(rect.height));
    if (width === this.width && height === this.height && this.projection) return;

    const center = this.projection && this.transform.k > 1
      ? this.projection.invert(this.transform.invert([this.width / 2, this.height / 2]))
      : null;
    this._stopMotion();
    if (this._gestureRaf != null) cancelAnimationFrame(this._gestureRaf);
    this._gestureRaf = null;
    this.width = width;
    this.height = height;
    this.svg.attr('width', width).attr('height', height).attr('viewBox', `0 0 ${width} ${height}`);

    const compact = width < 560;
    const padX = compact ? 12 : Math.max(26, width * 0.065);
    const padTop = compact ? 18 : 34;
    const padBottom = compact ? 16 : 26;

    this.projection = geoMercator().fitExtent(
      [
        [padX, padTop],
        [width - padX, height - padBottom],
      ],
      this._zonesCollection,
    );
    this._geoPath = geoPath(this.projection);

    // Оновлюємо контури зон і кеш меж для фокусування
    this._zoneSelection.attr('d', this._geoPath);
    this._water.attr('d',this._geoPath(water));
    this._borders.attr('d',this._geoPath(borders));
    this._zoneBounds.clear();
    for (const feature of this.zones) {
      const bounds = this._geoPath.bounds(feature);
      this._zoneBounds.set(feature.properties.id, bounds);
    }

    // Обмеження панорамування: карта не може «поїхати» геть за екран
    const marginX = width * 0.1;
    const marginY = height * 0.1;
    this.zoomBehavior.translateExtent([
      [-marginX, -marginY],
      [width + marginX, height + marginY],
    ]);
    this.zoomBehavior.extent([
      [0, 0],
      [width, height],
    ]);

    // Базові (немасштабовані) координати підписів кешуємо, щоб зум не викликав проєкцію щоразу.
    for (const item of this._cityEls) {
      const point = this.projection([item.city.lon, item.city.lat]);
      if (point) {
        item.bx = point[0];
        item.by = point[1];
      }
    }
    for (const item of this._landmarkEls) {
      const point = this.projection([item.item.lon, item.item.lat]);
      if (point) {
        item.bx = point[0];
        item.by = point[1];
      }
    }

    this._buildSettlementIndex();

    // Перераховуємо геометрію траєкторій і масштаб для радіусів невизначеності
    for (const entry of this._targets.values()) {
      const base = this.projection([entry.track.lon, entry.track.lat]);
      if (base) {
        entry.baseX = base[0];
        entry.baseY = base[1];
      }
      entry.pxPerKm = this._kmToPixels(entry.track.lat, entry.track.lon);
      entry.trajectorySignature = '';
      this._updateTrajectory(entry);
      this._updateForecast(entry);
    }

    let view = zoomIdentity;
    if (center) {
      const [x, y] = this.projection(center);
      const k = this.transform.k;
      view = this._constrain(zoomIdentity.translate(width / 2 - x * k, height / 2 - y * k).scale(k));
    }
    this.svg.call(this.zoomBehavior.transform, view);
    this._finishZoom();
  }

  // ─────────────────────────── Населені пункти ───────────────────────────

  setSettlements(data) {
    if (this._destroyed || !data) return;
    this.settlements = data;
    this._buildSettlementIndex();
    this._scheduleSettlementRefresh();
  }

  /** Проєктує населені пункти в базові координати та складає просторовий індекс. */
  _buildSettlementIndex() {
    this._settlementGrid = new Map();
    this._settlementTotal = 0;
    const raw = this.settlements;
    if (!this.projection || !raw || !Array.isArray(raw.items)) return;
    const kinds = Array.isArray(raw.kinds) ? raw.kinds : [];
    const oblasts = Array.isArray(raw.oblasts) ? raw.oblasts : [];
    const districts = Array.isArray(raw.districts) ? raw.districts : [];
    const cityPoints = new Map(this.cities.map((city) => [city.name, city]));
    const grid = this._settlementGrid;
    const cell = SETTLEMENT_GRID_CELL;

    for (const row of raw.items) {
      if (!Array.isArray(row) || row.length < 5) continue;
      const [name, lat, lon, pop, kindIdx, oblastIdx, districtIdx] = row;
      // Міста вже мають власні підписи з CITIES — не дублюємо їх.
      const city = cityPoints.get(name);
      if (city && Math.abs(city.lat - lat) < 0.15 && Math.abs(city.lon - lon) < 0.2) {
        continue;
      }
      const point = this.projection([lon, lat]);
      if (!point) continue;
      const bx = point[0];
      const by = point[1];
      const item = {
        name,
        lat,
        lon,
        pop: Number(pop) || 0,
        kindIdx: Number(kindIdx) || 0,
        kind: kinds[kindIdx] || 'село',
        oblast: oblastIdx >= 0 ? oblasts[oblastIdx] || '' : '',
        district: districtIdx >= 0 ? districts[districtIdx] || '' : '',
        bx,
        by,
      };
      const key = `${Math.floor(bx / cell)}:${Math.floor(by / cell)}`;
      let bucket = grid.get(key);
      if (!bucket) {
        bucket = [];
        grid.set(key, bucket);
      }
      bucket.push(item);
    }
    for (const bucket of grid.values()) {
      bucket.sort((a, b) => b.pop - a.pop || b.kindIdx - a.kindIdx || a.name.localeCompare(b.name, 'uk'));
    }
    for (const bucket of grid.values()) this._settlementTotal += bucket.length;
  }

  _scheduleSettlementRefresh() {
    if (this._destroyed || this._labelsRefreshRaf != null) return;
    this._labelsRefreshRaf = requestAnimationFrame(() => {
      this._labelsRefreshRaf = null;
      if (!this._destroyed && !this._moving) this._updateSettlementLabels();
    });
  }

  /**
   * Показує підписи населених пунктів за поточного масштабу:
   * поріг населення залежить від зуму, а перетин підписів (між собою, містами,
   * цілями та елементами HUD) прибирається жадібним відбором.
   */
  _updateSettlementLabels() {
    this._lastLabelsAt = performance.now();
    const pool = this._settlementPool;
    if (!pool.length) return;

    const hideAll = () => {
      for (let i = 0; i < this._settlementActive; i++) {
        const node = pool[i];
        if (node.g.style.display !== 'none') node.g.style.display = 'none';
        node.item = null;
      }
      this._settlementActive = 0;
      if (this._hoveredSettlement) {
        this._hoveredSettlement = null;
        this.handlers.onSettlementLeave?.();
      }
    };

    const t = this.transform;
    const k = t.k;
    if (!this.projection || !this._settlementGrid.size || k < SETTLEMENT_MIN_ZOOM || this.svg.classed('is-hide-settlements')) {
      hideAll();
      return;
    }

    const minPop = settlementMinPopulation(k);
    const cell = SETTLEMENT_GRID_CELL;
    const margin = 48;
    const gx0 = Math.floor((0 - margin - t.x) / k / cell);
    const gx1 = Math.floor((this.width + margin - t.x) / k / cell);
    const gy0 = Math.floor((0 - margin - t.y) / k / cell);
    const gy1 = Math.floor((this.height + margin - t.y) / k / cell);
    const candidates = [];
    for (let gx = gx0; gx <= gx1; gx += 1) {
      for (let gy = gy0; gy <= gy1; gy += 1) {
        const bucket = this._settlementGrid.get(`${gx}:${gy}`);
        if (!bucket) continue;
        for (const item of bucket) {
          if (item.pop < minPop) break;
          const x = item.bx * k + t.x;
          const y = item.by * k + t.y;
          if (x >= -30 && x <= this.width + 30 && y >= -18 && y <= this.height + 18) candidates.push(item);
        }
      }
    }
    candidates.sort((a, b) => b.pop - a.pop || b.kindIdx - a.kindIdx);

    // Зарезервовані прямокутники (у пікселях екрана): HUD, міста, орієнтири, цілі.
    const boxes = [];
    const addBox = (x0, y0, x1, y1, pad = 2) => {
      boxes.push({ x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad });
    };
    const collides = (b) => {
      for (const p of boxes) {
        if (b.x0 < p.x1 && b.x1 > p.x0 && b.y0 < p.y1 && b.y1 > p.y0) return true;
      }
      return false;
    };

    // Елементи інтерфейсу поверх карти.
    addBox(0, 0, Math.min(this.width, 340), 68, 0);
    addBox(this.width - 74, 0, this.width, 74, 0);
    addBox(0, this.height - 76, this.width, this.height, 0);
    if (this.width > 960) addBox(0, Math.max(0, this.height - 194), 190, this.height - 76, 0);
    addBox(this.width - 76, Math.max(0, this.height - 306), this.width, this.height, 0);

    for (const { city, bx, by } of this._cityEls) {
      if (bx == null || by == null) continue;
      const priority = city.priority || 3;
      if (priority === 2 && k < 1.25) continue;
      if (priority === 3 && k < 1.9) continue;
      const cx = bx * k + t.x;
      const cy = by * k + t.y;
      addBox(cx - 5, cy - 5, cx + 5, cy + 5, 0);
      const fontSize = city.capital ? 13 : 11;
      const width = city.name.length * fontSize * 0.63 + 6;
      const dx = city.dx ?? 0;
      const dy = city.dy ?? -12;
      const left =
        city.anchor === 'start' ? cx + dx : city.anchor === 'end' ? cx + dx - width : cx + dx - width / 2;
      addBox(left, cy + dy - fontSize, left + width, cy + dy + 3, 0);
    }

    for (const { item, bx, by } of this._landmarkEls) {
      if (bx == null || by == null) continue;
      const cx = bx * k + t.x;
      const cy = by * k + t.y;
      const width = item.name.length * 8.5;
      addBox(cx - width / 2, cy - 7, cx + width / 2, cy + 7, 0);
    }

    for (const entry of this._targets.values()) {
      if (entry.el.style.display === 'none' || entry._sx == null) continue;
      addBox(entry._sx - 18, entry._sy - 18, entry._sx + 18, entry._sy + 18, 0);
    }

    let used = 0;
    // На вузьких екранах обмежуємо кількість підписів, щоб не перевантажувати карту.
    const maxLabels = Math.min(pool.length, this.width < 560 ? 48 : this.width < 960 ? 80 : pool.length);
    for (const item of candidates) {
      if (used >= maxLabels) break;
      const sx = item.bx * k + t.x;
      const sy = item.by * k + t.y;
      const kindIdx = item.kindIdx;
      const fontSize = SETTLEMENT_FONT_PX[kindIdx] ?? SETTLEMENT_FONT_PX[0];
      // Ширина з запасом під кирилицю; рамка перевірки охоплює і hit-прямокутник,
      // і сам текст із полями, щоб сусідні підписи мали візуальний зазор.
      const textWidth = item.name.length * fontSize * 0.62;
      const hitWidth = Math.max(24, 14 + textWidth);
      const box = { x0: sx - 8, y0: sy - 11, x1: sx - 5 + hitWidth + 3, y1: sy + 11 };
      if (collides(box)) continue;
      boxes.push(box);

      const node = pool[used];
      used += 1;
      node.g.setAttribute('transform', `translate(${sx.toFixed(1)},${sy.toFixed(1)})`);
      if (node.item === item) continue;
      if (node === this._hoveredSettlement) {
        this._hoveredSettlement = null;
        this.handlers.onSettlementLeave?.();
      }
      const variant = kindIdx === 2 ? 'city' : kindIdx === 1 ? 'town' : 'village';
      node.g.setAttribute('class', `settlement-label settlement-label--${variant}`);
      node.g.style.display = '';
      node.dot.setAttribute('r', kindIdx === 2 ? '2.1' : kindIdx === 1 ? '1.7' : '1.35');
      node.text.textContent = item.name;
      node.hit.setAttribute('width', hitWidth.toFixed(0));
      node.item = item;
      node.bx = item.bx;
      node.by = item.by;
    }

    for (let index = used; index < this._settlementActive; index += 1) {
      const node = pool[index];
      if (node.g.style.display !== 'none') node.g.style.display = 'none';
      node.item = null;
    }
    this._settlementActive = used;
    if (
      this._hoveredSettlement &&
      (!this._hoveredSettlement.item || this._hoveredSettlement.g.style.display === 'none')
    ) {
      this._hoveredSettlement = null;
      this.handlers.onSettlementLeave?.();
    }
  }

  _kmToPixels(lat, lon) {
    try {
      const a = this.projection([lon, lat]);
      const b = this.projection(destinationPoint([lat, lon], 90, 20).reverse());
      if (!a || !b) return 0.25;
      return Math.hypot(b[0] - a[0], b[1] - a[1]) / 20;
    } catch {
      return 0.25;
    }
  }

  /** Застосовує поточний transform до геометрії та оверлеїв (синхронно, без d3-обгортки). */
  _applyTransformNow() {
    if (!this.projection) return;
    const t = this.transform;
    const k = t.k;
    const tx = t.x;
    const ty = t.y;
    this._geoNode.setAttribute('transform', `translate(${tx},${ty}) scale(${k})`);
    const tier = k * this.width >= 1240 || k >= 1.9 ? '3' : k * this.width >= 760 || k >= 1.25 ? '2' : '1';
    if (this._zoomTier !== tier) {
      this._zoomTier = tier;
      this.svg.node().setAttribute('data-zoom-tier', tier);
    }
    const zoomLabel = `${k.toFixed(1)}:${tier}:${k >= 2.6}:${k >= 3.5}`;
    if (this._zoomLabel !== zoomLabel) {
      this._zoomLabel = zoomLabel;
      this.handlers.onZoomChange?.(k, tier);
    }

    for (const item of this._cityEls) {
      if (item.bx == null) continue;
      const x = item.bx * k + tx;
      const y = item.by * k + ty;
      item.g.node().setAttribute('transform', `translate(${x.toFixed(2)},${y.toFixed(2)})`);
    }

    for (const item of this._landmarkEls) {
      if (item.bx == null) continue;
      const x = item.bx * k + tx;
      const y = item.by * k + ty;
      item.g.node().setAttribute('transform', `translate(${x.toFixed(2)},${y.toFixed(2)})`);
    }

    for (let i = 0; i < this._settlementActive; i++) {
      const node = this._settlementPool[i];
      node.g.setAttribute(
        'transform',
        `translate(${(node.bx * k + tx).toFixed(1)},${(node.by * k + ty).toFixed(1)})`,
      );
    }

    for (const entry of this._targets.values()) {
      this._positionTarget(entry);
      if (this._forecastZoom !== k) this._positionForecastMarker(entry);
    }
    this._forecastZoom = k;

    // Під час руху камери підписи населених пунктів перебудовуємо не частіше ніж раз на ~200 мс.
    if (this._moving && this._settlementGrid.size && (this._settlementActive || k >= SETTLEMENT_MIN_ZOOM)) {
      const now = performance.now();
      if (now - this._lastLabelsAt >= 200 || (this._settlementActive && k < SETTLEMENT_MIN_ZOOM)) this._updateSettlementLabels();
    }
  }

  _positionOverlay() {
    this._applyTransformNow();
  }

  /**
   * Позиціонує маркер цілі. Для нерухомих цілей використовує закешовану проєкцію,
   * для анімованих — перепроєктовує поточну інтерпольовану точку.
   */
  _positionTarget(entry, { skipHidden = true } = {}) {
    if (!this.projection) return;
    if (skipHidden && entry.el.style.display === 'none') return;
    const t = this.transform;
    let bx = entry.baseX;
    let by = entry.baseY;
    if (entry.animStart != null) {
      const base = this.projection([entry.displayLon, entry.displayLat]);
      if (!base) return;
      bx = base[0];
      by = base[1];
    }
    if (bx == null || by == null) return;
    const x = (bx * t.k + t.x).toFixed(2);
    const y = (by * t.k + t.y).toFixed(2);
    const posKey = `${x},${y}`;
    if (entry._posKey !== posKey) {
      entry._posKey = posKey;
      entry.el.setAttribute('transform', `translate(${x},${y})`);
    }

    const pxPerKm = entry.pxPerKm || 0.25;
    entry._sx = Number(x);
    entry._sy = Number(y);
    const uncertaintyPx = clamp(entry.track.uncertaintyKm * pxPerKm * t.k, 11, 360);
    const isRegion = entry.track.displayClass === 'region_signal';
    const ringRadius = isRegion ? Math.max(uncertaintyPx, 16) : Math.max(uncertaintyPx, 10);
    const ringKey = ringRadius.toFixed(1);
    if (entry._ringKey !== ringKey) {
      entry._ringKey = ringKey;
      entry.ring.setAttribute('r', ringKey);
    }
    const pulseRadius = (isRegion ? Math.max(ringRadius * 0.92, 13) : 12).toFixed(1);
    if (entry._pulseKey !== pulseRadius) {
      entry._pulseKey = pulseRadius;
      entry.pulse.setAttribute('r', pulseRadius);
    }
  }

  // ─────────────────────────── Тривоги ───────────────────────────

  /** @param {Record<string, {level: 'red'|'yellow'|'none'}>} zoneStates */
  setAlerts(zoneStates) {
    const states = zoneStates || {};
    let anyChange = false;
    for (const zone of this.zones) {
      const { id } = zone.properties;
      const level = states[id]?.level === 'red' || states[id]?.level === 'yellow' ? states[id].level : 'none';
      anyChange = anyChange || this.zoneLevels.get(id) !== level;
      this.zoneLevels.set(id, level);
    }
    if (!anyChange) return;
    this._zoneSelection.attr('class', (d) => {
      const level = this.zoneLevels.get(d.properties.id) || 'none';
      const selected = this.selectedZoneIds.has(d.properties.id) ? ' is-selected' : '';
      return `zone zone--${level}${selected}`;
    });
  }

  /** Виділяє одну зону (або знімає виділення, якщо null). */
  setSelectedZone(zoneId) {
    this.setSelectedZones(zoneId ? [zoneId] : []);
  }

  /** Виділяє кілька зон (наприклад, усі райони області). */
  setSelectedZones(zoneIds) {
    this.selectedZoneIds = new Set(Array.isArray(zoneIds) ? zoneIds : []);
    this._zoneSelection.classed('is-selected', (d) => this.selectedZoneIds.has(d.properties.id));
  }

  // ─────────────────────────── Цілі ───────────────────────────

  /**
   * @param {Array} tracks — нормалізовані треки з /api/tracks
   */
  setTracks(tracks) {
    const list = Array.isArray(tracks) ? tracks : [];
    const seen = new Set();
    const now = performance.now();
    const reduced = prefersReducedMotion() || this.motionEnabled === false;

    for (const track of list) {
      seen.add(track.id);
      let entry = this._targets.get(track.id);

      if (!entry) {
        entry = this._createTarget(track);
        entry.displayLat = track.lat;
        entry.displayLon = track.lon;
        entry.fromLat = track.lat;
        entry.fromLon = track.lon;
        entry.pxPerKm = this._kmToPixels(track.lat, track.lon);
        const base = this.projection?.([track.lon, track.lat]);
        if (base) {
          entry.baseX = base[0];
          entry.baseY = base[1];
        }
        this._targets.set(track.id, entry);
        this._updateTargetVisual(entry);
        this._updateTrajectory(entry);
        this._updateForecast(entry);
        this._positionTarget(entry);
        continue;
      }

      const radiusChanged = entry.track.uncertaintyKm !== track.uncertaintyKm || entry.track.displayClass !== track.displayClass;
      const latChanged = entry.targetLat !== track.lat || entry.targetLon !== track.lon;
      entry.track = track;

      if (latChanged) {
        // Плавно переміщуємо маркер лише між двома отриманими позиціями джерела.
        const current = this._currentPosition(entry, now);
        entry.fromLat = current.lat;
        entry.fromLon = current.lon;
        entry.targetLat = track.lat;
        entry.targetLon = track.lon;
        entry.animDuration = ANIM_MS;
        entry.pxPerKm = this._kmToPixels(track.lat, track.lon);
        const base = this.projection?.([track.lon, track.lat]);
        if (base) {
          entry.baseX = base[0];
          entry.baseY = base[1];
        }
        if (reduced) this._snapTarget(entry);
        else this._startAnimation(entry, now);
      } else if (radiusChanged) {
        this._positionTarget(entry);
      }
      this._updateTargetVisual(entry);
      this._updateTrajectory(entry);
      this._updateForecast(entry);
    }

    // Треки, яких більше немає в джерелі, зникають з карти.
    for (const [id, entry] of this._targets) {
      if (seen.has(id)) continue;
      this._cancelAnimation(entry);
      entry.el.remove();
      entry.trajectoryEl.remove();
      entry.forecastEl.remove();
      this._targets.delete(id);
    }
    this._scheduleSettlementRefresh();
  }

  _currentPosition(entry, now) {
    if (entry.animStart == null || entry.targetLat == null) {
      return { lat: entry.displayLat, lon: entry.displayLon };
    }
    const elapsed = now - entry.animStart;
    if (elapsed >= entry.animDuration) return { lat: entry.targetLat, lon: entry.targetLon };
    const t = easeOutCubic(clamp(elapsed / entry.animDuration, 0, 1));
    return {
      lat: entry.fromLat + (entry.targetLat - entry.fromLat) * t,
      lon: entry.fromLon + (entry.targetLon - entry.fromLon) * t,
    };
  }

  // Усі активні маркери використовують один кадр і спільний час.
  _startAnimation(entry, now) {
    entry.animStart = now;
    this._animating.add(entry);
    if (this._targetFrame == null) this._targetFrame = requestAnimationFrame(this._stepTargets);
  }

  _stepTargets = (now) => {
    this._targetFrame = null;
    if (this._destroyed) return;
    for (const entry of this._animating) {
      if (now - entry.animStart >= entry.animDuration) {
        this._snapTarget(entry);
        continue;
      }
      const position = this._currentPosition(entry, now);
      entry.displayLat = position.lat;
      entry.displayLon = position.lon;
      this._positionTarget(entry);
    }
    if (this._animating.size) this._targetFrame = requestAnimationFrame(this._stepTargets);
  };

  _snapTarget(entry) {
    this._cancelAnimation(entry);
    entry.displayLat = entry.targetLat;
    entry.displayLon = entry.targetLon;
    this._positionTarget(entry);
  }

  _cancelAnimation(entry) {
    this._animating.delete(entry);
    entry.animStart = null;
    if (!this._animating.size && this._targetFrame != null) {
      cancelAnimationFrame(this._targetFrame);
      this._targetFrame = null;
    }
  }

  _createTarget(track) {
    const meta = targetTypeMeta(track.type);
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', `target target--${track.type} is-entering`);
    g.setAttribute('data-id', track.id);
    g.setAttribute('tabindex', '0');
    g.setAttribute('role', 'button');
    g.style.setProperty('--target-color', meta.color);
    g.style.setProperty('--target-glow', meta.glow);

    const inner = document.createElementNS(SVG_NS, 'g');
    inner.setAttribute('class', 'target__inner');
    g.appendChild(inner);

    // Темна підкладка під моделлю: силует читається навіть на яскраво-червоних зонах.
    const plate = document.createElementNS(SVG_NS, 'circle');
    plate.setAttribute('class', 'target__plate');
    plate.setAttribute('r', '13.5');
    inner.appendChild(plate);

    const halo = document.createElementNS(SVG_NS, 'circle');
    halo.setAttribute('class', 'target__halo');
    halo.setAttribute('r', '21');
    inner.appendChild(halo);

    const pulse = document.createElementNS(SVG_NS, 'circle');
    pulse.setAttribute('class', 'target__pulse');
    inner.appendChild(pulse);

    const ring = document.createElementNS(SVG_NS, 'circle');
    ring.setAttribute('class', 'target__ring');
    inner.appendChild(ring);

    const body = document.createElementNS(SVG_NS, 'g');
    body.setAttribute('class', 'target__body');
    inner.appendChild(body);

    const glyph = document.createElementNS(SVG_NS, 'g');
    glyph.setAttribute('class', 'target__glyph');
    glyph.setAttribute('fill', meta.color);
    body.appendChild(glyph);

    const badge = document.createElementNS(SVG_NS, 'g');
    badge.setAttribute('class', 'target__badge');
    const badgeCircle = document.createElementNS(SVG_NS, 'circle');
    badgeCircle.setAttribute('r', '9');
    badge.appendChild(badgeCircle);
    const badgeText = document.createElementNS(SVG_NS, 'text');
    badgeText.setAttribute('text-anchor', 'middle');
    badgeText.setAttribute('dy', '3.2');
    badge.appendChild(badgeText);
    inner.appendChild(badge);

    this._targetsLayer.node().appendChild(g);

    const trajectoryEl = document.createElementNS(SVG_NS, 'path');
    trajectoryEl.setAttribute('class', 'trajectory');
    trajectoryEl.setAttribute('vector-effect', 'non-scaling-stroke');
    this._trajectoriesLayer.node().appendChild(trajectoryEl);

    // Прогноз руху: пунктирна лінія + кінцева точка + підпис (лише для обраної цілі).
    const forecastEl = document.createElementNS(SVG_NS, 'g');
    forecastEl.setAttribute('class', 'forecast');
    forecastEl.setAttribute('aria-hidden', 'true');
    forecastEl.style.display = 'none';
    const forecastPath = document.createElementNS(SVG_NS, 'path');
    forecastPath.setAttribute('class', 'forecast__path');
    forecastPath.setAttribute('vector-effect', 'non-scaling-stroke');
    const forecastDot = document.createElementNS(SVG_NS, 'circle');
    forecastDot.setAttribute('class', 'forecast__dot');
    forecastDot.setAttribute('r', '2.6');
    forecastDot.setAttribute('vector-effect', 'non-scaling-stroke');
    const forecastLabel = document.createElementNS(SVG_NS, 'text');
    forecastLabel.setAttribute('class', 'forecast__label');
    forecastLabel.setAttribute('text-anchor', 'middle');
    forecastLabel.setAttribute('dy', '-9');
    const forecastMarker = document.createElementNS(SVG_NS, 'g');
    forecastMarker.append(forecastDot, forecastLabel);
    forecastEl.append(forecastPath, forecastMarker);
    this._forecastLayer.node().appendChild(forecastEl);

    const entry = {
      id: track.id,
      track,
      el: g,
      inner,
      halo,
      pulse,
      ring,
      plate,
      body,
      glyph,
      badge,
      badgeText,
      trajectoryEl,
      forecastEl,
      forecastPath,
      forecastMarker,
      forecastLabel,
      forecastSignature: '',
      displayLat: track.lat,
      displayLon: track.lon,
      targetLat: track.lat,
      targetLon: track.lon,
      fromLat: track.lat,
      fromLon: track.lon,
      animStart: null,
      animDuration: ANIM_MS,
      pxPerKm: 0.25,
      glyphSignature: '',
      trajectorySignature: '',
    };

    try {
      // Анімація появи; прибрати клас, щоб не заважав hover-ефектам.
      setTimeout(() => g.classList.remove('is-entering'), 520);
    } catch {
      /* ignore */
    }

    // На дотику підказка цілі не потрібна: тап одразу вибирає ціль.
    g.addEventListener('pointerenter', (event) => {
      if (event.pointerType !== 'touch') this.handlers.onTargetHover?.(entry.track, event);
    });
    g.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'touch') this.handlers.onTargetHover?.(entry.track, event);
    });
    g.addEventListener('pointerleave', (event) => {
      if (event.pointerType !== 'touch') this.handlers.onTargetLeave?.(entry.track, event);
    });
    g.addEventListener('click', (event) => {
      event.stopPropagation();
      this.handlers.onTargetClick?.(entry.track, event);
    });
    g.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        this.handlers.onTargetClick?.(entry.track, event);
      }
    });

    return entry;
  }

  _updateTargetVisual(entry) {
    const { track, el, glyph, badge, badgeText, body } = entry;
    const meta = targetTypeMeta(track.type);
    // Не переписуємо SVG під час опитування без візуальних змін.
    const hiddenByType = Boolean(this.visibleTypes && !this.visibleTypes.has(track.type));
    const visual = [track.type, track.directional, track.heading, track.count, track.lowConfidence,
      track.displayClass, track.trackState, hiddenByType, track.place];
    if (entry.visual && visual.every((value, index) => value === entry.visual[index])) return;
    entry.visual = visual;
    el.style.setProperty('--target-color', meta.color);
    el.style.setProperty('--target-glow', meta.glow);

    const directional = track.directional && track.type !== 'fpv';
    const signature = `${track.type}:${directional ? 'dir' : 'neutral'}`;
    if (entry.glyphSignature !== signature) {
      entry.glyphSignature = signature;
      glyph.innerHTML = targetGlyphMarkup(track.type, directional);
      glyph.setAttribute('fill', meta.color);
    }

    const classNames = ['target', `target--${track.type}`];
    if (track.type === 'fpv' || track.type === 'unknown') classNames.push('target--always-plain');
    if (track.lowConfidence) classNames.push('is-low-confidence');
    if (track.displayClass === 'region_signal') classNames.push('is-region-signal');
    if (track.trackState === 'extrapolated') classNames.push('is-extrapolated');
    if (this.visibleTypes && !this.visibleTypes.has(track.type)) classNames.push('is-hidden');
    if (this.selectedTargetId === track.id) classNames.push('is-selected');
    if (el.classList.contains('is-entering')) classNames.push('is-entering');
    el.setAttribute('class', classNames.join(' '));

    if (directional && track.heading != null) {
      body.setAttribute('transform', `rotate(${track.heading.toFixed(1)})`);
    } else {
      body.removeAttribute('transform');
    }

    if (track.count > 1) {
      badge.style.display = '';
      badgeText.textContent = track.count > 99 ? '99+' : String(track.count);
      badge.setAttribute('transform', 'translate(14,-14)');
      badgeText.style.fontSize = track.count > 99 ? '7.5px' : '';
    } else {
      badge.style.display = 'none';
    }

    el.setAttribute('aria-label', `${meta.label}, ${track.count > 1 ? `${track.count} од.` : '1 ціль'}, ${track.place}`);

    entry.trajectoryEl.style.setProperty('--trajectory-color', meta.color);
    entry.trajectoryEl.style.display = hiddenByType ? 'none' : '';
    if (hiddenByType) entry.forecastEl.style.display = 'none';
    entry.forecastEl.style.setProperty('--forecast-color', meta.color);
    const display = hiddenByType ? 'none' : '';
    if (entry.el.style.display !== display) {
      entry.el.style.display = display;
      if (!hiddenByType) {
        entry._posKey = null;
        this._positionTarget(entry);
      }
    }
  }

  _updateTrajectory(entry) {
    const { track, trajectoryEl } = entry;
    const points = track.trajectory || [];
    if (!Array.isArray(points) || points.length < 2 || !this.projection) {
      if (entry.trajectorySignature !== '') {
        entry.trajectorySignature = '';
        trajectoryEl.removeAttribute('d');
      }
      return;
    }
    const signature = `${track.type}:${track.lowConfidence}:${points.join(';')}`;
    if (entry.trajectorySignature === signature) return;
    entry.trajectorySignature = signature;

    const projected = [];
    for (const [lat, lon] of points) {
      const p = this.projection([lon, lat]);
      if (p) projected.push(`${p[0].toFixed(1)},${p[1].toFixed(1)}`);
    }
    if (projected.length < 2) {
      trajectoryEl.removeAttribute('d');
      return;
    }
    // Малюємо історію як є (декоративно), без стрілок і без вигаданих точок.
    trajectoryEl.setAttribute('d', `M${projected.join('L')}`);
    trajectoryEl.setAttribute('class', `trajectory trajectory--${track.type}${track.lowConfidence ? ' is-low-confidence' : ''}`);
  }

  _positionForecastMarker(entry) {
    if (!entry.forecastSignature) return;
    // Компенсуємо масштаб карти лише для точки та підпису в кінці пунктиру.
    entry.forecastMarker.setAttribute('transform', `translate(${entry.forecastEnd}) scale(${1 / this.transform.k})`);
  }

  /**
   * Прогноз руху для цілі (пунктир). Будується лише за курсом і швидкістю джерела;
   * якщо даних немає або прогноз вимкнено (0) — лінія не малюється.
   */
  _updateForecast(entry) {
    const { track, forecastEl, forecastPath, forecastLabel } = entry;
    const meta = targetTypeMeta(track.type);
    const minutes = normalizeForecastMinutes(this.forecastMinutes, DEFAULT_FORECAST_MINUTES);
    const hiddenByType = Boolean(this.visibleTypes && !this.visibleTypes.has(track.type));
    const hide = () => {
      entry.forecastSignature = '';
      forecastPath.removeAttribute('d');
      forecastLabel.textContent = '';
      forecastEl.style.display = 'none';
    };
    if (!minutes || hiddenByType || !this.projection) {
      hide();
      return;
    }
    const forecast = computeTrackForecast(track, { minutes, stepMinutes: Math.max(1, Math.round(minutes / 5)) });
    if (!forecast) {
      hide();
      return;
    }
    forecastEl.style.display = '';
    forecastEl.style.setProperty('--forecast-color', meta.color);
    const selected = this.selectedTargetId === track.id;
    forecastEl.setAttribute(
      'class',
      `forecast forecast--${track.type}${track.lowConfidence ? ' is-low-confidence' : ''}${selected ? ' is-selected' : ''}`,
    );
    const signature = `${track.id}:${track.lat},${track.lon}:${forecast.heading}:${forecast.speedKmh}:${minutes}:${track.lowConfidence ? 'low' : 'ok'}:${this.width}x${this.height}`;
    if (entry.forecastSignature === signature) return;
    entry.forecastSignature = signature;
    const projected = [];
    for (const point of forecast.points) {
      const xy = this.projection([point.lon, point.lat]);
      if (xy) projected.push(`${xy[0].toFixed(1)},${xy[1].toFixed(1)}`);
    }
    if (projected.length < 2) {
      hide();
      return;
    }
    forecastPath.setAttribute('d', `M${projected.join('L')}`);
    entry.forecastEnd = projected[projected.length - 1];
    this._positionForecastMarker(entry);
    forecastLabel.textContent = `Прогноз +${minutes} хв`;
  }

  /** Горизонт прогнозу в хвилинах: 0 — вимкнено, 5/10/15 — пунктир. */
  setForecastMinutes(minutes) {
    const next = normalizeForecastMinutes(minutes, DEFAULT_FORECAST_MINUTES);
    if (next === this.forecastMinutes) return;
    this.forecastMinutes = next;
    this.svg.classed('is-hide-forecasts', next <= 0);
    for (const entry of this._targets.values()) this._updateForecast(entry);
  }

  /** Вмикає/вимикає плавні анімації руху цілей (налаштування «Анімації інтерфейсу»). */
  setMotion(enabled) {
    this.motionEnabled = enabled !== false;
    if (!this.motionEnabled) {
      for (const entry of this._animating) this._snapTarget(entry);
    }
  }

  setVisibleTypes(typesSet) {
    this.visibleTypes = typesSet instanceof Set ? typesSet : null;
    for (const entry of this._targets.values()) {
      this._updateTargetVisual(entry);
      this._updateForecast(entry);
    }
    this._scheduleSettlementRefresh();
  }

  setSelectedTarget(id) {
    this.selectedTargetId = id || null;
    for (const entry of this._targets.values()) {
      const selected = entry.id === this.selectedTargetId;
      entry.el.classList.toggle('is-selected', selected);
      entry.forecastEl.classList.toggle('is-selected', selected);
    }
  }

  // ─────────────────────────── Навігація ───────────────────────────

  /** Плавний перехід камери на власному rAF-циклі (без важких d3-переходів). */
  _transitionTo(transform, duration = 700) {
    if (!this.projection) return;
    this._cancelMotion(true);
    const targetK = clamp(transform.k, ZOOM_MIN, ZOOM_MAX);
    const target = this._constrain(zoomIdentity.translate(transform.x, transform.y).scale(targetK));
    const done = () => {
      this._motionRaf = null;
      this._finishZoom();
    };
    if (!this.motionEnabled || prefersReducedMotion() || duration <= 0) {
      this.svg.call(this.zoomBehavior.transform, target);
      done();
      return;
    }
    this._beginZoom();
    const from = this.transform;
    const start = performance.now();
    // Інтерполюємо зсув і масштаб разом, щоб точка подвійного кліку не дрейфувала.
    const logRatio = Math.log(targetK / from.k);

    const step = (now) => {
      if (this._destroyed) {
        this._motionRaf = null;
        return;
      }
      const p = clamp((now - start) / duration, 0, 1);
      const e = easeOutCubic(p);
      if (p >= 1) {
        this.svg.call(this.zoomBehavior.transform, target);
        done();
        return;
      }
      const k = from.k * Math.exp(logRatio * e);
      const q = Math.abs(targetK - from.k) < 1e-6 ? e : (k - from.k) / (targetK - from.k);
      const x = from.x + (target.x - from.x) * q;
      const y = from.y + (target.y - from.y) * q;
      this.svg.call(this.zoomBehavior.transform, zoomIdentity.translate(x, y).scale(k));
      this._motionRaf = requestAnimationFrame(step);
    };
    this._motionRaf = requestAnimationFrame(step);
  }

  /** Плавно змінює масштаб навколо точки екрана. */
  _zoomAround(factor, px, py, duration = 240) {
    if (!this.projection) return;
    const cur = this.transform;
    const k = clamp(cur.k * factor, ZOOM_MIN, ZOOM_MAX);
    if (Math.abs(k - cur.k) < 0.0001) return;
    const x = px - (px - cur.x) * (k / cur.k);
    const y = py - (py - cur.y) * (k / cur.k);
    this._transitionTo({ x, y, k }, duration);
  }

  /** Наближає карту до однієї або кількох зон (район / область). */
  focusZones(zoneIds, { duration = 750 } = {}) {
    if (!this.projection) return;
    const ids = (zoneIds || []).filter((id) => this._zoneBounds.has(id));
    if (!ids.length) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const id of ids) {
      const [[x0, y0], [x1, y1]] = this._zoneBounds.get(id);
      minX = Math.min(minX, x0);
      minY = Math.min(minY, y0);
      maxX = Math.max(maxX, x1);
      maxY = Math.max(maxY, y1);
    }
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const fit = Math.min((this.width * 0.62) / bw, (this.height * 0.62) / bh);
    const k = clamp(fit, Math.max(1.25, this.transform.k), ids.length === 1 ? 4.2 : 5.5);
    const x = this.width / 2 - k * cx;
    const y = this.height / 2 - k * cy;
    this._transitionTo({ x, y, k }, duration);
  }

  focusPlace(lon,lat,k=8,duration=520) {
    const [x,y]=this.projection([lon,lat]);
    this._transitionTo({x:this.width/2-k*x,y:this.height/2-k*y,k},duration);
  }

  /** Наближає карту до цілі. */
  focusTrack(track) {
    if (!track || !this.projection) return;
    const base = this.projection([track.lon, track.lat]);
    if (!base) return;
    const k = clamp(Math.max(this.transform.k, 2.7), ZOOM_MIN, 5);
    const x = this.width / 2 - k * base[0];
    const y = this.height / 2 - k * base[1];
    this._transitionTo({ x, y, k }, 700);
  }

  zoomBy(factor, { duration = 240 } = {}) {
    if (!this.projection) return;
    const k = clamp((this._buttonZoom ?? this.transform.k) * factor, ZOOM_MIN, ZOOM_MAX);
    if (k === this._buttonZoom) return;
    if (Math.abs(k - this.transform.k) < 0.0001) {
      this._stopMotion();
      this._finishZoom();
      return;
    }
    this._zoomAround(k / this.transform.k, this.width / 2, this.height / 2, duration);
    if (this._motionRaf != null) this._buttonZoom = k;
  }

  /** Зсуває камеру на вказану відстань у пікселях екрана (клавіатурне панорамування). */
  panBy(dx, dy, { duration = 160 } = {}) {
    if (!this.projection) return;
    const cur = this.transform;
    const proposed = zoomIdentity.translate(cur.x + dx, cur.y + dy).scale(cur.k);
    const extent = [
      [0, 0],
      [this.width, this.height],
    ];
    const constrained = this.zoomBehavior.constrain()(proposed, extent, this.zoomBehavior.translateExtent());
    this._transitionTo(constrained, duration);
  }

  resetView({ duration = 650 } = {}) {
    this._transitionTo({ x: 0, y: 0, k: 1 }, duration);
  }

  get zoomLevel() {
    return this.transform.k;
  }

  destroy() {
    this._destroyed = true;
    if (this._gestureRaf != null) cancelAnimationFrame(this._gestureRaf);
    this.container.parentElement?.classList.remove('is-moving');
    this._cancelMotion(true);
    if (this._labelsRefreshRaf != null) cancelAnimationFrame(this._labelsRefreshRaf);
    this._labelsRefreshRaf = null;
    this._abort?.abort();
    this._resizeObserver?.disconnect();
    for (const entry of this._targets.values()) this._cancelAnimation(entry);
    this._targets.clear();
    this.svg.remove();
  }
}

