/** Basitleştirilmiş çevre çarpışmaları: eksen hizalı kutular + kapsül (dikey silindir) gövde. */

export type ColliderTag = 'wall' | 'glass' | 'door' | 'prop';

export class Collider {
  enabled = true;
  constructor(
    public minX: number, public minY: number, public minZ: number,
    public maxX: number, public maxY: number, public maxZ: number,
    public tag: ColliderTag = 'wall',
  ) {}
}

export interface Body {
  x: number; y: number; z: number; // y = ayak seviyesi
  vy: number;
  radius: number;
  height: number;
  grounded: boolean;
}

export interface RayHit { dist: number; collider: Collider }

export const STEP_HEIGHT = 0.35;
export const GRAVITY = 22;

export interface FloorZone {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
  /** Güney ucundan (+maxZ) eğim uzunluğu (m). */
  rampSouth?: number;
  /** Kuzey ucundan (-minZ) eğim uzunluğu (m). */
  rampNorth?: number;
}

export class CollisionWorld {
  colliders: Collider[] = [];
  floorZones: FloorZone[] = [];

  add(min: [number, number, number], max: [number, number, number], tag: ColliderTag = 'wall'): Collider {
    const c = new Collider(min[0], min[1], min[2], max[0], max[1], max[2], tag);
    this.colliders.push(c);
    return c;
  }

  addFloorZone(z: FloorZone): FloorZone {
    this.floorZones.push(z);
    return z;
  }

  /** Alçaltılmış/eğimli özel zemin kotunu döndürür (normal alanlarda 0). */
  baseFloorAt(x: number, z: number): number {
    let base = 0;
    for (const fz of this.floorZones) {
      if (x < fz.minX || x > fz.maxX || z < fz.minZ || z > fz.maxZ) continue;
      let t = 1;
      if (fz.rampNorth && z - fz.minZ < fz.rampNorth) {
        t = Math.min(t, Math.max(0, (z - fz.minZ) / fz.rampNorth));
      }
      if (fz.rampSouth && fz.maxZ - z < fz.rampSouth) {
        t = Math.min(t, Math.max(0, (fz.maxZ - z) / fz.rampSouth));
      }
      const fy = fz.y * t;
      if (fy < base) base = fy;
    }
    return base;
  }

  /** Işın–kutu kesişimi (slab). Yön normalize olmalı. */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number, ignoreTags?: ColliderTag[]): RayHit | null {
    let best: RayHit | null = null;
    for (const c of this.colliders) {
      if (!c.enabled) continue;
      if (ignoreTags && ignoreTags.includes(c.tag)) continue;
      const d = rayBox(ox, oy, oz, dx, dy, dz, c);
      if (d !== null && d <= maxDist && (!best || d < best.dist)) best = { dist: d, collider: c };
    }
    return best;
  }

  /** İki nokta arasında engel var mı (görüş hattı / duvar arkasından hasarı engeller). */
  segmentBlocked(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return false;
    return this.raycast(ax, ay, az, dx / len, dy / len, dz / len, len) !== null;
  }

  /** Verilen daire altında basılabilecek en yüksek yüzey. */
  groundAt(x: number, z: number, r: number, feetY: number): number {
    let g = this.baseFloorAt(x, z);
    for (const c of this.colliders) {
      if (!c.enabled || c.tag === 'glass') continue;
      if (c.maxY > feetY + STEP_HEIGHT || c.maxY <= g) continue;
      if (x + r * 0.7 < c.minX || x - r * 0.7 > c.maxX || z + r * 0.7 < c.minZ || z - r * 0.7 > c.maxZ) continue;
      g = c.maxY;
    }
    return g;
  }

  /** Kafa üstündeki en alçak tavan/engel (yoksa Infinity). */
  ceilingAt(x: number, z: number, r: number, headY: number): number {
    let t = Infinity;
    for (const c of this.colliders) {
      if (!c.enabled || c.minY < headY - 0.05) continue;
      if (x + r < c.minX || x - r > c.maxX || z + r < c.minZ || z - r > c.maxZ) continue;
      if (c.minY < t) t = c.minY;
    }
    return t;
  }

  /** Daireyi yatay olarak kutulardan dışarı iter. */
  resolveHorizontal(b: Body): void {
    const top = b.y + b.height;
    for (let iter = 0; iter < 4; iter++) {
      let moved = false;
      for (const c of this.colliders) {
        if (!c.enabled) continue;
        if (c.minY >= top || c.maxY <= b.y + STEP_HEIGHT) continue;
        const px = Math.max(c.minX, Math.min(b.x, c.maxX));
        const pz = Math.max(c.minZ, Math.min(b.z, c.maxZ));
        let dx = b.x - px, dz = b.z - pz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= b.radius * b.radius) continue;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2);
          const push = b.radius - d;
          b.x += (dx / d) * push; b.z += (dz / d) * push;
        } else {
          // merkez kutunun içinde: en yakın yüzeyden çık
          const l = b.x - c.minX, r = c.maxX - b.x, f = b.z - c.minZ, k = c.maxZ - b.z;
          const m = Math.min(l, r, f, k);
          if (m === l) b.x = c.minX - b.radius;
          else if (m === r) b.x = c.maxX + b.radius;
          else if (m === f) b.z = c.minZ - b.radius;
          else b.z = c.maxZ + b.radius;
        }
        moved = true;
      }
      if (!moved) break;
    }
  }

  /** Yatay hareket + yerçekimi. */
  stepBody(b: Body, dx: number, dz: number, dt: number): void {
    b.x += dx; b.z += dz;
    this.resolveHorizontal(b);
    b.vy -= GRAVITY * dt;
    let ny = b.y + b.vy * dt;
    const ground = this.groundAt(b.x, b.z, b.radius, b.y);
    if (b.vy > 0) {
      const ceil = this.ceilingAt(b.x, b.z, b.radius * 0.8, b.y + b.height);
      if (ny + b.height > ceil) { ny = ceil - b.height; b.vy = 0; }
    }
    if (ny <= ground) { ny = ground; b.vy = 0; b.grounded = true; } else b.grounded = false;
    b.y = ny;
  }

  /** Bu boyutta ayakta durabilir mi (çömelmeden kalkış). */
  canOccupy(b: Body, height: number): boolean {
    return this.ceilingAt(b.x, b.z, b.radius * 0.8, b.y + 0.3) >= b.y + height;
  }
}

export function rayBox(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, c: { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number }): number | null {
  let tmin = 0, tmax = Infinity;
  const o = [ox, oy, oz], d = [dx, dy, dz];
  const mn = [c.minX, c.minY, c.minZ], mx = [c.maxX, c.maxY, c.maxZ];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < mn[i] || o[i] > mx[i]) return null;
    } else {
      let t1 = (mn[i] - o[i]) / d[i], t2 = (mx[i] - o[i]) / d[i];
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
  }
  return tmin;
}

export function makeBody(x: number, y: number, z: number, radius = 0.35, height = 1.8): Body {
  return { x, y, z, vy: 0, radius, height, grounded: true };
}
