import { PollingService } from './polling.js';
import {
  alertSnapshotsEqual,
  createEmptyAlertsSnapshot,
  normalizeAlerts,
} from './alerts.js';

/**
 * Сервіс повітряних тривог: опитує /api/alerts (проксі RadarUA / UkraineAlarm),
 * нормалізує зони та повідомляє про нові червоні тривоги.
 */
export class AlertsService extends PollingService {
  constructor({ normalizer, onUpdate, onNewRed, apiBase = '' } = {}) {
    super({
      url: `${apiBase}/api/alerts`,
      intervalMs: 10000,
      timeoutMs: 9000,
      initialSnapshot: createEmptyAlertsSnapshot(),
      onUpdate,
    });
    this.normalizer = normalizer;
    this.onNewRed = onNewRed || (() => {});
    this._lastRevision = null;
  }

  applyPayload(data) {
    if (!Array.isArray(data?.alertedRaions) || !Array.isArray(data?.alertedOblasts)) {
      throw new Error('Джерело тривог повернуло некоректні дані');
    }

    const paused = Boolean(data.automaticControl?.paused);
    const revision = Number.isFinite(Number(data.revision)) ? Number(data.revision) : null;
    const prev = this._snapshot;

    // Захист від запізнілих відповідей із меншою ревізією.
    if (!paused && revision != null && this._lastRevision != null && revision < this._lastRevision) {
      return;
    }

    // Якщо автоматичний контроль на паузі — тримаємо останній офіційний зліпок, як і джерело.
    if (paused && prev.hasData) {
      this._setSnapshot({
        ...prev,
        paused: true,
        loading: false,
        error: null,
        connection: 'live',
        stale: Boolean(data._proxy?.stale),
        proxyError: data._proxy?.error || null,
      });
      return;
    }

    const next = normalizeAlerts(data, this.normalizer);
    const connection = next.stale || next.proxyError ? 'stale' : 'live';

    let newRed = [];
    let allClear = false;
    if (prev.hasData) {
      const prevById = new Map(prev.entries.map((entry) => [entry.id, entry]));
      newRed = next.entries.filter((entry) => entry.level === 'red' && prevById.get(entry.id)?.level !== 'red');
      allClear = prev.stats.redZones > 0 && next.stats.redZones === 0;
    }

    if (revision != null && (this._lastRevision == null || revision >= this._lastRevision || paused)) {
      this._lastRevision = revision;
    }

    const snapshot = {
      ...next,
      loading: false,
      error: null,
      connection,
      hasData: true,
    };

    const unchanged = prev.hasData && alertSnapshotsEqual(prev, next);
    // Навіть якщо зони не змінилися, оновлюємо час та статус з'єднання в інтерфейсі.
    this._setSnapshot(snapshot);
    void unchanged;

    if (prev.hasData && (newRed.length || allClear)) {
      this.onNewRed(newRed, { allClear, snapshot });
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
