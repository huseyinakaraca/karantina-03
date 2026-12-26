import { fitRespirator } from './Respirator';
import * as THREE from 'three';
import { getDoctorPbrMaps, getArchetypePbrMaps } from './DoctorTextures';
import type { InfectedType } from './InfectedModelLoader';

export interface UpgradeResult {
  materials: THREE.MeshStandardMaterial[];
  jawMorphMesh: THREE.Mesh | null;
  jawPivot?: THREE.Group | null;
}

/**
 * Tüm 4 enfekte türünü Doktor V2 görsel seviyesine yükseltir:
 * - Açı eşikli yumuşak normaller (yüz/el köşelerini giderir)
 * - Her karakterin kendi geometrisine uygun UV açma (animasyon sırasında kaymaz)
 * - Ortak PBR cilt/kumaş/toz/bone dokuları, dayanıklıdan kürek kaldırma,
 *   çığlıkçıda yıpranmış sağlık çalışanı bonesi ve 3B çene açma morph hedefi.
 */
export function upgradeInfectedModel(model: THREE.Object3D, type: InfectedType): UpgradeResult {
  if (type === 'slow') {
    return { materials: upgradeDoctorModel(model), jawMorphMesh: null };
  }
  if (type === 'fast') return upgradeFastModel(model);
  if (type === 'heavy') return upgradeHeavyModel(model);
  return upgradeScreamerModel(model);
}

/**
 * Yavaş enfekte doktor modelini (infected-slow.glb) yarı gerçekçi kaliteye yükseltir:
 * 1) Üçgen çorbası (non-indexed) yüzeylerde çakışan köşeler arasında açı eşikli yumuşak normaller üretir
 *    (yüz, kulak, el ve omuzlardaki sert düşük poligon kırılmalarını giderir).
 * 2) Her alt parça için uygun silindirik/düzlemsel UV (TEXCOORD_0) açar.
 * 3) Solgun/damarlı cilt, kirli/kanlı dokuma laboratuvar önlüğü, kumaş, metal stetoskop ve
 *    okunaklı SEKTÖR-7 yaka kartı PBR malzemelerini uygular (emissive = 0).
 */
export function upgradeDoctorModel(model: THREE.Object3D): THREE.MeshStandardMaterial[] {
  const maps = getDoctorPbrMaps();
  const outMats: THREE.MeshStandardMaterial[] = [];

  let meshIndex = 0;
  model.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const idx = meshIndex++;

    // Geometriyi klonla ki legacy referans etkilenmesin
    const geo = mesh.geometry.clone();
    mesh.geometry = geo;

    // 0. Yüz/çene geometri deformasyonu: hafif açık çene ve çökük yanak silueti
    if (idx === 0) sculptInfectedJawAndCheeks(geo);

    // 1. Yumuşak normaller (yüz/el 82°, saç 86° kıvrım eşiği: kafa, saç ve el köşelerini yumuşatır)
    computeCreasedSmoothNormals(geo, idx === 0 ? 82 : idx === 3 ? 86 : 62);

    // 2. Parçaya göre UV açma (Mesh 0=Cilt/Yüz/El, 1=Önlük, 2=Forma, 3=Saç, 4=Pantolon, 5=Ayakkabı, 6=Stetoskop, 7=Yaka Kartı, 8=Pano)
    generateMeshUVs(geo, idx);

    // 3. Parçaya özel PBR malzeme (köşe renkleri korunarak özgün PBR dokularla zenginleştirilir)
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0,
    });

    if (idx === 0) {
      // Yüz, kulak, boyun, eller (solgun/lekeli enfekte cilt — fener açıkken alın/yanak seçilir, kapalıyken kararmaz)
      mat.color.setHex(0xb0bab0);
      mat.map = maps.skin.map;
      mat.normalMap = maps.skin.normalMap;
      mat.normalScale.set(0.50, 0.50);
      mat.roughnessMap = maps.skin.roughnessMap;
      mat.roughness = 1.0;
      mat.metalness = 0.0;
    } else if (idx === 1) {
      // Kirli, yıpranmış, kan lekeli pamuklu laboratuvar önlüğü
      mat.color.setHex(0xc4cac0);
      mat.map = maps.coat.map;
      mat.normalMap = maps.coat.normalMap;
      mat.normalScale.set(0.85, 0.85);
      mat.roughnessMap = maps.coat.roughnessMap;
      mat.roughness = 1.0;
      mat.metalness = 0.0;
    } else if (idx === 2 || idx === 4) {
      // Önlük altı forma ve pantolon (dokuma kumaş)
      mat.color.setHex(0xb8c2bc);
      mat.map = maps.cloth.map;
      mat.normalMap = maps.cloth.normalMap;
      mat.normalScale.set(0.7, 0.7);
      mat.roughnessMap = maps.cloth.roughnessMap;
      mat.roughness = 1.0;
      mat.metalness = 0.0;
    } else if (idx === 3) {
      // Saç (nemli/dağınık koyu doku + yumuşak siluet — plastik başlık hissini kırar)
      mat.color.setHex(0x6e6860);
      mat.normalMap = maps.cloth.normalMap;
      mat.normalScale.set(0.45, 0.45);
      mat.roughness = 0.84;
      mat.metalness = 0.02;
    } else if (idx === 5) {
      // Yıpranmış deri ayakkabı
      mat.color.setHex(0x989690);
      mat.roughness = 0.62;
      mat.metalness = 0.08;
    } else if (idx === 6) {
      // Stetoskop (yarı metalik)
      mat.color.setHex(0xc2c8cc);
      mat.roughness = 0.34;
      mat.metalness = 0.58;
    } else if (idx === 7) {
      // Okunaklı SEKTÖR-7 yaka kartı (lamine parlak yüzey)
      mat.vertexColors = false;
      mat.color.setHex(0xffffff);
      mat.map = maps.badge.map;
      mat.roughnessMap = maps.badge.roughnessMap;
      mat.roughness = 0.32;
      mat.metalness = 0.05;
    } else {
      // Pano / diğer
      mat.color.setHex(0xa8a69e);
      mat.roughness = 0.78;
      mat.metalness = 0.05;
    }

    mesh.material = mat;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    outMats.push(mat);
  });

  return outMats;
}

