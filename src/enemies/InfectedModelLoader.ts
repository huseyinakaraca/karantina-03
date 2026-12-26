import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

export type InfectedType = 'slow' | 'fast' | 'heavy' | 'screamer';

export interface InfectedGlbInstance {
  root: THREE.Group;
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: {
    idle: THREE.AnimationAction | null;
    walk: THREE.AnimationAction | null;
    run: THREE.AnimationAction | null;
  };
  bones: {
    spine: THREE.Object3D | null;
    chest: THREE.Object3D | null;
    head: THREE.Object3D | null;
    leftArm: THREE.Object3D | null;
    rightArm: THREE.Object3D | null;
    leftFore: THREE.Object3D | null;
    rightFore: THREE.Object3D | null;
  };
  materials: THREE.MeshStandardMaterial[];
  screamLight: THREE.PointLight | null;
  baseEmissive: number;
  baseScale: THREE.Vector3;
}

const ARCHETYPE_LOOK: Record<InfectedType, { color: number; emissive: number; emissiveInt: number; rough: number; scale: [number, number, number] }> = {
  slow:     { color: 0xbac4b8, emissive: 0x0a140e, emissiveInt: 0.15, rough: 0.85, scale: [1.0, 1.0, 1.0] },
  fast:     { color: 0xbfa095, emissive: 0x260904, emissiveInt: 0.25, rough: 0.72, scale: [0.90, 0.96, 0.90] },
  heavy:    { color: 0x7e8d88, emissive: 0x061012, emissiveInt: 0.12, rough: 0.90, scale: [1.24, 1.14, 1.24] },
  screamer: { color: 0xcfb096, emissive: 0xff4a14, emissiveInt: 0.08, rough: 0.78, scale: [0.95, 1.06, 0.95] },
};

let cachedGltf: GLTF | null = null;
let loadPromise: Promise<GLTF | null> | null = null;
let normalizedScale = 1;
let normalizedOffsetY = 0;

/**
 * Polyfork "Bloated Drowned Seaman" (CC BY 4.0) GLB modelini tek sefer yükler ve önbelleğe alır.
 * Vitest / Node ortamında hata vermeden null döner.
 */
export function preloadInfectedModel(url = './models/infected.glb'): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (cachedGltf) return Promise.resolve(true);
  if (loadPromise) return loadPromise.then((g) => g !== null);

  loadPromise = new Promise((resolve) => {
    const loader = new GLTFLoader();
    loader.load(
      url,
      (gltf) => {
        // Orijinal modelin ayaklarını Y=0'a ve boyunu ~1.76m'ye normalize et
        gltf.scene.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const size = box.getSize(new THREE.Vector3());
        const h = size.y > 0.01 ? size.y : 1;
        normalizedScale = 1.76 / h;
        normalizedOffsetY = -box.min.y * normalizedScale;
        cachedGltf = gltf;
        resolve(gltf);
      },
      undefined,
      (err) => {
        console.warn('GLB enfekte modeli yüklenemedi, yedek rig kullanılacak:', err);
        resolve(null);
      },
    );
  });
  return loadPromise.then((g) => g !== null);
}

export function isInfectedGlbLoaded(): boolean {
  return cachedGltf !== null;
}

export function createInfectedGlbInstance(type: InfectedType): InfectedGlbInstance | null {
  if (!cachedGltf) return null;
  const look = ARCHETYPE_LOOK[type];

  const root = new THREE.Group();
  const model = SkeletonUtils.clone(cachedGltf.scene);

  // Polyfork / Mixamo karakterleri +Z'ye bakar; Infected.yaw 0 = -Z olduğu için π döndür
  model.rotation.y = Math.PI;
  model.scale.set(
    normalizedScale * look.scale[0],
    normalizedScale * look.scale[1],
    normalizedScale * look.scale[2],
  );
  model.position.y = normalizedOffsetY * look.scale[1];

  const materials: THREE.MeshStandardMaterial[] = [];
  model.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // Bazı GLB'lerde frustum culling kemik hareketinde yanlış kırpma yapabilir
    mesh.frustumCulled = false;
    const orig = mesh.material;
    if (Array.isArray(orig)) {
      mesh.material = orig.map((m) => {
        const c = m.clone() as THREE.MeshStandardMaterial;
        applyLook(c, look);
        materials.push(c);
        return c;
      });
    } else if (orig) {
      const c = orig.clone() as THREE.MeshStandardMaterial;
      applyLook(c, look);
      mesh.material = c;
      materials.push(c);
    }
  });

  root.add(model);

  // İskelet kemik referansları
  const findBone = (names: string[]): THREE.Object3D | null => {
    for (const n of names) {
      const found = model.getObjectByName(n);
      if (found) return found;
    }
    return null;
  };
  const bones = {
    spine: findBone(['Spine', 'spine']),
    chest: findBone(['Spine2', 'Spine1', 'chest']),
    head: findBone(['Head', 'head']),
    leftArm: findBone(['LeftArm', 'upperArmL']),
    rightArm: findBone(['RightArm', 'upperArmR']),
    leftFore: findBone(['LeftForeArm', 'foreArmL']),
    rightFore: findBone(['RightForeArm', 'foreArmR']),
  };

  // Animasyon karıştırıcısı
  const mixer = new THREE.AnimationMixer(model);
  const clipByName = (key: string) =>
    cachedGltf!.animations.find((a) => a.name.toLowerCase().includes(key)) ?? null;

  const mkAction = (clip: THREE.AnimationClip | null) => {
    if (!clip) return null;
    const act = mixer.clipAction(clip);
    act.setLoop(THREE.LoopRepeat, Infinity);
    return act;
  };

  const idle = mkAction(clipByName('idle'));
  const walk = mkAction(clipByName('walk'));
  const run = mkAction(clipByName('run'));
  if (idle) idle.play();

  // Özel (çığlıkçı) enfekte için uyarı ışığı
  let screamLight: THREE.PointLight | null = null;
  if (type === 'screamer') {
    screamLight = new THREE.PointLight(0xff4a18, 0.7, 5.5, 2);
    screamLight.position.set(0, 1.55, -0.25);
    root.add(screamLight);
  }

  return {
    root,
    model,
    mixer,
    actions: { idle, walk, run },
    bones,
    materials,
    screamLight,
    baseEmissive: look.emissiveInt,
    baseScale: model.scale.clone(),
  };
}

function applyLook(mat: THREE.MeshStandardMaterial, look: { color: number; emissive: number; emissiveInt: number; rough: number }): void {
  if (mat.color) mat.color.multiply(new THREE.Color(look.color));
  mat.roughness = Math.min(1, Math.max(0.2, look.rough));
  if (mat.emissive) {
    mat.emissive.setHex(look.emissive);
    mat.emissiveIntensity = look.emissiveInt;
  }
}
