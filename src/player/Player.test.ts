import { describe, it, expect } from 'vitest';
import { Player } from './Player';
import { CollisionWorld } from '../physics/Colliders';
import type { Input } from '../core/Input';

function mockInput(keys: string[], mouse: number[] = []): Input {
  const k = new Set(keys);
  const m = new Set(mouse);
  return {
    down: (c: string) => k.has(c),
    hit: () => false,
    mouseDown: (b: number) => m.has(b),
    mouseHit: () => false,
  } as unknown as Input;
}

const noopCb = {
  onFootstep: () => {},
  onLand: () => {},
  onJump: () => {},
  onFlashlightToggle: () => {},
};

describe('Player stamina & look', () => {
  it('drains stamina while sprinting, triggers exhaustion at 0, and recovers after delay', () => {
    const p = new Player(0, 0, 0);
    const w = new CollisionWorld();
    const sprintIn = mockInput(['KeyW', 'ShiftLeft']);
    for (let i = 0; i < 280; i++) p.update(1 / 60, sprintIn, w, 78, noopCb);
    expect(p.stamina).toBe(0);
    expect(p.exhausted).toBe(true);
    expect(p.sprinting).toBe(false);

    // Gecikme + yenilenme
    const idleIn = mockInput([]);
    for (let i = 0; i < 150; i++) p.update(1 / 60, idleIn, w, 78, noopCb);
    expect(p.stamina).toBeGreaterThan(20);
    expect(p.exhausted).toBe(false);
  });

  it('produces identical camera yaw regardless of frame subdivision', () => {
    const a = new Player(0, 0, 0);
    const b = new Player(0, 0, 0);
    a.applyLook(120, 40, 1.0);
    for (let i = 0; i < 6; i++) b.applyLook(20, 40 / 6, 1.0);
    expect(a.yaw).toBeCloseTo(b.yaw, 6);
    expect(a.pitch).toBeCloseTo(b.pitch, 6);
  });

  it('absorbs 60% of incoming damage with armor before reducing health', () => {
    const p = new Player(0, 0, 0);
    expect(p.addArmor(25)).toBe(true);
    p.damage(20);
    expect(p.armor).toBeCloseTo(13, 5);
    expect(p.hp).toBeCloseTo(92, 5);
  });
});