/**
 * Yüz alt çene köşelerini hafifçe aşağı ve içeri çekerek gevşek, yarı açık enfekte çene
 * ile hafif çökük yanak silueti oluşturur (iskelet ağırlıklarını bozmaz).
 */
function sculptInfectedJawAndCheeks(geo: THREE.BufferGeometry): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  if (!pos) return;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    // Alt çene & ağız bölgesi (y: 1.50..1.585, ön yüz z > 0.02, |x| < 0.068)
    if (y > 1.495 && y < 1.585 && z > 0.02 && Math.abs(x) < 0.068) {
      const w = (1 - Math.abs(x) / 0.068) * Math.min(1, (1.585 - y) / 0.035);
      y -= 0.020 * w;
      z -= 0.008 * w;
      pos.setXYZ(i, x, y, z);
    } else if (y > 1.56 && y < 1.63 && z > 0.01 && Math.abs(x) > 0.035 && Math.abs(x) < 0.085) {
      // Hafif çökük yanaklar
      const c = 1 - Math.abs(Math.abs(x) - 0.06) / 0.025;
      x *= 1 - 0.06 * Math.max(0, c);
      pos.setXYZ(i, x, y, z);
    }
  }
  pos.needsUpdate = true;
}

/**
 * Non-indexed (üçgen çorbası) geometride çakışan köşeleri pozisyon hash'i ile gruplayıp
 * kıvrım açısı altındaki yüz normallerini alan ağırlıklı olarak ortalar.
 */
