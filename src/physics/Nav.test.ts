import { describe, it, expect } from 'vitest';
import { CollisionWorld } from './Colliders';
import { NavGrid } from './Nav';

describe('NavGrid', () => {
  it('routes around a central wall through a doorway', () => {
    const w = new CollisionWorld();
    w.add([-6.2, 0, -0.15], [1.5, 3, 0.15], 'wall');
    w.add([3.5, 0, -0.15], [7.2, 3, 0.15], 'wall');
    const door = w.add([1.5, 0, -0.15], [3.5, 2.35, 0.15], 'door');
    const nav = new NavGrid(w, -6, -6, 7, 6, 0.4, 0.4, ['door']);
    const path = nav.findPath({ x: -2, z: 3 }, { x: -2, z: -3 });
    expect(path).not.toBeNull();
    expect(path!.length).toBeGreaterThanOrEqual(3);
    // Kapı açığından geçmeli (X: 1.5..3.5 civarı)
    expect(path!.some((p) => p.x >= 1.4 && p.x <= 3.6)).toBe(true);
    void door;
  });

  it('returns null when target is completely sealed off', () => {
    const w = new CollisionWorld();
    w.add([1, 0, -2], [1.2, 3, 2], 'wall');
    w.add([-2, 0, -2], [-1.8, 3, 2], 'wall');
    w.add([-2, 0, -2], [1.2, 3, -1.8], 'wall');
    w.add([-2, 0, 1.8], [1.2, 3, 2], 'wall');
    const nav = new NavGrid(w, -5, -5, 5, 5, 0.4, 0.4);
    expect(nav.findPath({ x: 0, z: 0 }, { x: 3.5, z: 0 })).toBeNull();
  });
});
