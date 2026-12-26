import * as THREE from 'three';
import { fbm } from '../assets/ProceduralTextures';

export interface DoctorPbrMaps {
  skin: { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture };
  coat: { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture };
  cloth: { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture };
  badge: { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture };
}

let cachedMaps: DoctorPbrMaps | null = null;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

function toTex(c: HTMLCanvasElement, srgb: boolean, repeat = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  return t;
}

function heightToNormal(height: Float32Array, w: number, h: number, strength: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(w, h);
  const out = new Uint8ClampedArray(w * h * 4);
  const at = (x: number, y: number) => height[((y + h) % h) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      let nx = -dx * strength, ny = dy * strength, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const i = (y * w + x) * 4;
      out[i] = (nx * 0.5 + 0.5) * 255;
      out[i + 1] = (ny * 0.5 + 0.5) * 255;
      out[i + 2] = (nz * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  }
  ctx.putImageData(new ImageData(out as unknown as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  return toTex(c, false);
}

/**
 * İlk bakışta enfekte olduğu anlaşılan doktor için özgün PBR dokuları:
 * - Fener açıkken bile parlamayan solgun, lekeli, damarlı alın/yanak cildi
 * - Koyu morumsu göz çukurları ve donuk cansız gözler
 * - Yarı açık karanlık ağız boşluğu ve çene/sakalda kurumuş kan
 * - Kirli, yıpranmış, kan lekeli pamuklu laboratuvar önlüğü + SEKTÖR-7 yaka kartı
 */
export function getDoctorPbrMaps(): DoctorPbrMaps {
  if (cachedMaps) return cachedMaps;

  // 256px: 4x hızlı CPU üretimi ve GPU yüklemesi, mipmap + 8x anizotropi ile 1m'de okunaklı
  const S = 256;
  const [skinC, skinCtx] = makeCanvas(S, S);
  const [skinRC, skinRCtx] = makeCanvas(S, S);
  const skinCol = new Uint8ClampedArray(S * S * 4);
  const skinR = new Uint8ClampedArray(S * S * 4);
  const skinH = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    const v = y / S; // 0 = kafa tepesi, 1 = çene/boyun
    for (let x = 0; x < S; x++) {
      const u = x / S; // 0.5 = tam yüz önü
      const pore = fbm(u, v, 3, 64, 17);
      const mottle = fbm(u, v, 5, 9, 31);
      const blotch = fbm(u, v, 4, 5, 89);
      const veinN = fbm(u, v, 4, 16, 53);
      const vein = veinN > 0.65 && veinN < 0.72 ? (1 - Math.abs(veinN - 0.685) / 0.035) : 0;

      // Solgun, hafif yeşilimsi-gri enfekte baz cilt (fener açıkken alın/yanak patlamaz)
      let r = 0.68 + (mottle - 0.5) * 0.22 + (pore - 0.5) * 0.06;
      let g = 0.71 + (mottle - 0.5) * 0.20 + (pore - 0.5) * 0.06;
      let b = 0.64 + (mottle - 0.5) * 0.18 + (pore - 0.5) * 0.06;
      let rough = 0.90 + (mottle - 0.5) * 0.08;
      let h = pore * 0.28 + mottle * 0.22 + vein * 0.22;

      // Alın ve yanaklarda enfekte lekelenme / morluk yamaları + belirgin alın kırışıklıkları
      const bruise = Math.max(0, blotch - 0.50) * 2.2;
      r -= bruise * 0.18; g -= bruise * 0.20; b -= bruise * 0.10;
      if (v > 0.18 && v < 0.37 && Math.abs(u - 0.5) < 0.17) {
        const wrinkle = Math.sin(v * 115 + mottle * 2.5) * 0.5 + 0.5;
        r -= wrinkle * 0.08; g -= wrinkle * 0.08; b -= wrinkle * 0.07;
        h -= wrinkle * 0.09;
      }

      // Şakak, alın ve yanaklarda koyu morumsu-yeşil damarlar
      r -= vein * 0.26; g -= vein * 0.18; b -= vein * 0.13;

      // Derin, koyu morumsu göz çukurları ve göz altı halkaları (u ≈ 0.43 & 0.57, v ≈ 0.46)
      const eyeL = Math.hypot((u - 0.43) * 1.40, (v - 0.465) * 1.90);
      const eyeR = Math.hypot((u - 0.57) * 1.40, (v - 0.465) * 1.90);
      const minEye = Math.min(eyeL, eyeR);
      const socket = Math.max(0, 1 - minEye / 0.135);
      r = r * (1 - socket * 0.78) + 0.12 * socket;
      g = g * (1 - socket * 0.80) + 0.09 * socket;
      b = b * (1 - socket * 0.68) + 0.14 * socket;
      h -= socket * 0.38;

      // Donuk, mat, bulanık gri-sarı ölü gözler
      if (minEye < 0.036) {
        const sclera = Math.min(1, (0.036 - minEye) / 0.014);
        r = r * (1 - sclera) + 0.76 * sclera;
        g = g * (1 - sclera) + 0.75 * sclera;
        b = b * (1 - sclera) + 0.65 * sclera;
        rough = 0.52;
        if (minEye < 0.016) {
          const pupil = 1 - minEye / 0.016;
          r = r * (1 - pupil * 0.55) + 0.26 * pupil * 0.55;
          g = g * (1 - pupil * 0.55) + 0.28 * pupil * 0.55;
          b = b * (1 - pupil * 0.55) + 0.24 * pupil * 0.55;
        }
      }

      // Yanak çöküntüsü gölgesi
      const cheekL = Math.hypot((u - 0.40) * 1.55, (v - 0.59) * 1.8);
      const cheekR = Math.hypot((u - 0.60) * 1.55, (v - 0.59) * 1.8);
      const hollow = Math.max(0, 1 - Math.min(cheekL, cheekR) / 0.11);
      r -= hollow * 0.14; g -= hollow * 0.14; b -= hollow * 0.11;
      h -= hollow * 0.15;

      // Yarı açık karanlık ağız boşluğu (u ≈ 0.5, v ≈ 0.685) + soluk üst diş izi + çene kanı
      const mouthGap = Math.hypot((u - 0.5) * 2.1, (v - 0.685) * 3.1);
      if (mouthGap < 0.082) {
        const mg = Math.min(1, (0.082 - mouthGap) / 0.035);
        r = r * (1 - mg) + 0.06 * mg;
        g = g * (1 - mg) + 0.02 * mg;
        b = b * (1 - mg) + 0.02 * mg;
        h -= mg * 0.45;
        // Üst dudak altında hafif soluk diş çizgisi
        if (v > 0.664 && v < 0.676 && Math.abs(u - 0.5) < 0.028) {
          r = 0.64; g = 0.60; b = 0.50;
        }
      }
      const chinBlood = Math.max(0, (1 - Math.hypot((u - 0.5) * 1.6, (v - 0.75) * 1.4) / 0.17) * (mottle * 1.65 - 0.18));
      if (chinBlood > 0.06) {
        const bm = Math.min(1, chinBlood * 1.45);
        r = r * (1 - bm) + 0.34 * bm;
        g = g * (1 - bm) + 0.05 * bm;
        b = b * (1 - bm) + 0.05 * bm;
        rough = rough * (1 - bm) + 0.36 * bm;
      }

      const i = (y * S + x) * 4;
      skinCol[i] = clamp(r) * 255; skinCol[i + 1] = clamp(g) * 255; skinCol[i + 2] = clamp(b) * 255; skinCol[i + 3] = 255;
      const rv = clamp(rough) * 255;
      skinR[i] = rv; skinR[i + 1] = rv; skinR[i + 2] = rv; skinR[i + 3] = 255;
      skinH[y * S + x] = h;
    }
  }
  skinCtx.putImageData(new ImageData(skinCol as unknown as Uint8ClampedArray<ArrayBuffer>, S, S), 0, 0);
  skinRCtx.putImageData(new ImageData(skinR as unknown as Uint8ClampedArray<ArrayBuffer>, S, S), 0, 0);

  // 2) Kirli, yıpranmış, kan lekeli, ince pamuklu laboratuvar önlüğü
  const [coatC, coatCtx] = makeCanvas(S, S);
  const [coatRC, coatRCtx] = makeCanvas(S, S);
  const coatCol = new Uint8ClampedArray(S * S * 4);
  const coatR = new Uint8ClampedArray(S * S * 4);
  const coatH = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    const v = y / S; // 0 = omuz/yaka, 1 = etek ucu
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const weave = (Math.sin(u * 1150) * 0.5 + Math.sin(v * 1150) * 0.5) * 0.018;
      const crease = fbm(u, v, 4, 6, 71, 2.3);
      const grime = fbm(u, v, 5, 7, 97);
      const wear = fbm(u, v, 4, 18, 29);

      // Yaka kiri + etek is/çamur yıpranması + genel sararma
      const collarDirt = Math.max(0, 1 - v / 0.22) * (0.25 + grime * 0.55);
      const hemDirt = Math.pow(v, 1.85) * (0.45 + grime * 0.65);
      const grimeAmt = Math.max(0, grime - 0.36) * 0.68 + hemDirt * 0.58 + collarDirt * 0.38;

      let r = 0.78 - grimeAmt * 0.34 + weave + (wear - 0.5) * 0.07;
      let g = 0.78 - grimeAmt * 0.37 + weave + (wear - 0.5) * 0.07;
      let b = 0.72 - grimeAmt * 0.42 + weave + (wear - 0.5) * 0.06;
      let rough = 0.90 - hemDirt * 0.06 + (wear - 0.5) * 0.08;
      let h = crease * 0.7 + weave * 2.0 + wear * 0.28;

      // Yıpranma çizikleri / lekeli cepler / kurumuş kan
      const s1 = Math.hypot((u - 0.44) * 1.4, (v - 0.34) * 1.5);
      const s2 = Math.hypot((u - 0.60) * 1.7, (v - 0.54) * 1.3);
      const s3 = Math.hypot((u - 0.28) * 1.9, (v - 0.70) * 1.4);
      const s4 = Math.hypot((u - 0.52) * 2.1, (v - 0.16) * 2.0);
      const stain = Math.max(0, 1 - Math.min(s1, s2 * 1.1, s3 * 1.15, s4 * 1.2) / 0.24) * (grime * 1.65 - 0.16);
      if (stain > 0.07) {
        const bm = Math.min(1, stain * 1.55);
        r = r * (1 - bm) + 0.24 * bm;
        g = g * (1 - bm) + 0.04 * bm;
        b = b * (1 - bm) + 0.04 * bm;
        rough = rough * (1 - bm) + 0.30 * bm;
      }

      const i = (y * S + x) * 4;
      coatCol[i] = clamp(r) * 255; coatCol[i + 1] = clamp(g) * 255; coatCol[i + 2] = clamp(b) * 255; coatCol[i + 3] = 255;
      const rv = clamp(rough) * 255;
      coatR[i] = rv; coatR[i + 1] = rv; coatR[i + 2] = rv; coatR[i + 3] = 255;
      coatH[y * S + x] = h;
    }
  }
  coatCtx.putImageData(new ImageData(coatCol as unknown as Uint8ClampedArray<ArrayBuffer>, S, S), 0, 0);
  coatRCtx.putImageData(new ImageData(coatR as unknown as Uint8ClampedArray<ArrayBuffer>, S, S), 0, 0);

  // 3) Kumaş (önlük altı forma ve pantolon — kirli dokuma)
  const C = 256;
  const [clC, clCtx] = makeCanvas(C, C);
  const [clRC, clRCtx] = makeCanvas(C, C);
  const clCol = new Uint8ClampedArray(C * C * 4);
  const clR = new Uint8ClampedArray(C * C * 4);
  const clH = new Float32Array(C * C);
  for (let y = 0; y < C; y++) {
    const v = y / C;
    for (let x = 0; x < C; x++) {
      const u = x / C;
      const wv = (Math.sin(u * 620) * 0.5 + Math.sin(v * 620) * 0.5) * 0.02;
      const n = fbm(u, v, 4, 8, 41);
      const base = 0.70 + (n - 0.5) * 0.18 + wv;
      const i = (y * C + x) * 4;
      clCol[i] = clamp(base * 0.94) * 255; clCol[i + 1] = clamp(base * 0.98) * 255; clCol[i + 2] = clamp(base * 0.95) * 255; clCol[i + 3] = 255;
      const rv = clamp(0.88 + (n - 0.5) * 0.12) * 255;
      clR[i] = rv; clR[i + 1] = rv; clR[i + 2] = rv; clR[i + 3] = 255;
      clH[y * C + x] = n * 0.45 + wv * 2.2;
    }
  }
  clCtx.putImageData(new ImageData(clCol as unknown as Uint8ClampedArray<ArrayBuffer>, C, C), 0, 0);
  clRCtx.putImageData(new ImageData(clR as unknown as Uint8ClampedArray<ArrayBuffer>, C, C), 0, 0);

  // 4) Okunaklı SEKTÖR-7 yaka kartı (hafif kirli lamine)
  const [bC, bCtx] = makeCanvas(256, 256);
  bCtx.fillStyle = '#cdd3d0';
  bCtx.fillRect(0, 0, 256, 256);
  bCtx.fillStyle = '#183d3a';
  bCtx.fillRect(0, 0, 256, 56);
  bCtx.fillStyle = '#f0a838';
  bCtx.font = '700 26px Arial, sans-serif';
  bCtx.textAlign = 'center';
  bCtx.fillText('SEKTÖR-7', 128, 38);
  bCtx.fillStyle = '#253133';
  bCtx.fillRect(22, 74, 78, 96);
  bCtx.fillStyle = '#74827c';
  bCtx.beginPath(); bCtx.arc(61, 108, 18, 0, Math.PI * 2); bCtx.fill();
  bCtx.fillRect(38, 130, 46, 36);
  bCtx.fillStyle = '#141a1c';
  bCtx.textAlign = 'left';
  bCtx.font = '700 18px Arial, sans-serif';
  bCtx.fillText('DR. ARSLAN', 112, 104);
  bCtx.font = '600 14px Arial, sans-serif';
  bCtx.fillStyle = '#8b1e1a';
  bCtx.fillText('KARANTİNA', 112, 132);
  bCtx.fillStyle = '#2a3335';
  bCtx.fillText('ID: S7-0412', 112, 156);
  bCtx.fillStyle = '#8e1c18';
  bCtx.fillRect(0, 210, 256, 46);
  const [bRC, bRCtx] = makeCanvas(64, 64);
  bRCtx.fillStyle = 'rgb(88,88,88)';
  bRCtx.fillRect(0, 0, 64, 64);

  cachedMaps = {
    skin: {
      map: toTex(skinC, true),
      normalMap: heightToNormal(skinH, S, S, 1.4),
      roughnessMap: toTex(skinRC, false),
    },
    coat: {
      map: toTex(coatC, true),
      normalMap: heightToNormal(coatH, S, S, 2.0),
      roughnessMap: toTex(coatRC, false),
    },
    cloth: {
      map: toTex(clC, true, 2),
      normalMap: heightToNormal(clH, C, C, 1.5),
      roughnessMap: toTex(clRC, false, 2),
    },
    badge: {
      map: toTex(bC, true),
      roughnessMap: toTex(bRC, false),
    },
  };
  return cachedMaps;
}

