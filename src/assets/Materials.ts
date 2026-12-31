import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import {
  buildPBR, concretePainter, floorPainter, paintedSteelPainter, hazardPainter, woodPainter,
  stipplePainter, glovePainter, crackedGlassTexture, fbm, PBRSet,
} from './ProceduralTextures';

function std(set: PBRSet, opts: THREE.MeshStandardMaterialParameters = {}, normal = 1): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: set.map, normalMap: set.normalMap, normalScale: new THREE.Vector2(normal, normal),
    aoMap: set.orm, aoMapIntensity: 0.45,
    roughnessMap: set.orm, metalnessMap: set.orm, roughness: 1, metalness: 1, ...opts,
  });
}

/** Dünya koordinatlı makro kir/varyasyon ve duvar dibi nem geçişi ekleyerek beton tekrarını kırar. */
export function applyWallBreakupShader(mat: THREE.MeshStandardMaterial, key: string): void {
  mat.customProgramCacheKey = () => `sektor7-wall-breakup-${key}`;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vS7WorldPos;\nvarying vec3 vS7WorldNormal;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvS7WorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvec3 s7RawN = mat3(modelMatrix) * objectNormal;\nvS7WorldNormal = length(s7RawN) > 1e-4 ? normalize(s7RawN) : vec3(0.0, 1.0, 0.0);',
      );

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vS7WorldPos;\nvarying vec3 vS7WorldNormal;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Yalnızca dikey duvarlarda düşük frekanslı makro kırılma, desaturasyon + duvar dibi koyu nem geçişi
        float s7WallMask = 1.0 - smoothstep(0.45, 0.75, abs(vS7WorldNormal.y));
        float s7Macro = 0.5 + 0.25 * sin(vS7WorldPos.x * 0.43 + vS7WorldPos.z * 0.37) * cos(vS7WorldPos.y * 0.71 + vS7WorldPos.x * 0.19)
                      + 0.16 * sin(vS7WorldPos.z * 0.91 - vS7WorldPos.x * 0.53)
                      + 0.14 * cos(vS7WorldPos.x * 1.37 + vS7WorldPos.y * 1.13);
        float s7Lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        // Tekrar eden kahverengi lekeleri yumuşatıp daha doğal endüstriyel beton tonuna çek
        vec3 s7Desat = mix(diffuseColor.rgb, vec3(s7Lum) * vec3(0.96, 0.99, 1.02), s7WallMask * 0.62);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(s7Desat, vec3(s7Lum * 0.80, s7Lum * 0.84, s7Lum * 0.88), clamp(s7Macro, 0.0, 1.0) * 0.42), s7WallMask);
        float s7Tint = mix(0.80, 1.10, clamp(s7Macro, 0.0, 1.0));
        diffuseColor.rgb *= mix(1.0, s7Tint, s7WallMask * 0.65);
        // Duvar dibi (y < 0.72 m) nem/kir kararması
        float s7Damp = (1.0 - smoothstep(0.0, 0.72, vS7WorldPos.y)) * s7WallMask;
        diffuseColor.rgb *= (1.0 - s7Damp * 0.44);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float s7WallMaskR = 1.0 - smoothstep(0.45, 0.75, abs(vS7WorldNormal.y));
        float s7DampR = (1.0 - smoothstep(0.0, 0.55, vS7WorldPos.y)) * s7WallMaskR;
        roughnessFactor = mix(roughnessFactor, 0.28, s7DampR * 0.65);`,
      );
  };
  mat.needsUpdate = true;
}

/** Oyun boyunca paylaşılan malzemeler (oturumlar arasında yeniden kullanılır). */
export class Materials {
  concrete!: THREE.MeshStandardMaterial;
  concreteBlock!: THREE.MeshStandardMaterial;
  floor!: THREE.MeshStandardMaterial;
  wetFloor!: THREE.MeshStandardMaterial;
  dampBase!: THREE.MeshStandardMaterial;
  sceneEnvMap: THREE.Texture | null = null;
  private polyHavenReady: Promise<void> = Promise.resolve();
  steel!: THREE.MeshStandardMaterial;
  steelDark!: THREE.MeshStandardMaterial;
  steelYellow!: THREE.MeshStandardMaterial;
  hazard!: THREE.MeshStandardMaterial;
  wood!: THREE.MeshStandardMaterial;
  glass!: THREE.MeshStandardMaterial;
  polymer!: THREE.MeshStandardMaterial;
  glove!: THREE.MeshStandardMaterial;
  sleeve!: THREE.MeshStandardMaterial;
  gunSteel!: THREE.MeshStandardMaterial;
  gunAlloy!: THREE.MeshStandardMaterial;
  gunBlack!: THREE.MeshStandardMaterial;
  gunPolymer!: THREE.MeshStandardMaterial;
  gloveSeam!: THREE.MeshStandardMaterial;
  brass!: THREE.MeshStandardMaterial;
  rubber!: THREE.MeshStandardMaterial;
  pipe!: THREE.MeshStandardMaterial;
  trayMetal!: THREE.MeshStandardMaterial;
  lineYellow!: THREE.MeshStandardMaterial;
  lineWhite!: THREE.MeshStandardMaterial;
  paintRed!: THREE.MeshStandardMaterial;
  crateOlive!: THREE.MeshStandardMaterial;
  cable!: THREE.MeshStandardMaterial;

  constructor(aniso = 8, deferInit = false) {
    if (!deferInit) this.initSync(aniso);
  }

  /** Ana iş parçacığını kilitlemeden, her 2 prosedürel doku arasında tarayıcıya çizim fırsatı vererek malzemeleri kurar. */
  static async createAsync(aniso = 8, yieldFrame: () => Promise<void>): Promise<Materials> {
    const m = new Materials(aniso, true);
    const S = 256;
    const concrete = buildPBR(128, concretePainter(3), 2.8, aniso);
    const floor = buildPBR(S, floorPainter(7), 2.6, aniso);
    await yieldFrame();
    const steel = buildPBR(S, paintedSteelPainter(11), 0.7, aniso);
    const steelDark = buildPBR(S, paintedSteelPainter(23, [0.075, 0.08, 0.085]), 0.6, aniso);
    await yieldFrame();
    const steelYellow = buildPBR(S, paintedSteelPainter(31, [0.62, 0.42, 0.05]), 0.6, aniso);
    const hazard = buildPBR(256, hazardPainter(), 0.7, aniso);
    await yieldFrame();
    const wood = buildPBR(S, woodPainter(), 1.2, aniso);
    const polymer = buildPBR(256, stipplePainter(), 0.65, aniso);
    await yieldFrame();
    const glove = buildPBR(256, glovePainter(), 0.9, aniso);
    const crate = buildPBR(S, paintedSteelPainter(41, [0.16, 0.19, 0.1]), 0.7, aniso);
    await yieldFrame();
    m.assignFromSets(aniso, { concrete, floor, steel, steelDark, steelYellow, hazard, wood, polymer, glove, crate });
    return m;
  }

  private initSync(aniso: number): void {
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
    this.assignFromSets(aniso, { concrete, floor, steel, steelDark, steelYellow, hazard, wood, polymer, glove, crate });
  }

  private assignFromSets(
    aniso: number,
    sets: Record<'concrete' | 'floor' | 'steel' | 'steelDark' | 'steelYellow' | 'hazard' | 'wood' | 'polymer' | 'glove' | 'crate', PBRSet>,
  ): void {
    const { concrete, floor, steel, steelDark, steelYellow, hazard, wood, polymer, glove, crate } = sets;

    this.concrete = std(concrete);
    this.concreteBlock = std(concrete, { color: 0xaab3b8 });
    applyWallBreakupShader(this.concrete, 'concrete');
    applyWallBreakupShader(this.concreteBlock, 'concrete-block');
    this.floor = std(floor, {}, 0.75);
    this.wetFloor = this.buildWetConcreteFloorMat(this.floor.normalMap!, aniso);
    this.dampBase = new THREE.MeshStandardMaterial({
      color: 0x202629,
      roughness: 0.26,
      metalness: 0.08,
      envMapIntensity: 0.85,
    });
    this.loadPolyHaven(aniso);
    this.steel = std(steel, {}, 0.55);
    this.steelDark = std(steelDark, {}, 0.45);
    this.steelYellow = std(steelYellow, {}, 0.45);
    this.hazard = std(hazard, {}, 0.4);
    this.wood = std(wood, {}, 0.7);
    this.crateOlive = std(crate, {}, 0.55);
    this.polymer = std(polymer, { color: 0xffffff }, 0.35);
    for (const t of [polymer.map, polymer.normalMap, polymer.orm, glove.map, glove.normalMap, glove.orm]) t.repeat.set(1, 1);
    this.glove = std(glove, { color: 0xcbd2d6, roughness: 0.92, metalness: 0.02 }, 1.15);
    this.sleeve = new THREE.MeshStandardMaterial({ color: 0x2b4b46, roughness: 0.94, metalness: 0 });
    this.glass = new THREE.MeshPhysicalMaterial({
      color: 0xb8d4d8, map: crackedGlassTexture(), transparent: true, opacity: 0.24, roughness: 0.08, metalness: 0,
      side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 0.28,
    });
    // İşlenmiş koyu silah çeliği (ince işleme izleri + sınırlı kenar aşınması), eloksallı alaşım ve mat eldiven kumaşı
    const metalTex = this.buildMachinedMetalTextures(aniso);
    this.gunSteel = new THREE.MeshStandardMaterial({
      color: 0x5c646c,
      map: metalTex.map,
      normalMap: metalTex.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: metalTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.84,
      envMapIntensity: 1.05,
    });
    this.gunAlloy = new THREE.MeshStandardMaterial({
      color: 0x3d444c,
      map: metalTex.map,
      normalMap: metalTex.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: metalTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.68,
      envMapIntensity: 0.88,
    });
    this.gunBlack = new THREE.MeshStandardMaterial({ color: 0x262c32, roughness: 0.50, metalness: 0.45, envMapIntensity: 0.72 });
    this.gunPolymer = std(polymer, { color: 0xa6aeb5, roughness: 0.78, metalness: 0.05 }, 0.38);
    this.gloveSeam = new THREE.MeshStandardMaterial({ color: 0x3b4248, roughness: 0.90, metalness: 0.04 });
    this.sleeve = std(glove, { color: 0x3b4744, roughness: 0.94, metalness: 0.0 }, 0.85);
    this.brass = new THREE.MeshStandardMaterial({ color: 0xd4a442, roughness: 0.25, metalness: 0.94, envMapIntensity: 1.30 });
    this.rubber = new THREE.MeshStandardMaterial({ color: 0x282d31, roughness: 0.92, metalness: 0.02 });
    this.pipe = new THREE.MeshStandardMaterial({ color: 0x6a7378, roughness: 0.55, metalness: 0.7 });
    this.trayMetal = new THREE.MeshStandardMaterial({ color: 0x4a5052, roughness: 0.5, metalness: 0.85 });
    this.lineYellow = new THREE.MeshStandardMaterial({
      color: 0xb8901c, roughness: 0.74, metalness: 0.02,
      normalMap: floor.normalMap, normalScale: new THREE.Vector2(0.32, 0.32),
      transparent: true, opacity: 0.88,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    this.lineWhite = new THREE.MeshStandardMaterial({
      color: 0x9aa0a2, roughness: 0.74, metalness: 0.02,
      normalMap: floor.normalMap, normalScale: new THREE.Vector2(0.32, 0.32),
      transparent: true, opacity: 0.84,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    this.paintRed = new THREE.MeshStandardMaterial({ color: 0x7a1514, roughness: 0.55, metalness: 0.3 });
    this.cable = new THREE.MeshStandardMaterial({ color: 0x101112, roughness: 0.6, metalness: 0.1 });
  }

  /** Fırçalanmış işleme izleri ve sınırlı kenar aşınması içeren prosedürel silah metali PBR haritaları. */
  private buildMachinedMetalTextures(aniso: number): {
    map: THREE.CanvasTexture;
    normalMap: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
  } {
    const S = 256;
    const mk = () => {
      const c = document.createElement('canvas');
      c.width = S; c.height = S;
      return [c, c.getContext('2d')!] as const;
    };
    const [colC, colCtx] = mk();
    const [norC, norCtx] = mk();
    const [rouC, rouCtx] = mk();
    const col = colCtx.createImageData(S, S);
    const nor = norCtx.createImageData(S, S);
    const rou = rouCtx.createImageData(S, S);

    for (let y = 0; y < S; y++) {
      const brushLine = Math.sin(y * 1.9) * 0.5 + Math.sin(y * 5.3 + 1.2) * 0.3;
      const edgeBand = Math.min(y, S - 1 - y) < 10 ? 1 - Math.min(y, S - 1 - y) / 10 : 0;
      for (let x = 0; x < S; x++) {
        const edgeX = Math.min(x, S - 1 - x) < 10 ? 1 - Math.min(x, S - 1 - x) / 10 : 0;
        const edge = Math.max(edgeBand, edgeX);
        const h = Math.sin(x * 0.17 + y * 0.05) * Math.cos(x * 0.43 - y * 0.21);
        const scratch = Math.sin(x * 0.7 + y * 2.1) > 0.965 ? 0.18 : 0;
        const wear = Math.max(0, edge * 0.32 + scratch);

        const base = Math.min(1, Math.max(0.55, 0.78 + brushLine * 0.045 + h * 0.03 + wear * 0.28));
        const rVal = Math.min(0.68, Math.max(0.18, 0.36 - wear * 0.16 - brushLine * 0.03 + h * 0.05));
        const nx = (h * 0.12 + scratch * 0.5) * 0.5 + 0.5;
        const ny = (brushLine * 0.18) * 0.5 + 0.5;

        const i = (y * S + x) * 4;
        col.data[i] = base * 255; col.data[i + 1] = base * 255; col.data[i + 2] = base * 255; col.data[i + 3] = 255;
        nor.data[i] = nx * 255; nor.data[i + 1] = ny * 255; nor.data[i + 2] = 255; nor.data[i + 3] = 255;
        rou.data[i] = rVal * 255; rou.data[i + 1] = rVal * 255; rou.data[i + 2] = rVal * 255; rou.data[i + 3] = 255;
      }
    }
    colCtx.putImageData(col, 0, 0);
    norCtx.putImageData(nor, 0, 0);
    rouCtx.putImageData(rou, 0, 0);

    const prep = (c: HTMLCanvasElement, srgb: boolean) => {
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = aniso;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      return t;
    };
    return { map: prep(colC, true), normalMap: prep(norC, false), roughnessMap: prep(rouC, false) };
  }

  waitPolyHaven(): Promise<void> {
    return this.polyHavenReady;
  }

  /** Poly Haven CC0 1K PBR dokularını asenkron olarak yükler; hazır olana dek prosedürel dokular görünür. */
  private loadPolyHaven(aniso: number): void {
    const loader = new THREE.TextureLoader();
    const pending: Promise<void>[] = [];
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
      const loadOne = (url: string, srgb: boolean, assign: (t: THREE.Texture) => void) =>
        new Promise<void>((res) => {
          loader.load(
            url,
            (t) => { assign(prep(t, srgb)); done(); res(); },
            undefined,
            () => res(),
          );
        });
      pending.push(
        loadOne(`${base}/diff.jpg`, true, (t) => { diff = t; }),
        loadOne(`${base}/nor_gl.jpg`, false, (t) => { nor = t; }),
        loadOne(`${base}/arm.jpg`, false, (t) => { arm = t; }),
      );
    };
    apply(this.concrete, 'concrete_slab_wall', 0xb8c2c8, 1.0);
    apply(this.concreteBlock, 'concrete_wall_003', 0x8e9aa2, 0.85);
    this.polyHavenReady = Promise.all(pending).then(() => undefined);
  }

  /** Islak dış beton zemini (yağmur birikintileri: düşük roughness + hafif metalik yansıma). */
  buildWetConcreteFloorMat(normalMap: THREE.Texture, aniso = 8): THREE.MeshStandardMaterial {
    const S = 256;
    const c = document.createElement('canvas'); c.width = S; c.height = S;
    const ctx = c.getContext('2d')!;
    const rc = document.createElement('canvas'); rc.width = S; rc.height = S;
    const rctx = rc.getContext('2d')!;
    const img = ctx.createImageData(S, S);
    const rimg = rctx.createImageData(S, S);

    for (let y = 0; y < S; y++) {
      const v = y / S;
      for (let x = 0; x < S; x++) {
        const u = x / S;
        const puddleN = fbm(u, v, 5, 4, 83);
        const grit = fbm(u, v, 3, 26, 29);
        const puddle = puddleN > 0.60 ? Math.min(1, (puddleN - 0.60) / 0.10) : 0;
        const seam = (Math.abs((u * 2) % 1) < 0.012 || Math.abs((v * 2) % 1) < 0.012) ? 0.14 : 0;
        const base = Math.max(0.14, 0.34 - puddle * 0.13 + (grit - 0.5) * 0.08 - seam);
        const rou = puddle > 0.1 ? 0.09 + (1 - puddle) * 0.24 : 0.78 + (grit - 0.5) * 0.16;
        const i = (y * S + x) * 4;
        img.data[i] = base * 0.92 * 255; img.data[i + 1] = base * 0.98 * 255; img.data[i + 2] = base * 1.07 * 255; img.data[i + 3] = 255;
        rimg.data[i] = rou * 255; rimg.data[i + 1] = rou * 255; rimg.data[i + 2] = rou * 255; rimg.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    rctx.putImageData(rimg, 0, 0);
    const map = new THREE.CanvasTexture(c);
    map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = aniso;
    const rmap = new THREE.CanvasTexture(rc);
    rmap.wrapS = rmap.wrapT = THREE.RepeatWrapping; rmap.anisotropy = aniso;
    return new THREE.MeshStandardMaterial({
      color: 0x9aaab4,
      map,
      normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughnessMap: rmap,
      roughness: 1.0,
      metalness: 0.16,
      envMapIntensity: 1.35,
    });
  }

  /** Poly Haven CC0 1K karanlık gece HDRI'ını RGBELoader ile yükleyip global PMREM envMap üretir. */
  loadSceneEnvironment(
    renderer: THREE.WebGLRenderer,
    onLoaded?: (env: THREE.Texture) => void,
  ): Promise<THREE.Texture | null> {
    if (this.sceneEnvMap) {
      onLoaded?.(this.sceneEnvMap);
      return Promise.resolve(this.sceneEnvMap);
    }
    return new Promise((resolve) => {
      const loader = new RGBELoader();
      loader.load(
        './env/sektor7_night_1k.hdr',
        (hdrTex) => {
          const pmrem = new THREE.PMREMGenerator(renderer);
          pmrem.compileEquirectangularShader();
          const rt = pmrem.fromEquirectangular(hdrTex);
          hdrTex.dispose();
          pmrem.dispose();
          this.sceneEnvMap = rt.texture;
          for (const m of [this.gunSteel, this.gunAlloy, this.gunBlack, this.brass, this.wetFloor, this.dampBase]) {
            m.envMap = rt.texture;
            m.needsUpdate = true;
          }
          onLoaded?.(rt.texture);
          resolve(rt.texture);
        },
        undefined,
        () => resolve(null),
      );
    });
  }

  /**
   * Yalnızca silah metal yüzeylerine kontrollü endüstriyel PMREM ortam yansıması ekler.
   * Deponun genel parlaklığını artırmadan sürgü, namlu ve gövde kenarlarını okunaklı kılar.
   */
  applyWeaponEnvMap(renderer: THREE.WebGLRenderer): void {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x10161b);

    // Yumuşak soğuk tavan ışık şeritleri + sıcak yan yansıma şeridi
    const stripGeo = new THREE.PlaneGeometry(6, 1.1);
    const coolMat = new THREE.MeshBasicMaterial({ color: 0x8fb4c8, side: THREE.DoubleSide });
    const top1 = new THREE.Mesh(stripGeo, coolMat);
    top1.position.set(0, 4.2, -1.8); top1.rotation.x = Math.PI / 2;
    const top2 = new THREE.Mesh(stripGeo, new THREE.MeshBasicMaterial({ color: 0x5c7888, side: THREE.DoubleSide }));
    top2.position.set(0, 4.2, 2.4); top2.rotation.x = Math.PI / 2;
    const sideL = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.8), new THREE.MeshBasicMaterial({ color: 0x455a66, side: THREE.DoubleSide }));
    sideL.position.set(-4.5, 1.2, 0); sideL.rotation.y = Math.PI / 2;
    const sideR = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.4), new THREE.MeshBasicMaterial({ color: 0x6b563c, side: THREE.DoubleSide }));
    sideR.position.set(4.5, 0.8, 0); sideR.rotation.y = -Math.PI / 2;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshBasicMaterial({ color: 0x161c20, side: THREE.DoubleSide }));
    floor.position.set(0, -3.5, 0); floor.rotation.x = -Math.PI / 2;
    envScene.add(top1, top2, sideL, sideR, floor);

    const rt = pmrem.fromScene(envScene, 0.04);
    for (const m of [this.gunSteel, this.gunAlloy, this.gunBlack, this.brass]) {
      m.envMap = rt.texture;
      m.needsUpdate = true;
    }
    pmrem.dispose();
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
