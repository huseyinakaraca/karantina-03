import * as THREE from 'three';
import { getDoctorPbrMaps } from './DoctorTextures';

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

    // 1. Yumuşak normaller (yüzde 78° kıvrım eşiği: burun/kaş hattında sert gölge kırılması olmaz)
    computeCreasedSmoothNormals(geo, idx === 0 ? 78 : 62);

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
      // Saç (mat, kirli)
      mat.color.setHex(0x8a8c84);
      mat.roughness = 0.92;
      mat.metalness = 0.0;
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