function computeCreasedSmoothNormals(geo: THREE.BufferGeometry, creaseDeg: number): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  if (!pos) return;
  const count = pos.count;
  const cosThresh = Math.cos((creaseDeg * Math.PI) / 180);

  const faceNormals = new Float32Array(count * 3);
  const buckets = new Map<string, number[]>();

  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3(), fn = new THREE.Vector3();

  for (let i = 0; i < count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    fn.crossVectors(ab, ac); // alan ağırlıklı normal
    const len = fn.length();
    if (len > 1e-10) fn.divideScalar(len);
    for (let k = 0; k < 3; k++) {
      const vi = i + k;
      faceNormals[vi * 3] = fn.x;
      faceNormals[vi * 3 + 1] = fn.y;
      faceNormals[vi * 3 + 2] = fn.z;
      const vx = pos.getX(vi), vy = pos.getY(vi), vz = pos.getZ(vi);
      const key = `${Math.round(vx * 5000)},${Math.round(vy * 5000)},${Math.round(vz * 5000)}`;
      let list = buckets.get(key);
      if (!list) { list = []; buckets.set(key, list); }
      list.push(vi);
    }
  }

  const out = new Float32Array(count * 3);
  for (const list of buckets.values()) {
    for (const vi of list) {
      const fx = faceNormals[vi * 3], fy = faceNormals[vi * 3 + 1], fz = faceNormals[vi * 3 + 2];
      let sx = fx, sy = fy, sz = fz;
      for (const oi of list) {
        if (oi === vi) continue;
        const ox = faceNormals[oi * 3], oy = faceNormals[oi * 3 + 1], oz = faceNormals[oi * 3 + 2];
        if (fx * ox + fy * oy + fz * oz >= cosThresh) {
          sx += ox; sy += oy; sz += oz;
        }
      }
      const l = Math.hypot(sx, sy, sz) || 1;
      out[vi * 3] = sx / l;
      out[vi * 3 + 1] = sy / l;
      out[vi * 3 + 2] = sz / l;
    }
  }

  geo.setAttribute('normal', new THREE.BufferAttribute(out, 3));
}

/** Parça bounds'ına göre temiz UV açar (yüz öne hizalı silindirik, önlük silindirik, kart düzlemsel). */
function generateMeshUVs(geo: THREE.BufferGeometry, meshIdx: number): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  if (!pos) return;
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const minY = bb.min.y, spanY = Math.max(0.001, bb.max.y - bb.min.y);
  const minX = bb.min.x, spanX = Math.max(0.001, bb.max.x - bb.min.x);
  const cx = (bb.min.x + bb.max.x) * 0.5;
  const cz = (bb.min.z + bb.max.z) * 0.5;

  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (meshIdx === 0) {
      // Yüz/kulak/boyun (y > 1.46, |x| < 0.22): ön yüz (+Z) u = 0.5'e gelecek şekilde silindirik
      if (y > 1.45 && Math.abs(x) < 0.22) {
        const ang = Math.atan2(x, z); // 0 = tam ön (+Z)
        uvs[i * 2] = 0.5 + ang / (Math.PI * 2);
        uvs[i * 2 + 1] = Math.min(1, Math.max(0, (y - 1.45) / 0.34));
      } else {
        // Eller/kollar için temiz kenar UV
        uvs[i * 2] = (x * 2.2) % 1;
        uvs[i * 2 + 1] = 0.12 + ((y - 1.25) * 1.4) % 0.15;
      }
    } else if (meshIdx === 7) {
      // Yaka kartı: alt kart dikdörtgeni (minY..minY+0.125) tam karta, üst askı ipi koyu teal köşeye eşlenir
      const cardH = 0.125;
      if (y <= minY + cardH) {
        const cardW = 0.095;
        uvs[i * 2] = Math.min(1, Math.max(0, 0.5 + (x - cx) / cardW));
        uvs[i * 2 + 1] = Math.min(1, Math.max(0, (y - minY) / cardH));
      } else {
        uvs[i * 2] = 0.08;
        uvs[i * 2 + 1] = 0.88;
      }
    } else {
      // Önlük / forma / pantolon: gövde eksenli silindirik UV (u=0.5 ön göğüs)
      const ang = Math.atan2(x - cx, z - cz);
      uvs[i * 2] = 0.5 + ang / (Math.PI * 2);
      uvs[i * 2 + 1] = (y - minY) / spanY;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

/** Yüz/el siluetindeki sert köşeleri hafifçe yumuşatır (Laplacian benzeri pozisyon harmanlaması değil, güvenli çene/yanak/köşe yumuşatma). */
function sculptFaceSilhouette(
  geo: THREE.BufferGeometry,
  headMinY: number,
  headMaxY: number,
  jawDrop: number,
  roundBoxy: boolean,
): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  if (!pos) return;
  const span = Math.max(0.05, headMaxY - headMinY);
  const jawTop = headMinY + span * 0.34;
  const cheekMid = headMinY + span * 0.48;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (y > headMinY - 0.02 && y < headMaxY + 0.02 && Math.abs(x) < 0.16) {
      // Kutu biçimli yüz köşelerini hafifçe ovalleştir (özellikle Hızlı)
      if (roundBoxy) {
        const r = Math.hypot(x, z);
        if (r > 0.075 && Math.abs(x) > 0.045 && Math.abs(z) > 0.045) {
          const pull = Math.min(0.14, (r - 0.075) * 1.4);
          x *= 1 - pull;
          z *= 1 - pull * 0.7;
        }
      }
      // Hafif açık alt çene
      if (y > headMinY && y < jawTop && z > 0.015 && Math.abs(x) < 0.068) {
        const w = (1 - Math.abs(x) / 0.068) * Math.min(1, (jawTop - y) / (span * 0.16));
        y -= jawDrop * w;
        z -= jawDrop * 0.35 * w;
      } else if (Math.abs(y - cheekMid) < span * 0.14 && z > 0.01 && Math.abs(x) > 0.036 && Math.abs(x) < 0.088) {
        // Çökük yanaklar
        const c = 1 - Math.abs(Math.abs(x) - 0.062) / 0.026;
        x *= 1 - 0.055 * Math.max(0, c);
      }
      pos.setXYZ(i, x, y, z);
    }
  }
  pos.needsUpdate = true;
}

