import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Materials } from '../assets/Materials';
import { WEAPON_ORDER, type WeaponId } from './Weapon';

export const WEAPON_GLB_URLS: Record<WeaponId, string> = {
  pistol: './models/fps/s7-pistol-v2.glb',
  shotgun: './models/fps/s7-shotgun-v2.glb',
  smg: './models/fps/s7-smg-v2.glb',
  rifle: './models/fps/s7-rifle-v2.glb',
};

const ROOT_NAMES: Record<WeaponId, string> = {
  pistol: 'S7_Pistol_Root',
  shotgun: 'S7_Shotgun_Root',
  smg: 'S7_SMG_Root',
  rifle: 'S7_Rifle_Root',
};

const PROTECTED_NAMES = new Set<string>([
  'S7_Slide',
  'S7_Mag',
  'S7_Pump',
  'S7_ReloadShell',
  'S7_Arms_Rig',
  'S7_Hand_L',
  'S7_Hand_R',
  'S7_HandRig_L',
  'S7_HandRig_R',
]);

const cachedScenes = new Map<WeaponId, THREE.Group>();
const loadPromises = new Map<WeaponId, Promise<boolean>>();
const mergedReductions = new Map<WeaponId, number>();

export interface WeaponGlbInstance {
  root: THREE.Group;
  weaponRoot: THREE.Object3D | null;
  weaponScale: number;
  slide: THREE.Object3D | null;
  mag: THREE.Object3D | null;
  pump: THREE.Object3D | null;
  leftHand: THREE.Object3D | null;
  rightHand: THREE.Object3D | null;
  shellMesh: THREE.Object3D | null;
  skeletons: THREE.Skeleton[];
}

/** Klonlanan silah GLB örneklerinin paylaşımlı iskelet dokularını temizler (önbellek şablonuna dokunmaz). */
export function disposeWeaponGlbInstances(skeletons: THREE.Skeleton[]): void {
  const seen = new Set<THREE.Skeleton>();
  for (const s of skeletons) {
    if (!seen.has(s)) {
      seen.add(s);
      s.dispose();
    }
  }
}

/** Hareketli ve iskeletli alt hiyerarşilere dokunmadan silah gövdesindeki statik mesh'leri malzeme bazında birleştirir. */
function mergeStaticWeaponMeshes(scene: THREE.Group, id: WeaponId): number {
  const rootObj = scene.getObjectByName(ROOT_NAMES[id]);
  if (!rootObj) return 0;

  const protectedRoots = new Set<THREE.Object3D>();
  for (const name of PROTECTED_NAMES) {
    const o = scene.getObjectByName(name);
    if (o) protectedRoots.add(o);
  }
  const isProtected = (obj: THREE.Object3D): boolean => {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (protectedRoots.has(cur)) return true;
      cur = cur.parent;
    }
    return false;
  };

  scene.updateMatrixWorld(true);
  const invRootWorld = rootObj.matrixWorld.clone().invert();
  const buckets = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; sources: THREE.Mesh[] }>();
  const candidates: THREE.Mesh[] = [];

  rootObj.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh || (m as THREE.SkinnedMesh).isSkinnedMesh) return;
    if (isProtected(m)) return;
    if (Array.isArray(m.material) || !m.geometry) return;
    candidates.push(m);
  });

  if (candidates.length < 4) return 0;

  for (const m of candidates) {
    const srcGeo = m.geometry;
    if (!srcGeo.attributes.position) continue;
    const g = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const count = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    }
    const relMat = new THREE.Matrix4().multiplyMatrices(invRootWorld, m.matrixWorld);
    g.applyMatrix4(relMat);
    const mat = m.material as THREE.Material;
    let bucket = buckets.get(mat);
    if (!bucket) {
      bucket = { geos: [], sources: [] };
      buckets.set(mat, bucket);
    }
    bucket.geos.push(g);
    bucket.sources.push(m);
  }

  let saved = 0;
  for (const [mat, { geos, sources }] of buckets) {
    if (geos.length < 2) {
      geos.forEach((g) => g.dispose());
      continue;
    }
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const mergedMesh = new THREE.Mesh(merged, mat);
    mergedMesh.name = `${ROOT_NAMES[id]}_Merged_${mat.name || 'mat'}`;
    mergedMesh.frustumCulled = false;
    rootObj.add(mergedMesh);
    for (const s of sources) {
      if (s === rootObj) {
        s.geometry.dispose();
        s.geometry = new THREE.BufferGeometry();
      } else {
        s.parent?.remove(s);
        s.geometry.dispose();
      }
    }
    saved += sources.length - 1;
  }
  return saved;
}