export interface PbrTriple {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface ArchetypePbrMaps {
  fastSkin: PbrTriple;
  heavySkin: PbrTriple;
  screamerSkin: PbrTriple;
  dustyWorkwear: PbrTriple;
  hardHat: PbrTriple;
  scrubCap: PbrTriple;
}

let cachedArchMaps: ArchetypePbrMaps | null = null;

/** Doktor V2 cilt üreticisini parametrelerle yeniden kullanarak hızlı/dayanıklı/çığlıkçı cilt dokusu üretir. */
function buildInfectedSkin(opts: {
  seedOffset: number;
  baseRgb: [number, number, number];
  eyeV: number;
  eyeUOff: number;
  mouthV: number;
  mouthScaleY: number;
  lesionBoost: number;
  bloodBoost: number;
}): PbrTriple {
  // 256px: 4x hızlı CPU üretimi ve GPU yüklemesi, mipmap + 8x anizotropi ile 1m'de okunaklı
  const S = 256;
  const [c, ctx] = makeCanvas(S, S);
  const [rc, rctx] = makeCanvas(S, S);
  const col = new Uint8ClampedArray(S * S * 4);
  const rou = new Uint8ClampedArray(S * S * 4);
  const hgt = new Float32Array(S * S);
  const sd = opts.seedOffset;

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const pore = fbm(u, v, 3, 64, 17 + sd);
      const mottle = fbm(u, v, 5, 9, 31 + sd);
      const blotch = fbm(u, v, 4, 6, 89 + sd);
      const veinN = fbm(u, v, 4, 16, 53 + sd);
      const vein = veinN > 0.64 && veinN < 0.72 ? (1 - Math.abs(veinN - 0.68) / 0.04) : 0;

      let r = opts.baseRgb[0] + (mottle - 0.5) * 0.22 + (pore - 0.5) * 0.06;
      let g = opts.baseRgb[1] + (mottle - 0.5) * 0.20 + (pore - 0.5) * 0.06;
      let b = opts.baseRgb[2] + (mottle - 0.5) * 0.18 + (pore - 0.5) * 0.06;
      let rough = 0.90 + (mottle - 0.5) * 0.08;
      let h = pore * 0.26 + mottle * 0.22 + vein * 0.22;

      // Enfeksiyon lekeleri, morluklar ve alın kırışıklıkları
      const bruise = Math.max(0, blotch - 0.48) * 2.1 * opts.lesionBoost;
      r -= bruise * 0.18; g -= bruise * 0.22; b -= bruise * 0.12;
      if (v > 0.16 && v < 0.36 && Math.abs(u - 0.5) < 0.18) {
        const wrinkle = Math.sin(v * 110 + mottle * 2.4) * 0.5 + 0.5;
        r -= wrinkle * 0.07; g -= wrinkle * 0.07; b -= wrinkle * 0.06;
        h -= wrinkle * 0.08;
      }
      r -= vein * 0.25 * opts.lesionBoost;
      g -= vein * 0.17 * opts.lesionBoost;
      b -= vein * 0.12 * opts.lesionBoost;

      // Koyu morumsu göz çukurları + donuk cansız gözler
      const eyeL = Math.hypot((u - (0.5 - opts.eyeUOff)) * 1.4, (v - opts.eyeV) * 1.95);
      const eyeR = Math.hypot((u - (0.5 + opts.eyeUOff)) * 1.4, (v - opts.eyeV) * 1.95);
      const minEye = Math.min(eyeL, eyeR);
      const socket = Math.max(0, 1 - minEye / 0.13);
      r = r * (1 - socket * 0.78) + 0.11 * socket;
      g = g * (1 - socket * 0.80) + 0.08 * socket;
      b = b * (1 - socket * 0.68) + 0.14 * socket;
      h -= socket * 0.36;

      if (minEye < 0.036) {
        const sclera = Math.min(1, (0.036 - minEye) / 0.014);
        r = r * (1 - sclera) + 0.74 * sclera;
        g = g * (1 - sclera) + 0.74 * sclera;
        b = b * (1 - sclera) + 0.64 * sclera;
        rough = 0.52;
        if (minEye < 0.016) {
          const pupil = 1 - minEye / 0.016;
          r = r * (1 - pupil * 0.58) + 0.22 * pupil * 0.58;
          g = g * (1 - pupil * 0.58) + 0.24 * pupil * 0.58;
          b = b * (1 - pupil * 0.58) + 0.21 * pupil * 0.58;
        }
      }

      // Yanak çöküntüsü
      const cheekL = Math.hypot((u - 0.39) * 1.55, (v - (opts.eyeV + 0.14)) * 1.8);
      const cheekR = Math.hypot((u - 0.61) * 1.55, (v - (opts.eyeV + 0.14)) * 1.8);
      const hollow = Math.max(0, 1 - Math.min(cheekL, cheekR) / 0.115);
      r -= hollow * 0.15; g -= hollow * 0.15; b -= hollow * 0.12;
      h -= hollow * 0.15;

      // Karanlık yarı açık ağız boşluğu + çene/dudak kanı
      const mouthGap = Math.hypot((u - 0.5) * 2.0, (v - opts.mouthV) * opts.mouthScaleY);
      if (mouthGap < 0.086) {
        const mg = Math.min(1, (0.086 - mouthGap) / 0.035);
        r = r * (1 - mg) + 0.05 * mg;
        g = g * (1 - mg) + 0.015 * mg;
        b = b * (1 - mg) + 0.018 * mg;
        h -= mg * 0.45;
        if (v > opts.mouthV - 0.022 && v < opts.mouthV - 0.008 && Math.abs(u - 0.5) < 0.029) {
          r = 0.62; g = 0.58; b = 0.48;
        }
      }
      const chinBlood = Math.max(0, (1 - Math.hypot((u - 0.5) * 1.55, (v - (opts.mouthV + 0.07)) * 1.4) / 0.18) * (mottle * 1.65 - 0.15)) * opts.bloodBoost;
      if (chinBlood > 0.05) {
        const bm = Math.min(1, chinBlood * 1.45);
        r = r * (1 - bm) + 0.32 * bm;
        g = g * (1 - bm) + 0.045 * bm;
        b = b * (1 - bm) + 0.045 * bm;
        rough = rough * (1 - bm) + 0.36 * bm;
      }

      const i = (y * S + x) * 4;
      col[i] = clamp(r) * 255; col[i + 1] = clamp(g) * 255; col[i + 2] = clamp(b) * 255; col[i + 3] = 255;
      const rv = clamp(rough) * 255;
      rou[i] = rv; rou[i + 1] = rv; rou[i + 2] = rv; rou[i + 3] = 255;
      hgt[y * S + x] = h;
    }
  }
  ctx.putImageData(new ImageData(col as unknown as Uint8ClampedArray<ArrayBuffer>, S, S), 0, 0);
  rctx.putImageData(new ImageData(rou as unknown as Uint8ClampedArray<ArrayBuffer>, S, S), 0, 0);
  return {
    map: toTex(c, true),
    normalMap: heightToNormal(hgt, S, S, 1.4),
    roughnessMap: toTex(rc, false),
  };
}

