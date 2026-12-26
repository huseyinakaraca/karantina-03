import * as THREE from 'three';
import {
  buildPBR, concretePainter, floorPainter, paintedSteelPainter, hazardPainter, woodPainter,
  stipplePainter, glovePainter, crackedGlassTexture, PBRSet,
} from './ProceduralTextures';

function std(set: PBRSet, opts: THREE.MeshStandardMaterialParameters = {}, normal = 1): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: set.map, normalMap: set.normalMap, normalScale: new THREE.Vector2(normal, normal),
    roughnessMap: set.orm, metalnessMap: set.orm, roughness: 1, metalness: 1, ...opts,
  });
}

/** Oyun boyunca paylaşılan malzemeler (oturumlar arasında yeniden kullanılır). */
export class Materials {
  concrete: THREE.MeshStandardMaterial;
  concreteBlock: THREE.MeshStandardMaterial;
  floor: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  steelDark: THREE.MeshStandardMaterial;
  steelYellow: THREE.MeshStandardMaterial;
  hazard: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  polymer: THREE.MeshStandardMaterial;
  glove: THREE.MeshStandardMaterial;
  sleeve: THREE.MeshStandardMaterial;
  gunSteel: THREE.MeshStandardMaterial;
  gunAlloy: THREE.MeshStandardMaterial;
  gunBlack: THREE.MeshStandardMaterial;
  gunPolymer: THREE.MeshStandardMaterial;
  gloveSeam: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  pipe: THREE.MeshStandardMaterial;
  trayMetal: THREE.MeshStandardMaterial;
  lineYellow: THREE.MeshStandardMaterial;
  lineWhite: THREE.MeshStandardMaterial;
  paintRed: THREE.MeshStandardMaterial;
  crateOlive: THREE.MeshStandardMaterial;
  cable: THREE.MeshStandardMaterial;

