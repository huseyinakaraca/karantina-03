import type { CollisionWorld } from '../physics/Colliders';

/** Minimap'in ihtiyaç duyduğu en az seviye bilgisi (Level / TestArena ile uyumlu). */
export interface MinimapSource {
  world: CollisionWorld;
  doors?: { collider: { minX: number; maxX: number; minZ: number; maxZ: number }; locked?: boolean; open: number }[];
  interactables?: { pos: { x: number; z: number }; used: boolean; enabled: boolean }[];
  infected?: { body: { x: number; z: number }; hp: number; state: string }[];
}

const PX_PER_M = 8; // baked harita çözünürlüğü
const VIEW_RADIUS_M = 16; // oyuncu çevresinde gösterilen yarıçap (metre)
const SIZE = 168; // css px

/**
 * Sıfırdan yazılmış oyuncu-merkezli dönen minimap.
 * - Çarpışma kutularından üstten görünüm bir kez çizilir (bake).
 * - Her karede oyuncu yönüne göre döndürülür; kapılar, hedefler ve uyanık düşmanlar dinamik çizilir.
 * - [M] ile büyük/küçük mod, haritayı gizlemek için [N].
 */
export class Minimap {
  readonly el: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private baked: HTMLCanvasElement | null = null;
  private src: MinimapSource | null = null;
  private minX = 0;
  private minZ = 0;
  private big = false;
  private hidden = false;
  private acc = 0;
  private onKey = (e: KeyboardEvent) => {
    if (e.repeat) return;
    if (e.code === 'KeyM') { this.big = !this.big; this.applySize(); }
    else if (e.code === 'KeyN') { this.hidden = !this.hidden; this.el.style.display = this.hidden ? 'none' : 'block'; }
  };

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'minimap';
    this.canvas = document.createElement('canvas');
    this.el.appendChild(this.canvas);
    const tag = document.createElement('div');
    tag.className = 'minimap-tag';
    tag.textContent = 'HARİTA  [M] büyüt  [N] gizle';
    this.el.appendChild(tag);
    parent.appendChild(this.el);
    this.ctx = this.canvas.getContext('2d')!;
    this.applySize();
    this.setVisible(false);
    window.addEventListener('keydown', this.onKey);
  }

  private applySize(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const s = this.big ? SIZE * 2 : SIZE;
    this.canvas.width = Math.round(s * dpr);
    this.canvas.height = Math.round(s * dpr);
    this.canvas.style.width = `${s}px`;
    this.canvas.style.height = `${s}px`;
    this.el.classList.toggle('big', this.big);
  }

  setVisible(v: boolean): void {
    this.el.style.visibility = v ? 'visible' : 'hidden';
  }

  /** Yeni seviye yüklendiğinde çağır: statik duvarları bake eder. */
  setLevel(src: MinimapSource): void {
    this.src = src;
    const walls = src.world.colliders.filter((c) => c.tag !== 'door' && c.maxY - c.minY > 0.3 && c.maxY > 0.5);
    if (walls.length === 0) { this.baked = null; return; }
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const c of walls) {
      minX = Math.min(minX, c.minX); minZ = Math.min(minZ, c.minZ);
      maxX = Math.max(maxX, c.maxX); maxZ = Math.max(maxZ, c.maxZ);
    }
    const pad = 2;
    minX -= pad; minZ -= pad; maxX += pad; maxZ += pad;
    this.minX = minX; this.minZ = minZ;
    const cv = document.createElement('canvas');
    cv.width = Math.ceil((maxX - minX) * PX_PER_M);
    cv.height = Math.ceil((maxZ - minZ) * PX_PER_M);
    const g = cv.getContext('2d')!;
    g.fillStyle = 'rgba(10, 22, 24, 0.9)';
    g.fillRect(0, 0, cv.width, cv.height);
    // Büyük yapılar (duvarlar) açık renk, eşyalar/camlar ayrı renk
    for (const c of walls) {
      const tall = c.maxY - c.minY > 1.8 && c.tag === 'wall';
      g.fillStyle = c.tag === 'glass' ? 'rgba(120, 200, 220, 0.55)' : tall ? '#7fa7a3' : 'rgba(90, 130, 128, 0.55)';
      g.fillRect((c.minX - minX) * PX_PER_M, (c.minZ - minZ) * PX_PER_M,
        Math.max(1, (c.maxX - c.minX) * PX_PER_M), Math.max(1, (c.maxZ - c.minZ) * PX_PER_M));
    }
    this.baked = cv;
  }

  update(dt: number, px: number, pz: number, yaw: number, visible: boolean): void {
    this.setVisible(visible);
    if (!visible || !this.src || !this.baked || this.hidden) return;
    this.acc += dt;
    if (this.acc < 1 / 30) return;
    this.acc = 0;

    const ctx = this.ctx;
    const w = this.canvas.width;
    const scale = (w / 2) / VIEW_RADIUS_M; // canvas px / metre
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, w);
    ctx.save();
    ctx.beginPath();
    ctx.arc(w / 2, w / 2, w / 2 - 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = 'rgba(4, 10, 12, 0.85)';
    ctx.fillRect(0, 0, w, w);

    ctx.translate(w / 2, w / 2);
    ctx.rotate(yaw); // oyuncunun baktığı yön hep yukarı
    ctx.scale(scale, scale);
    ctx.translate(-px, -pz);

    // Statik harita
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.baked, this.minX, this.minZ, this.baked.width / PX_PER_M, this.baked.height / PX_PER_M);

    // Kapılar
    for (const d of this.src.doors ?? []) {
      const c = d.collider;
      ctx.fillStyle = d.locked ? '#ff3b2a' : d.open > 0.05 ? '#38ff7a' : '#ffa020';
      ctx.fillRect(c.minX - 0.1, c.minZ - 0.1, c.maxX - c.minX + 0.2, c.maxZ - c.minZ + 0.2);
    }
    // Hedef / etkileşim noktaları
    for (const it of this.src.interactables ?? []) {
      if (it.used || !it.enabled) continue;
      ctx.fillStyle = '#ffe14a';
      ctx.beginPath();
      ctx.arc(it.pos.x, it.pos.z, 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
    // Uyanık düşmanlar
    ctx.fillStyle = '#ff4a4a';
    for (const e of this.src.infected ?? []) {
      if (e.hp <= 0 || e.state === 'dormant' || e.state === 'dead') continue;
      ctx.beginPath();
      ctx.arc(e.body.x, e.body.z, 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Oyuncu oku (merkez)
    ctx.save();
    ctx.translate(w / 2, w / 2);
    const a = w * 0.035;
    ctx.fillStyle = '#4af0e0';
    ctx.strokeStyle = '#001214';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -a * 1.4); ctx.lineTo(a, a); ctx.lineTo(0, a * 0.4); ctx.lineTo(-a, a);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();

    // Çerçeve
    ctx.strokeStyle = 'rgba(98, 148, 142, 0.7)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(w / 2, w / 2, w / 2 - 2, 0, Math.PI * 2);
    ctx.stroke();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    this.el.remove();
  }
}