/** Verilen kafa aralığına göre öne hizalı silindirik yüz + gövde/el UV'si üretir (vertex-bound, animasyonda kaymaz). */
function applyCharacterUVs(geo: THREE.BufferGeometry, isHeadSkin: boolean, headMinY: number, headMaxY: number): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  if (!pos) return;
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const minY = bb.min.y, spanY = Math.max(0.001, bb.max.y - bb.min.y);
  const cx = (bb.min.x + bb.max.x) * 0.5;
  const cz = (bb.min.z + bb.max.z) * 0.5;
  const headSpan = Math.max(0.05, headMaxY - headMinY);

  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (isHeadSkin && y >= headMinY - 0.03 && Math.abs(x) < 0.20) {
      const ang = Math.atan2(x, z - cz * 0.25);
      uvs[i * 2] = 0.5 + ang / (Math.PI * 2);
      uvs[i * 2 + 1] = Math.min(1, Math.max(0, (y - headMinY) / headSpan));
    } else if (isHeadSkin) {
      // Eller/kollar için lekeli cilt kenar UV'si (göz/ağız bölgesine düşmez)
      uvs[i * 2] = 0.10 + (Math.abs(x * 1.8) % 0.16);
      uvs[i * 2 + 1] = 0.15 + (Math.abs((y - minY) * 1.2) % 0.20);
    } else {
      const ang = Math.atan2(x - cx, z - cz);
      uvs[i * 2] = 0.5 + ang / (Math.PI * 2);
      uvs[i * 2 + 1] = (y - minY) / spanY;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

function makeMat(opts: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    side: THREE.DoubleSide,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
    ...opts,
  });
}

