/**
 * Звукові сигнали (Web Audio, без зовнішніх файлів) та браузерні повідомлення.
 * Увімкнення відбувається лише за явним кліком користувача.
 */

const STORAGE_KEY = 'yune-radar:prefs:v1';

function loadPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function savePrefs(prefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* приватний режим або переповнене сховище — не критично */
  }
}

const notificationSupported = typeof window !== 'undefined' && 'Notification' in window;

export class AlertNotifier {
  constructor() {
    const prefs = loadPrefs();
    this.soundEnabled = Boolean(prefs.sound);
    this.notificationsEnabled = Boolean(prefs.notifications) && notificationSupported && Notification.permission === 'granted';
    this._audioContext = null;
    this._lastSoundAt = 0;
    this.onChange = () => {};
  }

  _save() {
    savePrefs({ sound: this.soundEnabled, notifications: this.notificationsEnabled });
    this.onChange();
  }

  _ensureAudioContext() {
    if (this._audioContext) return this._audioContext;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    try {
      this._audioContext = new Ctor();
    } catch {
      this._audioContext = null;
    }
    return this._audioContext;
  }

  async setSound(enabled) {
    this.soundEnabled = Boolean(enabled);
    if (this.soundEnabled) {
      const ctx = this._ensureAudioContext();
      if (ctx) {
        try {
          if (ctx.state === 'suspended') await ctx.resume();
          // Короткий тестовий «цвіріньк», щоб користувач почув, що звук увімкнено.
          this._chime('enable');
        } catch {
          /* ignore */
        }
      }
    }
    this._save();
    return { ok: true, enabled: this.soundEnabled };
  }

  async setNotifications(enabled) {
    if (!enabled) {
      this.notificationsEnabled = false;
      this._save();
      return { ok: true, enabled: false };
    }
    if (!notificationSupported) {
      return { ok: false, enabled: false, reason: 'Браузер не підтримує системні повідомлення' };
    }
    let permission = Notification.permission;
    if (permission === 'default') {
      try {
        permission = await Notification.requestPermission();
      } catch {
        permission = 'denied';
      }
    }
    if (permission !== 'granted') {
      this.notificationsEnabled = false;
      this._save();
      return {
        ok: false,
        enabled: false,
        reason: permission === 'denied' ? 'Сповіщення заблоковано в налаштуваннях браузера' : 'Дозвіл на сповіщення не надано',
      };
    }
    this.notificationsEnabled = true;
    this._save();
    return { ok: true, enabled: true };
  }

  /** Системне повідомлення браузера (працює, навіть коли вкладка у фоні). */
  notify(title, body, { tag = 'yune-radar', silent = false } = {}) {
    if (!this.notificationsEnabled || !notificationSupported || Notification.permission !== 'granted') return;
    try {
      const notification = new Notification(title, {
        body,
        tag,
        icon: '/apple-touch-icon.png',
        badge: '/favicon.png',
        lang: 'uk-UA',
        silent,
      });
      notification.onclick = () => {
        try {
          window.focus();
        } catch {
          /* ignore */
        }
        notification.close();
      };
    } catch {
      /* деякі мобільні браузери дозволяють Notification лише через ServiceWorker */
    }
  }

  _tone(ctx, { start, duration, frequency, gain = 0.12, type = 'triangle', attack = 0.02, release = 0.12, sweepTo = null }) {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, start);
    if (sweepTo != null) {
      osc.frequency.exponentialRampToValueAtTime(sweepTo, start + duration);
    }
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(gain, start + attack);
    amp.gain.setValueAtTime(gain, start + Math.max(attack, duration - release));
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(amp).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.03);
  }

  _chime(kind) {
    const ctx = this._audioContext;
    if (!ctx) return;
    const now = ctx.currentTime + 0.02;
    if (kind === 'enable') {
      this._tone(ctx, { start: now, duration: 0.16, frequency: 660, gain: 0.07, type: 'sine' });
      this._tone(ctx, { start: now + 0.12, duration: 0.24, frequency: 990, gain: 0.07, type: 'sine' });
    } else if (kind === 'clear') {
      this._tone(ctx, { start: now, duration: 0.22, frequency: 784, gain: 0.09, type: 'sine' });
      this._tone(ctx, { start: now + 0.18, duration: 0.36, frequency: 1046, gain: 0.09, type: 'sine' });
    }
  }

  /** Коротка сирена для нової червоної тривоги (лунає двічі, ~3 с). */
  async playSiren({ urgent = false } = {}) {
    if (!this.soundEnabled) return;
    const nowMs = Date.now();
    if (nowMs - this._lastSoundAt < 4000) return;
    this._lastSoundAt = nowMs;

    const ctx = this._ensureAudioContext();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') await ctx.resume();
    } catch {
      return;
    }
    const t0 = ctx.currentTime + 0.05;
    const cycle = urgent ? 0.95 : 1.05;
    const cycles = urgent ? 3 : 2;
    for (let i = 0; i < cycles; i += 1) {
      const start = t0 + i * cycle;
      const base = urgent ? 560 : 470;
      const peak = urgent ? 980 : 820;
      // Плавне «виття» вгору й униз, як у справжньої сирени.
      this._tone(ctx, { start, duration: cycle * 0.5, frequency: base, sweepTo: peak, gain: 0.11, type: 'triangle', attack: 0.08, release: 0.08 });
      this._tone(ctx, { start: start + cycle * 0.5, duration: cycle * 0.5, frequency: peak, sweepTo: base, gain: 0.11, type: 'triangle', attack: 0.05, release: 0.14 });
      this._tone(ctx, { start, duration: cycle, frequency: base / 2, sweepTo: peak / 2, gain: 0.05, type: 'sawtooth', attack: 0.1, release: 0.16 });
    }
  }

  /** М'який сигнал відбою тривоги. */
  async playAllClear() {
    if (!this.soundEnabled) return;
    const ctx = this._ensureAudioContext();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') await ctx.resume();
    } catch {
      return;
    }
    this._chime('clear');
  }
}

export function formatAlertNotificationBody(entries, allClear) {
  if (allClear) return 'Червоні тривоги скасовано. Можна залишити укриття, але будьте уважні.';
  const names = entries.map((entry) => entry.name);
  const shown = names.slice(0, 4).join(', ');
  const rest = names.length > 4 ? ` та ще ${names.length - 4}` : '';
  return `${shown}${rest}. Негайно прямуйте в укриття!`;
}