export function preloadWeaponGlb(id: WeaponId, url = WEAPON_GLB_URLS[id]): Promise<boolean> {
  if (cachedScenes.has(id)) return Promise.resolve(true);
  const existing = loadPromises.get(id);
  if (existing) return existing;

  const loader = new GLTFLoader();
  const promise = new Promise<boolean>((resolve) => {
    loader.load(
      url,
      (gltf) => {
        try {
          mergedReductions.set(id, mergeStaticWeaponMeshes(gltf.scene, id));
        } catch {
          mergedReductions.set(id, 0);
        }
        cachedScenes.set(id, gltf.scene);
        resolve(true);
      },
      undefined,
      () => {
        resolve(false);
      },
    );
  });
  loadPromises.set(id, promise);
  return promise;
}

/** 4 V2 silah GLB'sini paralel olarak yükler ve önbelleğe alır. */
export async function preloadAllWeaponGlbs(): Promise<Record<WeaponId, boolean>> {
  const entries = await Promise.all(
    WEAPON_ORDER.map(async (id) => [id, await preloadWeaponGlb(id)] as const),
  );
  return Object.fromEntries(entries) as Record<WeaponId, boolean>;
}

export function isWeaponGlbLoaded(id: WeaponId): boolean {
  return cachedScenes.has(id);
}

export function getLoadedWeaponGlbCount(): number {
  return cachedScenes.size;
}

export function getWeaponMergedReduction(id: WeaponId): number {
  return mergedReductions.get(id) ?? 0;
}

/**
 * Önbellekteki V2 silah GLB'sini iskelet bağlantıları korunarak klonlar,
 * paylaşımlı iskelet optimizasyonu ve ortam yansımasını (envMap) uygular.
 */