/** 1) Hızlı Enfekte (Teen Zombie): parlak yeşil yüz → solgun lekeli cilt, yırtık kareli gömlek korunur. */
function upgradeFastModel(model: THREE.Object3D): UpgradeResult {
  const docMaps = getDoctorPbrMaps();
  const archMaps = getArchetypePbrMaps();
  const materials: THREE.MeshStandardMaterial[] = [];
  let idx = 0;

  model.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const i = idx++;

    // Mesh 2: karikatürize düz beyaz göz/kaş kutularını gizle (yüz dokusundaki göz çukuru/gözler görünsün)
    if (i === 2) {
      mesh.visible = false;
      return;
    }

    const geo = mesh.geometry.clone();
    mesh.geometry = geo;

    if (i === 0) {
      // Kafa/yüz/eller (Y: 1.24..1.52): kutu köşelerini yuvarlat + hafif açık çene
      sculptFaceSilhouette(geo, 1.24, 1.53, 0.015, true);
      computeCreasedSmoothNormals(geo, 82);
      applyCharacterUVs(geo, true, 1.24, 1.53);
      const mat = makeMat({
        vertexColors: false, // Parlak yeşil COLOR_0 kaldırıldı!
        color: 0xb6beb4,
        map: archMaps.fastSkin.map,
        normalMap: archMaps.fastSkin.normalMap,
        normalScale: new THREE.Vector2(0.50, 0.50),
        roughnessMap: archMaps.fastSkin.roughnessMap,
        roughness: 1.0,
        metalness: 0.0,
      });
      mesh.material = mat;
      materials.push(mat);
    } else if (i === 7) {
      // Eller/bilekler: parlak yeşili kaldır, solgun lekeli cilt uygula
      computeCreasedSmoothNormals(geo, 75);
      applyCharacterUVs(geo, true, 2.0, 2.3); // kenar cilt UV'sine eşle
      const mat = makeMat({
        vertexColors: false,
        color: 0xaab2a8,
        map: archMaps.fastSkin.map,
        normalMap: archMaps.fastSkin.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: archMaps.fastSkin.roughnessMap,
        roughness: 1.0,
        metalness: 0.0,
      });
      mesh.material = mat;
      materials.push(mat);
    } else if (i === 4 || i === 3) {
      // Yırtık kareli gömlek (i=4) & iç tişört (i=3): COLOR_0 kareli desen korunur + kir/dokuma PBR
      computeCreasedSmoothNormals(geo, 64);
      applyCharacterUVs(geo, false, 0, 1);
      const mat = makeMat({
        vertexColors: true,
        color: i === 4 ? 0xbabcb4 : 0x9ea49c,
        map: docMaps.coat.map,
        normalMap: docMaps.coat.normalMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: docMaps.coat.roughnessMap,
        roughness: 1.0,
        metalness: 0.0,
      });
      mesh.material = mat;
      materials.push(mat);
    } else if (i === 1) {
      // Saç
      computeCreasedSmoothNormals(geo, 70);
      const mat = makeMat({ vertexColors: true, color: 0x7a7872, roughness: 0.92, metalness: 0.0 });
      mesh.material = mat;
      materials.push(mat);
    } else {
      // Kot pantolon (5), ayakkabı (6), çanta/aksesuar (8)
      computeCreasedSmoothNormals(geo, 64);
      applyCharacterUVs(geo, false, 0, 1);
      const mat = makeMat({
        vertexColors: true,
        color: i === 6 ? 0x86847e : 0xa0a6a2,
        map: docMaps.cloth.map,
        normalMap: docMaps.cloth.normalMap,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughnessMap: docMaps.cloth.roughnessMap,
        roughness: 1.0,
        metalness: i === 6 ? 0.06 : 0.0,
      });
      mesh.material = mat;
      materials.push(mat);
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
  });

  return { materials, jawMorphMesh: null };
}

