import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const GENERATOR_PROP_FILES = [
  '01_Yakit_Varili.glb',
  '02_Atik_Varili.glb',
  '03_Dizel_Jenerator.glb',
  '04_Salter_Konsolu.glb',
  '05_Aydinlatma_Panosu.glb',
  '06_Kapi_Panosu.glb',
  '07_Emniyet_Platformu.glb',
  '08_Egzoz_Borusu.glb',
  '09_Tepe_Ikaz.glb',
  '10_Tavan_Armaturu.glb',
  '11_Devre_Tabelasi.glb',
  '12_Yedek_Sigorta.glb',
] as const;

export type GeneratorPropFile = (typeof GENERATOR_PROP_FILES)[number];

const cachedProps = new Map<string, THREE.Group>();
let loadPromise: Promise<number> | null = null;

function preloadSingle(loader: GLTFLoader, file: string): Promise<boolean> {
  if (cachedProps.has(file)) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    loader.load(
      `./models/generator/${file}`,
      (gltf) => {
        cachedProps.set(file, gltf.scene);
        resolve(true);
      },
      undefined,
      () => resolve(false),
    );
  });
}

/** 12 jeneratör odası GLB modelini paralel olarak yükler ve bellek önbelleğinde saklar. */
export function preloadGeneratorProps(): Promise<number> {
  if (cachedProps.size === GENERATOR_PROP_FILES.length) {
    return Promise.resolve(cachedProps.size);
  }
  if (loadPromise) return loadPromise;
  const loader = new GLTFLoader();
  loadPromise = Promise.all(GENERATOR_PROP_FILES.map((f) => preloadSingle(loader, f))).then(() => cachedProps.size);
  return loadPromise;
}

export function isGeneratorPropsLoaded(): boolean {
  return cachedProps.size > 0;
}

export function getLoadedGeneratorPropCount(): number {
  return cachedProps.size;
}

/**
 * Önbellekteki bir jeneratör prop GLB'sini paylaşım-güvenli olarak klonlar.
 * Geometriler ve dokular önbellekte paylaşılır; yeniden başlatmada bellek artışı olmaz.
 */
export function cloneGeneratorProp(file: GeneratorPropFile, envMap?: THREE.Texture | null): THREE.Group | null {
  const cached = cachedProps.get(file);
  if (!cached) return null;
  const cloned = cached.clone(true);
  cloned.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = file !== '10_Tavan_Armaturu.glb' && file !== '11_Devre_Tabelasi.glb' && file !== '12_Yedek_Sigorta.glb';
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
