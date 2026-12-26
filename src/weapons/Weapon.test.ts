import { describe, it, expect } from 'vitest';
import { WEAPON_SPECS, WeaponInstance } from './Weapon';
import { WeaponManager } from './WeaponManager';

describe('WeaponInstance & WeaponManager', () => {
  it('reloads shotgun shell-by-shell and interrupts cleanly on fire', () => {
    const sg = new WeaponInstance(WEAPON_SPECS.shotgun);
    // 2 fişek ateşle → 4/18
    expect(sg.fire()).toBe(true);
    sg.update(1.0);
    expect(sg.fire()).toBe(true);
    sg.update(1.0);
    const totalBefore = sg.mag + sg.reserve;
    expect(sg.mag).toBe(4);

    // Doldurmayı başlat → 1 fişek eklendikten sonra (5/17) ateş ederek kes!
    expect(sg.startReload()).toBe(true);
    for (let i = 0; i < 10; i++) sg.update(0.1); // start 0.35 + step 0.48 = 0.83s → 1 fişek girer
    expect(sg.mag).toBe(5);
    expect(sg.reloading).toBe(true);
    expect(sg.mag + sg.reserve).toBe(totalBefore);

    // Ateş ederek doldurmayı kes
    expect(sg.fire()).toBe(true);
    expect(sg.reloading).toBe(false);
    expect(sg.mag).toBe(4);
    expect(sg.mag + sg.reserve).toBe(totalBefore - 1);
  });

  it('never duplicates or loses ammo when switching weapons mid-reload', () => {
    const mgr = new WeaponManager();
    const smg = mgr.weapons[2]; // SMG
    mgr.select(2);
    for (let i = 0; i < 10; i++) mgr.update(0.05);
    expect(mgr.activeIndex).toBe(2);

    // 10 mermi harca
    for (let i = 0; i < 10; i++) {
      expect(mgr.tryFire()).toBe(true);
      mgr.update(0.1);
    }
    const total = smg.mag + smg.reserve;
    expect(mgr.tryReload()).toBe(true);
    // Tam magIn öncesi geçiş yap
    mgr.update(0.5);
    mgr.select(3);
    for (let i = 0; i < 12; i++) mgr.update(0.05);
    expect(mgr.activeIndex).toBe(3);
    expect(smg.reloading).toBe(false);
    expect(smg.mag + smg.reserve).toBe(total);
  });

  it('cycles weapons forward and backward with mouse wheel', () => {
    const mgr = new WeaponManager();
    expect(mgr.cycle(1)).toBe(true);
    for (let i = 0; i < 12; i++) mgr.update(0.05);
    expect(mgr.activeIndex).toBe(1);

    expect(mgr.cycle(-1)).toBe(true);
    for (let i = 0; i < 12; i++) mgr.update(0.05);
    expect(mgr.activeIndex).toBe(0);

    expect(mgr.cycle(-1)).toBe(true);
    for (let i = 0; i < 12; i++) mgr.update(0.05);
    expect(mgr.activeIndex).toBe(3);
  });
});
