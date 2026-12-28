export type GraphicsProfile = 'low' | 'medium' | 'high' | 'custom';
export type ShadowQuality = 'off' | 'low' | 'medium' | 'high';
export type EffectsQuality = 'low' | 'medium' | 'high';
export type FpsLimit = 0 | 30 | 60 | 90 | 120 | 144;

export interface Settings {
  version: 2;
  sensitivity: number;      // 0.2 – 3
  fov: number;              // 60 – 100
  volume: number;           // 0 – 1
  shadows: boolean;         // eski kodla uyumlu (shadowQuality !== 'off')
  graphics: GraphicsProfile;
  renderScale: number;      // 60 – 125 (%)
  fpsLimit: FpsLimit;       // 0 = Sınırsız (Tarayıcı/Monitör VSync)
  shadowQuality: ShadowQuality;
  effectsQuality: EffectsQuality;
  brightness: number;       // 70 – 140 (%)
  autoResolution: boolean;  // varsayılan kapalı
  autoResTarget: 60 | 90;
  cameraShake: number;      // 0 – 100 (%)
  bestTime: number | null;  // saniye
}

export const PRESET_CONFIGS: Record<'low' | 'medium' | 'high', Pick<Settings, 'renderScale' | 'shadowQuality' | 'effectsQuality'>> = {
  low: { renderScale: 72, shadowQuality: 'off', effectsQuality: 'low' },
  medium: { renderScale: 100, shadowQuality: 'medium', effectsQuality: 'medium' },
  high: { renderScale: 100, shadowQuality: 'high', effectsQuality: 'high' },
};

export const DEFAULT_SETTINGS: Settings = {
  version: 2,
  sensitivity: 1,
  fov: 78,
  volume: 0.7,
  shadows: true,
  graphics: 'medium',
  renderScale: 100,
  fpsLimit: 0,
  shadowQuality: 'medium',
  effectsQuality: 'medium',
  brightness: 100,
  autoResolution: false,
  autoResTarget: 60,
  cameraShake: 100,
  bestTime: null,
};

const KEY_V1 = 'sektor7.settings.v1';
const KEY_V2 = 'sektor7.settings.v2';
const VALID_FPS_LIMITS: FpsLimit[] = [0, 30, 60, 90, 120, 144];

const clamp = (v: unknown, lo: number, hi: number, d: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : d;
  return Math.min(hi, Math.max(lo, n));
};

export function applyGraphicsPreset(s: Settings, preset: 'low' | 'medium' | 'high'): Settings {
  const cfg = PRESET_CONFIGS[preset];
  return {
    ...s,
    graphics: preset,
    renderScale: cfg.renderScale,
    shadowQuality: cfg.shadowQuality,
    effectsQuality: cfg.effectsQuality,
    shadows: cfg.shadowQuality !== 'off',
  };
}

/** Bozuk / eksik / v1 eski kayıtları güvenli v2 ayarlarına taşır. */
export function sanitizeSettings(raw: unknown): Settings {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  const legacyShadows = typeof o.shadows === 'boolean' ? o.shadows : d.shadows;
  const graphics: GraphicsProfile =
    o.graphics === 'low' || o.graphics === 'medium' || o.graphics === 'high' || o.graphics === 'custom'
      ? o.graphics
      : legacyShadows
        ? d.graphics
        : 'low';
  const presetBase = PRESET_CONFIGS[graphics === 'custom' ? 'medium' : graphics];

  const shadowQuality: ShadowQuality =
    o.shadowQuality === 'off' || o.shadowQuality === 'low' || o.shadowQuality === 'medium' || o.shadowQuality === 'high'
      ? o.shadowQuality
      : typeof o.shadows === 'boolean' && !o.shadows
        ? 'off'
        : presetBase.shadowQuality;

  const effectsQuality: EffectsQuality =
    o.effectsQuality === 'low' || o.effectsQuality === 'medium' || o.effectsQuality === 'high'
      ? o.effectsQuality
      : presetBase.effectsQuality;

  const renderScale = Math.round(clamp(o.renderScale, 60, 125, presetBase.renderScale));
  const rawFps = typeof o.fpsLimit === 'number' && Number.isFinite(o.fpsLimit) ? o.fpsLimit : d.fpsLimit;
  const fpsLimit: FpsLimit = VALID_FPS_LIMITS.includes(rawFps as FpsLimit) ? (rawFps as FpsLimit) : d.fpsLimit;
  const autoResTarget: 60 | 90 = o.autoResTarget === 90 ? 90 : 60;

  return {
    version: 2,
    sensitivity: clamp(o.sensitivity, 0.2, 3, d.sensitivity),
    fov: Math.round(clamp(o.fov, 60, 100, d.fov)),
    volume: clamp(o.volume, 0, 1, d.volume),
    shadows: shadowQuality !== 'off',
    graphics,
    renderScale,
    fpsLimit,
    shadowQuality,
    effectsQuality,
    brightness: Math.round(clamp(o.brightness, 70, 140, d.brightness)),
    autoResolution: typeof o.autoResolution === 'boolean' ? o.autoResolution : d.autoResolution,
    autoResTarget,
    cameraShake: Math.round(clamp(o.cameraShake, 0, 100, d.cameraShake)),
    bestTime: typeof o.bestTime === 'number' && o.bestTime > 0 && Number.isFinite(o.bestTime) ? o.bestTime : null,
  };
}

