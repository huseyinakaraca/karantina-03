import * as THREE from 'three';

/** Tamamen kod ile üretilen (özgün) PBR dokuları: albedo + normal + ORM (G=pürüzlülük, B=metal). */

function hash(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

/** Periyodik değer gürültüsü: x,y birim dokuda periyot px,py kafes aralığıyla döner. */
function vnoise(x: number, y: number, px: number, py: number, seed: number): number {
  const fx = Math.floor(x), fy = Math.floor(y);
  const tx = x - fx, ty = y - fy;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const w = (v: number, p: number) => ((v % p) + p) % p;
  const a = hash(w(fx, px), w(fy, py), seed), b = hash(w(fx + 1, px), w(fy, py), seed);
  const c = hash(w(fx, px), w(fy + 1, py), seed), d = hash(w(fx + 1, px), w(fy + 1, py), seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

export function fbm(u: number, v: number, oct: number, base: number, seed = 1, aspect = 1): number {
  let sum = 0, amp = 0.5, norm = 0, f = base;
  for (let o = 0; o < oct; o++) {
    const py = Math.max(1, Math.round(f * aspect));
    sum += amp * vnoise(u * f, v * py, f, py, seed + o * 17);
    norm += amp; amp *= 0.5; f *= 2;
  }
  return sum / norm;
}

export interface Texel { r: number; g: number; b: number; h: number; rough: number; metal: number }
export interface PBRSet { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; orm: THREE.CanvasTexture }

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas'); c.width = c.height = size;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

function tex(c: HTMLCanvasElement, srgb: boolean, aniso: number): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

export function buildPBR(size: number, painter: (u: number, v: number) => Texel, normalStrength: number, aniso = 8): PBRSet {
  const n = size;
  const albedo = new Uint8ClampedArray(n * n * 4), orm = new Uint8ClampedArray(n * n * 4);
  const height = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const t = painter(x / n, y / n);
    const i = (y * n + x) * 4;
    albedo[i] = clamp01(t.r) * 255; albedo[i + 1] = clamp01(t.g) * 255; albedo[i + 2] = clamp01(t.b) * 255; albedo[i + 3] = 255;
    orm[i] = 255; orm[i + 1] = clamp01(t.rough) * 255; orm[i + 2] = clamp01(t.metal) * 255; orm[i + 3] = 255;
    height[y * n + x] = t.h;
  }
  const normal = new Uint8ClampedArray(n * n * 4);
  const hAt = (x: number, y: number) => height[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = (hAt(x + 1, y - 1) + 2 * hAt(x + 1, y) + hAt(x + 1, y + 1)) - (hAt(x - 1, y - 1) + 2 * hAt(x - 1, y) + hAt(x - 1, y + 1));
    const dy = (hAt(x - 1, y + 1) + 2 * hAt(x, y + 1) + hAt(x + 1, y + 1)) - (hAt(x - 1, y - 1) + 2 * hAt(x, y - 1) + hAt(x + 1, y - 1));
    let nx = -dx * normalStrength, ny = dy * normalStrength, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * n + x) * 4;
    normal[i] = (nx * 0.5 + 0.5) * 255; normal[i + 1] = (ny * 0.5 + 0.5) * 255; normal[i + 2] = (nz * 0.5 + 0.5) * 255; normal[i + 3] = 255;
  }
  const mk = (data: Uint8ClampedArray, srgb: boolean) => {
    const [c, ctx] = canvas(n);
    ctx.putImageData(new ImageData(data as unknown as Uint8ClampedArray<ArrayBuffer>, n, n), 0, 0);
    return tex(c, srgb, aniso);
  };
  return { map: mk(albedo, true), normalMap: mk(normal, false), orm: mk(orm, false) };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const edgeDist = (t: number) => Math.min(t, 1 - t); // 0..0.5

/** Soğuk gri, kalıp izli beton duvar (2 m x 2 m). */
export function concretePainter(seed = 3): (u: number, v: number) => Texel {
  return (u, v) => {
    const n = fbm(u, v, 5, 4, seed);
    const fine = fbm(u, v, 3, 64, seed + 9);
    const stain = fbm(u, v, 4, 2, seed + 5, 6);
    const pit = fbm(u, v, 2, 48, seed + 11) > 0.72 ? 1 : 0;
    let b = 0.46 + (n - 0.5) * 0.28 + (fine - 0.5) * 0.12 - pit * 0.08 - Math.max(0, stain - 0.55) * 0.35;
    // kalıp derzi (yatay 2 adet) ve ankraj delikleri
    const seamV = Math.min(Math.abs(v - 0.5) , edgeDist(v)) < 0.004 ? 1 : 0;
    const seamU = edgeDist(u) < 0.003 ? 1 : 0;
    const seam = Math.max(seamV, seamU);
    const gx = (u * 4) % 1, gy = ((v * 2) + 0.25) % 1;
    const hole = Math.hypot(gx - 0.5, gy - 0.5) < 0.035 ? 1 : 0;
    b -= seam * 0.12 + hole * 0.15;
    return {
      r: b * 0.93, g: b * 0.98, b: b * 1.06,
      h: n * 0.6 + fine * 0.25 - pit * 0.35 - seam * 0.5 - hole * 0.5,
      rough: 0.88 - (fine - 0.5) * 0.15, metal: 0,
    };
  };
}

/** Koyu beton zemin: derz çizgileri, yağ lekeleri, lastik izleri (4 m). */
export function floorPainter(seed = 7): (u: number, v: number) => Texel {
  return (u, v) => {
    const n = fbm(u, v, 5, 4, seed);
    const fine = fbm(u, v, 3, 64, seed + 3);
    const oil = fbm(u, v, 3, 3, seed + 21);
    const streak = fbm(u, v, 3, 2, seed + 31, 8);
    let b = 0.30 + (n - 0.5) * 0.22 + (fine - 0.5) * 0.1 - Math.max(0, streak - 0.6) * 0.2;
    const joint = (edgeDist(u) < 0.004 || edgeDist(v) < 0.004 || Math.abs(u - 0.5) < 0.0025 || Math.abs(v - 0.5) < 0.0025) ? 1 : 0;
    b -= joint * 0.14;
    const oilMask = oil > 0.62 ? (oil - 0.62) * 3 : 0;
    return {
      r: b * 0.95 - oilMask * 0.05, g: b * 0.99 - oilMask * 0.05, b: b * 1.05 - oilMask * 0.03,
      h: n * 0.4 + fine * 0.2 - joint * 0.6,
      rough: lerp(0.78, 0.32, clamp01(oilMask * 1.5)), metal: 0,
    };
  };
}

/** Petrol yeşili boyalı çelik panel: perçinler, aşınmış kenarlar, pas akıntıları (2 m). */
export function paintedSteelPainter(seed = 11, hue: [number, number, number] = [0.07, 0.25, 0.26]): (u: number, v: number) => Texel {
  return (u, v) => {
    const n = fbm(u, v, 5, 4, seed);
    const fine = fbm(u, v, 3, 48, seed + 4);
    const wearN = fbm(u, v, 4, 16, seed + 8);
    const rustN = fbm(u, v, 4, 3, seed + 13, 5);
    const eu = edgeDist((u * 2) % 1), ev = edgeDist((v * 1) % 1); // 2 panel yatay, 1 dikey
    const ed = Math.min(eu, ev);
    const seam = ed < 0.006 ? 1 : 0;
    const wear = clamp01((0.045 - ed) * 28) * clamp01(wearN * 1.6 - 0.35) + (n > 0.74 ? (n - 0.74) * 4 : 0) * clamp01(wearN * 2 - 0.5);
    // perçinler
    const rx = ((u * 2) % 1), ry = v % 1;
    const rivetPos = [0.06, 0.94];
    let rivet = 0;
    for (const a of rivetPos) for (let k = 0; k < 6; k++) {
      const cy = (k + 0.5) / 6;
      if (Math.hypot((rx - a) * 2, ry - cy) < 0.022) rivet = 1;
    }
    const rust = clamp01((rustN - 0.52) * 3) * clamp01(wear * 1.4 + 0.15) * clamp01(1.2 - v * 0.8);
    const paintShade = 0.8 + (n - 0.5) * 0.5 + (fine - 0.5) * 0.15;
    let r = hue[0] * paintShade, g = hue[1] * paintShade, b = hue[2] * paintShade;
    const bare = clamp01(wear);
    r = lerp(r, 0.42, bare); g = lerp(g, 0.42, bare); b = lerp(b, 0.43, bare);
    r = lerp(r, 0.38, rust); g = lerp(g, 0.17, rust); b = lerp(b, 0.07, rust);
    const dark = seam * 0.5 + rivet * 0.25;
    return {
      r: r * (1 - dark), g: g * (1 - dark), b: b * (1 - dark),
      h: n * 0.15 + fine * 0.1 - seam * 0.7 + rivet * 0.6 - bare * 0.15,
      rough: lerp(0.5 + (fine - 0.5) * 0.15, 0.38, bare) + rust * 0.4,
      metal: clamp01(bare * 0.9 * (1 - rust)),
    };
  };
}

/** Sarı-siyah tehlike şeridi. */
export function hazardPainter(): (u: number, v: number) => Texel {
  return (u, v) => {
    const s = ((u + v) * 4) % 1;
    const yellow = s < 0.5;
    const n = fbm(u, v, 4, 8, 5), wear = n > 0.66 ? (n - 0.66) * 3 : 0;
    const base = yellow ? [0.78, 0.56, 0.06] : [0.04, 0.04, 0.045];
    return { r: lerp(base[0], 0.3, wear), g: lerp(base[1], 0.29, wear), b: lerp(base[2], 0.28, wear), h: n * 0.2, rough: 0.6, metal: 0 };
  };
}

/** Lastik/kauçuk benzeri kumaş & polimer kabartma (tabanca kabzası için). */
export function stipplePainter(): (u: number, v: number) => Texel {
  return (u, v) => {
    const gx = (u * 80) % 1, gy = (v * 80) % 1;
    const d = Math.hypot(gx - 0.5, gy - 0.5);
    const dot = d < 0.25 ? 1 : 0;
    return { r: 0.08, g: 0.084, b: 0.09, h: dot * 0.4, rough: 0.72, metal: 0.08 };
  };
}

/** Eldiven kumaşı: dokuma deseni. */
export function glovePainter(): (u: number, v: number) => Texel {
  return (u, v) => {
    const wv = Math.sin(u * 160) * 0.5 + Math.sin(v * 160) * 0.5;
    const n = fbm(u, v, 3, 16, 2);
    const b = 0.07 + n * 0.05 + wv * 0.008;
    return { r: b * 1.0, g: b * 1.02, b: b * 1.05, h: wv * 0.3 + n * 0.2, rough: 0.92, metal: 0 };
  };
}

/** Kutu / palet için aşınmış ahşap. */
export function woodPainter(seed = 5): (u: number, v: number) => Texel {
  return (u, v) => {
    const grain = fbm(u, v, 4, 2, seed, 24);
    const ring = Math.sin((v * 6 + grain * 4) * Math.PI * 2) * 0.5 + 0.5;
    const plank = edgeDist((u * 3) % 1) < 0.01 ? 1 : 0;
    const dirt = fbm(u, v, 4, 6, seed + 2);
    const b = 0.30 + ring * 0.08 + (dirt - 0.5) * 0.12 - plank * 0.15;
    return { r: b * 1.15, g: b * 0.85, b: b * 0.58, h: ring * 0.3 - plank * 0.7, rough: 0.82, metal: 0 };
  };
}

/** Çatlak cam dokusu: alfa kanalında çatlaklar. */
export function crackedGlassTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024);
  ctx.clearRect(0, 0, 1024, 1024);
  let s = 12345; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const cx = 300, cy = 420;
  ctx.strokeStyle = 'rgba(220,235,240,0.75)'; ctx.lineCap = 'round';
  const crack = (x: number, y: number, ang: number, len: number, w: number, depth: number) => {
    ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x, y);
    let px = x, py = y;
    const seg = Math.max(2, Math.floor(len / 28));
    for (let i = 0; i < seg; i++) {
      ang += (rnd() - 0.5) * 0.5; const l = len / seg;
      px += Math.cos(ang) * l; py += Math.sin(ang) * l; ctx.lineTo(px, py);
      if (depth > 0 && rnd() < 0.28) {
        ctx.stroke(); crack(px, py, ang + (rnd() < 0.5 ? 1 : -1) * (0.5 + rnd() * 0.7), len * 0.45, w * 0.6, depth - 1);
        ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(px, py);
      }
    }
    ctx.stroke();
  };
  for (let i = 0; i < 16; i++) crack(cx, cy, (i / 16) * Math.PI * 2 + rnd() * 0.3, 260 + rnd() * 420, 2.2, 2);
  for (let r = 40; r < 340; r += 55) { // eş merkezli halkalar
    ctx.lineWidth = 1.2; ctx.beginPath();
    for (let a = 0; a <= 6.4; a += 0.28) { const rr = r * (1 + (rnd() - 0.5) * 0.12); const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr; a === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(200,220,225,0.35)'; ctx.beginPath(); ctx.arc(cx, cy, 14, 0, 7); ctx.fill();
  // ikinci küçük çatlak
  for (let i = 0; i < 7; i++) crack(820, 200, rnd() * 6.28, 120 + rnd() * 160, 1.6, 1);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export interface SignStyle { bg: string; fg: string; sub?: string; border?: string }

export function signTexture(title: string, sub: string, style: SignStyle, w = 512, h = 160): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024);
  c.width = w * 2; c.height = h * 2;
  ctx.fillStyle = style.bg; ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = style.border ?? style.fg; ctx.lineWidth = 8; ctx.strokeRect(14, 14, c.width - 28, c.height - 28);
  ctx.fillStyle = style.fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.floor(c.height * (sub ? 0.4 : 0.5))}px "Arial Narrow", Arial, sans-serif`;
  ctx.fillText(title, c.width / 2, sub ? c.height * 0.38 : c.height / 2, c.width - 60);
  if (sub) {
    ctx.font = `500 ${Math.floor(c.height * 0.2)}px Arial, sans-serif`; ctx.fillStyle = style.sub ?? style.fg;
    ctx.fillText(sub, c.width / 2, c.height * 0.74, c.width - 60);
  }
  // aşınma (hızlı 2B efekt)
  let s = 918273;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 42; i++) {
    ctx.fillStyle = rnd() < 0.5 ? `rgba(0,0,0,${(0.05 + rnd() * 0.12).toFixed(3)})` : `rgba(255,255,255,${(0.02 + rnd() * 0.05).toFixed(3)})`;
    ctx.fillRect(rnd() * c.width, rnd() * c.height, 8 + rnd() * 90, 4 + rnd() * 34);
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.16)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 12; i++) {
    const x = rnd() * c.width, y = rnd() * c.height;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rnd() - 0.5) * 90, y + (rnd() - 0.5) * 18); ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export interface ScreenIconItem {
  img: HTMLImageElement | null;
  color: string;
  text: string;
}

/** Yerel SVG ikonunu HTMLImageElement olarak yükler (Node/Vitest ortamında null döner). */
export function loadSvgIcon(url: string): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** Terminal/monitör ekranı: tarama çizgili metin ve renkli SVG ikon desteği (mipmap kapalı, önbellekli). */
export class ScreenCanvas {
  readonly canvas: HTMLCanvasElement;
  readonly texture: THREE.CanvasTexture;
  private ctx: CanvasRenderingContext2D;
  private lastKey = '';
  private static iconScratch: HTMLCanvasElement | null = null;
  private static iconScratchCtx: CanvasRenderingContext2D | null = null;

  constructor(w = 512, h = 320) {
    const [c, ctx] = canvas(w); c.width = w; c.height = h; this.canvas = c; this.ctx = ctx;
    this.texture = new THREE.CanvasTexture(c);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
  }
  draw(lines: string[], color = '#6dffb0', bg = '#031208', title?: string): void {
    const key = `d|${title ?? ''}|${color}|${bg}|${lines.join('\n')}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    const { ctx, canvas: c } = this;
    ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = color; ctx.font = '600 22px "Courier New", monospace'; ctx.textBaseline = 'top';
    let y = 14;
    if (title) { ctx.font = '700 26px "Courier New", monospace'; ctx.fillText(title, 18, y); y += 40; ctx.font = '600 20px "Courier New", monospace'; }
    for (const l of lines) { ctx.fillText(l, 18, y, c.width - 36); y += 28; }
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    for (let i = 0; i < c.height; i += 4) ctx.fillRect(0, i, c.width, 1.5);
    this.texture.needsUpdate = true;
  }
  drawStatus(title: string, titleColor: string, bg: string, rows: ScreenIconItem[], footerLines: string[], footerColor: string): void {
    const key = `s|${title}|${titleColor}|${bg}|${rows.map((r) => `${r.img ? 1 : 0}:${r.color}:${r.text}`).join('|')}|${footerLines.join('\n')}|${footerColor}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    const { ctx, canvas: c } = this;
    ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height);
    // Üst başlık çubuğu
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(0, 0, c.width, 52);
    ctx.fillStyle = titleColor;
    ctx.font = '700 26px "Courier New", monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 20, 27, c.width - 40);

    let y = 72;
    ctx.textBaseline = 'middle';
    for (const row of rows) {
      if (row.img) {
        this.drawTintedIcon(row.img, 20, y, 42, row.color);
      } else {
        ctx.fillStyle = row.color;
        ctx.fillRect(26, y + 8, 26, 26);
      }
      ctx.fillStyle = row.color;
      ctx.font = '700 23px "Courier New", monospace';
      ctx.fillText(row.text, 74, y + 21, c.width - 92);
      y += 58;
    }

    // Alt ayırıcı ve bilgi satırları
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(18, y + 6, c.width - 36, 2);
    y += 22;
    ctx.fillStyle = footerColor;
    ctx.font = '600 20px "Courier New", monospace';
    ctx.textBaseline = 'top';
    for (const l of footerLines) {
      ctx.fillText(l, 20, y, c.width - 40);
      y += 28;
    }

    // CRT tarama çizgileri
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let i = 0; i < c.height; i += 4) ctx.fillRect(0, i, c.width, 1.5);
    this.texture.needsUpdate = true;
  }
  private drawTintedIcon(img: HTMLImageElement, x: number, y: number, size: number, color: string): void {
    if (!ScreenCanvas.iconScratch) {
      ScreenCanvas.iconScratch = document.createElement('canvas');
      ScreenCanvas.iconScratch.width = ScreenCanvas.iconScratch.height = size;
      ScreenCanvas.iconScratchCtx = ScreenCanvas.iconScratch.getContext('2d');
    }
    const off = ScreenCanvas.iconScratch;
    const octx = ScreenCanvas.iconScratchCtx;
    if (!octx) return;
    if (off.width !== size || off.height !== size) { off.width = off.height = size; }
    octx.globalCompositeOperation = 'source-over';
    octx.clearRect(0, 0, size, size);
    octx.drawImage(img, 0, 0, size, size);
    octx.globalCompositeOperation = 'source-in';
    octx.fillStyle = color;
    octx.fillRect(0, 0, size, size);
    this.ctx.drawImage(off, x, y);
  }
}

export function radialSpriteTexture(inner = 'rgba(255,230,160,1)', outer = 'rgba(255,120,20,0)', mid = 'rgba(255,170,60,0.65)'): THREE.CanvasTexture {
  const [c, ctx] = canvas(128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, inner); g.addColorStop(0.38, mid); g.addColorStop(1, outer);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** Ağız parlaması: yıldız biçimli. */
export function muzzleFlashTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256);
  ctx.translate(128, 128);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 128);
  g.addColorStop(0, 'rgba(255,250,220,1)'); g.addColorStop(0.25, 'rgba(255,190,80,0.85)'); g.addColorStop(1, 'rgba(255,90,0,0)');
  ctx.fillStyle = g;
  for (let i = 0; i < 7; i++) {
    ctx.save(); ctx.rotate((i / 7) * Math.PI * 2 + 0.2);
    ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(120 - (i % 3) * 25, 0); ctx.lineTo(0, 10); ctx.closePath(); ctx.fill(); ctx.restore();
  }
  ctx.beginPath(); ctx.arc(0, 0, 38, 0, 7); ctx.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
