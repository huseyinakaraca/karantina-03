import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Materials, applyWallBreakupShader, boxGeo, cylGeo } from '../assets/Materials';
import { DecalKind, ScreenCanvas, decalTexture, signTexture, radialSpriteTexture, loadSvgIcon } from '../assets/ProceduralTextures';
import { CollisionWorld, Collider, ColliderTag } from '../physics/Colliders';
import { NavGrid } from '../physics/Nav';
import { Door } from './Door';
import { Infected, InfectedType } from '../enemies/Infected';
import { cloneGeneratorProp, isGeneratorPropsLoaded } from './GeneratorPropsLoader';
import { cloneMaintenanceProp, isMaintenancePropsLoaded } from './MaintenancePropsLoader';
import { cloneWeaponWorldModel, isWeaponGlbLoaded } from '../weapons/WeaponGlbLoader';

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

import type { WeaponId } from '../weapons/Weapon';
import type { CheckpointId, EffectsQuality, GraphicsProfile } from '../save/Save';

type ZoneId = 'checkpoint' | 'corridor' | 'generator' | 'warehouse' | 'lab' | 'west' | 'datacenter' | 'evac';
import {
  CampaignState,
  canTriggerVictory,
  computeVentPressure,
  createInitialCampaignState,
  DataCenterChoice,
  getTargetPersonnel,
  isPressureSafe,
  isWestHazardCleared,
  sanitizeCampaignState,
} from '../core/Campaign';

/** BoomBox.glb bellekte önbelleklenir; yeniden başlatma/devamda tekrar indirilmez. */
let cachedBoomboxScene: THREE.Group | null = null;

interface VirtualLamp {
  pos: THREE.Vector3;
  color: number;
  base: number;
  current: number;
  dist: number;
  flicker: boolean;
  seed: number;
  mat: THREE.MeshStandardMaterial;
}

export interface LevelEvents {
  onTerminalUsed(): void;
  onPowerOn(): void;
  onLampOn(pos: THREE.Vector3): void;
  onAmmoPickup(amount: number): void;
  onMedkitPickup(amount: number): boolean;
  onArmorPickup?(amount: number): boolean;
  onWeaponPickup?(id: WeaponId): void;
  onDoorMove(pos: THREE.Vector3, opening: boolean): void;
  onBoomboxUse?(pos: THREE.Vector3): void;
  onResearchLogRead?(): void;
  onElevatorCalled?(): void;
  onShortcutOpened?(): void;
  onEvacDoorOpened?(route: 'loud' | 'quiet'): void;
  onCheckpointReached?(id: CheckpointId): void;
  onCampaignNotice?(msg: string, dur?: number): void;
  onOpenDataCenterTerminal?(): void;
  onCampaignChanged?(): void;
}

export class Level {
  readonly scene = new THREE.Scene();
  readonly world = new CollisionWorld();
  readonly nav: NavGrid;
  readonly doors: Door[] = [];
  readonly securityDoor!: Door;
  readonly maintenanceDoor!: Door;
  readonly researchDoor!: Door;
  readonly labExitDoor!: Door;
  readonly shortcutDoor!: Door;
  readonly dataCenterDoor!: Door;
  readonly breachDoor!: Door;
  readonly loadingBayDoor!: Door;
  readonly quietBypassDoor!: Door;
  readonly interactables: Interactable[] = [];
  readonly infected: Infected[] = [];
  readonly campaign: CampaignState = createInitialCampaignState();

  terminalUsed = false;
  powerOn = false;
  logRead = false;
  elevatorCalled = false;
  shortcutOpened = false;
  loadingDoorOpened = false;
  quietDoorOpened = false;
  evacRoute: 'loud' | 'quiet' = 'quiet';
  private savedCheckpoints = new Set<CheckpointId>();
  private freightGroup: THREE.Group | null = null;
  private freightTrolley: THREE.Group | null = null;
  private freightCables: THREE.Mesh[] = [];
  private freightCollider: Collider | null = null;
  private freightLampMat: THREE.MeshStandardMaterial | null = null;
  private freightScreen: ScreenCanvas | null = null;
  private freightAnimActive = false;
  private freightAnimT = 0;
  private freightLastStage = '';
  private resStatusTexs: { locked: THREE.CanvasTexture; unlocked: THREE.CanvasTexture } | null = null;
  private resStatusMat: THREE.MeshStandardMaterial | null = null;
  private rackBodyMat: THREE.MeshStandardMaterial | null = null;
  private ventScreen: ScreenCanvas | null = null;
  private westWaterMesh: THREE.Mesh | null = null;
  private westWaterMat: THREE.ShaderMaterial | null = null;
  private westSparkLight: THREE.PointLight | null = null;
  private westHazardCooldown = 0;
  private evacDaylight: THREE.DirectionalLight | null = null;
  private lightCones: { mat: THREE.ShaderMaterial; vl: VirtualLamp; mesh: THREE.Mesh }[] = [];
  private coneGeo: THREE.ConeGeometry | null = null;
  private decalTexs = new Map<DecalKind, THREE.CanvasTexture>();
  private decalMats = new Map<DecalKind, THREE.MeshStandardMaterial>();
  private breachEnemyIndices: number[] = [];
  private corridorEnemyIdx = -1;
  private labWallMat!: THREE.MeshStandardMaterial;
  private rainPoints: THREE.LineSegments | null = null;
  private rainPosAttr: THREE.BufferAttribute | null = null;
  private rainCount = 260;
  private effectScale = 0.7;
  private activePoolCount = 6;
  private virtualLamps: VirtualLamp[] = [];
  private lightPool: THREE.PointLight[] = [];
  private labScreamerIdx = -1;
  private labReinforceIndices: number[] = [];
  private evacGuardIndices: number[] = [];
  private seqTimer = 0;
  private seqIndex = 0;
  private wakeTimer = -1;
  private warehouseLamps: WarehouseLamp[] = [];
  private flickerLights: { light: THREE.PointLight; base: number; seed: number; mat: THREE.MeshStandardMaterial }[] = [];
  private alarmLights: THREE.PointLight[] = [];
  private depotFace!: THREE.Mesh;
  private poweredEntry!: THREE.Texture;
  private exitBeaconMat!: THREE.MeshStandardMaterial;
  private genBeaconMat!: THREE.MeshStandardMaterial;
  private termScreen!: ScreenCanvas;
  private genScreen!: ScreenCanvas;
  private exitSignMat!: THREE.MeshStandardMaterial;
  private leverPivot!: THREE.Group;
  private generatorPropRoots: THREE.Group[] = [];
  private genPlaceholderGroup: THREE.Group | null = null;
  private genGlbBeaconMats: THREE.MeshStandardMaterial[] = [];
  private genGlbLever: THREE.Object3D | null = null;
  private genGlbLeverPivot: THREE.Group | null = null;
  private genLeverAnim = 0;
  private genLeverTarget = 0;
  private genScreenMesh: THREE.Mesh | null = null;
  private spareFusePlaceholder: THREE.Object3D | null = null;
  private spareFuseGlb: THREE.Object3D | null = null;
  private fuseStatusLedMat: THREE.MeshStandardMaterial | null = null;
  private shotgunWorldAttached = false;
  private smgWorldAttached = false;
  private genCircuitSignMesh: THREE.Mesh | null = null;
  private genPropsAttached = false;
  private maintPropsAttached = false;
  private maintenancePropRoots: THREE.Group[] = [];
  private fluentIcons: { lockClosed: HTMLImageElement | null; lockOpen: HTMLImageElement | null; warning: HTMLImageElement | null } = {
    lockClosed: null, lockOpen: null, warning: null,
  };
  fluentIconsLoaded = false;
  boomboxLoaded = false;
  boomboxLit = false;
  boomboxPlayCount = 0;
  private boomboxEmissiveMats: THREE.MeshStandardMaterial[] = [];
  private boomboxWrapper: THREE.Group | null = null;
  private boomboxLight: THREE.PointLight | null = null;
  private particles: Particle[] = [];
  private particlePool: THREE.Sprite[] = [];
  private particleCursor = 0;
  private buildZone: ZoneId = 'checkpoint';
  private zoneGroups = new Map<ZoneId, THREE.Group>();
  private staticBuckets = new Map<string, { zone: ZoneId; mat: THREE.Material; cast: boolean; geos: THREE.BufferGeometry[] }>();
  private prevPoolLamps = new Set<VirtualLamp>();
  private ownedGeos: THREE.BufferGeometry[] = [];
  private ownedMats: THREE.Material[] = [];
  private ownedTexs: THREE.Texture[] = [];
  private dustTex: THREE.CanvasTexture;
  private bloodTex: THREE.CanvasTexture;
  private sparkTex: THREE.CanvasTexture;
  readonly genPos = new THREE.Vector3(13, 1.4, -16.32);
  /** 3. Aşama tahliye çıkışı: yağmurlu dış rampa (Z: -56..-51.5). */
  readonly exitZone = { minX: -15.5, maxX: 7.5, minZ: -56.0, maxZ: -51.5 };
  private events: LevelEvents;

