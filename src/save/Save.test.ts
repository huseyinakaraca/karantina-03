import { describe, it, expect } from 'vitest';
import {
  DEFAULT_SETTINGS, loadCheckpoint, loadSettings, sanitizeCheckpoint, sanitizeSettings, saveCheckpoint, saveSettings,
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
    const input = { sensitivity: 1.4, fov: 85, volume: 0.5, shadows: false, graphics: 'low' as const, bestTime: 94.2 };
    saveSettings(input, mock);
    expect(loadSettings(mock)).toEqual(input);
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
    saveSettings({ sensitivity: 1.2, fov: 80, volume: 0.6, shadows: true, graphics: 'high', bestTime: 120 }, mock);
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
    expect(loadSettings(mock).bestTime).toBe(120);
    expect(sanitizeCheckpoint({ version: 99 })).toBeNull();
  });
});