export function loadSettings(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): Settings {
  try {
    const s2 = storage?.getItem(KEY_V2);
    if (s2) return sanitizeSettings(JSON.parse(s2));
    // Eski v1 ayarlarını kayıpsız taşı
    const s1 = storage?.getItem(KEY_V1);
    if (s1) return sanitizeSettings(JSON.parse(s1));
    return { ...DEFAULT_SETTINGS };
  } catch { return { ...DEFAULT_SETTINGS }; }
}

export function saveSettings(s: Settings, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    const clean = sanitizeSettings(s);
    storage?.setItem(KEY_V2, JSON.stringify(clean));
  } catch { /* özel mod vb. */ }
}

import { CampaignState, sanitizeCampaignState } from '../core/Campaign';

// ---------- 3. Aşama & 8 Bölümlük Otomatik Kayıt (Checkpoint) Sistemi ----------
export type CheckpointId = 'warehouse_entry' | 'research_exit' | 'pre_evac';

export interface WeaponSaveEntry {
  unlocked: boolean;
  mag: number;
  reserve: number;
}

export interface EnemySaveEntry {
  id: number;
  hp: number;
  x: number;
  z: number;
  yaw: number;
  state: string;
}

export interface CheckpointSave {
  version: 1;
  checkpointId: CheckpointId;
  savedAt: number;
  elapsed: number;
  kills: number;
  objective: string;
  player: {
    x: number;
    z: number;
    yaw: number;
    hp: number;
    armor: number;
    stamina: number;
    flashlightOn: boolean;
  };
  weapons: {
    activeIndex: number;
    slots: WeaponSaveEntry[];
  };
  world: {
    terminalUsed: boolean;
    powerOn: boolean;
    logRead: boolean;
    elevatorCalled: boolean;
    shortcutOpened: boolean;
    loadingDoorOpened: boolean;
    quietDoorOpened: boolean;
    usedInteractables: string[];
    campaign?: CampaignState;
  };
  enemies: EnemySaveEntry[];
}

export const CHECKPOINT_KEY = 'sektor7.checkpoint.v1';
export const PLAYTEST_CHECKPOINT_KEY = 'sektor7.playtest.checkpoint.v1';

