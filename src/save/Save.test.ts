import { describe, it, expect } from 'vitest';
import {
  applyGraphicsPreset, DEFAULT_SETTINGS, loadCheckpoint, loadSettings, PRESET_CONFIGS,
  sanitizeCheckpoint, sanitizeSettings, saveCheckpoint, saveSettings,
} from './Save';

describe('Save', () => {
  it('sanitizes out-of-range and invalid settings', () => {
    const s = sanitizeSettings({ sensitivity: 99, fov: 12, volume: -2, shadows: 'yes', bestTime: -5 });
    expect(s.sensitivity).toBe(3);
    expect(s.fov).toBe(60);
    expect(s.volume).toBe(0);
    expect(s.shadows).toBe(DEFAULT_SETTINGS.shadows);
    expect(s.bestTime).toBeNull();
  });

  it('saves and loads settings round-trip', () => {
    const store = new Map<string, string>();
    const mock = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    };
    const input = {
      ...DEFAULT_SETTINGS,
      sensitivity: 1.4, fov: 85, volume: 0.5, shadows: false,
      graphics: 'low' as const, renderScale: 72, shadowQuality: 'off' as const,
      effectsQuality: 'low' as const, fpsLimit: 60 as const, brightness: 115,
      cameraShake: 50, bestTime: 94.2,
    };
    saveSettings(input, mock);
    expect(loadSettings(mock)).toEqual(input);
  });

  it('migrates legacy v1 settings and enforces presets & safe fpsLimit bounds', () => {
    const store = new Map<string, string>([
      ['sektor7.settings.v1', JSON.stringify({ sensitivity: 1.5, fov: 88, volume: 0.4, shadows: false, graphics: 'low', bestTime: 77 })],
    ]);
    const mock = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    };
    const migrated = loadSettings(mock);
    expect(migrated.version).toBe(2);
    expect(migrated.graphics).toBe('low');
    expect(migrated.shadowQuality).toBe('off');
    expect(migrated.renderScale).toBe(PRESET_CONFIGS.low.renderScale);
    expect(migrated.bestTime).toBe(77);

    const high = applyGraphicsPreset(migrated, 'high');
    expect(high.graphics).toBe('high');
    expect(high.shadowQuality).toBe('high');
    expect(high.effectsQuality).toBe('high');
    expect(high.shadows).toBe(true);

    const bad = sanitizeSettings({ renderScale: 999, fpsLimit: 75, brightness: 10, cameraShake: -20 });
    expect(bad.renderScale).toBe(125);
    expect(bad.fpsLimit).toBe(90);
    for (const fpsLimit of [0, 120, 144]) {
      expect(sanitizeSettings({ fpsLimit }).fpsLimit).toBe(90);
    }
    expect(bad.brightness).toBe(70);
    expect(bad.cameraShake).toBe(0);
  });

  it('falls back to defaults on corrupt JSON', () => {
    const mock = { getItem: () => '{bad json' };
    expect(loadSettings(mock)).toEqual(DEFAULT_SETTINGS);
  });

  it('saves, loads, and sanitizes Phase 3 checkpoints without affecting settings', () => {
    const store = new Map<string, string>();
    const mock = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    };
    saveSettings({ ...DEFAULT_SETTINGS, sensitivity: 1.2, fov: 80, volume: 0.6, shadows: true, graphics: 'high', bestTime: 120 }, mock);
    saveCheckpoint({
      version: 1,
      checkpointId: 'research_exit',
      savedAt: 1700000000000,
      elapsed: 412.5,
      kills: 5,
      objective: 'Tahliye alanına ulaş',
      player: { x: -8.5, z: -34.0, yaw: 1.5, hp: 72, armor: 25, stamina: 90, flashlightOn: true },
      weapons: {
        activeIndex: 2,
        slots: [
          { unlocked: true, mag: 10, reserve: 20 },
          { unlocked: true, mag: 6, reserve: 12 },
          { unlocked: true, mag: 24, reserve: 40 },
          { unlocked: false, mag: 0, reserve: 0 },
        ],
      },
      world: {
        terminalUsed: true,
        powerOn: true,
        logRead: true,
        elevatorCalled: true,
        shortcutOpened: false,
        loadingDoorOpened: false,
        quietDoorOpened: false,
        usedInteractables: ['weapon_shotgun', 'weapon_smg'],
      },
      enemies: [{ id: 0, hp: 0, x: -0.4, z: -7.2, yaw: 0, state: 'dead' }],
    }, mock);

    const cp = loadCheckpoint(mock);
    expect(cp?.checkpointId).toBe('research_exit');
    expect(cp?.player.armor).toBe(25);
    expect(cp?.weapons.slots[2].unlocked).toBe(true);
    expect(cp?.world.usedInteractables).toContain('weapon_smg');
    expect(cp?.world.campaign?.elevatorCalled).toBe(true);
    expect(loadSettings(mock).bestTime).toBe(120);
    expect(sanitizeCheckpoint({ version: 99 })).toBeNull();
  });

  it('persists pre_evac checkpoint with full 8-chapter campaign decisions and puzzle state', () => {
    const store = new Map<string, string>();
    const mock = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    };
    saveCheckpoint({
      version: 1,
      checkpointId: 'pre_evac',
      savedAt: 1700000005000,
      elapsed: 1240,
      kills: 8,
      objective: 'Yükleme kapısını hızla aç veya bakım yolundan sessizce çık.',
      player: { x: -6.0, z: -45.0, yaw: 0, hp: 64, armor: 15, stamina: 100, flashlightOn: true },
      weapons: {
        activeIndex: 1,
        slots: [
          { unlocked: true, mag: 12, reserve: 24 },
          { unlocked: true, mag: 6, reserve: 18 },
          { unlocked: true, mag: 30, reserve: 60 },
          { unlocked: true, mag: 20, reserve: 40 },
        ],
      },
      world: {
        terminalUsed: true,
        powerOn: true,
        logRead: true,
        elevatorCalled: true,
        shortcutOpened: true,
        loadingDoorOpened: false,
        quietDoorOpened: false,
        usedInteractables: ['terminal', 'spare_fuse', 'freight_panel'],
        campaign: {
          raf04Opened: true,
          westReinforcementsWoken: true,
          evacRadioCalled: false,
          evacBoarded: false,
          terminalUsed: true,
          starterAmmoPicked: true,
          circuitMode: 'both',
          fusePicked: true,
          fuseInstalled: true,
          powerOn: true,
          forkliftBypassOpened: false,
          freightRerouted: true,
          valveA: 2,
          valveB: 2,
          pressureStabilized: true,
          logRead: true,
          elevatorCalled: true,
          waterDrained: true,
          westPowerCut: false,
          shortcutOpened: true,
          targetPersonnelIdx: 3,
          dataCenterUnlocked: true,
          dataChoice: 'broadcast',
          breachActive: true,
          breachCleared: true,
          loadingDoorOpened: false,
          quietDoorOpened: false,
          evacRoute: 'quiet',
          logsFound: ['shift_log', 'quarantine_log', 'datacenter_audit'],
        },
      },
      enemies: [],
    }, mock);

    const cp = loadCheckpoint(mock);
    expect(cp?.checkpointId).toBe('pre_evac');
    expect(cp?.world.campaign?.dataChoice).toBe('broadcast');
    expect(cp?.world.campaign?.targetPersonnelIdx).toBe(3);
    expect(cp?.world.campaign?.pressureStabilized).toBe(true);
    expect(cp?.world.campaign?.raf04Opened).toBe(true);
    expect(cp?.world.campaign?.logsFound).toHaveLength(3);
  });
});
