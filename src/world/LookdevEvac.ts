import * as THREE from 'three';
import { Materials, boxGeo, cylGeo } from '../assets/Materials';
import { fbm, radialSpriteTexture, signTexture } from '../assets/ProceduralTextures';
import { CollisionWorld, ColliderTag } from '../physics/Colliders';
import { NavGrid } from '../physics/Nav';
import { Infected } from '../enemies/Infected';
import type { Door } from './Door';
import type { Interactable, LevelEvents } from './Level';

interface Particle {
  mesh: THREE.Sprite;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

/**
 * İzole ?lookdev=1 görsel kalite deneme sahnesi:
 * - Mevcut yağmurlu tahliye rampası ayak izini (X: -16..8, Z: -56..-42) korur
 * - Tekrarlanmayan makro beton duvarlar, ıslak/kuru beton ayrımı, drenaj ızgarası,
 *   kapı contaları, kablo bağlantıları, duvar dibi nemi, soğuk dış ışık + sıcak servis lambaları,
 *   mesafeyle artan soğuk sis ve harita sınırı ötesinde uzak tesis siluetleri
 * - 3 metre önde 1 Doktor (yavaş enfekte)
 */
export class LookdevEvac {
  readonly scene = new THREE.Scene();
  readonly world = new CollisionWorld();
  readonly nav: NavGrid;
  readonly doors: Door[] = [];
  readonly interactables: Interactable[] = [];
  readonly infected: Infected[] = [];

  terminalUsed = true;
  powerOn = true;
  readonly genPos = new THREE.Vector3(0, 1.4, -46);
  readonly securityDoor = { locked: false, open: 1 };
  readonly maintenanceDoor = { locked: false, open: 1 };

  private rainLines: THREE.LineSegments;
  private rainPosAttr: THREE.BufferAttribute;
  private daylightLight: THREE.DirectionalLight;
  private beacons: THREE.MeshBasicMaterial[] = [];
  private particles: Particle[] = [];
  private dustTex: THREE.CanvasTexture;
  private bloodTex: THREE.CanvasTexture;
  private sparkTex: THREE.CanvasTexture;