export function sanitizeCheckpoint(raw: unknown): CheckpointSave | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (o.version !== 1) return null;
  const cpId =
    o.checkpointId === 'warehouse_entry' || o.checkpointId === 'research_exit' || o.checkpointId === 'pre_evac'
      ? o.checkpointId
      : null;
  if (!cpId) return null;

  const p = (o.player && typeof o.player === 'object' ? o.player : null) as Record<string, unknown> | null;
  const w = (o.weapons && typeof o.weapons === 'object' ? o.weapons : null) as Record<string, unknown> | null;
  const wd = (o.world && typeof o.world === 'object' ? o.world : null) as Record<string, unknown> | null;
  if (!p || !w || !wd || !Array.isArray(w.slots)) return null;

  const slots: WeaponSaveEntry[] = w.slots.slice(0, 4).map((s, idx) => {
    const so = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
    return {
      unlocked: idx === 0 ? true : Boolean(so.unlocked),
      mag: Math.max(0, Math.floor(clamp(so.mag, 0, 99, 0))),
      reserve: Math.max(0, Math.floor(clamp(so.reserve, 0, 999, 0))),
    };
  });
  while (slots.length < 4) slots.push({ unlocked: slots.length === 0, mag: 0, reserve: 0 });

  const enemies: EnemySaveEntry[] = Array.isArray(o.enemies)
    ? o.enemies
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
        .map((e) => ({
          id: Math.floor(clamp(e.id, 0, 999, 0)),
          hp: clamp(e.hp, 0, 1000, 0),
          x: clamp(e.x, -200, 200, 0),
          z: clamp(e.z, -200, 200, 0),
          yaw: clamp(e.yaw, -100, 100, 0),
          state: typeof e.state === 'string' ? e.state : 'dormant',
        }))
    : [];

  return {
    version: 1,
    checkpointId: cpId,
    savedAt: typeof o.savedAt === 'number' && Number.isFinite(o.savedAt) ? o.savedAt : Date.now(),
    elapsed: clamp(o.elapsed, 0, 86400, 0),
    kills: Math.floor(clamp(o.kills, 0, 999, 0)),
    objective: typeof o.objective === 'string' && o.objective.length > 0 ? o.objective : 'Tahliye alanına ulaş',
    player: {
      x: clamp(p.x, -200, 200, 0),
      z: clamp(p.z, -200, 200, 0),
      yaw: clamp(p.yaw, -100, 100, 0),
      hp: clamp(p.hp, 1, 100, 100),
      armor: clamp(p.armor, 0, 50, 0),
      stamina: clamp(p.stamina, 0, 100, 100),
      flashlightOn: typeof p.flashlightOn === 'boolean' ? p.flashlightOn : true,
    },
    weapons: {
      activeIndex: Math.floor(clamp(w.activeIndex, 0, 3, 0)),
      slots,
    },
    world: {
      terminalUsed: Boolean(wd.terminalUsed),
      powerOn: Boolean(wd.powerOn),
      logRead: Boolean(wd.logRead),
      elevatorCalled: Boolean(wd.elevatorCalled),
      shortcutOpened: Boolean(wd.shortcutOpened),
      loadingDoorOpened: Boolean(wd.loadingDoorOpened),
      quietDoorOpened: Boolean(wd.quietDoorOpened),
      usedInteractables: Array.isArray(wd.usedInteractables)
        ? wd.usedInteractables.filter((id): id is string => typeof id === 'string')
        : [],
      campaign: sanitizeCampaignState(wd.campaign, {
        terminalUsed: Boolean(wd.terminalUsed),
        powerOn: Boolean(wd.powerOn),
        logRead: Boolean(wd.logRead),
        elevatorCalled: Boolean(wd.elevatorCalled),
        shortcutOpened: Boolean(wd.shortcutOpened),
        loadingDoorOpened: Boolean(wd.loadingDoorOpened),
        quietDoorOpened: Boolean(wd.quietDoorOpened),
      }),
    },
    enemies,
  };
}

export function loadCheckpoint(
  storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage,
  storageKey = CHECKPOINT_KEY,
): CheckpointSave | null {
  try {
    const s = storage?.getItem(storageKey);
    return sanitizeCheckpoint(s ? JSON.parse(s) : null);
  } catch { return null; }
}

export function saveCheckpoint(
  cp: CheckpointSave,
  storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage,
  storageKey = CHECKPOINT_KEY,
): void {
  try { storage?.setItem(storageKey, JSON.stringify(cp)); } catch { /* özel mod vb. */ }
}

export function clearCheckpoint(
  storage: Pick<Storage, 'removeItem'> | undefined = globalThis.localStorage,
  storageKey = CHECKPOINT_KEY,
): void {
  try { storage?.removeItem(storageKey); } catch { /* özel mod vb. */ }
}
