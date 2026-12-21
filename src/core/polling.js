/**
 * Базовий клас для періодичного опитування JSON API.
 * Гарантує, що одночасно виконується лише один запит, а при помилці
 * останні відомі дані не зникають з екрана.
 */
export class PollingService {
  constructor({ url, intervalMs = 5000, timeoutMs = 8000, initialSnapshot, onUpdate }) {
    this.url = url;
    this.intervalMs = intervalMs;
    this.timeoutMs = timeoutMs;
    this._snapshot = initialSnapshot;
    this.onUpdate = onUpdate || (() => {});
    this._started = false;
    this._stopped = false;
    this._timer = null;
    this._inflight = null;
    this._controller = null;
  }

  get snapshot() {
    return this._snapshot;
  }

  start() {
    if (this._started) return;
    this._started = true;
    this._stopped = false;
    this._loopOnce();
  }

  stop() {
    this._stopped = true;
    clearTimeout(this._timer);
    this._timer = null;
    this._controller?.abort();
  }

  /** Ручне оновлення (кнопка «Оновити» або повернення на вкладку). */
  refreshNow() {
    if (!this._started || this._stopped) return Promise.resolve();
    clearTimeout(this._timer);
    return this.fetchNow({ manual: true }).finally(() => this._schedule());
  }

  _loopOnce() {
    this.fetchNow().finally(() => this._schedule());
  }

  _schedule() {
    clearTimeout(this._timer);
    if (this._stopped) return;
    this._timer = setTimeout(() => this._loopOnce(), this.intervalMs);
  }

  fetchNow({ manual = false } = {}) {
    if (this._inflight) return this._inflight;
    this._inflight = this._fetch({ manual }).finally(() => {
      this._inflight = null;
    });
    return this._inflight;
  }

  async _fetch({ manual }) {
    if (!this._snapshot.hasData) {
      this._setSnapshot({ ...this._snapshot, loading: true, error: null });
    }

    const controller = new AbortController();
    this._controller = controller;
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(this.url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      const contentType = response.headers.get('content-type') || '';
      if (!response.ok || !contentType.includes('application/json')) {
        throw new Error(`Джерело недоступне (HTTP ${response.status})`);
      }
      const data = await response.json();
      this.applyPayload(data, { manual });
    } catch (error) {
      if (this._stopped && error?.name === 'AbortError') return;
      const aborted = error?.name === 'AbortError';
      const message = aborted ? 'Джерело не відповідає (тайм-аут)' : error?.message || 'Помилка з’єднання';
      this.handleError(new Error(message), error);
    } finally {
      clearTimeout(timer);
      if (this._controller === controller) this._controller = null;
    }
  }

  _setSnapshot(next) {
    this._snapshot = next;
    this.onUpdate(next);
  }

  // Перевизначається у нащадках
  applyPayload() {
    throw new Error('applyPayload не реалізовано');
  }

  handleError(error) {
    this._setSnapshot({
      ...this._snapshot,
      loading: false,
      error: error.message,
      connection: 'offline',
    });
  }
}
