import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { upgradeInfectedModel } from './DoctorUpgrader';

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
    neck: THREE.Object3D | null;
    head: THREE.Object3D | null;
    leftShoulder: THREE.Object3D | null;
    rightShoulder: THREE.Object3D | null;
    leftArm: THREE.Object3D | null;
    rightArm: THREE.Object3D | null;
    leftFore: THREE.Object3D | null;
    rightFore: THREE.Object3D | null;
    jaw: THREE.Object3D | null;
  };
  restQuats: Record<string, THREE.Quaternion>;
  restScales: Record<string, THREE.Vector3>;
  jawMorphMesh: THREE.Mesh | null;
  jawPivot: THREE.Group | null;
  materials: THREE.MeshStandardMaterial[];
  screamLight: THREE.PointLight | null;
  baseScale: THREE.Vector3;
  baseTiltX: number;
  baseTiltZ: number;
}

interface ArchetypeVisual {
  url: string;
  /** Orijinal vertex renklerini koruyarak tesise uygun kirli/solgun tonlama uygular (emissive YOK). */
  tint: number;
  rough: number;
  scale: [number, number, number];
  baseTiltX: number;
  baseTiltZ: number;
}

const ARCHETYPE_VISUALS: Record<InfectedType, ArchetypeVisual> = {
  slow: {
    url: './models/infected-slow.glb',     // Doctor — kirli/yıpranmış laboratuvar önlüğü
    tint: 0x829182,
    rough: 0.86,
    scale: [1.0, 1.0, 1.0],
    baseTiltX: 0.08,
    baseTiltZ: 0.04,
  },
  fast: {
    url: './models/infected-fast.glb',     // Teen Zombie — ince yırtık kıyafetli koşucu
    tint: 0x9ea398,
    rough: 0.80,
    scale: [0.94, 0.96, 0.94],
    baseTiltX: 0.04,
    baseTiltZ: -0.02,
  },
  heavy: {
    url: './models/infected-heavy.glb',    // Groundworker — iri koruyucu ekipmanlı bakım işçisi
    tint: 0x7a857c,
    rough: 0.88,
    scale: [1.15, 1.12, 1.16],
    baseTiltX: 0.02,
    baseTiltZ: 0,
  },
  screamer: {
    url: './models/infected-screamer.glb', // Masked Plague Nurse — maskeli sağlık personeli
    tint: 0x9fa3a0,
    rough: 0.82,
    scale: [0.97, 1.04, 0.97],
    baseTiltX: 0.03,
    baseTiltZ: -0.07,
  },
};

interface CachedEntry {
  gltf: GLTF;
  normScale: number;
  normOffsetY: number;
  upgraded: boolean;
  materials: THREE.MeshStandardMaterial[];
}

const cache = new Map<InfectedType, CachedEntry>();
let loadPromise: Promise<boolean> | null = null;
let legacyDoctorMode = false;

/** Geliştirme alanında eski/yeni doktor karşılaştırması için (yalnızca DEV). */
export function setLegacyDoctorMode(legacy: boolean): void {
  legacyDoctorMode = Boolean(import.meta.env.DEV && legacy);
}

/**
 * 4 tesis uyumlu Polyfork (CC BY 4.0) GLB modelini paralel yükler ve ayak/boy normalizasyonu yapar.
 * Vitest / Node ortamında hata vermeden false döner.
 */
export function preloadInfectedModel(_unusedUrl?: string): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (cache.size === 4) return Promise.resolve(true);
  if (loadPromise) return loadPromise;

  const loader = new GLTFLoader();
  const types: InfectedType[] = ['slow', 'fast', 'heavy', 'screamer'];
  const yieldFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

  loadPromise = (async () => {
    // 1) 4 GLB dosyasını ağdan paralel indir (henüz ağır normal/PBR işlemi yapma)
    const loaded = await Promise.all(
      types.map(
        (type) =>
          new Promise<{ type: InfectedType; gltf: GLTF | null }>((resolve) => {
            loader.load(
              ARCHETYPE_VISUALS[type].url,
              (gltf) => resolve({ type, gltf }),
              undefined,
              (err) => {
                console.warn(`GLB enfekte (${type}) yüklenemedi:`, err);
                resolve({ type, gltf: null });
              },
            );
          }),
      ),
    );

    // 2) Her arketipi ayrı animasyon karesinde yükselterek ana iş parçacığını kilitleme
    let allOk = true;
    for (const { type, gltf } of loaded) {
      if (!gltf) { allOk = false; continue; }
      await yieldFrame();
      gltf.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const size = box.getSize(new THREE.Vector3());
      const h = size.y > 0.01 ? size.y : 1;
      const normScale = 1.76 / h;
      const normOffsetY = -box.min.y * normScale;
      let upgraded = false;
      let materials: THREE.MeshStandardMaterial[] = [];
      if (!(type === 'slow' && legacyDoctorMode)) {
        const up = upgradeInfectedModel(gltf.scene, type);
        upgraded = true;
        materials = up.materials;
      }
      cache.set(type, { gltf, normScale, normOffsetY, upgraded, materials });
    }
    return allOk;
  })();

  return loadPromise;
}