/** Hızlı, dayanıklı ve çığlıkçı enfekteler için ortak PBR dokuları (önbellekli). */
export function getArchetypePbrMaps(): ArchetypePbrMaps {
  if (cachedArchMaps) return cachedArchMaps;

  // 1) Hızlı (parlak yeşil yerine solgun, lekeli, çökük yanaklı cilt)
  const fastSkin = buildInfectedSkin({
    seedOffset: 11,
    baseRgb: [0.68, 0.70, 0.64],
    eyeV: 0.43,
    eyeUOff: 0.068,
    mouthV: 0.68,
    mouthScaleY: 2.9,
    lesionBoost: 1.15,
    bloodBoost: 1.1,
  });

  // 2) Dayanıklı (beton tozlu + belirgin enfeksiyon lezyonlu ve damarlı cilt)
  const heavySkin = buildInfectedSkin({
    seedOffset: 29,
    baseRgb: [0.66, 0.67, 0.62],
    eyeV: 0.45,
    eyeUOff: 0.068,
    mouthV: 0.69,
    mouthScaleY: 3.1,
    lesionBoost: 1.35,
    bloodBoost: 1.2,
  });

  // 3) Çığlıkçı (çok solgun kül-gri cilt, derin göz çukuru ve çene açılımına hazır geniş ağız)
  const screamerSkin = buildInfectedSkin({
    seedOffset: 47,
    baseRgb: [0.67, 0.69, 0.66],
    eyeV: 0.46,
    eyeUOff: 0.065,
    mouthV: 0.70,
    mouthScaleY: 2.35,
    lesionBoost: 1.2,
    bloodBoost: 1.35,
  });

  // 4) Beton tozu ve aşınma dokusu (dayanıklı reflektörlü yelek & iş pantolonu)
  const W = 256;
  const [dwC, dwCtx] = makeCanvas(W, W);
  const [dwRC, dwRCtx] = makeCanvas(W, W);
  const dwCol = new Uint8ClampedArray(W * W * 4);
  const dwR = new Uint8ClampedArray(W * W * 4);
  const dwH = new Float32Array(W * W);
  for (let y = 0; y < W; y++) {
    const v = y / W;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const dust = fbm(u, v, 5, 7, 101);
      const scuff = fbm(u, v, 4, 22, 137);
      const weave = (Math.sin(u * 640) * 0.5 + Math.sin(v * 640) * 0.5) * 0.02;
      const lowerDust = Math.pow(v, 1.4) * (0.35 + dust * 0.55);
      const dAmt = Math.min(0.62, Math.max(0, dust - 0.35) * 0.55 + lowerDust * 0.52);
      // Beton tozu gri-bej rengiyle karışır (vertexColor çarpımı için parlak baz)
      const r = 0.88 - dAmt * 0.22 + (scuff - 0.5) * 0.12 + weave;
      const g = 0.88 - dAmt * 0.22 + (scuff - 0.5) * 0.12 + weave;
      const b = 0.86 - dAmt * 0.24 + (scuff - 0.5) * 0.11 + weave;
      const i = (y * W + x) * 4;
      dwCol[i] = clamp(r) * 255; dwCol[i + 1] = clamp(g) * 255; dwCol[i + 2] = clamp(b) * 255; dwCol[i + 3] = 255;
      const rv = clamp(0.86 + dAmt * 0.12 - (scuff - 0.5) * 0.14) * 255;
      dwR[i] = rv; dwR[i + 1] = rv; dwR[i + 2] = rv; dwR[i + 3] = 255;
      dwH[y * W + x] = dust * 0.4 + scuff * 0.45 + weave * 2.5;
    }
  }
  dwCtx.putImageData(new ImageData(dwCol as unknown as Uint8ClampedArray<ArrayBuffer>, W, W), 0, 0);
  dwRCtx.putImageData(new ImageData(dwR as unknown as Uint8ClampedArray<ArrayBuffer>, W, W), 0, 0);
  const dustyWorkwear: PbrTriple = {
    map: toTex(dwC, true),
    normalMap: heightToNormal(dwH, W, W, 1.8),
    roughnessMap: toTex(dwRC, false),
  };

  // 5) Çizikli/beton tozlu baret dokusu
  const [hhC, hhCtx] = makeCanvas(W, W);
  const [hhRC, hhRCtx] = makeCanvas(W, W);
  const hhCol = new Uint8ClampedArray(W * W * 4);
  const hhR = new Uint8ClampedArray(W * W * 4);
  const hhH = new Float32Array(W * W);
  for (let y = 0; y < W; y++) {
    const v = y / W;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const dust = fbm(u, v, 4, 8, 173);
      const scratch = fbm(u, v, 4, 28, 199);
      const sc = scratch > 0.66 ? (scratch - 0.66) * 2.5 : 0;
      const base = 0.90 - Math.max(0, dust - 0.42) * 0.25 - sc * 0.18;
      const i = (y * W + x) * 4;
      hhCol[i] = clamp(base) * 255; hhCol[i + 1] = clamp(base) * 255; hhCol[i + 2] = clamp(base * 0.97) * 255; hhCol[i + 3] = 255;
      const rv = clamp(0.42 + dust * 0.38 + sc * 0.25) * 255;
      hhR[i] = rv; hhR[i + 1] = rv; hhR[i + 2] = rv; hhR[i + 3] = 255;
      hhH[y * W + x] = dust * 0.25 - sc * 0.6;
    }
  }
  hhCtx.putImageData(new ImageData(hhCol as unknown as Uint8ClampedArray<ArrayBuffer>, W, W), 0, 0);
  hhRCtx.putImageData(new ImageData(hhR as unknown as Uint8ClampedArray<ArrayBuffer>, W, W), 0, 0);
  const hardHat: PbrTriple = {
    map: toTex(hhC, true),
    normalMap: heightToNormal(hhH, W, W, 1.5),
    roughnessMap: toTex(hhRC, false),
  };

  // 6) Yıpranmış sağlık çalışanı bonesi (petrol-teal kumaş, lastik kenar, kir/leke)
  const [scC, scCtx] = makeCanvas(W, W);
  const [scRC, scRCtx] = makeCanvas(W, W);
  const scCol = new Uint8ClampedArray(W * W * 4);
  const scR = new Uint8ClampedArray(W * W * 4);
  const scH = new Float32Array(W * W);
  for (let y = 0; y < W; y++) {
    const v = y / W;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const grime = fbm(u, v, 5, 7, 211);
      const fold = fbm(u, v, 4, 12, 229);
      const elastic = v > 0.80 ? Math.sin(u * 220) * 0.5 + 0.5 : 0;
      const gAmt = Math.max(0, grime - 0.38) * 0.55;
      let r = 0.28 - gAmt * 0.14 + (fold - 0.5) * 0.06;
      let g = 0.44 - gAmt * 0.20 + (fold - 0.5) * 0.06;
      let b = 0.43 - gAmt * 0.20 + (fold - 0.5) * 0.06;
      if (v > 0.80) { r *= 0.82; g *= 0.82; b *= 0.84; }
      const i = (y * W + x) * 4;
      scCol[i] = clamp(r) * 255; scCol[i + 1] = clamp(g) * 255; scCol[i + 2] = clamp(b) * 255; scCol[i + 3] = 255;
      const rv = clamp(0.88 + grime * 0.1) * 255;
      scR[i] = rv; scR[i + 1] = rv; scR[i + 2] = rv; scR[i + 3] = 255;
      scH[y * W + x] = fold * 0.45 + elastic * 0.4;
    }
  }
  scCtx.putImageData(new ImageData(scCol as unknown as Uint8ClampedArray<ArrayBuffer>, W, W), 0, 0);
  scRCtx.putImageData(new ImageData(scR as unknown as Uint8ClampedArray<ArrayBuffer>, W, W), 0, 0);
  const scrubCap: PbrTriple = {
    map: toTex(scC, true),
    normalMap: heightToNormal(scH, W, W, 1.6),
    roughnessMap: toTex(scRC, false),
  };

  cachedArchMaps = { fastSkin, heavySkin, screamerSkin, dustyWorkwear, hardHat, scrubCap };
  return cachedArchMaps;
}

function clamp(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