  constructor(aniso = 8) {
    const S = 256;
    const concrete = buildPBR(128, concretePainter(3), 2.8, aniso);
    const floor = buildPBR(S, floorPainter(7), 2.6, aniso);
    const steel = buildPBR(S, paintedSteelPainter(11), 0.7, aniso);
    const steelDark = buildPBR(S, paintedSteelPainter(23, [0.075, 0.08, 0.085]), 0.6, aniso);
    const steelYellow = buildPBR(S, paintedSteelPainter(31, [0.62, 0.42, 0.05]), 0.6, aniso);
    const hazard = buildPBR(256, hazardPainter(), 0.7, aniso);
    const wood = buildPBR(S, woodPainter(), 1.2, aniso);
    const polymer = buildPBR(256, stipplePainter(), 0.65, aniso);
    const glove = buildPBR(256, glovePainter(), 0.9, aniso);
    const crate = buildPBR(S, paintedSteelPainter(41, [0.16, 0.19, 0.1]), 0.7, aniso);

    this.concrete = std(concrete);
    this.concreteBlock = std(concrete, { color: 0xaab3b8 });
    this.floor = std(floor, {}, 0.75);
    this.loadPolyHaven(aniso);
    this.steel = std(steel, {}, 0.55);
    this.steelDark = std(steelDark, {}, 0.45);
    this.steelYellow = std(steelYellow, {}, 0.45);
    this.hazard = std(hazard, {}, 0.4);
    this.wood = std(wood, {}, 0.7);
    this.crateOlive = std(crate, {}, 0.55);
    this.polymer = std(polymer, { color: 0xffffff }, 0.35);
    for (const t of [polymer.map, polymer.normalMap, polymer.orm, glove.map, glove.normalMap, glove.orm]) t.repeat.set(1, 1);
    this.glove = std(glove);
    this.sleeve = new THREE.MeshStandardMaterial({ color: 0x1a3330, roughness: 0.92, metalness: 0 });
    this.glass = new THREE.MeshPhysicalMaterial({
      color: 0xb8d4d8, map: crackedGlassTexture(), transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0,
      side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 0.4,
    });
    // İşlenmiş metal, eloksallı alaşım, mat polimer ve eldiven dikişi (ışığa farklı tepki)
    this.gunSteel = new THREE.MeshStandardMaterial({ color: 0x52585e, roughness: 0.26, metalness: 0.92 });
    this.gunAlloy = new THREE.MeshStandardMaterial({ color: 0x2a2f34, roughness: 0.42, metalness: 0.78 });
    this.gunBlack = new THREE.MeshStandardMaterial({ color: 0x15181b, roughness: 0.52, metalness: 0.62 });
    this.gunPolymer = std(polymer, { color: 0x8e9398, roughness: 0.76, metalness: 0.06 }, 0.32);
    this.gloveSeam = new THREE.MeshStandardMaterial({ color: 0x2f3538, roughness: 0.88, metalness: 0.04 });
    this.brass = new THREE.MeshStandardMaterial({ color: 0xd4a442, roughness: 0.25, metalness: 0.96 });
    this.rubber = new THREE.MeshStandardMaterial({ color: 0x0e0f10, roughness: 0.96, metalness: 0 });
    this.pipe = new THREE.MeshStandardMaterial({ color: 0x6a7378, roughness: 0.55, metalness: 0.7 });
    this.trayMetal = new THREE.MeshStandardMaterial({ color: 0x4a5052, roughness: 0.5, metalness: 0.85 });
    this.lineYellow = new THREE.MeshStandardMaterial({ color: 0xb8901c, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.lineWhite = new THREE.MeshStandardMaterial({ color: 0x9aa0a2, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.paintRed = new THREE.MeshStandardMaterial({ color: 0x7a1514, roughness: 0.55, metalness: 0.3 });
    this.cable = new THREE.MeshStandardMaterial({ color: 0x101112, roughness: 0.6, metalness: 0.1 });
  }

  /** Poly Haven CC0 1K PBR dokularını asenkron olarak yükler; hazır olana dek prosedürel dokular görünür. */
  private loadPolyHaven(aniso: number): void {
    const loader = new THREE.TextureLoader();
    const apply = (
      mat: THREE.MeshStandardMaterial,
      slug: string,
      tint: number,
      normalScale: number,
    ) => {
      const base = `./textures/${slug}`;
      const prep = (t: THREE.Texture, srgb: boolean) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = aniso;
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.generateMipmaps = true;
        t.minFilter = THREE.LinearMipmapLinearFilter;
        return t;
      };
      let diff: THREE.Texture | null = null;
      let nor: THREE.Texture | null = null;
      let arm: THREE.Texture | null = null;
      const done = () => {
        if (!diff || !nor || !arm) return;
        mat.map = diff;
        mat.normalMap = nor;
        mat.normalScale.set(normalScale, normalScale);
        mat.aoMap = arm;
        mat.aoMapIntensity = 0.7;
        mat.roughnessMap = arm;
        mat.metalnessMap = arm;
        mat.roughness = 1;
        mat.metalness = 1;
        mat.color.setHex(tint);
        mat.needsUpdate = true;
      };
      loader.load(`${base}/diff.jpg`, (t) => { diff = prep(t, true); done(); }, undefined, () => { /* prosedürel yedek */ });
      loader.load(`${base}/nor_gl.jpg`, (t) => { nor = prep(t, false); done(); }, undefined, () => { /* prosedürel yedek */ });
      loader.load(`${base}/arm.jpg`, (t) => { arm = prep(t, false); done(); }, undefined, () => { /* prosedürel yedek */ });
    };
    apply(this.concrete, 'concrete_slab_wall', 0xb8c2c8, 1.0);
    apply(this.concreteBlock, 'concrete_wall_003', 0xaab3b8, 1.05);
  }
}

/** Dünya ölçekli UV'li kutu (doku 2 m'de bir tekrarlar). */
export function boxGeo(w: number, h: number, d: number, tile = 0.5): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const dims: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, uv.getX(k) * dims[f][0] * tile, uv.getY(k) * dims[f][1] * tile);
    }
  }
  return g;
}

export function cylGeo(rTop: number, rBot: number, len: number, seg = 16, tile = 0.5): THREE.CylinderGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBot, len, seg, 1);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI * 2 * Math.max(rTop, rBot) * tile, uv.getY(i) * len * tile);
  return g;
}
