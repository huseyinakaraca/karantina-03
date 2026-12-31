import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const MAINTENANCE_PROP_FILES = [
  'medkit_case.glb',
  'ammo_box.glb',
  'weapon_case.glb',
  'fuse_holder.glb',
] as const;

export type MaintenancePropFile = (typeof MAINTENANCE_PROP_FILES)[number];

const cachedProps = new Map<string, THREE.Group>();
let loadPromise: Promise<number> | null = null;

function preloadSingle(loader: GLTFLoader, file: string): Promise<boolean> {
  if (cachedProps.has(file)) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    loader.load(
      `./models/maintenance/${file}`,
      (gltf) => {
        cachedProps.set(file, gltf.scene);
        resolve(true);
      },
      undefined,
      () => resolve(false),
    );
  });
}

/** Bakım koridoru GLB modellerini (ilk yardım, mühimmat, silah kasası, sigorta yuvası) yükler. */
export function preloadMaintenanceProps(): Promise<number> {
  if (cachedProps.size === MAINTENANCE_PROP_FILES.length) {
    return Promise.resolve(cachedProps.size);
  }
  if (loadPromise) return loadPromise;
  const loader = new GLTFLoader();
  loadPromise = Promise.all(MAINTENANCE_PROP_FILES.map((f) => preloadSingle(loader, f))).then(() => cachedProps.size);
  return loadPromise;
}

export function isMaintenancePropsLoaded(): boolean {
  return cachedProps.size > 0;
}

export function getLoadedMaintenancePropCount(): number {
  return cachedProps.size;
}

export interface CloneMaintenancePropOptions {
  /** Evrensel mühimmat kutularında kalibre yerine genel "MÜHİMMAT" etiketi kullanır. */
  genericAmmoLabel?: boolean;
  /** İlk yardım çantasında koyu bordo/kırmızı mat-saten gövde ve net işaret tonu uygular. */
  darkMedkit?: boolean;
}

let cachedGenericAmmoTex: THREE.CanvasTexture | null = null;
let cachedDarkMedkitLabelTex: THREE.CanvasTexture | null = null;

function getGenericAmmoLabelTexture(): THREE.CanvasTexture | null {
  if (cachedGenericAmmoTex) return cachedGenericAmmoTex;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#364129';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = '#c8aa4a';
  ctx.lineWidth = 8;
  ctx.strokeRect(12, 12, c.width - 24, c.height - 24);
  // Mermi siluetleri (kalibre belirtmeden okunaklı mühimmat işareti)
  ctx.fillStyle = '#d4b450';
  for (let i = 0; i < 3; i++) {
    const bx = 54 + i * 24;
    ctx.fillRect(bx, 72, 13, 56);
    ctx.beginPath();
    ctx.moveTo(bx, 72);
    ctx.quadraticCurveTo(bx + 6.5, 44, bx + 13, 72);
    ctx.fill();
  }
  ctx.fillStyle = '#e5cf78';
  ctx.font = 'bold 54px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MÜHİMMAT', 318, 92);
  ctx.fillStyle = '#c6d1b6';
  ctx.font = '600 22px "Segoe UI", Arial, sans-serif';
  ctx.fillText('YEDEK ŞARJÖR PAKETİ', 318, 138);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  cachedGenericAmmoTex = t;
  return t;
}

function getDarkMedkitLabelTexture(): THREE.CanvasTexture | null {
  if (cachedDarkMedkitLabelTex) return cachedDarkMedkitLabelTex;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#6c161a';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = '#d9d5cc';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, c.width - 36, c.height - 36);
  // Sol tarafta açık renk sağlık artı işareti
  ctx.fillStyle = '#e8e4dc';
  ctx.fillRect(58, 98, 92, 34);
  ctx.fillRect(87, 69, 34, 92);
  ctx.font = 'bold 48px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('İLK YARDIM', 316, 108);
  ctx.fillStyle = '#dfd9cf';
  ctx.font = '600 24px "Segoe UI", Arial, sans-serif';
  ctx.fillText('SAĞLIK ÇANTASI', 316, 158);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  cachedDarkMedkitLabelTex = t;
  return t;
}

/** Önbellekteki bir bakım prop GLB'sini paylaşım-güvenli olarak klonlar. */
export function cloneMaintenanceProp(
  file: MaintenancePropFile,
  envMap?: THREE.Texture | null,
  options?: CloneMaintenancePropOptions,
): THREE.Group | null {
  const cached = cachedProps.get(file);
  if (!cached) return null;
  const cloned = cached.clone(true);
  const ammoLabelTex = file === 'ammo_box.glb' && options?.genericAmmoLabel ? getGenericAmmoLabelTexture() : null;
  const medLabelTex = file === 'medkit_case.glb' && options?.darkMedkit ? getDarkMedkitLabelTexture() : null;
  cloned.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = file !== 'fuse_holder.glb';
    m.receiveShadow = true;
    const isLabel = m.name === 'TopLabel' || m.name === 'FrontLabel';
    const isMedShell = m.name === 'Body' || m.name === 'Lid';
    const matList = Array.isArray(m.material) ? m.material : [m.material];
    const nextMats = matList.map((mat) => {
      const std = mat as THREE.MeshStandardMaterial;
      if (!std || !std.isMeshStandardMaterial) return mat;
      const cm = std.clone();
      cm.emissive.setHex(0x000000);
      cm.emissiveIntensity = 0;
      if (file === 'ammo_box.glb') {
        if (isLabel && ammoLabelTex) {
          cm.map = ammoLabelTex;
          cm.color.setHex(0xffffff);
          cm.roughness = 0.68;
          cm.metalness = 0.08;
        } else if (isMedShell) {
          cm.roughness = Math.max(cm.roughness, 0.64);
        }
      } else if (file === 'medkit_case.glb' && options?.darkMedkit) {
        if (isLabel && medLabelTex) {
          cm.map = medLabelTex;
          cm.color.setHex(0xffffff);
          cm.roughness = 0.56;
          cm.metalness = 0.04;
        } else if (isMedShell) {
          cm.color.setHex(0x7a181c);
          cm.roughness = 0.50;
          cm.metalness = 0.08;
        } else if (m.name === 'FrontStripe') {
          cm.color.setHex(0xdedad2);
          cm.roughness = 0.62;
          cm.metalness = 0.05;
        }
      }
      if (envMap) {
        cm.envMap = envMap;
        cm.envMapIntensity = cm.metalness > 0.35 ? 0.55 : 0.25;
      }
      cm.needsUpdate = true;
      return cm;
    });
    m.material = Array.isArray(m.material) ? nextMats : nextMats[0];
  });
  return cloned;
}
