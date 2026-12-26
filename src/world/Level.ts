import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Materials, boxGeo, cylGeo } from '../assets/Materials';
import { ScreenCanvas, signTexture, radialSpriteTexture, loadSvgIcon } from '../assets/ProceduralTextures';
import { CollisionWorld, ColliderTag } from '../physics/Colliders';
import { NavGrid } from '../physics/Nav';
import { Door } from './Door';
import { Infected, InfectedType } from '../enemies/Infected';

export interface Interactable {
  id: string;
  label: string;
  pos: THREE.Vector3;
  radius: number;
  used: boolean;
  enabled: boolean;
  onUse(): void;
  mesh?: THREE.Object3D;
}

interface WarehouseLamp {
  light: THREE.PointLight;
  fixtureMat: THREE.MeshStandardMaterial;
  targetIntensity: number;
  on: boolean;
  pos: THREE.Vector3;
}

interface Particle {
  mesh: THREE.Sprite;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

export interface LevelEvents {
  onTerminalUsed(): void;
  onPowerOn(): void;
  onLampOn(pos: THREE.Vector3): void;
  onAmmoPickup(amount: number): void;
  onMedkitPickup(amount: number): boolean;
  onDoorMove(pos: THREE.Vector3, opening: boolean): void;
  onBoomboxUse?(pos: THREE.Vector3): void;
}

export class Level {
  readonly scene = new THREE.Scene();
  readonly world = new CollisionWorld();
  readonly nav: NavGrid;
  readonly doors: Door[] = [];
  readonly securityDoor!: Door;
  readonly maintenanceDoor!: Door;
  readonly interactables: Interactable[] = [];
  readonly infected: Infected[] = [];

  terminalUsed = false;
  powerOn = false;
  private seqTimer = 0;
  private seqIndex = 0;
  private wakeTimer = -1;
  private warehouseLamps: WarehouseLamp[] = [];
  private flickerLights: { light: THREE.PointLight; base: number; seed: number; mat: THREE.MeshStandardMaterial }[] = [];
  private alarmLights: THREE.PointLight[] = [];
  private exitBeaconMat!: THREE.MeshStandardMaterial;
  private genBeaconMat!: THREE.MeshStandardMaterial;
  private termScreen!: ScreenCanvas;
  private genScreen!: ScreenCanvas;
  private exitSignMat!: THREE.MeshStandardMaterial;
  private leverPivot!: THREE.Group;
  private fluentIcons: { lockClosed: HTMLImageElement | null; lockOpen: HTMLImageElement | null; warning: HTMLImageElement | null } = {
    lockClosed: null, lockOpen: null, warning: null,
  };
  fluentIconsLoaded = false;
  boomboxLoaded = false;
  boomboxLit = false;
  boomboxPlayCount = 0;
  private boomboxEmissiveMats: THREE.MeshStandardMaterial[] = [];
  private boomboxLight: THREE.PointLight | null = null;
  private particles: Particle[] = [];
  private dustTex: THREE.CanvasTexture;
  private bloodTex: THREE.CanvasTexture;
  private sparkTex: THREE.CanvasTexture;
  readonly genPos = new THREE.Vector3(13, 1.4, -15.2);
  readonly exitZone = { minX: -5.5, maxX: 5.5, minZ: -17.8, maxZ: -10.5 };
  private events: LevelEvents;

  constructor(private mats: Materials, events: LevelEvents) {
    this.events = events;
    this.scene.background = new THREE.Color(0x06090b);
    this.scene.fog = new THREE.FogExp2(0x070b0d, 0.048);

    this.dustTex = radialSpriteTexture('rgba(190,200,205,0.85)', 'rgba(120,130,135,0)', 'rgba(155,165,170,0.45)');
    this.bloodTex = radialSpriteTexture('rgba(130,10,14,0.95)', 'rgba(50,3,5,0)', 'rgba(95,8,12,0.58)');
    this.sparkTex = radialSpriteTexture('rgba(255,240,180,1)', 'rgba(255,140,30,0)', 'rgba(255,175,65,0.65)');

    // Ortam dolgusu (çok karanlık olmasın, siluetler okunabilsin)
    const hemi = new THREE.HemisphereLight(0x4c626e, 0x16191a, 0.55);
    this.scene.add(hemi);

    this.buildCheckpoint();
    this.buildMaintenanceCorridor();
    this.buildGeneratorRoom();
    this.buildWarehouse();
    this.buildInfected();

    // Yol bulma ızgarası (tüm tesis)
    this.nav = new NavGrid(this.world, -6.5, -18.5, 17.5, 4.5, 0.4, 0.4, ['door', 'glass']);
  }

  // ---------- Yardımcılar ----------
  private solid(cx: number, cy: number, cz: number, w: number, h: number, d: number, mat: THREE.Material, tag: ColliderTag = 'wall', cast = true, tile = 0.5): THREE.Mesh {
    const m = new THREE.Mesh(boxGeo(w, h, d, tile), mat);
    m.position.set(cx, cy, cz);
    m.castShadow = cast;
    m.receiveShadow = true;
    this.scene.add(m);
    this.world.add([cx - w / 2, cy - h / 2, cz - d / 2], [cx + w / 2, cy + h / 2, cz + d / 2], tag);
    return m;
  }

  private decor(cx: number, cy: number, cz: number, w: number, h: number, d: number, mat: THREE.Material, cast = false, tile = 0.5): THREE.Mesh {
    const m = new THREE.Mesh(boxGeo(w, h, d, tile), mat);
    m.position.set(cx, cy, cz);
    m.castShadow = cast;
    m.receiveShadow = true;
    this.scene.add(m);
    return m;
  }

