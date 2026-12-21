import { PollingService } from './polling.js';
import { createEmptyTracksSnapshot, normalizeTracksPayload } from './tracks.js';

/**
 * Сервіс повітряних цілей: опитує /api/tracks кожні 5 секунд.
 * Позиції не домальовуються: використовуються лише координати, курс і швидкість із джерела.
 */
export class TracksService extends PollingService {
  constructor({ onUpdate, apiBase = '' } = {}) {
    super({
      url: `${apiBase}/api/tracks`,
      intervalMs: 5000,
      timeoutMs: 7000,
      initialSnapshot: createEmptyTracksSnapshot(),
      onUpdate,
    });
  }

  applyPayload(data) {
    if (data?.available !== true || !Array.isArray(data.tracks)) {
      throw new Error('Джерело цілей тимчасово недоступне');
    }
    const normalized = normalizeTracksPayload(data, Date.now());
    const connection = normalized.stale || normalized.proxyError ? 'stale' : 'live';
    this._setSnapshot({
      ...normalized,
      loading: false,
      error: null,
      connection,
      hasData: true,
    });
  }

  handleError(error) {
    this._setSnapshot({
      ...this._snapshot,
      loading: false,
      error: error.message,
      connection: 'offline',
      stale: this._snapshot.hasData,
    });
  }
}
