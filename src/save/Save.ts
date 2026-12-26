export interface Settings {
  sensitivity: number; // 0.2 – 3
  fov: number;         // 60 – 100
  volume: number;      // 0 – 1
  shadows: boolean;
  bestTime: number | null; // saniye
}

export const DEFAULT_SETTINGS: Settings = { sensitivity: 1, fov: 78, volume: 0.7, shadows: true, bestTime: null };
const KEY = 'sektor7.settings.v1';

const clamp = (v: unknown, lo: number, hi: number, d: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : d;
  return Math.min(hi, Math.max(lo, n));
};

/** Bozuk / eksik kayıtları güvenli değerlere çevirir. */
export function sanitizeSettings(raw: unknown): Settings {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  return {
    sensitivity: clamp(o.sensitivity, 0.2, 3, d.sensitivity),
    fov: clamp(o.fov, 60, 100, d.fov),
    volume: clamp(o.volume, 0, 1, d.volume),
    shadows: typeof o.shadows === 'boolean' ? o.shadows : d.shadows,
    bestTime: typeof o.bestTime === 'number' && o.bestTime > 0 && Number.isFinite(o.bestTime) ? o.bestTime : null,
  };
}

export function loadSettings(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): Settings {
  try {
    const s = storage?.getItem(KEY);
    return sanitizeSettings(s ? JSON.parse(s) : null);
  } catch { return { ...DEFAULT_SETTINGS }; }
}

export function saveSettings(s: Settings, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try { storage?.setItem(KEY, JSON.stringify(s)); } catch { /* özel mod vb. */ }
}
