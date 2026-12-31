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
    const ao = 200 + clamp01(t.h) * 55;
    orm[i] = ao; orm[i + 1] = clamp01(t.rough) * 255; orm[i + 2] = clamp01(t.metal) * 255; orm[i + 3] = 255;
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

/** Çatlak cam dokusu: tek darbe merkezi, kenarlara doğru sönümlenen gerçekçi çatlaklar. */
export function crackedGlassTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024);
  ctx.clearRect(0, 0, 1024, 1024);
  let s = 12345; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);

  // Çok hafif kenar tozu (camın arkasındaki düşman ve tabelalar net okunur)
  const edge = ctx.createRadialGradient(512, 512, 260, 512, 512, 680);
  edge.addColorStop(0, 'rgba(180,200,205,0)');
  edge.addColorStop(1, 'rgba(120,140,145,0.16)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, 1024, 1024);

  // Tek darbe yıldızı (orta-sol bölme içinde kalır, çerçeveye taşmaz)
  const cx = 335, cy = 465;
  ctx.lineCap = 'round';
  const crack = (x: number, y: number, ang: number, len: number, w: number, depth: number) => {
    let px = x, py = y;
    const seg = Math.max(3, Math.floor(len / 22));
    for (let i = 0; i < seg; i++) {
      const t = 1 - i / seg;
      ang += (rnd() - 0.5) * 0.36;
      const l = (len / seg) * (0.75 + rnd() * 0.5);
      const nx = Math.min(540, Math.max(96, px + Math.cos(ang) * l));
      const ny = Math.min(890, Math.max(120, py + Math.sin(ang) * l));
      ctx.strokeStyle = `rgba(210,228,235,${(0.62 * t + 0.08).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.6, w * t);
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(nx, ny); ctx.stroke();
      if (depth > 0 && i > 0 && i < seg - 1 && rnd() < 0.25) {
        crack(nx, ny, ang + (rnd() < 0.5 ? 1 : -1) * (0.45 + rnd() * 0.55), len * 0.36 * t, w * 0.65, depth - 1);
      }
      px = nx; py = ny;
    }
  };
  for (let i = 0; i < 9; i++) {
    crack(cx, cy, (i / 9) * Math.PI * 2 + (rnd() - 0.5) * 0.32, 95 + rnd() * 145, 2.0, 1);
  }
  // Darbe çevresi küçük halka
  ctx.strokeStyle = 'rgba(220,235,240,0.48)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  for (let a = 0; a <= Math.PI * 2 + 0.3; a += 0.42) {
    const rr = 22 + rnd() * 12;
    const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
    a === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.fillStyle = 'rgba(210,228,234,0.34)';
  ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2); ctx.fill();

  // Diğer bölmelerde sadece çok ince 2 çizik
  ctx.strokeStyle = 'rgba(200,220,228,0.14)';
  ctx.lineWidth = 0.9;
  for (const [x1, y1, x2, y2] of [[690, 260, 745, 315], [840, 620, 885, 650]]) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }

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
  const maxW = c.width - 72;
  let titlePx = Math.floor(c.height * (sub ? 0.36 : 0.46));
  ctx.font = `700 ${titlePx}px "Segoe UI", Arial, sans-serif`;
  while (titlePx > 18 && ctx.measureText(title).width > maxW) {
    titlePx -= 2;
    ctx.font = `700 ${titlePx}px "Segoe UI", Arial, sans-serif`;
  }
  ctx.fillText(title, c.width / 2, sub ? c.height * 0.37 : c.height / 2);
  if (sub) {
    let subPx = Math.floor(c.height * 0.19);
    ctx.font = `500 ${subPx}px "Segoe UI", Arial, sans-serif`;
    while (subPx > 12 && ctx.measureText(sub).width > maxW) {
      subPx -= 1;
      ctx.font = `500 ${subPx}px "Segoe UI", Arial, sans-serif`;
    }
    ctx.fillStyle = style.sub ?? style.fg;
    ctx.fillText(sub, c.width / 2, c.height * 0.74);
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
  draw(lines: string[], color = '#6dffb0', bg = '#031208', title?: string, large = false): void {
    const key = `d|${large ? 1 : 0}|${title ?? ''}|${color}|${bg}|${lines.join('\n')}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    const { ctx, canvas: c } = this;
    ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = color; ctx.textBaseline = 'top';
    let y = large ? 18 : 14;
    if (title) {
      ctx.font = large ? '700 38px "Courier New", monospace' : '700 26px "Courier New", monospace';
      ctx.fillText(title, 18, y, c.width - 36);
      y += large ? 58 : 40;
    }
    ctx.font = large ? '700 30px "Courier New", monospace' : '600 20px "Courier New", monospace';
    for (const l of lines) { ctx.fillText(l, 18, y, c.width - 36); y += large ? 46 : 28; }
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let i = 0; i < c.height; i += 4) ctx.fillRect(0, i, c.width, 1.2);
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

export type DecalKind = 'blood_splatter' | 'blood_drag' | 'rust_leak' | 'grime_stain' | 'bullet_holes' | 'biohazard_stencil';

/** Yüzey tekrarını kıran 6 prosedürel decal dokusu (şeffaf PNG-benzeri CanvasTexture). */
export function decalTexture(kind: DecalKind): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = canvas(S);
  ctx.clearRect(0, 0, S, S);
  const rnd = (s: number) => hash(Math.floor(s * 17.3), Math.floor(s * 31.7), 97);

  if (kind === 'blood_splatter') {
    for (let i = 0; i < 22; i++) {
      const a = rnd(i * 1.1) * Math.PI * 2;
      const d = rnd(i * 2.3) * 70;
      const r = 8 + rnd(i * 3.7) * 26;
      const cx = 128 + Math.cos(a) * d;
      const cy = 128 + Math.sin(a) * d;
      const g = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
      g.addColorStop(0, 'rgba(62, 6, 8, 0.92)');
      g.addColorStop(0.65, 'rgba(92, 10, 12, 0.76)');
      g.addColorStop(1, 'rgba(70, 4, 6, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'blood_drag') {
    // Düzensiz organik kan sürüklenme lekesi (paralel çizgi yapaylığı yok)
    for (let i = 0; i < 18; i++) {
      const t = i / 17;
      const x = 32 + t * 190 + (rnd(i * 1.7) - 0.5) * 26;
      const y = 128 + (rnd(i * 2.9) - 0.5) * 44 * (1 - t * 0.35);
      const rx = 18 + rnd(i * 3.3) * 32 * (1 - t * 0.45);
      const ry = 10 + rnd(i * 4.7) * 24 * (1 - t * 0.35);
      const g = ctx.createRadialGradient(x, y, rx * 0.08, x, y, Math.max(rx, ry));
      g.addColorStop(0, `rgba(64, 7, 9, ${(0.72 * (1 - t * 0.45)).toFixed(3)})`);
      g.addColorStop(0.55, `rgba(82, 10, 12, ${(0.48 * (1 - t * 0.45)).toFixed(3)})`);
      g.addColorStop(1, 'rgba(54, 5, 7, 0)');
      ctx.fillStyle = g;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((rnd(i * 5.1) - 0.5) * 0.9);
      ctx.scale(1, ry / rx);
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    for (let i = 0; i < 12; i++) {
      const x = 44 + rnd(i * 7.3) * 176;
      const y = 94 + rnd(i * 8.1) * 68;
      const r = 3 + rnd(i * 6.2) * 8;
      ctx.fillStyle = `rgba(66, 6, 8, ${(0.3 + rnd(i * 2.1) * 0.45).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'rust_leak') {
    for (let i = 0; i < 14; i++) {
      const x = 36 + rnd(i * 4.1) * 184;
      const len = 85 + rnd(i * 1.9) * 150;
      const w = 8 + rnd(i * 2.7) * 16;
      const g = ctx.createLinearGradient(x, 8, x, 8 + len);
      g.addColorStop(0, 'rgba(92, 42, 16, 0.78)');
      g.addColorStop(0.45, 'rgba(78, 36, 14, 0.48)');
      g.addColorStop(1, 'rgba(60, 28, 12, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, 8 + len * 0.5, w * 0.5, len * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'grime_stain') {
    const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 120);
    g.addColorStop(0, 'rgba(18, 22, 20, 0.72)');
    g.addColorStop(0.55, 'rgba(26, 30, 26, 0.42)');
    g.addColorStop(1, 'rgba(26, 30, 26, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 16; i++) {
      const rx = 44 + rnd(i * 3.1) * 168;
      const ry = 44 + rnd(i * 5.2) * 168;
      const rr = 14 + rnd(i * 1.7) * 28;
      const sg = ctx.createRadialGradient(rx, ry, 2, rx, ry, rr);
      sg.addColorStop(0, 'rgba(16, 18, 16, 0.35)');
      sg.addColorStop(1, 'rgba(16, 18, 16, 0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(rx, ry, rr, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'bullet_holes') {
    for (let i = 0; i < 5; i++) {
      const hx = 60 + rnd(i * 2.9) * 136;
      const hy = 60 + rnd(i * 4.3) * 136;
      const halo = ctx.createRadialGradient(hx, hy, 2, hx, hy, 26);
      halo.addColorStop(0, 'rgba(12, 12, 12, 0.95)');
      halo.addColorStop(0.28, 'rgba(72, 74, 70, 0.72)');
      halo.addColorStop(0.6, 'rgba(42, 42, 40, 0.32)');
      halo.addColorStop(1, 'rgba(42, 42, 40, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(hx, hy, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(8, 8, 8, 0.96)';
      ctx.beginPath();
      ctx.arc(hx, hy, 4.5 + rnd(i) * 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // biohazard_stencil (üstte sembol diski, altta ayrı yüksek kontrastlı yazı bandı)
    ctx.save();
    ctx.translate(128, 92);
    ctx.fillStyle = 'rgba(18, 14, 6, 0.84)';
    ctx.beginPath();
    ctx.arc(0, 0, 74, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(242, 188, 40, 0.8)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 70, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.96;
    ctx.strokeStyle = '#f2bc28';
    ctx.lineWidth = 9;
    for (let k = 0; k < 3; k++) {
      const a = (k * Math.PI * 2) / 3 - Math.PI / 2;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 27, Math.sin(a) * 27, 25, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'destination-out';
    for (let k = 0; k < 3; k++) {
      const a = (k * Math.PI * 2) / 3 - Math.PI / 2;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 33, Math.sin(a) * 33, 14, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = '#f2bc28';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Alt yazı bandı (sembol diskinden tamamen ayrı, fener altında silinmeyen koyu zemin)
    ctx.fillStyle = 'rgba(14, 11, 5, 0.92)';
    ctx.fillRect(10, 184, 236, 52);
    ctx.strokeStyle = '#f2bc28';
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 184, 236, 52);
    ctx.fillStyle = '#f7ca48';
    ctx.font = 'bold 24px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('BİYOTEHLİKE 03', 128, 211);
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
