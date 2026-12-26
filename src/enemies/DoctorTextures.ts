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
 * Yavaş enfekte doktor için özgün PBR dokuları (solgun/damarlı cilt + kirli/kanlı önlük +
 * dokuma kumaş + okunaklı SEKTÖR-7 yaka kartı). Harici dosya gerektirmez.
 */
export function getDoctorPbrMaps(): DoctorPbrMaps {
  if (cachedMaps) return cachedMaps;

  // 1) Solgun enfekte cilt (gözenek, koyu göz halkası, damar, kan lekesi, nemli/kuru roughness)
  const S = 512;
  const [skinC, skinCtx] = makeCanvas(S, S);
  const [skinRC, skinRCtx] = makeCanvas(S, S);
  const skinCol = new Uint8ClampedArray(S * S * 4);
  const skinR = new Uint8ClampedArray(S * S * 4);
  const skinH = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    const v = y / S; // 0 = üst (kafa tepesi), 1 = alt (çene/boyun/eller)
    for (let x = 0; x < S; x++) {
      const u = x / S; // 0.5 = yüzün tam önü
      const pore = fbm(u, v, 3, 56, 17);
      const mottle = fbm(u, v, 4, 7, 31);
      const veinN = fbm(u, v, 4, 14, 53);
      const vein = veinN > 0.68 && veinN < 0.725 ? (1 - Math.abs(veinN - 0.702) / 0.023) : 0;

      // Solgun hasta cilt tonu (vertex renkleriyle çarpılacak şekilde yüksek parlaklıkta)
      let r = 0.80 + (mottle - 0.5) * 0.16 + (pore - 0.5) * 0.05;
      let g = 0.86 + (mottle - 0.5) * 0.14 + (pore - 0.5) * 0.05;
      let b = 0.78 + (mottle - 0.5) * 0.14 + (pore - 0.5) * 0.05;
      let rough = 0.72 + (mottle - 0.5) * 0.18;
      let h = pore * 0.35 + mottle * 0.25 + vein * 0.28;

      // İnce morumsu/yeşilimsi enfekte damarlar
      r -= vein * 0.16; g -= vein * 0.08; b -= vein * 0.04;

      // Çökük koyu göz çukurları (yüz önü u ≈ 0.42 & 0.58, v ≈ 0.43)
      const eyeL = Math.hypot((u - 0.43) * 1.4, (v - 0.43) * 2.1);
      const eyeR = Math.hypot((u - 0.57) * 1.4, (v - 0.43) * 2.1);
      const socket = Math.max(0, 1 - Math.min(eyeL, eyeR) / 0.11);
      r -= socket * 0.36; g -= socket * 0.38; b -= socket * 0.34;
      h -= socket * 0.35;

      // Ağız/çene çevresinde kurumuş kan lekesi (u ≈ 0.5, v ≈ 0.64..0.82)
      const mouthD = Math.hypot((u - 0.5) * 1.6, (v - 0.68) * 1.4);
      const bloodMask = Math.max(0, (1 - mouthD / 0.18) * (mottle * 1.5 - 0.22));
      if (bloodMask > 0.05) {
        const bm = Math.min(1, bloodMask * 1.35);
        r = r * (1 - bm) + 0.36 * bm;
        g = g * (1 - bm) + 0.06 * bm;
        b = b * (1 - bm) + 0.06 * bm;
        rough = rough * (1 - bm) + 0.28 * bm;
        h += bm * 0.12;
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

  // 2) Kirli, kan lekeli, dokuma pamuklu laboratuvar önlüğü
  const [coatC, coatCtx] = makeCanvas(S, S);
  const [coatRC, coatRCtx] = makeCanvas(S, S);
  const coatCol = new Uint8ClampedArray(S * S * 4);
  const coatR = new Uint8ClampedArray(S * S * 4);
  const coatH = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    const v = y / S; // 0 = omuz/yaka, 1 = etek ucu
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const weave = (Math.sin(u * 1150) * 0.5 + Math.sin(v * 1150) * 0.5) * 0.02;
      const crease = fbm(u, v, 4, 5, 71, 2.2);
      const grime = fbm(u, v, 5, 6, 97);
      const fine = fbm(u, v, 3, 44, 13);

      // Etek ucuna doğru artan kir/is ve göğüste kan lekeleri
      const hemDirt = Math.pow(v, 2.1) * (0.35 + grime * 0.65);
      const grimeAmt = Math.max(0, grime - 0.44) * 0.55 + hemDirt * 0.52;
      let r = 0.88 - grimeAmt * 0.34 + weave + (fine - 0.5) * 0.05;
      let g = 0.89 - grimeAmt * 0.36 + weave + (fine - 0.5) * 0.05;
      let b = 0.86 - grimeAmt * 0.40 + weave + (fine - 0.5) * 0.05;
      let rough = 0.88 - hemDirt * 0.08 + (fine - 0.5) * 0.08;
      let h = crease * 0.6 + weave * 2.2 + fine * 0.2;

      // Göğüs / yaka / sol kol üzerinde koyu kurumuş ve ıslak kan lekeleri
      const s1 = Math.hypot((u - 0.44) * 1.4, (v - 0.34) * 1.6);
      const s2 = Math.hypot((u - 0.62) * 1.8, (v - 0.56) * 1.3);
      const s3 = Math.hypot((u - 0.26) * 2.0, (v - 0.72) * 1.5);
      const stain = Math.max(0, 1 - Math.min(s1, s2 * 1.15, s3 * 1.2) / 0.22) * (grime * 1.55 - 0.18);
      if (stain > 0.08) {
        const bm = Math.min(1, stain * 1.5);
        r = r * (1 - bm) + 0.28 * bm;
        g = g * (1 - bm) + 0.045 * bm;
        b = b * (1 - bm) + 0.045 * bm;
        rough = rough * (1 - bm) + 0.26 * bm;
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

  // 3) Kumaş (önlük altı forma ve pantolon için dokuma normal/roughness)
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
      const wv = (Math.sin(u * 620) * 0.5 + Math.sin(v * 620) * 0.5) * 0.022;
      const n = fbm(u, v, 4, 8, 41);
      const base = 0.80 + (n - 0.5) * 0.16 + wv;
      const i = (y * C + x) * 4;
      clCol[i] = clamp(base * 0.96) * 255; clCol[i + 1] = clamp(base) * 255; clCol[i + 2] = clamp(base * 0.98) * 255; clCol[i + 3] = 255;
      const rv = clamp(0.86 + (n - 0.5) * 0.14) * 255;
      clR[i] = rv; clR[i + 1] = rv; clR[i + 2] = rv; clR[i + 3] = 255;
      clH[y * C + x] = n * 0.4 + wv * 2.5;
    }
  }
  clCtx.putImageData(new ImageData(clCol as unknown as Uint8ClampedArray<ArrayBuffer>, C, C), 0, 0);
  clRCtx.putImageData(new ImageData(clR as unknown as Uint8ClampedArray<ArrayBuffer>, C, C), 0, 0);

  // 4) Okunaklı SEKTÖR-7 yaka kartı
  const [bC, bCtx] = makeCanvas(256, 256);
  bCtx.fillStyle = '#dde2e0';
  bCtx.fillRect(0, 0, 256, 256);
  bCtx.fillStyle = '#183d3a';
  bCtx.fillRect(0, 0, 256, 56);
  bCtx.fillStyle = '#f0a838';
  bCtx.font = '700 26px Arial, sans-serif';
  bCtx.textAlign = 'center';
  bCtx.fillText('SEKTÖR-7', 128, 38);
  bCtx.fillStyle = '#253133';
  bCtx.fillRect(22, 74, 78, 96);
  bCtx.fillStyle = '#7b8a84';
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
  bCtx.fillStyle = '#991e1a';
  bCtx.fillRect(0, 210, 256, 46);
  const [bRC, bRCtx] = makeCanvas(64, 64);
  bRCtx.fillStyle = 'rgb(64,64,64)';
  bRCtx.fillRect(0, 0, 64, 64);

  cachedMaps = {
    skin: {
      map: toTex(skinC, true),
      normalMap: heightToNormal(skinH, S, S, 1.5),
      roughnessMap: toTex(skinRC, false),
    },
    coat: {
      map: toTex(coatC, true),
      normalMap: heightToNormal(coatH, S, S, 1.8),
      roughnessMap: toTex(coatRC, false),
    },
    cloth: {
      map: toTex(clC, true, 2),
      normalMap: heightToNormal(clH, C, C, 1.4),
      roughnessMap: toTex(clRC, false, 2),
    },
    badge: {
      map: toTex(bC, true),
      roughnessMap: toTex(bRC, false),
    },
  };
  return cachedMaps;
}

function clamp(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