/** 2) Dayanıklı Enfekte (Groundworker): baret & reflektörlü yelek korunur + beton tozu/aşınma, kürek kaldırılır. */
function upgradeHeavyModel(model: THREE.Object3D): UpgradeResult {
  const docMaps = getDoctorPbrMaps();
  const archMaps = getArchetypePbrMaps();
  const materials: THREE.MeshStandardMaterial[] = [];
  let idx = 0;

  model.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const i = idx++;

    // Mesh 13 (attach-righthand-mesh = kürek): saldırı animasyonuyla uyumsuz olduğu için kaldır
    if (i === 13 || obj.name.toLowerCase().includes('attach-righthand')) {
      mesh.visible = false;
      return;
    }

    const geo = mesh.geometry.clone();
    mesh.geometry = geo;

    if (i === 0) {
      // Yüz/kulak/boyun (Y: 1.43..1.73): çene gevşetme + çökük yanak + belirgin enfeksiyon izleri
      sculptFaceSilhouette(geo, 1.43, 1.73, 0.020, false);
      computeCreasedSmoothNormals(geo, 78);
      applyCharacterUVs(geo, true, 1.43, 1.73);
      const mat = makeMat({
        vertexColors: true,
        color: 0xb2bcb2,
        map: archMaps.heavySkin.map,
        normalMap: archMaps.heavySkin.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: archMaps.heavySkin.roughnessMap,
        roughness: 1.0,
        metalness: 0.0,
      });
      mesh.material = mat;
      materials.push(mat);
    } else if (i === 4) {
      // Baret: sarı renk korunur + çizik & beton tozu PBR
      computeCreasedSmoothNormals(geo, 68);
      applyCharacterUVs(geo, false, 0, 1);
      const mat = makeMat({
        vertexColors: true,
        color: 0xd0ccc0,
        map: archMaps.hardHat.map,
        normalMap: archMaps.hardHat.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: archMaps.hardHat.roughnessMap,
        roughness: 1.0,
        metalness: 0.08,
      });
      mesh.material = mat;
      materials.push(mat);
    } else if (i === 2) {
      // Reflektörlü yelek: turuncu/reflektör şeritleri korunur + aşınma ve beton tozu
      computeCreasedSmoothNormals(geo, 64);
      applyCharacterUVs(geo, false, 0, 1);
      const mat = makeMat({
        vertexColors: true,
        color: 0xc2c0b8,
        map: archMaps.dustyWorkwear.map,
        normalMap: archMaps.dustyWorkwear.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: archMaps.dustyWorkwear.roughnessMap,
        roughness: 1.0,
        metalness: 0.14,
      });
      mesh.material = mat;
      materials.push(mat);
    } else if (i === 1 || i === 6 || i === 7 || i === 8) {
      // İş gömleği (1), pantolon (6), dizlik (7), bacak kiti (8): yoğun beton tozu & kumaş dokusu
      computeCreasedSmoothNormals(geo, 64);
      applyCharacterUVs(geo, false, 0, 1);
      const mat = makeMat({
        vertexColors: true,
        color: 0xb6b8b0,
        map: archMaps.dustyWorkwear.map,
        normalMap: archMaps.dustyWorkwear.normalMap,
        normalScale: new THREE.Vector2(0.80, 0.80),
        roughnessMap: archMaps.dustyWorkwear.roughnessMap,
        roughness: 1.0,
        metalness: 0.02,
      });
      mesh.material = mat;
      materials.push(mat);
    } else if (i === 5) {
      // İş eldivenleri: köşeleri yumuşat + kirli kumaş
      computeCreasedSmoothNormals(geo, 74);
      applyCharacterUVs(geo, false, 0, 1);
      const mat = makeMat({
        vertexColors: true,
        color: 0x9c9a92,
        map: docMaps.cloth.map,
        normalMap: docMaps.cloth.normalMap,
        normalScale: new THREE.Vector2(0.7, 0.7),
        roughnessMap: docMaps.cloth.roughnessMap,
        roughness: 1.0,
        metalness: 0.0,
      });
      mesh.material = mat;
      materials.push(mat);
    } else {
      // Saç (3), botlar (9), kemer (10), respiratör (11), tel (12)
      computeCreasedSmoothNormals(geo, 66);
      const mat = makeMat({
        vertexColors: true,
        color: i === 11 ? 0xb4b8ba : 0x969894,
        roughness: i === 11 ? 0.55 : 0.78,
        metalness: i === 11 || i === 12 ? 0.25 : 0.05,
      });
      mesh.material = mat;
      materials.push(mat);
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
  });

  const head = model.getObjectByName('Head');
  if (head) fitRespirator(head, materials);
  return { materials, jawMorphMesh: null };
}

