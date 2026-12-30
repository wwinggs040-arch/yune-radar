import test from 'node:test';
import assert from 'node:assert/strict';
import { MapView } from '../src/map/MapView.js';

function node() {
  return { style: {}, setAttribute(key, value) { this[key] = value; }, remove() {} };
}

class TestMap extends MapView {
  _build() {}
  _bindZoom() {}
  _resize() { this.projection = ([x, y]) => [x * 2, y * 2]; }
  _scheduleSettlementRefresh() {}
  _updateTargetVisual() {}
  _updateForecast() {}
  _createTarget(track) {
    return {
      track, targetLat: track.lat, targetLon: track.lon, trajectorySignature: '',
      el: node(), pulse: node(), ring: node(), trajectoryEl: node(), forecastEl: node(),
    };
  }
}

function setup(t) {
  const frames = new Map();
  let count = 0;
  const stubs = {
    ResizeObserver: class { observe() {} },
    requestAnimationFrame(fn) { frames.set(++count, fn); return count; },
    cancelAnimationFrame(id) { frames.delete(id); },
  };
  for (const [key, value] of Object.entries(stubs)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    globalThis[key] = value;
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  return { map: new TestMap({ container: {}, zones: [] }), frames };
}

const first = { id: 'a', lat: 10, lon: 20, uncertaintyKm: 1 };
const next = { ...first, lat: 12, lon: 27 };

test('зміна позиції без анімації зберігається після масштабування', t => {
  const { map, frames } = setup(t);
  map.setMotion(false);
  map.setTracks([first]);
  map.setTracks([next]);
  const entry = map._targets.get('a');
  assert.equal(entry.el.transform, 'translate(54.00,24.00)');
  map.transform = { k: 10, x: -1, y: -2 };
  map._positionTarget(entry);
  assert.equal(entry.el.transform, 'translate(539.00,238.00)');
  assert.equal(frames.size, 0);
});

test('один кадр на всі маркери, без відскоку в кінці руху', t => {
  const { map, frames } = setup(t);
  const batch = track => Array.from({ length: 100 }, (_, id) => ({ ...track, id }));
  map.setTracks(batch(first));
  map.setTracks(batch(next));
  assert.equal(frames.size, 1);
  const [id, run] = frames.entries().next().value;
  frames.delete(id);
  run(performance.now() + 2000);
  assert.equal(frames.size, 0);
  for (const entry of map._targets.values()) assert.equal(entry.el.transform, 'translate(54.00,24.00)');
  map.setTracks(batch(first));
  map.setMotion(false);
  assert.equal(frames.size, 0);
  assert.equal(map._targets.get(0).el.transform, 'translate(40.00,20.00)');
});

test('зміна лише проміжної точки перемальовує траєкторію', t => {
  const { map } = setup(t);
  for (const x of [4, 7]) {
    map.setTracks([{ ...first, trajectory: [[1, 2], [3, x], [5, 6]] }]);
    assert.equal(map._targets.get('a').trajectoryEl.d, `M4.0,2.0L${2*x}.0,6.0L12.0,10.0`);
  }
});

test('кінцева точка й підпис зберігають розмір під час зуму', t => {
  const { map } = setup(t);
  const entry = { forecastSignature: 'visible', forecastEnd: '12,30', forecastMarker: node() };
  for (const k of [1, 2.5, 10, 1]) {
    map.transform = { k };
    map._positionForecastMarker(entry);
    assert.equal(entry.forecastMarker.transform, `translate(12,30) scale(${1/k})`);
  }
});
