import { describe, it, expect } from 'vitest';
import { DEFAULT_SETTINGS, loadSettings, sanitizeSettings, saveSettings } from './Save';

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
    const input = { sensitivity: 1.4, fov: 85, volume: 0.5, shadows: false, bestTime: 94.2 };
    saveSettings(input, mock);
    expect(loadSettings(mock)).toEqual(input);
  });

  it('falls back to defaults on corrupt JSON', () => {
    const mock = { getItem: () => '{bad json' };
    expect(loadSettings(mock)).toEqual(DEFAULT_SETTINGS);
  });
});