  constructor(private mats: Materials, _events: LevelEvents) {
    // Soğuk puslu dış atmosfer ve mesafeyle artan soğuk sis
    this.scene.background = new THREE.Color(0x16242e);
    this.scene.fog = new THREE.FogExp2(0x395566, 0.035);

    this.dustTex = radialSpriteTexture('rgba(190,200,205,0.85)', 'rgba(120,130,135,0)', 'rgba(155,165,170,0.45)');
    this.bloodTex = radialSpriteTexture('rgba(130,10,14,0.95)', 'rgba(50,3,5,0)', 'rgba(95,8,12,0.58)');
    this.sparkTex = radialSpriteTexture('rgba(255,240,180,1)', 'rgba(255,140,30,0)', 'rgba(255,175,65,0.65)');

    // Soğuk gökyüzü dolgu ışığı + eğik soğuk gün ışığı
    const hemi = new THREE.HemisphereLight(0xb6d9f1, 0x594a40, 1.24);
    this.scene.add(hemi);

    const daylight = new THREE.DirectionalLight(0xa6cee8, 1.95);
    daylight.position.set(-8, 16, -64);
    daylight.target.position.set(0, 0, -50);
    daylight.castShadow = true;
    daylight.shadow.mapSize.set(1024, 1024);
    daylight.shadow.bias = -0.0005;
    daylight.shadow.normalBias = 0.03;
    daylight.shadow.camera.near = 1;
    daylight.shadow.camera.far = 42;
    daylight.shadow.camera.left = -16;
    daylight.shadow.camera.right = 16;
    daylight.shadow.camera.top = 12;
    daylight.shadow.camera.bottom = -12;
    this.daylightLight = daylight;
    this.scene.add(daylight, daylight.target);
    this.scene.environmentIntensity = 0.75;

    const wallMat = this.buildNonRepeatingWallMat();
    const wetFloorMat = this.buildWetConcreteFloorMat();
    const dryFloorMat = this.buildDryConcreteFloorMat();
    const dampBaseMat = new THREE.MeshStandardMaterial({
      color: 0x262c2e,
      roughness: 0.24,
      metalness: 0.08,
      envMap: this.mats.gunSteel.envMap,
      envMapIntensity: 0.9,
    });
    const gasketMat = new THREE.MeshStandardMaterial({ color: 0x16181a, roughness: 0.88, metalness: 0.04 });

    const H = 5.4, T = 0.28;

    // 1) Islak rampa zemini (yağmur alan dış bölüm Z: -56..-48.2) & saçak altı kuru beton (Z: -48.2..-42)
    this.decor(-4.0, -0.05, -52.1, 24.4, 0.1, 7.8, wetFloorMat, 0.22);
    this.decor(-4.0, -0.05, -45.1, 24.4, 0.1, 6.2, dryFloorMat, 0.28);
    // Islak/kuru sınırında gömülü drenaj ızgarası (Z = -48.55)
    this.buildDrainageGrate(-4.0, -48.55, 22.0);

    // 2) Saçak (yağmur siperi, Z: -48.4..-42.0) + çelik I-profil destek kirişleri
    this.decor(-4.0, H + 0.05, -45.2, 24.4, 0.14, 6.6, this.mats.steelDark, 0.25);
    this.decor(-4.0, H - 0.18, -48.45, 24.4, 0.32, 0.22, this.mats.steel, 0.3);
    for (const bx of [-12, -6, 0, 6]) {
      this.decor(bx, H - 0.22, -45.2, 0.22, 0.34, 6.5, this.mats.steelDark, 0.4);
    }

    // 3) Yan duvarlar (tekrarlanmayan makro beton) + duvar dibi nem şeridi
    this.solid(-15.5, H / 2, -49.0, T, H, 14.4, wallMat, 'wall', 0.14);
    this.solid(7.5, H / 2, -49.0, T, H, 14.4, wallMat, 'wall', 0.14);
    this.solid(-4.0, H / 2, -42.0, 23.4, H, T, wallMat, 'wall', 0.14);
    // Duvar dibi nemi (yağmur sıçrayan alt 0.58 m koyu ıslak şerit)
    this.decor(-15.33, 0.29, -52.1, 0.05, 0.58, 7.8, dampBaseMat, 0.5);
    this.decor(7.33, 0.29, -52.1, 0.05, 0.58, 7.8, dampBaseMat, 0.5);
    this.decor(-4.0, 0.29, -55.83, 22.8, 0.58, 0.05, dampBaseMat, 0.5);

    // 4) Kuzey alçak istinat duvarı (Z = -56, H = 2.0m) + çelik korkuluk (ötesindeki sisli tesis görünür!)
    this.solid(-4.0, 1.0, -56.0, 23.4, 2.0, 0.34, wallMat, 'wall', 0.14);
    this.decor(-4.0, 2.04, -56.0, 23.4, 0.10, 0.42, this.mats.steelDark, 0.4);
    for (let rx = -14.5; rx <= 6.5; rx += 2.6) {
      this.decor(rx, 2.55, -56.0, 0.07, 1.0, 0.07, this.mats.steelDark);
    }
    this.decor(-4.0, 3.0, -56.0, 22.6, 0.05, 0.05, this.mats.steel);
    this.decor(-4.0, 2.55, -56.0, 22.6, 0.04, 0.04, this.mats.steel);

    // 5) Yükleme kapısı çerçevesi, kauçuk kapı contaları ve pnömatik pistonlar (saçak altında Z = -47.8)
    this.decor(-4.2, 1.45, -47.8, 0.26, 2.9, 0.32, this.mats.steelDark);
    this.decor(4.2, 1.45, -47.8, 0.26, 2.9, 0.32, this.mats.steelDark);
    this.decor(0, 3.0, -47.8, 8.7, 0.28, 0.34, this.mats.steelDark);
    // Kauçuk kapı contaları (kapı çerçevesinin iç kenarlarında)
    this.decor(-4.04, 1.45, -47.8, 0.06, 2.86, 0.36, gasketMat);
    this.decor(4.04, 1.45, -47.8, 0.06, 2.86, 0.36, gasketMat);
    this.decor(0, 2.84, -47.8, 8.12, 0.06, 0.36, gasketMat);
    // Zemin sarı yön şeridi
    this.decor(0, 0.006, -50.2, 0.14, 0.01, 11.2, this.mats.lineYellow);

    // 6) Kablo bağlantıları, buat kutuları, borular ve sıcak amber servis lambaları
    this.buildWallConduitsAndWarmLamps();

    // Tabelalar
    const signTex = signTexture('TAHLİYE RAMPASI — SEKTÖR-7', 'DIŞ ÇIKIŞ · YAĞMUR ALANI', { bg: '#0c191f', fg: '#7ae8c8', border: '#7ae8c8' });
    const signMat = new THREE.MeshStandardMaterial({ map: signTex, emissive: 0x389e84, emissiveMap: signTex, emissiveIntensity: 0.45, roughness: 0.45 });
    const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.62), signMat);
    signMesh.position.set(0, 3.55, -47.6);
    this.scene.add(signMesh);