  private pipe(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, r = 0.065, mat: THREE.Material = this.mats.pipe): void {
    const a = new THREE.Vector3(x1, y1, z1), b = new THREE.Vector3(x2, y2, z2);
    const len = a.distanceTo(b);
    const m = new THREE.Mesh(cylGeo(r, r, len, 10, 0.8), mat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    m.castShadow = false;
    m.receiveShadow = true;
    this.scene.add(m);
  }

  private sign(x: number, y: number, z: number, ry: number, title: string, sub: string, bg: string, fg: string, w = 1.6, h = 0.45): void {
    const tex = signTexture(title, sub, { bg, fg, border: fg });
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.2, emissive: new THREE.Color(fg), emissiveMap: tex, emissiveIntensity: 0.25 });
    const panel = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.04), this.mats.steelDark);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.06, h - 0.06), mat);
    face.position.z = 0.022;
    panel.add(face);
    panel.position.set(x, y, z);
    panel.rotation.y = ry;
    this.scene.add(panel);
  }

  private lamp(x: number, y: number, z: number, color: number, intensity: number, dist: number, flicker = false, castShadow = false): { light: THREE.PointLight; mat: THREE.MeshStandardMaterial } {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.07, 0.22), this.mats.steelDark);
    housing.position.set(x, y, z);
    this.scene.add(housing);
    const mat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: color, emissiveIntensity: intensity > 0 ? 2.4 : 0, roughness: 0.3 });
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.04, 0.14), mat);
    bulb.position.y = -0.045;
    housing.add(bulb);
    const light = new THREE.PointLight(color, intensity, dist, 1.8);
    light.position.set(x, y - 0.16, z);
    if (castShadow) {
      light.castShadow = true;
      light.shadow.mapSize.set(512, 512);
      light.shadow.bias = -0.002;
    }
    this.scene.add(light);
    if (flicker) this.flickerLights.push({ light, base: intensity, seed: Math.random() * 100, mat });
    return { light, mat };
  }

  private addCrate(x: number, z: number, w = 1.0, h = 0.9, d = 1.0, mat: THREE.Material = this.mats.wood, ry = 0): void {
    const m = new THREE.Mesh(boxGeo(w, h, d, 0.6), mat);
    m.position.set(x, h / 2, z);
    m.rotation.y = ry;
    m.castShadow = true;
    m.receiveShadow = true;
    this.scene.add(m);
    const hw = ry !== 0 ? Math.max(w, d) / 2 : w / 2;
    const hd = ry !== 0 ? Math.max(w, d) / 2 : d / 2;
    this.world.add([x - hw, 0, z - hd], [x + hw, h, z + hd], 'prop');
  }

  private addDrum(x: number, z: number, colorMat: THREE.Material): void {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.92, 16), colorMat);
    body.position.y = 0.46; body.castShadow = true; body.receiveShadow = true; g.add(body);
    for (const y of [0.18, 0.46, 0.74]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.302, 0.015, 6, 18), this.mats.steelDark);
      ring.rotation.x = Math.PI / 2; ring.position.y = y; g.add(ring);
    }
    g.position.set(x, 0, z);
    this.scene.add(g);
    this.world.add([x - 0.31, 0, z - 0.31], [x + 0.31, 0.92, z + 0.31], 'prop');
  }

  // ---------- 1. Güvenlik Noktası ----------
  private buildCheckpoint(): void {
    const H = 3.4, T = 0.25;
    // Zemin & tavan
    this.decor(0, -0.05, 0, 10.2, 0.1, 8.2, this.mats.floor, false, 0.25);
    this.decor(0, H + 0.05, 0, 10.2, 0.1, 8.2, this.mats.concrete, false, 0.25);
    // Servis çizgileri
    this.decor(3.5, 0.006, -1.6, 0.1, 0.01, 4.4, this.mats.lineYellow, false);
    this.decor(1.8, 0.006, 1.0, 6.2, 0.01, 0.1, this.mats.lineYellow, false);
    this.decor(0, 0.006, -3.1, 5.5, 0.01, 0.12, this.mats.lineWhite, false);
    // Güney & Batı duvar
    this.solid(0, H / 2, 4.0, 10.4, H, T, this.mats.concrete);
    this.solid(-5.0, H / 2, 0, T, H, 8.4, this.mats.concrete);
    // Petrol yeşili alt lambri (wainscoting)
    this.decor(0, 0.55, 3.85, 9.8, 1.1, 0.05, this.mats.steel);
    this.decor(-4.85, 0.55, 0, 0.05, 1.1, 7.8, this.mats.steel);
    // Köşe kolonları
    for (const [x, z] of [[-4.85, -3.85], [4.85, -3.85], [-4.85, 3.85], [4.85, 3.85]]) {
      this.decor(x, H / 2, z, 0.34, H, 0.34, this.mats.steel);
    }

    // Kuzey bölme (Z = -4.0): Çatlak cam + Güvenlik Kapısı
    this.solid(-4.35, H / 2, -4.0, 1.7, H, T, this.mats.concrete); // sol ayak
    this.solid(-0.75, 0.5, -4.0, 5.5, 1.0, T, this.mats.steel);     // cam altı duvar
    this.solid(-0.75, 3.05, -4.0, 5.5, 0.7, T, this.mats.concrete); // cam üstü duvar
    // Çatlak gözlem camı
    const glassMesh = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 1.7), this.mats.glass);
    glassMesh.position.set(-0.75, 1.85, -4.0);
    this.scene.add(glassMesh);
    this.world.add([-3.5, 1.0, -4.06], [2.0, 2.7, -3.94], 'glass');
    // Cam çelik doğraması
    for (const mx of [-3.5, -1.67, 0.17, 2.0]) this.decor(mx, 1.85, -4.0, 0.08, 1.76, 0.28, this.mats.steelDark);
    this.decor(-0.75, 1.0, -4.0, 5.6, 0.08, 0.3, this.mats.steelDark);
    this.decor(-0.75, 2.7, -4.0, 5.6, 0.08, 0.3, this.mats.steelDark);

    // Kapı ayakları ve üst duvar
    this.solid(2.3, H / 2, -4.0, 0.6, H, T, this.mats.concrete);
    this.solid(3.5, 2.875, -4.0, 1.8, 1.05, T, this.mats.concrete);
    this.solid(4.8, H / 2, -4.0, 0.8, H, T, this.mats.concrete);

    // Güvenlik Kapısı (kilitli, jeneratör çalışınca açılır)
    const secCol = this.world.add([2.6, 0, -4.08], [4.4, 2.35, -3.92], 'door');
    const secDoor = new Door({ cx: 3.5, cz: -4.0, width: 1.8, height: 2.35, normal: 'z', auto: true, locked: true }, secCol, this.mats.steel, this.mats.steelDark, this.mats.hazard);
    secDoor.onMove = (open) => this.events.onDoorMove(new THREE.Vector3(3.5, 1.2, -4.0), open);
    this.scene.add(secDoor.group);
    this.doors.push(secDoor);
    (this as { securityDoor: Door }).securityDoor = secDoor;

    // Doğu duvarı (Z = 0.2..1.8 Bakım Kapısı)
    this.solid(5.0, H / 2, -1.9, T, H, 4.2, this.mats.concrete);
    this.solid(5.0, 2.875, 1.0, T, 1.05, 1.6, this.mats.concrete);
    this.solid(5.0, H / 2, 3.0, T, H, 2.4, this.mats.concrete);

    const mntCol = this.world.add([4.92, 0, 0.2], [5.08, 2.35, 1.8], 'door');
    const mntDoor = new Door({ cx: 5.0, cz: 1.0, width: 1.6, height: 2.35, normal: 'x', auto: true, locked: false }, mntCol, this.mats.steel, this.mats.steelDark, this.mats.hazard);
    mntDoor.onMove = (open) => this.events.onDoorMove(new THREE.Vector3(5.0, 1.2, 1.0), open);
    this.scene.add(mntDoor.group);
    this.doors.push(mntDoor);
    (this as { maintenanceDoor: Door }).maintenanceDoor = mntDoor;

    // Güvenlik Terminali (etkileşimli)
    this.solid(-3.7, 0.45, -2.55, 1.5, 0.9, 0.72, this.mats.steelDark, 'prop');
    const monBody = this.decor(-3.7, 1.22, -2.62, 0.72, 0.46, 0.08, this.mats.gunBlack);
    monBody.rotation.y = 0.35;
    this.termScreen = new ScreenCanvas(512, 320);
    this.renderTerminalScreen();
    void this.loadFluentIcons();
    const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.4), new THREE.MeshBasicMaterial({ map: this.termScreen.texture }));
    screenMesh.position.z = 0.043;
    monBody.add(screenMesh);
    const termGlow = new THREE.PointLight(0xffa040, 1.6, 3.8, 2);
    termGlow.position.set(-3.55, 1.28, -2.2);
    this.scene.add(termGlow);

    this.interactables.push({
      id: 'terminal',
      label: '[E] Güvenlik Terminalini İncele',
      pos: new THREE.Vector3(-3.7, 1.2, -2.3),
      radius: 2.3,
      used: false,
      enabled: true,
      onUse: () => {
        this.terminalUsed = true;
        this.renderTerminalScreen();
        this.events.onTerminalUsed();
      },
    });

    // Masa üstü küçük yedek mühimmat kutusu (+12)
    const ammoBox = this.makePickupBox(new THREE.Vector3(-2.35, 0.62, -3.55), 0xd4a82c, 0x3a4a2a);
    this.solid(-2.35, 0.3, -3.55, 0.9, 0.6, 0.55, this.mats.steel, 'prop');
    this.interactables.push({
      id: 'ammo_desk',
      label: '[E] 9mm Mühimmat Al (+12)',
      pos: new THREE.Vector3(-2.35, 0.9, -3.55),
      radius: 2.1,
      used: false,
      enabled: true,
      mesh: ammoBox,
      onUse: () => {
        ammoBox.visible = false;
        this.events.onAmmoPickup(12);
      },
    });

    // Borular ve kablo tavası
    this.pipe(-4.85, 2.95, 3.8, -4.85, 2.95, -3.8, 0.06);
    this.pipe(-4.85, 2.75, 3.8, -4.85, 2.75, -3.8, 0.045, this.mats.paintRed);
    this.decor(0, 3.12, 2.2, 9.6, 0.08, 0.36, this.mats.trayMetal);
    this.pipe(-4.8, 3.16, 2.2, 4.8, 3.16, 2.2, 0.028, this.mats.cable);
    this.pipe(-4.8, 3.16, 2.08, 4.8, 3.16, 2.08, 0.028, this.mats.cable);

    // Okunaklı sektör tabelaları
    this.sign(0, 3.05, -3.84, 0, 'SEKTÖR-7  DEPO GÖZLEM', 'KARANTİNA BÖLGESİ — İZİNSİZ GİRİŞ YASAK', '#111b1b', '#ffba42', 2.4, 0.44);
    this.sign(3.5, 2.82, -3.84, 0, 'DEPO GİRİŞİ', 'GÜÇ GEREKLİ', '#2a0d0b', '#ff5242', 1.45, 0.38);
    this.sign(4.84, 2.78, 1.0, -Math.PI / 2, 'BAKIM GEÇİDİ →', 'JENERATÖR ODASI', '#0f2726', '#72f0c0', 1.65, 0.4);
    this.sign(-4.84, 2.4, 0.5, Math.PI / 2, 'GÜVENLİK NOKTASI', 'BİRİM 03', '#141f20', '#d8e0e2', 1.6, 0.42);

    // Dekor: variller, kasalar
    this.addCrate(-4.1, 2.9, 1.1, 0.85, 0.9, this.mats.crateOlive, 0.1);
    this.addDrum(-4.2, 1.6, this.mats.steelYellow);

    // Amber acil durum lambaları (kontrol noktasını okunur kılar; gölge yalnızca el fenerinde)
    this.lamp(0, H - 0.04, 1.2, 0xffaa44, 5.2, 11, false, false);
    this.lamp(-3.2, H - 0.04, -1.8, 0xffa030, 3.6, 9, true, false);
    this.lamp(3.5, H - 0.04, -1.8, 0xff9830, 3.0, 8, false, false);
  }

  // ---------- 2. Bakım Geçidi ----------
  private buildMaintenanceCorridor(): void {
    const H = 3.2, T = 0.25;
    // Zemin & tavan (Kol A & Kol B)
    this.decor(10, -0.05, 1.0, 10.2, 0.1, 4.2, this.mats.floor, false, 0.25);
    this.decor(10, H + 0.05, 1.0, 10.2, 0.1, 4.2, this.mats.concrete, false, 0.25);
    this.decor(13, -0.05, -6.0, 4.2, 0.1, 10.2, this.mats.floor, false, 0.25);
    this.decor(13, H + 0.05, -6.0, 4.2, 0.1, 10.2, this.mats.concrete, false, 0.25);

    // Duvarlar (Concrete Wall 003!)
    this.solid(8.0, H / 2, -1.0, 6.2, H, T, this.mats.concreteBlock);  // Kol A kuzey
    this.solid(10.0, H / 2, 3.0, 10.4, H, T, this.mats.concreteBlock); // Kol A güney
    this.solid(15.0, H / 2, -4.0, T, H, 14.4, this.mats.concreteBlock); // Dış doğu
    this.solid(11.0, H / 2, -6.0, T, H, 10.2, this.mats.concreteBlock); // Kol B batı

    // Petrol yeşili alt şerit
    this.decor(10.0, 0.5, 2.85, 9.8, 1.0, 0.05, this.mats.steel);
    this.decor(14.85, 0.5, -4.0, 0.05, 1.0, 13.8, this.mats.steel);
    this.decor(11.15, 0.5, -6.0, 0.05, 1.0, 9.8, this.mats.steel);

    // Zemin yön çizgisi (oyuncuyu jeneratöre yönlendirir)
    this.decor(9.2, 0.006, 1.0, 8.2, 0.01, 0.12, this.mats.lineYellow, false);
    this.decor(13.2, 0.006, -5.0, 0.12, 0.01, 12.2, this.mats.lineYellow, false);

    // Borular & kablo tavası
    this.pipe(5.2, 2.7, -0.82, 14.8, 2.7, -0.82, 0.065);
    this.pipe(5.2, 2.5, -0.82, 14.8, 2.5, -0.82, 0.045, this.mats.paintRed);
    this.pipe(14.82, 2.7, 2.8, 14.82, 2.7, -10.8, 0.07);
    this.pipe(14.82, 2.48, 2.8, 14.82, 2.48, -10.8, 0.05, this.mats.steelYellow);
    this.decor(13.0, 2.95, -5.5, 0.4, 0.08, 10.6, this.mats.trayMetal);

    // Tabelalar
    this.sign(14.83, 2.15, 1.0, -Math.PI / 2, 'BAKIM KORİDORU B-2', 'JENERATÖR ODASI ↑', '#102424', '#ffb845', 1.8, 0.45);
    this.sign(13.0, 2.75, -10.82, 0, 'JENERATÖR ODASI', 'DİKKAT — YÜKSEK GERİLİM', '#2e1f06', '#ffd040', 2.0, 0.42);

    // Servis arabası + Mühimmat (+24) + İlk Yardım (+40)
    this.solid(12.2, 0.42, -4.6, 1.0, 0.84, 0.62, this.mats.steelDark, 'prop');
    const ammoBox = this.makePickupBox(new THREE.Vector3(12.0, 0.96, -4.6), 0xffcc44, 0x2e4526);
    const medBox = this.makePickupBox(new THREE.Vector3(12.46, 0.96, -4.6), 0xffffff, 0xb82222);
    this.interactables.push({
      id: 'ammo_corridor',
      label: '[E] Yedek Mühimmat Al (+24)',
      pos: new THREE.Vector3(12.0, 1.0, -4.6),
      radius: 2.3,
      used: false,
      enabled: true,
      mesh: ammoBox,
      onUse: () => {
        ammoBox.visible = false;
        this.events.onAmmoPickup(24);
      },
    });
    this.interactables.push({
      id: 'medkit_corridor',
      label: '[E] İlk Yardım Kiti Al (+40)',
      pos: new THREE.Vector3(12.46, 1.0, -4.6),
      radius: 2.3,
      used: false,
      enabled: true,
      mesh: medBox,
      onUse: () => {
        if (this.events.onMedkitPickup(40)) {
          medBox.visible = false;
        } else {
          // Sağlık tamamsa tekrar alınabilir kalsın
          const item = this.interactables.find((i) => i.id === 'medkit_corridor');
          if (item) item.used = false;
        }
      },
    });

    // Bakım tezgâhı ve Microsoft CC0 Boom Box (jeneratör çalışınca ön paneli yanar)
    this.solid(14.42, 0.42, -6.2, 0.72, 0.84, 1.3, this.mats.steelDark, 'prop');
    this.decor(14.42, 0.855, -6.2, 0.76, 0.04, 1.34, this.mats.wood);
    this.boomboxLight = new THREE.PointLight(0x52ffd0, 0, 4.2, 2);
    this.boomboxLight.position.set(14.0, 1.15, -6.2);
    this.scene.add(this.boomboxLight);
    this.loadBoomBox(14.38, 0.875, -6.2);
    this.interactables.push({
      id: 'boombox',
      label: '[E] Tahliye Anonsunu Dinle',
      pos: new THREE.Vector3(14.2, 1.1, -6.2),
      radius: 2.6,
      used: false,
      enabled: true,
      onUse: () => {
        this.boomboxPlayCount++;
        const it = this.interactables.find((i) => i.id === 'boombox');
        if (it) it.used = false; // Tekrar dinlenebilir, görev akışını engellemez
        this.events.onBoomboxUse?.(new THREE.Vector3(14.38, 1.05, -6.2));
      },
    });

    // Amber bakım lambaları
    this.lamp(8.5, H - 0.04, 1.0, 0xffaa44, 4.4, 10, true, false);
    this.lamp(13.0, H - 0.04, 1.0, 0xffaa44, 4.2, 10, false, false);
    this.lamp(13.0, H - 0.04, -4.5, 0xff9f38, 4.8, 11, false, false);
    this.lamp(13.0, H - 0.04, -9.0, 0xffa040, 4.0, 9, true, false);
  }

  // ---------- 3. Jeneratör Odası ----------
  private buildGeneratorRoom(): void {
    const H = 3.8, T = 0.25;
    this.decor(13, -0.05, -14.5, 8.2, 0.1, 7.2, this.mats.floor, false, 0.25);
    this.decor(13, H + 0.05, -14.5, 8.2, 0.1, 7.2, this.mats.concrete, false, 0.25);

    // Duvarlar
    this.solid(13.0, H / 2, -18.0, 8.4, H, T, this.mats.concreteBlock);
    this.solid(9.0, H / 2, -14.5, T, H, 7.4, this.mats.concreteBlock);
    this.solid(17.0, H / 2, -14.5, T, H, 7.4, this.mats.concreteBlock);
    // Güney duvar + açık geçit (X: 11.9..14.1, yükseklik 2.45)
    this.solid(10.45, H / 2, -11.0, 2.9, H, T, this.mats.concreteBlock);
    this.solid(15.55, H / 2, -11.0, 2.9, H, T, this.mats.concreteBlock);
    this.solid(13.0, 3.125, -11.0, 2.2, 1.35, T, this.mats.concreteBlock);
    // Geçit çelik çerçeve & tehlike şeridi
    this.decor(11.9, 1.25, -11.0, 0.12, 2.5, 0.34, this.mats.hazard);
    this.decor(14.1, 1.25, -11.0, 0.12, 2.5, 0.34, this.mats.hazard);
    this.decor(13.0, 2.5, -11.0, 2.32, 0.14, 0.34, this.mats.steelDark);

    // Büyük dizel jeneratör gövdesi
    const gx = 13.0, gz = -15.4;
    this.solid(gx, 0.18, gz, 3.4, 0.36, 2.2, this.mats.hazard, 'prop');
    this.solid(gx, 1.15, gz, 2.8, 1.6, 1.5, this.mats.steelYellow, 'prop');
    this.decor(gx - 0.8, 1.2, gz + 0.78, 0.9, 1.0, 0.12, this.mats.steelDark);
    this.decor(gx + 0.7, 1.2, gz + 0.78, 0.9, 1.0, 0.12, this.mats.steelDark);
    // Egzoz boruları
    this.pipe(gx - 0.6, 1.9, gz - 0.2, gx - 0.6, H - 0.1, gz - 0.2, 0.12, this.mats.pipe);
    this.pipe(gx + 0.6, 1.9, gz - 0.2, gx + 0.6, H - 0.1, gz - 0.2, 0.12, this.mats.pipe);

    // Uyarı tepe lambası
    this.genBeaconMat = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff2210, emissiveIntensity: 2.2 });
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.22, 12), this.genBeaconMat);
    beacon.position.set(gx, 2.06, gz + 0.2);
    this.scene.add(beacon);

    // Etkileşimli Şalter Konsolu
    this.solid(13.0, 0.68, -13.65, 0.85, 1.36, 0.45, this.mats.steelDark, 'prop');
    this.genScreen = new ScreenCanvas(512, 256);
    this.genScreen.draw(['GÜÇ ÇIKIŞI: %0', 'ŞALTER: KAPALI', '[E] ÇALIŞTIR'], '#ffaa33', '#150800', 'JENERATÖR KONTROL');
    const gScr = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.34), new THREE.MeshBasicMaterial({ map: this.genScreen.texture }));
    gScr.position.set(13.0, 1.08, -13.41);
    this.scene.add(gScr);

    this.leverPivot = new THREE.Group();
    this.leverPivot.position.set(13.0, 0.72, -13.4);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.06), this.mats.steel);
    arm.position.y = 0.16;
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.24, 10), this.mats.paintRed);
    handle.rotation.z = Math.PI / 2;
    handle.position.y = 0.32;
    this.leverPivot.add(arm, handle);
    this.leverPivot.rotation.x = 0.65;
    this.scene.add(this.leverPivot);

    const panelGlow = new THREE.PointLight(0xff8822, 2.4, 5, 2);
    panelGlow.position.set(13.0, 1.3, -12.9);
    this.scene.add(panelGlow);

    this.interactables.push({
      id: 'generator',
      label: '[E] Jeneratörü Çalıştır',
      pos: new THREE.Vector3(13.0, 1.1, -13.4),
      radius: 2.6,
      used: false,
      enabled: true,
      onUse: () => this.activateGenerator(),
    });

    // Yan variller ve lambalar
    this.addDrum(10.0, -16.8, this.mats.paintRed);
    this.addDrum(10.7, -16.9, this.mats.steel);
    this.addCrate(16.0, -16.5, 1.2, 1.0, 1.1, this.mats.crateOlive);
    this.lamp(13.0, H - 0.04, -13.2, 0xffaa38, 4.6, 12, false, false);
    const alarm = this.lamp(13.0, H - 0.04, -16.2, 0xff2818, 2.8, 10, false, false);
    this.alarmLights.push(alarm.light);
  }

  private activateGenerator(): void {
    if (this.powerOn) return;
    this.powerOn = true;
    this.seqTimer = 0.25;
    this.seqIndex = 0;
    this.wakeTimer = 0.9;
    this.leverPivot.rotation.x = -0.55;
    this.genBeaconMat.emissive.setHex(0x28ff70);
    this.genScreen.draw(['GÜÇ ÇIKIŞI: %100', 'DEPO IŞIKLARI: AÇILIYOR', 'GÜVENLİK KAPISI: AÇIK'], '#5aff9a', '#02150a', 'JENERATÖR AKTİF');
    this.renderTerminalScreen();
    this.setBoomBoxLit(true);
    this.securityDoor.setLocked(false);
    this.exitBeaconMat.emissive.setHex(0x28ff70);
    this.exitSignMat.emissive.setHex(0x30ff70);
    this.events.onPowerOn();
  }

  // ---------- 4. Karanlık Depo ----------
  private buildWarehouse(): void {
    const H = 4.4, T = 0.25;
    this.decor(0, -0.05, -11.0, 12.2, 0.1, 14.2, this.mats.floor, false, 0.25);
    this.decor(0, H + 0.05, -11.0, 12.2, 0.1, 14.2, this.mats.concrete, false, 0.25);

    // Dış duvarlar + köşe kapamaları
    this.solid(0, H / 2, -18.0, 12.4, H, T, this.mats.concreteBlock);
    this.solid(-6.0, H / 2, -11.0, T, H, 14.4, this.mats.concreteBlock);
    this.solid(6.0, H / 2, -11.0, T, H, 14.4, this.mats.concreteBlock);
    this.solid(-5.6, H / 2, -4.0, 1.2, H, T, this.mats.concreteBlock);
    this.solid(5.6, H / 2, -4.0, 1.2, H, T, this.mats.concreteBlock);
    // Kontrol noktası tavanı (3.4m) ile depo tavanı (4.4m) arasındaki üst kapatma duvarı
    this.solid(0, 3.9, -4.0, 12.4, 1.0, T, this.mats.concreteBlock);

    // Çatı kirişleri
    for (const z of [-6.5, -10.0, -13.5, -16.5]) {
      this.decor(0, H - 0.25, z, 11.8, 0.35, 0.28, this.mats.steelDark);
    }

    // Servis yol çizgileri (güvenlik kapısından çıkışa)
    this.decor(3.5, 0.006, -9.0, 0.12, 0.01, 9.6, this.mats.lineYellow, false);
    this.decor(1.75, 0.006, -13.8, 3.6, 0.01, 0.12, this.mats.lineYellow, false);
    this.decor(0, 0.006, -15.5, 0.12, 0.01, 3.8, this.mats.lineYellow, false);

    // Kilitli Depo Çıkış Kapısı (kuzey duvar Z = -17.85)
    this.decor(0, 1.5, -17.82, 3.2, 3.0, 0.18, this.mats.steelDark);
    this.decor(0, 0.25, -17.71, 3.1, 0.45, 0.04, this.mats.hazard);
    this.decor(-1.7, 1.55, -17.78, 0.22, 3.2, 0.26, this.mats.steel);
    this.decor(1.7, 1.55, -17.78, 0.22, 3.2, 0.26, this.mats.steel);
    this.decor(0, 3.12, -17.78, 3.62, 0.22, 0.26, this.mats.steel);

    const exitTex = signTexture('ÇIKIŞ — BÖLÜM SONU', 'SEKTÖR-7 DEPO', { bg: '#160908', fg: '#ff6a55', border: '#ff6a55' });
    this.exitSignMat = new THREE.MeshStandardMaterial({
      map: exitTex, emissive: 0xff3020, emissiveMap: exitTex, emissiveIntensity: 0.7, roughness: 0.4,
    });
    const exitSign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.6), this.exitSignMat);
    exitSign.position.set(0, 3.55, -17.72);
    this.scene.add(exitSign);

    this.exitBeaconMat = new THREE.MeshStandardMaterial({ color: 0x200000, emissive: 0xff2210, emissiveIntensity: 2.5 });
    const exitBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.14), this.exitBeaconMat);
    exitBeacon.position.set(0, 3.16, -17.64);
    this.scene.add(exitBeacon);
    const exitLight = new THREE.PointLight(0xff3020, 2.2, 9, 2);
    exitLight.position.set(0, 2.9, -16.8);
    this.scene.add(exitLight);
    this.alarmLights.push(exitLight);

    // Depo rafları ve kasalar (camın önü ve kapı koridoru temiz bırakıldı)
    this.addCrate(-4.6, -7.2, 1.4, 1.4, 1.4, this.mats.wood);
    this.addCrate(-4.5, -8.8, 1.2, 1.1, 1.2, this.mats.crateOlive, 0.08);
    this.addCrate(-4.6, -13.5, 1.5, 1.6, 1.5, this.mats.wood);
    this.addCrate(-1.4, -13.2, 1.2, 1.0, 1.1, this.mats.crateOlive, -0.15);
    this.addDrum(-3.6, -6.2, this.mats.steelYellow);
    this.addDrum(-2.9, -6.5, this.mats.paintRed);
    this.addCrate(4.9, -10.5, 1.3, 1.5, 1.6, this.mats.wood);
    this.addCrate(4.8, -14.8, 1.4, 1.2, 1.4, this.mats.crateOlive);
    this.addDrum(1.4, -9.8, this.mats.paintRed);

    // Sırayla yanan depo tavan lambaları (jeneratör çalışınca 0.45 sn aralıkla yanar)
    const lampPositions: [number, number, number, boolean][] = [
      [0.0, -7.2, 0xd8ecf4, false],   // camın arkasındaki enfekteyi aydınlatır!
      [3.2, -9.5, 0xd8ecf4, false],
      [-2.5, -11.5, 0xd8ecf4, false],
      [0.0, -14.8, 0xe8f4ff, false],
    ];
    for (const [lx, lz, col, sh] of lampPositions) {
      const { light, mat } = this.lamp(lx, H - 0.1, lz, col, 0, 16, false, sh);
      this.warehouseLamps.push({ light, fixtureMat: mat, targetIntensity: 9.0, on: false, pos: new THREE.Vector3(lx, H - 0.1, lz) });
    }
    // Loş acil durum ışığı (başlangıçta camdan enfekte silueti ve derinlik okunsun)
    this.lamp(-0.6, H - 0.1, -6.6, 0xff5a33, 2.2, 10, true, false);
  }

  private buildInfected(): void {
    const spawns: [number, number, number, number, InfectedType][] = [
      [-0.4, -7.2, 0, 0, 'slow'],         // Doğrudan çatlak camın arkasında, yavaş enfekte
      [-3.1, -11.8, -0.5, 1, 'fast'],     // Hızlı koşan enfekte
      [2.2, -13.6, 0.4, 2, 'screamer'],   // Özel çığlıkçı (vurulursa çığlığı kesilir)
      [-1.4, -15.6, 0.1, 0, 'heavy'],     // Çıkış yakınında dayanıklı enfekte
    ];
    spawns.forEach(([x, z, yaw, v, type], i) => {
      const inf = new Infected(i, x, z, yaw, v, type);
      this.infected.push(inf);
      this.scene.add(inf.root);
    });
  }

  private makePickupBox(pos: THREE.Vector3, accentHex: number, bodyHex: number): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.22), new THREE.MeshStandardMaterial({ color: bodyHex, roughness: 0.45, metalness: 0.35 }));
    g.add(body);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.04, 0.06), new THREE.MeshStandardMaterial({ color: accentHex, emissive: accentHex, emissiveIntensity: 0.85 }));
    stripe.position.y = 0.06;
    g.add(stripe);
    const glow = new THREE.PointLight(accentHex, 0.9, 2.2, 2);
    glow.position.y = 0.2;
    g.add(glow);
    g.position.copy(pos);
    this.scene.add(g);
    return g;
  }

  private async loadFluentIcons(): Promise<void> {
    if (typeof window === 'undefined') return;
    const base = './icons/fluent';
    const [lc, lo, wn] = await Promise.all([
      loadSvgIcon(`${base}/ic_fluent_lock_closed_24_filled.svg`),
      loadSvgIcon(`${base}/ic_fluent_lock_open_24_filled.svg`),
      loadSvgIcon(`${base}/ic_fluent_warning_24_filled.svg`),
    ]);
    this.fluentIcons = { lockClosed: lc, lockOpen: lo, warning: wn };
    this.fluentIconsLoaded = Boolean(lc && lo && wn);
    this.renderTerminalScreen();
  }

  private renderTerminalScreen(): void {
    if (!this.termScreen) return;
    if (this.powerOn) {
      this.termScreen.drawStatus(
        'SEKTÖR-7 — ALARM',
        '#ff6654',
        '#170504',
        [
          { img: this.fluentIcons.lockOpen, color: '#5aff9a', text: 'DEPO KAPISI: KİLİT AÇIK' },
          { img: this.fluentIcons.warning, color: '#ff5240', text: 'UYARI: HAREKET ALGILANDI!' },
        ],
        ['> ANA GÜÇ: AKTİF (%100)', '> GÖREV: DEPOYA İLERLE'],
        '#ffd0b8',
      );
    } else if (this.terminalUsed) {
      this.termScreen.drawStatus(
        'SEKTÖR-7 — RAPOR',
        '#6dffb0',
        '#03160c',
        [
          { img: this.fluentIcons.warning, color: '#ffb844', text: 'HATA: ANA GÜÇ KESİK' },
          { img: this.fluentIcons.lockClosed, color: '#ff5242', text: 'DEPO KAPISI: KİLİTLİ' },
        ],
        ['> BAKIM GEÇİDİNDEN İLERLE', '> JENERATÖRÜ ÇALIŞTIR'],
        '#90ffc8',
      );
    } else {
      this.termScreen.drawStatus(
        'SEKTÖR-7 GÜVENLİK',
        '#ffbe55',
        '#140b03',
        [
          { img: this.fluentIcons.warning, color: '#ffaa33', text: 'DURUM: ANA GÜÇ KESİK' },
          { img: this.fluentIcons.lockClosed, color: '#ff4b3a', text: 'DEPO KAPISI: KİLİTLİ' },
        ],
        ['> YEDEK: BAKIM GEÇİDİ ->', '> [E] TERMİNALİ İNCELE'],
        '#f2c88c',
      );
    }
  }

  private loadBoomBox(x: number, y: number, z: number): void {
    if (typeof window === 'undefined') return;
    const loader = new GLTFLoader();
    loader.load(
      './models/BoomBox.glb',
      (gltf) => {
        const model = gltf.scene;
        model.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3());
        const maxHorizontal = Math.max(size.x, size.z, 0.001);
        const scale = 0.56 / maxHorizontal;
        model.scale.setScalar(scale);
        model.updateMatrixWorld(true);
        const scaledBox = new THREE.Box3().setFromObject(model);
        const center = scaledBox.getCenter(new THREE.Vector3());
        // Alt yüzü tezgâh üstüne (y) oturt ve koridora (-X) döndür
        model.position.set(-center.x, -scaledBox.min.y, -center.z);
        const wrapper = new THREE.Group();
        wrapper.add(model);
        wrapper.position.set(x, y, z);
        wrapper.rotation.y = -Math.PI / 2;

        this.boomboxEmissiveMats = [];
        model.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            const sm = m as THREE.MeshStandardMaterial;
            if (sm && (sm.emissiveMap || (sm.emissive && (sm.emissive.r + sm.emissive.g + sm.emissive.b) > 0))) {
              this.boomboxEmissiveMats.push(sm);
            }
          }
        });
        this.scene.add(wrapper);
        this.boomboxLoaded = true;
        this.setBoomBoxLit(this.powerOn);
      },
      undefined,
      (err) => console.warn('BoomBox.glb yüklenemedi:', err),
    );
  }

  private setBoomBoxLit(on: boolean): void {
    this.boomboxLit = on;
    for (const m of this.boomboxEmissiveMats) {
      m.emissiveIntensity = on ? 2.6 : 0;
    }
    if (this.boomboxLight) {
      this.boomboxLight.intensity = on ? 1.8 : 0;
    }
  }

  wakeAllInfected(): void {
    this.infected.forEach((inf, i) => inf.wake(i * 1.1));
  }

  attachGlbToAll(): void {
    for (const inf of this.infected) inf.tryAttachGlb();
  }

  spawnImpact(pos: THREE.Vector3, kind: 'wall' | 'blood'): void {
    const count = kind === 'blood' ? 10 : 6;
    const tex = kind === 'blood' ? this.bloodTex : Math.random() < 0.5 ? this.sparkTex : this.dustTex;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.95 });
      const s = new THREE.Sprite(mat);
      const sz = kind === 'blood' ? 0.12 + Math.random() * 0.14 : 0.08 + Math.random() * 0.1;
      s.scale.setScalar(sz);
      s.position.copy(pos);
      this.scene.add(s);
      this.particles.push({
        mesh: s,
        vel: new THREE.Vector3((Math.random() - 0.5) * 3.2, 0.6 + Math.random() * 2.2, (Math.random() - 0.5) * 3.2),
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.55,
      });
    }
  }

  update(dt: number, time: number, actors: { x: number; z: number }[]): void {
    for (const d of this.doors) d.update(dt, actors);

    // Titreyen lambalar
    for (const f of this.flickerLights) {
      const n = Math.sin(time * 9.5 + f.seed) * Math.sin(time * 23.1 + f.seed * 0.7);
      const k = n > 0.72 ? 0.25 : 0.92 + Math.sin(time * 4.2 + f.seed) * 0.08;
      f.light.intensity = f.base * k;
      f.mat.emissiveIntensity = 2.0 * k;
    }

    // Jeneratör sonrası sıralı depo ışıkları
    if (this.powerOn && this.seqIndex < this.warehouseLamps.length) {
      this.seqTimer -= dt;
      if (this.seqTimer <= 0) {
        const wl = this.warehouseLamps[this.seqIndex++];
        wl.on = true;
        wl.light.intensity = wl.targetIntensity;
        wl.fixtureMat.emissiveIntensity = 2.6;
        this.events.onLampOn(wl.pos);
        this.seqTimer = 0.45;
      }
    }

    // Enfekteleri uyandır
    if (this.wakeTimer >= 0) {
      this.wakeTimer -= dt;
      if (this.wakeTimer < 0) this.wakeAllInfected();
    }

    // Tehlike/alarm ışığı nabzı
    const pulse = 0.65 + 0.35 * Math.sin(time * 4.8);
    if (this.powerOn) {
      for (const l of this.alarmLights) l.intensity = 3.2 * pulse;
      this.alarmLights[1] && this.alarmLights[1].color.setHex(0x28ff70);
    } else {
      for (const l of this.alarmLights) l.intensity = 2.0 * pulse;
    }

    // Partiküller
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

  inExitZone(x: number, z: number): boolean {
    if (!this.powerOn) return false;
    const e = this.exitZone;
    return x >= e.minX && x <= e.maxX && z >= e.minZ && z <= e.maxZ;
  }

  dispose(): void {
    for (const p of this.particles) { this.scene.remove(p.mesh); p.mesh.material.dispose(); }
    this.particles = [];
  }
}
