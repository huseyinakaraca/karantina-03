import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Materials } from '../assets/Materials';

let cachedScene: THREE.Group | null = null;
let loadPromise: Promise<boolean> | null = null;

export interface ShotgunGlbInstance {
  root: THREE.Group;
  pump: THREE.Object3D | null;
  leftHand: THREE.Object3D | null;
  rightHand: THREE.Object3D | null;
  shellMesh: THREE.Object3D | null;
}

/**
 * Blender'dan üretilen S7 pompalı + eldivenli eller GLB'sini tek seferde yükler ve önbelleğe alır.
 * Silah değişimi, yeniden başlatma veya kayıt yüklemede tekrar indirme yapmaz.
 */
export function preloadShotgunGlb(url = './models/fps/s7-shotgun.glb'): Promise<boolean> {
  if (cachedScene) return Promise.resolve(true);
  if (loadPromise) return loadPromise;

  const loader = new GLTFLoader();
  loadPromise = new Promise<boolean>((resolve) => {
    loader.load(
      url,
      (gltf) => {
        cachedScene = gltf.scene;
        resolve(true);
      },
      undefined,
      () => {
        // Yüklenemezse mevcut prosedürel pompalı güvenli yedek olarak çalışır
        resolve(false);
      },
    );
  });
  return loadPromise;
}

export function isShotgunGlbLoaded(): boolean {
  return cachedScene !== null;
}

/**
 * Önbellekteki S7 pompalı GLB'sini iskelet bağlantıları korunarak klonlar,
 * ortam yansımasını (envMap) uygular ve hareketli parça referanslarını döndürür.
 */
export function cloneShotgunGlb(mats: Materials): ShotgunGlbInstance | null {
  if (!cachedScene) return null;
  const cloned = SkeletonUtils.clone(cachedScene) as THREE.Group;
  const envMap = mats.gunSteel.envMap ?? null;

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
        // Metal parçalarda kontrollü yansıma, kumaş/kauçukta mat ve doğal tepki
        std.envMapIntensity = std.metalness > 0.35 ? 0.95 : 0.22;
      }
      // Yakın mesafe fener ışığında kauçuk/kumaşın beyazlaşmasını önle (koyu mat tonu koru)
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
      // Turkuaz terminal veya karanlık depoda renk patlamasını/tam siyahı önle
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

  return { root: cloned, pump, leftHand, rightHand, shellMesh };
}
