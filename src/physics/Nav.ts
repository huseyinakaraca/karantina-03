import type { CollisionWorld, ColliderTag } from './Colliders';

export interface Vec2 { x: number; z: number }

/** Izgara tabanlı yol bulma (A*): sıfır bellek tahsisli ikili min-heap + zaman damgalı tamponlar. */
export class NavGrid {
  readonly w: number;
  readonly h: number;
  readonly blocked: Uint8Array;
  private readonly gScore: Float32Array;
  private readonly fScore: Float32Array;
  private readonly came: Int32Array;
  private readonly seenStamp: Uint32Array;
  private readonly closedStamp: Uint32Array;
  private readonly heap: Int32Array;
  private readonly heapPos: Int32Array;
  private searchStamp = 1;

  constructor(world: CollisionWorld, public minX: number, public minZ: number, maxX: number, maxZ: number, public cell = 0.4, radius = 0.42, ignore: ColliderTag[] = ['door']) {
    this.w = Math.ceil((maxX - minX) / cell);
    this.h = Math.ceil((maxZ - minZ) / cell);
    const n = this.w * this.h;
    this.blocked = new Uint8Array(n);
    this.gScore = new Float32Array(n);
    this.fScore = new Float32Array(n);
    this.came = new Int32Array(n);
    this.seenStamp = new Uint32Array(n);
    this.closedStamp = new Uint32Array(n);
    this.heap = new Int32Array(n);
    this.heapPos = new Int32Array(n);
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

  findPath(from: Vec2, to: Vec2, maxExpansions = 2500): Vec2[] | null {
    const [sx0, sz0] = this.toCell(from.x, from.z);
    const [gx0, gz0] = this.toCell(to.x, to.z);
    const s = this.nearestFree(sx0, sz0), g = this.nearestFree(gx0, gz0);
    if (!s || !g) return null;
    const W = this.w, N = W * this.h;
    if (this.searchStamp >= 0xfffffff0) {
      this.seenStamp.fill(0);
      this.closedStamp.fill(0);
      this.searchStamp = 1;
    }
    const stamp = ++this.searchStamp;
    const gScore = this.gScore, fScore = this.fScore, came = this.came;
    const seen = this.seenStamp, closed = this.closedStamp;
    const heap = this.heap, heapPos = this.heapPos;
    let heapLen = 0;

    const swap = (a: number, b: number) => {
      const na = heap[a], nb = heap[b];
      heap[a] = nb; heap[b] = na;
      heapPos[nb] = a; heapPos[na] = b;
    };
    const siftUp = (i: number) => {
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (fScore[heap[i]] >= fScore[heap[p]]) break;
        swap(i, p);
        i = p;
      }
    };
    const siftDown = (i: number) => {
      for (;;) {
        const l = (i << 1) + 1, r = l + 1;
        let m = i;
        if (l < heapLen && fScore[heap[l]] < fScore[heap[m]]) m = l;
        if (r < heapLen && fScore[heap[r]] < fScore[heap[m]]) m = r;
        if (m === i) break;
        swap(i, m);
        i = m;
      }
    };
    const push = (node: number) => {
      heap[heapLen] = node;
      heapPos[node] = heapLen;
      siftUp(heapLen++);
    };
    const pop = (): number => {
      const top = heap[0];
      heapPos[top] = -1;
      heapLen--;
      if (heapLen > 0) {
        const last = heap[heapLen];
        heap[0] = last;
        heapPos[last] = 0;
        siftDown(0);
      }
      return top;
    };

    const si = s[1] * W + s[0], gi = g[1] * W + g[0];
    seen[si] = stamp;
    gScore[si] = 0;
    fScore[si] = this.hCost(s[0], s[1], g[0], g[1]);
    came[si] = -1;
    push(si);

    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    let found = false;
    let expansions = 0;
    while (heapLen > 0 && expansions < maxExpansions) {
      const cur = pop();
      if (cur === gi) { found = true; break; }
      closed[cur] = stamp;
      expansions++;
      const cx = cur % W, cz = (cur / W) | 0;
      const baseG = gScore[cur];
      for (let k = 0; k < 8; k++) {
        const dx = nb[k][0], dz = nb[k][1];
        const nx = cx + dx, nz = cz + dz;
        if (this.isBlocked(nx, nz)) continue;
        if (dx !== 0 && dz !== 0 && (this.isBlocked(cx + dx, cz) || this.isBlocked(cx, cz + dz))) continue;
        const ni = nz * W + nx;
        if (ni >= N || closed[ni] === stamp) continue;
        const ng = baseG + (dx !== 0 && dz !== 0 ? 1.4142 : 1);
        if (seen[ni] !== stamp) {
          seen[ni] = stamp;
          gScore[ni] = ng;
          came[ni] = cur;
          fScore[ni] = ng + this.hCost(nx, nz, g[0], g[1]);
          push(ni);
        } else if (ng < gScore[ni]) {
          gScore[ni] = ng;
          came[ni] = cur;
          fScore[ni] = ng + this.hCost(nx, nz, g[0], g[1]);
          const pos = heapPos[ni];
          if (pos >= 0) siftUp(pos);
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