export function cloneWeaponGlb(id: WeaponId, mats: Materials): WeaponGlbInstance | null {
  const cached = cachedScenes.get(id);
  if (!cached) return null;

  const cloned = SkeletonUtils.clone(cached) as THREE.Group;
  const envMap = mats.gunSteel.envMap ?? null;

  // Her el armatüründeki çoklu SkinnedMesh primitive'leri aynı kemik dizisini paylaşır
  const sharedByRoot = new Map<THREE.Bone, THREE.Skeleton>();
  const redundantSkeletons = new Set<THREE.Skeleton>();
  cloned.traverse((obj) => {
    const sm = obj as THREE.SkinnedMesh;
    if (!sm.isSkinnedMesh || !sm.skeleton || sm.skeleton.bones.length === 0) return;
    const rootBone = sm.skeleton.bones[0];
    let shared = sharedByRoot.get(rootBone);
    if (!shared) {
      shared = sm.skeleton;
      sharedByRoot.set(rootBone, shared);
    } else if (sm.skeleton !== shared) {
      redundantSkeletons.add(sm.skeleton);
      sm.bind(shared, sm.bindMatrix);
    }
  });
  for (const s of redundantSkeletons) s.dispose();
  const skeletons = Array.from(sharedByRoot.values());
  cloned.updateMatrixWorld(true);
  for (const s of skeletons) s.update();

  cloned.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    const matList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of matList) {
      const std = m as THREE.MeshStandardMaterial;
      if (!std || !std.isMeshStandardMaterial) continue;
      if (envMap) {
        std.envMap = envMap;
        std.envMapIntensity = std.metalness > 0.35 ? 0.36 : 0.06;
      }
      if (std.name === 'S7_SleeveFabric') {
        std.color.multiplyScalar(0.52);
        std.roughness = Math.max(std.roughness, 0.94);
        std.envMapIntensity = 0.03;
      } else if (std.name === 'S7_GloveFabric') {
        std.color.multiplyScalar(0.68);
        std.roughness = Math.max(std.roughness, 0.92);
        std.envMapIntensity = 0.04;
      } else if (std.name === 'S7_ShellBurgundy') {
        std.color.setHex(0x380909);
        std.roughness = 0.76;
        std.envMapIntensity = 0.04;
      } else if (std.name === 'S7_ShellBrass') {
        std.color.setHex(0x7a5c28);
        std.roughness = 0.42;
        std.envMapIntensity = 0.28;
      } else if (std.name === 'S7_GlovePalm') {
        std.roughness = Math.max(std.roughness, 0.84);
        std.envMapIntensity = 0.05;
      } else if (std.name === 'S7_KnucklePad') {
        std.roughness = Math.max(std.roughness, 0.72);
        std.envMapIntensity = 0.08;
      } else if (std.name === 'S7_GripRubber') {
        std.roughness = Math.max(std.roughness, 0.86);
        std.envMapIntensity = 0.05;
      } else if (std.name === 'S7_MattePolymer') {
        std.roughness = Math.max(std.roughness, 0.74);
        std.envMapIntensity = 0.10;
      } else if (std.name === 'S7_StrapWeb') {
        std.roughness = Math.max(std.roughness, 0.88);
        std.envMapIntensity = 0.04;
      } else if (std.name === 'S7_AnodizedMetal') {
        std.roughness = Math.max(std.roughness, 0.40);
        std.envMapIntensity = 0.34;
      } else if (std.name === 'S7_BrushedSteel') {
        std.roughness = Math.max(std.roughness, 0.36);
        std.envMapIntensity = 0.42;
      } else if (std.name === 'S7_BrightSteel') {
        std.roughness = Math.max(std.roughness, 0.28);
        std.envMapIntensity = 0.44;
      } else if (std.name === 'S7_RedDot') {
        std.color.setHex(0xff1e18);
        std.emissive.setHex(0xff1e18);
        std.emissiveIntensity = 3.2;
        std.toneMapped = false;
      } else if (std.name === 'S7_TritiumGreen') {
        std.color.setHex(0x5dffab);
        std.emissive.setHex(0x4dff9e);
        std.emissiveIntensity = 2.4;
        std.toneMapped = false;
      } else if (std.name === 'S7_FrontBead') {
        std.color.setHex(0xff3818);
        std.emissive.setHex(0xff3818);
        std.emissiveIntensity = 2.8;
        std.toneMapped = false;
      } else if (std.name === 'S7_OpticLens') {
        std.color.setHex(0x16444e);
        std.transparent = true;
        std.opacity = 0.14;
        std.roughness = 0.18;
        std.envMapIntensity = 0.08;
        std.depthWrite = false;
        std.side = THREE.DoubleSide;
      } else if (std.metalness > 0.35 && std.roughness < 0.28) {
        std.roughness = 0.28;
      }
      std.needsUpdate = true;
    }
  });

  const weaponRoot = cloned.getObjectByName(ROOT_NAMES[id]) ?? null;
  const weaponScale = weaponRoot ? weaponRoot.scale.x : 1.0;
  const slide = cloned.getObjectByName('S7_Slide') ?? null;
  const mag = cloned.getObjectByName('S7_Mag') ?? null;
  const pump = cloned.getObjectByName('S7_Pump') ?? null;
  const leftHand = cloned.getObjectByName('Forearm_L') ?? cloned.getObjectByName('S7_HandRig_L') ?? null;
  const rightHand = cloned.getObjectByName('Forearm_R') ?? cloned.getObjectByName('S7_HandRig_R') ?? null;
  const shellMesh = cloned.getObjectByName('S7_ReloadShell') ?? null;
  if (shellMesh) shellMesh.visible = false;

  return {
    root: cloned,
    weaponRoot,
    weaponScale,
    slide,
    mag,
    pump,
    leftHand,
    rightHand,
    shellMesh,
    skeletons,
  };
}

