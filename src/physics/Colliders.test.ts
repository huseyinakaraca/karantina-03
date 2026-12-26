import { describe, it, expect } from 'vitest';
import { CollisionWorld, makeBody } from './Colliders';

describe('CollisionWorld', () => {
  it('pushes capsule out of solid wall', () => {
    const w = new CollisionWorld();
    w.add([-1, 0, -1], [1, 3, -0.8], 'wall');
    const b = makeBody(0, 0, -0.75, 0.35, 1.8);
    w.resolveHorizontal(b);
    expect(b.z).toBeGreaterThanOrEqual(-0.45 - 1e-4);
  });

  it('allows player capsule through 1.6m narrow doorway', () => {
    const w = new CollisionWorld();
    // Sol ve sağ duvar, arada 1.6m açıklık (Z: -0.8..0.8)
    w.add([0, 0, -4], [0.25, 3, -0.8], 'wall');
    w.add([0, 0, 0.8], [0.25, 3, 4], 'wall');
    const b = makeBody(-1.0, 0, 0, 0.34, 1.8);
    for (let i = 0; i < 60; i++) w.stepBody(b, 0.04, 0, 1 / 60);
    expect(b.x).toBeGreaterThan(1.0);
  });

  it('blocks line-of-sight and damage through walls and closed doors', () => {
    const w = new CollisionWorld();
    const door = w.add([2, 0, -1], [2.15, 2.35, 1], 'door');
    expect(w.segmentBlocked(0, 1.2, 0, 4, 1.2, 0)).toBe(true);
    door.enabled = false;
    expect(w.segmentBlocked(0, 1.2, 0, 4, 1.2, 0)).toBe(false);
  });

  it('prevents standing up under a low ceiling', () => {
    const w = new CollisionWorld();
    w.add([-2, 1.4, -2], [2, 1.6, 2], 'wall');
    const b = makeBody(0, 0, 0, 0.34, 1.2);
    expect(w.canOccupy(b, 1.8)).toBe(false);
    b.x = 5;
    expect(w.canOccupy(b, 1.8)).toBe(true);
  });
});