export function isInfectedGlbLoaded(): boolean {
  return cache.size === 4;
}

export function createInfectedGlbInstance(type: InfectedType): InfectedGlbInstance | null {
  const entry = cache.get(type);
  if (!entry) return null;
  const vis = ARCHETYPE_VISUALS[type];

  const root = new THREE.Group();
  const model = SkeletonUtils.clone(entry.gltf.scene);

  // Polyfork / Mixamo karakterleri +Z'ye bakar; Infected.yaw 0 = -Z olduğu için π döndür
  model.rotation.y = Math.PI;
  model.scale.set(
    entry.normScale * vis.scale[0],
    entry.normScale * vis.scale[1],
    entry.normScale * vis.scale[2],
  );
  model.position.y = entry.normOffsetY * vis.scale[1];

  let materials: THREE.MeshStandardMaterial[] = [];
  const jawMorphMesh: THREE.Mesh | null = null;
  let jawPivot: THREE.Group | null = null;
  if (entry.upgraded) {
    // Önceden yükseltilmiş geometri, UV ve malzemeler paylaşılır; yalnızca klonlanan çene menteşesi bulunur
    materials = entry.materials;
    jawPivot = (model.getObjectByName('ScreamerJawPivot') as THREE.Group | undefined) ?? null;
  } else {
    model.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;

      const orig = mesh.material;
      const process = (m: THREE.Material): THREE.MeshStandardMaterial => {
        const c = m.clone() as THREE.MeshStandardMaterial;
        if (c.color) c.color.multiply(new THREE.Color(vis.tint));
        c.roughness = vis.rough;
        c.metalness = 0.04;
        c.flatShading = false;
        // Karanlıkta düz kırmızı/neon siluet oluşmaması için tüm gövde emissive sıfırlandı
        if (c.emissive) {
          c.emissive.setHex(0x000000);
          c.emissiveIntensity = 0;
        }
        materials.push(c);
        return c;
      };

      if (Array.isArray(orig)) mesh.material = orig.map(process);
      else if (orig) mesh.material = process(orig);
    });
  }

  root.add(model);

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
    neck: findBone(['Neck', 'neck']),
    head: findBone(['Head', 'head']),
    leftShoulder: findBone(['LeftShoulder', 'shoulderL']),
    rightShoulder: findBone(['RightShoulder', 'shoulderR']),
    leftArm: findBone(['LeftArm', 'upperArmL']),
    rightArm: findBone(['RightArm', 'upperArmR']),
    leftFore: findBone(['LeftForeArm', 'foreArmL']),
    rightFore: findBone(['RightForeArm', 'foreArmR']),
    jaw: findBone(['Face_Jaw', 'Jaw', 'jaw']),
  };

  const restQuats: Record<string, THREE.Quaternion> = {};
  const restScales: Record<string, THREE.Vector3> = {};
  for (const [k, b] of Object.entries(bones)) {
    if (b) {
      restQuats[k] = b.quaternion.clone();
      restScales[k] = b.scale.clone();
    }
  }

  const mixer = new THREE.AnimationMixer(model);
  const clipByName = (key: string) =>
    entry.gltf.animations.find((a) => a.name.toLowerCase().includes(key)) ?? null;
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

  // Çığlıkçı için yalnızca hazırlık/çığlık anında yanan lokal baş ışığı (normalde 0)
  let screamLight: THREE.PointLight | null = null;
  if (type === 'screamer') {
    screamLight = new THREE.PointLight(0xff5220, 0, 5.0, 2);
    screamLight.position.set(0, 1.58, -0.26);
    root.add(screamLight);
  }

  return {
    root,
    model,
    mixer,
    actions: { idle, walk, run },
    bones,
    restQuats,
    restScales,
    jawMorphMesh,
    jawPivot,
    materials,
    screamLight,
    baseScale: model.scale.clone(),
    baseTiltX: vis.baseTiltX,
    baseTiltZ: vis.baseTiltZ,
  };
}
