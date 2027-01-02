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
  canOpenQuietExit,
  canTriggerVictory,
  computeVentPressure,
  createInitialCampaignState,
  DataCenterChoice,
  getMissingMandatoryMissions,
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
  onStartEvacCinematic?(): void;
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
  private freightBtnMesh: THREE.Mesh | null = null;
  private freightAnimActive = false;
  private freightAnimT = 0;
  private freightLastStage = '';
  private freightLastProgress = -1;
  private resStatusTexs: { locked: THREE.CanvasTexture; unlocked: THREE.CanvasTexture } | null = null;
  private resStatusMat: THREE.MeshStandardMaterial | null = null;
  private rackBodyMat: THREE.MeshStandardMaterial | null = null;
  private ventScreen: ScreenCanvas | null = null;
  private ventWheelA: THREE.Group | null = null;
  private ventWheelB: THREE.Group | null = null;
  private ventWheelAngleA = 0;
  private ventWheelAngleB = 0;
  private ventWheelTargetA = 0;
  private ventWheelTargetB = 0;
  private ventNeedle: THREE.Object3D | null = null;
  private elevScreen: ScreenCanvas | null = null;
  private labExitStatusMat: THREE.MeshStandardMaterial | null = null;
  private labExitStatusTexs: { locked: THREE.CanvasTexture; unlocked: THREE.CanvasTexture } | null = null;
  private shortcutPanelMat: THREE.MeshStandardMaterial | null = null;
  private shortcutPanelTexs: { locked: THREE.CanvasTexture; unlocked: THREE.CanvasTexture } | null = null;
  private shortcutLampMat: THREE.MeshStandardMaterial | null = null;
  private westWarnMat: THREE.MeshStandardMaterial | null = null;
  private westWarnTexs: { danger: THREE.CanvasTexture; drained: THREE.CanvasTexture; cut: THREE.CanvasTexture } | null = null;
  private westWaterMesh: THREE.Mesh | null = null;
  private westWaterMat: THREE.ShaderMaterial | null = null;
  private westSparkLight: THREE.PointLight | null = null;
  private westDrainActive = false;
  private westDrainAnim = 0;
  private westPumpLeverPivot: THREE.Group | null = null;
  private westPumpLampMat: THREE.MeshStandardMaterial | null = null;
  private westBreakerLeverPivot: THREE.Group | null = null;
  private westBreakerLampMat: THREE.MeshStandardMaterial | null = null;
  private westReinforceIndices: number[] = [];
  private westHazardCooldown = 0;
  private evacDaylight: THREE.DirectionalLight | null = null;
  private lightCones: { mat: THREE.ShaderMaterial; vl: VirtualLamp; mesh: THREE.Mesh }[] = [];
  private coneGeo: THREE.ConeGeometry | null = null;
  private decalTexs = new Map<DecalKind, THREE.CanvasTexture>();
  private decalMats = new Map<DecalKind, THREE.MeshStandardMaterial>();
  private breachEnemyIndices: number[] = [];
  private corridorEnemyIdx = -1;
  private labWallMat!: THREE.MeshStandardMaterial;
  private labCeilingMat!: THREE.MeshStandardMaterial;
  private prepSouthWallMat!: THREE.MeshStandardMaterial;
  private cleanCabMat!: THREE.MeshStandardMaterial;
  private breachPanelLampMat: THREE.MeshStandardMaterial | null = null;
  private raf04LeftPivot: THREE.Group | null = null;
  private raf04RightPivot: THREE.Group | null = null;
  private raf04OpenAnim = 0;
  private raf04OpenTarget = 0;
  private raf04LightMat: THREE.MeshStandardMaterial | null = null;
  private raf04InteriorLight: THREE.PointLight | null = null;
  private armorVestMats: { fabric: THREE.MeshStandardMaterial; plate: THREE.MeshStandardMaterial; buckle: THREE.MeshStandardMaterial; label: THREE.MeshStandardMaterial } | null = null;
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
  private depotTexNoPower!: THREE.CanvasTexture;
  private depotTexNeedApproval!: THREE.CanvasTexture;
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
  private installedFuseGlb: THREE.Object3D | null = null;
  private fuseLatchPivot: THREE.Group | null = null;
  private fuseSlotLedMat: THREE.MeshStandardMaterial | null = null;
  private fuseInstallAnim = 0;
  private fuseInstallActive = false;
  private fuseStatusLedMat: THREE.MeshStandardMaterial | null = null;
  private westPumpMotorGrp: THREE.Group | null = null;
  private westPumpGaugeNeedle: THREE.Object3D | null = null;
  private westPumpSignMat: THREE.MeshStandardMaterial | null = null;
  private westPumpSignTexs: { ready: THREE.CanvasTexture; draining: THREE.CanvasTexture; done: THREE.CanvasTexture } | null = null;
  private westBreakerSignMat: THREE.MeshStandardMaterial | null = null;
  private westBreakerSignTexs: { armed: THREE.CanvasTexture; cut: THREE.CanvasTexture } | null = null;
  private breachStatusScreen: ScreenCanvas | null = null;
  private breachManualScreen: ScreenCanvas | null = null;
  private quietPanelScreen: ScreenCanvas | null = null;
  private quietPanelLampMat: THREE.MeshStandardMaterial | null = null;
  private evacDoorLeftPivot: THREE.Group | null = null;
  private evacDoorRightPivot: THREE.Group | null = null;
  private evacVehicleBeaconMat: THREE.MeshStandardMaterial | null = null;
  private evacVehicleRoot: THREE.Group | null = null;
  private evacVehicleCollider: Collider | null = null;
  private evacWheels: THREE.Group[] = [];
  private evacHeadlightMat: THREE.MeshStandardMaterial | null = null;
  private evacHeadlight: THREE.SpotLight | null = null;
  private evacShutterMesh: THREE.Mesh | null = null;
  private evacShutterCollider: Collider | null = null;
  private evacExitLampMats: THREE.MeshStandardMaterial[] = [];
  private evacRadioScreen: ScreenCanvas | null = null;
  private evacRadioBtnMat: THREE.MeshStandardMaterial | null = null;
  private evacDoorAnim = 0;
  private evacDoorTarget = 0;
  private evacBoardingActive = false;
  private evacBoardingT = 0;
  private evacCinematicDone = false;
  private shotgunWorldAttached = false;
  private smgWorldAttached = false;
  private rifleWorldAttached = false;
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
  private litScratch: { vl: VirtualLamp; score: number }[] = [];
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

    // Laboratuvar için düşük kabartılı mat boyalı duvar ve pürüzsüz mat tavan malzemesi
    this.labWallMat = new THREE.MeshStandardMaterial({
      color: 0xc8cfc9,
      map: this.mats.concrete.map,
      normalMap: this.mats.concrete.normalMap,
      normalScale: new THREE.Vector2(0.14, 0.14),
      roughness: 0.88,
      metalness: 0.04,
      envMapIntensity: 0.25,
    });
    applyWallBreakupShader(this.labWallMat, 'lab');
    this.labCeilingMat = new THREE.MeshStandardMaterial({
      color: 0x9aa5a8,
      roughness: 0.94,
      metalness: 0.02,
      envMapIntensity: 0.15,
    });
    // Yalnızca hazırlık odası güney duvar yüzü için tek ve tutarlı koyu gri malzeme
    this.prepSouthWallMat = new THREE.MeshStandardMaterial({
      color: 0x464e52,
      roughness: 0.86,
      metalness: 0.06,
      envMapIntensity: 0.22,
    });
    // Dolap kulpu dokusu olmayan düz mat koyu çelik (RAF 04 iç sırt/rafları ve çıkış terminali çerçevesi için)
    this.cleanCabMat = new THREE.MeshStandardMaterial({
      color: 0x283439,
      roughness: 0.68,
      metalness: 0.28,
      envMapIntensity: 0.30,
    });
    this.ownedMats.push(this.labWallMat, this.labCeilingMat, this.prepSouthWallMat, this.cleanCabMat);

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
    if (isWeaponGlbLoaded('shotgun') || isWeaponGlbLoaded('smg') || isWeaponGlbLoaded('rifle')) this.attachWeaponWorldModels();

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
    if (len < 0.002) return;
    const geo = cylGeo(r, r, len, 10, 0.8);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    const mat4 = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
    geo.applyMatrix4(mat4);
    this.pushStaticGeo(geo, mat, false);
  }

  /** Ortak boru güzergâhı: düz borular, eksen hizalı dirsekler ve isteğe bağlı çarpışma hacimleri tek noktadan üretilir. */
  private pipeRun(
    points: [number, number, number][],
    r: number,
    mat: THREE.Material = this.mats.pipe,
    addCollider = false,
  ): void {
    for (let i = 0; i < points.length - 1; i++) {
      const [x1, y1, z1] = points[i];
      const [x2, y2, z2] = points[i + 1];
      this.pipe(x1, y1, z1, x2, y2, z2, r, mat);
      if (addCollider) {
        this.world.add(
          [Math.min(x1, x2) - r, Math.min(y1, y2) - r, Math.min(z1, z2) - r],
          [Math.max(x1, x2) + r, Math.max(y1, y2) + r, Math.max(z1, z2) + r],
          'prop',
        );
      }
      if (i > 0) {
        const elbow = new THREE.SphereGeometry(r * 1.12, 10, 8);
        elbow.translate(x1, y1, z1);
        this.pushStaticGeo(elbow, mat, false);
      }
    }
  }

  /** Ses kaynaklarını (silah, koşma, pompa, kesici) canlı düşmanlara bildirir. */
  alertEnemiesNoise(x: number, z: number, radius: number): void {
    const pos = { x, z };
    for (const inf of this.infected) {
      if (inf.alive) inf.alertNoise(pos, radius);
    }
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

  /** Tavandan 2 kısa metal çubukla asılan, her iki yüzü de düz (aynasız) okunabilen endüstriyel tabela. */
  private hangingDoubleSign(
    x: number, y: number, z: number, ry: number, ceilY: number,
    texFront: THREE.CanvasTexture, texBack: THREE.CanvasTexture,
    fg: string, w = 2.0, h = 0.46,
  ): { panel: THREE.Mesh; matFront: THREE.MeshStandardMaterial; matBack: THREE.MeshStandardMaterial } {
    const pGeo = new THREE.BoxGeometry(w, h, 0.06);
    const fGeo = new THREE.PlaneGeometry(w - 0.08, h - 0.08);
    const matFront = new THREE.MeshStandardMaterial({ map: texFront, roughness: 0.55, metalness: 0.12, emissive: new THREE.Color(fg), emissiveMap: texFront, emissiveIntensity: 0.28 });
    const matBack = new THREE.MeshStandardMaterial({ map: texBack, roughness: 0.55, metalness: 0.12, emissive: new THREE.Color(fg), emissiveMap: texBack, emissiveIntensity: 0.28 });
    this.ownedGeos.push(pGeo, fGeo);
    this.ownedMats.push(matFront, matBack);
    const panel = new THREE.Mesh(pGeo, this.mats.steelDark);
    const f = new THREE.Mesh(fGeo, matFront);
    f.position.z = 0.032;
    const b = new THREE.Mesh(fGeo, matBack);
    b.position.z = -0.032;
    b.rotation.y = Math.PI;
    panel.add(f, b);
    panel.position.set(x, y, z);
    panel.rotation.y = ry;
    const rodLen = Math.max(0.12, ceilY - (y + h / 2));
    const rodGeo = new THREE.BoxGeometry(0.04, rodLen, 0.04);
    this.ownedGeos.push(rodGeo);
    for (const sx of [-w * 0.36, w * 0.36]) {
      const rod = new THREE.Mesh(rodGeo, this.mats.steelDark);
      rod.position.set(sx, h / 2 + rodLen / 2, 0);
      panel.add(rod);
    }
    (this.zoneGroups.get(this.buildZone) ?? this.scene).add(panel);
    return { panel, matFront, matBack };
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

    // Güvenlik Terminali (masaya paralel, +Z oyuncuya dönük, taban arka yarıda, klavye ortalı)
    this.solid(1.38, 0.45, -3.35, 1.24, 0.90, 0.62, this.mats.steelDark, 'prop');
    const monGroup = new THREE.Group();
    monGroup.position.set(1.44, 0.90, -3.48);
    monGroup.rotation.y = 0;
    const baseGeo = new THREE.BoxGeometry(0.32, 0.03, 0.22);
    const neckGeo = new THREE.BoxGeometry(0.10, 0.26, 0.08);
    const bodyGeo = new THREE.BoxGeometry(0.76, 0.48, 0.075);
    const bezelGeo = new THREE.BoxGeometry(0.80, 0.52, 0.04);
    this.ownedGeos.push(baseGeo, neckGeo, bodyGeo, bezelGeo);
    const monBase = new THREE.Mesh(baseGeo, this.mats.gunBlack);
    monBase.position.set(0, 0.015, 0);
    const monNeck = new THREE.Mesh(neckGeo, this.mats.gunBlack);
    monNeck.position.set(0, 0.16, -0.02);
    const monBody = new THREE.Mesh(bodyGeo, this.mats.gunBlack);
    monBody.position.set(0, 0.46, 0.01);
    const monBezel = new THREE.Mesh(bezelGeo, this.mats.steelDark);
    monBezel.position.set(0, 0.46, -0.01);
    monGroup.add(monBase, monNeck, monBezel, monBody);

    // Detaylı klavye (ekran önünde ortalı ve tamamen masa yüzeyinin içinde)
    const kbBaseGeo = new THREE.BoxGeometry(0.46, 0.022, 0.18);
    const kbKeysGeo = new THREE.BoxGeometry(0.41, 0.014, 0.11);
    this.ownedGeos.push(kbBaseGeo, kbKeysGeo);
    const kbBase = new THREE.Mesh(kbBaseGeo, this.mats.gunBlack);
    kbBase.position.set(0, 0.011, 0.25);
    const kbKeys = new THREE.Mesh(kbKeysGeo, this.mats.steelDark);
    kbKeys.position.set(0, 0.024, 0.23);
    monGroup.add(kbBase, kbKeys);
    (this.zoneGroups.get(this.buildZone) ?? this.scene).add(monGroup);
    // Arka güç ve veri kablosu masanın arka kenarından aşağı iner (cam çerçevesine saplanmaz)
    this.pipe(1.44, 1.05, -3.56, 1.44, 0.90, -3.65, 0.014, this.mats.cable);
    this.pipe(1.44, 0.90, -3.65, 1.44, 0.06, -3.65, 0.014, this.mats.cable);

    this.termScreen = new ScreenCanvas(512, 320);
    if (this.campaign.fusePicked && this.spareFuseGlb) this.spareFuseGlb.visible = false;
    this.updateGeneratorScreen();
    this.renderTerminalScreen();
    void this.loadFluentIcons();
    const screenGeo = new THREE.PlaneGeometry(0.70, 0.42);
    const screenMat = new THREE.MeshBasicMaterial({ map: this.termScreen.texture });
    this.ownedGeos.push(screenGeo);
    this.ownedMats.push(screenMat);
    const screenMesh = new THREE.Mesh(screenGeo, screenMat);
    screenMesh.position.z = 0.041;
    monBody.add(screenMesh);

    this.interactables.push({
      id: 'terminal',
      label: '[E] Depo Geçişine İzin Ver',
      pos: new THREE.Vector3(1.44, 1.36, -3.35),
      radius: 2.3,
      used: false,
      enabled: true,
      mesh: monBody,
      onUse: () => {
        if (this.terminalUsed) return;
        this.terminalUsed = true;
        this.campaign.terminalUsed = true;
        if (!this.campaign.logsFound.includes('shift_log')) this.campaign.logsFound.push('shift_log');
        if (this.campaign.fusePicked && this.spareFuseGlb) this.spareFuseGlb.visible = false;
        this.syncSecurityDoorState();
        this.updateGeneratorScreen();
        this.renderTerminalScreen();
        if (this.corridorEnemyIdx >= 0) this.infected[this.corridorEnemyIdx]?.wake(1.2);
        this.events.onTerminalUsed();
        this.events.onCampaignChanged?.();
      },
    });

    // Masa yanındaki kasa + başlangıç 9mm yedek mühimmat kutusu (bilgisayardan ayrık konum: X=-0.04)
    const ammoBox = this.makePickupBox(new THREE.Vector3(-0.04, 0.70, -3.42), 0xd4a82c, 0x3a4a2a);
    this.solid(-0.04, 0.31, -3.42, 0.86, 0.62, 0.54, this.mats.steel, 'prop');
    this.interactables.push({
      id: 'ammo_desk',
      label: '[E] 9mm Mühimmat Al (+24)',
      pos: new THREE.Vector3(-0.04, 0.82, -3.42),
      radius: 2.1,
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

    // Görsel 2: Duvar ve tavan boruları ayrı yüksekliklerden geçer, köşeler dirsek/flanşla kapanır
    this.pipeRun([[-4.85, 3.18, 3.88], [-4.85, 3.18, -3.88]], 0.055, this.mats.pipe);
    this.pipeRun([[-4.85, 3.04, 3.88], [-4.85, 3.04, -3.88]], 0.04, this.mats.paintRed);
    for (const fz of [3.86, -3.86]) {
      this.decor(-4.85, 3.18, fz, 0.16, 0.16, 0.06, this.mats.steelDark, false);
      this.decor(-4.85, 3.04, fz, 0.13, 0.13, 0.06, this.mats.steelDark, false);
    }
    // Tavan enine 3 ayrı endüstriyel boru hattı (duvar borularının üstünde/altında boşluklu, uçları flanşlı)
    this.pipeRun([[-4.88, 3.28, 2.20], [4.88, 3.28, 2.20]], 0.052, this.mats.pipe);
    this.pipeRun([[-4.88, 3.14, 2.34], [4.88, 3.14, 2.34]], 0.040, this.mats.steelDark);
    this.pipeRun([[-4.88, 2.94, 2.48], [4.88, 2.94, 2.48]], 0.032, this.mats.paintRed);
    for (const hx of [-3.2, -0.8, 1.6, 3.8]) {
      this.decor(hx, 3.28, 2.33, 0.05, 0.24, 0.36, this.mats.steelDark, false);
    }
    for (const fx of [-4.86, 4.86]) {
      this.decor(fx, 3.16, 2.33, 0.08, 0.30, 0.42, this.mats.steelDark, false);
    }

    // Okunaklı sektör tabelaları
    this.sign(-0.75, 3.05, -3.84, 0, 'SEKTÖR-7  DEPO GÖZLEM', 'KARANTİNA BÖLGESİ — İZİNSİZ GİRİŞ YASAK', '#111b1b', '#ffba42', 2.4, 0.44);
    const entrance = this.sign(3.5, 2.82, -3.84, 0, 'DEPO GİRİŞİ', 'GÜÇ GEREKLİ', '#2a0d0b', '#ff5242', 1.65, 0.38);
    this.depotFace = entrance.children[0] as THREE.Mesh;
    this.depotTexNoPower = signTexture('DEPO GİRİŞİ', 'GÜÇ GEREKLİ', { bg: '#2a0d0b', fg: '#ff5242', border: '#ff5242' });
    this.depotTexNeedApproval = signTexture('DEPO GİRİŞİ', 'TERMİNAL ONAYI GEREKLİ', { bg: '#261a05', fg: '#ffc83c', border: '#ffc83c' });
    this.poweredEntry = signTexture('DEPO GİRİŞİ', 'KİLİT AÇIK', { bg: '#082116', fg: '#64ff98', border: '#64ff98' });
    this.ownedTexs.push(this.depotTexNoPower, this.depotTexNeedApproval, this.poweredEntry);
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
        this.syncFuseSlotLabel();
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
    // Görsel 1: KAPI & SİGORTA panosunun alt sarı kontakları hizasında çerçeveli fiziksel yuva + kilit mandalı + LED
    const genGrp = this.zoneGroups.get(this.buildZone) ?? this.scene;
    this.decor(14.8, 0.64, pz + 0.21, 0.36, 0.22, 0.04, this.mats.gunBlack, false);
    this.decor(14.8, 0.74, pz + 0.23, 0.38, 0.03, 0.05, this.mats.steelDark, false);
    this.decor(14.8, 0.54, pz + 0.23, 0.38, 0.03, 0.05, this.mats.steelDark, false);
    const latchPivot = new THREE.Group();
    latchPivot.position.set(14.8, 0.74, pz + 0.245);
    const latchGeo = new THREE.BoxGeometry(0.32, 0.035, 0.024);
    this.ownedGeos.push(latchGeo);
    const latchBar = new THREE.Mesh(latchGeo, this.mats.steelYellow);
    latchBar.position.set(0, -0.02, 0.015);
    latchPivot.add(latchBar);
    latchPivot.rotation.x = -1.15; // boşken mandal yukarı açık
    this.fuseLatchPivot = latchPivot;
    this.fuseSlotLedMat = new THREE.MeshStandardMaterial({ color: 0x220806, emissive: 0xffaa22, emissiveIntensity: 1.4 });
    this.ownedMats.push(this.fuseSlotLedMat);
    const fLed = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 6), this.fuseSlotLedMat);
    fLed.position.set(14.96, 0.72, pz + 0.24);
    genGrp.add(latchPivot, fLed);

    this.interactables.push({
      id: 'install_fuse',
      label: '[E] Sigorta yuvasını incele',
      pos: new THREE.Vector3(14.8, 0.78, pz + 0.24),
      radius: 2.4,
      used: false,
      enabled: true,
      onUse: () => {
        if (this.campaign.fuseInstalled) return;
        if (!this.campaign.fusePicked) {
          const it = this.interactables.find((i) => i.id === 'install_fuse');
          if (it) it.used = false;
          this.events.onCampaignNotice?.(
            'Devre-2 sigorta yuvası boş! Bakım koridorundaki Yedek Sigorta Panosundan sigortayı al.',
            3.6,
          );
          return;
        }
        this.campaign.fuseInstalled = true;
        if (this.installedFuseGlb) {
          this.installedFuseGlb.position.z = pz + 0.42;
          this.installedFuseGlb.visible = true;
        }
        this.fuseInstallAnim = 0;
        this.fuseInstallActive = true;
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
          this.terminalUsed ? 'KAPI: KİLİT AÇIK' : 'TERMİNAL ONAYI BEKLENİYOR',
        ],
        this.terminalUsed ? '#5aff9a' : '#ffcf48',
        this.terminalUsed ? '#02150a' : '#181102',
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

  private syncSecurityDoorState(): void {
    const mat = this.depotFace?.material as THREE.MeshStandardMaterial | undefined;
    if (!this.powerOn) {
      this.securityDoor.setAwaitingApproval(false);
      this.securityDoor.setLocked(true);
      if (mat && this.depotTexNoPower && mat.map !== this.depotTexNoPower) {
        mat.map = mat.emissiveMap = this.depotTexNoPower;
        mat.emissive.setHex(0xff5242);
      }
      return;
    }
    if (!this.terminalUsed) {
      this.securityDoor.setAwaitingApproval(true);
      this.securityDoor.setLocked(true);
      if (mat && this.depotTexNeedApproval && mat.map !== this.depotTexNeedApproval) {
        mat.map = mat.emissiveMap = this.depotTexNeedApproval;
        mat.emissive.setHex(0xffc83c);
      }
      return;
    }
    this.securityDoor.setAwaitingApproval(false);
    this.securityDoor.setLocked(false);
    if (mat && this.poweredEntry && mat.map !== this.poweredEntry) {
      mat.map = mat.emissiveMap = this.poweredEntry;
      mat.emissive.setHex(0x64ff98);
    }
  }

  private enableDepotEntry(): void {
    this.syncSecurityDoorState();
  }

  private activateGenerator(mode: 'doors' | 'both' = 'both'): void {
    const nextMode =
      mode === 'both' || this.campaign.fuseInstalled || this.campaign.circuitMode === 'lights' ? 'both' : 'doors';
    // İdempotency: aynı güç durumu ikinci kez tetiklenip ışık/ses/kayıt fırtınası başlatmasın
    if (this.powerOn && (this.campaign.circuitMode === 'both' || nextMode === this.campaign.circuitMode)) return;
    const firstActivation = !this.powerOn;
    this.powerOn = true;
    this.campaign.powerOn = true;
    this.campaign.circuitMode = nextMode;
    if (firstActivation || this.campaign.circuitMode === 'both') {
      this.seqTimer = 0.25;
      this.seqIndex = 0;
    }
    if (firstActivation) this.wakeTimer = 0.9;
    this.leverPivot.rotation.x = -0.55;
    this.genLeverTarget = 1;
    this.genBeaconMat.emissive.setHex(0x22ee66);
    if (this.alarmLights[1]) this.alarmLights[1].color.setHex(0x28ff70);
    for (const bm of this.genGlbBeaconMats) {
      bm.color.setHex(0x18aa48);
      bm.emissive.setHex(0x22ee66);
      bm.emissiveIntensity = 1.35;
    }
    if (this.campaign.fusePicked && this.spareFuseGlb) this.spareFuseGlb.visible = false;
    this.updateGeneratorScreen();
    this.renderTerminalScreen();
    this.setBoomBoxLit(true);
    this.syncSecurityDoorState();
    this.syncBreachPanels();
    this.syncQuietPanel();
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
    const mesh = id.includes('armor')
      ? this.createArmorVestModel(new THREE.Vector3(x, Math.max(0, y - 0.14), z))
      : this.makePickupBox(pos, accentHex, bodyHex);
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

  private updateFreightScreen(stage: 'jammed' | 'lifting' | 'moving' | 'open', progress = 0): void {
    if (!this.freightScreen) return;
    const pBucket = Math.round(Math.max(0, Math.min(1, progress)) * 20);
    if (this.freightLastStage === stage && this.freightLastProgress === pBucket) return;
    this.freightLastStage = stage;
    this.freightLastProgress = pBucket;
    const statusMap = {
      jammed: { line: 'YÜK SIKIŞTI', color: '#ffbb44', bg: '#160f05' },
      lifting: { line: 'KALDIRILIYOR', color: '#ffd055', bg: '#181205' },
      moving: { line: 'HAT-B’YE TAŞINIYOR', color: '#68e8ff', bg: '#07151a' },
      open: { line: 'GEÇİŞ AÇIK', color: '#5aff9a', bg: '#051a0f' },
    } as const;
    const st = statusMap[stage];
    const c = this.freightScreen.canvas;
    const ctx = c.getContext('2d')!;
    const W = c.width, H = c.height;
    ctx.fillStyle = st.bg;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(0, 0, W, 48);
    ctx.fillStyle = st.color;
    ctx.font = '700 26px "Courier New", monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText('VİNÇ KONTROL · HAT-A/B', 18, 25);
    ctx.font = '700 28px "Courier New", monospace';
    ctx.fillText(`DURUM: ${st.line}`, 18, 76);

    // Canlı ray ve yük konumu şeması (solda HAT-B, sağda HAT-A — gerçek sola hareketle eşleşir)
    const trackL = 78, trackR = W - 78, trackY = 148;
    ctx.strokeStyle = 'rgba(180,210,220,0.45)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(trackL, trackY);
    ctx.lineTo(trackR, trackY);
    ctx.stroke();
    ctx.fillStyle = stage === 'open' ? '#5aff9a' : '#68e8ff';
    ctx.font = '700 22px "Courier New", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('HAT-B', trackL, trackY + 34);
    ctx.fillStyle = '#ffbb44';
    ctx.fillText('HAT-A', trackR, trackY + 34);
    ctx.fillStyle = st.color;
    ctx.font = '700 24px "Courier New", monospace';
    ctx.fillText('◄ ◄', (trackL + trackR) / 2, trackY - 28);
    const bx = trackR - (trackR - trackL) * Math.max(0, Math.min(1, progress));
    const liftOff = stage === 'lifting' || stage === 'moving' ? -10 : 0;
    ctx.fillStyle = st.color;
    ctx.fillRect(bx - 18, trackY - 12 + liftOff, 36, 24);
    ctx.strokeStyle = '#081014';
    ctx.lineWidth = 3;
    ctx.strokeRect(bx - 18, trackY - 12 + liftOff, 36, 24);

    ctx.textAlign = 'left';
    ctx.fillStyle = stage === 'open' ? '#5aff9a' : '#e6f0f2';
    ctx.font = '700 22px "Courier New", monospace';
    ctx.fillText(stage === 'open' ? 'KAPI: KİLİT AÇIK' : '[E] HAT-B’YE YÖNLENDİR', 18, 224);

    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    for (let i = 0; i < H; i += 4) ctx.fillRect(0, i, W, 1.2);
    this.freightScreen.texture.needsUpdate = true;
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

    // Tek Gövdeli Endüstriyel Vinç Kumanda İstasyonu (zemine ankrajlı kaide + eğimli ekran + kablo kanalı + buzlu ikaz lambası)
    const cx = 4.8, cz = -23.5;
    this.decor(cx, 0.05, cz, 1.28, 0.10, 0.72, this.mats.steel, false);
    for (const bx of [-0.56, 0.56]) {
      for (const bz of [-0.28, 0.28]) {
        this.decor(cx + bx, 0.115, cz + bz, 0.05, 0.03, 0.05, this.mats.steelDark, false);
      }
    }
    this.solid(cx, 0.54, cz, 1.16, 0.88, 0.56, this.mats.steelDark, 'prop');
    this.decor(cx, 0.52, cz + 0.285, 0.84, 0.58, 0.025, this.mats.steel, false);
    this.decor(cx + 0.34, 0.54, cz + 0.305, 0.05, 0.10, 0.03, this.mats.gunBlack, false);
    for (const side of [-1, 1]) {
      for (let vy = 0; vy < 4; vy++) {
        this.decor(cx + side * 0.588, 0.36 + vy * 0.075, cz - 0.04, 0.02, 0.024, 0.30, this.mats.gunBlack, false);
      }
    }
    this.decor(cx, 0.54, cz - 0.285, 0.76, 0.56, 0.02, this.mats.steel, false);
    this.decor(cx + 0.62, 0.32, cz - 0.16, 0.09, 0.08, 0.09, this.mats.steel, false);
    this.pipe(cx + 0.64, 0.32, cz - 0.16, cx + 0.64, 0.02, cz - 0.16, 0.032, this.mats.pipe);
    this.pipe(cx + 0.64, 0.32, cz - 0.16, cx + 0.58, 0.32, cz - 0.16, 0.032, this.mats.pipe);

    const headGrp = new THREE.Group();
    headGrp.position.set(cx, 1.21, cz + 0.02);
    headGrp.rotation.x = -0.34;
    const headBoxGeo = new THREE.BoxGeometry(1.18, 0.54, 0.44);
    const bezelGeo = new THREE.BoxGeometry(0.98, 0.44, 0.05);
    const frScrGeo = new THREE.PlaneGeometry(0.90, 0.40);
    const btnRingGeo = new THREE.CylinderGeometry(0.068, 0.074, 0.035, 16);
    const btnCapGeo = new THREE.CylinderGeometry(0.048, 0.050, 0.045, 16);
    this.ownedGeos.push(headBoxGeo, bezelGeo, frScrGeo, btnRingGeo, btnCapGeo);
    const headMesh = new THREE.Mesh(headBoxGeo, this.mats.steelDark);
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    const bezelMesh = new THREE.Mesh(bezelGeo, this.mats.steel);
    bezelMesh.position.set(-0.06, 0.02, 0.21);
    headGrp.add(headMesh, bezelMesh);

    this.freightScreen = new ScreenCanvas(512, 256);
    this.ownedTexs.push(this.freightScreen.texture);
    this.freightLastStage = '';
    this.freightLastProgress = -1;
    this.updateFreightScreen('jammed', 0);
    const frScrMat = new THREE.MeshBasicMaterial({ map: this.freightScreen.texture });
    this.ownedMats.push(frScrMat);
    const frScr = new THREE.Mesh(frScrGeo, frScrMat);
    frScr.position.set(-0.06, 0.02, 0.238);
    headGrp.add(frScr);

    const btnRing = new THREE.Mesh(btnRingGeo, this.mats.steelYellow);
    btnRing.rotation.x = Math.PI / 2;
    btnRing.position.set(0.49, -0.02, 0.22);
    const btnCapMat = new THREE.MeshStandardMaterial({ color: 0x26b85a, emissive: 0x165a2e, emissiveIntensity: 0.65, roughness: 0.35 });
    this.ownedMats.push(btnCapMat);
    const btnCap = new THREE.Mesh(btnCapGeo, btnCapMat);
    btnCap.rotation.x = Math.PI / 2;
    btnCap.position.set(0.49, -0.02, 0.242);
    this.freightBtnMesh = btnCap;
    headGrp.add(btnRing, btnCap);
    whGrp.add(headGrp);

    for (const sx of [-0.40, 0.40]) {
      this.decor(cx + sx, 1.48, cz - 0.14, 0.055, 0.22, 0.055, this.mats.steel, false);
    }
    this.sign(cx, 1.72, cz - 0.14, 0, 'YÜK YÖNLENDİRME PANELİ', 'HAT-B ← HAT-A VİNÇ KONTROL', '#1e1408', '#ffbb44', 1.32, 0.30);

    // Metal yuvalı, buzlu lensli silindirik ikaz lambası
    const lampBaseGeo = new THREE.CylinderGeometry(0.082, 0.092, 0.06, 16);
    const lampLensGeo = new THREE.CylinderGeometry(0.064, 0.068, 0.13, 16);
    const lampCapGeo = new THREE.CylinderGeometry(0.072, 0.072, 0.02, 16);
    this.ownedGeos.push(lampBaseGeo, lampLensGeo, lampCapGeo);
    this.freightLampMat = new THREE.MeshStandardMaterial({
      color: 0xffaa66,
      emissive: 0xff5a18,
      emissiveIntensity: 1.5,
      roughness: 0.55,
      metalness: 0.05,
    });
    this.ownedMats.push(this.freightLampMat);
    const frLampGrp = new THREE.Group();
    frLampGrp.position.set(cx + 0.50, 1.46, cz + 0.06);
    const lBase = new THREE.Mesh(lampBaseGeo, this.mats.steelDark);
    const lLens = new THREE.Mesh(lampLensGeo, this.freightLampMat);
    lLens.position.y = 0.095;
    const lCap = new THREE.Mesh(lampCapGeo, this.mats.steelDark);
    lCap.position.y = 0.165;
    frLampGrp.add(lBase, lLens, lCap);
    whGrp.add(frLampGrp);

    this.interactables.push({
      id: 'freight_panel',
      label: '[E] Sıkışan Yükü Hat-B’ye Yönlendir',
      pos: new THREE.Vector3(cx, 1.18, cz + 0.24),
      radius: 2.5,
      used: false,
      enabled: true,
      mesh: headMesh,
      onUse: () => {
        if (this.campaign.freightRerouted || this.freightAnimActive) return;
        this.freightAnimActive = true;
        this.freightAnimT = 0;
        if (this.freightLampMat) this.freightLampMat.emissive.setHex(0xffaa22);
        this.updateFreightScreen('lifting', 0);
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
    // Zemin & tavan (X: -6..10, Z: -42..-26) — mat tavan (parlak normal kabartısı yok)
    this.decor(2.0, -0.05, -34.0, 16.0, 0.1, 16.0, this.mats.floor, false, 0.25);
    this.decor(2.0, H + 0.05, -34.0, 16.2, 0.1, 16.2, this.labCeilingMat, false, 0.25);

    // Dış duvarlar: Kuzey (Z=-42), Doğu (X=10), Güney doğu uzantısı (X: 6.0..10.0)
    this.solid(2.0, H / 2, -42.0, 16.0, H, T, this.labWallMat, 'wall', true, 0.25);
    this.solid(10.0, H / 2, -34.0, T, H, 15.75, this.labWallMat, 'wall', true, 0.25);
    this.solid(8.0, H / 2, -26.0, 4.0, H, T, this.labWallMat, 'wall', true, 0.25);
    // Görsel 2: Depo kuzey duvarının kirli dokusu yerine iç güney yüzeyi tek hizada labWallMat ile kaplanır (yarık ve yama yok)
    this.decor(5.05, H / 2, -26.145, 2.0, H, 0.04, this.labWallMat, false, 0.25);
    this.decor(2.4375, H / 2, -26.145, 2.875, H, 0.04, this.labWallMat, false, 0.25);
    this.decor(-3.4375, H / 2, -26.145, 4.875, H, 0.04, this.labWallMat, false, 0.25);
    this.decor(0, 3.1, -26.145, 2.0, 1.4, 0.04, this.labWallMat, false, 0.25);
    this.decor(6.0, H / 2, -26.12, 0.14, H, 0.14, this.mats.steelDark, false); // köşe bitiş profili

    // Batı duvar (X=-6): Z=-35..-33 arası Araştırma Çıkış Kapısı (labExitDoor — çıkış terminaliyle açılır)
    this.solid(-6.0, H / 2, -29.5, T, H, 7.0, this.labWallMat, 'wall', true, 0.25);
    this.solid(-6.0, H / 2, -38.5, T, H, 7.0, this.labWallMat, 'wall', true, 0.25);
    this.solid(-6.0, 3.1, -34.0, T, 1.4, 2.0, this.labWallMat, 'wall', true, 0.25);

    const labCol = this.world.add([-6.08, 0, -35.0], [-5.92, 2.4, -33.0], 'door');
    const labDoor = new Door({ cx: -6.0, cz: -34.0, width: 2.0, height: 2.4, normal: 'x', auto: true, locked: true, lampSide: 'right', lampFace: 1, lampY: 2.74 }, labCol, this.mats.steel, this.mats.steelDark, this.mats.hazard);
    labDoor.onMove = (open) => this.events.onDoorMove(new THREE.Vector3(-6.0, 1.2, -34.0), open);
    this.scene.add(labDoor.group);
    this.doors.push(labDoor);
    (this as { labExitDoor: Door }).labExitDoor = labDoor;
    this.sign(-5.84, 2.86, -34.0, Math.PI / 2, 'TAHLİYE & BAKIM KATI', 'ÇIKIŞ TERMİNALİNDEN AÇILIR', '#121c1e', '#66f0c8', 1.88, 0.38);
    // Görsel 8: Sabit yön tabelası altında canlı KİLİTLİ / AÇIK durum plakası
    const lxLocked = signTexture('KİLİTLİ', '60 kPa + TERMİNAL', { bg: '#260b0a', fg: '#ff5c4a', border: '#ff5c4a' }, 256, 96);
    const lxOpen = signTexture('AÇIK', 'GEÇİŞ SERBEST', { bg: '#0a2415', fg: '#4dff94', border: '#4dff94' }, 256, 96);
    this.ownedTexs.push(lxLocked, lxOpen);
    this.labExitStatusTexs = { locked: lxLocked, unlocked: lxOpen };
    this.labExitStatusMat = new THREE.MeshStandardMaterial({
      map: lxLocked, emissive: 0xff3b2a, emissiveMap: lxLocked, emissiveIntensity: 0.52, roughness: 0.55,
    });
    this.ownedMats.push(this.labExitStatusMat);
    this.decor(-5.85, 2.50, -34.0, 0.04, 0.24, 0.88, this.mats.steelDark, false);
    const lxFace = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.20), this.labExitStatusMat);
    lxFace.position.set(-5.825, 2.50, -34.0);
    lxFace.rotation.y = Math.PI / 2;
    this.ownedGeos.push(lxFace.geometry);
    (this.zoneGroups.get(this.buildZone) ?? this.scene).add(lxFace);

    // İzole Numune & Ekipman Hazırlık Yan Odası (X: 4..10, Z: -42..-26)
    this.solid(4.0, H / 2, -27.5, T, H, 3.0, this.labWallMat, 'wall', true, 0.25);        // Z: -29.0..-26.0
    this.solid(4.0, 3.15, -30.55, T, 1.3, 3.1, this.labWallMat, 'wall', true, 0.25);      // kapı üstü (Z: -32.1..-29.0)
    this.solid(4.0, 3.15, -34.8, T, 1.3, 5.4, this.labWallMat, 'wall', true, 0.25);       // cam üstü (Z: -37.5..-32.1)
    this.solid(4.0, 0.55, -34.8, T, 1.1, 5.4, this.mats.steel);                           // cam altı
    this.solid(4.0, H / 2, -39.75, T, H, 4.5, this.labWallMat, 'wall', true, 0.25);       // Z: -42.0..-37.5
    const labGlass = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 1.4), this.mats.glass);
    labGlass.rotation.y = Math.PI / 2;
    labGlass.position.set(4.0, 1.80, -34.8);
    this.scene.add(labGlass);
    this.world.add([3.92, 1.1, -37.5], [4.08, 2.5, -32.1], 'glass');
    this.decor(4.0, 1.12, -34.8, 0.28, 0.06, 5.4, this.mats.steelDark, false);
    this.decor(4.0, 2.48, -34.8, 0.28, 0.06, 5.4, this.mats.steelDark, false);
    for (const mz of [-37.46, -34.8, -32.14]) {
      this.decor(4.0, 1.80, mz, 0.28, 1.42, 0.06, this.mats.steelDark, false);
    }

    // Hazırlık odası iç ekipmanları
    this.solid(9.35, 0.45, -34.5, 0.85, 0.90, 4.0, this.mats.steelDark, 'prop');
    this.decor(9.35, 0.92, -34.5, 0.90, 0.05, 4.08, this.mats.steel, false);
    this.solid(9.45, 1.05, -30.2, 0.65, 2.1, 1.15, this.mats.steel, 'prop');
    this.solid(9.45, 1.05, -28.0, 0.65, 2.1, 1.15, this.mats.steelDark, 'prop');

    // ---------- RAF 04: Açılabilir Çift Kapaklı Ekipman Dolabı (SMG + İlk Yardım + Mühimmat içeride) ----------
    const labGrp = this.zoneGroups.get(this.buildZone) ?? this.scene;
    const cabX = 7.3, cabZ = -41.2;
    this.solid(cabX, 1.15, cabZ - 0.34, 1.56, 2.30, 0.08, this.mats.steelDark, 'prop'); // tam kapalı iç sırt
    this.solid(cabX - 0.74, 1.15, cabZ, 0.08, 2.30, 0.76, this.mats.steelDark, 'prop'); // sol yan
    this.solid(cabX + 0.74, 1.15, cabZ, 0.08, 2.30, 0.76, this.mats.steelDark, 'prop'); // sağ yan
    this.decor(cabX, 2.26, cabZ, 1.56, 0.08, 0.76, this.mats.steelDark, false);         // üst tabla
    this.decor(cabX, 0.05, cabZ, 1.56, 0.10, 0.76, this.mats.steelDark, false);         // alt tabla
    this.decor(cabX, 0.68, cabZ - 0.02, 1.40, 0.05, 0.64, this.cleanCabMat, false);      // orta raf (kulpsuz düz çelik)
    this.decor(cabX, 1.28, cabZ - 0.02, 1.40, 0.05, 0.64, this.cleanCabMat, false);      // üst raf (kulpsuz düz çelik)
    this.decor(cabX, 1.72, cabZ - 0.27, 1.38, 0.80, 0.04, this.cleanCabMat, false);      // düz silah askı panosu (arka kulp yok)
    // Sağ bölmede yatay SMG için iki askı pimi (dipçik solda, namlu sağda)
    this.decor(cabX + 0.04, 1.62, cabZ - 0.20, 0.04, 0.04, 0.12, this.mats.steelYellow, false);
    this.decor(cabX + 0.42, 1.62, cabZ - 0.20, 0.04, 0.04, 0.12, this.mats.steelYellow, false);

    // Görsel 3: Daha yumuşak iç şerit aydınlatma
    this.raf04LightMat = new THREE.MeshStandardMaterial({ color: 0x222a2c, emissive: 0xd8f4ff, emissiveIntensity: 0 });
    this.ownedMats.push(this.raf04LightMat);
    const stripGeo = new THREE.BoxGeometry(1.12, 0.03, 0.06);
    this.ownedGeos.push(stripGeo);
    const strip = new THREE.Mesh(stripGeo, this.raf04LightMat);
    strip.position.set(cabX, 2.20, cabZ + 0.14);
    labGrp.add(strip);
    this.raf04InteriorLight = new THREE.PointLight(0xd8f4ff, 0, 3.8, 2.0);
    this.raf04InteriorLight.position.set(cabX, 1.82, cabZ + 0.10);
    labGrp.add(this.raf04InteriorLight);

    const leafGeo = new THREE.BoxGeometry(0.66, 2.10, 0.04);
    const trimVGeo = new THREE.BoxGeometry(0.05, 2.10, 0.052);
    const handleGeo = new THREE.BoxGeometry(0.035, 0.22, 0.05);
    const hingeGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.09, 8);
    const lockGeo = new THREE.BoxGeometry(0.05, 0.08, 0.035);
    this.ownedGeos.push(leafGeo, trimVGeo, handleGeo, hingeGeo, lockGeo);

    const mkCabDoor = (side: -1 | 1): THREE.Group => {
      const pivot = new THREE.Group();
      pivot.position.set(cabX + side * 0.68, 1.15, cabZ + 0.37);
      const leaf = new THREE.Mesh(leafGeo, this.mats.steel);
      leaf.position.x = -side * 0.33;
      leaf.castShadow = true;
      leaf.receiveShadow = true;
      const stile = new THREE.Mesh(trimVGeo, this.mats.steelDark);
      stile.position.x = -side * 0.64;
      const handle = new THREE.Mesh(handleGeo, this.mats.steelYellow);
      handle.position.set(-side * 0.56, 0.02, 0.038);
      for (const hy of [-0.68, 0.68]) {
        const hg = new THREE.Mesh(hingeGeo, this.mats.steelDark);
        hg.position.set(0, hy, 0.012);
        pivot.add(hg);
      }
      if (side === -1) {
        const lk = new THREE.Mesh(lockGeo, this.mats.gunBlack);
        lk.position.set(-side * 0.63, 0.02, 0.03);
        pivot.add(lk);
      }
      pivot.add(leaf, stile, handle);
      labGrp.add(pivot);
      return pivot;
    };
    this.raf04LeftPivot = mkCabDoor(-1);
    this.raf04RightPivot = mkCabDoor(1);

    // Görsel 3: Tabela üst çerçevenin üstüne yükseltildi ve iki kısa ayakla dolaba sabitlendi
    for (const bx of [cabX - 0.52, cabX + 0.52]) {
      this.decor(bx, 2.38, cabZ + 0.24, 0.05, 0.22, 0.05, this.mats.steelDark, false);
    }
    this.sign(cabX, 2.60, cabZ + 0.26, 0, 'RAF 04 · EKİPMAN', 'HAZIRLIK VE DEPOLAMA', '#101d20', '#9ad8e8', 1.66, 0.36);

    this.interactables.push({
      id: 'raf04_cabinet',
      label: '[E] Ekipman Dolabını Aç',
      pos: new THREE.Vector3(cabX, 1.24, cabZ + 0.42),
      radius: 2.3,
      used: false,
      enabled: true,
      mesh: this.raf04LeftPivot,
      onUse: () => {
        if (this.campaign.raf04Opened) return;
        this.campaign.raf04Opened = true;
        this.raf04OpenTarget = 1;
        if (this.raf04LightMat) this.raf04LightMat.emissiveIntensity = 0.95;
        if (this.raf04InteriorLight) this.raf04InteriorLight.intensity = 1.15;
        for (const iid of ['weapon_smg', 'lab_medkit', 'raf04_ammo']) {
          const item = this.interactables.find((i) => i.id === iid);
          if (item && !item.used) item.enabled = true;
        }
        this.events.onCampaignNotice?.('RAF 04 açıldı! İçeride hafif makineli, ilk yardım ve mühimmat var.', 3.4);
        this.events.onCampaignChanged?.();
      },
    });

    // Görsel 6: Doğu duvar boruları + kuzey/güney uç flanşları
    this.pipe(9.72, 3.45, -26.05, 9.72, 3.45, -41.92, 0.05, this.mats.pipe);
    this.pipe(9.72, 3.28, -26.05, 9.72, 3.28, -41.92, 0.036, this.mats.paintRed);
    for (const fz of [-26.05, -41.90]) {
      this.decor(9.72, 3.45, fz, 0.16, 0.16, 0.06, this.mats.steelDark, false);
      this.decor(9.72, 3.28, fz, 0.13, 0.13, 0.06, this.mats.steelDark, false);
    }
    for (const cz of [-28.5, -33.5, -38.5]) {
      this.decor(9.78, 3.55, cz, 0.16, 0.48, 0.06, this.mats.steelDark, false);
    }

    // ---------- Görsel 5: İki Orta Ekipman Grubu + Flanşlı, Çarpışmalı Borular ----------
    const machineSteel = new THREE.MeshStandardMaterial({ color: 0x3b484e, roughness: 0.56, metalness: 0.34 });
    this.ownedMats.push(machineSteel);
    // Grup 1 (Kuzey-orta): HEPA Filtre Ünitesi
    this.solid(-1.1, 0.88, -37.0, 1.35, 1.76, 1.05, machineSteel, 'prop');
    this.decor(-1.1, 1.12, -36.46, 0.96, 0.86, 0.05, this.mats.steel, false);
    this.decor(-1.1, 1.12, -37.54, 0.96, 0.86, 0.05, this.mats.steel, false);
    this.decor(-1.1, 1.80, -37.0, 1.20, 0.10, 0.90, this.mats.steel, false);
    this.pipe(-1.1, 1.84, -37.0, -1.1, H, -37.0, 0.16, this.mats.pipe);
    this.decor(-1.1, 1.86, -37.0, 0.40, 0.08, 0.40, this.mats.steelDark, false); // taban flanşı
    this.decor(-1.1, H - 0.04, -37.0, 0.42, 0.08, 0.42, this.mats.steelDark, false); // tavan flanşı
    this.world.add([-1.28, 1.80, -37.18], [-0.92, H, -36.82], 'prop');
    // Grup 2 (Güney-orta): Hava İşleme Makinesi + yan servis panosu
    this.solid(-1.1, 0.82, -31.8, 1.35, 1.64, 1.05, machineSteel, 'prop');
    this.decor(-1.1, 0.96, -31.26, 0.88, 0.72, 0.05, this.mats.steelYellow, false);
    this.decor(-0.38, 0.82, -31.8, 0.14, 0.92, 0.62, this.cleanCabMat, false);
    // Küçük kırmızı vana çarkı (servis panelinde okunur endüstriyel detay)
    const mValveGeo = new THREE.TorusGeometry(0.11, 0.018, 8, 16);
    this.ownedGeos.push(mValveGeo);
    const mValve = new THREE.Mesh(mValveGeo, this.mats.paintRed);
    mValve.rotation.y = Math.PI / 2;
    mValve.position.set(-0.29, 0.92, -31.8);
    labGrp.add(mValve);
    this.pipe(-1.1, 1.68, -31.8, -1.1, H, -31.8, 0.14, this.mats.pipe);
    this.decor(-1.1, 1.70, -31.8, 0.36, 0.08, 0.36, this.mats.steelDark, false);
    this.decor(-1.1, H - 0.04, -31.8, 0.38, 0.08, 0.38, this.mats.steelDark, false);
    this.world.add([-1.26, 1.66, -31.96], [-0.94, H, -31.64], 'prop');
    // İki makine arası flanşlı yatay bağlantı borusu (çarpışmalı: yürüyerek/zıplayarak içinden geçilmez, çömelerek altından geçilebilir)
    this.pipe(-1.1, 1.56, -32.32, -1.1, 1.56, -36.48, 0.09, this.mats.pipe);
    for (const fz of [-32.36, -36.44]) {
      this.decor(-1.1, 1.56, fz, 0.28, 0.28, 0.08, this.mats.steelDark, false);
    }
    this.world.add([-1.20, 1.44, -36.48], [-1.00, 1.68, -32.32], 'prop');

    // Bağlantılı Zemin Çizgileri (beyaz yürüyüş hattı taşınan istasyonlara tam bağlı)
    this.decor(0.0, 0.003, -27.4, 0.12, 0.004, 2.8, this.mats.lineWhite, false);
    this.decor(-1.6, 0.003, -28.8, 3.32, 0.004, 0.12, this.mats.lineWhite, false);
    this.decor(-3.2, 0.003, -34.2, 0.12, 0.004, 10.9, this.mats.lineWhite, false);
    this.decor(-0.8, 0.003, -34.3, 4.92, 0.004, 0.12, this.mats.lineWhite, false);
    this.decor(1.6, 0.003, -37.5, 0.12, 0.004, 6.5, this.mats.lineWhite, false);
    this.decor(-4.55, 0.003, -34.0, 2.75, 0.004, 0.12, this.mats.lineYellow, false);
    for (const mz of [-37.0, -31.8]) {
      this.decor(-1.1, 0.003, mz - 0.72, 1.84, 0.004, 0.09, this.mats.lineYellow, false);
      this.decor(-1.1, 0.003, mz + 0.72, 1.84, 0.004, 0.09, this.mats.lineYellow, false);
      this.decor(-1.98, 0.003, mz, 0.09, 0.004, 1.52, this.mats.lineYellow, false);
      this.decor(-0.22, 0.003, mz, 0.09, 0.004, 1.52, this.mats.lineYellow, false);
    }

    this.addCrate(8.6, -38.6, 1.0, 0.95, 1.0, this.mats.crateOlive);

    // 1) Görsel 7: Karantina Kaydı Terminali batı duvarına yaslı, yürüyüş çizgisinden çekilmiş, büyük ekranlı
    this.solid(-5.50, 0.45, -29.8, 0.74, 0.90, 1.24, this.mats.steelDark, 'prop');
    const tabletStand = new THREE.Group();
    tabletStand.position.set(-5.52, 0.90, -29.8);
    tabletStand.rotation.y = Math.PI / 2;
    const stBaseGeo = new THREE.BoxGeometry(0.38, 0.03, 0.24);
    const stBackGeo = new THREE.BoxGeometry(0.18, 0.24, 0.03);
    const tabCaseGeo = new THREE.BoxGeometry(0.74, 0.44, 0.048);
    const tabScrGeo = new THREE.PlaneGeometry(0.68, 0.38);
    this.ownedGeos.push(stBaseGeo, stBackGeo, tabCaseGeo, tabScrGeo);
    const stBase = new THREE.Mesh(stBaseGeo, this.mats.steel);
    stBase.position.y = 0.015;
    const stBack = new THREE.Mesh(stBackGeo, this.mats.steelDark);
    stBack.position.set(0, 0.14, -0.05);
    stBack.rotation.x = -0.32;
    const tabBody = new THREE.Mesh(tabCaseGeo, this.mats.gunBlack);
    tabBody.position.set(0, 0.27, 0.02);
    tabBody.rotation.x = -0.28;
    tabBody.castShadow = true;
    const logScr = new ScreenCanvas(512, 256);
    this.ownedTexs.push(logScr.texture);
    logScr.draw(
      ['KRİO-KAPSÜL 04 SIZINTISI', 'TAHLİYE SİSTEMİ HATALI!', '[E] KAYDI OKU'],
      '#68e8ff',
      '#06141a',
      'KARANTİNA KAYDI 07-B',
      true,
    );
    const logScrMat = new THREE.MeshBasicMaterial({ map: logScr.texture });
    this.ownedMats.push(logScrMat);
    const logPlane = new THREE.Mesh(tabScrGeo, logScrMat);
    logPlane.position.z = 0.026;
    tabBody.add(logPlane);
    tabletStand.add(stBase, stBack, tabBody);
    labGrp.add(tabletStand);

    this.interactables.push({
      id: 'research_log',
      label: '[E] Karantina Kaydını İncele',
      pos: new THREE.Vector3(-5.42, 1.18, -29.8),
      radius: 2.2,
      used: false,
      enabled: true,
      mesh: tabBody,
      onUse: () => {
        this.logRead = true;
        this.campaign.logRead = true;
        if (!this.campaign.logsFound.includes('quarantine_log')) this.campaign.logsFound.push('quarantine_log');
        this.events.onResearchLogRead?.();
        this.events.onCampaignChanged?.();
        const it = this.interactables.find((i) => i.id === 'research_log');
        if (it) it.used = false;
      },
    });

    // 1B) Görsel 8: Havalandırma Kontrol Konsolu kapıdan ~2.2 m sağda batı duvarına yaslı, aynı dikey eksende hizalı
    const vcZ = -37.2;
    this.solid(-5.56, 0.56, vcZ, 0.62, 1.12, 2.15, this.mats.steelDark, 'prop');
    // Dış kenar boruları yazıları kesmeden kelepçeli ve çarpışmalı tavana çıkar
    for (const pz of [vcZ + 1.02, vcZ - 1.02]) {
      this.pipe(-5.68, 1.12, pz, -5.68, H, pz, 0.055, this.mats.pipe);
      this.decor(-5.80, 2.0, pz, 0.14, 0.08, 0.16, this.mats.steelDark, false);
      this.decor(-5.80, 3.1, pz, 0.14, 0.08, 0.16, this.mats.steelDark, false);
      this.world.add([-5.78, 1.12, pz - 0.08], [-5.58, H, pz + 0.08], 'prop');
    }
    this.ventScreen = new ScreenCanvas(512, 256);
    this.renderVentScreen();
    const ventPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.42), new THREE.MeshBasicMaterial({ map: this.ventScreen.texture }));
    ventPlane.position.set(-5.23, 1.38, vcZ);
    ventPlane.rotation.y = Math.PI / 2;
    labGrp.add(ventPlane);
    this.sign(-5.82, 2.48, vcZ, Math.PI / 2, 'HAVALANDIRMA HEDEFİ: 60 kPa', 'VANA A (+20) · VANA B (-10)', '#0b181c', '#68e8ff', 2.05, 0.40);

    const gaugeGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.05, 20);
    const needleGeo = new THREE.BoxGeometry(0.015, 0.10, 0.02);
    this.ownedGeos.push(gaugeGeo, needleGeo);
    const gauge = new THREE.Mesh(gaugeGeo, this.mats.steel);
    gauge.rotation.z = Math.PI / 2;
    gauge.position.set(-5.26, 1.88, vcZ);
    const needlePivot = new THREE.Group();
    needlePivot.position.set(-5.22, 1.88, vcZ);
    const needle = new THREE.Mesh(needleGeo, this.mats.paintRed);
    needle.position.y = 0.04;
    needlePivot.add(needle);
    this.ventNeedle = needlePivot;
    labGrp.add(gauge, needlePivot);

    const mkWheel = (vz: number, mat: THREE.Material): THREE.Group => {
      const wGrp = new THREE.Group();
      wGrp.position.set(-5.20, 0.88, vz);
      const rimGeo = new THREE.TorusGeometry(0.18, 0.024, 8, 20);
      const spokeGeo = new THREE.BoxGeometry(0.022, 0.34, 0.026);
      const hubGeo = new THREE.CylinderGeometry(0.042, 0.042, 0.08, 12);
      this.ownedGeos.push(rimGeo, spokeGeo, hubGeo);
      const rim = new THREE.Mesh(rimGeo, mat);
      rim.rotation.y = Math.PI / 2;
      const sp1 = new THREE.Mesh(spokeGeo, this.mats.steelDark);
      const sp2 = new THREE.Mesh(spokeGeo, this.mats.steelDark);
      sp2.rotation.x = Math.PI / 2;
      const hub = new THREE.Mesh(hubGeo, this.mats.steel);
      hub.rotation.z = Math.PI / 2;
      wGrp.add(rim, sp1, sp2, hub);
      labGrp.add(wGrp);
      return wGrp;
    };
    this.ventWheelA = mkWheel(vcZ + 0.65, this.mats.steelYellow);
    this.ventWheelB = mkWheel(vcZ - 0.65, this.mats.paintRed);
    this.syncVentGauge();

    this.interactables.push({
      id: 'vent_valve_a',
      label: '[E] Vana A Çevir (+20 kPa)',
      pos: new THREE.Vector3(-5.12, 0.90, vcZ + 0.65),
      radius: 2.2,
      used: false,
      enabled: true,
      mesh: this.ventWheelA,
      onUse: () => {
        this.campaign.valveA = (this.campaign.valveA + 1) % 4;
        this.ventWheelTargetA += Math.PI / 2;
        this.updateVentPuzzle();
        const it = this.interactables.find((i) => i.id === 'vent_valve_a');
        if (it) it.used = false;
      },
    });
    this.interactables.push({
      id: 'vent_valve_b',
      label: '[E] Vana B Çevir (-10 kPa)',
      pos: new THREE.Vector3(-5.12, 0.90, vcZ - 0.65),
      radius: 2.2,
      used: false,
      enabled: true,
      mesh: this.ventWheelB,
      onUse: () => {
        this.campaign.valveB = (this.campaign.valveB + 1) % 4;
        this.ventWheelTargetB += Math.PI / 2;
        this.updateVentPuzzle();
        const it = this.interactables.find((i) => i.id === 'vent_valve_b');
        if (it) it.used = false;
      },
    });

    // 2) Görsel 4: Çıkış Terminali kuzey boş duvarına paralel yaslandı (sağlam ayak, çerçeve, fiziksel kumanda, ortalı tabela)
    const exX = 1.6, exZ = -41.52;
    this.solid(exX, 0.48, exZ, 1.32, 0.96, 0.68, this.mats.steelDark, 'prop');
    this.decor(exX, 1.08, exZ - 0.08, 0.22, 0.24, 0.14, this.mats.gunBlack, false); // sağlam ekran ayağı
    this.decor(exX, 1.38, exZ - 0.06, 1.04, 0.56, 0.10, this.cleanCabMat, false);    // düz ekran çerçevesi (kulpsuz)
    this.decor(exX + 0.48, 1.02, exZ + 0.18, 0.16, 0.08, 0.16, this.mats.steelYellow, false); // fiziksel düğme
    this.elevScreen = new ScreenCanvas(512, 256);
    this.ownedTexs.push(this.elevScreen.texture);
    this.renderElevScreen();
    const elevPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.46), new THREE.MeshBasicMaterial({ map: this.elevScreen.texture }));
    elevPlane.position.set(exX, 1.38, exZ - 0.005);
    labGrp.add(elevPlane);
    this.sign(exX, 2.02, -41.82, 0, 'ÇIKIŞ TERMİNALİ', 'TAHLİYE & BAKIM KATI', '#0a1f1c', '#5affc0', 1.44, 0.34);
    this.interactables.push({
      id: 'elevator_terminal',
      label: '[E] Tahliye Çıkışını Aç',
      pos: new THREE.Vector3(exX, 1.32, exZ + 0.08),
      radius: 2.4,
      used: false,
      enabled: true,
      mesh: elevPlane,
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
        this.syncLabExitIndicator();
        this.renderElevScreen();
        if (this.labScreamerIdx >= 0) {
          this.infected[this.labScreamerIdx]?.wake(0);
        }
        this.events.onElevatorCalled?.();
        this.events.onCampaignChanged?.();
      },
    });

    // RAF 04 içi ekipmanlar (dolap kapalıyken enabled: false — ilk E yalnızca dolabı açar)
    this.addPickup('weapon_smg', '[E] Hafif Makineli Silah Al', cabX + 0.22, 1.66, cabZ - 0.14, 0x55d8ff, 0x1a2c36, () => {
      this.events.onWeaponPickup?.('smg');
    });
    const smgIt = this.interactables.find((i) => i.id === 'weapon_smg');
    if (smgIt) { smgIt.enabled = false; smgIt.radius = 2.1; }

    this.addPickup('lab_medkit', '[E] İlk Yardım Kiti (+35 Sağlık)', cabX - 0.32, 0.78, cabZ + 0.06, 0x35e082, 0x22382c, () =>
      this.events.onMedkitPickup(35),
    );
    const lmkIt = this.interactables.find((i) => i.id === 'lab_medkit');
    if (lmkIt) { lmkIt.enabled = false; lmkIt.radius = 2.0; }

    this.addPickup('raf04_ammo', '[E] Mühimmat Paketi', cabX + 0.32, 0.78, cabZ + 0.06, 0x88cc44, 0x263820, () => {
      this.events.onAmmoPickup(24);
    });
    const raIt = this.interactables.find((i) => i.id === 'raf04_ammo');
    if (raIt) { raIt.enabled = false; raIt.radius = 2.0; }

    // Zırh yeleği (raf yanında yerde, 3B taktik yelek modeli)
    this.addPickup('lab_armor', '[E] Zırh Yeleği (+25 Zırh)', 6.8, 0.14, -38.4, 0x4cb8ff, 0x162d3d, () =>
      this.events.onArmorPickup ? this.events.onArmorPickup(25) : true,
    );

    // Soğuk laboratuvar tavan lambaları + Görsel 3: doğu duvarına paralel, montaj plakalı ve iki uçtan konsollu armatür
    this.lamp(-1.5, H - 0.06, -30.0, 0xe4f6ff, 5.4, 14, false, false);
    this.lamp(0.5, H - 0.06, -37.0, 0xdcf2ff, 5.2, 14, true, false);
    this.lamp(7.2, H - 0.06, -34.0, 0xdceef8, 3.8, 10, false, false);
    for (const wz of [-34.76, -34.24]) {
      this.decor(9.855, 2.55, wz, 0.04, 0.12, 0.10, this.mats.steelDark, false); // duvar montaj plakası
      this.decor(9.70, 2.55, wz, 0.30, 0.04, 0.04, this.mats.steelDark, false);  // konsol kolu (armatür ucuna bağlanır)
    }
    this.decor(9.54, 2.55, -34.5, 0.16, 0.07, 0.64, this.mats.steelDark, false);
    const sconceDiffMat = new THREE.MeshStandardMaterial({ color: 0xffe4c0, emissive: 0xffd2a0, emissiveIntensity: 1.85, roughness: 0.4 });
    this.ownedMats.push(sconceDiffMat);
    const sconceDiff = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.015, 0.56), sconceDiffMat);
    sconceDiff.position.set(9.54, 2.51, -34.5);
    this.ownedGeos.push(sconceDiff.geometry);
    labGrp.add(sconceDiff);
    this.lamp(9.44, 2.44, -34.5, 0xffd2a0, 3.0, 6.5, false, false, true);
  }

  // ---------- 6. Batı Bakım Katı & Başlangıca Kestirme ----------
  private buildWestMaintenanceShortcut(): void {
    const H = 3.6, T = 0.25;
    const midX = -10.5; // Gerçek yürünebilir orta eksen (-14.875 .. -6.125)

    // Görsel 4, 5, 6, 9: 20 cm derinliğinde su havzası (Z: -26.8..-20.2), her iki uçta eşit 1.4 m eğimli rampa
    const basinN = -26.8, basinS = -20.2, rampLen = 1.4, basinDepth = -0.20;
    const flatN = basinN + rampLen; // -25.4
    const flatS = basinS - rampLen; // -21.6
    this.decor(midX, -0.05, (-42.0 + basinN) / 2, 9.0, 0.1, basinN - -42.0, this.mats.floor, false, 0.25); // kuru kuzey (-42..-26.8)
    this.decor(midX, basinDepth - 0.05, (flatN + flatS) / 2, 9.0, 0.1, flatS - flatN, this.mats.floor, false, 0.25); // havza düz tabanı
    this.decor(midX, -0.05, (basinS + 2.0) / 2, 9.0, 0.1, 2.0 - basinS, this.mats.floor, false, 0.25); // kuru güney (-20.2..+2.0)
    this.world.addFloorZone({ minX: -15.0, maxX: -6.0, minZ: basinN, maxZ: basinS, y: basinDepth, rampNorth: rampLen, rampSouth: rampLen });

    // Eğimli rampalar (boşluksuz birleşim, doğru UV ölçeği — uzamış doku/siyah yarık yok)
    const rampHyp = Math.hypot(rampLen, Math.abs(basinDepth));
    const rampAngle = Math.atan2(Math.abs(basinDepth), rampLen);
    const westGrp = this.zoneGroups.get(this.buildZone) ?? this.scene;
    const mkRamp = (cz: number, sign: 1 | -1) => {
      const geo = new THREE.PlaneGeometry(9.0, rampHyp);
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 9.0 * 0.25, uv.getY(i) * rampHyp * 0.25);
      this.ownedGeos.push(geo);
      const m = new THREE.Mesh(geo, this.mats.floor);
      // PlaneGeometry yerel +Y ekseni -Math.PI/2 dönüşte dünya -Z (kuzey) olur -> +sign doğru eğim yönüdür
      m.rotation.set(-Math.PI / 2 + sign * rampAngle, 0, 0);
      m.position.set(midX, basinDepth * 0.5, cz);
      m.receiveShadow = true;
      westGrp.add(m);
    };
    mkRamp(basinN + rampLen / 2, 1);  // kuzey rampa (Z: -26.8 yüksek -> -25.4 alçak)
    mkRamp(basinS - rampLen / 2, -1); // güney rampa (Z: -21.6 alçak -> -20.2 yüksek)

    // Görsel 4: Sarı yön çizgisi orta eksende (X=-10.5) kuru zemin, her iki rampa ve havza tabanında aynı doğrultuda devam eder
    const wetLineMat = new THREE.MeshStandardMaterial({ color: 0x6f5a1e, roughness: 0.36, metalness: 0.08 });
    this.ownedMats.push(wetLineMat);
    this.decor(midX, 0.003, (-41.95 + basinN) / 2, 0.12, 0.004, basinN - -41.95, this.mats.lineYellow, false);
    this.decor(midX, 0.003, (basinS + 1.8) / 2, 0.12, 0.004, 1.8 - basinS, this.mats.lineYellow, false);
    this.decor(midX, basinDepth + 0.006, (flatN + flatS) / 2, 0.12, 0.004, flatS - flatN + 0.04, wetLineMat, false);
    for (const [rcz, sgn] of [[basinN + rampLen / 2, 1], [basinS - rampLen / 2, -1]] as const) {
      const rlGeo = new THREE.PlaneGeometry(0.12, rampHyp + 0.03);
      this.ownedGeos.push(rlGeo);
      const rl = new THREE.Mesh(rlGeo, wetLineMat);
      rl.rotation.set(-Math.PI / 2 + sgn * rampAngle, 0, 0);
      rl.position.set(midX, basinDepth * 0.5 + 0.006, rcz);
      westGrp.add(rl);
    }

    // Tavan ve doğu kestirme bağlantısı
    this.decor(midX, H + 0.05, -20.0, 9.2, 0.1, 44.2, this.mats.concrete, false, 0.25);
    this.decor(-5.5, -0.05, -1.0, 1.0, 0.1, 6.2, this.mats.floor, false, 0.25);
    this.decor(-5.5, H + 0.05, -1.0, 1.2, 0.1, 6.2, this.mats.concrete, false, 0.25);

    // Batı dış duvar (X = -15.0): Z=-29..-27 arası Veri Merkezi Kapısı boşluğu!
    this.solid(-15.0, H / 2, -12.5, T, H, 29.0, this.mats.concreteBlock);
    this.solid(-15.0, H / 2, -35.5, T, H, 13.0, this.mats.concreteBlock);
    this.solid(-15.0, 3.0, -28.0, T, 1.2, 2.0, this.mats.concreteBlock);
    this.solid(-10.125, H / 2, 2.0, 10.0, H, T, this.mats.concreteBlock);

    // Bölüm 6: Veri Merkezi Kapısı
    const dcCol = this.world.add([-15.08, 0, -29.0], [-14.92, 2.4, -27.0], 'door');
    const dcDoor = new Door({ cx: -15.0, cz: -28.0, width: 2.0, height: 2.4, normal: 'x', auto: true, locked: true, lampSide: 'right', lampFace: 1, lampY: 2.68 }, dcCol, this.mats.steel, this.mats.steelDark, this.mats.hazard);
    dcDoor.onMove = (open) => this.events.onDoorMove(new THREE.Vector3(-15.0, 1.2, -28.0), open);
    this.scene.add(dcDoor.group);
    this.doors.push(dcDoor);
    (this as { dataCenterDoor: Door }).dataCenterDoor = dcDoor;
    this.sign(-14.84, 2.68, -28.0, Math.PI / 2, 'VERİ MERKEZİ', 'SU/ELEKTRİK TEHLİKESİNİ GİDER', '#0c1820', '#68e8ff', 1.92, 0.40);

    // Görsel 5: Kirli soğuk gri-mavi yarı saydam su shader'ı (alttaki rampalar & çizgi görünür; tahliyede tamamen kaybolur)
    const waterNormal = this.mats.floor.normalMap ?? null;
    const waterMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uNormalMap: { value: waterNormal },
        uHasNormal: { value: waterNormal ? 1.0 : 0.0 },
        uSpark: { value: 1.0 },
        uDrain: { value: 0.0 },
        uSparkColor: { value: new THREE.Color(0x6ad8ff) },
      },
      vertexShader: `
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec3 p = position;
          p.z += sin(p.x * 2.2 + uTime * 2.1) * 0.004 + cos(p.y * 2.5 - uTime * 1.8) * 0.003;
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
        uniform float uDrain;
        uniform vec3 uSparkColor;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vec2 p = (vUv - vec2(0.5, 0.5)) * vec2(2.04, 2.04);
          vec2 drainCenter = mix(vec2(0.0, 0.0), vec2(0.76, -0.52), uDrain);
          float dist = length((p - drainCenter) * vec2(1.0, 1.15));
          float maxR = mix(1.22, 0.0, uDrain * 1.02);
          float edgeMask = smoothstep(maxR, maxR - 0.20, dist);
          // Kıyı derinliği: rampalarda daha sığ ve saydam
          float shore = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
          float mask = edgeMask * mix(0.35, 1.0, shore);
          if (mask < 0.01) discard;

          vec2 uv1 = vUv * vec2(4.0, 2.8) + vec2(uTime * 0.035, uTime * 0.02);
          vec2 uv2 = vUv * vec2(3.2, 3.6) - vec2(uTime * 0.028, -uTime * 0.033);
          vec3 n1 = uHasNormal > 0.5 ? texture2D(uNormalMap, uv1).xyz * 2.0 - 1.0 : vec3(sin(uv1.x * 16.0), cos(uv1.y * 16.0), 1.0) * 0.2;
          vec3 n2 = uHasNormal > 0.5 ? texture2D(uNormalMap, uv2).xyz * 2.0 - 1.0 : vec3(cos(uv2.x * 14.0), sin(uv2.y * 14.0), 1.0) * 0.2;
          vec3 n = normalize(vec3((n1.xy + n2.xy) * 0.42, 1.0));
          vec3 toCam = cameraPosition - vWorldPos;
          vec3 viewDir = length(toCam) > 1e-4 ? normalize(toCam) : vec3(0.0, 1.0, 0.0);
          float fresnel = pow(max(1.0 - max(dot(viewDir, vec3(0.0, 1.0, 0.0)), 0.0), 1e-4), 3.0);
          vec3 halfDir = normalize(normalize(vec3(0.2, 1.0, -0.15)) + viewDir);
          float spec = pow(max(dot(n.xzy, halfDir), 1e-4), 56.0);

          float boltWave = abs(vUv.y - 0.5 + 0.11 * sin(vUv.x * 15.0 + uTime * 11.0) + 0.05 * cos(vUv.x * 31.0 - uTime * 19.0));
          float arcFlash = step(0.66, sin(uTime * 17.5) * sin(uTime * 11.3));
          float arc = smoothstep(0.022, 0.0, boltWave) * smoothstep(0.45, 0.05, length(vUv - 0.5)) * arcFlash * uSpark;

          vec3 col = mix(vec3(0.04, 0.07, 0.09), vec3(0.10, 0.17, 0.21), fresnel * 0.65);
          col += vec3(0.32, 0.48, 0.56) * spec * 0.36;
          col += uSparkColor * (arc * 1.4 + fresnel * 0.06 * uSpark);
          float alpha = clamp((0.36 + fresnel * 0.22 + spec * 0.10 + arc * 0.45) * mask, 0.0, 0.72);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.westWaterMat = waterMat;
    this.ownedMats.push(waterMat);
    const waterGeo = new THREE.PlaneGeometry(8.8, basinS - basinN - 0.2, 28, 20);
    this.ownedGeos.push(waterGeo);
    this.westWaterMesh = new THREE.Mesh(waterGeo, waterMat);
    this.westWaterMesh.rotation.x = -Math.PI / 2;
    this.westWaterMesh.position.set(midX, -0.045, (basinN + basinS) / 2);
    westGrp.add(this.westWaterMesh);

    // Koyu ıslak kenar izi (su tahliye edildikten sonra kalır)
    const wetEdgeMat = new THREE.MeshStandardMaterial({
      color: 0x161e22, roughness: 0.28, metalness: 0.08, transparent: true, opacity: 0.52, depthWrite: false,
    });
    this.ownedMats.push(wetEdgeMat);
    this.decor(midX, basinDepth + 0.002, (flatN + flatS) / 2, 8.7, 0.002, flatS - flatN - 0.1, wetEdgeMat, false);

    // Görsel 4: Gömülü emiş çukuru, açık metal ızgara çubukları ve ortada flanşlı emiş ağzı
    const drainX = -6.70, drainZ = -25.0;
    this.decor(drainX, basinDepth + 0.004, drainZ - 0.42, 0.90, 0.016, 0.06, this.mats.steelDark, false);
    this.decor(drainX, basinDepth + 0.004, drainZ + 0.42, 0.90, 0.016, 0.06, this.mats.steelDark, false);
    this.decor(drainX - 0.42, basinDepth + 0.004, drainZ, 0.06, 0.016, 0.84, this.mats.steelDark, false);
    this.decor(drainX + 0.42, basinDepth + 0.004, drainZ, 0.06, 0.016, 0.84, this.mats.steelDark, false);
    this.decor(drainX, basinDepth + 0.002, drainZ, 0.80, 0.004, 0.80, this.mats.gunBlack, false); // çukur tabanı
    for (let gi = -2; gi <= 2; gi++) {
      if (gi === 0) continue; // merkez emiş flanşı için açıklık bırak
      this.decor(drainX + gi * 0.14, basinDepth + 0.011, drainZ, 0.032, 0.010, 0.78, this.mats.steel, false);
    }
    this.decor(drainX, basinDepth + 0.022, drainZ, 0.22, 0.036, 0.22, this.mats.steelDark, false); // merkez flanş tabanı

    this.westSparkLight = new THREE.PointLight(0x44d8ff, 2.2, 6.8, 2);
    this.westSparkLight.position.set(midX, 0.48, (basinN + basinS) / 2);
    this.scene.add(this.westSparkLight);

    // Görsel 4: Koridor orta eksenine (X=-10.5) ve her iki yaklaşımda okunacak yüksekliğe (Y=2.66) ortalanmış uyarı tabelası
    const wDanger = signTexture('DİKKAT · ELEKTRİKLİ SU', 'Pompayı çalıştır veya elektriği kes', { bg: '#241404', fg: '#ffcc33', border: '#ffcc33' });
    const wDrained = signTexture('SU TAHLİYE EDİLDİ', 'Geçiş güvenli', { bg: '#082014', fg: '#5aff9a', border: '#5aff9a' });
    const wCut = signTexture('ELEKTRİK KESİLDİ', 'Geçiş güvenli', { bg: '#082014', fg: '#5aff9a', border: '#5aff9a' });
    this.ownedTexs.push(wDanger, wDrained, wCut);
    this.westWarnTexs = { danger: wDanger, drained: wDrained, cut: wCut };
    const ws = this.hangingDoubleSign(midX, 2.66, (basinN + basinS) / 2, 0, H, wDanger, wDanger, '#ffcc33', 2.45, 0.44);
    this.westWarnMat = ws.matFront;
    (ws.panel.children[1] as THREE.Mesh).material = ws.matFront;

    // Görsel 6 & 9: Yeniden modellenen kompakt endüstriyel tahliye pompası (cıvatalı şase, motor, gövde, manometre, bağlı lamba)
    const pumpX = -6.58, pumpZ = -28.4;
    this.solid(pumpX, 0.08, pumpZ, 0.86, 0.16, 1.06, this.mats.steelDark, 'prop'); // cıvatalı şase
    for (const bx of [-0.36, 0.36]) {
      for (const bz of [-0.46, 0.46]) {
        this.decor(pumpX + bx, 0.175, pumpZ + bz, 0.05, 0.03, 0.05, this.mats.steel, false);
      }
    }
    this.solid(pumpX, 0.44, pumpZ, 0.72, 0.56, 0.88, this.mats.steelDark, 'prop');
    const motorGrp = new THREE.Group();
    motorGrp.position.set(pumpX, 0.88, pumpZ);
    const motorGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.46, 14);
    const voluteGeo = new THREE.CylinderGeometry(0.20, 0.20, 0.18, 14);
    const coupGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.12, 10);
    const pumpGaugeGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.045, 16);
    const pNeedleGeo = new THREE.BoxGeometry(0.012, 0.068, 0.016);
    const pumpLampGeo = new THREE.SphereGeometry(0.048, 10, 8);
    const lampHoodGeo = new THREE.CylinderGeometry(0.072, 0.072, 0.055, 12);
    this.ownedGeos.push(motorGeo, voluteGeo, coupGeo, pumpGaugeGeo, pNeedleGeo, pumpLampGeo, lampHoodGeo);
    const motor = new THREE.Mesh(motorGeo, this.mats.steelYellow);
    motor.rotation.x = Math.PI / 2;
    motor.position.z = -0.10;
    const coup = new THREE.Mesh(coupGeo, this.mats.steel);
    coup.rotation.x = Math.PI / 2;
    coup.position.z = 0.18;
    const volute = new THREE.Mesh(voluteGeo, this.cleanCabMat);
    volute.rotation.x = Math.PI / 2;
    volute.position.z = 0.30;
    motorGrp.add(motor, coup, volute);
    this.westPumpMotorGrp = motorGrp;

    // Gövdeye fiziksel olarak bağlı manometre + hareketli iğne
    const pGauge = new THREE.Mesh(pumpGaugeGeo, this.mats.steel);
    pGauge.rotation.z = Math.PI / 2;
    pGauge.position.set(pumpX - 0.34, 0.90, pumpZ + 0.28);
    const pgNeedle = new THREE.Group();
    pgNeedle.position.set(pumpX - 0.38, 0.90, pumpZ + 0.28);
    const pnMesh = new THREE.Mesh(pNeedleGeo, this.mats.paintRed);
    pnMesh.position.y = 0.028;
    pgNeedle.add(pnMesh);
    this.westPumpGaugeNeedle = pgNeedle;

    // Gövdeye bağlı metal yuvalı durum lambası (kopuk değil!)
    this.westPumpLampMat = new THREE.MeshStandardMaterial({ color: 0x220806, emissive: 0xffaa22, emissiveIntensity: 1.5 });
    this.ownedMats.push(this.westPumpLampMat);
    const pHood = new THREE.Mesh(lampHoodGeo, this.mats.steelDark);
    pHood.rotation.z = Math.PI / 2;
    pHood.position.set(pumpX - 0.36, 0.98, pumpZ - 0.28);
    const pLamp = new THREE.Mesh(pumpLampGeo, this.westPumpLampMat);
    pLamp.position.set(pumpX - 0.39, 0.98, pumpZ - 0.28);

    const pLever = new THREE.Group();
    pLever.position.set(pumpX - 0.36, 0.56, pumpZ);
    const pArmGeo = new THREE.BoxGeometry(0.24, 0.04, 0.04);
    const pKnobGeo = new THREE.BoxGeometry(0.05, 0.05, 0.14);
    this.ownedGeos.push(pArmGeo, pKnobGeo);
    const pArm = new THREE.Mesh(pArmGeo, this.mats.steel);
    pArm.position.x = -0.12;
    const pKnob = new THREE.Mesh(pKnobGeo, this.mats.paintRed);
    pKnob.position.x = -0.24;
    pLever.add(pArm, pKnob);
    pLever.rotation.z = -0.35;
    this.westPumpLeverPivot = pLever;
    westGrp.add(motorGrp, pGauge, pgNeedle, pHood, pLamp, pLever);

    // Görsel 4 & 5: Duvara yakın dirsekli emiş borusu gider merkez flanşına oturur; çıkış hattı tabelanın kuzey dışından tavana bağlanır
    this.pipeRun([
      [pumpX, 0.42, pumpZ + 0.44],
      [-6.22, 0.42, pumpZ + 0.44],
      [-6.22, 0.42, drainZ],
      [drainX, 0.42, drainZ],
      [drainX, basinDepth + 0.030, drainZ],
    ], 0.056, this.mats.pipe, false);
    this.decor(drainX, basinDepth + 0.044, drainZ, 0.18, 0.028, 0.18, this.mats.steel, false); // emiş ağzı bileziği
    this.pipeRun([
      [pumpX, 0.92, pumpZ - 0.34],
      [-6.22, 0.92, pumpZ - 0.34],
      [-6.22, 0.92, -29.22],
      [-6.22, H, -29.22],
    ], 0.046, this.mats.pipe, false);
    this.decor(-6.22, H - 0.04, -29.22, 0.20, 0.08, 0.20, this.mats.steelDark, false); // tavan flanşı
    for (const cy of [1.6, 2.6]) {
      this.decor(-6.18, cy, -29.22, 0.14, 0.06, 0.16, this.mats.steelDark, false);
    }
    for (const cz of [-27.2, -26.0]) {
      this.decor(-6.16, 0.42, cz, 0.14, 0.16, 0.06, this.mats.steelDark, false);
    }

    // Görsel 9: Pompa duvar tabelası canlı durum metni (HAZIR -> TAHLİYE EDİLİYOR -> TAHLİYE TAMAMLANDI)
    const psReady = signTexture('TAHLİYE POMPASI', 'HAZIR · [E] ÇALIŞTIR', { bg: '#0e1d16', fg: '#72ffaa', border: '#72ffaa' });
    const psDraining = signTexture('TAHLİYE POMPASI', 'TAHLİYE EDİLİYOR...', { bg: '#211906', fg: '#ffcc44', border: '#ffcc44' });
    const psDone = signTexture('TAHLİYE POMPASI', 'TAHLİYE TAMAMLANDI', { bg: '#082014', fg: '#5aff9a', border: '#5aff9a' });
    this.ownedTexs.push(psReady, psDraining, psDone);
    this.westPumpSignTexs = { ready: psReady, draining: psDraining, done: psDone };
    const pSign = this.sign(-6.14, 1.58, pumpZ, -Math.PI / 2, 'TAHLİYE POMPASI', 'HAZIR · [E] ÇALIŞTIR', '#0e1d16', '#72ffaa', 1.24, 0.30);
    this.westPumpSignMat = (pSign.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    this.westPumpSignMat.map = this.westPumpSignMat.emissiveMap = psReady;

    this.interactables.push({
      id: 'drain_west_water',
      label: '[E] Tahliye Pompasını Çalıştır',
      pos: new THREE.Vector3(pumpX - 0.34, 0.88, pumpZ),
      radius: 2.4,
      used: false,
      enabled: true,
      mesh: motor,
      onUse: () => {
        if (this.campaign.waterDrained) return;
        this.campaign.waterDrained = true;
        this.westDrainActive = true;
        if (this.westSparkLight) this.westSparkLight.intensity = 0;
        if (this.westPumpLampMat) this.westPumpLampMat.emissive.setHex(0x28ff78);
        this.syncPumpSign('draining');
        this.syncWestWarnSign();
        this.syncBreachPanels();
        this.syncQuietPanel();
        this.alertEnemiesNoise(pumpX, pumpZ, 16.0);
        this.wakeWestReinforcementsOnce();
        this.dataCenterDoor.setLocked(false);
        this.events.onCampaignNotice?.('Pompa çalıştı! Su gidere çekiliyor, Veri Merkezi kapısı açıldı.', 3.8);
        this.events.onCampaignChanged?.();
      },
    });

    // Görsel 7: Elektrik Kesici panosu + tabelanın dışından geçen ayrı elektrik kablo kanalı
    this.solid(-14.74, 1.18, -30.2, 0.28, 1.18, 0.72, this.mats.steelDark, 'prop');
    this.decor(-14.59, 1.24, -30.2, 0.03, 0.74, 0.56, this.mats.steelYellow, false);
    // Kablo kanalı panonun üst YAN köşesinden (Z=-30.52) çıkar, tabelayı kesmez, ayrı elektrik kanalına bağlanır
    this.decor(-14.76, 1.80, -30.50, 0.09, 0.08, 0.09, this.mats.steel, false);
    this.pipeRun([
      [-14.76, 1.80, -30.50],
      [-14.76, 2.98, -30.50],
      [-14.76, 2.98, -41.80],
    ], 0.030, this.mats.cable, false);
    this.decor(-14.76, 2.98, -30.50, 0.14, 0.14, 0.14, this.mats.steelDark, false); // bağlantı buat kutusu

    const bLampGeo = new THREE.SphereGeometry(0.05, 10, 8);
    this.ownedGeos.push(bLampGeo);
    this.westBreakerLampMat = new THREE.MeshStandardMaterial({ color: 0x220806, emissive: 0xff3322, emissiveIntensity: 1.6 });
    this.ownedMats.push(this.westBreakerLampMat);
    const bHood = new THREE.Mesh(lampHoodGeo, this.mats.steelDark);
    bHood.rotation.z = Math.PI / 2;
    bHood.position.set(-14.56, 1.48, -30.40);
    const bLamp = new THREE.Mesh(bLampGeo, this.westBreakerLampMat);
    bLamp.position.set(-14.53, 1.48, -30.40);
    const bLever = new THREE.Group();
    bLever.position.set(-14.57, 1.12, -30.02);
    const bArmGeo = new THREE.BoxGeometry(0.22, 0.04, 0.04);
    const bGripGeo = new THREE.BoxGeometry(0.05, 0.055, 0.18);
    this.ownedGeos.push(bArmGeo, bGripGeo);
    const bArm = new THREE.Mesh(bArmGeo, this.mats.steel);
    bArm.position.x = 0.11;
    const bGrip = new THREE.Mesh(bGripGeo, this.mats.paintRed);
    bGrip.position.x = 0.22;
    bLever.add(bArm, bGrip);
    bLever.rotation.z = 0.55;
    this.westBreakerLeverPivot = bLever;
    westGrp.add(bHood, bLamp, bLever);

    const bsArmed = signTexture('ELEKTRİK KESİCİ', '[E] ŞALTERİ İNDİR', { bg: '#241304', fg: '#ffcc44', border: '#ffcc44' });
    const bsCut = signTexture('ELEKTRİK KESİCİ', 'HAT KESİLDİ (GÜVENLİ)', { bg: '#082014', fg: '#5aff9a', border: '#5aff9a' });
    this.ownedTexs.push(bsArmed, bsCut);
    this.westBreakerSignTexs = { armed: bsArmed, cut: bsCut };
    const bSign = this.sign(-14.84, 2.02, -30.12, Math.PI / 2, 'ELEKTRİK KESİCİ', '[E] ŞALTERİ İNDİR', '#241304', '#ffcc44', 1.12, 0.30);
    this.westBreakerSignMat = (bSign.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    this.westBreakerSignMat.map = this.westBreakerSignMat.emissiveMap = bsArmed;

    this.interactables.push({
      id: 'cut_west_power',
      label: '[E] Batı Elektrik Kesicisini İndir',
      pos: new THREE.Vector3(-14.50, 1.16, -30.2),
      radius: 2.4,
      used: false,
      enabled: true,
      mesh: bGrip,
      onUse: () => {
        if (this.campaign.westPowerCut) return;
        this.campaign.westPowerCut = true;
        if (this.westSparkLight) this.westSparkLight.intensity = 0;
        if (this.westBreakerLampMat) this.westBreakerLampMat.emissive.setHex(0x28ff78);
        this.syncBreakerSign();
        this.syncWestWarnSign();
        this.syncBreachPanels();
        this.syncQuietPanel();
        this.alertEnemiesNoise(-14.5, -30.2, 16.0);
        this.wakeWestReinforcementsOnce();
        this.dataCenterDoor.setLocked(false);
        this.events.onCampaignNotice?.('Batı elektrik hattı kesildi! Arklar söndü, Veri Merkezi kapısı açıldı.', 3.8);
        this.events.onCampaignChanged?.();
      },
    });

    // Kuzey geçiş duvarı (Z = -42.0): X: -11.5..-8.5 arası İhlal Servis Kapısı (breachDoor)
    // Tam genişlikteki üst duvar (Y: 3.6..5.45) ve X=-16..-15 kapatması buildEvacuationArea() içinde tek parça örülür
    this.solid(-13.25, H / 2, -42.0, 3.6, H, T, this.mats.concreteBlock);
    this.solid(-7.25, H / 2, -42.0, 2.6, H, T, this.mats.concreteBlock);
    this.solid(-10.0, 3.05, -42.0, 3.0, 1.1, T, this.mats.concreteBlock);

    const brCol = this.world.add([-11.5, 0, -42.08], [-8.5, 2.5, -41.92], 'door');
    const brDoor = new Door({ cx: -10.0, cz: -42.0, width: 3.0, height: 2.5, normal: 'z', auto: true, locked: true, lampSide: 'right', lampFace: 1, lampY: 2.94 }, brCol, this.mats.steelYellow, this.mats.steelDark, this.mats.hazard);
    brDoor.onMove = (open) => this.events.onDoorMove(new THREE.Vector3(-10.0, 1.25, -42.0), open);
    this.scene.add(brDoor.group);
    this.doors.push(brDoor);
    (this as { breachDoor: Door }).breachDoor = brDoor;

    // Görsel 10: Sağdaki panel = Manuel Kapı Kolu, Soldaki terminal = Tahliye Öncesi Sistem & Görev Kontrol Noktası
    this.breachPanelLampMat = new THREE.MeshStandardMaterial({ color: 0x220806, emissive: 0xff3322, emissiveIntensity: 1.4 });
    this.ownedMats.push(this.breachPanelLampMat);
    const brLampGeo = new THREE.SphereGeometry(0.038, 10, 8);
    const brBtnGeo = new THREE.BoxGeometry(0.14, 0.06, 0.045);
    this.ownedGeos.push(brLampGeo, brBtnGeo);

    this.solid(-7.4, 0.72, -41.72, 0.80, 1.44, 0.34, this.mats.steelDark, 'prop');
    this.breachManualScreen = new ScreenCanvas(512, 256);
    this.ownedTexs.push(this.breachManualScreen.texture);
    const mrFace = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.32), new THREE.MeshBasicMaterial({ map: this.breachManualScreen.texture }));
    mrFace.position.set(-7.4, 1.20, -41.54);
    const mrLamp = new THREE.Mesh(brLampGeo, this.breachPanelLampMat);
    mrLamp.position.set(-7.10, 1.38, -41.53);
    const mrBtn = new THREE.Mesh(brBtnGeo, this.mats.steelYellow);
    mrBtn.position.set(-7.4, 0.88, -41.53);
    westGrp.add(mrFace, mrLamp, mrBtn);
    this.pipeRun([[-7.4, 1.44, -41.74], [-7.4, H, -41.74]], 0.025, this.mats.cable);
    this.interactables.push({
      id: 'clear_breach_door',
      label: '[E] Sıkışan Tahliye Kapısını Elle Aç',
      pos: new THREE.Vector3(-7.4, 1.14, -41.50),
      radius: 2.4,
      used: false,
      enabled: true,
      mesh: mrFace,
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
        this.syncBreachPanels();
        this.events.onCampaignNotice?.('Sıkışan kapı elle açıldı! Tahliye holüne ilerle.', 3.2);
        this.events.onCampaignChanged?.();
      },
    });

    this.solid(-12.6, 0.72, -41.72, 0.86, 1.44, 0.34, this.mats.steelDark, 'prop');
    this.breachStatusScreen = new ScreenCanvas(512, 256);
    this.ownedTexs.push(this.breachStatusScreen.texture);
    const byFace = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.36), new THREE.MeshBasicMaterial({ map: this.breachStatusScreen.texture }));
    byFace.position.set(-12.6, 1.18, -41.54);
    const byLamp = new THREE.Mesh(brLampGeo, this.breachPanelLampMat);
    byLamp.position.set(-12.26, 1.38, -41.53);
    const byReader = this.decor(-12.6, 0.86, -41.53, 0.16, 0.10, 0.04, this.mats.gunBlack, false, 0.5, true);
    westGrp.add(byFace, byLamp);
    this.pipeRun([[-12.6, 1.44, -41.74], [-12.6, H, -41.74]], 0.025, this.mats.cable);
    this.syncBreachPanels();
    this.interactables.push({
      id: 'breach_override',
      label: '[E] Tahliye Sistem & Görev Durumunu Kontrol Et',
      pos: new THREE.Vector3(-12.6, 1.14, -41.50),
      radius: 2.4,
      used: false,
      enabled: true,
      mesh: byReader,
      onUse: () => {
        const it = this.interactables.find((i) => i.id === 'breach_override');
        if (it) it.used = false;
        this.syncBreachPanels();
        const missing = getMissingMandatoryMissions(this.campaign);
        if (missing.length > 0) {
          const m = missing[0];
          this.events.onCampaignNotice?.(`Sessiz çıkış kilitli (${missing.length} görev eksik). İlk eksik: ${m.label} (${m.location}).`, 4.4);
        } else {
          this.events.onCampaignNotice?.('Tüm ana görevler tamam! Sessiz bakım yolu kullanılabilir.', 3.4);
        }
      },
    });

    // Görsel 15: Batı duvar borularının iki ucu flanşla kuzey (-41.88) ve güney (1.88) duvarlarına bağlı
    this.pipe(-14.82, 3.36, -41.88, -14.82, 3.36, 1.88, 0.065, this.mats.pipe);
    this.pipe(-14.82, 3.20, -41.88, -14.82, 3.20, 1.88, 0.050, this.mats.steelYellow);
    for (const fz of [-41.86, 1.86]) {
      this.decor(-14.82, 3.36, fz, 0.18, 0.18, 0.06, this.mats.steelDark, false);
      this.decor(-14.82, 3.20, fz, 0.16, 0.16, 0.06, this.mats.steelDark, false);
    }
    for (const cz of [-36.0, -31.0, -24.0, -18.0, -10.0, -2.0]) {
      this.decor(-14.85, 3.28, cz, 0.14, 0.30, 0.06, this.mats.steelDark, false);
    }
    // Eski X=-10.0 çizgisi kaldırıldı (sarı hat artık gerçek orta eksen X=-10.5'te kesintisiz!)
    this.sign(-10.5, 2.94, -41.82, 0, 'TAHLİYE ALANI ↑', 'DIŞ ÇIKIŞ RAMPASI', '#0d1a14', '#66ffaa', 2.2, 0.44);

    // Görsel 11: Tavandan 2 kısa metal çubukla asılı, iki yüzü düz okunaklı kestirme tabelası
    const scTexA = signTexture('GÜVENLİK NOKTASI', 'KESTİRME DÖNÜŞÜ →', { bg: '#18140b', fg: '#ffbb44', border: '#ffbb44' });
    const scTexB = signTexture('GÜVENLİK NOKTASI', '← KESTİRME DÖNÜŞÜ', { bg: '#18140b', fg: '#ffbb44', border: '#ffbb44' });
    this.ownedTexs.push(scTexA, scTexB);
    this.hangingDoubleSign(-7.5, 2.86, -1.5, -Math.PI / 2, H, scTexA, scTexB, '#ffbb44', 1.82, 0.42);

    // Keşif 3: Taktik Tüfek (gerçek 3B dünya modeli — sarı çizgi yanında zeminde yan yatmış)
    this.addPickup('weapon_rifle', '[E] Taktik Tüfek Al', -10.5, 0.14, -14.0, 0x66ff99, 0x1a3022, () => {
      this.events.onWeaponPickup?.('rifle');
    });
    this.addPickup('mnt_ammo', '[E] Mühimmat Paketi', -12.6, 0.2, -16.5, 0x88cc44, 0x263820, () => {
      this.events.onAmmoPickup(24);
    });
    this.addPickup('mnt_medkit', '[E] İlk Yardım Kiti (+35 Sağlık)', -12.6, 0.2, -4.2, 0x35e082, 0x22382c, () =>
      this.events.onMedkitPickup(35),
    );

    // Görsel 11: Kapı solunda duvara sabit, canlı ekranlı, kart okuyuculu ve ışıklı erişim paneli
    this.solid(-5.18, 1.18, -2.75, 0.18, 0.56, 0.36, this.mats.steelDark, 'prop');
    const spLocked = signTexture('KİLİTLİ', '[E] KİLİT AÇ', { bg: '#260b0a', fg: '#ff5c4a', border: '#ff5c4a' }, 256, 128);
    const spOpen = signTexture('AÇIK', 'KESTİRME AKTİF', { bg: '#0a2415', fg: '#4dff94', border: '#4dff94' }, 256, 128);
    this.ownedTexs.push(spLocked, spOpen);
    this.shortcutPanelTexs = { locked: spLocked, unlocked: spOpen };
    this.shortcutPanelMat = new THREE.MeshStandardMaterial({
      map: spLocked, emissive: 0xff4b3a, emissiveMap: spLocked, emissiveIntensity: 0.48, roughness: 0.5,
    });
    this.shortcutLampMat = new THREE.MeshStandardMaterial({ color: 0x220806, emissive: 0xff3322, emissiveIntensity: 1.5 });
    this.ownedMats.push(this.shortcutPanelMat, this.shortcutLampMat);
    const spFace = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.14), this.shortcutPanelMat);
    spFace.position.set(-5.28, 1.32, -2.75);
    spFace.rotation.y = -Math.PI / 2;
    const spBtn = this.decor(-5.28, 1.06, -2.75, 0.04, 0.07, 0.12, this.mats.steelYellow, false, 0.5, true);
    this.decor(-5.28, 1.14, -2.87, 0.035, 0.11, 0.07, this.mats.gunBlack, false); // kart okuyucu yuvası
    const spLamp = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), this.shortcutLampMat);
    spLamp.position.set(-5.28, 1.44, -2.63);
    westGrp.add(spFace, spLamp);
    this.interactables.push({
      id: 'unlock_shortcut',
      label: '[E] Güvenlik Kestirmesinin Kilidini Aç',
      pos: new THREE.Vector3(-5.30, 1.18, -2.75),
      radius: 2.3,
      used: false,
      enabled: true,
      mesh: spBtn,
      onUse: () => {
        if (this.shortcutOpened) return;
        this.shortcutOpened = true;
        this.campaign.shortcutOpened = true;
        this.shortcutDoor.setLocked(false);
        this.syncShortcutPanel();
        this.events.onShortcutOpened?.();
        this.events.onCampaignChanged?.();
      },
    });

    // Görsel 3 & 4: Tavan lambaları koridor orta ekseni X=-10.5 boyunca eşit aralıklarla dizildi
    for (const lz of [-39.0, -32.0, -25.0, -18.0, -11.0, -4.0]) {
      const col = lz === -25.0 ? 0xd8eef8 : 0xffaa44;
      const flick = lz === -11.0;
      this.lamp(midX, H - 0.06, lz, col, lz === -25.0 ? 4.4 : 4.2, 12, flick, false);
    }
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

    // Sunucu kabinleri (2 sıra, yumuşatılmış LED şeritleri)
    for (const sx of [-18.0, -21.2]) {
      for (const sz of [-24.5, -31.5]) {
        this.solid(sx, 1.25, sz, 1.0, 2.5, 1.5, this.mats.steelDark, 'prop');
        const led = new THREE.Mesh(
          new THREE.BoxGeometry(0.06, 1.6, 0.12),
          new THREE.MeshStandardMaterial({ color: 0x0a2228, emissive: 0x38e8ff, emissiveIntensity: 0.55 }),
        );
        led.position.set(sx + 0.52, 1.35, sz);
        this.scene.add(led);
      }
    }

    // Görsel 14: Batı duvarında 3 bilgisayarlı çalışma istasyonu (ortada ana terminal, yanlarda yardımcı ekranlar)
    const target = getTargetPersonnel(this.campaign);
    const dcGrp = this.zoneGroups.get(this.buildZone) ?? this.scene;
    this.solid(-22.78, 0.45, -28.6, 0.88, 0.90, 3.20, this.mats.steelDark, 'prop'); // çalışma tezgâhı
    this.decor(-22.78, 0.92, -28.6, 0.92, 0.05, 3.28, this.mats.steel, false);
    // Kasa ve kablo kanalı
    this.decor(-22.96, 0.34, -27.32, 0.24, 0.56, 0.44, this.mats.gunBlack, false);
    this.pipe(-23.22, 0.92, -28.6, -23.22, 0.12, -28.6, 0.03, this.mats.cable);
    this.pipe(-23.22, 0.92, -27.5, -23.22, 0.92, -29.7, 0.025, this.mats.cable);

    // Ana terminal (ortada belirgin, büyük yazı)
    this.decor(-22.94, 1.04, -28.6, 0.12, 0.20, 0.16, this.mats.gunBlack, false);
    this.decor(-22.88, 1.36, -28.6, 0.08, 0.54, 0.98, this.mats.steel, false);
    this.decor(-22.58, 0.955, -28.6, 0.18, 0.03, 0.46, this.mats.gunBlack, false);
    const dcScr = new ScreenCanvas(512, 256);
    this.ownedTexs.push(dcScr.texture);
    dcScr.draw(
      ['PERSONEL YETKİ DOĞRULAMA', '[E] TERMİNALİ AÇ'],
      '#68e8ff',
      '#06121a',
      'SEKTÖR-7 ANA TERMİNAL',
      true,
    );
    const dcPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.90, 0.46), new THREE.MeshBasicMaterial({ map: dcScr.texture }));
    dcPlane.position.set(-22.835, 1.36, -28.6);
    dcPlane.rotation.y = Math.PI / 2;
    dcGrp.add(dcPlane);

    // 2 yardımcı ekran (ağ durumu & sunucu günlüğü — çözümü vermez, tek sefer çizilir)
    const mkAux = (az: number, title: string, lines: string[], col: string) => {
      this.decor(-22.98, 1.04, az, 0.10, 0.18, 0.14, this.mats.gunBlack, false);
      this.decor(-22.92, 1.30, az, 0.07, 0.42, 0.72, this.mats.steelDark, false);
      this.decor(-22.62, 0.955, az, 0.16, 0.03, 0.36, this.mats.gunBlack, false);
      const s = new ScreenCanvas(512, 256);
      this.ownedTexs.push(s.texture);
      s.draw(lines, col, '#051014', title, true);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.34), new THREE.MeshBasicMaterial({ map: s.texture }));
      m.position.set(-22.88, 1.30, az);
      m.rotation.y = Math.PI / 2;
      dcGrp.add(m);
    };
    mkAux(-27.55, 'AĞ DURUMU', ['DIŞ BAĞLANTI: AKTİF', 'İÇ RÖLE: KARANTİNA'], '#7ad8ff');
    mkAux(-29.65, 'ERİŞİM GEÇMİŞİ', ['KAPI 04: LOG OK', 'YEDEK GÜÇ: ÇEVRİMİÇİ'], '#90ffc8');

    // "HATALI YETKİ" levhası ana monitörün tam üst merkezinde hizalı (tekrarlayan "VARDİYA:" öneki temizlenir)
    const shiftClean = target.shift.replace(/^VARDİYA[-:\s]*/i, '').trim();
    this.sign(
      -23.34,
      2.22,
      -28.6,
      Math.PI / 2,
      `HATALI YETKİ: ${target.badgeId}`,
      `VARDİYA: ${shiftClean} · ${target.name}`,
      '#08161e',
      '#68f0ff',
      2.28,
      0.56,
    );

    this.interactables.push({
      id: 'datacenter_terminal',
      label: '[E] Veri Merkezi Terminalini Aç',
      pos: new THREE.Vector3(-22.65, 1.24, -28.6),
      radius: 2.5,
      used: false,
      enabled: true,
      mesh: dcPlane,
      onUse: () => {
        if (!this.campaign.logsFound.includes('datacenter_audit')) this.campaign.logsFound.push('datacenter_audit');
        const it = this.interactables.find((i) => i.id === 'datacenter_terminal');
        if (it) it.used = false;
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
    this.lamp(-22.2, 2.45, -28.6, 0xd8f0ff, 2.6, 6.2, false, false, true);
  }

  private syncVentGauge(): void {
    if (!this.ventNeedle) return;
    const p = computeVentPressure(this.campaign);
    const t = Math.max(0, Math.min(1, p / 100));
    // Sol -120° -> Sağ +120° (60 kPa sağ üst güvenli bölgede)
    this.ventNeedle.rotation.x = 2.0 - t * 4.0;
  }

  private renderVentScreen(): void {
    if (!this.ventScreen) return;
    const p = computeVentPressure(this.campaign);
    const ok = isPressureSafe(this.campaign);
    this.ventScreen.draw(
      [
        `MEVCUT: ${p} kPa  ·  HEDEF: 60 kPa`,
        `VANA A: ${this.campaign.valveA} (+20)  ·  VANA B: ${this.campaign.valveB} (-10)`,
        ok ? 'BASINÇ TAMAM → ÇIKIŞ TERMİNALİ' : 'DURUM: DENGESİZ — VANALARI ÇEVİR',
      ],
      ok ? '#5aff9a' : '#ffbb44',
      ok ? '#03180c' : '#180f04',
      'HAVALANDIRMA KONTROL',
      true,
    );
    this.syncVentGauge();
  }

  private renderElevScreen(): void {
    if (!this.elevScreen) return;
    if (this.elevatorCalled) {
      this.elevScreen.draw(['BATI KAPISI: AÇIK', 'ÇIĞLIKÇI TESPİT EDİLDİ!'], '#ff5544', '#180505', 'TAHLİYE ÇAĞRILDI', true);
    } else if (this.campaign.pressureStabilized) {
      this.elevScreen.draw(['BASINÇ: 60 kPa (HAZIR)', '[E] TAHLİYE ÇIKIŞINI AÇ'], '#5aff9a', '#03180c', 'ÇIKIŞ TERMİNALİ', true);
    } else {
      this.elevScreen.draw(['KİLİTLİ — 60 kPa GEREKLİ', 'ÖNCE BATI VANALARINI AYARLA'], '#ffbb44', '#160d04', 'ÇIKIŞ TERMİNALİ', true);
    }
  }

  private syncLabExitIndicator(): void {
    if (!this.labExitStatusMat || !this.labExitStatusTexs) return;
    const open = !this.labExitDoor.locked;
    const tex = open ? this.labExitStatusTexs.unlocked : this.labExitStatusTexs.locked;
    if (this.labExitStatusMat.map !== tex) {
      this.labExitStatusMat.map = this.labExitStatusMat.emissiveMap = tex;
      this.labExitStatusMat.emissive.setHex(open ? 0x35ff88 : 0xff3b2a);
    }
  }

  private syncWestWarnSign(): void {
    if (!this.westWarnMat || !this.westWarnTexs) return;
    const tex = this.campaign.waterDrained
      ? this.westWarnTexs.drained
      : this.campaign.westPowerCut
        ? this.westWarnTexs.cut
        : this.westWarnTexs.danger;
    if (this.westWarnMat.map !== tex) {
      this.westWarnMat.map = this.westWarnMat.emissiveMap = tex;
      this.westWarnMat.emissive.setHex(isWestHazardCleared(this.campaign) ? 0x5aff9a : 0xffcc33);
    }
  }

  private syncShortcutPanel(): void {
    if (!this.shortcutPanelMat || !this.shortcutPanelTexs) return;
    const open = this.shortcutOpened;
    const tex = open ? this.shortcutPanelTexs.unlocked : this.shortcutPanelTexs.locked;
    if (this.shortcutPanelMat.map !== tex) {
      this.shortcutPanelMat.map = this.shortcutPanelMat.emissiveMap = tex;
      this.shortcutPanelMat.emissive.setHex(open ? 0x35ff88 : 0xff4b3a);
    }
    if (this.shortcutLampMat) this.shortcutLampMat.emissive.setHex(open ? 0x28ff78 : 0xff3322);
  }

  private syncFuseSlotLabel(): void {
    const it = this.interactables.find((i) => i.id === 'install_fuse');
    if (!it) return;
    if (this.campaign.fuseInstalled) {
      it.used = true;
      it.enabled = false;
      it.label = 'Sigorta Takıldı (Devre-2 Aktif)';
    } else if (this.campaign.fusePicked) {
      it.used = false;
      it.enabled = true;
      it.label = '[E] Sigortayı tak';
    } else {
      it.used = false;
      it.enabled = true;
      it.label = '[E] Sigorta yuvasını incele';
    }
  }

  private syncPumpSign(state: 'ready' | 'draining' | 'done'): void {
    if (!this.westPumpSignMat || !this.westPumpSignTexs) return;
    const tex = this.westPumpSignTexs[state];
    if (this.westPumpSignMat.map !== tex) {
      this.westPumpSignMat.map = this.westPumpSignMat.emissiveMap = tex;
      this.westPumpSignMat.emissive.setHex(state === 'draining' ? 0xffcc44 : 0x5aff9a);
    }
  }

  private syncBreakerSign(): void {
    if (!this.westBreakerSignMat || !this.westBreakerSignTexs) return;
    const cut = this.campaign.westPowerCut;
    const tex = cut ? this.westBreakerSignTexs.cut : this.westBreakerSignTexs.armed;
    if (this.westBreakerSignMat.map !== tex) {
      this.westBreakerSignMat.map = this.westBreakerSignMat.emissiveMap = tex;
      this.westBreakerSignMat.emissive.setHex(cut ? 0x5aff9a : 0xffcc44);
    }
  }

  private syncBreachPanels(): void {
    const missing = getMissingMandatoryMissions(this.campaign);
    const doneCount = Math.max(0, 7 - missing.length);
    const quietReady = canOpenQuietExit(this.campaign);
    if (this.breachStatusScreen) {
      const lines =
        missing.length > 0
          ? [
              `GÖREV: ${doneCount}/7  ·  SESSİZ ROTA: KİLİTLİ`,
              `EKSİK: ${missing[0].label.toUpperCase()}`,
              `KONUM: ${missing[0].location.toUpperCase()}`,
            ]
          : [
              'GÖREV: 7/7  ·  TÜMÜ TAMAM',
              'SESSİZ ROTA: HAZIR',
              'HIZLI ROTA: ALARMLI ÇIKIŞ',
            ];
      this.breachStatusScreen.draw(
        lines,
        quietReady ? '#5aff9a' : '#ffcf48',
        quietReady ? '#04180d' : '#1a1204',
        'TAHLİYE SİSTEM DURUMU',
        true,
      );
    }
    if (this.breachManualScreen) {
      const isOpen = this.campaign.breachCleared;
      const lines = isOpen
        ? ['KAPI: AÇIK', 'TAHLİYE HOLÜNE İLERLE']
        : this.campaign.dataChoice !== null
          ? ['KAPI: SIKIŞMIŞ', '[E] KOLU ÇEK VE ELLE AÇ']
          : ['KAPI: KİLİTLİ', 'VERİ MERKEZİ KARARI GEREKLİ'];
      this.breachManualScreen.draw(
        lines,
        isOpen ? '#5aff9a' : this.campaign.dataChoice !== null ? '#ffbb44' : '#ff5a4a',
        isOpen ? '#04180d' : '#1a0c08',
        'TAHLİYE KAPISI · MANUEL',
        true,
      );
    }
    if (this.breachPanelLampMat) {
      this.breachPanelLampMat.emissive.setHex(this.campaign.breachCleared ? 0x28ff78 : 0xff3322);
    }
  }

  private syncQuietPanel(): void {
    const missing = getMissingMandatoryMissions(this.campaign);
    const ready = canOpenQuietExit(this.campaign);
    if (this.quietPanelScreen) {
      const lines = this.quietDoorOpened
        ? ['KAPI: AÇIK', 'ALARMSIZ BAKIM ROTASI']
        : ready
          ? ['DURUM: HAZIR (7/7)', '[E] SESSİZ ÇIKIŞI AÇ']
          : [`KİLİTLİ · ${missing.length} GÖREV EKSİK`, missing[0]?.label.toUpperCase() ?? ''];
      this.quietPanelScreen.draw(
        lines,
        this.quietDoorOpened || ready ? '#5aff9a' : '#ff6644',
        this.quietDoorOpened || ready ? '#04180d' : '#1c0a06',
        'SESSİZ BAKIM KAPISI',
        true,
      );
    }
    if (this.quietPanelLampMat) {
      this.quietPanelLampMat.emissive.setHex(this.quietDoorOpened || ready ? 0x28ff78 : 0xff3322);
    }
  }

  private updateVentPuzzle(): void {
    const ok = isPressureSafe(this.campaign);
    this.campaign.pressureStabilized = ok;
    this.renderVentScreen();
    this.renderElevScreen();
    this.syncBreachPanels();
    this.syncQuietPanel();
    if (ok) {
      this.events.onCampaignNotice?.('Havalandırma basıncı 60 kPa! Artık Çıkış Terminalinden batı kapısını açabilirsin.', 3.6);
    } else {
      this.events.onCampaignNotice?.(`Basınç: ${computeVentPressure(this.campaign)} kPa (Hedef: 60 kPa)`, 1.8);
    }
    this.events.onCampaignChanged?.();
  }

  private wakeWestReinforcementsOnce(): void {
    if (this.campaign.westReinforcementsWoken) return;
    this.campaign.westReinforcementsWoken = true;
    for (const idx of this.westReinforceIndices) {
      const inf = this.infected[idx];
      if (inf && inf.alive) inf.wake(0.6);
    }
  }

  /** Veri merkezi kararını uygular ve Bölüm 7 Karantina İhlalini başlatır. */
  applyDataCenterDecision(choice: Exclude<DataCenterChoice, null>): void {
    if (this.campaign.dataChoice !== null) return;
    this.campaign.dataCenterUnlocked = true;
    this.campaign.dataChoice = choice;
    this.campaign.breachActive = true;
    // Bölüm 7: Tahliye geçiş kapısı sıkışır (elle açma gerekir)
    this.breachDoor.setLocked(true);
    this.syncBreachPanels();
    this.syncQuietPanel();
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

  // ---------- 7. Tahliye Alanı (İki Çıkış Seçimi + Yağmur + Araç Çıkış Kepengi & Servis Yolu) ----------
  private buildEvacuationArea(): void {
    const H = 5.4, T = 0.25;
    // Zemin (X: -16..8, Z: -56..-42): saçak altı kuru beton, yağmur alan dış rampa ıslak beton
    this.decor(-4.0, -0.05, -45.15, 24.4, 0.1, 6.1, this.mats.floor, false, 0.25);
    this.decor(-4.0, -0.05, -52.1, 24.4, 0.1, 7.8, this.mats.wetFloor, false, 0.22);
    // Bekleme holü tavanı (Z: -48.20..-41.85) iki duvara tam bindirilip ışık sızıntısı kesilir
    this.decor(-4.0, H + 0.05, -45.025, 24.6, 0.14, 6.45, this.mats.concrete, true, 0.25);

    // Görsel 6 & 7: Harita dışına çıkış boşluğu (X: -16..-15, Z: -42) ve sağ üst açık duvar (Y: 3.6..5.45) tamamen kapatıldı
    this.solid(-15.5, H / 2, -42.0, 1.25, H, T, this.mats.concreteBlock);
    this.solid(-4.0, 4.525, -42.0, 24.5, 1.85, T, this.mats.concreteBlock);

    // Dış gökyüzü paneli (bulutlu gün ışığı atmosferi — dış servis yolunu da kapsar)
    const skyPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(46.0, 8.6),
      new THREE.MeshBasicMaterial({ color: 0x6b8798, side: THREE.DoubleSide }),
    );
    skyPanel.rotation.x = Math.PI / 2;
    skyPanel.position.set(7.0, H + 0.2, -52.2);
    this.scene.add(skyPanel);

    // Dış duvarlar (Z = -56, X = -16, doğu duvar X = 8 araç çıkış kepengi etrafında bölünür)
    this.solid(-4.0, H / 2, -56.0, 24.4, H, T, this.mats.concreteBlock);
    this.solid(-16.0, H / 2, -49.0, T, H, 14.4, this.mats.concreteBlock);
    this.solid(8.0, H / 2, -46.6, T, H, 9.6, this.mats.concreteBlock);     // Z: -51.4..-41.8
    this.solid(8.0, H / 2, -55.6, T, H, 1.2, this.mats.concreteBlock);     // Z: -56.2..-55.0
    this.solid(8.0, 4.4, -53.2, T, 2.0, 3.6, this.mats.concreteBlock);     // kepenk üstü Z: -55.0..-51.4, Y: 3.4..5.4

    // Motorlu Araç Çıkış Kepengi (X = 8.0, Z = -53.2 merkezli, 3.6 m genişlik x 3.4 m yükseklik)
    const evacGrp = this.zoneGroups.get(this.buildZone) ?? this.scene;
    for (const tz of [-55.0, -51.4]) {
      this.decor(8.0, 1.72, tz, 0.36, 3.44, 0.14, this.mats.steelDark, false);
    }
    this.decor(8.0, 3.50, -53.2, 0.38, 0.22, 3.88, this.mats.steelDark, false);
    const shutterGeo = new THREE.BoxGeometry(0.14, 3.4, 3.56);
    this.ownedGeos.push(shutterGeo);
    const shutter = new THREE.Mesh(shutterGeo, this.mats.steel);
    shutter.position.set(8.0, 1.7, -53.2);
    shutter.castShadow = true;
    shutter.receiveShadow = true;
    evacGrp.add(shutter);
    this.evacShutterMesh = shutter;
    this.evacShutterCollider = this.world.add([7.92, 0, -55.0], [8.08, 3.4, -51.4], 'door');
    this.sign(7.82, 4.02, -53.2, -Math.PI / 2, 'ARAÇ ÇIKIŞ KAPISI', 'OTOMATİK KEPENK · TAHLİYE', '#1c1506', '#ffcb48', 2.4, 0.44);
    this.evacExitLampMats = [];
    for (const lz of [-55.35, -51.05]) {
      const lm = new THREE.MeshStandardMaterial({ color: 0x221004, emissive: 0xffaa22, emissiveIntensity: 1.5 });
      this.ownedMats.push(lm);
      this.evacExitLampMats.push(lm);
      const lMesh = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.18, 0.22), lm);
      lMesh.position.set(7.82, 3.0, lz);
      this.ownedGeos.push(lMesh.geometry);
      evacGrp.add(lMesh);
    }

    // Dış Servis Yolu (X: 8..30, Z: -56.2..-50.0 — kepenk açılınca siyah boşluk görünmez)
    this.decor(19.0, -0.05, -53.1, 22.4, 0.1, 6.2, this.mats.wetFloor, false, 0.22);
    this.decor(19.0, 0.008, -53.2, 22.0, 0.01, 0.14, this.mats.lineYellow, false);
    this.solid(19.0, 0.55, -56.1, 22.2, 1.1, 0.25, this.mats.concreteBlock);
    this.solid(19.0, 0.55, -50.1, 22.2, 1.1, 0.25, this.mats.concreteBlock);
    this.solid(30.0, H / 2, -53.1, 0.35, H, 6.4, this.mats.concreteBlock); // uzak karanlık tesis sınırı
    for (const px of [13.5, 21.5]) {
      this.decor(px, 2.2, -55.8, 0.10, 4.4, 0.10, this.mats.steelDark, false);
      this.decor(px, 4.35, -55.1, 0.12, 0.12, 1.4, this.mats.steelDark, false);
      this.lamp(px, 4.22, -54.6, 0xc8e4f5, 5.2, 15, false, false, true);
    }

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

    // Seçenek B: Uzun Sessiz Bakım Yolu Kapısı (Alarm çalmaz) — Görsel 8: yatay metal kayıt sembolün altında (midBarY: -0.62)
    const quietCol = this.world.add([-13.8, 0, -48.08], [-12.2, 2.4, -47.92], 'door');
    const quietDoor = new Door({ cx: -13.0, cz: -48.0, width: 1.6, height: 2.4, normal: 'z', auto: true, locked: true, midBarY: -0.62 }, quietCol, this.mats.steel, this.mats.steelDark, this.mats.hazard);
    quietDoor.onMove = (open) => this.events.onDoorMove(new THREE.Vector3(-13.0, 1.2, -48.0), open);
    // Tek parça koyu arka plaka + biyotehlike sembolü doğrudan kapı kanadına bağlı (profil kesmez, birlikte yükselir)
    const qPlateGeo = new THREE.BoxGeometry(1.18, 1.18, 0.012);
    const qBioGeo = new THREE.PlaneGeometry(1.12, 1.12);
    this.ownedGeos.push(qPlateGeo, qBioGeo);
    const qPlate = new THREE.Mesh(qPlateGeo, this.cleanCabMat);
    qPlate.position.set(0, 0.16, 0.056);
    const qBio = new THREE.Mesh(qBioGeo, this.getDecalMat('biohazard_stencil'));
    qBio.position.set(0, 0.16, 0.064);
    quietDoor.panel.add(qPlate, qBio);
    this.scene.add(quietDoor.group);
    this.doors.push(quietDoor);
    (this as { quietBypassDoor: Door }).quietBypassDoor = quietDoor;

    // Görsel 14 (önceki turdan): zemine oturan 1.56 m K-07 kargo konteyneri siperi
    this.solid(-10.5, 0.78, -50.4, 1.30, 1.56, 2.80, this.mats.crateOlive, 'prop');
    this.decor(-10.5, 1.56, -50.4, 1.34, 0.05, 2.84, this.mats.steelDark, false);
    for (const sz of [-51.78, -49.02]) {
      this.decor(-10.5, 0.78, sz, 1.34, 1.54, 0.06, this.mats.steelDark, false);
    }
    this.sign(-9.84, 1.02, -50.4, Math.PI / 2, 'K-07', 'KARGO KONTEYNERİ', '#1d2416', '#f2cf58', 0.96, 0.34);
    this.sign(-11.16, 1.02, -50.4, -Math.PI / 2, 'K-07', 'KARGO KONTEYNERİ', '#1d2416', '#f2cf58', 0.96, 0.34);

    // Seçim tabelaları, kat planı panosu ve Görsel 7 temiz bağlantılı zemin çizgileri
    this.sign(0, 3.45, -47.82, 0, 'HIZLI ÇIKIŞ — YÜKLEME KAPISI', 'UYARI: YÜKSEK GÜRÜLTÜ & ALARM', '#200c08', '#ff6a44', 2.9, 0.56);
    this.sign(-13.0, 3.05, -47.82, 0, 'SESSİZ BAKIM YOLU', 'UZUN ROTA · ALARMSIZ ÇIKIŞ', '#0c1c1e', '#68e8ff', 2.4, 0.52);
    this.sign(-4.2, 3.2, -55.82, 0, 'TAHLİYE NOKTASI — SEKTÖR-7', 'YAĞMURLU DIŞ RAMPA', '#0c1e14', '#66ffaa', 3.4, 0.64);
    // Beyaz yürüyüş hattı: breachDoor (-10, -42.15) -> ana eksen (-13..0, -45.0) -> iki kapı eşiği
    this.decor(-10.0, 0.005, -43.575, 0.12, 0.006, 2.85, this.mats.lineWhite, false);
    this.decor(-6.5, 0.005, -45.0, 13.12, 0.006, 0.12, this.mats.lineWhite, false);
    this.decor(-13.0, 0.005, -46.425, 0.12, 0.006, 2.85, this.mats.lineWhite, false);
    this.decor(0.0, 0.005, -46.425, 0.12, 0.006, 2.85, this.mats.lineWhite, false);
    // Sarı eşik güvenlik sınır şeritleri (yalnızca kapı önlerinde)
    this.decor(-13.0, 0.006, -47.55, 1.85, 0.006, 0.14, this.mats.lineYellow, false);
    this.decor(0.0, 0.006, -47.55, 3.10, 0.006, 0.14, this.mats.lineYellow, false);

    // Görsel 12: İki kapı arasındaki geniş boş duvarda tek sefer çizilen Tahliye Kat Planı Panosu
    const fpCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (fpCanvas) {
      fpCanvas.width = 768;
      fpCanvas.height = 384;
      const fctx = fpCanvas.getContext('2d')!;
      fctx.fillStyle = '#0c1419';
      fctx.fillRect(0, 0, 768, 384);
      fctx.strokeStyle = '#58c8e8';
      fctx.lineWidth = 6;
      fctx.strokeRect(10, 10, 748, 364);
      fctx.fillStyle = '#d4f2ff';
      fctx.font = 'bold 30px "Segoe UI", Arial, sans-serif';
      fctx.textAlign = 'center';
      fctx.fillText('TAHLİYE ROTA PLANI — BEKLEME HOLÜ', 384, 54);
      // Basit şema
      fctx.strokeStyle = '#3a5360';
      fctx.lineWidth = 4;
      fctx.strokeRect(90, 96, 588, 224);
      // Sol sessiz rota
      fctx.strokeStyle = '#58e8ff';
      fctx.lineWidth = 10;
      fctx.beginPath(); fctx.moveTo(384, 280); fctx.lineTo(170, 280); fctx.lineTo(170, 140); fctx.stroke();
      fctx.fillStyle = '#58e8ff';
      fctx.font = 'bold 20px "Segoe UI", Arial, sans-serif';
      fctx.fillText('← SESSİZ BAKIM YOLU', 210, 126);
      fctx.fillStyle = '#9fe9f8';
      fctx.font = '16px "Segoe UI", Arial, sans-serif';
      fctx.fillText('ALARMSIZ · 7/7 GÖREV', 210, 152);
      // Sağ gürültülü rota
      fctx.strokeStyle = '#ff6a44';
      fctx.lineWidth = 10;
      fctx.beginPath(); fctx.moveTo(384, 280); fctx.lineTo(598, 280); fctx.lineTo(598, 140); fctx.stroke();
      fctx.fillStyle = '#ff6a44';
      fctx.font = 'bold 20px "Segoe UI", Arial, sans-serif';
      fctx.fillText('HIZLI YÜKLEME KAPISI →', 558, 126);
      fctx.fillStyle = '#ffaf99';
      fctx.font = '16px "Segoe UI", Arial, sans-serif';
      fctx.fillText('UYARI: ALARM ÇALAR', 558, 152);
      // Buradasınız noktası
      fctx.fillStyle = '#ffdf4a';
      fctx.beginPath(); fctx.arc(384, 280, 14, 0, Math.PI * 2); fctx.fill();
      fctx.fillStyle = '#ffdf4a';
      fctx.font = 'bold 18px "Segoe UI", Arial, sans-serif';
      fctx.fillText('BURADASINIZ', 384, 310);
      fctx.fillStyle = '#8aa3b0';
      fctx.font = '15px "Segoe UI", Arial, sans-serif';
      fctx.fillText('DIŞ RAMPA: TELSİZLE KONUM BİLDİR → KURTARMA ARACINA BİN', 384, 352);
      const fpTex = new THREE.CanvasTexture(fpCanvas);
      fpTex.colorSpace = THREE.SRGBColorSpace;
      this.ownedTexs.push(fpTex);
      const fpGeo = new THREE.PlaneGeometry(3.2, 1.6);
      const fpMat = new THREE.MeshStandardMaterial({ map: fpTex, emissive: 0x3b7688, emissiveMap: fpTex, emissiveIntensity: 0.32, roughness: 0.52 });
      this.ownedGeos.push(fpGeo);
      this.ownedMats.push(fpMat);
      this.decor(-6.5, 1.90, -47.85, 3.32, 1.72, 0.05, this.mats.steelDark, false);
      const fpBoard = new THREE.Mesh(fpGeo, fpMat);
      fpBoard.position.set(-6.5, 1.90, -47.81);
      evacGrp.add(fpBoard);
    }

    // Görsel 12: Etkileşim A — Aydınlık, kolu ve kırmızı alarm lambası belirgin Hızlı Yükleme Kapısı paneli
    this.solid(2.2, 0.72, -47.62, 0.74, 1.44, 0.34, this.cleanCabMat, 'prop');
    this.decor(2.2, 1.20, -47.44, 0.66, 0.36, 0.02, this.mats.gunBlack, false);
    this.sign(2.2, 1.20, -47.42, 0, 'HIZLI YÜKLEME KAPISI', 'AÇILINCA ALARM ÇALAR', '#240b08', '#ff6a44', 0.62, 0.30);
    const ldLever = this.decor(2.2, 0.86, -47.40, 0.14, 0.24, 0.06, this.mats.steelYellow, false, 0.5, true);
    const ldLamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.044, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x220806, emissive: 0xff3322, emissiveIntensity: 1.6 }),
    );
    ldLamp.position.set(2.48, 1.38, -47.41);
    evacGrp.add(ldLamp);
    this.interactables.push({
      id: 'open_loading_door',
      label: '[E] Yükleme Kapısını Hızla Aç (Gürültülü)',
      pos: new THREE.Vector3(2.2, 1.05, -47.25),
      radius: 2.5,
      used: false,
      enabled: true,
      mesh: ldLever,
      onUse: () => {
        if (this.loadingDoorOpened) return;
        this.loadingDoorOpened = true;
        this.campaign.loadingDoorOpened = true;
        this.evacRoute = 'loud';
        this.campaign.evacRoute = 'loud';
        this.loadingBayDoor.setLocked(false);
        this.syncQuietPanel();
        for (const idx of this.evacGuardIndices) this.infected[idx]?.wake(0.1);
        this.events.onEvacDoorOpened?.('loud');
        this.events.onCampaignChanged?.();
      },
    });

    // Görsel 12: Etkileşim B — Canlı ekranlı, kart okuyuculu, kırmızı→yeşil lambalı Sessiz Bakım Kapısı paneli
    this.solid(-11.4, 0.72, -47.62, 0.82, 1.44, 0.34, this.cleanCabMat, 'prop');
    this.quietPanelScreen = new ScreenCanvas(512, 256);
    this.ownedTexs.push(this.quietPanelScreen.texture);
    const qpFace = new THREE.Mesh(
      new THREE.PlaneGeometry(0.70, 0.35),
      new THREE.MeshBasicMaterial({ map: this.quietPanelScreen.texture }),
    );
    qpFace.position.set(-11.4, 1.18, -47.44);
    this.quietPanelLampMat = new THREE.MeshStandardMaterial({ color: 0x220806, emissive: 0xff3322, emissiveIntensity: 1.5 });
    this.ownedMats.push(this.quietPanelLampMat);
    const qpLamp = new THREE.Mesh(new THREE.SphereGeometry(0.044, 10, 8), this.quietPanelLampMat);
    qpLamp.position.set(-11.08, 1.38, -47.41);
    const qpReader = this.decor(-11.4, 0.86, -47.43, 0.16, 0.12, 0.04, this.mats.gunBlack, false, 0.5, true);
    evacGrp.add(qpFace, qpLamp);
    this.syncQuietPanel();
    this.interactables.push({
      id: 'open_quiet_door',
      label: '[E] Bakım Geçidini Sessizce Aç',
      pos: new THREE.Vector3(-11.4, 1.05, -47.25),
      radius: 2.5,
      used: false,
      enabled: true,
      mesh: qpReader,
      onUse: () => {
        if (this.quietDoorOpened) return;
        if (!canOpenQuietExit(this.campaign)) {
          const it = this.interactables.find((i) => i.id === 'open_quiet_door');
          if (it) it.used = false;
          const missing = getMissingMandatoryMissions(this.campaign);
          const first = missing[0];
          this.syncQuietPanel();
          this.events.onCampaignNotice?.(
            `Sessiz çıkış kilitli (${missing.length} görev eksik): ${first.label} — ${first.location}.`,
            4.2,
          );
          return;
        }
        this.quietDoorOpened = true;
        this.campaign.quietDoorOpened = true;
        if (!this.loadingDoorOpened) {
          this.evacRoute = 'quiet';
          this.campaign.evacRoute = 'quiet';
        }
        this.quietBypassDoor.setLocked(false);
        this.syncQuietPanel();
        this.events.onEvacDoorOpened?.('quiet');
        this.events.onCampaignChanged?.();
      },
    });

    // Görsel 11 & 12: Özgün detaylı 4x4 zırhlı kurtarma aracı (tam yükseklikte çarpışma, ayrı döner tekerlekler, farlar, açılır arka kapılar)
    const vx = 3.2, vz = -53.2;
    this.evacVehicleCollider = this.world.add([vx - 2.05, 0, vz - 1.22], [vx + 2.05, 3.2, vz + 1.22], 'prop');
    const vHull = new THREE.Group();
    vHull.position.set(vx, 0, vz);
    this.evacVehicleRoot = vHull;

    const armorMat = new THREE.MeshStandardMaterial({ color: 0x3b4d3f, roughness: 0.56, metalness: 0.32 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x1e2528, roughness: 0.62, metalness: 0.55 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x141719, roughness: 0.88, metalness: 0.08 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x525d62, roughness: 0.42, metalness: 0.72 });
    const winMat = new THREE.MeshStandardMaterial({ color: 0x1a2c38, roughness: 0.18, metalness: 0.65 });
    const interiorMat = new THREE.MeshStandardMaterial({ color: 0x0b0f11, roughness: 0.92, metalness: 0.05 });
    const tailMat = new THREE.MeshStandardMaterial({ color: 0x55120c, emissive: 0xff2a18, emissiveIntensity: 1.1 });
    this.evacHeadlightMat = new THREE.MeshStandardMaterial({ color: 0xd8e8ee, emissive: 0xfff0d0, emissiveIntensity: 0.25 });
    this.ownedMats.push(armorMat, trimMat, tireMat, rimMat, winMat, interiorMat, tailMat, this.evacHeadlightMat);

    // Zemin temas gölgesi
    const shadowPlaneGeo = new THREE.PlaneGeometry(4.4, 2.55);
    const shadowPlaneMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.52, depthWrite: false });
    this.ownedGeos.push(shadowPlaneGeo);
    this.ownedMats.push(shadowPlaneMat);
    const contactShadow = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.set(0, 0.012, 0);
    vHull.add(contactShadow);

    const addVBox = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, rx = 0, rz = 0) => {
      const g = new THREE.BoxGeometry(w, h, d);
      this.ownedGeos.push(g);
      const m = new THREE.Mesh(g, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, 0, rz);
      m.castShadow = true;
      m.receiveShadow = true;
      vHull.add(m);
      return m;
    };

    // Ana gövde, kabin, eğimli kaput, ön cam, koyu iç hacim, tamponlar, çamurluklar, yan aynalar ve arka basamak
    addVBox(2.90, 1.56, 2.12, -0.52, 1.24, 0, armorMat);            // kapalı kasa
    addVBox(2.60, 0.14, 1.96, -0.52, 2.08, 0, trimMat);             // tavan rafı
    addVBox(1.12, 1.02, 2.04, 1.42, 0.96, 0, armorMat);             // motor bölmesi
    addVBox(0.92, 0.62, 1.92, 1.08, 1.68, 0, armorMat, 0, -0.18);   // eğimli zırhlı kabin üstü
    addVBox(0.08, 0.50, 1.68, 1.56, 1.68, 0, winMat, 0, -0.28);     // ön cam
    addVBox(0.18, 1.26, 1.62, -1.94, 1.18, 0, interiorMat);         // arka iç karanlık boşluk
    addVBox(0.24, 0.24, 2.24, 2.04, 0.56, 0, trimMat);              // ön çelik tampon
    addVBox(0.22, 0.20, 2.20, -2.04, 0.50, 0, trimMat);             // arka basamak / tampon
    addVBox(3.70, 0.18, 0.26, -0.10, 0.44, -1.10, trimMat);         // sol basamak/marşpiyel
    addVBox(3.70, 0.18, 0.26, -0.10, 0.44, 1.10, trimMat);          // sağ basamak/marşpiyel
    for (const sz of [-1.14, 1.14]) {
      addVBox(0.08, 0.22, 0.20, 1.42, 1.52, sz, trimMat);           // yan ayna
      addVBox(1.06, 0.14, 0.28, -1.24, 0.84, sz * 0.94, trimMat);   // arka çamurluk
      addVBox(1.06, 0.14, 0.28, 1.26, 0.84, sz * 0.94, trimMat);    // ön çamurluk
      addVBox(0.08, 0.18, 0.24, -1.99, 0.92, sz * 0.72, tailMat);   // arka stop lambası
      addVBox(0.08, 0.16, 0.26, 1.99, 0.90, sz * 0.66, this.evacHeadlightMat); // ön far
    }

    // Yan tahliye şerit ve yazıları (araca bağlı — hareket ederken birlikte gider)
    const sideSignGeo = new THREE.PlaneGeometry(1.85, 0.44);
    const sideSignTex = signTexture('TAHLİYE · SEKTÖR-7', 'ZIRHLI KURTARMA', { bg: '#18241d', fg: '#6affad', border: '#6affad' });
    const sideSignMat = new THREE.MeshStandardMaterial({ map: sideSignTex, roughness: 0.5, metalness: 0.1 });
    this.ownedGeos.push(sideSignGeo);
    this.ownedTexs.push(sideSignTex);
    this.ownedMats.push(sideSignMat);
    for (const sz of [-1.07, 1.07]) {
      const ss = new THREE.Mesh(sideSignGeo, sideSignMat);
      ss.position.set(-0.52, 1.36, sz);
      ss.rotation.y = sz > 0 ? 0 : Math.PI;
      vHull.add(ss);
    }

    // 4 ayrı dönebilen tekerlek grubu (lastik + çelik jant + bijon göbeği)
    this.evacWheels = [];
    const tireGeo = new THREE.CylinderGeometry(0.44, 0.44, 0.30, 18);
    const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.32, 12);
    const hubGeo = new THREE.BoxGeometry(0.32, 0.08, 0.34);
    this.ownedGeos.push(tireGeo, rimGeo, hubGeo);
    for (const [wx, wz] of [[-1.24, -1.04], [-1.24, 1.04], [1.26, -1.04], [1.26, 1.04]] as const) {
      const wg = new THREE.Group();
      wg.position.set(wx, 0.44, wz);
      const tMesh = new THREE.Mesh(tireGeo, tireMat);
      tMesh.rotation.x = Math.PI / 2;
      tMesh.castShadow = true;
      const rMesh = new THREE.Mesh(rimGeo, rimMat);
      rMesh.rotation.x = Math.PI / 2;
      const hBar = new THREE.Mesh(hubGeo, trimMat);
      wg.add(tMesh, rMesh, hBar);
      vHull.add(wg);
      this.evacWheels.push(wg);
    }

    // Korumalı kafesli tepe lambası (silueti silmeyen dengeli parlaklık)
    const beaconGeo = new THREE.CylinderGeometry(0.11, 0.12, 0.15, 12);
    const cageGeo = new THREE.BoxGeometry(0.30, 0.19, 0.30);
    this.ownedGeos.push(beaconGeo, cageGeo);
    this.evacVehicleBeaconMat = new THREE.MeshStandardMaterial({ color: 0x332206, emissive: 0xffaa22, emissiveIntensity: 1.05 });
    const cageMat = new THREE.MeshStandardMaterial({ color: 0x1e2428, wireframe: true });
    this.ownedMats.push(this.evacVehicleBeaconMat, cageMat);
    const beacon = new THREE.Mesh(beaconGeo, this.evacVehicleBeaconMat);
    beacon.position.set(0.35, 2.22, 0.0);
    const cage = new THREE.Mesh(cageGeo, cageMat);
    cage.position.set(0.35, 2.22, 0.0);
    vHull.add(beacon, cage);

    // Ön far ışığı (sinematikte yanar)
    this.evacHeadlight = new THREE.SpotLight(0xfff1d4, 0, 26, Math.PI * 0.24, 0.65, 1.3);
    this.evacHeadlight.position.set(2.05, 0.96, 0);
    const hlTarget = new THREE.Object3D();
    hlTarget.position.set(12, 0.2, 0);
    vHull.add(this.evacHeadlight, hlTarget);
    this.evacHeadlight.target = hlTarget;

    // Arka açılır çift kapı (batı ucu: X = -1.96 yerel)
    const vDoorGeo = new THREE.BoxGeometry(0.08, 1.24, 0.78);
    this.ownedGeos.push(vDoorGeo);
    const dLeft = new THREE.Group();
    dLeft.position.set(-1.96, 1.18, -0.78);
    const dlMesh = new THREE.Mesh(vDoorGeo, trimMat);
    dlMesh.position.set(0, 0, 0.39);
    dLeft.add(dlMesh);
    const dRight = new THREE.Group();
    dRight.position.set(-1.96, 1.18, 0.78);
    const drMesh = new THREE.Mesh(vDoorGeo, trimMat);
    drMesh.position.set(0, 0, -0.39);
    dRight.add(drMesh);
    this.evacDoorLeftPivot = dLeft;
    this.evacDoorRightPivot = dRight;
    vHull.add(dLeft, dRight);
    // Keep the headlight in the light list even while the courtyard is culled.
    // The vehicle leaves the camera frustum indoors and its lamp stays at zero.
    this.scene.add(vHull);

    // Sarı araç çıkış güzergâhı (telsiz, K-07 ve bariyer bu güzergâhın dışında)
    this.decor(2.2, 0.008, -53.2, 11.4, 0.01, 0.14, this.mats.lineYellow, false);
    this.decor(-6.2, 0.006, -53.2, 1.2, 0.01, 0.8, this.mats.steelDark, false); // avlu gideri
    this.addCrate(-13.6, -54.2, 1.2, 0.9, 1.0, this.mats.steelDark);
    this.addCrate(6.4, -49.5, 1.0, 0.85, 1.0, this.mats.crateOlive);

    // Görsel 9 & 10: Kuzey yan duvarda yağmur siperlikli Saha Haberleşme İstasyonu + katı koruma bariyeri
    const rx = -4.2, rz = -55.48;
    this.solid(rx, 0.62, rz, 0.78, 1.24, 0.44, this.cleanCabMat, 'prop');
    this.decor(rx, 2.08, rz + 0.10, 1.24, 0.06, 0.78, this.mats.steelDark, false); // yağmur siperliği
    this.decor(rx - 0.56, 1.66, rz - 0.16, 0.05, 0.84, 0.05, this.mats.steelDark, false);
    this.decor(rx + 0.56, 1.66, rz - 0.16, 0.05, 0.84, 0.05, this.mats.steelDark, false);
    // Hoparlör ızgarası, spiral kablolu ahize ve ofset anten (yazıyı kesmez!)
    this.decor(rx - 0.22, 1.02, rz + 0.23, 0.22, 0.22, 0.03, this.mats.gunBlack, false);
    const rBody = this.decor(rx + 0.26, 1.06, rz + 0.25, 0.09, 0.26, 0.07, this.mats.gunBlack, false, 0.5, true); // ahize
    this.pipe(rx + 0.26, 0.93, rz + 0.25, rx + 0.18, 0.80, rz + 0.24, 0.016, this.mats.cable);
    this.decor(rx + 0.48, 1.06, rz - 0.04, 0.20, 0.05, 0.05, this.mats.steelDark, false); // anten yan konsolu
    this.decor(rx + 0.62, 1.56, rz - 0.04, 0.024, 1.04, 0.024, this.mats.steel, false); // tabela dışı sağ anten
    this.evacRadioBtnMat = new THREE.MeshStandardMaterial({ color: 0x260806, emissive: 0xff3b2a, emissiveIntensity: 1.5 });
    this.ownedMats.push(this.evacRadioBtnMat);
    const rBtn = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.05), this.evacRadioBtnMat);
    rBtn.position.set(rx + 0.08, 0.96, rz + 0.24);
    this.ownedGeos.push(rBtn.geometry);
    evacGrp.add(rBtn);
    this.evacRadioScreen = new ScreenCanvas(512, 256);
    this.ownedTexs.push(this.evacRadioScreen.texture);
    const rsFace = new THREE.Mesh(
      new THREE.PlaneGeometry(0.56, 0.28),
      new THREE.MeshBasicMaterial({ map: this.evacRadioScreen.texture }),
    );
    rsFace.position.set(rx, 1.42, rz + 0.04);
    this.ownedGeos.push(rsFace.geometry);
    evacGrp.add(rsFace);
    this.setEvacRadioCalledVisual();
    this.sign(rx, 1.80, rz - 0.26, 0, 'TAHLİYE TELSİZİ', 'SAHA HABERLEŞME İSTASYONU', '#0b181e', '#68f0ff', 1.18, 0.28);

    // Katı, zemine ankrajlı kısa sarı-siyah koruma bariyeri (telsizin doğu yanında, araç yolunun dışında)
    this.solid(-3.0, 0.44, -55.30, 0.24, 0.88, 0.90, this.mats.hazard, 'prop');
    this.decor(-3.0, 0.05, -55.30, 0.34, 0.10, 0.98, this.mats.steelDark, false);

    this.interactables.push({
      id: 'evac_radio',
      label: '[E] Tahliye Telsizinden Konum Bildir',
      pos: new THREE.Vector3(rx, 1.16, rz + 0.28),
      radius: 2.5,
      used: false,
      enabled: true,
      mesh: rBody,
      onUse: () => {
        if (this.campaign.evacRadioCalled) return;
        this.campaign.evacRadioCalled = true;
        this.setEvacRadioCalledVisual();
        this.evacDoorTarget = 1;
        const boardIt = this.interactables.find((i) => i.id === 'evac_board');
        if (boardIt) boardIt.enabled = true;
        this.events.onCampaignNotice?.('Konum bildirildi! Kurtarma aracının arka kapıları açıldı — araca bin.', 4.2);
        this.events.onCampaignChanged?.();
      },
    });

    // Final Adım 2: Kurtarma Aracına Biniş (sinematik finali başlatır)
    this.interactables.push({
      id: 'evac_board',
      label: '[E] Tahliyeyi Tamamla',
      pos: new THREE.Vector3(0.45, 1.1, -53.2),
      radius: 2.6,
      used: false,
      enabled: false,
      onUse: () => {
        if (!this.campaign.evacRadioCalled || this.evacCinematicDone || this.evacBoardingActive) return;
        this.evacBoardingActive = true;
        this.evacCinematicDone = true;
        this.evacDoorTarget = 0;
        const it = this.interactables.find((i) => i.id === 'evac_board');
        if (it) { it.used = true; it.enabled = false; }
        this.events.onStartEvacCinematic?.();
      },
    });

    // Dışarıdan süzülen soğuk gün ışığı (açık dış avlunun tam üstüne alındı — kapalı hole sızmaz)
    const daylight = new THREE.DirectionalLight(0xc2dff0, 1.85);
    daylight.position.set(-2, 14, -51.5);
    daylight.target.position.set(-2, 0, -53.0);
    daylight.castShadow = true;
    daylight.shadow.mapSize.set(1024, 1024);
    daylight.shadow.bias = -0.0005;
    daylight.shadow.normalBias = 0.03;
    daylight.shadow.camera.near = 1;
    daylight.shadow.camera.far = 42;
    daylight.shadow.camera.left = -16;
    daylight.shadow.camera.right = 18;
    daylight.shadow.camera.top = 12;
    daylight.shadow.camera.bottom = -12;
    this.evacDaylight = daylight;
    this.scene.add(daylight, daylight.target);

    // Kuzey/güney dış duvarlarına çelik kollu 2 dış projektör
    const mkFlood = (fx: number, fz: number, dirZ: 1 | -1) => {
      this.decor(fx, 4.45, fz + dirZ * 0.24, 0.08, 0.08, 0.48, this.mats.steelDark, false);
      this.decor(fx, 4.38, fz + dirZ * 0.46, 0.46, 0.16, 0.22, this.mats.steel, false);
      this.lamp(fx, 4.26, fz + dirZ * 0.50, 0xc8e4f5, 6.2, 18, false, false, true);
    };
    mkFlood(-4.0, -55.82, 1);
    mkFlood(-4.0, -48.18, -1);
    // Görsel 7: Bekleme holü iç aydınlatması koridor boyunca yumuşak sıcak beyaz olarak eşit dağıtıldı
    for (const lx of [-13.0, -8.5, -4.0, 0.5]) {
      this.lamp(lx, H - 0.1, -45.0, 0xffd6a0, 4.4, 13, false, false);
    }

    // Yağmur çizgileri (dış avlu ve çıkış servis yolunu kapsar)
    const count = 300;
    const pos = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) {
      const rx = -15.5 + Math.random() * 41.0;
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
      // Bölüm 5 & 7: Batı Bakım (başlangıç yönleri çeşitlendirildi — yan yana aynı duruşta beklemezler)
      [-10.2, -36.5, 2.1, 1, 'fast', 'breach'],
      [-11.8, -14.5, -1.2, 0, 'heavy', 'breach'],
      [-11.6, -24.8, 1.7, 0, 'slow', 'west_guard'],
      [-8.4, -19.2, -2.4, 1, 'fast', 'west_guard'],
      [-13.0, -17.0, 0.65, 0, 'heavy', 'west_guard'],
      // Pompa/şalter ilk çalıştırıldığında bir kez uyanan yan geçit takviyeleri
      [-12.6, -7.2, -1.5, 1, 'fast', 'west_reinforce'],
      [-8.2, -8.8, 2.5, 0, 'slow', 'west_reinforce'],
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
      if (tag === 'west_reinforce') this.westReinforceIndices.push(i);
      if (tag === 'evac_guard') this.evacGuardIndices.push(i);
    });
  }

  /** Harita genelinde kullanılan paylaşımlı 3B taktik zırh yeleği modeli (sırtı zeminde düz yatar). */
  private createArmorVestModel(pos: THREE.Vector3): THREE.Group {
    if (!this.armorVestMats) {
      const lc = typeof document !== 'undefined' ? document.createElement('canvas') : null;
      let labelTex: THREE.CanvasTexture | null = null;
      if (lc) {
        lc.width = 128; lc.height = 48;
        const lctx = lc.getContext('2d')!;
        lctx.fillStyle = '#0e1824';
        lctx.fillRect(0, 0, 128, 48);
        lctx.strokeStyle = '#62c4ff';
        lctx.lineWidth = 4;
        lctx.strokeRect(3, 3, 122, 42);
        lctx.fillStyle = '#8ad8ff';
        lctx.font = 'bold 26px "Segoe UI", Arial, sans-serif';
        lctx.textAlign = 'center';
        lctx.textBaseline = 'middle';
        lctx.fillText('ZIRH', 64, 25);
        labelTex = new THREE.CanvasTexture(lc);
        labelTex.colorSpace = THREE.SRGBColorSpace;
        this.ownedTexs.push(labelTex);
      }
      const fabric = new THREE.MeshStandardMaterial({ color: 0x1b2738, roughness: 0.84, metalness: 0.08 });
      const plate = new THREE.MeshStandardMaterial({ color: 0x101824, roughness: 0.66, metalness: 0.24 });
      const buckle = new THREE.MeshStandardMaterial({ color: 0x3b4852, roughness: 0.45, metalness: 0.72 });
      const label = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: labelTex ?? undefined,
        emissive: 0x3ea8e8,
        emissiveIntensity: 0.22,
        roughness: 0.5,
      });
      this.armorVestMats = { fabric, plate, buckle, label };
      this.ownedMats.push(fabric, plate, buckle, label);
    }
    const m = this.armorVestMats;
    const vest = new THREE.Group();
    // Ana gövde (sırt + yan kanatlar)
    const torsoGeo = new THREE.BoxGeometry(0.42, 0.46, 0.11);
    const strapGeo = new THREE.BoxGeometry(0.09, 0.18, 0.09);
    const plateGeo = new THREE.BoxGeometry(0.32, 0.28, 0.045);
    const molleGeo = new THREE.BoxGeometry(0.30, 0.025, 0.018);
    const buckleGeo = new THREE.BoxGeometry(0.06, 0.045, 0.06);
    const tagGeo = new THREE.PlaneGeometry(0.14, 0.052);
    this.ownedGeos.push(torsoGeo, strapGeo, plateGeo, molleGeo, buckleGeo, tagGeo);

    const torso = new THREE.Mesh(torsoGeo, m.fabric);
    torso.castShadow = true;
    torso.receiveShadow = true;
    vest.add(torso);
    // U-şeklinde boyun açıklığı bırakan omuz askıları
    for (const sx of [-0.145, 0.145]) {
      const strap = new THREE.Mesh(strapGeo, m.fabric);
      strap.position.set(sx, 0.29, 0.0);
      strap.castShadow = true;
      vest.add(strap);
    }
    // Ön balistik göğüs plakası + MOLLE dikiş şeritleri
    const plate = new THREE.Mesh(plateGeo, m.plate);
    plate.position.set(0, -0.02, 0.062);
    plate.castShadow = true;
    vest.add(plate);
    for (const my of [-0.11, -0.05, 0.01]) {
      const bar = new THREE.Mesh(molleGeo, m.fabric);
      bar.position.set(0, my, 0.088);
      vest.add(bar);
    }
    // Yan gergi tokaları
    for (const sx of [-0.225, 0.225]) {
      for (const by of [-0.12, 0.06]) {
        const bk = new THREE.Mesh(buckleGeo, m.buckle);
        bk.position.set(sx, by, 0.01);
        vest.add(bk);
      }
    }
    // Küçük açık mavi "ZIRH" etiketi
    const tag = new THREE.Mesh(tagGeo, m.label);
    tag.position.set(0, 0.08, 0.089);
    vest.add(tag);

    // Sırtı zemine gelecek şekilde yatır ve altını Y=pos.y üzerine tam oturt
    const wrapper = new THREE.Group();
    vest.rotation.x = -Math.PI / 2;
    wrapper.add(vest);
    wrapper.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(wrapper);
    wrapper.position.set(pos.x, pos.y - b.min.y, pos.z);
    wrapper.rotation.y = (pos.x + pos.z) * 0.25;
    (this.zoneGroups.get(this.buildZone) ?? this.scene).add(wrapper);
    return wrapper;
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
    if (this.powerOn && this.terminalUsed) {
      this.termScreen.drawStatus(
        'SEKTÖR-7 — GEÇİŞ ONAYLI',
        '#5aff9a',
        '#03160c',
        [
          { img: this.fluentIcons.lockOpen, color: '#5aff9a', text: 'DEPO KAPISI: KİLİT AÇIK' },
          { img: this.fluentIcons.warning, color: '#ffbb44', text: 'GÜÇ: AKTİF (%100)' },
        ],
        ['> TERMİNAL ONAYI: VERİLDİ', '> GÖREV: DEPOYA İLERLE'],
        '#a8ffd0',
      );
    } else if (this.powerOn && !this.terminalUsed) {
      this.termScreen.drawStatus(
        'TERMİNAL ONAYI BEKLENİYOR',
        '#ffc83c',
        '#1a1203',
        [
          { img: this.fluentIcons.lockClosed, color: '#ffc83c', text: 'DEPO KAPISI: ONAY GEREKLİ' },
          { img: this.fluentIcons.warning, color: '#5aff9a', text: 'GÜÇ: AKTİF (%100)' },
        ],
        ['> [E] DEPO GEÇİŞİNE İZİN VER'],
        '#ffe69c',
      );
    } else if (this.terminalUsed) {
      this.termScreen.drawStatus(
        'SEKTÖR-7 — İZİN KAYITLI',
        '#6dffb0',
        '#03160c',
        [
          { img: this.fluentIcons.lockClosed, color: '#ff5242', text: 'DEPO KAPISI: GÜÇ GEREKLİ' },
          { img: this.fluentIcons.warning, color: '#ffb844', text: 'GÜÇ: KESİK (%0)' },
        ],
        ['> İZİN: KAYDEDİLDİ', '> JENERATÖRÜ ÇALIŞTIR'],
        '#90ffc8',
      );
    } else {
      this.termScreen.drawStatus(
        'SEKTÖR-7 GÜVENLİK',
        '#ffbe55',
        '#140b03',
        [
          { img: this.fluentIcons.lockClosed, color: '#ff4b3a', text: 'DEPO KAPISI: KİLİTLİ' },
          { img: this.fluentIcons.warning, color: '#ffaa33', text: 'GÜÇ: KESİK (%0)' },
        ],
        ['> [E] DEPO GEÇİŞİNE İZİN VER', '> YEDEK: BAKIM GEÇİDİ →'],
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
    // Jeneratör açılınca depo düşmanları kademeli uyanır (aynı karede toplu A* yükünü önler)
    this.infected.slice(1, 5).forEach((inf, i) => inf.wake(0.4 + i * 1.0));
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

    const usedSet = new Set(wd.usedInteractables);
    // Eski kayıt uyumluluğu: pompalıyı zaten almış oyuncu depoya girmiştir -> geride kilitli kalmasın
    if (this.powerOn && usedSet.has('weapon_shotgun')) {
      this.terminalUsed = true;
      this.campaign.terminalUsed = true;
    }

    if (this.powerOn) {
      this.leverPivot.rotation.x = -0.55;
      this.genLeverAnim = 1;
      this.genLeverTarget = 1;
      if (this.genGlbLeverPivot) this.genGlbLeverPivot.rotation.x = 1.52;
      this.genBeaconMat.emissive.setHex(0x28ff70);
      for (const bm of this.genGlbBeaconMats) bm.emissive.setHex(0x28ff70);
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
    this.syncSecurityDoorState();
    if (this.campaign.freightRerouted) {
      this.freightAnimActive = false;
      this.freightAnimT = 5.0;
      this.setFreightCratePose(-3.25, 0.85);
      if (this.freightLampMat) this.freightLampMat.emissive.setHex(0x30ff80);
      this.updateFreightScreen('open', 1.0);
      this.researchDoor.setLocked(false);
      this.updateResearchDoorIndicator(true);
    }
    this.ventWheelTargetA = this.campaign.valveA * (Math.PI / 2);
    this.ventWheelAngleA = this.ventWheelTargetA;
    if (this.ventWheelA) this.ventWheelA.rotation.x = this.ventWheelAngleA;
    this.ventWheelTargetB = this.campaign.valveB * (Math.PI / 2);
    this.ventWheelAngleB = this.ventWheelTargetB;
    if (this.ventWheelB) this.ventWheelB.rotation.x = this.ventWheelAngleB;
    this.renderVentScreen();
    if (this.elevatorCalled) {
      this.labExitDoor.setLocked(false);
      this.savedCheckpoints.add('research_exit');
    }
    this.syncLabExitIndicator();
    this.renderElevScreen();
    if (this.campaign.waterDrained) {
      this.westDrainActive = false;
      this.westDrainAnim = 1;
      if (this.westWaterMat) this.westWaterMat.uniforms.uDrain.value = 1;
      if (this.westWaterMesh) {
        this.westWaterMesh.position.y = -0.205;
        this.westWaterMesh.visible = false;
      }
      if (this.westPumpGaugeNeedle) this.westPumpGaugeNeedle.rotation.z = -0.6;
      if (this.westPumpLampMat) this.westPumpLampMat.emissive.setHex(0x28ff78);
      if (this.westPumpLeverPivot) this.westPumpLeverPivot.rotation.z = 0.65;
    }
    if (this.campaign.westPowerCut) {
      if (this.westBreakerLampMat) this.westBreakerLampMat.emissive.setHex(0x28ff78);
      if (this.westBreakerLeverPivot) this.westBreakerLeverPivot.rotation.z = -0.65;
    }
    this.syncPumpSign(this.campaign.waterDrained ? 'done' : 'ready');
    this.syncBreakerSign();
    this.syncWestWarnSign();
    if (isWestHazardCleared(this.campaign)) {
      if (this.westSparkLight) this.westSparkLight.intensity = 0;
      this.dataCenterDoor.setLocked(false);
    }
    if (this.campaign.dataChoice !== null) {
      this.savedCheckpoints.add('pre_evac');
    }
    if (this.campaign.breachCleared) {
      this.breachDoor.setLocked(false);
      if (this.breachPanelLampMat) this.breachPanelLampMat.emissive.setHex(0x28ff78);
    }
    this.syncBreachPanels();
    if (this.shortcutOpened) this.shortcutDoor.setLocked(false);
    this.syncShortcutPanel();
    if (this.loadingDoorOpened) {
      this.loadingBayDoor.setLocked(false);
      this.evacRoute = 'loud';
    }
    if (this.quietDoorOpened) {
      this.quietBypassDoor.setLocked(false);
      if (!this.loadingDoorOpened) this.evacRoute = 'quiet';
    }
    this.syncQuietPanel();
    if (this.campaign.evacRadioCalled) {
      this.setEvacRadioCalledVisual();
      this.evacDoorAnim = this.evacDoorTarget = 1;
      if (this.evacDoorLeftPivot) this.evacDoorLeftPivot.rotation.y = 1.65;
      if (this.evacDoorRightPivot) this.evacDoorRightPivot.rotation.y = -1.65;
      const boardIt = this.interactables.find((i) => i.id === 'evac_board');
      if (boardIt) boardIt.enabled = !this.campaign.evacBoarded;
    }

    for (const it of this.interactables) {
      if (usedSet.has(it.id)) {
        it.used = true;
        if (it.mesh) it.mesh.visible = false;
      }
    }
    if (this.campaign.raf04Opened) {
      this.raf04OpenAnim = 1;
      this.raf04OpenTarget = 1;
      if (this.raf04LeftPivot) this.raf04LeftPivot.rotation.y = -1.72;
      if (this.raf04RightPivot) this.raf04RightPivot.rotation.y = 1.72;
      if (this.raf04LightMat) this.raf04LightMat.emissiveIntensity = 0.95;
      if (this.raf04InteriorLight) this.raf04InteriorLight.intensity = 1.15;
      const cabIt = this.interactables.find((i) => i.id === 'raf04_cabinet');
      if (cabIt) cabIt.used = true;
      for (const iid of ['weapon_smg', 'lab_medkit', 'raf04_ammo']) {
        const item = this.interactables.find((i) => i.id === iid);
        if (item && !item.used) item.enabled = true;
      }
    }
    if (this.campaign.fusePicked && this.spareFuseGlb) this.spareFuseGlb.visible = false;
    if (this.campaign.fusePicked && this.fuseStatusLedMat) {
      this.fuseStatusLedMat.emissive.setHex(0x663310);
      this.fuseStatusLedMat.emissiveIntensity = 0.55;
    }
    if (this.campaign.fuseInstalled) {
      if (this.installedFuseGlb) this.installedFuseGlb.visible = true;
      if (this.fuseLatchPivot) this.fuseLatchPivot.rotation.x = 0;
      if (this.fuseSlotLedMat) this.fuseSlotLedMat.emissive.setHex(0x28ff78);
    }
    this.syncFuseSlotLabel();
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

    // Görsel 1: Aynı yedek sigorta modeli KAPI & SİGORTA panosundaki kontak yuvasına montaj için klonlanır
    const instFuse = place('12_Yedek_Sigorta.glb', 14.8, 0.64, pz + 0.22, genZone, { scale: 1.45, ry: 0, align: 'none' });
    if (instFuse) {
      instFuse.visible = this.campaign.fuseInstalled;
      this.installedFuseGlb = instFuse;
    }
    this.syncFuseSlotLabel();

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

    // Güvenlik noktası (9mm başlangıç kutusu — bilgisayardan ayrık konum X=-0.04)
    swapPickup('ammo_desk', 'ammo_box.glb', -0.04, 0.62, -3.42, cpZone, 0.18);
    // Bakım koridoru servis arabası üstü (duvara yaslı tezgah Y=0.84)
    swapPickup('ammo_corridor', 'ammo_box.glb', 11.86, 0.84, -4.34, corrZone, Math.PI / 2, 1, genericAmmo);
    swapPickup('medkit_corridor', 'medkit_case.glb', 11.86, 0.84, -4.86, corrZone, Math.PI / 2, 1, darkMed);
    // Depo, RAF 04 içi (orta raf Y=0.705), Batı Bakım ve Veri Merkezi mühimmat/sağlık modelleri
    swapPickup('wh_ammo', 'ammo_box.glb', -3.8, 0.0, -23.0, whZone, -0.22, 1, genericAmmo);
    swapPickup('lab_medkit', 'medkit_case.glb', 6.98, 0.705, -41.14, labZone, 0.06, 1, darkMed);
    swapPickup('raf04_ammo', 'ammo_box.glb', 7.62, 0.705, -41.14, labZone, -0.08, 1, genericAmmo);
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

  /** Depodaki pompalı, RAF 04'teki hafif makineli ve Batı Bakım'daki taktik tüfeği gerçek 3B dünya modelleriyle değiştirir. */
  attachWeaponWorldModels(): boolean {
    let any = false;
    any = this.attachShotgunWorldModel() || any;
    if (!this.smgWorldAttached && isWeaponGlbLoaded('smg')) {
      const it = this.interactables.find((i) => i.id === 'weapon_smg');
      if (it && !it.used) {
        const smg = cloneWeaponWorldModel('smg', this.mats, 'rack');
        if (smg) {
          // Görsel 3: Üst bölmenin sağında yatay askı (dipçik solda, namlu sağda, geniş yan yüz +Z'de)
          smg.scale.setScalar(0.80);
          smg.position.set(7.46, 1.68, -41.18);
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
    if (!this.rifleWorldAttached && isWeaponGlbLoaded('rifle')) {
      const it = this.interactables.find((i) => i.id === 'weapon_rifle');
      if (it && !it.used) {
        const rifle = cloneWeaponWorldModel('rifle', this.mats);
        if (rifle) {
          // Batı Bakım'da sarı çizgi yanında zeminde yan yatmış gerçek taktik tüfek
          rifle.position.set(-10.5, 0.004, -14.0);
          rifle.rotation.y = 0.52;
          rifle.visible = !it.used;
          if (it.mesh) it.mesh.visible = false;
          (this.zoneGroups.get('west') ?? this.scene).add(rifle);
          this.maintenancePropRoots.push(rifle);
          it.mesh = rifle;
          this.rifleWorldAttached = true;
          any = true;
        }
      } else if (it?.used) {
        if (it.mesh) it.mesh.visible = false;
        this.rifleWorldAttached = true;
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

    // Görsel 1: Sigorta kontaklara kayar, kilit mandalı kapanır, yuva LED'i yeşile döner
    if (this.fuseInstallActive) {
      this.fuseInstallAnim = Math.min(1, this.fuseInstallAnim + dt / 0.65);
      const u = this.fuseInstallAnim;
      if (this.installedFuseGlb) {
        const slideT = Math.min(1, u / 0.65);
        this.installedFuseGlb.position.z = THREE.MathUtils.lerp(-14.77 + 0.42, -14.77 + 0.21, slideT);
      }
      if (u > 0.65 && this.fuseLatchPivot) {
        const latchT = (u - 0.65) / 0.35;
        this.fuseLatchPivot.rotation.x = THREE.MathUtils.lerp(-1.15, 0, latchT);
      }
      if (u >= 1) {
        this.fuseInstallActive = false;
        if (this.fuseSlotLedMat) this.fuseSlotLedMat.emissive.setHex(0x28ff78);
        this.syncFuseSlotLabel();
      }
    }

    // RAF 04 ekipman dolabı çift kapak açılma animasyonu (dışa doğru ~98°)
    if (this.raf04OpenAnim !== this.raf04OpenTarget) {
      this.raf04OpenAnim = Math.min(this.raf04OpenTarget, this.raf04OpenAnim + dt * 1.85);
      const u = this.raf04OpenAnim;
      const ease = u * u * (3 - 2 * u);
      if (this.raf04LeftPivot) this.raf04LeftPivot.rotation.y = -ease * 1.72;
      if (this.raf04RightPivot) this.raf04RightPivot.rotation.y = ease * 1.72;
    }

    // Havalandırma vana çarkları yumuşak dönüş animasyonu
    if (this.ventWheelA && Math.abs(this.ventWheelAngleA - this.ventWheelTargetA) > 0.002) {
      this.ventWheelAngleA = THREE.MathUtils.lerp(this.ventWheelAngleA, this.ventWheelTargetA, Math.min(1, dt * 8.0));
      this.ventWheelA.rotation.x = this.ventWheelAngleA;
    }
    if (this.ventWheelB && Math.abs(this.ventWheelAngleB - this.ventWheelTargetB) > 0.002) {
      this.ventWheelAngleB = THREE.MathUtils.lerp(this.ventWheelAngleB, this.ventWheelTargetB, Math.min(1, dt * 8.0));
      this.ventWheelB.rotation.x = this.ventWheelAngleB;
    }

    // Batı Bakım pompa/şalter kolu inişleri ve su seviyesi düşüş animasyonu (~3.5 sn, gider ızgarası ortaya çıkar)
    if (this.westPumpLeverPivot) {
      const tp = this.campaign.waterDrained ? 0.65 : -0.35;
      if (Math.abs(this.westPumpLeverPivot.rotation.z - tp) > 0.005) {
        this.westPumpLeverPivot.rotation.z = THREE.MathUtils.lerp(this.westPumpLeverPivot.rotation.z, tp, Math.min(1, dt * 6.5));
      }
    }
    if (this.westBreakerLeverPivot) {
      const tb = this.campaign.westPowerCut ? -0.65 : 0.55;
      if (Math.abs(this.westBreakerLeverPivot.rotation.z - tb) > 0.005) {
        this.westBreakerLeverPivot.rotation.z = THREE.MathUtils.lerp(this.westBreakerLeverPivot.rotation.z, tb, Math.min(1, dt * 6.5));
      }
    }
    if (this.westDrainActive && this.westDrainAnim < 1) {
      this.westDrainAnim = Math.min(1, this.westDrainAnim + dt / 3.5);
      if (this.westWaterMat) this.westWaterMat.uniforms.uDrain.value = this.westDrainAnim;
      if (this.westWaterMesh) {
        this.westWaterMesh.position.y = THREE.MathUtils.lerp(-0.045, -0.205, this.westDrainAnim);
      }
      if (this.westPumpMotorGrp) {
        this.westPumpMotorGrp.position.x = -6.58 + Math.sin(time * 48) * 0.004;
      }
      if (this.westPumpGaugeNeedle) {
        this.westPumpGaugeNeedle.rotation.z = THREE.MathUtils.lerp(0.0, -1.25, Math.sin(this.westDrainAnim * Math.PI));
      }
      if (this.westDrainAnim >= 1) {
        this.westDrainActive = false;
        if (this.westWaterMesh) this.westWaterMesh.visible = false;
        if (this.westPumpMotorGrp) this.westPumpMotorGrp.position.x = -6.58;
        if (this.westPumpGaugeNeedle) this.westPumpGaugeNeedle.rotation.z = -0.6;
        this.syncPumpSign('done');
      }
    }

    // Zırhlı kurtarma aracı arka çift kapı animasyonu
    if (Math.abs(this.evacDoorAnim - this.evacDoorTarget) > 0.002) {
      this.evacDoorAnim = THREE.MathUtils.lerp(this.evacDoorAnim, this.evacDoorTarget, Math.min(1, dt * 3.2));
      if (this.evacDoorLeftPivot) this.evacDoorLeftPivot.rotation.y = this.evacDoorAnim * 1.65;
      if (this.evacDoorRightPivot) this.evacDoorRightPivot.rotation.y = -this.evacDoorAnim * 1.65;
    }

    // Raylı vinç yük yönlendirme animasyonu (~5.0 sn: ikaz -> kaldır -> sola Hat-B'ye taşı -> indir)
    if (this.freightAnimActive) {
      this.freightAnimT += dt;
      const t = this.freightAnimT;
      const smooth = (a: number, b: number, v: number) => {
        const u = Math.max(0, Math.min(1, (v - a) / (b - a)));
        return u * u * (3 - 2 * u);
      };
      if (this.freightBtnMesh) this.freightBtnMesh.position.z = 0.228;
      if (this.freightLampMat) {
        this.freightLampMat.emissiveIntensity = 1.1 + 0.9 * (0.5 + 0.5 * Math.sin(time * 16.0));
      }
      let cx = 0;
      let cy = 0.85;
      if (t < 0.4) {
        this.updateFreightScreen('lifting', 0);
      } else if (t < 1.8) {
        cy = 0.85 + smooth(0.4, 1.8, t) * 1.20;
        this.updateFreightScreen('lifting', 0);
      } else if (t < 3.8) {
        const p = smooth(1.8, 3.8, t);
        cy = 2.05;
        cx = -3.25 * p;
        this.updateFreightScreen('moving', p);
      } else if (t < 5.0) {
        cy = 2.05 - smooth(3.8, 5.0, t) * 1.20;
        cx = -3.25;
        this.updateFreightScreen('moving', 1.0);
      } else {
        cx = -3.25;
        cy = 0.85;
        this.freightAnimActive = false;
        this.campaign.freightRerouted = true;
        if (this.freightBtnMesh) this.freightBtnMesh.position.z = 0.242;
        if (this.freightLampMat) {
          this.freightLampMat.emissive.setHex(0x30ff80);
          this.freightLampMat.emissiveIntensity = 1.4;
        }
        this.researchDoor.setLocked(false);
        this.updateResearchDoorIndicator(true);
        this.updateFreightScreen('open', 1.0);
        this.syncBreachPanels();
        this.syncQuietPanel();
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

    // Tehlike/alarm ışığı nabzı (renk değişimi yalnızca activateGenerator içinde bir kez yapılır)
    const pulse = 0.65 + 0.35 * Math.sin(time * 4.8);
    const alarmScale = this.powerOn ? 3.2 * pulse : 2.0 * pulse;
    for (let i = 0; i < this.alarmLights.length; i++) this.alarmLights[i].intensity = alarmScale;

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

    const lit = this.litScratch;
    lit.length = 0;
    for (let i = 0; i < this.virtualLamps.length; i++) {
      const vl = this.virtualLamps[i];
      if (vl.current <= 0.05) continue;
      const rawD2 = (vl.pos.x - refX) ** 2 + (vl.pos.z - refZ) ** 2;
      const score = this.prevPoolLamps.has(vl) ? rawD2 - 0.8 : rawD2;
      lit.push({ vl, score });
    }
    lit.sort((a, b) => a.score - b.score);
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

  private setEvacRadioCalledVisual(): void {
    const called = this.campaign.evacRadioCalled;
    if (this.evacRadioScreen) {
      this.evacRadioScreen.draw(
        called
          ? ['KONUM ALINDI · ARACA BİN', 'ARKA KAPILAR AÇIK']
          : ['TAHLİYE FREKANSI: 148.6', '[E] KONUM BİLDİR'],
        called ? '#5aff9a' : '#68f0ff',
        called ? '#04180d' : '#06141a',
        'TAHLİYE TELSİZİ',
        true,
      );
    }
    if (this.evacRadioBtnMat) this.evacRadioBtnMat.emissive.setHex(called ? 0x28ff78 : 0xff3b2a);
    if (this.evacVehicleBeaconMat) this.evacVehicleBeaconMat.emissive.setHex(called ? 0x28ff78 : 0xffaa22);
  }

  /** Eski kayıtta oyuncu artık kapatılmış harita dışı boşlukta başlıyorsa en yakın güvenli noktaya taşır. */
  clampPlayerToWalkable(x: number, z: number): { x: number; z: number } {
    if (z <= -41.9 && z >= -48.1 && x < -15.4) return { x: -10.0, z: -44.5 };
    if (z > -42.1 && x < -14.8) return { x: -10.0, z: -44.5 };
    if (x < -15.6 && z < -48.0) return { x: -13.0, z: -50.5 };
    if (x > 7.6 && z < -48.0) return { x: 4.5, z: -50.5 };
    if (z < -55.6) return { x: Math.max(-15.0, Math.min(6.5, x)), z: -54.0 };
    return { x, z };
  }

  getEvacVehiclePos(out = new THREE.Vector3()): THREE.Vector3 {
    if (this.evacVehicleRoot) out.copy(this.evacVehicleRoot.position);
    else out.set(3.2, 0, -53.2);
    return out;
  }

  /** 8–12 sn oyun içi tahliye sinematiğini sürer (kapı kapanışı -> far + kepenk -> araç çıkışı). */
  updateEvacCinematic(t: number, dt: number): void {
    // 0-2 sn: arka kapılar kapanır
    if (t < 2.0) {
      this.evacDoorTarget = 0;
    }
    if (Math.abs(this.evacDoorAnim - this.evacDoorTarget) > 0.002) {
      this.evacDoorAnim = THREE.MathUtils.lerp(this.evacDoorAnim, this.evacDoorTarget, Math.min(1, dt * 3.8));
      if (this.evacDoorLeftPivot) this.evacDoorLeftPivot.rotation.y = this.evacDoorAnim * 1.65;
      if (this.evacDoorRightPivot) this.evacDoorRightPivot.rotation.y = -this.evacDoorAnim * 1.65;
    }
    // 2-5 sn: farlar yanar, motor hafif titrer, dış çıkış kepengi yükselir
    const lightsOn = t >= 2.0;
    if (this.evacHeadlight) this.evacHeadlight.intensity = lightsOn ? 18 : 0;
    if (this.evacHeadlightMat) this.evacHeadlightMat.emissiveIntensity = lightsOn ? 2.6 : 0.25;
    if (t >= 2.0 && this.evacShutterMesh) {
      const shT = Math.min(1, (t - 2.0) / 2.6);
      const easeSh = shT * shT * (3 - 2 * shT);
      this.evacShutterMesh.position.y = THREE.MathUtils.lerp(1.7, 5.1, easeSh);
      if (this.evacShutterCollider && shT > 0.55) this.evacShutterCollider.enabled = false;
      for (const lm of this.evacExitLampMats) lm.emissive.setHex(shT > 0.4 ? 0x28ff78 : 0xffaa22);
    }
    // 5-9 sn: araç tesisten çıkıp yağmurlu servis yolunda uzaklaşır, tekerlekler alınan mesafeye göre döner
    if (this.evacVehicleRoot) {
      const prevX = this.evacVehicleRoot.position.x;
      if (t >= 5.0) {
        const moveT = Math.min(1, (t - 5.0) / 4.2);
        const easeM = moveT * moveT * (3 - 2 * moveT);
        this.evacVehicleRoot.position.x = THREE.MathUtils.lerp(3.2, 23.5, easeM);
      }
      const dx = this.evacVehicleRoot.position.x - prevX;
      if (Math.abs(dx) > 1e-5) {
        for (const w of this.evacWheels) w.rotation.z -= dx / 0.44;
      }
      this.evacVehicleRoot.position.y = t >= 2.0 && t < 9.5 ? Math.sin(t * 44) * 0.004 : 0;
    }
    // Yağmur yağmaya devam etsin
    if (this.rainPosAttr) {
      const arr = this.rainPosAttr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 6) {
        let ny = arr[i + 1] - dt * 11.5;
        if (ny < 0.05) ny = 5.1;
        arr[i + 1] = ny;
        arr[i + 4] = ny + 0.36;
      }
      this.rainPosAttr.needsUpdate = true;
    }
    if (this.scene.environmentIntensity < 0.75) {
      this.scene.environmentIntensity = THREE.MathUtils.lerp(this.scene.environmentIntensity, 0.75, Math.min(1, dt * 3));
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
    this.freightBtnMesh = null;
    this.elevScreen?.texture.dispose();
    this.elevScreen = null;
    this.labExitStatusMat = null;
    this.labExitStatusTexs = null;
    this.shortcutPanelMat = null;
    this.shortcutPanelTexs = null;
    this.shortcutLampMat = null;
    this.westWarnMat = null;
    this.westWarnTexs = null;
    this.litScratch = [];
    this.breachPanelLampMat = null;
    this.armorVestMats = null;
    this.raf04LeftPivot = null;
    this.raf04RightPivot = null;
    this.raf04LightMat = null;
    this.raf04InteriorLight = null;
    this.ventWheelA = null;
    this.ventWheelB = null;
    this.ventNeedle = null;
    this.westPumpLeverPivot = null;
    this.westPumpLampMat = null;
    this.westBreakerLeverPivot = null;
    this.westBreakerLampMat = null;
    this.westPumpMotorGrp = null;
    this.westPumpGaugeNeedle = null;
    this.westPumpSignMat = null;
    this.westPumpSignTexs = null;
    this.westBreakerSignMat = null;
    this.westBreakerSignTexs = null;
    this.installedFuseGlb = null;
    this.fuseLatchPivot = null;
    this.fuseSlotLedMat = null;
    this.evacDoorLeftPivot = null;
    this.evacDoorRightPivot = null;
    this.evacVehicleBeaconMat = null;
    this.evacVehicleRoot = null;
    this.evacVehicleCollider = null;
    this.evacWheels = [];
    this.evacHeadlightMat = null;
    this.evacHeadlight = null;
    this.evacShutterMesh = null;
    this.evacShutterCollider = null;
    this.evacExitLampMats = [];
    this.evacRadioBtnMat = null;
    this.evacRadioScreen?.texture.dispose();
    this.evacRadioScreen = null;
    this.quietPanelLampMat = null;
    this.breachStatusScreen?.texture.dispose();
    this.breachStatusScreen = null;
    this.breachManualScreen?.texture.dispose();
    this.breachManualScreen = null;
    this.quietPanelScreen?.texture.dispose();
    this.quietPanelScreen = null;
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
