import type { CollisionWorld, ColliderTag } from './Colliders';

export interface Vec2 { x: number; z: number }

/** Izgara tabanlı yol bulma (A*). Çarpışma kutularından, yarıçap şişirilerek türetilir. */
export class NavGrid {
  readonly w: number;
  readonly h: number;
  readonly blocked: Uint8Array;

  constructor(world: CollisionWorld, public minX: number, public minZ: number, maxX: number, maxZ: number, public cell = 0.4, radius = 0.42, ignore: ColliderTag[] = ['door']) {
    this.w = Math.ceil((maxX - minX) / cell);
    this.h = Math.ceil((maxZ - minZ) / cell);
    this.blocked = new Uint8Array(this.w * this.h);
    for (const c of world.colliders) {
      if (ignore.includes(c.tag)) continue;
      if (c.maxY < 0.4 || c.minY > 1.6) continue;
      const x0 = Math.max(0, Math.floor((c.minX - radius - minX) / cell));
      const x1 = Math.min(this.w - 1, Math.floor((c.maxX + radius - minX) / cell));
      const z0 = Math.max(0, Math.floor((c.minZ - radius - minZ) / cell));
      const z1 = Math.min(this.h - 1, Math.floor((c.maxZ + radius - minZ) / cell));
      for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
        const cx = minX + (ix + 0.5) * cell, cz = minZ + (iz + 0.5) * cell;
        const px = Math.max(c.minX, Math.min(cx, c.maxX)), pz = Math.max(c.minZ, Math.min(cz, c.maxZ));
        if ((cx - px) ** 2 + (cz - pz) ** 2 < radius * radius) this.blocked[iz * this.w + ix] = 1;
      }
    }
  }

  toCell(x: number, z: number): [number, number] {
    return [Math.floor((x - this.minX) / this.cell), Math.floor((z - this.minZ) / this.cell)];
  }
  center(ix: number, iz: number): Vec2 {
    return { x: this.minX + (ix + 0.5) * this.cell, z: this.minZ + (iz + 0.5) * this.cell };
  }
  isBlocked(ix: number, iz: number): boolean {
    return ix < 0 || iz < 0 || ix >= this.w || iz >= this.h || this.blocked[iz * this.w + ix] === 1;
  }

  private nearestFree(ix: number, iz: number): [number, number] | null {
    if (!this.isBlocked(ix, iz)) return [ix, iz];
    for (let r = 1; r < 8; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        if (!this.isBlocked(ix + dx, iz + dz)) return [ix + dx, iz + dz];
      }
    }
    return null;
  }

  /** Hücre kenarları arasında doğrudan geçiş (örnekleme). */
  lineClear(a: Vec2, b: Vec2): boolean {
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.ceil(dist / (this.cell * 0.4));
    for (let i = 0; i <= n; i++) {
      const t = n === 0 ? 0 : i / n;
      const [ix, iz] = this.toCell(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
      if (this.isBlocked(ix, iz)) return false;
    }
    return true;
  }

  findPath(from: Vec2, to: Vec2): Vec2[] | null {
    const [sx0, sz0] = this.toCell(from.x, from.z);
    const [gx0, gz0] = this.toCell(to.x, to.z);
    const s = this.nearestFree(sx0, sz0), g = this.nearestFree(gx0, gz0);
    if (!s || !g) return null;
    const W = this.w, N = this.w * this.h;
    const gScore = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const open: number[] = [];
    const f = new Float32Array(N).fill(Infinity);
    const si = s[1] * W + s[0], gi = g[1] * W + g[0];
    gScore[si] = 0; f[si] = this.hCost(s[0], s[1], g[0], g[1]); open.push(si);
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    let found = false;
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[bi]]) bi = i;
      const cur = open[bi]; open[bi] = open[open.length - 1]; open.pop();
      if (cur === gi) { found = true; break; }
      if (closed[cur]) continue;
      closed[cur] = 1;
      const cx = cur % W, cz = (cur / W) | 0;
      for (const [dx, dz] of nb) {
        const nx = cx + dx, nz = cz + dz;
        if (this.isBlocked(nx, nz)) continue;
        if (dx !== 0 && dz !== 0 && (this.isBlocked(cx + dx, cz) || this.isBlocked(cx, cz + dz))) continue;
        const ni = nz * W + nx;
        if (closed[ni]) continue;
        const ng = gScore[cur] + (dx !== 0 && dz !== 0 ? 1.4142 : 1);
        if (ng < gScore[ni]) {
          gScore[ni] = ng; came[ni] = cur;
          f[ni] = ng + this.hCost(nx, nz, g[0], g[1]);
          open.push(ni);
        }
      }
    }
    if (!found) return null;
    const cells: Vec2[] = [];
    for (let i = gi; i !== -1; i = came[i]) cells.push(this.center(i % W, (i / W) | 0));
    cells.reverse();
    // yol düzleştirme
    const out: Vec2[] = [];
    let anchor = 0;
    out.push(cells[0]);
    while (anchor < cells.length - 1) {
      let far = anchor + 1;
      for (let i = cells.length - 1; i > anchor + 1; i--) {
        if (this.lineClear(cells[anchor], cells[i])) { far = i; break; }
      }
      out.push(cells[far]); anchor = far;
    }
    return out;
  }

  private hCost(ax: number, az: number, bx: number, bz: number): number {
    const dx = Math.abs(ax - bx), dz = Math.abs(az - bz);
    return Math.max(dx, dz) + 0.4142 * Math.min(dx, dz);
  }
}