/**
 * Önbellekteki silah GLB'sinden kol/el/iskelet düğümlerini dışarıda bırakarak
 * yalnızca silah gövdesinden oluşan hafif bir dünya (pickup) modeli klonlar.
 */
export function cloneWeaponWorldModel(id: 'shotgun' | 'smg' | 'rifle', mats?: Materials, mode: 'floor' | 'rack' = 'floor'): THREE.Group | null {
  const src = cachedScenes.get(id);
  if (!src) return null;
  const gunNode = src.getObjectByName(ROOT_NAMES[id]);
  if (!gunNode) return null;

  const wrapper = new THREE.Group();
  wrapper.name =
    id === 'rifle'
      ? 'S7_Rifle_WorldPickup'
      : id === 'smg'
        ? 'S7_SMG_WorldPickup'
        : 'S7_Shotgun_WorldPickup';
  const gunClone = gunNode.clone(true);

  const armPrefixes = ['S7_Arms', 'S7_Hand', 'Hand_', 'Wrist_', 'Forearm_', 'Index_', 'Middle_', 'Pinky_', 'Ring_', 'Thumb_', 'S7_ReloadShell'];
  const toRemove: THREE.Object3D[] = [];
  gunClone.traverse((obj) => {
    if (obj === gunClone) return;
    if (armPrefixes.some((p) => obj.name.startsWith(p))) {
      toRemove.push(obj);
    }
  });
  for (const r of toRemove) r.parent?.remove(r);

  const envMap = mats?.gunSteel.envMap ?? null;
  gunClone.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = true;
    if (m.material) {
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
      if (mat?.isMeshStandardMaterial) {
        const cm = mat.clone();
        if (envMap && cm.name !== 'S7_MattePolymer' && cm.name !== 'S7_GripRubber') {
          cm.envMap = envMap;
          cm.envMapIntensity = 0.55;
        }
        if (cm.name === 'S7_FrontBead' || cm.name === 'S7_RedDot') {
          cm.emissive = new THREE.Color(0xff3818);
          cm.emissiveIntensity = id === 'smg' ? 1.1 : 1.6;
        }
        m.material = cm;
      }
    }
  });

  // Yerleştirme: 'rack' -> duvarda/dolapta yatay askı (dipçik solda, namlu sağda, geniş yan yüz +Z'ye bakar)
  //              'floor' -> zeminde yan yatmış pozisyon (tabanı Y=0'a oturur)
  wrapper.add(gunClone);
  if (mode === 'rack') {
    gunClone.rotation.set(0, Math.PI / 2, 0);
    wrapper.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(wrapper);
    const c = b.getCenter(new THREE.Vector3());
    gunClone.position.x -= c.x;
    gunClone.position.y -= c.y;
    gunClone.position.z -= c.z;
  } else {
    gunClone.rotation.set(0, 0, id === 'rifle' ? Math.PI / 2 - 0.10 : id === 'smg' ? Math.PI / 2 - 0.12 : Math.PI / 2 - 0.14);
    wrapper.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(wrapper);
    const c = b.getCenter(new THREE.Vector3());
    gunClone.position.x -= c.x;
    gunClone.position.z -= c.z;
    gunClone.position.y -= b.min.y;
  }
  return wrapper;
}

export function cloneShotgunWorldModel(mats?: Materials): THREE.Group | null {
  return cloneWeaponWorldModel('shotgun', mats);
}
