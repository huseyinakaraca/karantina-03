import { describe, it, expect } from 'vitest';
import { Pistol } from './Pistol';

describe('Pistol', () => {
  it('fires, respects cooldown, and dry-fires when empty', () => {
    const p = new Pistol();
    expect(p.fire()).toBe(true);
    expect(p.mag).toBe(11);
    expect(p.fire()).toBe(false); // cooldown
    for (let i = 0; i < 11; i++) {
      p.update(0.2);
      expect(p.fire()).toBe(true);
    }
    expect(p.mag).toBe(0);
    expect(p.slideLocked).toBe(true);
    p.update(0.3);
    expect(p.fire()).toBe(false);
    expect(p.drain()).toContain('dry');
  });

  it('reloads through timed phases and conserves total ammo', () => {
    const p = new Pistol();
    p.mag = 5; p.reserve = 10;
    const total = p.mag + p.reserve;
    expect(p.startReload()).toBe(true);
    const events: string[] = [];
    for (let i = 0; i < 30; i++) {
      p.update(0.1);
      events.push(...p.drain());
    }
    expect(events).toEqual(['reloadStart', 'magOut', 'magIn', 'slideRelease', 'reloadDone']);
    expect(p.mag).toBe(12);
    expect(p.reserve).toBe(total - 12);
    expect(p.reloading).toBe(false);
  });

  it('does not reload when full or out of reserve', () => {
    const p = new Pistol();
    expect(p.startReload()).toBe(false);
    p.mag = 4; p.reserve = 0;
    expect(p.startReload()).toBe(false);
  });
});
