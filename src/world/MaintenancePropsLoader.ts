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

/** Önbellekteki bir bakım prop GLB'sini paylaşım-güvenli olarak klonlar. */
export function cloneMaintenanceProp(file: MaintenancePropFile, envMap?: THREE.Texture | null): THREE.Group | null {
  const cached = cachedProps.get(file);
  if (!cached) return null;
  const cloned = cached.clone(true);
  cloned.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = file !== 'fuse_holder.glb';
    m.receiveShadow = true;
    const matList = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of matList) {
      const std = mat as THREE.MeshStandardMaterial;
      if (!std || !std.isMeshStandardMaterial) continue;
      if (envMap) {
        std.envMap = envMap;
        std.envMapIntensity = std.metalness > 0.35 ? 0.55 : 0.25;
      }
    }
  });
  return cloned;
}
