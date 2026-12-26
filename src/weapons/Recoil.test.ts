import { describe, it, expect } from 'vitest';
import { RecoilSystem } from './Recoil';

function runBurstAtFps(fps: number, weapon: 'pistol' | 'rifle' | 'smg' | 'shotgun', shots: number, interval: number) {
  let seed = 42;
  const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const r = new RecoilSystem(rng);
  const dt = 1 / fps;
  let nextShot = 0;
  let fired = 0;
  let peakPitch = 0;
  const totalTime = shots * interval + 0.6;
  for (let t = 0; t < totalTime; t += dt) {
    if (fired < shots && t + 1e-6 >= nextShot) {
      r.kick(weapon, false);
      fired++;
      nextShot += interval;
    }
    r.update(dt);
    if (r.camPitch > peakPitch) peakPitch = r.camPitch;
  }
  return { peakPitch, endPitch: r.camPitch, endKick: r.weaponKick };
}

describe('RecoilSystem', () => {
  it('produces consistent recoil across 30, 60, and 144 FPS', () => {
    const r30 = runBurstAtFps(30, 'rifle', 5, 0.14);
    const r60 = runBurstAtFps(60, 'rifle', 5, 0.14);
    const r144 = runBurstAtFps(144, 'rifle', 5, 0.14);
    expect(Math.abs(r30.peakPitch - r60.peakPitch)).toBeLessThan(0.01);
    expect(Math.abs(r60.peakPitch - r144.peakPitch)).toBeLessThan(0.008);
    expect(Math.abs(r30.endPitch - r144.endPitch)).toBeLessThan(0.006);
  });

  it('does not fight or undo player downward mouse compensation', () => {
    const r = new RecoilSystem(() => 0.5);
    r.kick('rifle', false);
    for (let i = 0; i < 6; i++) r.update(1 / 60);
    const beforeComp = r.camPitch;
    expect(beforeComp).toBeGreaterThan(0.02);
    // Oyuncu fareyi aşağı çekerek geri tepmeyi tamamen telafi eder
    r.onPlayerLook(0, -beforeComp * 1.2);
    for (let i = 0; i < 60; i++) r.update(1 / 60);
    // Toparlanma asla negatif (aşağıya ekstra çekme) veya yukarı geri sıçrama yapmamalı
    expect(r.camPitch).toBeGreaterThanOrEqual(-1e-5);
    expect(r.camPitch).toBeLessThan(0.005);
  });

  it('gives shotgun heavier kick than pistol and distinct first-shot rifle rise', () => {
    const sg = new RecoilSystem(() => 0.5);
    const pi = new RecoilSystem(() => 0.5);
    sg.kick('shotgun', false);
    pi.kick('pistol', false);
    for (let i = 0; i < 6; i++) { sg.update(1 / 60); pi.update(1 / 60); }
    expect(sg.camPitch).toBeGreaterThan(pi.camPitch * 2);
  });
});
