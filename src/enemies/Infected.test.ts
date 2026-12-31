import { describe, it, expect } from 'vitest';
import { Infected, WorldCtx } from './Infected';
import { CollisionWorld } from '../physics/Colliders';
import { NavGrid } from '../physics/Nav';

function makeCtx(world: CollisionWorld, hooks?: Partial<WorldCtx>): WorldCtx {
  return {
    world,
    nav: new NavGrid(world, -15, -15, 15, 15, 0.5, 0.4),
    player: { x: 0, y: 0, z: 0, alive: true },
    time: 0,
    damagePlayer: () => {},
    onStep: () => {},
    onGroan: () => {},
    onWindup: () => {},
    onSwing: () => {},
    ...hooks,
  };
}

describe('Infected archetypes & screamer behavior', () => {
  it('configures 4 distinct archetypes', () => {
    const slow = new Infected(0, 0, -5, 0, 0, 'slow');
    const fast = new Infected(1, 2, -5, 0, 0, 'fast');
    const heavy = new Infected(2, 4, -5, 0, 0, 'heavy');
    const screamer = new Infected(3, 6, -5, 0, 0, 'screamer');
    expect(fast.spec.speed).toBeGreaterThan(slow.spec.speed);
    expect(heavy.spec.hp).toBeGreaterThan(slow.spec.hp);
    expect(screamer.spec.screamPrepDur).toBeGreaterThan(0);
  });

  it('cancels screamer alert when interrupted during screamPrep', () => {
    const w = new CollisionWorld();
    let blasted = false;
    let interrupted = false;
    const ctx = makeCtx(w, {
      onScreamBlast: () => { blasted = true; },
      onScreamInterrupted: () => { interrupted = true; },
    });
    const sc = new Infected(0, 0, -9, 0, 0, 'screamer');
    sc.wake(0);
    // İlk 0.8s screamCd düşsün ve screamPrep başlasın
    for (let i = 0; i < 24; i++) sc.update(0.05, ctx, [sc]);
    expect(sc.state).toBe('screamPrep');
    sc.damage(25, 'body', ctx);
    expect(interrupted).toBe(true);
    expect(sc.state).toBe('stagger');
    // Devamında çığlık patlamamalı
    for (let i = 0; i < 30; i++) sc.update(0.05, ctx, [sc]);
    expect(blasted).toBe(false);
  });

  it('fires scream alert if screamer prep is NOT interrupted', () => {
    const w = new CollisionWorld();
    let blasted = false;
    const ctx = makeCtx(w, { onScreamBlast: () => { blasted = true; } });
    const sc = new Infected(0, 0, -9, 0, 0, 'screamer');
    sc.wake(0);
    for (let i = 0; i < 80; i++) sc.update(0.05, ctx, [sc]);
    expect(blasted).toBe(true);
  });

  it('prevents melee damage through solid walls', () => {
    const w = new CollisionWorld();
    w.add([-2, 0, -0.6], [2, 3, -0.4], 'wall');
    let hit = false;
    const ctx = makeCtx(w, { damagePlayer: () => { hit = true; } });
    const z = new Infected(0, 0, -1.0, 0, 0, 'slow');
    z.wake(0);
    for (let i = 0; i < 80; i++) z.update(0.05, ctx, [z]);
    expect(hit).toBe(false);
  });

  it('holds dead corpse for ~8s then smoothly fades and despawns without reviving', () => {
    const w = new CollisionWorld();
    const ctx = makeCtx(w);
    const z = new Infected(4, 0, -3.0, 0, 0, 'slow');
    z.damage(999, 'head', ctx);
    expect(z.state).toBe('dead');
    expect(z.isDespawned).toBe(false);
    // 5 sn sonra hâlâ görünür (bekleme aşaması)
    for (let i = 0; i < 100; i++) z.update(0.05, ctx, [z]);
    expect(z.isDespawned).toBe(false);
    expect(z.isVisualVisible()).toBe(true);
    // 10.5 sn toplamda tamamen silinir
    for (let i = 0; i < 110; i++) z.update(0.05, ctx, [z]);
    expect(z.isDespawned).toBe(true);
    expect(z.isVisualVisible()).toBe(false);
    // Tekrar görünür yapmaya çalışınca dirilmez
    z.setVisualVisible(true);
    expect(z.isVisualVisible()).toBe(false);

    // Kayıttan dönen ölü düşman doğrudan gizli başlar
    const z2 = new Infected(5, 0, -4.0, 0, 0, 'slow');
    z2.markDeadDespawned();
    expect(z2.isDespawned).toBe(true);
    expect(z2.isVisualVisible()).toBe(false);
  });
});