/** 3) Çığlıkçı (Screamer): geniş başlık/peçe/maske kaldırılır, yıpranmış sağlık çalışanı bonesi + 3B boyun ve menteşeli çene eklenir. */
function upgradeScreamerModel(model: THREE.Object3D): UpgradeResult {
  const docMaps = getDoctorPbrMaps();
  const archMaps = getArchetypePbrMaps();
  const materials: THREE.MeshStandardMaterial[] = [];
  let idx = 0;

  const skinMat = makeMat({
    vertexColors: false,
    color: 0xb6beb8,
    map: archMaps.screamerSkin.map,
    normalMap: archMaps.screamerSkin.normalMap,
    normalScale: new THREE.Vector2(0.52, 0.52),
    roughnessMap: archMaps.screamerSkin.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
  });

  model.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const i = idx++;

    // Mesh 4 (maske), Mesh 5 (boyun peçesi/wimple), Mesh 8 (geniş başlık/veil) gizlenir
    if (i === 4 || i === 5 || i === 8) {
      mesh.visible = false;
      return;
    }

    const geo = mesh.geometry.clone();
    mesh.geometry = geo;

    if (i === 0) {
      // Yüz/üst yanak/kollar (Y: 1.41..1.65): yumuşak normaller + solgun lekeli cilt
      computeCreasedSmoothNormals(geo, 78);
      applyCharacterUVs(geo, true, 1.41, 1.65);
      const mat = makeMat({
        vertexColors: true,
        color: 0xb6beb8,
        map: archMaps.screamerSkin.map,
        normalMap: archMaps.screamerSkin.normalMap,
        normalScale: new THREE.Vector2(0.52, 0.52),
        roughnessMap: archMaps.screamerSkin.roughnessMap,
        roughness: 1.0,
        metalness: 0.0,
      });
      mesh.material = mat;
      materials.push(mat);
    } else if (i === 6) {
      // Mesh 6 (garment-coif, kafayı saran şapka): yıpranmış sağlık çalışanı bonesine dönüştür
      computeCreasedSmoothNormals(geo, 76);
      applyCharacterUVs(geo, false, 0, 1);
      const mat = makeMat({
        vertexColors: false,
        color: 0xd0d8d4,
        map: archMaps.scrubCap.map,
        normalMap: archMaps.scrubCap.normalMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: archMaps.scrubCap.roughnessMap,
        roughness: 1.0,
        metalness: 0.0,
      });
      mesh.material = mat;
      materials.push(mat);
    } else if (i === 1 || i === 2 || i === 3 || i === 9) {
      // Kirli, kan lekeli hemşire önlüğü/elbisesi/bandajı (Doktor'un kirli önlük dokusu yeniden kullanılır)
      computeCreasedSmoothNormals(geo, 64);
      applyCharacterUVs(geo, false, 0, 1);
      const mat = makeMat({
        vertexColors: true,
        color: i === 2 ? 0xc0c6be : 0xb2bab4,
        map: docMaps.coat.map,
        normalMap: docMaps.coat.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: docMaps.coat.roughnessMap,
        roughness: 1.0,
        metalness: 0.0,
      });
      mesh.material = mat;
      materials.push(mat);
    } else {
      // Saç (7), çorap (10), ayakkabı (11)
      computeCreasedSmoothNormals(geo, 68);
      const mat = makeMat({
        vertexColors: true,
        color: i === 7 ? 0x625a54 : 0x8c8e8a,
        roughness: 0.86,
        metalness: 0.02,
      });
      mesh.material = mat;
      materials.push(mat);
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
  });

  // Orijinal GLB'de maske ve peçe altındaki boyun/alt çene poligonları boş bırakıldığından,
  // Neck ve Head kemiklerine bağlı katı 3B boyun + karanlık ağız boşluğu + menteşeli alt çene eklenir.
  let jawPivot: THREE.Group | null = null;
  const neckBone = model.getObjectByName('Neck');
  const headBone = model.getObjectByName('Head');
  if (neckBone) {
    const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.052, 0.14, 12), skinMat);
    neckMesh.position.set(0, 0.04, 0.005);
    neckMesh.castShadow = true;
    neckMesh.receiveShadow = true;
    neckBone.add(neckMesh);
  }
  if (headBone) {
    // Arka/yan yüz dolgu çekirdeği + karanlık ağız içi boşluğu
    const darkMouthMat = makeMat({ color: 0x1a0608, roughness: 0.9, metalness: 0 });
    const upperSkull = new THREE.Mesh(new THREE.SphereGeometry(0.070, 14, 12), skinMat);
    upperSkull.scale.set(0.92, 1.02, 0.96);
    upperSkull.position.set(0, 0.068, 0.014);
    const mouthCavity = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), darkMouthMat);
    mouthCavity.scale.set(0.86, 0.85, 0.9);
    mouthCavity.position.set(0, 0.024, 0.042);

    // Menteşeli 3B alt çene (çığlık hazırlığında aşağı açılır)
    jawPivot = new THREE.Group();
    jawPivot.name = 'ScreamerJawPivot';
    jawPivot.position.set(0, 0.032, 0.022);
    const lowerJaw = new THREE.Mesh(new THREE.SphereGeometry(0.056, 14, 10), skinMat);
    lowerJaw.scale.set(0.94, 0.78, 1.05);
    lowerJaw.position.set(0, -0.024, 0.030);
    const lowerLip = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.007, 6, 12, Math.PI), makeMat({ color: 0x4a1618, roughness: 0.72, metalness: 0 }));
    lowerLip.rotation.z = Math.PI;
    lowerLip.position.set(0, -0.006, 0.068);
    jawPivot.add(lowerJaw, lowerLip);
    jawPivot.rotation.x = 0.08;

    headBone.add(upperSkull, mouthCavity, jawPivot);
    materials.push(skinMat, darkMouthMat);
  }

  return { materials, jawMorphMesh: null, jawPivot };
}