  constructor(private mats: Materials, events: LevelEvents) {
    this.events = events;
    this.scene.background = new THREE.Color(0x06090b);
    this.scene.fog = new THREE.FogExp2(0x070b0d, 0.036);

    this.dustTex = radialSpriteTexture('rgba(190,200,205,0.85)', 'rgba(120,130,135,0)', 'rgba(155,165,170,0.45)');
    this.bloodTex = radialSpriteTexture('rgba(130,10,14,0.95)', 'rgba(50,3,5,0)', 'rgba(95,8,12,0.58)');
    this.sparkTex = radialSpriteTexture('rgba(255,240,180,1)', 'rgba(255,140,30,0)', 'rgba(255,175,65,0.65)');
    this.ownedTexs.push(this.dustTex, this.bloodTex, this.sparkTex);

    // Sıfır bellek tahsisli 48'li darbe/kan/kıvılcım sprite havuzu
    for (let i = 0; i < 48; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.dustTex, transparent: true, depthWrite: false, opacity: 0.95 });
      const sp = new THREE.Sprite(mat);
      sp.visible = false;
      this.scene.add(sp);
      this.particlePool.push(sp);
      this.ownedMats.push(mat);
    }

    // Laboratuvar için kirli beyaz yüzey malzemesi
    this.labWallMat = new THREE.MeshStandardMaterial({
      color: 0xc8cfc9,
      map: this.mats.concrete.map,
      normalMap: this.mats.concrete.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.72,
      metalness: 0.04,
    });
    applyWallBreakupShader(this.labWallMat, 'lab');
    this.ownedMats.push(this.labWallMat);

    // Oda grupları
    for (const z of ['checkpoint', 'corridor', 'generator', 'warehouse', 'lab', 'west', 'datacenter', 'evac'] as ZoneId[]) {
      const g = new THREE.Group();
      g.name = `Zone_${z}`;
      this.scene.add(g);
      this.zoneGroups.set(z, g);
    }

    // Ortam dolgusu (çok karanlık olmasın, siluetler okunabilsin)
    const hemi = new THREE.HemisphereLight(0x4c626e, 0x16191a, 0.55);
    this.scene.add(hemi);

    // Sabit 8'li oda ışık havuzu (shader yeniden derlemeden en yakın lambaları aydınlatır)
    for (let i = 0; i < 8; i++) {
      const pl = new THREE.PointLight(0xffffff, 0, 16, 1.8);
      pl.position.set(0, -100, 0);
      this.scene.add(pl);
      this.lightPool.push(pl);
    }

    this.buildZone = 'checkpoint'; this.buildCheckpoint();
    this.buildZone = 'corridor'; this.buildMaintenanceCorridor();
    this.buildZone = 'generator'; this.buildGeneratorRoom();
    this.buildZone = 'warehouse'; this.buildWarehouse();
    this.buildZone = 'lab'; this.buildResearchWing();
    this.buildZone = 'west'; this.buildWestMaintenanceShortcut();
    this.buildZone = 'datacenter'; this.buildDataCenter();
    this.buildZone = 'evac'; this.buildEvacuationArea();
    this.buildArchitecturalPolish();
    this.flushStaticBatches();
    this.buildInfected();
    if (isMaintenancePropsLoaded()) this.attachMaintenanceProps();
    if (isWeaponGlbLoaded('shotgun') || isWeaponGlbLoaded('smg')) this.attachWeaponWorldModels();

    // Yol bulma ızgarası (tüm 8 bölümlük tesis + Veri Merkezi: X -24.0..17.5, Z -56.5..4.5)
    this.nav = new NavGrid(this.world, -24.0, -56.5, 17.5, 4.5, 0.5, 0.4, ['door', 'glass']);
  }

  // ---------- Yardımcılar (Oda bazlı statik birleştirme) ----------
  private pushStaticGeo(geo: THREE.BufferGeometry, mat: THREE.Material, cast: boolean): void {
    const key = `${this.buildZone}|${mat.uuid}|${cast ? 1 : 0}`;
    let b = this.staticBuckets.get(key);
    if (!b) {
      b = { zone: this.buildZone, mat, cast, geos: [] };
      this.staticBuckets.set(key, b);
    }
    b.geos.push(geo);
  }

  private flushStaticBatches(): void {
    for (const { zone, mat, cast, geos } of this.staticBuckets.values()) {
      const grp = this.zoneGroups.get(zone) ?? this.scene;
      if (geos.length === 1) {
        const m = new THREE.Mesh(geos[0], mat);
        m.castShadow = cast;
        m.receiveShadow = true;
        grp.add(m);
        this.ownedGeos.push(geos[0]);
        continue;
      }
      const normGeos = geos.map((g) => (g.index ? g.toNonIndexed() : g));
      const merged = mergeGeometries(normGeos, false);
      for (const g of geos) g.dispose();
      for (const ng of normGeos) if (!geos.includes(ng)) ng.dispose();
      if (merged) {
        const m = new THREE.Mesh(merged, mat);
        m.castShadow = cast;
        m.receiveShadow = true;
        grp.add(m);
        this.ownedGeos.push(merged);
      }
    }
    this.staticBuckets.clear();
  }

  private solid(cx: number, cy: number, cz: number, w: number, h: number, d: number, mat: THREE.Material, tag: ColliderTag = 'wall', cast = true, tile = 0.5): THREE.Mesh | null {
    const geo = boxGeo(w, h, d, tile);
    geo.translate(cx, cy, cz);
    this.pushStaticGeo(geo, mat, cast);
    this.world.add([cx - w / 2, cy - h / 2, cz - d / 2], [cx + w / 2, cy + h / 2, cz + d / 2], tag);
    return null;
  }

  private decor(cx: number, cy: number, cz: number, w: number, h: number, d: number, mat: THREE.Material, cast = false, tile = 0.5, keepDynamic = false): THREE.Mesh {
    const geo = boxGeo(w, h, d, tile);
    if (!keepDynamic) {
      geo.translate(cx, cy, cz);
      this.pushStaticGeo(geo, mat, cast);
      return new THREE.Mesh(); // kullanılmayan dummy dönüş (mevcut imzayla uyumlu)
    }
    const m = new THREE.Mesh(geo, mat);
    m.position.set(cx, cy, cz);
    m.castShadow = cast;
    m.receiveShadow = true;
    (this.zoneGroups.get(this.buildZone) ?? this.scene).add(m);
    this.ownedGeos.push(geo);
    return m;
  }

  private pipe(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, r = 0.065, mat: THREE.Material = this.mats.pipe): void {
    const a = new THREE.Vector3(x1, y1, z1), b = new THREE.Vector3(x2, y2, z2);
    const len = a.distanceTo(b);
    const geo = cylGeo(r, r, len, 10, 0.8);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    const mat4 = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
    geo.applyMatrix4(mat4);
    this.pushStaticGeo(geo, mat, false);
  }

  private sign(x: number, y: number, z: number, ry: number, title: string, sub: string, bg: string, fg: string, w = 1.6, h = 0.45): THREE.Mesh {
    const tex = signTexture(title, sub, { bg, fg, border: fg });
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.2, emissive: new THREE.Color(fg), emissiveMap: tex, emissiveIntensity: 0.25 });
    const pGeo = new THREE.BoxGeometry(w, h, 0.04);
    const fGeo = new THREE.PlaneGeometry(w - 0.06, h - 0.06);
    this.ownedTexs.push(tex);
    this.ownedMats.push(mat);
    this.ownedGeos.push(pGeo, fGeo);
    const panel = new THREE.Mesh(pGeo, this.mats.steelDark);
    const face = new THREE.Mesh(fGeo, mat);
    face.position.z = 0.022;
    panel.add(face);
    panel.position.set(x, y, z);
    panel.rotation.y = ry;
    (this.zoneGroups.get(this.buildZone) ?? this.scene).add(panel);
    return panel;
  }

  private lamp(x: number, y: number, z: number, color: number, intensity: number, dist: number, flicker = false, _castShadow = false, noFixture = false): { light: THREE.PointLight; mat: THREE.MeshStandardMaterial } {
    const mat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: color, emissiveIntensity: intensity > 0 ? 2.4 : 0, roughness: 0.3 });
    this.ownedMats.push(mat);
    if (!noFixture) {
      const hGeo = new THREE.BoxGeometry(0.65, 0.07, 0.22);
      const bGeo = new THREE.BoxGeometry(0.56, 0.04, 0.14);
      const housing = new THREE.Mesh(hGeo, this.mats.steelDark);
      housing.position.set(x, y, z);
      (this.zoneGroups.get(this.buildZone) ?? this.scene).add(housing);
      const bulb = new THREE.Mesh(bGeo, mat);
      bulb.position.y = -0.045;
      housing.add(bulb);
      this.ownedGeos.push(hGeo, bGeo);
    }

    // Sanal lamba: sahneye doğrudan PointLight eklemek yerine 8'li dinamik ışık havuzundan beslenir
    const proxy = {
      intensity,
      color: new THREE.Color(color),
    } as unknown as THREE.PointLight;
    const vl: VirtualLamp = {
      pos: new THREE.Vector3(x, y - 0.16, z),
      color,
      base: intensity,
      current: intensity,
      dist,
      flicker,
      seed: Math.random() * 100,
      mat,
    };
    this.virtualLamps.push(vl);
    // Proxy üzerinden dışarıdan yapılan intensity/color güncellemelerini sanal lambaya yansıt
    Object.defineProperty(proxy, 'intensity', {
      get: () => vl.current,
      set: (v: number) => { vl.current = v; if (!vl.flicker) vl.base = v; },
    });
    const origColor = new THREE.Color(color);
    Object.defineProperty(proxy, 'color', {
      get: () => origColor,
    });
    const origSetHex = origColor.setHex.bind(origColor);
    origColor.setHex = (hex: number, cs?: THREE.ColorSpace) => {
      vl.color = hex;
      return origSetHex(hex, cs);
    };
    if (flicker) this.flickerLights.push({ light: proxy, base: intensity, seed: vl.seed, mat });

    // Sahte volumetric ışık konisi (ucuz additive Fresnel shader)
    if (!this.coneGeo) {
      this.coneGeo = new THREE.ConeGeometry(1.65, 2.85, 16, 1, true);
      this.coneGeo.translate(0, -1.425, 0);
      this.ownedGeos.push(this.coneGeo);
    }
    const coneMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(color) },
        uOpacity: { value: intensity > 0 ? Math.min(0.085, 0.016 * intensity) : 0 },
        uTime: { value: vl.seed },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * normal);
          vec3 vDir = -mvPos.xyz;
          vViewDir = length(vDir) > 1e-4 ? normalize(vDir) : vec3(0.0, 0.0, 1.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          float fresnel = pow(max(abs(dot(vNormalView, vViewDir)), 1e-4), 1.65);
          float vFade = smoothstep(0.0, 0.85, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
          float dust = 0.88 + 0.12 * sin(vUv.y * 18.0 - uTime * 1.1 + vUv.x * 12.0);
          float a = uOpacity * fresnel * vFade * dust;
          gl_FragColor = vec4(uColor * a, a);
        }
      `,
    });
    const cone = new THREE.Mesh(this.coneGeo, coneMat);
    cone.position.set(x, y - 0.06, z);
    cone.visible = intensity > 0.05 && this.effectScale > 0.5;
    (this.zoneGroups.get(this.buildZone) ?? this.scene).add(cone);
    this.ownedMats.push(coneMat);
    this.lightCones.push({ mat: coneMat, vl, mesh: cone });

    return { light: proxy, mat };
  }

  private addCrate(x: number, z: number, w = 1.0, h = 0.9, d = 1.0, mat: THREE.Material = this.mats.wood, ry = 0): void {
    const isWood = mat === this.mats.wood;
    const g = boxGeo(w, h, d, isWood ? 0.55 : 0.6);
    const parent = this.zoneGroups.get(this.buildZone) ?? this.scene;
    const m = new THREE.Mesh(g, mat);
    m.position.set(x, h / 2, z);
    m.rotation.y = ry;
    m.castShadow = true;
    m.receiveShadow = true;
    if (isWood) {
      // Köşe takviye çıtaları ve üst şerit (gövdeye tam hizalı)
      const bw = 0.05;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const bg = new THREE.BoxGeometry(bw, h + 0.004, bw);
          this.ownedGeos.push(bg);
          const b = new THREE.Mesh(bg, this.mats.steelDark);
          b.position.set(sx * (w / 2 - bw * 0.42), 0, sz * (d / 2 - bw * 0.42));
          m.add(b);
        }
      }
      // Üst tahta birleşim çizgileri (3 tahta bölmesi, gövdeden taşmaz)
      for (const sx of [-1, 1]) {
        const edgeG = new THREE.BoxGeometry(bw * 0.72, 0.022, d);
        this.ownedGeos.push(edgeG);
        const edge = new THREE.Mesh(edgeG, this.mats.steelDark);
        edge.position.set(sx * (w / 2 - bw * 0.36), h / 2 - 0.009, 0);
        m.add(edge);
      }
      for (const sz of [-1, 1]) {
        const edgeG = new THREE.BoxGeometry(w, 0.022, bw * 0.72);
        this.ownedGeos.push(edgeG);
        const edge = new THREE.Mesh(edgeG, this.mats.steelDark);
        edge.position.set(0, h / 2 - 0.009, sz * (d / 2 - bw * 0.36));
        m.add(edge);
      }
    }
    parent.add(m);
    this.ownedGeos.push(g);
    const hw = ry !== 0 ? Math.max(w, d) / 2 : w / 2;
    const hd = ry !== 0 ? Math.max(w, d) / 2 : d / 2;
    this.world.add([x - hw, 0, z - hd], [x + hw, h, z + hd], 'prop');
  }

  private addDrum(x: number, z: number, colorMat: THREE.Material): void {
    const g = new THREE.Group();
    const bGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.92, 16);
    const rGeo = new THREE.TorusGeometry(0.302, 0.015, 6, 18);
    this.ownedGeos.push(bGeo, rGeo);
    const body = new THREE.Mesh(bGeo, colorMat);
    body.position.y = 0.46; body.castShadow = true; body.receiveShadow = true; g.add(body);
    for (const y of [0.18, 0.46, 0.74]) {
      const ring = new THREE.Mesh(rGeo, this.mats.steelDark);
      ring.rotation.x = Math.PI / 2; ring.position.y = y; g.add(ring);
    }
    g.position.set(x, 0, z);
    (this.zoneGroups.get(this.buildZone) ?? this.scene).add(g);
    this.world.add([x - 0.31, 0, z - 0.31], [x + 0.31, 0.92, z + 0.31], 'prop');
  }

  // ---------- 1. Güvenlik Noktası ----------
  private buildCheckpoint(): void {
    const H = 3.4, T = 0.25;
    // Zemin & tavan (duvar merkezlerine sıfır, komşu odalarla Y=0 çakışması yok)
    this.decor(0, -0.05, 0, 10.0, 0.1, 8.0, this.mats.floor, false, 0.25);
    this.decor(0, H + 0.05, 0, 10.2, 0.1, 8.2, this.mats.concrete, false, 0.25);
    // Servis çizgileri (köşede boşluksuz birleşim + gözlem camı önünde güvenli çalışma sınırı)
    this.decor(3.5, 0.006, -1.45, 0.12, 0.01, 5.02, this.mats.lineYellow, false);
    this.decor(4.22, 0.006, 1.0, 1.56, 0.01, 0.12, this.mats.lineYellow, false);
    this.decor(-0.75, 0.006, -3.12, 5.4, 0.01, 0.10, this.mats.lineWhite, false);
    // Güney & Batı duvar (Batı duvarında Z = -2.3..-0.7 Kestirme Kapısı boşluğu)
    this.solid(0, H / 2, 4.0, 10.4, H, T, this.mats.concrete);
    this.solid(-5.0, H / 2, -3.15, T, H, 1.7, this.mats.concrete);
    this.solid(-5.0, 2.875, -1.5, T, 1.05, 1.6, this.mats.concrete);
    this.solid(-5.0, H / 2, 1.65, T, H, 4.7, this.mats.concrete);

    const scCol = this.world.add([-5.08, 0, -2.3], [-4.92, 2.35, -0.7], 'door');
    const scDoor = new Door({ cx: -5.0, cz: -1.5, width: 1.6, height: 2.35, normal: 'x', auto: true, locked: true, lampSide: 'left', lampFace: 1, powered: true }, scCol, this.mats.steel, this.mats.steelDark, this.mats.hazard);
    scDoor.onMove = (open) => this.events.onDoorMove(new THREE.Vector3(-5.0, 1.2, -1.5), open);
    this.scene.add(scDoor.group);
    this.doors.push(scDoor);
    (this as { shortcutDoor: Door }).shortcutDoor = scDoor;
    this.sign(-4.84, 2.66, -1.5, Math.PI / 2, 'BAKIM KESTİRMESİ', 'İÇERİDEN KİLİTLİ', '#16110a', '#ffaa44', 1.45, 0.36);

    // Petrol yeşili alt lambri (wainscoting)
    this.decor(0, 0.55, 3.85, 9.8, 1.1, 0.05, this.mats.steel);
    this.decor(-4.85, 0.55, 1.65, 0.05, 1.1, 4.4, this.mats.steel);
    // Köşe kolonları (duvar köşelerindeki dikey açıklığı tamamen kapatır)
    for (const [x, z] of [[-4.84, -3.84], [4.84, -3.84], [-4.84, 3.84], [4.84, 3.84]]) {
      this.decor(x, H / 2, z, 0.42, H + 0.06, 0.42, this.mats.steel);
    }

    // Kuzey bölme (Z = -4.0): Çatlak cam + Güvenlik Kapısı (X: -5.0..+5.0 arası — depo uzantılarıyla sıfır çakışma)
    this.solid(-4.25, H / 2, -4.0, 1.5, H, T, this.mats.concrete); // sol ayak (-5.0..-3.5)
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

    // Kapı ayakları ve üst duvar (sağ kenar tam X=5.0'da biter)
    this.solid(2.3, H / 2, -4.0, 0.6, H, T, this.mats.concrete);
    this.solid(3.5, 2.875, -4.0, 1.8, 1.05, T, this.mats.concrete);
    this.solid(4.7, H / 2, -4.0, 0.6, H, T, this.mats.concrete);

    // Güvenlik Kapısı (kilitli, lamba sol üstte kolonla çakışmaz, jeneratör çalışınca açılır)
    const secCol = this.world.add([2.6, 0, -4.08], [4.4, 2.35, -3.92], 'door');
    const secDoor = new Door({ cx: 3.5, cz: -4.0, width: 1.8, height: 2.35, normal: 'z', auto: true, locked: true, lampSide: 'left', lampFace: 1, powered: true }, secCol, this.mats.steel, this.mats.steelDark, this.mats.hazard);
    secDoor.onMove = (open) => this.events.onDoorMove(new THREE.Vector3(3.5, 1.2, -4.0), open);
    this.scene.add(secDoor.group);
    this.doors.push(secDoor);
    (this as { securityDoor: Door }).securityDoor = secDoor;

    // Doğu duvarı (Z = 0.2..1.8 Bakım Kapısı)
    this.solid(5.0, H / 2, -1.9, T, H, 4.2, this.mats.concrete);
    this.solid(5.0, 2.875, 1.0, T, 1.05, 1.6, this.mats.concrete);
    this.solid(5.0, H / 2, 3.0, T, H, 2.4, this.mats.concrete);

    const mntCol = this.world.add([4.92, 0, 0.2], [5.08, 2.35, 1.8], 'door');
    const mntDoor = new Door({ cx: 5.0, cz: 1.0, width: 1.6, height: 2.35, normal: 'x', auto: true, locked: false, lampSide: 'left', lampFace: -1, powered: true }, mntCol, this.mats.steel, this.mats.steelDark, this.mats.hazard);
    mntDoor.onMove = (open) => this.events.onDoorMove(new THREE.Vector3(5.0, 1.2, 1.0), open);
    this.scene.add(mntDoor.group);
    this.doors.push(mntDoor);
    (this as { maintenanceDoor: Door }).maintenanceDoor = mntDoor;

    // Güvenlik Terminali (gözlem camı sağ köşesi — başlangıçtan net görünür, kapı açıklığını engellemez)
    this.solid(1.35, 0.45, -3.35, 1.25, 0.9, 0.62, this.mats.steelDark, 'prop');
    const monStand = this.decor(1.35, 0.97, -3.44, 0.14, 0.14, 0.12, this.mats.gunBlack, false, 0.5, true);
    monStand.rotation.y = -0.35;
    const kb = this.decor(1.24, 0.915, -3.18, 0.44, 0.03, 0.16, this.mats.gunBlack, false, 0.5, true);
    kb.rotation.y = -0.35;
    const monBody = this.decor(1.35, 1.24, -3.44, 0.72, 0.46, 0.08, this.mats.gunBlack, false, 0.5, true);
    monBody.rotation.y = -0.35;
    this.pipe(1.42, 0.92, -3.50, 1.48, 0.35, -3.86, 0.016, this.mats.cable);
    this.termScreen = new ScreenCanvas(512, 320);
    if (this.campaign.fusePicked && this.spareFuseGlb) this.spareFuseGlb.visible = false;
    this.updateGeneratorScreen();
    this.renderTerminalScreen();
    void this.loadFluentIcons();
    const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.4), new THREE.MeshBasicMaterial({ map: this.termScreen.texture }));
    screenMesh.position.z = 0.043;
    monBody.add(screenMesh);

    this.interactables.push({
      id: 'terminal',
      label: '[E] Güvenlik Terminalini İncele',
      pos: new THREE.Vector3(1.25, 1.2, -3.18),
      radius: 2.3,
      used: false,
      enabled: true,
      onUse: () => {
        if (this.terminalUsed) return;
        this.terminalUsed = true;
        this.campaign.terminalUsed = true;
        if (!this.campaign.logsFound.includes('shift_log')) this.campaign.logsFound.push('shift_log');
        if (this.campaign.fusePicked && this.spareFuseGlb) this.spareFuseGlb.visible = false;
        this.updateGeneratorScreen();
        this.renderTerminalScreen();
        if (this.corridorEnemyIdx >= 0) this.infected[this.corridorEnemyIdx]?.wake(1.2);
        this.events.onTerminalUsed();
        this.events.onCampaignChanged?.();
      },
    });

    // Masa yanındaki kasa + başlangıç 9mm yedek mühimmat kutusu (+24 -> yeni oyunda 9/0'dan 9/24'e)
    const ammoBox = this.makePickupBox(new THREE.Vector3(0.22, 0.70, -3.42), 0xd4a82c, 0x3a4a2a);
    this.solid(0.22, 0.31, -3.42, 0.86, 0.62, 0.54, this.mats.steel, 'prop');
    this.interactables.push({
      id: 'ammo_desk',
      label: '[E] 9mm Mühimmat Al (+24)',
      pos: new THREE.Vector3(0.22, 0.86, -3.42),
      radius: 2.2,
      used: false,
      enabled: true,
      mesh: ammoBox,
      onUse: () => {
        ammoBox.visible = false;
        const it = this.interactables.find((i) => i.id === 'ammo_desk');
        if (it?.mesh) it.mesh.visible = false;
        this.campaign.starterAmmoPicked = true;
        this.events.onAmmoPickup(24);
        this.events.onCampaignChanged?.();
      },
    });

    // Batı duvar boruları "BAKIM KESTİRMESİ" tabelasının üstünden geçer (tabela üstü Y=2.84)
    this.pipe(-4.85, 3.18, 3.8, -4.85, 3.18, -3.8, 0.055);
    this.pipe(-4.85, 3.04, 3.8, -4.85, 3.04, -3.8, 0.04, this.mats.paintRed);
    // Tavandan sarkan kalın siyah blok kaldırıldı; yerine duvardan duvara 3 ayrı endüstriyel boru hattı
    this.pipe(-4.95, 3.22, 2.20, 4.95, 3.22, 2.20, 0.055, this.mats.pipe);
    this.pipe(-4.95, 3.14, 2.34, 4.95, 3.14, 2.34, 0.042, this.mats.steelDark);
    this.pipe(-4.95, 3.06, 2.46, 4.95, 3.06, 2.46, 0.032, this.mats.paintRed);
    for (const hx of [-3.2, -0.8, 1.6, 3.8]) {
      this.decor(hx, 3.28, 2.33, 0.05, 0.24, 0.36, this.mats.steelDark, false);
    }
    for (const fx of [-4.86, 4.86]) {
      this.decor(fx, 3.16, 2.33, 0.08, 0.30, 0.42, this.mats.steelDark, false);
    }

    // Okunaklı sektör tabelaları
    this.sign(-0.75, 3.05, -3.84, 0, 'SEKTÖR-7  DEPO GÖZLEM', 'KARANTİNA BÖLGESİ — İZİNSİZ GİRİŞ YASAK', '#111b1b', '#ffba42', 2.4, 0.44);
    const entrance = this.sign(3.5, 2.82, -3.84, 0, 'DEPO GİRİŞİ', 'GÜÇ GEREKLİ', '#2a0d0b', '#ff5242', 1.45, 0.38);
    this.depotFace = entrance.children[0] as THREE.Mesh;
    this.poweredEntry = signTexture('DEPO GİRİŞİ', 'KİLİT AÇIK', { bg: '#082116', fg: '#64ff98', border: '#64ff98' });
    this.ownedTexs.push(this.poweredEntry);
    this.sign(4.84, 2.78, 1.0, -Math.PI / 2, 'BAKIM GEÇİDİ →', 'JENERATÖR ODASI', '#0f2726', '#72f0c0', 1.65, 0.4);
    this.sign(-4.84, 2.38, 1.35, Math.PI / 2, 'GÜVENLİK NOKTASI', 'BİRİM 03', '#141f20', '#d8e0e2', 1.55, 0.40);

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
    // Zemin & tavan (Kol A & Kol B — duvar merkezlerine sıfır, sıfır Y=0 çakışması)
    this.decor(10.0, -0.05, 1.0, 10.0, 0.1, 4.0, this.mats.floor, false, 0.25);
    this.decor(10.1, H + 0.05, 1.0, 10.0, 0.1, 4.2, this.mats.concrete, false, 0.25);
    this.decor(13, -0.05, -6.0, 4.0, 0.1, 10.0, this.mats.floor, false, 0.25);
    this.decor(13, H + 0.05, -6.0, 4.2, 0.1, 9.8, this.mats.concrete, false, 0.25);

    // Duvarlar (Concrete Wall 003!)
    this.solid(8.0, H / 2, -1.0, 6.2, H, T, this.mats.concreteBlock);  // Kol A kuzey
    this.solid(10.0, H / 2, 3.0, 10.4, H, T, this.mats.concreteBlock); // Kol A güney
    this.solid(15.0, H / 2, -4.0, T, H, 14.4, this.mats.concreteBlock); // Dış doğu
    this.solid(11.0, H / 2, -6.0, T, H, 10.2, this.mats.concreteBlock); // Kol B batı

    // Petrol yeşili alt şerit
    this.decor(10.0, 0.5, 2.85, 9.8, 1.0, 0.05, this.mats.steel);
    this.decor(14.85, 0.5, -4.0, 0.05, 1.0, 13.8, this.mats.steel);
    this.decor(11.15, 0.5, -6.0, 0.05, 1.0, 9.8, this.mats.steel);

    // Zemin yön çizgisi (köşede boşluksuz / taşmasız birleşim: X=13.2, Z=1.0)
    this.decor(9.18, 0.006, 1.0, 8.16, 0.01, 0.12, this.mats.lineYellow, false);
    this.decor(13.2, 0.006, -4.97, 0.12, 0.01, 12.06, this.mats.lineYellow, false);

    // Borular & duvar-tavan birleşimindeki kablo tavası (tavan lambalarının ortasını kapatmaz)
    // Kol A kuzey duvar boruları -> B-2 köşesinde 90° dirsekle batı duvar boyunca devam eder
    this.pipe(5.12, 2.7, -0.82, 11.18, 2.7, -0.82, 0.065);
    this.pipe(5.12, 2.5, -0.82, 11.18, 2.5, -0.82, 0.045, this.mats.paintRed);
    // Dirsekler (90° bağlantı)
    for (const [ey, er, em] of [[2.7, 0.072, this.mats.pipe], [2.5, 0.052, this.mats.paintRed]] as const) {
      const elb = new THREE.SphereGeometry(er, 10, 8);
      elb.translate(11.18, ey, -0.82);
      this.pushStaticGeo(elb, em, false);
    }
    // Kol B batı duvar boruları (dirsekten kuzey duvarına kesintisiz)
    this.pipe(11.18, 2.7, -0.82, 11.18, 2.7, -10.90, 0.065);
    this.pipe(11.18, 2.5, -0.82, 11.18, 2.5, -10.90, 0.045, this.mats.paintRed);
    // Kol B doğu duvar boruları (güney duvardan kuzey duvarına)
    this.pipe(14.82, 2.7, 2.88, 14.82, 2.7, -10.90, 0.07);
    this.pipe(14.82, 2.48, 2.88, 14.82, 2.48, -10.90, 0.05, this.mats.steelYellow);
    // Duvar kelepçeleri ve destekleri
    for (const cx of [6.8, 9.0, 10.7]) {
      this.decor(cx, 2.60, -0.86, 0.06, 0.34, 0.14, this.mats.steelDark, false);
    }
    for (const cz of [-2.6, -5.2, -7.8, -10.0]) {
      this.decor(11.15, 2.60, cz, 0.14, 0.34, 0.06, this.mats.steelDark, false);
    }
    for (const cz of [1.6, -1.6, -4.8, -8.0, -10.2]) {
      this.decor(14.85, 2.59, cz, 0.14, 0.36, 0.06, this.mats.steelDark, false);
    }
    // Kablo tavası batı duvar-tavan birleşimine taşındı (tavan armatürleri tamamen açık)
    this.decor(11.30, 3.04, -5.9, 0.24, 0.08, 9.8, this.mats.trayMetal);

    // Tabelalar
    this.sign(14.83, 2.06, 1.0, -Math.PI / 2, 'BAKIM KORİDORU B-2', 'JENERATÖR ODASI ↑', '#102424', '#ffb845', 1.8, 0.45);
    this.sign(13.0, 2.75, -10.82, 0, 'JENERATÖR ODASI', 'DİKKAT — YÜKSEK GERİLİM', '#2e1f06', '#ffd040', 2.0, 0.42);

    // Servis arabası batı duvara yaslandı (X=11.66 -> batı duvara ~8.5 cm boşluk, sarı çizgi tamamen açık)
    const cabMat = new THREE.MeshStandardMaterial({ color: 0x2f383c, roughness: 0.56, metalness: 0.34 });
    this.ownedMats.push(cabMat);
    this.solid(11.66, 0.42, -4.6, 0.90, 0.84, 1.02, cabMat, 'prop');
    this.decor(12.11, 0.78, -4.6, 0.03, 0.06, 1.02, this.mats.steel, false);
    this.decor(12.11, 0.42, -4.6, 0.025, 0.04, 0.98, this.mats.steel, false);
    this.decor(12.11, 0.08, -4.6, 0.03, 0.06, 1.02, this.mats.steel, false);
    const ammoBox = this.makePickupBox(new THREE.Vector3(11.86, 0.92, -4.34), 0xffcc44, 0x2e4526);
    const medBox = this.makePickupBox(new THREE.Vector3(11.86, 0.91, -4.86), 0xffffff, 0xb82222);
    this.interactables.push({
      id: 'ammo_corridor',
      label: '[E] Yedek Mühimmat Al (+24)',
      pos: new THREE.Vector3(11.88, 0.95, -4.34),
      radius: 2.3,
      used: false,
      enabled: true,
      mesh: ammoBox,
      onUse: () => {
        if (ammoBox.visible) ammoBox.visible = false;
        const it = this.interactables.find((i) => i.id === 'ammo_corridor');
        if (it?.mesh) it.mesh.visible = false;
        this.events.onAmmoPickup(24);
      },
    });
    this.interactables.push({
      id: 'medkit_corridor',
      label: '[E] İlk Yardım Kiti Al (+40)',
      pos: new THREE.Vector3(11.88, 0.95, -4.86),
      radius: 2.3,
      used: false,
      enabled: true,
      mesh: medBox,
      onUse: () => {
        const it = this.interactables.find((i) => i.id === 'medkit_corridor');
        if (this.events.onMedkitPickup(40)) {
          medBox.visible = false;
          if (it?.mesh) it.mesh.visible = false;
        } else {
          // Sağlık tamamsa tekrar alınabilir kalsın
          if (it) it.used = false;
        }
      },
    });

    // Bakım tezgâhı ve Microsoft CC0 Boom Box (armatürsüz ışık: noFixture=true)
    this.solid(14.42, 0.42, -6.2, 0.72, 0.84, 1.3, this.mats.steelDark, 'prop');
    this.decor(14.42, 0.855, -6.2, 0.76, 0.04, 1.34, this.mats.wood);
    this.boomboxLight = this.lamp(14.0, 1.35, -6.2, 0x52ffd0, 0, 4.2, false, false, true).light;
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

    // Tek parça endüstriyel Yedek Sigorta Panosu (lambri üstü, göğüs hizasında — açık kapaklı)
    const fpX = 11.14, fpY = 1.48, fpZ = -7.8;
    const fpBodyMat = new THREE.MeshStandardMaterial({ color: 0x2c363a, roughness: 0.54, metalness: 0.45 });
    const fpInteriorMat = new THREE.MeshStandardMaterial({ color: 0x161c1e, roughness: 0.72, metalness: 0.25 });
    this.fuseStatusLedMat = new THREE.MeshStandardMaterial({
      color: 0x224433,
      emissive: 0x38ffaa,
      emissiveIntensity: 2.2,
    });
    this.ownedMats.push(fpBodyMat, fpInteriorMat, this.fuseStatusLedMat);
    // Ana metal arka kasa + çerçeve dudakları + açık koruyucu kapak
    this.decor(fpX + 0.02, fpY, fpZ, 0.06, 0.86, 0.72, fpBodyMat, false);
    this.decor(fpX + 0.07, fpY - 0.10, fpZ, 0.04, 0.44, 0.54, fpInteriorMat, false);
    this.decor(fpX + 0.09, fpY + 0.41, fpZ, 0.12, 0.04, 0.72, fpBodyMat, false);
    this.decor(fpX + 0.09, fpY - 0.41, fpZ, 0.12, 0.04, 0.72, fpBodyMat, false);
    this.decor(fpX + 0.09, fpY, fpZ - 0.34, 0.12, 0.86, 0.04, fpBodyMat, false);
    this.decor(fpX + 0.09, fpY, fpZ + 0.34, 0.12, 0.86, 0.04, fpBodyMat, false);
    // Açık yan kapak
    const openLid = this.decor(fpX + 0.22, fpY - 0.08, fpZ + 0.36, 0.34, 0.54, 0.03, fpBodyMat, false, 0.5, true);
    openLid.rotation.y = -0.55;
    // Küçük durum LED'i (dolu: parlak camgöbeği/yeşil, alındı: sönük kehribar)
    const ledGeo = new THREE.BoxGeometry(0.03, 0.05, 0.05);
    this.ownedGeos.push(ledGeo);
    const led = new THREE.Mesh(ledGeo, this.fuseStatusLedMat);
    led.position.set(fpX + 0.11, fpY + 0.16, fpZ + 0.21);
    (this.zoneGroups.get(this.buildZone) ?? this.scene).add(led);
    // Pano üst başlık etiketi (kutuyla tek gövde)
    this.sign(fpX + 0.11, fpY + 0.30, fpZ, Math.PI / 2, 'YEDEK SİGORTA', 'DEVRE 2', '#1e1606', '#ffcc44', 0.62, 0.19);
    const fuseBox = this.makePickupBox(new THREE.Vector3(fpX + 0.16, fpY - 0.10, fpZ), 0x44e8ff, 0x1c2c34);
    this.spareFusePlaceholder = fuseBox;
    this.interactables.push({
      id: 'spare_fuse',
      label: '[E] Yedek Sigortayı Al (Devre-2)',
      pos: new THREE.Vector3(fpX + 0.18, fpY - 0.10, fpZ),
      radius: 2.3,
      used: false,
      enabled: true,
      mesh: fuseBox,
      onUse: () => {
        if (this.campaign.fusePicked) return;
        this.campaign.fusePicked = true;
        fuseBox.visible = false;
        if (this.spareFuseGlb) this.spareFuseGlb.visible = false;
        if (this.fuseStatusLedMat) {
          this.fuseStatusLedMat.emissive.setHex(0x663310);
          this.fuseStatusLedMat.emissiveIntensity = 0.55;
        }
        this.events.onCampaignNotice?.('Yedek sigorta alındı! Jeneratör panosuna takarak iki devreyi birden çalıştırabilirsin.', 3.8);
        this.updateGeneratorScreen();
        this.events.onCampaignChanged?.();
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
    this.decor(13, -0.05, -14.5, 8.2, 0.1, 7.0, this.mats.floor, false, 0.25);
    this.decor(13, H + 0.05, -14.5, 8.2, 0.1, 7.2, this.mats.concrete, false, 0.25);

    // Duvarlar
    this.solid(13.0, H / 2, -18.0, 8.4, H, T, this.mats.concreteBlock);
    this.solid(9.0, H / 2, -14.5, T, H, 7.4, this.mats.concreteBlock);
    this.solid(17.0, H / 2, -14.5, T, H, 7.4, this.mats.concreteBlock);
    // Güney duvar + açık geçit (X: 11.9..14.1, yükseklik 2.45)
    this.solid(10.45, H / 2, -11.0, 2.9, H, T, this.mats.concreteBlock);
    this.solid(15.55, H / 2, -11.0, 2.9, H, T, this.mats.concreteBlock);
    this.solid(13.0, 3.125, -11.0, 2.2, 1.35, T, this.mats.concreteBlock);
    // Geçit çelik çerçeve & tehlike şeridi (dikmeler üst kirişin altında biter — sıfır Z-fighting)
    this.decor(11.9, 1.215, -11.0, 0.12, 2.43, 0.32, this.mats.hazard);
    this.decor(14.1, 1.215, -11.0, 0.12, 2.43, 0.32, this.mats.hazard);
    this.decor(13.0, 2.50, -11.0, 2.34, 0.14, 0.34, this.mats.steelDark);

    // Büyük dizel jeneratör gövdesi (arka duvara ~25.5 cm boşlukla: gz = -16.52; ön 3 ünite: pz = -14.77)
    const gx = 13.0, gz = -16.52;
    const pz = -14.77;
    this.world.add([gx - 1.7, 0, gz - 1.1], [gx + 1.7, 0.36, gz + 1.1], 'prop');
    this.world.add([gx - 1.4, 0.35, gz - 0.75], [gx + 1.4, 1.95, gz + 0.75], 'prop');
    this.world.add([13.0 - 0.425, 0, pz - 0.225], [13.0 + 0.425, 1.36, pz + 0.225], 'prop');
    this.world.add([11.2 - 0.275, 0, pz - 0.2], [11.2 + 0.275, 1.3, pz + 0.2], 'prop');
    this.world.add([14.8 - 0.275, 0, pz - 0.2], [14.8 + 0.275, 1.3, pz + 0.2], 'prop');
    // Variller batı yan duvar köşesine taşındı
    this.world.add([9.65 - 0.3, 0, -16.65 - 0.3], [9.65 + 0.3, 0.92, -16.65 + 0.3], 'prop');
    this.world.add([9.65 - 0.3, 0, -15.85 - 0.3], [9.65 + 0.3, 0.92, -15.85 + 0.3], 'prop');

    const ph = new THREE.Group();
    const addPhBox = (cx: number, cy: number, cz: number, w: number, h: number, d: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(boxGeo(w, h, d, 0.5), mat);
      m.position.set(cx, cy, cz);
      m.castShadow = true;
      m.receiveShadow = true;
      ph.add(m);
    };
    addPhBox(gx, 0.18, gz, 3.4, 0.36, 2.2, this.mats.hazard);
    addPhBox(gx, 1.15, gz, 2.8, 1.6, 1.5, this.mats.steelYellow);
    addPhBox(gx - 0.8, 1.2, gz + 0.78, 0.9, 1.0, 0.12, this.mats.steelDark);
    addPhBox(gx + 0.7, 1.2, gz + 0.78, 0.9, 1.0, 0.12, this.mats.steelDark);
    addPhBox(13.0, 0.68, pz, 0.85, 1.36, 0.45, this.mats.steelDark);
    addPhBox(11.2, 0.65, pz, 0.55, 1.3, 0.4, this.mats.steelDark);
    addPhBox(14.8, 0.65, pz, 0.55, 1.3, 0.4, this.mats.steelDark);

    // Egzoz boruları (yedek)
    for (const px of [gx - 0.6, gx + 0.6]) {
      const pm = new THREE.Mesh(cylGeo(0.12, 0.12, H - 1.9, 10, 0.8), this.mats.pipe);
      pm.position.set(px, 1.9 + (H - 1.9) / 2, gz - 0.2);
      ph.add(pm);
    }

    // Uyarı tepe lambası (yedek)
    this.genBeaconMat = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff2210, emissiveIntensity: 2.2 });
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.22, 12), this.genBeaconMat);
    beacon.position.set(gx, 2.06, gz + 0.2);
    ph.add(beacon);

    // Şalter kolu (yedek)
    this.leverPivot = new THREE.Group();
    this.leverPivot.position.set(13.0, 0.72, pz + 0.25);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.06), this.mats.steel);
    arm.position.y = 0.16;
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.24, 10), this.mats.paintRed);
    handle.rotation.z = Math.PI / 2;
    handle.position.y = 0.32;
    this.leverPivot.add(arm, handle);
    this.leverPivot.rotation.x = 0.65;
    ph.add(this.leverPivot);

    // Yedek variller (batı yan duvar köşesi)
    for (const [dx, dz, dm] of [[9.65, -16.65, this.mats.paintRed], [9.65, -15.85, this.mats.steel]] as const) {
      const d = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.92, 14), dm);
      d.position.set(dx, 0.46, dz);
      d.castShadow = true;
      d.receiveShadow = true;
      ph.add(d);
    }
    this.genPlaceholderGroup = ph;
    (this.zoneGroups.get(this.buildZone) ?? this.scene).add(ph);

    // Canlı, uzaktan okunabilir Türkçe şalter ekranı
    this.genScreen = new ScreenCanvas(512, 256);
    this.updateGeneratorScreen();
    const gScr = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.34), new THREE.MeshBasicMaterial({ map: this.genScreen.texture }));
    gScr.position.set(13.0, 0.99, pz + 0.26);
    (this.zoneGroups.get(this.buildZone) ?? this.scene).add(gScr);
    this.genScreenMesh = gScr;

    this.interactables.push({
      id: 'generator',
      label: '[E] Jeneratörü Çalıştır (Kapı Devresi / Tam Güç)',
      pos: new THREE.Vector3(13.0, 1.05, pz + 0.25),
      radius: 2.6,
      used: false,
      enabled: true,
      onUse: () => this.activateGenerator(this.campaign.fusePicked || this.campaign.fuseInstalled ? 'both' : 'doors'),
    });

    // İki ayrı okunaklı devre etiketi (soldaki aydınlatma, sağdaki kapı devresi & sigorta) + pano bağlantı ayakları
    this.genCircuitSignMesh = this.sign(11.2, 1.62, pz + 0.14, 0, 'AYDINLATMA DEVRESİ', 'DEPO IŞIKLARI', '#0d1c20', '#68e8ff', 1.18, 0.34);
    this.sign(14.8, 1.62, pz + 0.14, 0, 'KAPI & SİGORTA', 'GÜVENLİK KAPISI', '#1f1608', '#ffcc44', 1.18, 0.34);
    for (const px of [10.9, 11.5, 14.5, 15.1]) {
      this.decor(px, 1.38, pz + 0.14, 0.04, 0.20, 0.04, this.mats.steelDark, false);
    }
    this.interactables.push({
      id: 'gen_circuit_lights',
      label: '[E] Aydınlatma Devresini Aç (Aydınlık Yol)',
      pos: new THREE.Vector3(11.2, 1.05, pz + 0.22),
      radius: 2.4,
      used: false,
      enabled: true,
      onUse: () => {
        if (this.campaign.circuitMode === 'both') return;
        this.campaign.circuitMode = this.campaign.fuseInstalled ? 'both' : 'lights';
        this.seqTimer = 0.15;
        this.seqIndex = 0;
        this.setBoomBoxLit(true);
        for (const wl of this.warehouseLamps) {
          wl.on = true;
          wl.light.intensity = wl.targetIntensity;
          wl.fixtureMat.emissiveIntensity = 2.6;
        }
        this.updateGeneratorScreen();
        this.events.onCampaignNotice?.(
          this.campaign.fusePicked
            ? 'Aydınlatma devresi aktif! Sigortayı takarak güvenlik kapısını da açabilirsin.'
            : 'Aydınlatma devresi aktif! İkinci devre için bakım koridorundan yedek sigortayı al.',
          4.0,
        );
        this.events.onCampaignChanged?.();
      },
    });
    this.interactables.push({
      id: 'install_fuse',
      label: '[E] Yedek Sigortayı Tak (Çift Devre)',
      pos: new THREE.Vector3(14.8, 1.05, pz + 0.22),
      radius: 2.4,
      used: false,
      enabled: true,
      onUse: () => {
        if (this.campaign.fuseInstalled) return;
        if (!this.campaign.fusePicked) {
          const it = this.interactables.find((i) => i.id === 'install_fuse');
          if (it) it.used = false;
          this.events.onCampaignNotice?.('Sigorta eksik! Bakım koridorundaki Yedek Sigorta Panosunu kontrol et.', 3.2);
          return;
        }
        this.campaign.fuseInstalled = true;
        this.activateGenerator('both');
      },
    });

    // Koyu renkli yan ekipmanlar oda girişinin sağ ve sol önüne taşındı (kapı ve sarı hat tamamen boş)
    this.addCrate(10.35, -11.75, 1.1, 1.0, 1.0, this.mats.crateOlive);
    this.addCrate(15.65, -11.75, 1.1, 1.0, 1.0, this.mats.steelDark);
    this.lamp(13.0, H - 0.04, -13.2, 0xffaa38, 4.6, 12, false, false);
    const alarm = this.lamp(13.0, H - 0.04, -15.55, 0xff2818, 2.8, 10, false, false);
    this.alarmLights.push(alarm.light);
    if (isGeneratorPropsLoaded()) this.attachGeneratorProps();
  }

  private updateGeneratorScreen(): void {
    if (!this.genScreen) return;
    if (this.powerOn) {
      this.genScreen.draw(
        [
          'GÜÇ: %100  (AÇIK)',
          this.campaign.circuitMode === 'both' ? 'DEVRE: ÇİFT AKTİF' : 'DEVRE: KAPI AKTİF',
          'KAPI: KİLİT AÇIK',
        ],
        '#5aff9a',
        '#02150a',
        'JENERATÖR AKTİF',
        true,
      );
      return;
    }
    const line2 =
      this.campaign.circuitMode === 'lights'
        ? 'DEVRE: AYDINLATMA'
        : this.campaign.fusePicked
          ? 'SİGORTA: HAZIR'
          : 'SİGORTA: EKSİK';
    this.genScreen.draw(
      ['GÜÇ: %0  (KAPALI)', line2, '[E] ÇALIŞTIR'],
      '#ffbb44',
      '#150800',
      'JENERATÖR KONTROL',
      true,
    );
  }

  private enableDepotEntry(): void {
    this.securityDoor.setLocked(false);
    const mat = this.depotFace.material as THREE.MeshStandardMaterial;
    mat.map = mat.emissiveMap = this.poweredEntry;
    mat.emissive.setHex(0x64ff98);
  }

  private activateGenerator(mode: 'doors' | 'both' = 'both'): void {
    const firstActivation = !this.powerOn;
    this.powerOn = true;
    this.campaign.powerOn = true;
    this.campaign.circuitMode = mode === 'both' || this.campaign.fuseInstalled || this.campaign.circuitMode === 'lights' ? 'both' : 'doors';
    if (this.campaign.circuitMode === 'both') {
      this.seqTimer = 0.25;
      this.seqIndex = 0;
    }
    if (firstActivation) this.wakeTimer = 0.9;
    this.leverPivot.rotation.x = -0.55;
    this.genLeverTarget = 1;
    this.genBeaconMat.emissive.setHex(0x22ee66);
    for (const bm of this.genGlbBeaconMats) {
      bm.color.setHex(0x18aa48);
      bm.emissive.setHex(0x22ee66);
      bm.emissiveIntensity = 1.35;
    }
    this.updateGeneratorScreen();
    if (this.campaign.fusePicked && this.spareFuseGlb) this.spareFuseGlb.visible = false;
    this.updateGeneratorScreen();
    this.renderTerminalScreen();
    this.setBoomBoxLit(true);
    this.enableDepotEntry();
    if (firstActivation) this.events.onPowerOn();
    else this.events.onCampaignNotice?.('Çift devre aktif! Depo aydınlatması ve güvenlik kapıları tam güçte.', 3.4);
    this.events.onCampaignChanged?.();
  }

  // ---------- 4. Genişletilmiş Depo (İki Rota: Ana Yükleme Koridoru & Dar Servis Yolu) ----------
  private addShelfRack(x: number, z: number, lenZ: number, tipped = false): void {
    if (!this.rackBodyMat) {
      this.rackBodyMat = new THREE.MeshStandardMaterial({
        color: 0x2b3438,
        roughness: 0.56,
        metalness: 0.38,
        envMap: this.mats.steel.envMap ?? null,
        envMapIntensity: 0.55,
      });
      this.ownedMats.push(this.rackBodyMat);
    }
    const trimMat = this.mats.steel;
    if (tipped) {
      // Devrilmiş raf / ağır taşıma kasası: kasa gövdesine ortalanmış düz üst tehlike plakası + 4 kenarda eşit çerçeve payı
      const W = 1.36, BH = 1.00;
      this.solid(x, BH / 2, z, W, BH, lenZ, this.rackBodyMat, 'prop');
      const rimH = 0.05, rimW = 0.06;
      const rimY = BH + rimH / 2;
      // 4 yan çerçeve dudağı (eşit kenar payı)
      this.decor(x, rimY, z - lenZ / 2 + rimW / 2, W, rimH, rimW, trimMat, false);
      this.decor(x, rimY, z + lenZ / 2 - rimW / 2, W, rimH, rimW, trimMat, false);
      this.decor(x - W / 2 + rimW / 2, rimY, z, rimW, rimH, lenZ - rimW * 2, trimMat, false);
      this.decor(x + W / 2 - rimW / 2, rimY, z, rimW, rimH, lenZ - rimW * 2, trimMat, false);
      // Yalnızca üst yüzde görünen tehlike deseni (yan yüzlere taşmaz/bozulmaz)
      const topW = W - rimW * 2, topD = lenZ - rimW * 2;
      const topGeo = new THREE.PlaneGeometry(topW, topD);
      const uv = topGeo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * topW * 0.65, uv.getY(i) * topD * 0.65);
      this.ownedGeos.push(topGeo);
      const topPlate = new THREE.Mesh(topGeo, this.mats.hazard);
      topPlate.rotation.x = -Math.PI / 2;
      topPlate.position.set(x, BH + 0.014, z);
      topPlate.receiveShadow = true;
      (this.zoneGroups.get(this.buildZone) ?? this.scene).add(topPlate);
      // Köşe tamponları ve 4 kaldırma kulağı
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          this.decor(x + sx * (W / 2 - 0.03), BH / 2, z + sz * (lenZ / 2 - 0.03), 0.09, BH + 0.01, 0.09, this.mats.steelDark, false);
          this.decor(x + sx * (W / 2 - 0.09), BH + rimH + 0.025, z + sz * (lenZ / 2 - 0.09), 0.07, 0.05, 0.07, this.mats.steelYellow, false);
        }
      }
      return;
    }
    const H = 3.2, W = 1.05;
    this.solid(x, H / 2, z, W, H, lenZ, this.rackBodyMat, 'wall', true, 0.5);
    // Okunaklı raf kat çıtaları ve dikmeler
    for (const ry of [0.9, 1.8, 2.7]) {
      this.decor(x, ry, z, W + 0.08, 0.07, lenZ + 0.04, trimMat);
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.decor(x + sx * (W / 2), H / 2, z + sz * (lenZ / 2 - 0.04), 0.06, H, 0.06, trimMat, false);
      }
    }
  }

  private addPickup(
    id: string,
    label: string,
    x: number,
    y: number,
    z: number,
    accentHex: number,
    bodyHex: number,
    onCollect: () => boolean | void,
  ): void {
    const pos = new THREE.Vector3(x, y, z);
    const mesh = this.makePickupBox(pos, accentHex, bodyHex);
    this.interactables.push({
      id,
      label,
      pos,
      radius: 2.1,
      used: false,
      enabled: true,
      mesh,
      onUse: () => {
        const res = onCollect();
        const it = this.interactables.find((i) => i.id === id);
        if (res === false) {
          if (it) it.used = false;
          return;
        }
        mesh.visible = false;
        if (it?.mesh) it.mesh.visible = false;
      },
    });
  }

  private updateFreightScreen(stage: 'jammed' | 'lifting' | 'moving' | 'open'): void {
    if (!this.freightScreen || this.freightLastStage === stage) return;
    this.freightLastStage = stage;
    const statusMap = {
      jammed: { line: 'YÜK SIKIŞTI', color: '#ffbb44', bg: '#181006', boxX: 0.5 },
      lifting: { line: 'KALDIRILIYOR', color: '#ffcf55', bg: '#191206', boxX: 0.5 },
      moving: { line: 'HAT-B’YE TAŞINIYOR', color: '#68e8ff', bg: '#08161a', boxX: 0.34 },
      open: { line: 'GEÇİŞ AÇIK', color: '#5aff9a', bg: '#051a0f', boxX: 0.2 },
    } as const;
    const st = statusMap[stage];
    this.freightScreen.draw(
      [
        `DURUM: ${st.line}`,
        'HAT-B  ←───  HAT-A',
        stage === 'open' ? 'KAPI: KİLİT AÇIK' : '[E] HAT-B’YE YÖNLENDİR',
      ],
      st.color,
      st.bg,
      'VİNÇ KONTROL · HAT-A/B',
      true,
    );
  }

  private updateResearchDoorIndicator(unlocked: boolean): void {
    if (!this.resStatusMat || !this.resStatusTexs) return;
    const tex = unlocked ? this.resStatusTexs.unlocked : this.resStatusTexs.locked;
    this.resStatusMat.map = tex;
    this.resStatusMat.emissiveMap = tex;
    this.resStatusMat.emissive.setHex(unlocked ? 0x35ff88 : 0xff3b2a);
    this.resStatusMat.needsUpdate = true;
    if (this.exitBeaconMat) this.exitBeaconMat.emissive.setHex(unlocked ? 0x35ff88 : 0xff3b2a);
    if (this.exitSignMat) this.exitSignMat.emissive.setHex(unlocked ? 0x38d898 : 0x2b9e88);
  }

  private setFreightCratePose(x: number, centerY: number): void {
    const z = -24.7;
    if (this.freightGroup) {
      this.freightGroup.position.set(x, centerY, z);
    }
    if (this.freightTrolley) {
      this.freightTrolley.position.set(x, 3.88, z);
    }
    // 4 çelik halat arabadan kasayı kavrayan çerçeveye dinamik olarak gergin uzanır
    const spreaderTopY = centerY + 0.90;
    const trolleyAnchorY = 3.82;
    const cableLen = Math.max(0.2, trolleyAnchorY - spreaderTopY);
    const cableMidY = (trolleyAnchorY + spreaderTopY) / 2;
    const offs: [number, number][] = [[-0.58, -0.34], [0.58, -0.34], [-0.58, 0.34], [0.58, 0.34]];
    for (let i = 0; i < this.freightCables.length; i++) {
      const c = this.freightCables[i];
      const [ox, oz] = offs[i];
      c.scale.set(1, cableLen, 1);
      c.position.set(x + ox, cableMidY, z + oz);
    }
    if (this.freightCollider) {
      this.freightCollider.minX = x - 0.75;
      this.freightCollider.maxX = x + 0.75;
      this.freightCollider.minY = centerY - 0.85;
      this.freightCollider.maxY = centerY + 0.85;
      this.freightCollider.minZ = z - 0.475;
      this.freightCollider.maxZ = z + 0.475;
      this.freightCollider.enabled = true;
    }
  }

  private buildWarehouse(): void {
    const H = 4.4, T = 0.25;
    // Zemin ve tavan duvar iç sınırlarına tam oturur (sıfır Y=0 / Y=4.4 çakışması)
    this.decor(0, -0.05, -15.0, 12.0, 0.1, 22.0, this.mats.floor, false, 0.25);
    this.decor(0, H + 0.05, -15.0, 12.0, 0.1, 22.0, this.mats.concrete, false, 0.25);

    // Dış duvarlar: köşe ve komşu oda çakışmaları temizlendi
    this.solid(6.0, H / 2, -15.0, T, H, 21.75, this.mats.concreteBlock);       // Doğu (Z: -25.875..-4.125)
    this.solid(-6.0, H / 2, -8.0625, T, H, 7.875, this.mats.concreteBlock);    // Batı güney (Z: -12.0..-4.125)
    this.solid(-6.0, H / 2, -20.9375, T, H, 9.875, this.mats.concreteBlock);   // Batı kuzey (Z: -25.875..-16.0)
    // Batı duvarı iç gözlem camı (Z: -16..-12 — bakım katından içeriye bakılır)
    this.solid(-6.0, 0.55, -14.0, T, 1.1, 4.0, this.mats.steel);
    this.solid(-6.0, 3.55, -14.0, T, 1.7, 4.0, this.mats.concreteBlock);
    const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 1.6), this.mats.glass);
    sideGlass.rotation.y = Math.PI / 2;
    sideGlass.position.set(-6.0, 1.9, -14.0);
    this.scene.add(sideGlass);
    this.world.add([-6.08, 1.1, -16.0], [-5.92, 2.7, -12.0], 'glass');

    // Güney bölme (Z = -4.0): Checkpoint (-5..+5, Y: 0..3.4) ile sıfır çakışmalı uzantılar ve üst kiriş
    this.solid(-5.5, 1.7, -4.0, 1.0, 3.4, T, this.mats.concreteBlock);         // X: -6.0..-5.0, Y: 0..3.4
    this.solid(5.5, 1.7, -4.0, 1.0, 3.4, T, this.mats.concreteBlock);          // X: +5.0..+6.0, Y: 0..3.4
    this.solid(0, 3.9, -4.0, 12.0, 1.0, T, this.mats.concreteBlock);           // X: -6.0..+6.0, Y: 3.4..4.4

    // Kuzey duvar (Z = -26.0): X=±1 ve Y=2.4 sınırlarında sıfır çakışma
    this.solid(-3.5, H / 2, -26.0, 5.0, H, T, this.mats.concreteBlock);        // X: -6.0..-1.0
    this.solid(3.5, H / 2, -26.0, 5.0, H, T, this.mats.concreteBlock);         // X: +1.0..+6.0
    this.solid(0, 3.4, -26.0, 2.0, 2.0, T, this.mats.concreteBlock);           // X: -1.0..+1.0, Y: 2.4..4.4

    const resCol = this.world.add([-1.0, 0, -26.08], [1.0, 2.4, -25.92], 'door');
    const resDoor = new Door({ cx: 0, cz: -26.0, width: 2.0, height: 2.4, normal: 'z', auto: true, locked: true, hideLamp: true, powered: true }, resCol, this.mats.steel, this.mats.steelDark, this.mats.hazard);
    resDoor.onMove = (open) => this.events.onDoorMove(new THREE.Vector3(0, 1.2, -26.0), open);
    this.scene.add(resDoor.group);
    this.doors.push(resDoor);
    (this as { researchDoor: Door }).researchDoor = resDoor;

    // ---------- Raylı Tavan Vinci ve Hareketli Yük (Hat-A: X=0 -> Hat-B: X=-3.25) ----------
    const whGrp = this.zoneGroups.get(this.buildZone) ?? this.scene;
    // Duvara ankrajlı doğu-batı I-profil ray + tavan askıları
    this.decor(0, 4.02, -24.7, 11.76, 0.16, 0.20, this.mats.steelDark, false);
    this.decor(0, 4.10, -24.7, 11.76, 0.04, 0.30, this.mats.steel, false);
    this.decor(0, 3.94, -24.7, 11.76, 0.04, 0.30, this.mats.steel, false);
    for (const ax of [-5.86, 5.86]) {
      this.decor(ax, 3.92, -24.7, 0.16, 0.42, 0.40, this.mats.steelDark, false);
    }
    for (const hx of [-4.0, -1.6, 1.6, 4.0]) {
      this.decor(hx, 4.26, -24.7, 0.08, 0.32, 0.12, this.mats.steelDark, false);
    }

    // Motorlu araba ve tambur
    const trolley = new THREE.Group();
    const trBody = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.20, 0.48), this.mats.steelYellow);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.56, 14), this.mats.steelDark);
    drum.rotation.z = Math.PI / 2;
    drum.position.y = -0.09;
    this.ownedGeos.push(trBody.geometry, drum.geometry);
    trolley.add(trBody, drum);
    trolley.position.set(0, 3.88, -24.7);
    whGrp.add(trolley);
    this.freightTrolley = trolley;

    // 4 dinamik çelik halat (her karede gergin boya güncellenir)
    const cableGeo = new THREE.CylinderGeometry(0.016, 0.016, 1.0, 8);
    this.ownedGeos.push(cableGeo);
    this.freightCables = [];
    for (let i = 0; i < 4; i++) {
      const cMesh = new THREE.Mesh(cableGeo, this.mats.cable);
      whGrp.add(cMesh);
      this.freightCables.push(cMesh);
    }

    // Kasa + kavrayıcı bağlantı çerçevesi (tek grup — birlikte hareket eder)
    const fGrp = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x3b4830, roughness: 0.62, metalness: 0.28 });
    this.ownedMats.push(bodyMat);
    const crateGeo = boxGeo(1.5, 1.7, 0.95, 0.55);
    const frameTopGeo = new THREE.BoxGeometry(1.56, 0.09, 1.01);
    const liftBarGeo = new THREE.BoxGeometry(1.26, 0.06, 0.76);
    const cornerGeo = new THREE.BoxGeometry(0.08, 1.74, 0.08);
    this.ownedGeos.push(crateGeo, frameTopGeo, liftBarGeo, cornerGeo);
    const crateBody = new THREE.Mesh(crateGeo, bodyMat);
    crateBody.castShadow = true;
    crateBody.receiveShadow = true;
    const frameTop = new THREE.Mesh(frameTopGeo, this.mats.steelDark);
    frameTop.position.y = 0.86;
    const liftBar = new THREE.Mesh(liftBarGeo, this.mats.steelYellow);
    liftBar.position.y = 0.90;
    fGrp.add(crateBody, frameTop, liftBar);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cm = new THREE.Mesh(cornerGeo, this.mats.steelDark);
        cm.position.set(sx * 0.73, 0, sz * 0.455);
        fGrp.add(cm);
      }
    }
    whGrp.add(fGrp);
    this.freightGroup = fGrp;
    this.freightCollider = this.world.add([-0.75, 0, -25.175], [0.75, 1.7, -24.225], 'prop');
    this.setFreightCratePose(0, 0.85);

    // Hat-B zemin güvenlik çerçevesi (sol taraf: X=-3.25, Z=-24.7)
    this.decor(-3.25, 0.003, -25.35, 1.85, 0.004, 0.10, this.mats.lineYellow, false);
    this.decor(-3.25, 0.003, -24.05, 1.85, 0.004, 0.10, this.mats.lineYellow, false);
    this.decor(-4.15, 0.003, -24.7, 0.10, 0.004, 1.38, this.mats.lineYellow, false);
    this.decor(-2.35, 0.003, -24.7, 0.10, 0.004, 1.38, this.mats.lineYellow, false);

    // Birleşik Yük Yönlendirme Konsolu (zemine ankrajlı tek gövde + kablo kanalı + Hat-A/B canlı ekranı)
    const cx = 4.8, cz = -23.5;
    this.solid(cx, 0.575, cz, 1.24, 1.15, 0.54, this.mats.steelDark, 'prop');
    this.decor(cx, 0.05, cz, 1.34, 0.10, 0.64, this.mats.steel, false);              // ankraj kaidesi
    this.decor(cx, 1.28, cz - 0.16, 1.28, 0.28, 0.14, this.mats.steel, false);      // entegre başlık yuvası
    this.decor(cx + 0.52, 0.62, cz - 0.22, 0.06, 1.24, 0.06, this.mats.pipe, false); // kablo kanalı
    // Korumalı kumanda düğmesi ve başlık etiketi
    this.freightLampMat = new THREE.MeshStandardMaterial({ color: 0x220806, emissive: 0xff4422, emissiveIntensity: 1.6 });
    this.ownedMats.push(this.freightLampMat);
    const frLampGeo = new THREE.BoxGeometry(0.18, 0.09, 0.06);
    this.ownedGeos.push(frLampGeo);
    const frLamp = new THREE.Mesh(frLampGeo, this.freightLampMat);
    frLamp.position.set(cx + 0.44, 1.28, cz - 0.08);
    whGrp.add(frLamp);
    this.freightScreen = new ScreenCanvas(512, 256);
    this.ownedTexs.push(this.freightScreen.texture);
    this.freightLastStage = '';
    this.updateFreightScreen('jammed');
    const frScrGeo = new THREE.PlaneGeometry(0.86, 0.42);
    const frScrMat = new THREE.MeshBasicMaterial({ map: this.freightScreen.texture });
    this.ownedGeos.push(frScrGeo);
    this.ownedMats.push(frScrMat);
    const frScr = new THREE.Mesh(frScrGeo, frScrMat);
    frScr.position.set(cx - 0.08, 0.88, cz + 0.275);
    whGrp.add(frScr);
    this.sign(cx, 1.54, cz - 0.14, 0, 'YÜK YÖNLENDİRME PANELİ', 'HAT-A → HAT-B VİNÇ KONTROL', '#1e1408', '#ffbb44', 1.32, 0.30);

    this.interactables.push({
      id: 'freight_panel',
      label: '[E] Sıkışan Yükü Diğer Hatta Yönlendir',
      pos: new THREE.Vector3(cx, 1.0, cz + 0.25),
      radius: 2.5,
      used: false,
      enabled: true,
      onUse: () => {
        if (this.campaign.freightRerouted || this.freightAnimActive) return;
        this.freightAnimActive = true;
        this.freightAnimT = 0;
        if (this.freightLampMat) this.freightLampMat.emissive.setHex(0xffaa22);
        this.updateFreightScreen('lifting');
        this.events.onCampaignNotice?.('Vinç çalıştırıldı! Yük Hat-B’ye taşınıyor...', 3.2);
      },
    });

    // Araştırma Kanadı tabelası (mat yüzey — fenerde yazılar silinmez) + TEK birleşik KİLİTLİ/AÇIK göstergesi
    const resTex = signTexture('ARAŞTIRMA KANADI', 'SEKTÖR-7 LABORATUVAR →', { bg: '#0c1b1d', fg: '#68e8c8', border: '#68e8c8' });
    this.ownedTexs.push(resTex);
    this.exitSignMat = new THREE.MeshStandardMaterial({
      map: resTex, emissive: 0x2b9e88, emissiveMap: resTex, emissiveIntensity: 0.38, roughness: 0.72, metalness: 0.05,
    });
    const resSign = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.62), this.exitSignMat);
    resSign.position.set(0, 3.16, -25.84);
    whGrp.add(resSign);

    const statusLockedTex = signTexture('KİLİTLİ', 'YÜK ENGELİ', { bg: '#260b0a', fg: '#ff5c4a', border: '#ff5c4a' }, 256, 96);
    const statusOpenTex = signTexture('AÇIK', 'GEÇİŞ SERBEST', { bg: '#0a2415', fg: '#4dff94', border: '#4dff94' }, 256, 96);
    this.ownedTexs.push(statusLockedTex, statusOpenTex);
    this.resStatusTexs = { locked: statusLockedTex, unlocked: statusOpenTex };
    this.resStatusMat = new THREE.MeshStandardMaterial({
      map: statusLockedTex, emissive: 0xff3b2a, emissiveMap: statusLockedTex, emissiveIntensity: 0.62, roughness: 0.52, metalness: 0.08,
    });
    this.exitBeaconMat = new THREE.MeshStandardMaterial({ color: 0x220806, emissive: 0xff3b2a, emissiveIntensity: 1.0 });
    this.ownedMats.push(this.resStatusMat, this.exitBeaconMat);
    this.decor(0, 2.66, -25.83, 0.92, 0.28, 0.08, this.mats.steelDark, false);
    const resStatusFace = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.22), this.resStatusMat);
    resStatusFace.position.set(0, 2.66, -25.785);
    whGrp.add(resStatusFace);
    this.updateResearchDoorIndicator(false);

    // Çatı kirişleri
    for (const z of [-6.5, -10.5, -14.5, -18.5, -22.5]) {
      this.decor(0, H - 0.25, z, 11.75, 0.35, 0.28, this.mats.steelDark);
    }

    // Birleşik zemin yönlendirme hatları (sarı: yük/tehlike -> konsol & Hat-B; beyaz: yaya yolu -> kapı eşiği)
    this.decor(3.2, 0.003, -14.1, 0.14, 0.004, 20.2, this.mats.lineYellow, false);
    this.decor(3.98, 0.003, -24.2, 1.70, 0.004, 0.12, this.mats.lineYellow, false);
    this.decor(1.6, 0.003, -24.2, 3.2, 0.004, 0.12, this.mats.lineYellow, false);
    this.decor(-3.4, 0.003, -13.2, 0.11, 0.004, 18.4, this.mats.lineWhite, false);
    this.decor(-1.7, 0.003, -22.4, 3.51, 0.004, 0.11, this.mats.lineWhite, false);
    this.decor(0.0, 0.003, -24.15, 0.11, 0.004, 3.5, this.mats.lineWhite, false);

    // Rota ayrım tabelaları (tavan askı çubuklarıyla asılı; "DAR SERVİS YOLU" cam bölme içinde ortalı)
    this.sign(3.2, 2.9, -9.2, 0, 'ANA YÜKLEME HATTI', 'AĞIR TEHDİT · GENİŞ YOL', '#18130a', '#ffbb44', 1.9, 0.44);
    for (const rx of [2.45, 3.95]) this.decor(rx, 3.76, -9.2, 0.04, 1.32, 0.04, this.mats.steelDark, false);
    this.sign(-2.58, 2.9, -9.2, 0, 'DAR SERVİS YOLU', 'HIZLI TEHDİT · SİPERLİ', '#0e171b', '#7ad8ff', 1.9, 0.44);
    for (const rx of [-3.33, -1.83]) this.decor(rx, 3.76, -9.2, 0.04, 1.32, 0.04, this.mats.steelDark, false);

    // Orta ayırıcı yüksek raflar ve devrilmiş raf boşluğu (aradan karşı rota görülür)
    this.addShelfRack(-0.5, -11.6, 3.6, false);
    this.addShelfRack(-0.5, -15.8, 2.8, true);  // devrilmiş raf: üstünden karşı şerit görünür!
    this.addShelfRack(-0.5, -20.4, 3.8, false);

    // Kenar kasalar ve variller (kaçış koridorları açık bırakıldı)
    this.addCrate(5.0, -11.2, 1.1, 1.2, 1.2, this.mats.wood);
    this.addDrum(4.8, -19.2, this.mats.paintRed);
    this.addCrate(-5.0, -9.6, 1.1, 1.1, 1.1, this.mats.crateOlive);
    this.addCrate(-5.0, -22.2, 1.2, 1.2, 1.2, this.mats.wood);

    // Keşif 1: Pompalı Tüfek yan kasada görünür dünya modeli (sarı yürüyüş çizgisi açık!)
    this.addCrate(4.85, -14.2, 0.96, 0.82, 1.40, this.mats.wood);
    this.addPickup('weapon_shotgun', '[E] Pompalı Tüfek Al', 4.85, 0.90, -14.2, 0xffaa28, 0x3b2814, () => {
      this.events.onWeaponPickup?.('shotgun');
    });
    this.addPickup('wh_armor', '[E] Zırh Yeleği (+25 Zırh)', -4.1, 0.2, -17.5, 0x4cb8ff, 0x162d3d, () =>
      this.events.onArmorPickup ? this.events.onArmorPickup(25) : true,
    );
    this.addPickup('wh_ammo', '[E] Mühimmat Paketi', -3.8, 0.08, -23.0, 0x88cc44, 0x263820, () => {
      this.events.onAmmoPickup(12);
    });

    // Sırayla yanan soğuk depo tavan lambaları
    const lampPositions: [number, number, number][] = [
      [0.0, -7.2, 0xd4eaf6],
      [3.2, -12.5, 0xd4eaf6],
      [-3.4, -15.5, 0xcbe4f2],
      [3.0, -20.5, 0xd4eaf6],
      [0.0, -24.2, 0xe2f2ff],
    ];
    for (const [lx, lz, col] of lampPositions) {
      const { light, mat } = this.lamp(lx, H - 0.1, lz, col, 0, 17, false, false);
      this.warehouseLamps.push({ light, fixtureMat: mat, targetIntensity: 9.0, on: false, pos: new THREE.Vector3(lx, H - 0.1, lz) });
    }
    this.lamp(-0.6, H - 0.1, -7.15, 0xff5a33, 2.0, 10, true, false);
  }

  // ---------- 5. Araştırma Kanadı (Kirli Beyaz Laboratuvar + Gözlem Camları + Karantina Kaydı + Çığlıkçı) ----------
  private buildResearchWing(): void {
    const H = 3.8, T = 0.25;
    // Zemin & tavan (X: -6..10, Z: -42..-26)
    this.decor(2.0, -0.05, -34.0, 16.0, 0.1, 16.0, this.mats.floor, false, 0.25);
    this.decor(2.0, H + 0.05, -34.0, 16.2, 0.1, 16.2, this.labWallMat, false, 0.25);

    // Dış duvarlar: Kuzey (Z=-42), Doğu (X=10), Güney doğu uzantısı (X: 6.125..10.0 — depo köşesiyle çakışmaz)
    this.solid(2.0, H / 2, -42.0, 16.0, H, T, this.labWallMat);
    this.solid(10.0, H / 2, -34.0, T, H, 15.75, this.labWallMat);
    this.solid(8.0625, H / 2, -26.0, 3.875, H, T, this.labWallMat);

    // Batı duvar (X=-6): Z=-35..-33 arası Araştırma Çıkış Kapısı (labExitDoor — asansör terminaliyle açılır)
    this.solid(-6.0, H / 2, -29.5, T, H, 7.0, this.labWallMat);
    this.solid(-6.0, H / 2, -38.5, T, H, 7.0, this.labWallMat);
    this.solid(-6.0, 3.1, -34.0, T, 1.4, 2.0, this.labWallMat);

    const labCol = this.world.add([-6.08, 0, -35.0], [-5.92, 2.4, -33.0], 'door');
    const labDoor = new Door({ cx: -6.0, cz: -34.0, width: 2.0, height: 2.4, normal: 'x', auto: true, locked: true }, labCol, this.mats.steel, this.mats.steelDark, this.mats.hazard);
    labDoor.onMove = (open) => this.events.onDoorMove(new THREE.Vector3(-6.0, 1.2, -34.0), open);
    this.scene.add(labDoor.group);
    this.doors.push(labDoor);
    (this as { labExitDoor: Door }).labExitDoor = labDoor;
    this.sign(-5.84, 2.75, -34.0, Math.PI / 2, 'TAHLİYE & BAKIM KATI', 'TERMİNALDEN AÇILIR', '#121c1e', '#66f0c8', 1.85, 0.42);

    // İzole Numune & Ekipman Hazırlık Yan Odası (X: 4..10, Z: -42..-26)
    // Tüm üst kirişler tek hizada (Y: 2.5..3.8) ve boşluksuz birleşik
    this.solid(4.0, H / 2, -27.55, T, H, 2.9, this.labWallMat);       // Z: -29.0..-26.1
    this.solid(4.0, 3.15, -30.55, T, 1.3, 3.1, this.labWallMat);      // kapı üstü (Z: -32.1..-29.0)
    this.solid(4.0, 3.15, -34.8, T, 1.3, 5.4, this.labWallMat);       // cam üstü (Z: -37.5..-32.1, aynı yükseklik!)
    this.solid(4.0, 0.55, -34.8, T, 1.1, 5.4, this.mats.steel);       // cam altı
    this.solid(4.0, H / 2, -39.75, T, H, 4.5, this.labWallMat);       // Z: -42.0..-37.5
    const labGlass = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 1.4), this.mats.glass);
    labGlass.rotation.y = Math.PI / 2;
    labGlass.position.set(4.0, 1.80, -34.8);
    this.scene.add(labGlass);
    this.world.add([3.92, 1.1, -37.5], [4.08, 2.5, -32.1], 'glass');
    // Cam çelik çerçeve çıtaları
    this.decor(4.0, 1.12, -34.8, 0.28, 0.06, 5.4, this.mats.steelDark, false);
    this.decor(4.0, 2.48, -34.8, 0.28, 0.06, 5.4, this.mats.steelDark, false);
    for (const mz of [-37.46, -34.8, -32.14]) {
      this.decor(4.0, 1.80, mz, 0.28, 1.42, 0.06, this.mats.steelDark, false);
    }

    // Hazırlık odası iç ekipmanları (tezgâh, metal dolaplar, numaralı raf, taşıma kapları, tavan tesisatı)
    // Uzun doğu duvarı çalışma tezgâhı ve iki yüksek metal dolap
    this.solid(9.35, 0.45, -34.5, 0.85, 0.90, 4.0, this.mats.steelDark, 'prop');
    this.decor(9.35, 0.92, -34.5, 0.90, 0.05, 4.08, this.mats.steel, false);
    this.solid(9.45, 1.05, -30.2, 0.65, 2.1, 1.15, this.mats.steel, 'prop');
    this.solid(9.45, 1.05, -28.0, 0.65, 2.1, 1.15, this.mats.steelDark, 'prop');
    // Kuzey duvar numaralı raf ve kapalı taşıma kapları
    this.solid(7.3, 1.15, -41.2, 2.4, 2.3, 0.72, this.mats.steelDark, 'prop');
    for (const ry of [0.65, 1.35, 2.05]) {
      this.decor(7.3, ry, -41.2, 2.46, 0.05, 0.76, this.mats.steel, false);
    }
    this.decor(6.65, 0.85, -41.18, 0.56, 0.34, 0.46, this.mats.crateOlive, false);
    this.decor(7.45, 1.55, -41.18, 0.64, 0.36, 0.48, this.mats.steelYellow, false);
    this.sign(7.3, 2.62, -41.80, 0, 'RAF 04 · EKİPMAN', 'HAZIRLIK VE DEPOLAMA', '#101d20', '#9ad8e8', 1.75, 0.34);
    // Tavana bağlı doğu duvar tesisat boruları
    this.pipe(9.72, 3.45, -26.2, 9.72, 3.45, -41.8, 0.05, this.mats.pipe);
    this.pipe(9.72, 3.28, -26.2, 9.72, 3.28, -41.8, 0.036, this.mats.paintRed);
    for (const cz of [-28.5, -33.5, -38.5]) {
      this.decor(9.78, 3.55, cz, 0.16, 0.48, 0.06, this.mats.steelDark, false);
    }

    // Laboratuvar tezgâhları ve zemin yön çizgisi
    this.decor(0, 0.006, -34.0, 0.12, 0.01, 14.0, this.mats.lineWhite, false);
    this.decor(-2.8, 0.006, -34.0, 6.0, 0.01, 0.12, this.mats.lineYellow, false);
    this.solid(-3.8, 0.45, -30.5, 1.3, 0.9, 0.75, this.mats.steelDark, 'prop');
    this.solid(1.8, 0.48, -37.5, 1.2, 0.96, 0.65, this.mats.steelDark, 'prop');
    this.addCrate(8.6, -38.6, 1.0, 0.95, 1.0, this.mats.crateOlive);

    // 1) Karantina Kaydı Terminali (neden başladığını ve tahliye sisteminin hatasını açıklar)
    const logScr = new ScreenCanvas(512, 256);
    this.ownedTexs.push(logScr.texture);
    logScr.draw(['GÜNLÜK 07-B — SIZINTI', 'TAHLİYE SİSTEMİ ENFEKTELERİ SAĞLIKLI', 'İŞARETLİYOR! [E] KAYDI OKU'], '#68e8ff', '#06141a', 'ARAŞTIRMA KAYDI');
    const logPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.36), new THREE.MeshBasicMaterial({ map: logScr.texture }));
    logPlane.position.set(-3.8, 1.18, -30.1);
    this.scene.add(logPlane);
    this.interactables.push({
      id: 'research_log',
      label: '[E] Karantina Kaydını İncele',
      pos: new THREE.Vector3(-3.8, 1.0, -30.1),
      radius: 2.4,
      used: false,
      enabled: true,
      onUse: () => {
        this.logRead = true;
        this.campaign.logRead = true;
        if (!this.campaign.logsFound.includes('quarantine_log')) this.campaign.logsFound.push('quarantine_log');
        this.events.onResearchLogRead?.();
        this.events.onCampaignChanged?.();
        const it = this.interactables.find((i) => i.id === 'research_log');
        if (it) it.used = false; // tekrar okunabilir
      },
    });

    // 1B) Bölüm 4: Havalandırma Basınç Bulmacası (2 geri alınabilir vana + canlı gösterge + oda içi ipucu)
    this.solid(-4.6, 0.55, -36.0, 0.55, 1.1, 2.2, this.mats.steelDark, 'prop');
    this.ventScreen = new ScreenCanvas(512, 256);
    this.renderVentScreen();
    const ventPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.42), new THREE.MeshBasicMaterial({ map: this.ventScreen.texture }));
    ventPlane.position.set(-4.3, 1.38, -36.0);
    ventPlane.rotation.y = Math.PI / 2;
    this.scene.add(ventPlane);
    this.sign(-5.82, 2.25, -36.0, Math.PI / 2, 'HAVALANDIRMA HEDEFİ: 60 kPa', 'VANA A (+20) · VANA B (-10) · GERİ ALINABİLİR', '#0b181c', '#68e8ff', 2.2, 0.44);
    this.interactables.push({
      id: 'vent_valve_a',
      label: '[E] Vana A Çevir (+20 kPa)',
      pos: new THREE.Vector3(-4.2, 1.0, -35.2),
      radius: 2.2,
      used: false,
      enabled: true,
      onUse: () => {
        this.campaign.valveA = (this.campaign.valveA + 1) % 4;
        this.updateVentPuzzle();
        const it = this.interactables.find((i) => i.id === 'vent_valve_a');
        if (it) it.used = false;
      },
    });
    this.interactables.push({
      id: 'vent_valve_b',
      label: '[E] Vana B Çevir (-10 kPa)',
      pos: new THREE.Vector3(-4.2, 1.0, -36.8),
      radius: 2.2,
      used: false,
      enabled: true,
      onUse: () => {
        this.campaign.valveB = (this.campaign.valveB + 1) % 4;
        this.updateVentPuzzle();
        const it = this.interactables.find((i) => i.id === 'vent_valve_b');
        if (it) it.used = false;
      },
    });

    // 2) Tahliye Asansörü Güvenlik Terminali (basınç 60 kPa olunca açılır, çığlıkçıyı tetikler)
    const elevScr = new ScreenCanvas(512, 256);
    this.ownedTexs.push(elevScr.texture);
    elevScr.draw(['TAHLİYE PROTOKOLÜ', 'BASINÇ: 60 kPa GEREKLİ', '[E] TAHLİYE ASANSÖRÜNÜ ÇAĞIR'], '#ffbb44', '#160d04', 'GÜVENLİK TERMİNALİ');
    const elevPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.36), new THREE.MeshBasicMaterial({ map: elevScr.texture }));
    elevPlane.position.set(1.8, 1.25, -37.14);
    this.scene.add(elevPlane);
    this.interactables.push({
      id: 'elevator_terminal',
      label: '[E] Tahliye Asansörünü Çağır',
      pos: new THREE.Vector3(1.8, 1.0, -37.1),
      radius: 2.5,
      used: false,
      enabled: true,
      onUse: () => {
        if (this.elevatorCalled) return;
        if (!this.campaign.pressureStabilized) {
          const it = this.interactables.find((i) => i.id === 'elevator_terminal');
          if (it) it.used = false;
          this.events.onCampaignNotice?.('Kilitli! Önce batı duvarındaki havalandırma basıncını 60 kPa’ya sabitle.', 3.4);
          return;
        }
        this.elevatorCalled = true;
        this.campaign.elevatorCalled = true;
        this.labExitDoor.setLocked(false);
        elevScr.draw(['TAHLİYE ÇAĞRILDI', 'BATI KAPISI: AÇIK', 'DİKKAT: ÇIĞLIKÇI TESPİTİ!'], '#ff5544', '#180505', 'ALARM AKTİF');
        if (this.labScreamerIdx >= 0) {
          this.infected[this.labScreamerIdx]?.wake(0);
        }
        this.events.onElevatorCalled?.();
        this.events.onCampaignChanged?.();
      },
    });

    // Riskli İzole Odada Keşif 2: Hafif Makineli Silah (SMG yerde) + İlk Yardım (tezgâhta) + Zırh (raf yanında)
    this.addPickup('weapon_smg', '[E] Hafif Makineli Silah Al', 7.4, 0.08, -34.0, 0x55d8ff, 0x1a2c36, () => {
      this.events.onWeaponPickup?.('smg');
    });
    this.addPickup('lab_medkit', '[E] İlk Yardım Kiti (+35 Sağlık)', 9.15, 0.98, -33.6, 0x35e082, 0x22382c, () =>
      this.events.onMedkitPickup(35),
    );
    this.addPickup('lab_armor', '[E] Zırh Yeleği (+25 Zırh)', 6.8, 0.14, -38.4, 0x4cb8ff, 0x162d3d, () =>
      this.events.onArmorPickup ? this.events.onArmorPickup(25) : true,
    );

    // Soğuk laboratuvar tavan lambaları + tezgâh üstü yerel sıcak çalışma ışığı
    this.lamp(-1.5, H - 0.06, -30.0, 0xe4f6ff, 6.2, 14, false, false);
    this.lamp(0.5, H - 0.06, -37.0, 0xdcf2ff, 6.0, 14, true, false);
    this.lamp(7.2, H - 0.06, -34.0, 0xdceef8, 3.8, 10, false, false);
    this.lamp(9.05, 2.55, -34.5, 0xffd2a0, 3.2, 6.5, false, false);
  }

  // ---------- 6. Batı Bakım Katı & Başlangıca Kestirme ----------
  private buildWestMaintenanceShortcut(): void {
    const H = 3.6, T = 0.25;
    // Zemin & tavan (X: -15..-6, Z: -42..2 + X: -6..-5 bağlantısı Z: -4..2)
    this.decor(-10.5, -0.05, -20.0, 9.0, 0.1, 44.0, this.mats.floor, false, 0.25);
    this.decor(-10.5, H + 0.05, -20.0, 9.2, 0.1, 44.2, this.mats.concrete, false, 0.25);
    this.decor(-5.5, -0.05, -1.0, 1.0, 0.1, 6.2, this.mats.floor, false, 0.25);
    this.decor(-5.5, H + 0.05, -1.0, 1.2, 0.1, 6.2, this.mats.concrete, false, 0.25);

    // Batı dış duvar (X = -15.0): Z=-29..-27 arası Veri Merkezi Kapısı boşluğu!
    this.solid(-15.0, H / 2, -12.5, T, H, 29.0, this.mats.concreteBlock);
    this.solid(-15.0, H / 2, -35.5, T, H, 13.0, this.mats.concreteBlock);
    this.solid(-15.0, 3.0, -28.0, T, 1.2, 2.0, this.mats.concreteBlock);
    this.solid(-10.125, H / 2, 2.0, 10.0, H, T, this.mats.concreteBlock);

    // Bölüm 6: Veri Merkezi Kapısı (Batı Bakım su/elektrik tehlikesi giderilince açılır)
    const dcCol = this.world.add([-15.08, 0, -29.0], [-14.92, 2.4, -27.0], 'door');
    const dcDoor = new Door({ cx: -15.0, cz: -28.0, width: 2.0, height: 2.4, normal: 'x', auto: true, locked: true }, dcCol, this.mats.steel, this.mats.steelDark, this.mats.hazard);
    dcDoor.onMove = (open) => this.events.onDoorMove(new THREE.Vector3(-15.0, 1.2, -28.0), open);
    this.scene.add(dcDoor.group);
    this.doors.push(dcDoor);
    (this as { dataCenterDoor: Door }).dataCenterDoor = dcDoor;
    this.sign(-14.82, 2.1, -28.0, Math.PI / 2, 'VERİ MERKEZİ →', 'SU/ELEKTRİK TEHLİKESİNİ GİDER', '#0c1820', '#68e8ff', 2.0, 0.44);

    // Bölüm 5: Su Basmış Elektrik Bölümü (Z: -26.2..-20.8) + 2 Çözüm (Suyu Tahliye Et / Elektriği Kes)
    const waterNormal = this.mats.floor.normalMap ?? null;
    const waterMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uNormalMap: { value: waterNormal },
        uHasNormal: { value: waterNormal ? 1.0 : 0.0 },
        uSpark: { value: 1.0 },
        uDeepColor: { value: new THREE.Color(0x0b2630) },
        uShallowColor: { value: new THREE.Color(0x1f6275) },
        uSparkColor: { value: new THREE.Color(0x5ae6ff) },
      },
      vertexShader: `
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec3 p = position;
          p.z += sin(p.x * 2.1 + uTime * 2.3) * 0.008 + cos(p.y * 2.6 - uTime * 1.9) * 0.006;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform sampler2D uNormalMap;
        uniform float uHasNormal;
        uniform float uSpark;
        uniform vec3 uDeepColor;
        uniform vec3 uShallowColor;
        uniform vec3 uSparkColor;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vec2 uv1 = vUv * vec2(4.2, 2.7) + vec2(uTime * 0.045, uTime * 0.025);
          vec2 uv2 = vUv * vec2(3.1, 3.8) - vec2(uTime * 0.032, -uTime * 0.041);
          vec3 n1 = uHasNormal > 0.5 ? texture2D(uNormalMap, uv1).xyz * 2.0 - 1.0 : vec3(sin(uv1.x * 16.0), cos(uv1.y * 16.0), 1.0) * 0.2;
          vec3 n2 = uHasNormal > 0.5 ? texture2D(uNormalMap, uv2).xyz * 2.0 - 1.0 : vec3(cos(uv2.x * 14.0), sin(uv2.y * 14.0), 1.0) * 0.2;
          vec3 n = normalize(vec3((n1.xy + n2.xy) * 0.62, 1.0));
          vec3 toCam = cameraPosition - vWorldPos;
          vec3 viewDir = length(toCam) > 1e-4 ? normalize(toCam) : vec3(0.0, 1.0, 0.0);
          float fresnel = pow(max(1.0 - max(dot(viewDir, vec3(0.0, 1.0, 0.0)), 0.0), 1e-4), 3.0);
          vec3 halfDir = normalize(normalize(vec3(0.2, 1.0, -0.15)) + viewDir);
          float spec = pow(max(dot(n.xzy, halfDir), 1e-4), 48.0);
          float dCenter = length(vUv - vec2(0.52, 0.48));
          float ripple = 0.5 + 0.5 * sin(dCenter * 22.0 - uTime * 3.8 + n.x * 3.2);
          // Doğal organik elektrik kıvılcımı (düzenli nokta ızgarası yerine ince kırıklı şerit)
          float boltWave = abs(vUv.y - 0.5 + 0.14 * sin(vUv.x * 13.0 + uTime * 9.0) + 0.06 * cos(vUv.x * 29.0 - uTime * 17.0));
          float arcFlash = step(0.55, sin(uTime * 19.0) * sin(uTime * 11.7));
          float arc = smoothstep(0.032, 0.0, boltWave) * smoothstep(0.45, 0.05, dCenter) * arcFlash * uSpark;
          vec3 col = mix(vec3(0.03, 0.09, 0.12), vec3(0.09, 0.25, 0.30), fresnel * 0.7 + ripple * 0.14);
          col += vec3(0.35, 0.62, 0.74) * spec * 0.42;
          col += uSparkColor * (arc * 1.1 + fresnel * 0.16 * uSpark);
          float alpha = clamp(0.76 + fresnel * 0.18 + spec * 0.10, 0.0, 0.94);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.westWaterMat = waterMat;
    this.ownedMats.push(waterMat);
    const waterGeo = new THREE.PlaneGeometry(8.4, 5.4, 24, 16);
    this.ownedGeos.push(waterGeo);
    this.westWaterMesh = new THREE.Mesh(waterGeo, waterMat);
    this.westWaterMesh.rotation.x = -Math.PI / 2;
    this.westWaterMesh.position.set(-10.5, 0.03, -23.5);
    this.scene.add(this.westWaterMesh);
    this.westSparkLight = new THREE.PointLight(0x44d8ff, 3.2, 7.5, 2);
    this.westSparkLight.position.set(-10.5, 0.65, -23.5);
    this.scene.add(this.westSparkLight);
    this.sign(-10.5, 2.3, -26.8, 0, 'DİKKAT: SU BASMIŞ ELEKTRİK', 'SUYU TAHLİYE ET VEYA ELEKTRİĞİ KES', '#241404', '#ffcc33', 2.4, 0.46);

    this.solid(-7.2, 0.55, -29.2, 0.45, 1.1, 0.45, this.mats.steelDark, 'prop');
    this.interactables.push({
      id: 'drain_west_water',
      label: '[E] Suyu Tahliye Et (Alt Yol)',
      pos: new THREE.Vector3(-7.2, 1.0, -29.0),
      radius: 2.4,
      used: false,
      enabled: true,
      onUse: () => {
        if (this.campaign.waterDrained) return;
        this.campaign.waterDrained = true;
        if (this.westWaterMesh) this.westWaterMesh.visible = false;
        if (this.westSparkLight) this.westSparkLight.intensity = 0;
        this.dataCenterDoor.setLocked(false);
        this.events.onCampaignNotice?.('Su tahliye edildi! Elektrik tehlikesi bitti, Veri Merkezi kapısı açıldı.', 3.8);
        this.events.onCampaignChanged?.();
      },
    });
    this.solid(-13.8, 0.55, -29.2, 0.45, 1.1, 0.45, this.mats.steelDark, 'prop');
    this.interactables.push({
      id: 'cut_west_power',
      label: '[E] Batı Elektrik Kesicisini İndir',
      pos: new THREE.Vector3(-13.8, 1.0, -29.0),
      radius: 2.4,
      used: false,
      enabled: true,
      onUse: () => {
        if (this.campaign.westPowerCut) return;
        this.campaign.westPowerCut = true;
        if (this.westSparkLight) this.westSparkLight.intensity = 0;
        this.dataCenterDoor.setLocked(false);
        this.events.onCampaignNotice?.('Batı elektrik hattı kesildi! Geçiş güvenli, Veri Merkezi kapısı açıldı.', 3.8);
        this.events.onCampaignChanged?.();
      },
    });

    // Kuzey geçiş duvarı (Z = -42.0): X: -11.5..-8.5 arası İhlal Servis Kapısı (breachDoor)
    this.solid(-13.25, H / 2, -42.0, 3.6, H, T, this.mats.concreteBlock);
    this.solid(-7.25, H / 2, -42.0, 2.6, H, T, this.mats.concreteBlock);
    this.solid(-10.0, 3.05, -42.0, 3.0, 1.1, T, this.mats.concreteBlock);

    const brCol = this.world.add([-11.5, 0, -42.08], [-8.5, 2.5, -41.92], 'door');
    const brDoor = new Door({ cx: -10.0, cz: -42.0, width: 3.0, height: 2.5, normal: 'z', auto: true, locked: true }, brCol, this.mats.steelYellow, this.mats.steelDark, this.mats.hazard);
    brDoor.onMove = (open) => this.events.onDoorMove(new THREE.Vector3(-10.0, 1.25, -42.0), open);
    this.scene.add(brDoor.group);
    this.doors.push(brDoor);
    (this as { breachDoor: Door }).breachDoor = brDoor;

    // Bölüm 7: Sıkışan Servis Kapısı Manuel Kolu + Bakım Kestirme Geçersiz Kılma Paneli
    this.solid(-8.0, 0.55, -41.0, 0.45, 1.1, 0.4, this.mats.steelDark, 'prop');
    this.interactables.push({
      id: 'clear_breach_door',
      label: '[E] Sıkışan Tahliye Kapısını Elle Aç',
      pos: new THREE.Vector3(-8.0, 1.0, -40.8),
      radius: 2.4,
      used: false,
      enabled: true,
      onUse: () => {
        if (this.campaign.dataChoice === null) {
          const it = this.interactables.find((i) => i.id === 'clear_breach_door');
          if (it) it.used = false;
          this.events.onCampaignNotice?.('Tahliye kapısı kilitli! Önce Veri Merkezinde tahliye protokolü kararını ver.', 3.6);
          return;
        }
        if (this.campaign.breachCleared) return;
        this.campaign.breachCleared = true;
        this.breachDoor.setLocked(false);
        this.events.onCampaignNotice?.('Sıkışan kapı elle açıldı! Tahliye holüne ilerle.', 3.2);
        this.events.onCampaignChanged?.();
      },
    });
    this.solid(-13.6, 0.55, -39.2, 0.45, 1.1, 0.4, this.mats.steelDark, 'prop');
    this.interactables.push({
      id: 'breach_override',
      label: '[E] Bakım Kestirme Bypass’ı İle Kapıyı Aç',
      pos: new THREE.Vector3(-13.6, 1.0, -39.2),
      radius: 2.4,
      used: false,
      enabled: true,
      onUse: () => {
        if (this.campaign.dataChoice === null) {
          const it = this.interactables.find((i) => i.id === 'breach_override');
          if (it) it.used = false;
          this.events.onCampaignNotice?.('Bypass pasif! Önce Veri Merkezindeki personel kaydını çözümle.', 3.4);
          return;
        }
        if (this.campaign.breachCleared) return;
        this.campaign.breachCleared = true;
        this.breachDoor.setLocked(false);
        this.events.onCampaignNotice?.('Bakım bypass’ı etkin! Tahliye holü kapısı açıldı.', 3.2);
        this.events.onCampaignChanged?.();
      },
    });

    // Borular ve zemin yön çizgileri
    this.pipe(-14.6, 2.8, -41.0, -14.6, 2.8, 1.0, 0.08, this.mats.pipe);
    this.pipe(-14.6, 2.5, -41.0, -14.6, 2.5, 1.0, 0.06, this.mats.steelYellow);
    this.decor(-10.0, 0.006, -21.0, 0.12, 0.01, 40.0, this.mats.lineYellow, false);
    this.sign(-10.0, 2.75, -41.8, 0, 'TAHLİYE ALANI ↑', 'DIŞ ÇIKIŞ RAMPASI', '#0d1a14', '#66ffaa', 2.2, 0.48);
    this.sign(-7.5, 2.65, -1.5, -Math.PI / 2, 'GÜVENLİK NOKTASI', 'KESTİRME DÖNÜŞÜ', '#18140b', '#ffbb44', 1.8, 0.42);

    // Keşif 3: Taktik Tüfek (İç Gözlem Alanı — Depo camının arkasına içeriden ulaşım!)
    this.addPickup('weapon_rifle', '[E] Taktik Tüfek Al', -10.5, 0.45, -14.0, 0x66ff99, 0x1a3022, () => {
      this.events.onWeaponPickup?.('rifle');
    });
    this.addPickup('mnt_ammo', '[E] Mühimmat Paketi', -12.6, 0.2, -16.5, 0x88cc44, 0x263820, () => {
      this.events.onAmmoPickup(24);
    });
    this.addPickup('mnt_medkit', '[E] İlk Yardım Kiti (+35 Sağlık)', -12.6, 0.2, -4.2, 0x35e082, 0x22382c, () =>
      this.events.onMedkitPickup(35),
    );

    // Başlangıç noktasına dönen tek yönlü kestirme kilidi (içeriden açılır)
    this.solid(-5.7, 0.6, -2.6, 0.4, 1.2, 0.4, this.mats.steelDark, 'prop');
    this.interactables.push({
      id: 'unlock_shortcut',
      label: '[E] Güvenlik Kestirmesinin Kilidini Aç',
      pos: new THREE.Vector3(-5.7, 1.0, -2.0),
      radius: 2.4,
      used: false,
      enabled: true,
      onUse: () => {
        if (this.shortcutOpened) return;
        this.shortcutOpened = true;
        this.campaign.shortcutOpened = true;
        this.shortcutDoor.setLocked(false);
        this.events.onShortcutOpened?.();
        this.events.onCampaignChanged?.();
      },
    });

    // Bakım katı amber/soğuk lambalar
    this.lamp(-10.0, H - 0.06, -34.0, 0xffaa44, 4.6, 12, false, false);
    this.lamp(-10.0, H - 0.06, -22.0, 0xd8eef8, 4.4, 12, false, false);
    this.lamp(-10.0, H - 0.06, -12.0, 0xffaa44, 4.6, 12, true, false);
    this.lamp(-9.0, H - 0.06, -2.0, 0xffaa44, 4.4, 11, false, false);
  }

  // ---------- 6B. Bölüm 6: Veri Merkezi (Sunucu Odası & Kontrol Kabini) ----------
  private buildDataCenter(): void {
    const H = 3.6, T = 0.25;
    // Zemin & tavan (X: -23.5..-15.0, Z: -34.0..-22.0)
    this.decor(-19.3, -0.05, -28.0, 8.6, 0.1, 12.2, this.mats.floor, false, 0.25);
    this.decor(-19.25, H + 0.05, -28.0, 8.7, 0.1, 12.2, this.mats.concrete, false, 0.25);

    // Dış duvarlar: Batı (X=-23.5), Kuzey (Z=-34.0), Güney (Z=-22.0)
    this.solid(-23.5, H / 2, -28.0, T, H, 12.4, this.mats.concreteBlock);
    this.solid(-19.25, H / 2, -34.0, 8.8, H, T, this.mats.concreteBlock);
    this.solid(-19.25, H / 2, -22.0, 8.8, H, T, this.mats.concreteBlock);

    // Sunucu kabinleri (2 sıra, yanıp sönen LED şeritleri)
    for (const sx of [-18.0, -21.2]) {
      for (const sz of [-24.5, -31.5]) {
        this.solid(sx, 1.25, sz, 1.0, 2.5, 1.5, this.mats.steelDark, 'prop');
        const led = new THREE.Mesh(
          new THREE.BoxGeometry(0.06, 1.6, 0.12),
          new THREE.MeshStandardMaterial({ color: 0x0a2228, emissive: 0x38e8ff, emissiveIntensity: 1.8 }),
        );
        led.position.set(sx + 0.52, 1.35, sz);
        this.scene.add(led);
      }
    }

    // Dinamik Personel Vardiya Panosu (Her oynayışta çözülebilir hedef kaydı gösterir!)
    const target = getTargetPersonnel(this.campaign);
    this.sign(
      -23.32,
      2.05,
      -26.2,
      Math.PI / 2,
      `HATALI YETKİ: ${target.badgeId}`,
      `VARDİYA: ${target.shift} · ${target.name}`,
      '#08161e',
      '#68f0ff',
      2.2,
      0.56,
    );
    this.sign(
      -19.25,
      2.85,
      -33.82,
      0,
      'SEKTÖR-7 VERİ MERKEZİ',
      'TAHLİYE YETKİ DOĞRULAMA TERMİNALİ',
      '#08141a',
      '#66e8ff',
      2.6,
      0.48,
    );

    // Kontrol Kabini Ana Terminali (Tam ekran güvenli terminal açar)
    this.solid(-22.2, 0.52, -28.6, 1.1, 1.04, 1.6, this.mats.steelDark, 'prop');
    const dcScr = new ScreenCanvas(512, 256);
    this.ownedTexs.push(dcScr.texture);
    dcScr.draw(
      ['VERİ MERKEZİ ANA TERMİNAL', 'PERSONEL YETKİ EŞLEŞTİRME', '[E] TERMİNALİ AÇ'],
      '#68e8ff',
      '#06121a',
      'SEKTÖR-7 SUNUCU',
    );
    const dcPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.40), new THREE.MeshBasicMaterial({ map: dcScr.texture }));
    dcPlane.position.set(-21.62, 1.28, -28.6);
    dcPlane.rotation.y = Math.PI / 2;
    this.scene.add(dcPlane);
    this.interactables.push({
      id: 'datacenter_terminal',
      label: '[E] Veri Merkezi Terminalini Aç',
      pos: new THREE.Vector3(-21.5, 1.0, -28.6),
      radius: 2.5,
      used: false,
      enabled: true,
      onUse: () => {
        if (!this.campaign.logsFound.includes('datacenter_audit')) this.campaign.logsFound.push('datacenter_audit');
        const it = this.interactables.find((i) => i.id === 'datacenter_terminal');
        if (it) it.used = false; // Tekrar incelenebilir
        this.events.onOpenDataCenterTerminal?.();
      },
    });

    // Veri merkezi kaynakları (toparlanma seçeneği)
    this.addPickup('dc_ammo', '[E] Mühimmat Paketi', -16.8, 0.2, -32.6, 0x88cc44, 0x263820, () => {
      this.events.onAmmoPickup(24);
    });
    this.addPickup('dc_medkit', '[E] İlk Yardım Kiti (+35 Sağlık)', -16.8, 0.2, -23.4, 0x35e082, 0x22382c, () =>
      this.events.onMedkitPickup(35),
    );

    this.lamp(-19.2, H - 0.06, -28.0, 0x7ae4ff, 5.2, 13, false, false);
    this.lamp(-22.0, H - 0.06, -28.0, 0xffaa44, 3.6, 10, false, false);
  }

  private renderVentScreen(): void {
    if (!this.ventScreen) return;
    const p = computeVentPressure(this.campaign);
    const ok = isPressureSafe(this.campaign);
    this.ventScreen.draw(
      [
        `BASINÇ: ${p} kPa (HEDEF: 60 kPa)`,
        `VANA A: ${this.campaign.valveA} (+${this.campaign.valveA * 20}) · VANA B: ${this.campaign.valveB} (-${this.campaign.valveB * 10})`,
        ok ? 'DURUM: GÜVENLİ — ASANSÖR AÇILABİLİR' : 'DURUM: DENGESİZ — VANALARI AYARLA',
      ],
      ok ? '#5aff9a' : '#ffbb44',
      ok ? '#03180c' : '#180f04',
      'HAVALANDIRMA KONTROL',
    );
  }

  private updateVentPuzzle(): void {
    const ok = isPressureSafe(this.campaign);
    this.campaign.pressureStabilized = ok;
    this.renderVentScreen();
    if (ok) {
      this.events.onCampaignNotice?.('Havalandırma basıncı 60 kPa! Artık tahliye asansörünü çağırabilirsin.', 3.4);
    } else {
      this.events.onCampaignNotice?.(`Basınç: ${computeVentPressure(this.campaign)} kPa (Hedef: 60 kPa)`, 1.8);
    }
    this.events.onCampaignChanged?.();
  }

  /** Veri merkezi kararını uygular ve Bölüm 7 Karantina İhlalini başlatır. */
  applyDataCenterDecision(choice: Exclude<DataCenterChoice, null>): void {
    if (this.campaign.dataChoice !== null) return;
    this.campaign.dataCenterUnlocked = true;
    this.campaign.dataChoice = choice;
    this.campaign.breachActive = true;
    // Bölüm 7: Tahliye geçiş kapısı sıkışır (elle açma veya bakım bypass'ı gerekir)
    this.breachDoor.setLocked(true);
    // İhlal düşmanları uzak koridorlardan uyanır (oyuncunun baktığı yerde aniden doğmaz!)
    for (const idx of this.breachEnemyIndices) {
      this.infected[idx]?.wake(choice === 'broadcast' ? 0.4 : 1.8);
    }
    this.events.onCampaignNotice?.(
      choice === 'broadcast'
        ? 'Kanıt dışarı gönderildi! Alarm çalıyor — sıkışan tahliye kapısını aç ve çık!'
        : 'Sistem yerel olarak kapatıldı! Karantina ihlali — sıkışan tahliye kapısına ilerle.',
      4.5,
    );
    this.events.onCampaignChanged?.();
  }

  /** Batı Bakım su basmış elektrik bölümü hasar kontrolü (anında öldürmez, uyarılı kademeli hasar). */
  checkWestHazard(dt: number, x: number, z: number): number {
    if (isWestHazardCleared(this.campaign)) return 0;
    const inPool = x >= -14.8 && x <= -6.2 && z >= -26.2 && z <= -20.8;
    if (!inPool) {
      this.westHazardCooldown = Math.max(0, this.westHazardCooldown - dt);
      return 0;
    }
    this.westHazardCooldown -= dt;
    if (this.westHazardCooldown <= 0) {
      this.westHazardCooldown = 0.85;
      return 10;
    }
    return 0;
  }

  // ---------- 7. Tahliye Alanı (İki Çıkış Seçimi + Yağmur + Dışarıdan Süzülen Gün Işığı) ----------
  private buildEvacuationArea(): void {
    const H = 5.4, T = 0.25;
    // Zemin (X: -16..8, Z: -56..-42): saçak altı kuru beton, yağmur alan dış rampa ıslak beton
    this.decor(-4.0, -0.05, -45.15, 24.4, 0.1, 6.1, this.mats.floor, false, 0.25);
    this.decor(-4.0, -0.05, -52.1, 24.4, 0.1, 7.8, this.mats.wetFloor, false, 0.22);
    // Bekleme holü tavanı kapalı (Z: -48..-42), dış rampa yarı açık gökyüzü (Z: -56..-48)
    this.decor(-4.0, H + 0.05, -45.0, 24.4, 0.1, 6.2, this.mats.concrete, false, 0.25);
    // Dış gökyüzü paneli (bulutlu gün ışığı atmosferi)
    const skyPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(24.0, 8.2),
      new THREE.MeshBasicMaterial({ color: 0x6b8798, side: THREE.DoubleSide }),
    );
    skyPanel.rotation.x = Math.PI / 2;
    skyPanel.position.set(-4.0, H + 0.2, -52.0);
    this.scene.add(skyPanel);

    // Dış duvarlar (Z = -56, X = -16, X = 8)
    this.solid(-4.0, H / 2, -56.0, 24.4, H, T, this.mats.concreteBlock);
    this.solid(-16.0, H / 2, -49.0, T, H, 14.4, this.mats.concreteBlock);
    this.solid(8.0, H / 2, -49.0, T, H, 14.4, this.mats.concreteBlock);

    // Bekleme holü ile dış tahliye rampası arasındaki ayırıcı duvar (Z = -48.0):
    // 1) Batı Sessiz Bakım Kapısı: X = -13.0 (width 1.6 → -13.8..-12.2)
    // 2) Merkez Gürültülü Yükleme Kapısı: X = 0.0 (width 2.8 → -1.4..1.4)
    this.solid(-14.9, H / 2, -48.0, 2.2, H, T, this.mats.concreteBlock);
    this.solid(-13.0, 3.9, -48.0, 1.6, 3.0, T, this.mats.concreteBlock);
    this.solid(-6.8, H / 2, -48.0, 10.8, H, T, this.mats.concreteBlock);
    this.solid(0.0, 4.1, -48.0, 2.8, 2.6, T, this.mats.concreteBlock);
    this.solid(4.7, H / 2, -48.0, 6.6, H, T, this.mats.concreteBlock);

    // Seçenek A: Gürültülü Yükleme Kapısı (Hızlı, alarm çalar)
    const loadCol = this.world.add([-1.4, 0, -48.08], [1.4, 2.8, -47.92], 'door');
    const loadDoor = new Door({ cx: 0, cz: -48.0, width: 2.8, height: 2.8, normal: 'z', auto: true, locked: true }, loadCol, this.mats.steelYellow, this.mats.steelDark, this.mats.hazard);
    loadDoor.onMove = (open) => this.events.onDoorMove(new THREE.Vector3(0, 1.4, -48.0), open);
    this.scene.add(loadDoor.group);
    this.doors.push(loadDoor);
    (this as { loadingBayDoor: Door }).loadingBayDoor = loadDoor;

    // Seçenek B: Uzun Sessiz Bakım Yolu Kapısı (Alarm çalmaz)
    const quietCol = this.world.add([-13.8, 0, -48.08], [-12.2, 2.4, -47.92], 'door');
    const quietDoor = new Door({ cx: -13.0, cz: -48.0, width: 1.6, height: 2.4, normal: 'z', auto: true, locked: true }, quietCol, this.mats.steel, this.mats.steelDark, this.mats.hazard);
    quietDoor.onMove = (open) => this.events.onDoorMove(new THREE.Vector3(-13.0, 1.2, -48.0), open);
    this.scene.add(quietDoor.group);
    this.doors.push(quietDoor);
    (this as { quietBypassDoor: Door }).quietBypassDoor = quietDoor;

    // Sessiz yol yan ayırıcı (X = -10.5, Z = -52.8..-48.0: sessiz bakım koridorunu yükleme rampasından ayırır)
    this.solid(-10.5, 2.0, -50.4, T, 4.0, 4.8, this.mats.steel);

    // Seçim tabelaları ve yön çizgileri
    this.sign(0, 3.45, -47.82, 0, 'HIZLI ÇIKIŞ — YÜKLEME KAPISI', 'UYARI: YÜKSEK GÜRÜLTÜ & ALARM', '#200c08', '#ff6a44', 2.9, 0.56);
    this.sign(-13.0, 3.05, -47.82, 0, 'SESSİZ BAKIM YOLU', 'UZUN ROTA · ALARMSIZ ÇIKIŞ', '#0c1c1e', '#68e8ff', 2.4, 0.52);
    this.sign(-4.0, 3.2, -55.8, 0, 'TAHLİYE NOKTASI — SEKTÖR-7', 'YAĞMURLU DIŞ RAMPA', '#0c1e14', '#66ffaa', 3.4, 0.64);
    this.decor(0, 0.006, -45.5, 0.16, 0.01, 5.2, this.mats.lineYellow, false);
    this.decor(-13.0, 0.006, -45.5, 0.12, 0.01, 5.2, this.mats.lineWhite, false);
    this.decor(-6.5, 0.006, -44.2, 13.2, 0.01, 0.12, this.mats.lineWhite, false);

    // Etkileşim A: Gürültülü Yükleme Kapısı Şalteri
    this.solid(2.2, 0.6, -47.4, 0.5, 1.2, 0.4, this.mats.steelDark, 'prop');
    this.interactables.push({
      id: 'open_loading_door',
      label: '[E] Yükleme Kapısını Hızla Aç (Gürültülü)',
      pos: new THREE.Vector3(2.2, 1.0, -47.2),
      radius: 2.5,
      used: false,
      enabled: true,
      onUse: () => {
        if (this.loadingDoorOpened) return;
        this.loadingDoorOpened = true;
        this.campaign.loadingDoorOpened = true;
        this.evacRoute = 'loud';
        this.campaign.evacRoute = 'loud';
        this.loadingBayDoor.setLocked(false);
        for (const idx of this.evacGuardIndices) this.infected[idx]?.wake(0.1);
        this.events.onEvacDoorOpened?.('loud');
        this.events.onCampaignChanged?.();
      },
    });

    // Etkileşim B: Sessiz Bakım Kapısı Manuel Valfi
    this.solid(-11.4, 0.6, -47.4, 0.5, 1.2, 0.4, this.mats.steelDark, 'prop');
    this.interactables.push({
      id: 'open_quiet_door',
      label: '[E] Bakım Geçidini Sessizce Aç',
      pos: new THREE.Vector3(-11.4, 1.0, -47.2),
      radius: 2.5,
      used: false,
      enabled: true,
      onUse: () => {
        if (this.quietDoorOpened) return;
        this.quietDoorOpened = true;
        this.campaign.quietDoorOpened = true;
        if (!this.loadingDoorOpened) {
          this.evacRoute = 'quiet';
          this.campaign.evacRoute = 'quiet';
        }
        this.quietBypassDoor.setLocked(false);
        this.events.onEvacDoorOpened?.('quiet');
        this.events.onCampaignChanged?.();
      },
    });

    // Dışarıdan süzülen soğuk gün ışığı (gölge atan)
    const daylight = new THREE.DirectionalLight(0xc2dff0, 1.85);
    daylight.position.set(-2, 14, -46);
    daylight.target.position.set(-4, 0, -53);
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
    this.evacDaylight = daylight;
    this.scene.add(daylight, daylight.target);
    this.lamp(-4.0, H - 0.1, -52.5, 0xb8dcf0, 8.5, 22, false, false);
    this.lamp(-6.0, H - 0.1, -44.8, 0xffaa44, 5.0, 14, false, false);

    // Yağmur çizgileri (LineSegments: ince düşen yağmur şeritleri)
    const count = 260;
    const pos = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) {
      const rx = -15.5 + Math.random() * 23.0;
      const ry = Math.random() * 5.2;
      const rz = -55.6 + Math.random() * 7.2;
      pos[i * 6] = rx; pos[i * 6 + 1] = ry; pos[i * 6 + 2] = rz;
      pos[i * 6 + 3] = rx; pos[i * 6 + 4] = ry + 0.36; pos[i * 6 + 5] = rz;
    }
    const rainGeo = new THREE.BufferGeometry();
    this.rainPosAttr = new THREE.BufferAttribute(pos, 3);
    rainGeo.setAttribute('position', this.rainPosAttr);
    const rainMat = new THREE.LineBasicMaterial({
      color: 0xc8e4f4,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.rainPoints = new THREE.LineSegments(rainGeo, rainMat);
    this.scene.add(this.rainPoints);
  }

  private getDecalMat(kind: DecalKind): THREE.MeshStandardMaterial {
    let mat = this.decalMats.get(kind);
    if (mat) return mat;
    let tex = this.decalTexs.get(kind);
    if (!tex) {
      tex = decalTexture(kind);
      this.decalTexs.set(kind, tex);
      this.ownedTexs.push(tex);
    }
    const isBlood = kind === 'blood_splatter' || kind === 'blood_drag';
    mat = new THREE.MeshStandardMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      roughness: isBlood ? 0.24 : 0.88,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    this.decalMats.set(kind, mat);
    this.ownedMats.push(mat);
    return mat;
  }

  private addDecal(x: number, y: number, z: number, w: number, h: number, rx: number, ry: number, kind: DecalKind, zone: ZoneId): void {
    const geo = new THREE.PlaneGeometry(w, h);
    this.ownedGeos.push(geo);
    const m = new THREE.Mesh(geo, this.getDecalMat(kind));
    m.position.set(x, y, z);
    // Zemin decallerinde XYZ Euler yerine düz yatay rotasyon (dik havaya kalkmayı önler)
    if (Math.abs(rx + Math.PI / 2) < 0.01) {
      m.rotation.set(-Math.PI / 2, 0, ry);
    } else {
      m.rotation.set(rx, ry, 0);
    }
    m.receiveShadow = true;
    (this.zoneGroups.get(zone) ?? this.scene).add(m);
  }

  /** Duvar dibi koyu nem/süpürgelik şeritleri ve 6 türde yüzey kıran decaller. */
  private buildArchitecturalPolish(): void {
    const db = this.mats.dampBase;

    // 1) Ana odalarda koyu nem/süpürgelik şeritleri (static batch ile sıfır ekstra draw-call)
    this.buildZone = 'checkpoint';
    this.decor(0, 0.16, 3.84, 9.8, 0.32, 0.05, db);
    this.decor(-4.84, 0.16, 1.65, 0.05, 0.32, 4.4, db);

    this.buildZone = 'corridor';
    // Kol B batı süpürgeliği yalnızca batı duvarı boyunca (Z=-10.85..-0.95); Kol A zeminini kesmez!
    this.decor(11.14, 0.16, -5.9, 0.05, 0.32, 9.9, db);
    this.decor(14.86, 0.16, -4.0, 0.05, 0.32, 13.6, db);
    // Kol A kuzey ve güney duvar dipleri
    this.decor(8.05, 0.16, -0.86, 5.8, 0.32, 0.05, db);
    this.decor(10.0, 0.16, 2.86, 9.7, 0.32, 0.05, db);

    this.buildZone = 'generator';
    this.decor(13.0, 0.16, -17.85, 7.6, 0.32, 0.05, db);
    this.decor(16.84, 0.16, -14.5, 0.05, 0.32, 7.0, db);

    this.buildZone = 'warehouse';
    this.decor(5.84, 0.16, -15.0, 0.05, 0.32, 21.8, db);
    this.decor(-5.84, 0.16, -15.0, 0.05, 0.32, 21.8, db);

    this.buildZone = 'lab';
    // Süpürgelikler yalnızca dolu duvarlarda — açıklıkta kesilir
    this.decor(-5.84, 0.16, -29.5, 0.05, 0.32, 6.8, db);
    this.decor(-5.84, 0.16, -38.5, 0.05, 0.32, 6.8, db);
    this.decor(9.84, 0.16, -34.0, 0.05, 0.32, 15.6, db);
    this.decor(2.0, 0.16, -41.84, 15.6, 0.32, 0.05, db);
    this.decor(3.86, 0.16, -27.55, 0.04, 0.32, 2.8, db);
    this.decor(4.14, 0.16, -27.55, 0.04, 0.32, 2.8, db);
    this.decor(3.86, 0.16, -37.0, 0.04, 0.32, 9.6, db);
    this.decor(4.14, 0.16, -37.0, 0.04, 0.32, 9.6, db);

    this.buildZone = 'evac';
    this.decor(-15.84, 0.24, -52.1, 0.06, 0.48, 7.6, db);
    this.decor(7.84, 0.24, -52.1, 0.06, 0.48, 7.6, db);
    this.decor(-4.0, 0.24, -55.84, 23.6, 0.48, 0.06, db);

    // 2) 6 Decal türü (kan, sürüklenme izi, pas akıntısı, kir lekesi, mermi delikleri, biyoteklike stencil)
    const F = -Math.PI / 2;
    this.addDecal(-1.2, 0.012, -2.1, 1.4, 1.1, F, 0.3, 'blood_splatter', 'checkpoint');
    this.addDecal(0.8, 0.012, -1.6, 1.8, 0.85, F, 0.9, 'grime_stain', 'checkpoint');
    this.addDecal(4.85, 1.92, -2.2, 1.05, 1.05, 0, -Math.PI / 2, 'biohazard_stencil', 'checkpoint');
    this.addDecal(-4.84, 1.45, 2.2, 0.9, 0.9, 0, Math.PI / 2, 'bullet_holes', 'checkpoint');

    this.addDecal(13.0, 0.012, -6.5, 2.2, 0.9, F, Math.PI / 2, 'blood_drag', 'corridor');
    this.addDecal(14.84, 1.75, -2.5, 1.4, 1.8, 0, -Math.PI / 2, 'rust_leak', 'corridor');

    this.addDecal(11.6, 0.012, -15.6, 2.1, 1.8, F, 0.4, 'grime_stain', 'generator');
    this.addDecal(15.2, 0.012, -16.8, 1.5, 1.3, F, 0.8, 'grime_stain', 'generator');
    this.addDecal(16.82, 1.6, -15.0, 1.5, 1.8, 0, -Math.PI / 2, 'rust_leak', 'generator');

    this.addDecal(-0.5, 0.012, -8.4, 1.9, 1.5, F, 0.2, 'blood_splatter', 'warehouse');
    this.addDecal(2.6, 0.012, -15.5, 2.4, 1.0, F, 1.2, 'blood_drag', 'warehouse');
    this.addDecal(5.84, 1.8, -12.0, 1.4, 1.8, 0, -Math.PI / 2, 'rust_leak', 'warehouse');
    this.addDecal(5.84, 1.4, -19.2, 1.0, 1.0, 0, -Math.PI / 2, 'bullet_holes', 'warehouse');
    this.addDecal(-5.84, 1.65, -18.5, 1.2, 1.2, 0, Math.PI / 2, 'biohazard_stencil', 'warehouse');

    this.addDecal(-1.0, 0.012, -33.2, 1.7, 1.4, F, -0.4, 'blood_splatter', 'lab');
    this.addDecal(2.0, 0.012, -36.0, 1.6, 0.9, F, 0.7, 'blood_drag', 'lab');
    this.addDecal(9.84, 1.5, -35.0, 0.95, 0.95, 0, -Math.PI / 2, 'bullet_holes', 'lab');

    this.addDecal(1.6, 2.1, -55.82, 2.2, 2.0, 0, 0, 'rust_leak', 'evac');
    this.addDecal(-1.5, 0.014, -50.6, 2.0, 1.5, F, 0.5, 'blood_splatter', 'evac');
    this.addDecal(-12.8, 1.6, -47.82, 1.15, 1.15, 0, 0, 'biohazard_stencil', 'evac');
    this.addDecal(3.2, 1.4, -55.82, 1.1, 1.1, 0, 0, 'bullet_holes', 'evac');
  }

  private buildInfected(): void {
    const spawns: [number, number, number, number, InfectedType, string][] = [
      // Bölüm 1: Bakım koridorundaki ilk karşılaşma (güvenli mesafe)
      [12.8, -8.8, 0, 0, 'slow', 'corridor_first'],
      // Bölüm 2-3: Depo (çatlak cam arkası + iki rota)
      [-0.4, -7.2, 0, 0, 'slow', 'wh_glass'],         // Cam arkasındaki doktor (ikonik açılış)
      [3.2, -16.8, 0.1, 0, 'heavy', 'wh_main'],       // Ana yükleme koridoru: Dayanıklı
      [-3.5, -13.5, -0.3, 1, 'fast', 'wh_service'],   // Dar servis yolu: Hızlı #1
      [-3.2, -20.5, 0.2, 2, 'fast', 'wh_service'],    // Dar servis yolu: Hızlı #2
      // Bölüm 4: Araştırma Kanadı (Çığlıkçı + çığlık kesilmezse uyanacak 2 destek + izole oda)
      [-1.2, -34.5, 0.4, 2, 'screamer', 'lab_screamer'],
      [-3.8, -39.5, 0.2, 0, 'slow', 'lab_reinforce'],
      [2.4, -31.2, -0.4, 1, 'fast', 'lab_reinforce'],
      [7.4, -36.5, 0.3, 1, 'fast', 'lab_iso'],
      // Bölüm 7: Karantina İhlali (uzak koridorlardan yaklaşır, oyuncu bakarken aniden doğmaz)
      [-10.2, -36.5, 0.1, 1, 'fast', 'breach'],
      [-11.8, -14.5, 0.0, 0, 'heavy', 'breach'],
      // Bölüm 8: Tahliye Yükleme Rampası (yalnızca gürültülü kapı açılınca uyanır)
      [2.6, -50.2, 0.2, 0, 'heavy', 'evac_guard'],
      [-2.2, -50.6, -0.2, 1, 'fast', 'evac_guard'],
    ];
    spawns.forEach(([x, z, yaw, v, type, tag], i) => {
      const inf = new Infected(i, x, z, yaw, v, type);
      this.infected.push(inf);
      this.scene.add(inf.root);
      if (tag === 'corridor_first') this.corridorEnemyIdx = i;
      if (tag === 'lab_screamer') this.labScreamerIdx = i;
      if (tag === 'lab_reinforce') this.labReinforceIndices.push(i);
      if (tag === 'breach') this.breachEnemyIndices.push(i);
      if (tag === 'evac_guard') this.evacGuardIndices.push(i);
    });
  }

  private makePickupBox(pos: THREE.Vector3, _accentHex: number, bodyHex: number): THREE.Group {
    const g = new THREE.Group();
    const bGeo = new THREE.BoxGeometry(0.30, 0.14, 0.20);
    const bMat = new THREE.MeshStandardMaterial({ color: bodyHex, roughness: 0.62, metalness: 0.22 });
    this.ownedGeos.push(bGeo);
    this.ownedMats.push(bMat);
    const body = new THREE.Mesh(bGeo, bMat);
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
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
    if (this.campaign.fusePicked && this.spareFuseGlb) this.spareFuseGlb.visible = false;
    this.updateGeneratorScreen();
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
    const mount = (source: THREE.Group) => {
      const model = source.clone(true);
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const maxHorizontal = Math.max(size.x, size.z, 0.001);
      const scale = 0.56 / maxHorizontal;
      model.scale.setScalar(scale);
      model.updateMatrixWorld(true);
      const scaledBox = new THREE.Box3().setFromObject(model);
      const center = scaledBox.getCenter(new THREE.Vector3());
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
        const cloneMat = (m: THREE.Material) => {
          const sm = m.clone() as THREE.MeshStandardMaterial;
          if (sm && (sm.emissiveMap || (sm.emissive && (sm.emissive.r + sm.emissive.g + sm.emissive.b) > 0))) {
            this.boomboxEmissiveMats.push(sm);
          }
          return sm;
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(cloneMat) : cloneMat(mesh.material);
      });
      this.boomboxWrapper = wrapper;
      this.scene.add(wrapper);
      this.boomboxLoaded = true;
      this.setBoomBoxLit(this.powerOn);
    };

    if (cachedBoomboxScene) {
      mount(cachedBoomboxScene);
      return;
    }
    const loader = new GLTFLoader();
    loader.load(
      './models/BoomBox.glb',
      (gltf) => {
        cachedBoomboxScene = gltf.scene;
        mount(cachedBoomboxScene);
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
    // Jeneratör açılınca yalnızca depo bölgesindeki enfekteler uyanır (araştırma & tahliye erken uyanmaz)
    this.infected.slice(1, 5).forEach((inf, i) => inf.wake(i * 0.9));
  }

  /** Araştırma kanadı çığlıkçısı çığlığını tamamlarsa çevredeki destek düşmanları uyandırır. */
  wakeLabReinforcements(): void {
    for (const idx of this.labReinforceIndices) {
      this.infected[idx]?.wake(0.15);
    }
  }

  /** Oyuncu konumuna göre depo girişi, araştırma çıkışı ve tahliye öncesi otomatik kayıtlarını tetikler. */
  checkAutoSaveZones(x: number, z: number): void {
    if (this.powerOn && !this.savedCheckpoints.has('warehouse_entry') && x > -6 && x < 6 && z < -5.2 && z > -25) {
      this.savedCheckpoints.add('warehouse_entry');
      this.events.onCheckpointReached?.('warehouse_entry');
    }
    if (this.elevatorCalled && !this.savedCheckpoints.has('research_exit') && x < -6.8 && z < -28 && z > -42) {
      this.savedCheckpoints.add('research_exit');
      this.events.onCheckpointReached?.('research_exit');
    }
    if (this.campaign.dataChoice !== null && !this.savedCheckpoints.has('pre_evac') && z < -42.5 && z > -48) {
      this.savedCheckpoints.add('pre_evac');
      this.events.onCheckpointReached?.('pre_evac');
    }
  }

  /** Otomatik kayıt için dünya durumunu döndürür. */
  getWorldState() {
    return {
      terminalUsed: this.terminalUsed,
      powerOn: this.powerOn,
      logRead: this.logRead,
      elevatorCalled: this.elevatorCalled,
      shortcutOpened: this.shortcutOpened,
      loadingDoorOpened: this.loadingDoorOpened,
      quietDoorOpened: this.quietDoorOpened,
      usedInteractables: this.interactables.filter((i) => i.used).map((i) => i.id),
      campaign: { ...this.campaign, logsFound: [...this.campaign.logsFound] },
    };
  }

  /** Kayıt yüklenirken kapıları, ışıkları, bulmacaları ve toplanan eşyaları tutarlı biçimde geri yükler. */
  applyWorldState(wd: {
    terminalUsed: boolean;
    powerOn: boolean;
    logRead: boolean;
    elevatorCalled: boolean;
    shortcutOpened: boolean;
    loadingDoorOpened: boolean;
    quietDoorOpened: boolean;
    usedInteractables: string[];
    campaign?: CampaignState;
  }): void {
    const restored = sanitizeCampaignState(wd.campaign, wd);
    Object.assign(this.campaign, restored);
    this.terminalUsed = this.campaign.terminalUsed;
    this.powerOn = this.campaign.powerOn;
    this.logRead = this.campaign.logRead;
    this.elevatorCalled = this.campaign.elevatorCalled;
    this.shortcutOpened = this.campaign.shortcutOpened;
    this.loadingDoorOpened = this.campaign.loadingDoorOpened;
    this.quietDoorOpened = this.campaign.quietDoorOpened;
    this.evacRoute = this.campaign.evacRoute;

    if (this.powerOn) {
      this.leverPivot.rotation.x = -0.55;
      this.genLeverAnim = 1;
      this.genLeverTarget = 1;
      if (this.genGlbLeverPivot) this.genGlbLeverPivot.rotation.x = 1.52;
      this.genBeaconMat.emissive.setHex(0x28ff70);
      for (const bm of this.genGlbBeaconMats) bm.emissive.setHex(0x28ff70);
      this.enableDepotEntry();
      this.setBoomBoxLit(true);
      if (this.campaign.circuitMode === 'both' || this.campaign.circuitMode === 'lights') {
        this.seqIndex = this.warehouseLamps.length;
        for (const wl of this.warehouseLamps) {
          wl.on = true;
          wl.light.intensity = wl.targetIntensity;
          wl.fixtureMat.emissiveIntensity = 1.85;
        }
      }
      this.savedCheckpoints.add('warehouse_entry');
    }
    if (this.campaign.freightRerouted) {
      this.freightAnimActive = false;
      this.freightAnimT = 5.0;
      this.setFreightCratePose(-3.25, 0.85);
      if (this.freightLampMat) this.freightLampMat.emissive.setHex(0x30ff80);
      this.updateFreightScreen('open');
      this.researchDoor.setLocked(false);
      this.updateResearchDoorIndicator(true);
    }
    this.renderVentScreen();
    if (this.elevatorCalled) {
      this.labExitDoor.setLocked(false);
      this.savedCheckpoints.add('research_exit');
    }
    if (isWestHazardCleared(this.campaign)) {
      if (this.campaign.waterDrained && this.westWaterMesh) this.westWaterMesh.visible = false;
      if (this.westSparkLight) this.westSparkLight.intensity = 0;
      this.dataCenterDoor.setLocked(false);
    }
    if (this.campaign.dataChoice !== null) {
      this.savedCheckpoints.add('pre_evac');
    }
    if (this.campaign.breachCleared) {
      this.breachDoor.setLocked(false);
    }
    if (this.shortcutOpened) this.shortcutDoor.setLocked(false);
    if (this.loadingDoorOpened) {
      this.loadingBayDoor.setLocked(false);
      this.evacRoute = 'loud';
    }
    if (this.quietDoorOpened) {
      this.quietBypassDoor.setLocked(false);
      if (!this.loadingDoorOpened) this.evacRoute = 'quiet';
    }

    const usedSet = new Set(wd.usedInteractables);
    for (const it of this.interactables) {
      if (usedSet.has(it.id)) {
        it.used = true;
        if (it.mesh) it.mesh.visible = false;
      }
    }
    if (this.campaign.fusePicked && this.spareFuseGlb) this.spareFuseGlb.visible = false;
    if (this.campaign.fusePicked && this.fuseStatusLedMat) {
      this.fuseStatusLedMat.emissive.setHex(0x663310);
      this.fuseStatusLedMat.emissiveIntensity = 0.55;
    }
    this.updateGeneratorScreen();
    this.renderTerminalScreen();
  }

  attachGlbToAll(): void {
    for (const inf of this.infected) inf.tryAttachGlb();
  }

  /** 12 jeneratör odası GLB modelini ilgili odalara yerleştirir (çarpışma/etkileşim korunur). */
  attachGeneratorProps(): number {
    if (this.genPropsAttached || !isGeneratorPropsLoaded()) return 0;
    const envMap = this.mats.steel.envMap ?? null;
    const genZone = this.zoneGroups.get('generator') ?? this.scene;
    const corrZone = this.zoneGroups.get('corridor') ?? this.scene;

    const place = (
      file: Parameters<typeof cloneGeneratorProp>[0],
      x: number,
      targetY: number,
      z: number,
      parent: THREE.Object3D,
      opts?: { ry?: number; scale?: number; align?: 'bottom' | 'top' | 'none' },
    ): THREE.Group | null => {
      const obj = cloneGeneratorProp(file, envMap);
      if (!obj) return null;
      if (opts?.ry) obj.rotation.y = opts.ry;
      if (opts?.scale) obj.scale.setScalar(opts.scale);
      obj.updateMatrixWorld(true);
      if (opts?.align === 'bottom' || opts?.align === undefined) {
        const b = new THREE.Box3().setFromObject(obj);
        obj.position.set(x, targetY - b.min.y, z);
      } else if (opts?.align === 'top') {
        const b = new THREE.Box3().setFromObject(obj);
        obj.position.set(x, targetY - b.max.y, z);
      } else {
        obj.position.set(x, targetY, z);
      }
      parent.add(obj);
      this.generatorPropRoots.push(obj);
      return obj;
    };

    const placed: (THREE.Group | null)[] = [];
    const gx = 13.0, gz = -16.52, pz = -14.77;
    // 07 Emniyet Platformu + 03 Dizel Jeneratör (arka duvara ~25.5 cm boşluk)
    const plat = place('07_Emniyet_Platformu.glb', gx, 0.0, gz, genZone, { align: 'none' });
    placed.push(plat);
    placed.push(place('03_Dizel_Jenerator.glb', gx, 0.36, gz, genZone));

    // 08 Egzoz Borusu (x2, tavana tam bağlı)
    const exL = place('08_Egzoz_Borusu.glb', gx - 0.6, 1.92, gz - 0.2, genZone);
    const exR = place('08_Egzoz_Borusu.glb', gx + 0.6, 1.92, gz - 0.2, genZone);
    if (exL) exL.scale.y = 1.05;
    if (exR) exR.scale.y = 1.05;
    placed.push(exL, exR);

    // 09 Tepe İkaz Lambası (Beacon malzemesini klonla → canlı kırmızıdan canlı yeşile geçer)
    const beaconObj = place('09_Tepe_Ikaz.glb', gx, 1.94, gz + 0.2, genZone);
    if (beaconObj) {
      beaconObj.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if (m.name === 'Beacon' || m.name.toLowerCase().includes('beacon')) {
          const base = m.material as THREE.MeshStandardMaterial;
          if (base?.isMeshStandardMaterial) {
            const cm = base.clone();
            cm.color.setHex(this.powerOn ? 0x18aa48 : 0xaa1810);
            cm.emissive = new THREE.Color(this.powerOn ? 0x22ee66 : 0xff2210);
            cm.emissiveIntensity = 1.35;
            m.material = cm;
            this.genGlbBeaconMats.push(cm);
          }
        }
      });
    }
    placed.push(beaconObj);

    // 04 Şalter Konsolu — align: 'none' ile zemine tam oturur; sabit kol üçgenleri silinip gerçek milde dönen pivot kurulur
    const consoleObj = place('04_Salter_Konsolu.glb', 13.0, 0.0, pz, genZone, { align: 'none' });
    if (consoleObj) {
      const lev = consoleObj.getObjectByName('Lever');
      const gmMesh = consoleObj.getObjectByName('04_Salter_Konsolu_Gunmetal') as THREE.Mesh | undefined;
      let armMat: THREE.Material = this.mats.steelDark;
      if (gmMesh?.isMesh && gmMesh.geometry) {
        if (!Array.isArray(gmMesh.material)) armMat = gmMesh.material;
        // Klonlanan geometriden sabit kol üçgenlerini temizle (panel gövdesine ve mile dokunma)
        const geo = gmMesh.geometry.index ? gmMesh.geometry.toNonIndexed() : gmMesh.geometry.clone();
        const posAttr = geo.attributes.position as THREE.BufferAttribute;
        consoleObj.updateMatrixWorld(true);
        gmMesh.updateMatrixWorld(true);
        const invConsole = consoleObj.matrixWorld.clone().invert();
        const toConsole = new THREE.Matrix4().multiplyMatrices(invConsole, gmMesh.matrixWorld);
        const tv = new THREE.Vector3();
        let kept = 0;
        for (let i = 0; i < posAttr.count; i += 3) {
          let inArm = true;
          for (let k = 0; k < 3; k++) {
            tv.fromBufferAttribute(posAttr, i + k).applyMatrix4(toConsole);
            if (!(Math.abs(tv.x) < 0.055 && tv.y > 0.54 && tv.y < 0.72 && tv.z > 0.295)) {
              inArm = false;
              break;
            }
          }
          if (inArm) continue;
          kept += 3;
        }
        if (kept > 0 && kept < posAttr.count) {
          const nextPos = new Float32Array(kept * 3);
          const srcNorm = geo.attributes.normal as THREE.BufferAttribute | undefined;
          const srcUv = geo.attributes.uv as THREE.BufferAttribute | undefined;
          const nextNorm = srcNorm ? new Float32Array(kept * 3) : null;
          const nextUv = srcUv ? new Float32Array(kept * 2) : null;
          let wi = 0;
          for (let i = 0; i < posAttr.count; i += 3) {
            let inArm = true;
            for (let k = 0; k < 3; k++) {
              tv.fromBufferAttribute(posAttr, i + k).applyMatrix4(toConsole);
              if (!(Math.abs(tv.x) < 0.055 && tv.y > 0.54 && tv.y < 0.72 && tv.z > 0.295)) {
                inArm = false;
                break;
              }
            }
            if (inArm) continue;
            for (let k = 0; k < 3; k++) {
              nextPos[wi * 3] = posAttr.getX(i + k);
              nextPos[wi * 3 + 1] = posAttr.getY(i + k);
              nextPos[wi * 3 + 2] = posAttr.getZ(i + k);
              if (nextNorm && srcNorm) {
                nextNorm[wi * 3] = srcNorm.getX(i + k);
                nextNorm[wi * 3 + 1] = srcNorm.getY(i + k);
                nextNorm[wi * 3 + 2] = srcNorm.getZ(i + k);
              }
              if (nextUv && srcUv) {
                nextUv[wi * 2] = srcUv.getX(i + k);
                nextUv[wi * 2 + 1] = srcUv.getY(i + k);
              }
              wi++;
            }
          }
          const cleanGeo = new THREE.BufferGeometry();
          cleanGeo.setAttribute('position', new THREE.BufferAttribute(nextPos, 3));
          if (nextNorm) cleanGeo.setAttribute('normal', new THREE.BufferAttribute(nextNorm, 3));
          if (nextUv) cleanGeo.setAttribute('uv', new THREE.BufferAttribute(nextUv, 2));
          gmMesh.geometry = cleanGeo;
          this.ownedGeos.push(cleanGeo);
        }
        geo.dispose();
      }
      if (lev) {
        this.genGlbLever = lev;
        const pivot = new THREE.Group();
        pivot.position.set(0, 0.565, 0.285); // gerçek mil ekseni
        // Mil ekseninden kırmızı tutamağa uzanan bağlantı kolu
        const armLen = Math.hypot(0.121, 0.130);
        const armGeo = new THREE.BoxGeometry(0.032, armLen, 0.032);
        this.ownedGeos.push(armGeo);
        const armMesh = new THREE.Mesh(armGeo, armMat);
        armMesh.position.set(0, 0.121 * 0.5, 0.130 * 0.5);
        armMesh.rotation.x = Math.atan2(0.130, 0.121);
        pivot.add(armMesh);
        // Kırmızı tutamağı pivota taşı
        lev.parent?.remove(lev);
        lev.position.set(0, 0.121, 0.130);
        pivot.add(lev);
        consoleObj.add(pivot);
        this.genGlbLeverPivot = pivot;
        this.genLeverAnim = this.powerOn ? 1 : 0;
        this.genLeverTarget = this.powerOn ? 1 : 0;
        pivot.rotation.x = this.genLeverAnim * 1.52;
      }
      // Canlı ScreenCanvas'i konsolun Screen düğümü önüne hizala
      const scr = consoleObj.getObjectByName('Screen');
      if (scr && this.genScreenMesh) {
        consoleObj.updateMatrixWorld(true);
        const sb = new THREE.Box3().setFromObject(scr);
        const sc = sb.getCenter(new THREE.Vector3());
        this.genScreenMesh.position.set(sc.x, sc.y, sb.max.z + 0.012);
      }
    }
    placed.push(consoleObj);

    // 05 Aydınlatma Panosu, 06 Kapı Panosu — align: 'none' ile zemine tam oturur
    placed.push(place('05_Aydinlatma_Panosu.glb', 11.2, 0.0, pz, genZone, { align: 'none' }));
    placed.push(place('06_Kapi_Panosu.glb', 14.8, 0.0, pz, genZone, { align: 'none' }));
    // İki ayrı devre etiketi kullanıldığından üst üste binen 11_Devre_Tabelasi gizli/kaldırılır

    // 01 Yakıt Varili + 02 Atık Varili (batı yan duvar köşesi)
    placed.push(place('01_Yakit_Varili.glb', 9.65, 0.0, -16.65, genZone));
    placed.push(place('02_Atik_Varili.glb', 9.65, 0.0, -15.85, genZone, { ry: 0.7 }));

    // 10 Tavan Armatürü (x2 tavana yaslı; arka armatür egzoz borularından uzaklaştırıldı: Z=-15.55)
    placed.push(place('10_Tavan_Armaturu.glb', 13.0, 3.80, -13.2, genZone, { align: 'top' }));
    placed.push(place('10_Tavan_Armaturu.glb', 13.0, 3.80, -15.55, genZone, { align: 'top' }));

    // 12 Yedek Sigorta (Bakım koridorundaki göğüs hizası sigorta panosu içine oturur)
    const fuseGlb = place('12_Yedek_Sigorta.glb', 11.24, 1.27, -7.8, corrZone, { scale: 1.9, ry: Math.PI / 2 });
    if (fuseGlb) {
      this.spareFuseGlb = fuseGlb;
      fuseGlb.visible = !this.campaign.fusePicked;
      if (this.spareFusePlaceholder) this.spareFusePlaceholder.visible = false;
      const it = this.interactables.find((i) => i.id === 'spare_fuse');
      if (it) it.mesh = fuseGlb;
    }
    placed.push(fuseGlb);

    const count = placed.filter(Boolean).length;
    if (count > 0) {
      this.genPropsAttached = true;
      if (this.genPlaceholderGroup) this.genPlaceholderGroup.visible = false;
    }
    this.updateGeneratorScreen();
    return count;
  }

  /** Blender 5.2 mühimmat/sağlık çantası ve sigorta yuvası modellerini tüm haritada yerleştirir. */
  attachMaintenanceProps(): number {
    if (this.maintPropsAttached || !isMaintenancePropsLoaded()) return 0;
    const envMap = this.mats.steel.envMap ?? null;
    const corrZone = this.zoneGroups.get('corridor') ?? this.scene;
    const cpZone = this.zoneGroups.get('checkpoint') ?? this.scene;
    const whZone = this.zoneGroups.get('warehouse') ?? this.scene;
    const labZone = this.zoneGroups.get('lab') ?? this.scene;
    const westZone = this.zoneGroups.get('west') ?? this.scene;
    const dcZone = this.zoneGroups.get('datacenter') ?? this.scene;
    let count = 0;

    const swapPickup = (
      id: string,
      file: Parameters<typeof cloneMaintenanceProp>[0],
      x: number,
      surfaceY: number,
      z: number,
      parent: THREE.Object3D,
      ry = 0,
      scale = 1,
      opts?: Parameters<typeof cloneMaintenanceProp>[2],
    ) => {
      const it = this.interactables.find((i) => i.id === id);
      const glb = cloneMaintenanceProp(file, envMap, opts);
      if (!it || !glb) return;
      glb.rotation.y = ry;
      glb.scale.setScalar(scale);
      glb.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(glb);
      glb.position.set(x, surfaceY - b.min.y, z);
      glb.visible = !it.used;
      if (it.mesh) it.mesh.visible = false;
      parent.add(glb);
      this.maintenancePropRoots.push(glb);
      it.mesh = glb;
      count++;
    };

    const genericAmmo = { genericAmmoLabel: true };
    const darkMed = { darkMedkit: true };

    // Güvenlik noktası (9mm başlangıç kutusu)
    swapPickup('ammo_desk', 'ammo_box.glb', 0.22, 0.62, -3.42, cpZone, 0.18);
    // Bakım koridoru servis arabası üstü (duvara yaslı tezgah Y=0.84)
    swapPickup('ammo_corridor', 'ammo_box.glb', 11.86, 0.84, -4.34, corrZone, Math.PI / 2, 1, genericAmmo);
    swapPickup('medkit_corridor', 'medkit_case.glb', 11.86, 0.84, -4.86, corrZone, Math.PI / 2, 1, darkMed);
    // Depo, Laboratuvar Hazırlık Odası, Batı Bakım ve Veri Merkezi mühimmat/sağlık modelleri
    swapPickup('wh_ammo', 'ammo_box.glb', -3.8, 0.0, -23.0, whZone, -0.22, 1, genericAmmo);
    swapPickup('lab_medkit', 'medkit_case.glb', 9.15, 0.945, -33.6, labZone, -Math.PI / 2, 1, darkMed);
    swapPickup('mnt_ammo', 'ammo_box.glb', -12.6, 0.0, -16.5, westZone, 0.35, 1, genericAmmo);
    swapPickup('mnt_medkit', 'medkit_case.glb', -12.6, 0.0, -4.2, westZone, -0.28, 1, darkMed);
    swapPickup('dc_ammo', 'ammo_box.glb', -16.8, 0.0, -32.6, dcZone, 0.15, 1, genericAmmo);
    swapPickup('dc_medkit', 'medkit_case.glb', -16.8, 0.0, -23.4, dcZone, -0.4, 1, darkMed);

    // Duvara monte açık sigorta yuvası (tek parça sigorta panosu içinde göğüs hizası)
    const holder = cloneMaintenanceProp('fuse_holder.glb', envMap);
    if (holder) {
      holder.rotation.y = Math.PI / 2;
      holder.updateMatrixWorld(true);
      const hb = new THREE.Box3().setFromObject(holder);
      holder.position.set(11.17 - hb.min.x, 1.22 - hb.min.y, -7.8);
      corrZone.add(holder);
      this.maintenancePropRoots.push(holder);
      count++;
    }

    if (count > 0) this.maintPropsAttached = true;
    return count;
  }

  /** Depodaki pompalı ve laboratuvardaki hafif makineli noktalarını gerçek dünya modelleriyle değiştirir. */
  attachWeaponWorldModels(): boolean {
    let any = false;
    any = this.attachShotgunWorldModel() || any;
    if (!this.smgWorldAttached && isWeaponGlbLoaded('smg')) {
      const it = this.interactables.find((i) => i.id === 'weapon_smg');
      if (it && !it.used) {
        const smg = cloneWeaponWorldModel('smg', this.mats);
        if (smg) {
          smg.position.set(7.4, 0.004, -34.0);
          smg.rotation.y = 0.42;
          smg.visible = !it.used;
          if (it.mesh) it.mesh.visible = false;
          (this.zoneGroups.get('lab') ?? this.scene).add(smg);
          this.maintenancePropRoots.push(smg);
          it.mesh = smg;
          this.smgWorldAttached = true;
          any = true;
        }
      } else if (it?.used) {
        if (it.mesh) it.mesh.visible = false;
        this.smgWorldAttached = true;
      }
    }
    return any;
  }

  /** Depodaki pompalı alım noktasını el/kol olmayan gerçek S7 pompalı dünya modeliyle değiştirir. */
  attachShotgunWorldModel(): boolean {
    if (this.shotgunWorldAttached || !isWeaponGlbLoaded('shotgun')) return false;
    const it = this.interactables.find((i) => i.id === 'weapon_shotgun');
    if (!it) return false;
    if (it.used) {
      if (it.mesh) it.mesh.visible = false;
      this.shotgunWorldAttached = true;
      return false;
    }
    const gun = cloneWeaponWorldModel('shotgun', this.mats);
    if (!gun) return false;
    gun.position.set(4.85, 0.825, -14.2);
    gun.rotation.y = 0.24;
    gun.visible = true;
    if (it.mesh) it.mesh.visible = false;
    (this.zoneGroups.get('warehouse') ?? this.scene).add(gun);
    this.maintenancePropRoots.push(gun);
    it.mesh = gun;
    this.shotgunWorldAttached = true;
    return true;
  }

  applyGraphicsProfile(profile: GraphicsProfile): void {
    const eq: EffectsQuality = profile === 'low' ? 'low' : profile === 'high' ? 'high' : 'medium';
    this.applyEffectsQuality(eq);
  }

  applyEffectsQuality(quality: EffectsQuality, shadowsOn?: boolean): void {
    this.effectScale = quality === 'low' ? 0.35 : quality === 'high' ? 1.0 : 0.7;
    this.activePoolCount = quality === 'low' ? 4 : quality === 'high' ? 8 : 6;
    if (this.rainPoints) {
      const activeVerts = Math.max(40, Math.round(this.rainCount * this.effectScale)) * 2;
      this.rainPoints.geometry.setDrawRange(0, activeVerts);
    }
    if (this.evacDaylight && shadowsOn !== undefined) {
      this.evacDaylight.castShadow = shadowsOn;
    }
    const conesOn = quality !== 'low';
    for (const c of this.lightCones) {
      c.mesh.visible = conesOn && c.vl.current > 0.05;
    }
  }

  /** 64x64 GPU ısınma karesi için darbe/kan/kıvılcım sprite'larını geçici görünür yapar. */
  setWarmupState(on: boolean): void {
    const texs = [this.dustTex, this.bloodTex, this.sparkTex];
    for (let i = 0; i < 3; i++) {
      const sp = this.particlePool[i];
      if (!sp) continue;
      if (on) {
        (sp.material as THREE.SpriteMaterial).map = texs[i];
        (sp.material as THREE.SpriteMaterial).opacity = 0.9;
        sp.scale.setScalar(0.15);
        sp.position.set(i * 0.15, 1.5, -1.8);
        sp.visible = true;
      } else {
        sp.visible = false;
      }
    }
  }

  getWarmupTextures(): THREE.Texture[] {
    const out: THREE.Texture[] = [this.dustTex, this.bloodTex, this.sparkTex];
    if (this.termScreen) out.push(this.termScreen.texture);
    if (this.genScreen) out.push(this.genScreen.texture);
    if (this.ventScreen) out.push(this.ventScreen.texture);
    for (const inf of this.infected) {
      inf.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !m.material) return;
        const ml = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of ml) {
          const s = mat as THREE.MeshStandardMaterial;
          if (!s) continue;
          if (s.map) out.push(s.map);
          if (s.normalMap) out.push(s.normalMap);
          if (s.roughnessMap) out.push(s.roughnessMap);
          if (s.aoMap) out.push(s.aoMap);
        }
      });
    }
    return out;
  }

  spawnImpact(pos: THREE.Vector3, kind: 'wall' | 'blood'): void {
    const base = kind === 'blood' ? 10 : 6;
    const count = Math.max(2, Math.round(base * this.effectScale));
    const tex = kind === 'blood' ? this.bloodTex : Math.random() < 0.5 ? this.sparkTex : this.dustTex;
    for (let i = 0; i < count; i++) {
      const s = this.particlePool[this.particleCursor++ % this.particlePool.length];
      if (!s) break;
      const mat = s.material as THREE.SpriteMaterial;
      if (mat.map !== tex) {
        mat.map = tex;
        mat.needsUpdate = true;
      }
      mat.opacity = 0.95;
      const sz = kind === 'blood' ? 0.12 + Math.random() * 0.14 : 0.08 + Math.random() * 0.1;
      s.scale.setScalar(sz);
      s.position.copy(pos);
      s.visible = true;
      const existingIdx = this.particles.findIndex((p) => p.mesh === s);
      if (existingIdx >= 0) this.particles.splice(existingIdx, 1);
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

    // Jeneratör kolu mekanik iniş animasyonu (~0.5 saniyede gerçek mil çevresinde oturur)
    if (this.genGlbLeverPivot && this.genLeverAnim !== this.genLeverTarget) {
      if (this.genLeverAnim < this.genLeverTarget) {
        this.genLeverAnim = Math.min(this.genLeverTarget, this.genLeverAnim + dt * 2.0);
      } else {
        this.genLeverAnim = Math.max(this.genLeverTarget, this.genLeverAnim - dt * 2.0);
      }
      const u = this.genLeverAnim;
      const ease = u * u * (3 - 2 * u);
      this.genGlbLeverPivot.rotation.x = ease * 1.52;
    }

    // Raylı vinç yük yönlendirme animasyonu (~5.0 sn: ikaz -> kaldır -> sola Hat-B'ye taşı -> indir)
    if (this.freightAnimActive) {
      this.freightAnimT += dt;
      const t = this.freightAnimT;
      const smooth = (a: number, b: number, v: number) => {
        const u = Math.max(0, Math.min(1, (v - a) / (b - a)));
        return u * u * (3 - 2 * u);
      };
      if (this.freightLampMat) {
        this.freightLampMat.emissiveIntensity = 1.1 + 0.9 * (0.5 + 0.5 * Math.sin(time * 16.0));
      }
      let cx = 0;
      let cy = 0.85;
      if (t < 0.4) {
        this.updateFreightScreen('lifting');
      } else if (t < 1.8) {
        cy = 0.85 + smooth(0.4, 1.8, t) * 1.20;
        this.updateFreightScreen('lifting');
      } else if (t < 3.8) {
        cy = 2.05;
        cx = -3.25 * smooth(1.8, 3.8, t);
        this.updateFreightScreen('moving');
      } else if (t < 5.0) {
        cx = -3.25;
        cy = 2.05 - smooth(3.8, 5.0, t) * 1.20;
        this.updateFreightScreen('moving');
      } else {
        cx = -3.25;
        cy = 0.85;
        this.freightAnimActive = false;
        this.campaign.freightRerouted = true;
        if (this.freightLampMat) {
          this.freightLampMat.emissive.setHex(0x30ff80);
          this.freightLampMat.emissiveIntensity = 1.4;
        }
        this.researchDoor.setLocked(false);
        this.updateResearchDoorIndicator(true);
        this.updateFreightScreen('open');
        this.events.onCampaignNotice?.('Yük Hat-B’ye indirildi! Araştırma Kanadı kapısı açıldı.', 3.8);
        this.events.onCampaignChanged?.();
      }
      this.setFreightCratePose(cx, cy);
    }

    // Jeneratör sonrası sıralı depo ışıkları
    if (this.powerOn && this.seqIndex < this.warehouseLamps.length) {
      this.seqTimer -= dt;
      if (this.seqTimer <= 0) {
        const wl = this.warehouseLamps[this.seqIndex++];
        wl.on = true;
        wl.light.intensity = wl.targetIntensity;
        wl.fixtureMat.emissiveIntensity = 1.85;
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

    // Dinamik oda ışık havuzu: histerezisli mesafe sıralaması (hızlı dönüşlerde ışık titremesini önler)
    const refX = actors[0]?.x ?? 0;
    const refZ = actors[0]?.z ?? 0;

    // HDRI ortam ışığı: iç mekân 0.35, dış yağmurlu rampa 0.75 yumuşak geçiş
    const targetEnv = refZ < -48.0 ? 0.75 : 0.35;
    this.scene.environmentIntensity = THREE.MathUtils.lerp(
      this.scene.environmentIntensity,
      targetEnv,
      Math.min(1, dt * 3.0),
    );

    // Volumetric ışık konisi parlaklık ve toz animasyonu
    const conesOn = this.effectScale > 0.5;
    for (const c of this.lightCones) {
      const on = conesOn && c.vl.current > 0.05;
      c.mesh.visible = on;
      if (on) {
        c.mat.uniforms.uOpacity.value = Math.min(0.085, 0.016 * c.vl.current);
        c.mat.uniforms.uTime.value = time + c.vl.seed;
      }
    }

    // Su basmış elektrik odası hareketli normal-map su shader'ı ve kıvılcım titreşimi
    const hazardActive = !isWestHazardCleared(this.campaign);
    if (this.westWaterMat && this.westWaterMesh?.visible) {
      this.westWaterMat.uniforms.uTime.value = time;
      this.westWaterMat.uniforms.uSpark.value = hazardActive ? 1.0 : 0.0;
    }
    if (this.westSparkLight && hazardActive) {
      const arc = Math.sin(time * 24.0) * Math.sin(time * 17.3);
      this.westSparkLight.intensity = arc > 0.65 ? 5.2 : 1.4;
    }

    // Kapalı opak kapı arkasındaki ve uzak odalardaki statik çizimleri gizle (gözlem camlı odalar korunur)
    const dcGrp = this.zoneGroups.get('datacenter');
    if (dcGrp) dcGrp.visible = !this.dataCenterDoor.locked || this.dataCenterDoor.open > 0.01 || refX < -12.5;
    const genGrp = this.zoneGroups.get('generator');
    if (genGrp) genGrp.visible = refX > 3.5 || refZ > -19;
    const evacGrp = this.zoneGroups.get('evac');
    if (evacGrp) evacGrp.visible = refZ < -35 || !this.breachDoor.locked || this.breachDoor.open > 0.01;

    // Uzak odalarda henüz uyanmamış enfektelerin çizimini gizle (root ve screamLight sabit görünür kalır)
    for (const inf of this.infected) {
      if (inf.state === 'dormant') {
        const d2 = (inf.body.x - refX) ** 2 + (inf.body.z - refZ) ** 2;
        inf.setVisualVisible(d2 < 22 * 22);
      } else {
        inf.setVisualVisible(true);
      }
    }

    const lit = this.virtualLamps
      .filter((vl) => vl.current > 0.05)
      .map((vl) => {
        const rawD2 = (vl.pos.x - refX) ** 2 + (vl.pos.z - refZ) ** 2;
        const score = this.prevPoolLamps.has(vl) ? rawD2 - 0.8 : rawD2;
        return { vl, score };
      })
      .sort((a, b) => a.score - b.score);
    this.prevPoolLamps.clear();
    for (let i = 0; i < this.lightPool.length; i++) {
      const pl = this.lightPool[i];
      if (i < this.activePoolCount && i < lit.length) {
        const { vl } = lit[i];
        this.prevPoolLamps.add(vl);
        pl.position.copy(vl.pos);
        pl.color.setHex(vl.color);
        pl.intensity = vl.current;
        pl.distance = vl.dist;
      } else {
        pl.intensity = 0;
      }
    }

    // Yağmur şeritleri animasyonu (yalnızca tahliye bölgesi görünürken güncelle)
    if (this.rainPosAttr && (!evacGrp || evacGrp.visible)) {
      const arr = this.rainPosAttr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 6) {
        let ny = arr[i + 1] - dt * 11.5;
        if (ny < 0.05) ny = 5.1;
        arr[i + 1] = ny;
        arr[i + 4] = ny + 0.36;
      }
      this.rainPosAttr.needsUpdate = true;
    }

    // Havuzlu partiküller (sıfır bellek tahsisi / dispose yok)
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.vel.y -= 8.5 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.material.opacity = Math.max(0, p.life / p.maxLife);
      if (p.life <= 0) {
        p.mesh.visible = false;
        this.particles.splice(i, 1);
      }
    }
  }

  inExitZone(x: number, z: number): boolean {
    if (!canTriggerVictory(this.campaign)) return false;
    const e = this.exitZone;
    return x >= e.minX && x <= e.maxX && z >= e.minZ && z <= e.maxZ;
  }

  dispose(): void {
    this.particles = [];
    for (const sp of this.particlePool) {
      this.scene.remove(sp);
      (sp.material as THREE.Material).dispose();
    }
    this.particlePool = [];

    const sharedMats = new Set<THREE.Material>();
    for (const v of Object.values(this.mats)) {
      if (v && (v as THREE.Material).isMaterial) sharedMats.add(v as THREE.Material);
    }
    const skipRoots = new Set<THREE.Object3D>();
    if (this.boomboxWrapper) skipRoots.add(this.boomboxWrapper);
    for (const gp of this.generatorPropRoots) skipRoots.add(gp);
    for (const inf of this.infected) skipRoots.add(inf.root);
    for (const d of this.doors) skipRoots.add(d.group);

    // Sahneye ait tüm statik/ekran/cam/ışık geometrileri ve paylaşılmayan materyalleri eksiksiz temizle
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    const walk = (obj: THREE.Object3D) => {
      if (skipRoots.has(obj) || (obj as THREE.Camera).isCamera) return;
      const anyObj = obj as { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] };
      if (anyObj.geometry && !disposedGeos.has(anyObj.geometry)) {
        disposedGeos.add(anyObj.geometry);
        anyObj.geometry.dispose();
      }
      if (anyObj.material) {
        const ml = Array.isArray(anyObj.material) ? anyObj.material : [anyObj.material];
        for (const mat of ml) {
          if (mat && !sharedMats.has(mat) && !disposedMats.has(mat)) {
            disposedMats.add(mat);
            mat.dispose();
          }
        }
      }
      for (const ch of obj.children) walk(ch);
    };
    walk(this.scene);

    // BoomBox klon materyallerini serbest bırak (önbellekteki geometri ve dokulara dokunma)
    if (this.boomboxWrapper) {
      this.boomboxWrapper.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !m.material) return;
        const ml = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of ml) {
          if (mat && !sharedMats.has(mat) && !disposedMats.has(mat)) {
            disposedMats.add(mat);
            mat.dispose();
          }
        }
      });
      this.boomboxWrapper = null;
      this.boomboxEmissiveMats = [];
    }

    for (const m of this.genGlbBeaconMats) m.dispose();
    this.genGlbBeaconMats = [];
    this.generatorPropRoots = [];
    this.genGlbLever = null;
    this.genGlbLeverPivot = null;
    this.spareFuseGlb = null;
    this.freightGroup = null;
    this.freightTrolley = null;
    this.freightCables = [];
    this.freightCollider = null;
    this.freightScreen?.texture.dispose();
    this.freightScreen = null;
    for (const inf of this.infected) inf.dispose();
    for (const d of this.doors) d.dispose();
    for (const g of this.ownedGeos) if (!disposedGeos.has(g)) g.dispose();
    this.ownedGeos = [];
    for (const m of this.ownedMats) if (!disposedMats.has(m)) m.dispose();
    this.ownedMats = [];
    for (const t of this.ownedTexs) t.dispose();
    this.ownedTexs = [];
    this.termScreen?.texture.dispose();
    this.genScreen?.texture.dispose();
    this.ventScreen?.texture.dispose();
    this.dustTex.dispose();
    this.bloodTex.dispose();
    this.sparkTex.dispose();
    if (this.rainPoints) {
      if (!disposedGeos.has(this.rainPoints.geometry)) this.rainPoints.geometry.dispose();
      const rm = this.rainPoints.material as THREE.Material;
      if (!disposedMats.has(rm)) rm.dispose();
      this.rainPoints = null;
    }
  }
}
