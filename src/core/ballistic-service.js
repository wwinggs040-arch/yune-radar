import { PollingService } from './polling.js';
import { toTimestamp } from '../lib/format.js';

function emptySnapshot() {
  return {
    ok: false,
    active: false,
    kind: null,
    text: '',
    updatedAt: null,
    receivedAt: null,
    loading: true,
    hasData: false,
    error: null,
    stale: false,
    connection: 'connecting',
  };
}

/**
 * Сервіс глобального попередження про балістику / МіГ-31 (/api/ballistic).
 * Показує банер лише коли джерело повідомляє active === true.
 */
export class BallisticService extends PollingService {
  constructor({ onUpdate, onActivated, apiBase = '' } = {}) {
    super({
      url: `${apiBase}/api/ballistic`,
      intervalMs: 20000,
      timeoutMs: 8000,
      initialSnapshot: emptySnapshot(),
      onUpdate,
    });
    this.onActivated = onActivated || (() => {});
  }

  applyPayload(data) {
    if (!data || typeof data !== 'object' || typeof data.active !== 'boolean') {
      throw new Error('Джерело балістики повернуло некоректні дані');
    }
    const prev = this._snapshot;
    const kind = data.kind ? String(data.kind).toLowerCase() : null;
    const text = String(data.text ?? data.message ?? data.title ?? '').trim();
    const next = {
      ok: true,
      active: data.active,
      kind,
      text,
      updatedAt: toTimestamp(data.updatedAt ?? data.since ?? data.startedAt, null),
      receivedAt: Date.now(),
      fetchedAt: toTimestamp(data._proxy?.fetchedAt, Date.now()),
      loading: false,
      hasData: true,
      error: null,
      stale: Boolean(data._proxy?.stale),
      connection: data._proxy?.stale || data._proxy?.error ? 'stale' : 'live',
    };
    this._setSnapshot(next);
    if (prev.hasData && !prev.active && next.active) {
      this.onActivated(next);
    }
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
