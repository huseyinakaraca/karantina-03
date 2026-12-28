import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Materials } from '../assets/Materials';

let cachedScene: THREE.Group | null = null;
let loadPromise: Promise<boolean> | null = null;
let mergedDrawReduction = 0;

export interface ShotgunGlbInstance {
  root: THREE.Group;
  pump: THREE.Object3D | null;
  leftHand: THREE.Object3D | null;
  rightHand: THREE.Object3D | null;
  shellMesh: THREE.Object3D | null;
  skeletons: THREE.Skeleton[];
}

/** Klonlanan pompalı GLB örneğinin paylaşımlı iskelet dokularını temizler (önbellek şablonuna dokunmaz). */
export function disposeShotgunGlbInstance(skeletons: THREE.Skeleton[]): void {
  for (const s of skeletons) s.dispose();
}

/** Hareketli/iskeletli alt hiyerarşilere dokunmadan S7_Receiver altındaki statik mesh'leri malzeme bazında birleştirir. */
function mergeStaticReceiverMeshes(scene: THREE.Group): number {
  const receiver = scene.getObjectByName('S7_Receiver');
  if (!receiver) return 0;

  const protectedRoots = new Set<THREE.Object3D>();
  for (const name of ['S7_Pump', 'S7_ReloadShell', 'S7_HandRig_L', 'S7_HandRig_R']) {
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
  const invRecWorld = receiver.matrixWorld.clone().invert();
  const buckets = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; sources: THREE.Mesh[] }>();
  const candidates: THREE.Mesh[] = [];

  receiver.traverse((obj) => {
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
    // Öznitelikleri standartlaştır (position, normal, uv) — uyumsuz geometriler birleştirilmez
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const count = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    }
    const relMat = new THREE.Matrix4().multiplyMatrices(invRecWorld, m.matrixWorld);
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
    mergedMesh.name = `S7_ReceiverMerged_${mat.name || 'mat'}`;
    mergedMesh.frustumCulled = false;
    receiver.add(mergedMesh);
    for (const s of sources) {
      if (s === receiver) {
        // S7_Receiver kendi geometrisini taşıyorsa yalnızca çizimini kapat, çocuklarını koru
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

/**
 * Blender'dan üretilen S7 pompalı + eldivenli eller GLB'sini tek seferde yükler ve önbelleğe alır.
 * Statik gövde parçaları aynı malzemeyle birleştirilir; hareketli parçalar ve iskelet korunur.
 */
export function preloadShotgunGlb(url = './models/fps/s7-shotgun.glb'): Promise<boolean> {
  if (cachedScene) return Promise.resolve(true);
  if (loadPromise) return loadPromise;

  const loader = new GLTFLoader();
  loadPromise = new Promise<boolean>((resolve) => {
    loader.load(
      url,
      (gltf) => {
        try {
          mergedDrawReduction = mergeStaticReceiverMeshes(gltf.scene);
        } catch {
          mergedDrawReduction = 0;
        }
        cachedScene = gltf.scene;
        resolve(true);
      },
      undefined,
      () => {
        resolve(false);
      },
    );
  });
  return loadPromise;
}

export function isShotgunGlbLoaded(): boolean {
  return cachedScene !== null;
}

export function getShotgunMergedReduction(): number {
  return mergedDrawReduction;
}

/**
 * Önbellekteki S7 pompalı GLB'sini iskelet bağlantıları korunarak klonlar,
 * ortam yansımasını (envMap) uygular ve hareketli parça referanslarını döndürür.
 */
export function cloneShotgunGlb(mats: Materials): ShotgunGlbInstance | null {
  if (!cachedScene) return null;
  const cloned = SkeletonUtils.clone(cachedScene) as THREE.Group;
  const envMap = mats.gunSteel.envMap ?? null;

  // Her el armatüründeki 37 SkinnedMesh aynı kemik dizisini paylaşır: 74 ayrı Skeleton/boneTexture yerine 2 paylaşımlı Skeleton kullan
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
        std.envMapIntensity = std.metalness > 0.35 ? 0.95 : 0.22;
      }
      if (std.name === 'Mat_S7_Rubber') {
        std.color.setHex(0x060708);
        std.roughness = 0.90;
      } else if (std.name === 'Mat_S7_GlovePad') {
        std.color.setHex(0x090a0c);
        std.roughness = 0.82;
      } else if (std.name === 'Mat_S7_Glove') {
        std.color.multiplyScalar(0.18);
        std.roughness = 0.92;
      } else if (std.name === 'Mat_S7_Sleeve') {
        std.color.multiplyScalar(0.16);
        std.roughness = 0.95;
      } else if (std.name === 'Mat_S7_Polymer') {
        std.color.multiplyScalar(0.32);
      }
      if (std.metalness > 0.35 && std.roughness < 0.25) {
        std.roughness = 0.32;
      }
      std.needsUpdate = true;
    }
  });

  const pump = cloned.getObjectByName('S7_Pump') ?? null;
  const leftHand = cloned.getObjectByName('S7_HandRig_L') ?? null;
  const rightHand = cloned.getObjectByName('S7_HandRig_R') ?? null;
  const shellMesh = cloned.getObjectByName('S7_ReloadShell') ?? null;
  if (shellMesh) shellMesh.visible = false;

  return { root: cloned, pump, leftHand, rightHand, shellMesh, skeletons };
}