    // Kenar kasalar ve variller (saçak altı kuru vs rampa ıslak kontrastı)
    this.addCrate(-5.8, -51.4, 1.3, 1.1, 1.2, this.mats.crateOlive);
    this.addCrate(4.6, -52.8, 1.4, 1.2, 1.3, this.mats.wood);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.94, 16), this.mats.paintRed);
    drum.position.set(3.4, 0.47, -51.8);
    drum.castShadow = true; drum.receiveShadow = true;
    this.scene.add(drum);
    this.world.add([3.05, 0, -52.15], [3.75, 0.94, -51.45], 'prop');

    // 7) Harita sınırı ötesinde sisli uzak tesis siluetleri (derinlik hissi)
    this.buildDistantSilhouettes();

    // 8) Yağmur şeritleri (yalnızca saçak dışında Z < -48.3)
    const count = 340;
    const pos = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) {
      const rx = -15.0 + Math.random() * 22.0;
      const ry = Math.random() * 5.6;
      const rz = -55.8 + Math.random() * 7.4;
      pos[i * 6] = rx; pos[i * 6 + 1] = ry; pos[i * 6 + 2] = rz;
      pos[i * 6 + 3] = rx - 0.04; pos[i * 6 + 4] = ry + 0.42; pos[i * 6 + 5] = rz;
    }
    const rainGeo = new THREE.BufferGeometry();
    this.rainPosAttr = new THREE.BufferAttribute(pos, 3);
    rainGeo.setAttribute('position', this.rainPosAttr);
    this.rainLines = new THREE.LineSegments(
      rainGeo,
      new THREE.LineBasicMaterial({ color: 0xb8d8ec, transparent: true, opacity: 0.17, depthWrite: false }),
    );
    this.scene.add(this.rainLines);

    // 9) Doktor: tam 3 metre önde (0, -52.2), oyuncuya (+Z) bakar
    const doctor = new Infected(0, 0, -52.2, Math.PI, 0, 'slow');
    this.infected.push(doctor);
    this.scene.add(doctor.root);
    const contact = new THREE.Mesh(
      new THREE.PlaneGeometry(1.25, 0.84),
      new THREE.MeshBasicMaterial({
        map: this.dustTex, color: 0x000000, transparent: true, opacity: 0.85, depthWrite: false,
      }),
    );
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = 0.009;
    doctor.root.add(contact);

    const bounce = new THREE.DirectionalLight(0xb9dcff, 1.1);
    bounce.position.set(4, 5, -46);
    bounce.target.position.set(0, 1, -52);
    this.scene.add(bounce, bounce.target);

    this.nav = new NavGrid(this.world, -16, -56.5, 8, -41.5, 0.5, 0.4, ['door', 'glass']);
  }

  private buildNonRepeatingWallMat(): THREE.MeshStandardMaterial {
    const S = 256;
    const c = document.createElement('canvas'); c.width = S; c.height = S;
    const ctx = c.getContext('2d')!;
    const rc = document.createElement('canvas'); rc.width = S; rc.height = S;
    const rctx = rc.getContext('2d')!;
    const img = ctx.createImageData(S, S);
    const rimg = rctx.createImageData(S, S);

    for (let y = 0; y < S; y++) {
      const v = y / S;
      const pourSeam = Math.abs((v * 4) % 1 - 0.5) < 0.015 ? 0.14 : 0;
      for (let x = 0; x < S; x++) {
        const u = x / S;
        const macro = fbm(u, v, 5, 3, 19);
        const streak = fbm(u * 4.5, v * 0.7, 4, 4, 41);
        const fine = fbm(u, v, 3, 24, 73);
        const dampBot = Math.pow(v, 2.2) * 0.24;
        const lum = Math.min(0.88, Math.max(0.24, 0.56 + (macro - 0.5) * 0.24 + (streak - 0.5) * 0.14 + (fine - 0.5) * 0.08 - pourSeam - dampBot));
        const r = lum * 0.94, g = lum * 0.97, b = lum * 1.0;
        const rou = Math.min(0.95, Math.max(0.45, 0.84 - dampBot * 1.1 + (fine - 0.5) * 0.12));
        const i = (y * S + x) * 4;
        img.data[i] = r * 255; img.data[i + 1] = g * 255; img.data[i + 2] = b * 255; img.data[i + 3] = 255;
        rimg.data[i] = rou * 255; rimg.data[i + 1] = rou * 255; rimg.data[i + 2] = rou * 255; rimg.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    rctx.putImageData(rimg, 0, 0);
    const map = new THREE.CanvasTexture(c);
    map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const rmap = new THREE.CanvasTexture(rc);
    rmap.wrapS = rmap.wrapT = THREE.RepeatWrapping; rmap.anisotropy = 8;
    return new THREE.MeshStandardMaterial({
      color: 0xaab4ba,
      map,
      normalMap: this.mats.concrete.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: rmap,
      roughness: 1.0,
      metalness: 0.04,
    });
  }

  private buildWetConcreteFloorMat(): THREE.MeshStandardMaterial {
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
        const puddle = puddleN > 0.61 ? Math.min(1, (puddleN - 0.61) / 0.10) : 0;
        const seam = (Math.abs((u * 2) % 1) < 0.012 || Math.abs((v * 2) % 1) < 0.012) ? 0.14 : 0;
        const base = Math.max(0.14, 0.34 - puddle * 0.12 + (grit - 0.5) * 0.08 - seam);
        const rou = puddle > 0.1 ? 0.10 + (1 - puddle) * 0.25 : 0.79 + (grit - 0.5) * 0.16;
        const i = (y * S + x) * 4;
        img.data[i] = base * 0.92 * 255; img.data[i + 1] = base * 0.98 * 255; img.data[i + 2] = base * 1.06 * 255; img.data[i + 3] = 255;
        rimg.data[i] = rou * 255; rimg.data[i + 1] = rou * 255; rimg.data[i + 2] = rou * 255; rimg.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    rctx.putImageData(rimg, 0, 0);
    const map = new THREE.CanvasTexture(c);
    map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const rmap = new THREE.CanvasTexture(rc);
    rmap.wrapS = rmap.wrapT = THREE.RepeatWrapping; rmap.anisotropy = 8;
    return new THREE.MeshStandardMaterial({
      color: 0xa6b4bc,
      map,
      normalMap: this.mats.floor.normalMap,
      normalScale: new THREE.Vector2(0.16, 0.16),
      roughnessMap: rmap,
      roughness: 1.0,
      metalness: 0.14,
      envMap: this.mats.gunSteel.envMap,
      envMapIntensity: 1.45,
    });
  }

  private buildDryConcreteFloorMat(): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({
      color: 0x868c8e,
      map: this.mats.floor.map,
      normalMap: this.mats.floor.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.90,
      metalness: 0.02,
    });
  }

  private buildDrainageGrate(cx: number, cz: number, width: number): void {
    // Koyu drenaj kanalı + paslı/metalik ızgara çubukları
    const trench = new THREE.Mesh(new THREE.BoxGeometry(width, 0.02, 0.34), new THREE.MeshStandardMaterial({ color: 0x0a0d0f, roughness: 0.95 }));
    trench.position.set(cx, 0.002, cz);
    this.scene.add(trench);
    this.decor(cx, 0.012, cz - 0.17, width, 0.02, 0.04, this.mats.steelDark);
    this.decor(cx, 0.012, cz + 0.17, width, 0.02, 0.04, this.mats.steelDark);
    const bars = 36;
    const step = width / bars;
    for (let i = 0; i <= bars; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.016, 0.30), this.mats.trayMetal);
      bar.position.set(cx - width / 2 + i * step, 0.011, cz);
      this.scene.add(bar);
    }
  }

  private buildWallConduitsAndWarmLamps(): void {
    // Duvar boruları ve buat kutuları (sol & sağ duvar)
    for (const wx of [-15.25, 7.25]) {
      const pipe = new THREE.Mesh(cylGeo(0.045, 0.045, 12.0, 8), this.mats.pipe);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(wx, 3.25, -49.5);
      this.scene.add(pipe);
      for (const jz of [-47.0, -51.5, -54.5]) {
        const jbox = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.22), this.mats.steelDark);
        jbox.position.set(wx, 3.25, jz);
        this.scene.add(jbox);
      }
    }

    // Sıcak amber servis lambaları (soğuk mavi sisle yüksek atmosfer kontrastı)
    const warmSpots: [number, number, number][] = [
      [-3.8, 2.15, -55.58],
      [4.1, 3.1, -48.1],
      [7.15, 2.7, -52.4],
      [-15.15, 2.7, -52.4],
    ];
    for (const [lx, ly, lz] of warmSpots) {
      const cage = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 0.18), this.mats.steelDark);
      cage.position.set(lx, ly, lz);
      const bulb = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.22, 0.10),
        new THREE.MeshBasicMaterial({ color: 0xffb255 }),
      );
      bulb.position.z = lz < -50 ? 0.105 : -0.105;
      cage.add(bulb);
      this.scene.add(cage);

      const pt = new THREE.PointLight(0xff9638, 7.5, 13.5, 1.7);
      pt.position.set(lx * 0.94, ly - 0.15, lz + (lz < -50 ? 0.25 : -0.25));
      this.scene.add(pt);
    }
  }

  private buildDistantSilhouettes(): void {
    const silMat = new THREE.MeshStandardMaterial({ color: 0x101920, roughness: 0.92, metalness: 0.1 });
    // İkiz soğutma siloları (Z = -76)
    for (const sx of [-14, -7]) {
      const silo = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.1, 16, 14), silMat);
      silo.position.set(sx, 7.5, -76);
      this.scene.add(silo);
    }
    // Ana türbin binası silueti (Z = -84)
    const hall = new THREE.Mesh(new THREE.BoxGeometry(28, 12, 10), silMat);
    hall.position.set(6, 5.5, -84);
    this.scene.add(hall);
    const windowGlow = new THREE.MeshBasicMaterial({ color: 0xffcc86 });
    const windows = new THREE.InstancedMesh(new THREE.BoxGeometry(1.3, 0.85, 0.1), windowGlow, 8);
    for (let i = 0; i < windows.count; i++) {
      windows.setMatrixAt(i, new THREE.Matrix4().makeTranslation(1 + i * 1.8, 8.5, -78.92));
    }
    this.scene.add(windows);
    // Vinç kolu & kule direği + yanıp sönen kırmızı ikaz ışıkları
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.55, 22, 8), silMat);
    tower.position.set(11, 10.5, -72);
    this.scene.add(tower);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(11, 0.5, 0.5), silMat);
    arm.position.set(7, 18.5, -72);
    this.scene.add(arm);

    for (const [bx, by, bz] of [[11, 21.6, -72], [-14, 15.8, -76]] as [number, number, number][]) {
      const bm = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 8), bm);
      b.position.set(bx, by, bz);
      this.scene.add(b);
      this.beacons.push(bm);
    }
  }

  private solid(cx: number, cy: number, cz: number, w: number, h: number, d: number, mat: THREE.Material, tag: ColliderTag = 'wall', tile = 0.5): void {
    const m = new THREE.Mesh(boxGeo(w, h, d, tile), mat);
    m.position.set(cx, cy, cz);
    m.castShadow = true; m.receiveShadow = true;
    this.scene.add(m);
    this.world.add([cx - w / 2, cy - h / 2, cz - d / 2], [cx + w / 2, cy + h / 2, cz + d / 2], tag);
  }

  private decor(cx: number, cy: number, cz: number, w: number, h: number, d: number, mat: THREE.Material, tile = 0.5): void {
    const m = new THREE.Mesh(boxGeo(w, h, d, tile), mat);
    m.position.set(cx, cy, cz);
    m.receiveShadow = true;
    this.scene.add(m);
  }

  private addCrate(x: number, z: number, w: number, h: number, d: number, mat: THREE.Material): void {
    this.solid(x, h / 2, z, w, h, d, mat, 'prop', 0.6);
  }

  attachGlbToAll(): void {
    for (const inf of this.infected) inf.tryAttachGlb();
  }

  setDaylightShadows(on: boolean): void {
    this.daylightLight.castShadow = on;
  }

  spawnImpact(pos: THREE.Vector3, kind: 'wall' | 'blood'): void {
    const count = kind === 'blood' ? 8 : 5;
    const tex = kind === 'blood' ? this.bloodTex : Math.random() < 0.5 ? this.sparkTex : this.dustTex;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.92 });
      const s = new THREE.Sprite(mat);
      s.scale.setScalar(kind === 'blood' ? 0.14 : 0.09);
      s.position.copy(pos);
      this.scene.add(s);
      this.particles.push({
        mesh: s,
        vel: new THREE.Vector3((Math.random() - 0.5) * 3.0, 0.5 + Math.random() * 2.0, (Math.random() - 0.5) * 3.0),
        life: 0.4,
        maxLife: 0.45,
      });
    }
  }

  update(dt: number, time: number, _actors: { x: number; z: number }[]): void {
    const arr = this.rainPosAttr.array as Float32Array;
    for (let i = 0; i < arr.length; i += 6) {
      let ny = arr[i + 1] - dt * 12.5;
      if (ny < 0.05) ny = 5.4;
      arr[i + 1] = ny;
      arr[i + 4] = ny + 0.42;
    }
    this.rainPosAttr.needsUpdate = true;

    const blink = Math.sin(time * 3.2) > 0.2 ? 0xff2a1a : 0x3a0a08;
    for (const bm of this.beacons) bm.color.setHex(blink);

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.vel.y -= 8.5 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.material.opacity = Math.max(0, p.life / p.maxLife);
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
      }
    }
  }

  inExitZone(): boolean { return false; }

  dispose(): void {
    for (const p of this.particles) { this.scene.remove(p.mesh); p.mesh.material.dispose(); }
    this.particles = [];
  }
}
