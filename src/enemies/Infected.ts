import * as THREE from 'three';
import { Body, CollisionWorld, makeBody } from '../physics/Colliders';
import { NavGrid, Vec2 } from '../physics/Nav';
import { applyPose, AnimState, buildInfectedRig, InfectedRig, poseFor } from './InfectedRig';
import { createInfectedGlbInstance, InfectedGlbInstance, InfectedType } from './InfectedModelLoader';

export type { InfectedType };

export type InfectedState =
  | 'dormant'
  | 'investigate'
  | 'chase'
  | 'windup'
  | 'attack'
  | 'recover'
  | 'screamPrep'
  | 'scream'
  | 'stagger'
  | 'dead';

export interface ArchetypeSpec {
  type: InfectedType;
  label: string;
  hp: number;
  speed: number;
  damage: number;
  windupDur: number;
  attackDur: number;
  attackRange: number;
  hitRange: number;
  attackCd: number;
  staggerDmgThreshold: number;
  staggerDur: number;
  bodyRadius: number;
  heightScale: number;
  useRunClip: boolean;
  clipBaseSpeed: number;
  screamPrepDur: number;
  screamDur: number;
  screamCooldown: number;
  screamRadius: number;
}

export const INFECTED_ARCHETYPES: Record<InfectedType, ArchetypeSpec> = {
  slow: {
    type: 'slow',
    label: 'YAVAŞ ENFEKTE',
    hp: 100,
    speed: 1.35,
    damage: 15,
    windupDur: 0.68,
    attackDur: 0.38,
    attackRange: 1.35,
    hitRange: 1.85,
    attackCd: 1.15,
    staggerDmgThreshold: 28,
    staggerDur: 0.45,
    bodyRadius: 0.33,
    heightScale: 1.0,
    useRunClip: false,
    clipBaseSpeed: 1.25,
    screamPrepDur: 0,
    screamDur: 0,
    screamCooldown: 0,
    screamRadius: 0,
  },
  fast: {
    type: 'fast',
    label: 'HIZLI ENFEKTE',
    hp: 70,
    speed: 3.15,
    damage: 11,
    windupDur: 0.42,
    attackDur: 0.32,
    attackRange: 1.3,
    hitRange: 1.8,
    attackCd: 0.85,
    staggerDmgThreshold: 18,
    staggerDur: 0.42,
    bodyRadius: 0.30,
    heightScale: 0.96,
    useRunClip: true,
    clipBaseSpeed: 3.0,
    screamPrepDur: 0,
    screamDur: 0,
    screamCooldown: 0,
    screamRadius: 0,
  },
  heavy: {
    type: 'heavy',
    label: 'DAYANIKLI ENFEKTE',
    hp: 240,
    speed: 1.05,
    damage: 26,
    windupDur: 0.85,
    attackDur: 0.44,
    attackRange: 1.5,
    hitRange: 2.05,
    attackCd: 1.4,
    staggerDmgThreshold: 55,
    staggerDur: 0.35,
    bodyRadius: 0.40,
    heightScale: 1.14,
    useRunClip: false,
    clipBaseSpeed: 1.05,
    screamPrepDur: 0,
    screamDur: 0,
    screamCooldown: 0,
    screamRadius: 0,
  },
  screamer: {
    type: 'screamer',
    label: 'ÖZEL ÇIĞLIKÇI',
    hp: 115,
    speed: 1.6,
    damage: 13,
    windupDur: 0.6,
    attackDur: 0.36,
    attackRange: 1.35,
    hitRange: 1.85,
    attackCd: 1.1,
    staggerDmgThreshold: 1,
    staggerDur: 0.65,
    bodyRadius: 0.32,
    heightScale: 1.06,
    useRunClip: false,
    clipBaseSpeed: 1.45,
    screamPrepDur: 1.35,
    screamDur: 0.85,
    screamCooldown: 12,
    screamRadius: 22,
  },
};

export interface WorldCtx {
  world: CollisionWorld;
  nav: NavGrid;
  player: { x: number; y: number; z: number; alive: boolean };
  time: number;
  damagePlayer(amount: number, from: Vec2): void;
  onStep(pos: THREE.Vector3): void;
  onGroan(pos: THREE.Vector3, intensity: number): void;
  onWindup(pos: THREE.Vector3): void;
  onSwing(pos: THREE.Vector3): void;
  onScreamPrep?(pos: THREE.Vector3): void;
  onScreamBlast?(pos: THREE.Vector3, radius: number): void;
  onScreamInterrupted?(pos: THREE.Vector3): void;
}

export type HitZone = 'head' | 'body' | 'legs';

export class Infected {
  readonly spec: ArchetypeSpec;
  readonly root = new THREE.Group();
  readonly rig: InfectedRig;
  private glb: InfectedGlbInstance | null = null;
  private activeGlbAction: THREE.AnimationAction | null = null;

  readonly body: Body;
  hp: number;
  state: InfectedState = 'dormant';
  stateT = 0;
  yaw = 0;
  speed: number;

  private path: Vec2[] = [];
  private investigateTarget: Vec2 | null = null;
  private lastKnownTarget: Vec2 | null = null;
  private senseTimer = 0;
  private lostLosT = 0;
  private searchWaitT = 0;
  private repath = 0;
  private walkPhase = Math.random() * 6;
  private lastStepHalf = 0;
  private attackCd = 0;
  private screamCd = 0.8;
  private screamTriggered = false;
  private groanT = 2 + Math.random() * 4;
  private struck = false;
  private flinch = 0;
  private deadT = 0;
  private despawned = false;
  private fadeCloned = false;
  private fadedMats: THREE.MeshStandardMaterial[] = [];
  private limp: number;
  private stuckT = 0;
  private prevX: number;
  private prevZ: number;
  private visualSkip = 0;
  private visualDtAcc = 0;
  wakeDelay = 0;
  lastActualSpeed = 0;
  private prevActualSpeed = 0;
  private stopLunge = 0;

  constructor(
    readonly id: number,
    x: number,
    z: number,
    yaw: number,
    variant: number,
    readonly type: InfectedType = 'slow',
  ) {
    this.spec = INFECTED_ARCHETYPES[type];
    this.hp = this.spec.hp;
    this.body = makeBody(x, 0, z, this.spec.bodyRadius, 1.8 * this.spec.heightScale);
    this.yaw = yaw;
    this.speed = this.spec.speed * (0.94 + Math.random() * 0.12);
    this.limp = type === 'slow' && Math.random() < 0.6 ? 1 : 0;
    this.repath = 0.25 + (id % 5) * 0.14;
    this.senseTimer = (id % 6) * 0.06;
    this.prevX = x;
    this.prevZ = z;

    this.rig = buildInfectedRig(variant);
    this.root.add(this.rig.root);
    this.root.position.set(x, 0, z);
    this.root.rotation.y = yaw;

    this.tryAttachGlb();
  }

  /** GLB yüklendiyse prosedürel rig'i gizleyip iskeletli GLB mesh'ini bağlar. */
  tryAttachGlb(): boolean {
    if (this.glb) return true;
    const inst = createInfectedGlbInstance(this.type);
    if (!inst) return false;
    this.glb = inst;
    this.rig.root.visible = false;
    this.root.add(inst.root);
    this.activeGlbAction = inst.actions.idle;
    return true;
  }

  /** screamLight gibi PointLight'lar Three.js ışık sayısından düşmesin diye root hep görünür kalır. */
  setVisualVisible(vis: boolean): void {
    this.root.visible = true;
    const actual = this.despawned ? false : vis;
    if (this.glb) {
      this.glb.model.visible = actual;
      this.rig.root.visible = false;
    } else {
      this.rig.root.visible = actual;
    }
  }

  /** Kayıttan dönüldüğünde ölmüş ve silinmiş cesedin yeniden belirmesini önler. */
  markDeadDespawned(): void {
    this.hp = 0;
    this.state = 'dead';
    this.deadT = 10.0;
    this.despawned = true;
    this.setVisualVisible(false);
    if (this.glb?.screamLight) this.glb.screamLight.intensity = 0;
  }

  get isDespawned(): boolean {
    return this.despawned;
  }

  isVisualVisible(): boolean {
    return this.glb ? this.glb.model.visible : this.rig.root.visible;
  }

  get usingGlb(): boolean {
    return this.glb !== null;
  }

  get alive(): boolean {
    return this.state !== 'dead';
  }

  get position(): THREE.Vector3 {
    return this.root.position;
  }

  wake(delay = 0): void {
    if (this.state === 'dormant' || this.state === 'investigate') {
      this.wakeDelay = delay;
      this.state = 'chase';
      this.stateT = -delay;
      this.lostLosT = 0;
    }
  }

  /** Ses kaynağına dönüp araştırmaya geçer (duvar/kapı arkası ani takibe geçmez, kademeli tepki verir). */
  alertNoise(pos: Vec2, radius: number): void {
    if (!this.alive) return;
    if (this.state !== 'dormant' && this.state !== 'investigate') return;
    if (Math.hypot(this.body.x - pos.x, this.body.z - pos.z) > radius) return;
    this.investigateTarget = { x: pos.x, z: pos.z };
    this.wakeDelay = 0.12 + (this.id % 4) * 0.08;
    this.state = 'investigate';
    this.stateT = -this.wakeDelay;
    this.searchWaitT = 0;
    this.repath = 0;
  }

  hitSpheres(): { zone: HitZone; x: number; y: number; z: number; r: number }[] {
    const p = this.body;
    const hs = this.spec.heightScale;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const lean = this.state === 'windup' ? 0.1 : this.state === 'screamPrep' ? 0.18 : this.state === 'chase' ? -0.08 : 0;
    const rs = this.type === 'heavy' ? 1.2 : 1.0;
    return [
      { zone: 'head', x: p.x + fx * (-lean - 0.04), y: 1.56 * hs, z: p.z + fz * (-lean - 0.04), r: 0.19 * rs },
      { zone: 'body', x: p.x + fx * lean * 0.4, y: 1.22 * hs, z: p.z + fz * lean * 0.4, r: 0.30 * rs },
      { zone: 'body', x: p.x, y: 0.90 * hs, z: p.z, r: 0.27 * rs },
      { zone: 'legs', x: p.x, y: 0.45 * hs, z: p.z, r: 0.24 * rs },
    ];
  }

  rayHit(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number): { dist: number; zone: HitZone } | null {
    if (!this.alive) return null;
    let best: { dist: number; zone: HitZone } | null = null;
    for (const s of this.hitSpheres()) {
      const lx = s.x - ox, ly = s.y - oy, lz = s.z - oz;
      const tca = lx * dx + ly * dy + lz * dz;
      if (tca < 0) continue;
      const d2 = lx * lx + ly * ly + lz * lz - tca * tca;
      if (d2 > s.r * s.r) continue;
      const t = tca - Math.sqrt(s.r * s.r - d2);
      if (t <= maxDist && (!best || t < best.dist)) best = { dist: Math.max(0, t), zone: s.zone };
    }
    return best;
  }

  damage(amount: number, zone: HitZone, ctx: WorldCtx): boolean {
    if (!this.alive) return false;
    this.hp -= amount;
    this.flinch = 1;

    // Özel çığlıkçı hazırlık/çığlık sırasında vurulursa çığlık KESİLİR
    const wasScreamPrep = this.state === 'screamPrep' || this.state === 'scream';
    if (this.state === 'dormant') {
      this.state = 'chase';
      this.stateT = 0;
    }

    if (this.hp <= 0) {
      if (wasScreamPrep) ctx.onScreamInterrupted?.(this.position);
      this.state = 'dead';
      this.stateT = 0;
      this.deadT = 0;
      this.rig.eyes.forEach((e) => {
        const m = (e.material as THREE.MeshStandardMaterial).clone();
        m.emissiveIntensity = 0;
        e.material = m;
      });
      if (this.glb?.screamLight) this.glb.screamLight.intensity = 0;
      return true;
    }

    if (wasScreamPrep) {
      this.state = 'stagger';
      this.stateT = 0;
      this.screamCd = 7.0;
      this.screamTriggered = false;
      ctx.onScreamInterrupted?.(this.position);
      return false;
    }

    const shouldStagger =
      zone === 'head' ||
      amount >= this.spec.staggerDmgThreshold ||
      (this.state === 'windup' && this.type !== 'heavy');

    if (shouldStagger) {
      this.state = 'stagger';
      this.stateT = 0;
      this.struck = false;
    }
    ctx.onGroan(this.position, 0.6);
    return false;
  }

  private face(tx: number, tz: number, dt: number, rate = 8): void {
    const target = Math.atan2(-(tx - this.body.x), -(tz - this.body.z));
    let d = target - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * Math.min(1, rate * dt);
  }

  private anim(): AnimState {
    switch (this.state) {
      case 'chase':
      case 'investigate':
        return this.stateT < 0 || this.lastActualSpeed < 0.12 ? 'idle' : 'walk';
      case 'screamPrep':
      case 'scream': return 'windup';
      case 'dormant': return 'idle';
      default: return this.state;
    }
  }

  update(dt: number, ctx: WorldCtx, others: Infected[]): void {
    this.stateT += dt;
    this.attackCd = Math.max(0, this.attackCd - dt);
    this.screamCd = Math.max(0, this.screamCd - dt);
    this.flinch = Math.max(0, this.flinch - dt * 3.2);

    const b = this.body;
    const pl = ctx.player;
    const dx = pl.x - b.x, dz = pl.z - b.z;
    const dist = Math.hypot(dx, dz);
    const stepStartX = b.x, stepStartZ = b.z;
    let wantsMove = false;

    // Görsel 5: Canlı ve ölü tüm enfekteler alçaltılmış su havzasında gerçek zemin kotunu izler
    const floorY = ctx.world.baseFloorAt(b.x, b.z);
    if (Math.abs(b.y - floorY) > 0.002) {
      b.y = THREE.MathUtils.lerp(b.y, floorY, Math.min(1, dt * 12));
      this.root.position.y = b.y;
    }

    if (this.state === 'dormant') {
      this.groanT -= dt;
      if (this.groanT <= 0) {
        this.groanT = 4 + Math.random() * 5;
        ctx.onGroan(this.position, 0.75);
      }
      // Kademeli algı (her 0.22 sn): ön görüş alanında 13.5 m, arkadan sessiz yaklaşmada 2.6 m
      this.senseTimer -= dt;
      if (pl.alive && this.senseTimer <= 0) {
        this.senseTimer = 0.22;
        if (dist < 13.8) {
          const chestY = b.y + 1.3 * this.spec.heightScale;
          const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
          const dot = dist > 0.01 ? (dx * fx + dz * fz) / dist : 1;
          const inFront = dot > 0.35 && dist <= 13.5;
          const tooClose = dist <= 2.6;
          if ((inFront || tooClose) && !ctx.world.segmentBlocked(b.x, chestY, b.z, pl.x, pl.y + 1.2, pl.z)) {
            this.lastKnownTarget = { x: pl.x, z: pl.z };
            this.wake(0.08 + (this.id % 3) * 0.09);
          }
        }
      }
    } else if (this.state === 'investigate' && this.stateT >= 0) {
      this.senseTimer -= dt;
      if (pl.alive && this.senseTimer <= 0 && dist <= 14.0) {
        this.senseTimer = 0.22;
        const chestY = b.y + 1.3 * this.spec.heightScale;
        if (!ctx.world.segmentBlocked(b.x, chestY, b.z, pl.x, pl.y + 1.2, pl.z)) {
          this.lastKnownTarget = { x: pl.x, z: pl.z };
          this.wake(0);
        }
      }
      if (this.investigateTarget) {
        const it = this.investigateTarget;
        const dGoal = Math.hypot(it.x - b.x, it.z - b.z);
        this.face(it.x, it.z, dt, 6);
        if (dGoal > 1.4) {
          this.repath -= dt;
          if (this.repath <= 0) {
            this.repath = 0.65 + Math.random() * 0.15;
            const p = ctx.nav.findPath({ x: b.x, z: b.z }, it);
            if (p) {
              this.path = p;
              if (this.path.length > 1) this.path.shift();
            }
          }
          let tx = it.x, tz = it.z;
          if (this.path.length) {
            const wp = this.path[0];
            if (Math.hypot(wp.x - b.x, wp.z - b.z) < 0.42 && this.path.length > 1) this.path.shift();
            tx = this.path[0].x;
            tz = this.path[0].z;
          }
          const mx = Math.hypot(tx - b.x, tz - b.z) || 1;
          const step = this.speed * 0.85 * dt;
          this.stepBody(((tx - b.x) / mx) * step, ((tz - b.z) / mx) * step, ctx, others);
          wantsMove = true;
        } else {
          this.searchWaitT += dt;
          if (this.searchWaitT >= 2.2) {
            this.investigateTarget = null;
            this.state = 'dormant';
            this.stateT = 0;
          }
        }
      } else {
        this.state = 'dormant';
      }
    } else if (this.state === 'chase' && this.stateT >= 0) {
      this.groanT -= dt;
      if (this.groanT <= 0) {
        this.groanT = 3 + Math.random() * 4;
        ctx.onGroan(this.position, 1);
      }
      if (pl.alive) {
        const chestY = b.y + 1.3 * this.spec.heightScale;
        const los = !ctx.world.segmentBlocked(b.x, chestY, b.z, pl.x, pl.y + 1.2, pl.z);
        if (los) {
          this.lastKnownTarget = { x: pl.x, z: pl.z };
          this.lostLosT = 0;
        } else {
          this.lostLosT += dt;
          if (this.lostLosT > 3.5 && this.lastKnownTarget) {
            this.investigateTarget = { ...this.lastKnownTarget };
            this.state = 'investigate';
            this.stateT = 0;
            this.searchWaitT = 0;
          }
        }

        if (
          this.type === 'screamer' &&
          this.screamCd <= 0 &&
          los &&
          dist > 3.0 &&
          dist < 13.5 &&
          Math.abs(pl.y - b.y) < 1.5
        ) {
          this.state = 'screamPrep';
          this.stateT = 0;
          this.screamTriggered = false;
          ctx.onScreamPrep?.(this.position);
        } else {
          this.repath -= dt;
          if (this.repath <= 0) {
            this.repath = (dist > 14 ? 0.85 : 0.42) + Math.random() * 0.12;
            const p = ctx.nav.findPath({ x: b.x, z: b.z }, { x: pl.x, z: pl.z });
            if (p) {
              this.path = p;
              if (this.path.length > 1) this.path.shift();
            }
          }
          let tx = pl.x, tz = pl.z;
          if (this.path.length) {
            const wp = this.path[0];
            if (Math.hypot(wp.x - b.x, wp.z - b.z) < 0.38 && this.path.length > 1) this.path.shift();
            tx = this.path[0].x;
            tz = this.path[0].z;
            if (this.path.length === 1 && dist < 1.6) {
              tx = pl.x;
              tz = pl.z;
            }
          }
          this.face(tx, tz, dt, this.type === 'fast' ? 10 : 7);

          const inRange = dist < this.spec.attackRange;
          if (inRange && los && this.attackCd <= 0 && Math.abs(pl.y - b.y) < 1.2) {
            this.state = 'windup';
            this.stateT = 0;
            ctx.onWindup(this.position);
          } else if (!(inRange && los)) {
            const sp = this.speed * (dist < 4 && los ? 1.1 : 1);
            const mx = Math.hypot(tx - b.x, tz - b.z) || 1;
            const step = sp * dt;
            this.stepBody(((tx - b.x) / mx) * step, ((tz - b.z) / mx) * step, ctx, others);
            wantsMove = true;
          }
        }
      }
    } else if (this.state === 'screamPrep') {
      this.face(pl.x, pl.z, dt, 5);
      if (this.stateT >= this.spec.screamPrepDur) {
        this.state = 'scream';
        this.stateT = 0;
        this.screamTriggered = false;
      }
    } else if (this.state === 'scream') {
      if (!this.screamTriggered && this.stateT >= 0.08) {
        this.screamTriggered = true;
        this.screamCd = this.spec.screamCooldown;
        ctx.onScreamBlast?.(this.position, this.spec.screamRadius);
      }
      if (this.stateT >= this.spec.screamDur) {
        this.state = 'chase';
        this.stateT = 0;
      }
    } else if (this.state === 'windup') {
      this.face(pl.x, pl.z, dt, 5);
      if (this.stateT >= this.spec.windupDur) {
        this.state = 'attack';
        this.stateT = 0;
        this.struck = false;
        ctx.onSwing(this.position);
      }
    } else if (this.state === 'attack') {
      if (!this.struck && this.stateT >= 0.12) {
        this.struck = true;
        const los = !ctx.world.segmentBlocked(b.x, 1.3 * this.spec.heightScale, b.z, pl.x, pl.y + 1.2, pl.z);
        if (dist < this.spec.hitRange && los && pl.alive && Math.abs(pl.y - b.y) < 1.3) {
          ctx.damagePlayer(this.spec.damage, { x: b.x, z: b.z });
        }
      }
      if (this.stateT >= this.spec.attackDur) {
        this.state = 'recover';
        this.stateT = 0;
        this.attackCd = this.spec.attackCd;
      }
    } else if (this.state === 'recover') {
      if (this.stateT >= 0.45) {
        this.state = 'chase';
        this.stateT = 0;
      }
    } else if (this.state === 'stagger') {
      if (this.stateT >= this.spec.staggerDur) {
        this.state = 'chase';
        this.stateT = 0;
        this.attackCd = Math.max(this.attackCd, 0.35);
      }
    } else if (this.state === 'dead') {
      this.deadT += dt;
    }

    const movedX = b.x - stepStartX;
    const movedZ = b.z - stepStartZ;
    this.prevActualSpeed = this.lastActualSpeed;
    this.lastActualSpeed = dt > 1e-5 ? Math.hypot(movedX, movedZ) / dt : 0;
    // Hızlı enfekte ani duruşta ağırlığını öne taşır
    if (this.type === 'fast' && this.prevActualSpeed > 1.6 && this.lastActualSpeed < 0.7) {
      this.stopLunge = 1.0;
    }
    if (this.stopLunge > 0) this.stopLunge = Math.max(0, this.stopLunge - dt * 3.0);

    if (wantsMove) {
      if (Math.hypot(b.x - this.prevX, b.z - this.prevZ) < 0.18 * dt) this.stuckT += dt;
      else this.stuckT = 0;
      if (this.stuckT > 1.1) {
        this.repath = 0;
        this.stuckT = 0;
      }
    } else {
      this.stuckT = 0;
    }
    this.prevX = b.x;
    this.prevZ = b.z;

    if (this.lastActualSpeed > 0.18) {
      this.walkPhase += dt * (this.lastActualSpeed * (this.type === 'fast' ? 3.2 : 4.2));
      const half = Math.floor(this.walkPhase / Math.PI);
      if (half !== this.lastStepHalf) {
        this.lastStepHalf = half;
        ctx.onStep(this.position);
      }
    }

    this.updateVisual(dt, ctx.time, dist);
  }

  private stepBody(mx: number, mz: number, ctx: WorldCtx, others: Infected[]): void {
    const b = this.body;
    b.x += mx;
    b.z += mz;
    for (const o of others) {
      if (o === this || !o.alive) continue;
      const minSep = b.radius + o.body.radius + 0.08;
      const ox = b.x - o.body.x, oz = b.z - o.body.z;
      const d = Math.hypot(ox, oz);
      if (d > 0 && d < minSep) {
        const p = (minSep - d) * 0.5;
        b.x += (ox / d) * p;
        b.z += (oz / d) * p;
      }
    }
    const pl = ctx.player;
    const minPlayerSep = b.radius + 0.36;
    const px = b.x - pl.x, pz = b.z - pl.z;
    const pd = Math.hypot(px, pz);
    if (pd > 0 && pd < minPlayerSep) {
      b.x += (px / pd) * (minPlayerSep - pd);
      b.z += (pz / pd) * (minPlayerSep - pd);
    }
    ctx.world.resolveHorizontal(b);
    b.y = 0;
    b.vy = 0;
  }

  private setGlbAction(target: THREE.AnimationAction | null, timeScale = 1, fade = 0.18): void {
    if (!target || target === this.activeGlbAction) {
      if (target) target.timeScale = timeScale;
      return;
    }
    target.reset();
    target.timeScale = timeScale;
    target.fadeIn(fade).play();
    if (this.activeGlbAction) this.activeGlbAction.fadeOut(fade);
    this.activeGlbAction = target;
  }

  private updateVisual(dt: number, time: number, dist = 0): void {
    const b = this.body;
    this.root.position.set(b.x, 0, b.z);
    this.root.rotation.y = this.yaw;

    // Ölüm animasyonu yere oturduktan 8 sn bekler, ardından 1 sn içinde yumuşakça kaybolur
    if (this.state === 'dead' && this.deadT > 0.85) {
      if (!this.despawned) {
        if (this.deadT >= 8.85) {
          if (!this.fadeCloned) {
            this.fadeCloned = true;
            const visualRoot = this.glb ? this.glb.model : this.rig.root;
            visualRoot.traverse((obj) => {
              const m = obj as THREE.Mesh;
              if (!m.isMesh || !m.material) return;
              const cloneOne = (mat: THREE.Material) => {
                const sm = mat.clone() as THREE.MeshStandardMaterial;
                if (sm && sm.isMaterial) {
                  sm.transparent = true;
                  sm.depthWrite = false;
                  this.fadedMats.push(sm);
                }
                return sm;
              };
              m.material = Array.isArray(m.material) ? m.material.map(cloneOne) : cloneOne(m.material);
            });
          }
          const alpha = Math.min(1, (this.deadT - 8.85) / 1.0);
          const op = Math.max(0, 1 - alpha);
          for (const sm of this.fadedMats) sm.opacity = op;
          if (this.deadT >= 9.85) {
            this.despawned = true;
            this.setVisualVisible(false);
          }
        }
      }
      return;
    }

    // Uzak veya uyuyan enfektelerde yalnızca görsel iskelet güncellemesini seyrekleştir (fizik/isabet 60Hz korunur)
    const highPriority =
      dist < 14 ||
      this.state === 'windup' ||
      this.state === 'attack' ||
      this.state === 'screamPrep' ||
      this.state === 'scream' ||
      this.state === 'stagger' ||
      this.flinch > 0.01 ||
      this.state === 'dead';
    const stride = highPriority ? 1 : dist < 24 && this.state !== 'dormant' ? 2 : 4;
    this.visualDtAcc += dt;
    this.visualSkip++;
    if (this.visualSkip < stride) return;
    const stepDt = this.visualDtAcc;
    this.visualDtAcc = 0;
    this.visualSkip = 0;

    if (this.glb) {
      this.updateGlbVisual(stepDt, time);
    } else {
      this.updateFallbackRig(stepDt, time);
    }
  }

  private updateGlbVisual(dt: number, time: number): void {
    const g = this.glb!;
    const moving = this.state === 'chase' && this.stateT >= 0 && this.lastActualSpeed > 0.15;

    if (this.state === 'dead') {
      this.setGlbAction(g.actions.idle, 0.0, 0.25);
      const t = Math.min(1, this.deadT / 0.72);
      const e = t * t;
      this.root.rotation.x = e * (Math.PI / 2 - 0.06);
      this.root.position.y = e * 0.12;
    } else {
      this.root.rotation.x = 0;
      if (moving) {
        const clip = this.spec.useRunClip && g.actions.run ? g.actions.run : g.actions.walk;
        const ts = THREE.MathUtils.clamp(this.lastActualSpeed / this.spec.clipBaseSpeed, 0.45, 1.85);
        this.setGlbAction(clip, ts, 0.16);
      } else {
        this.setGlbAction(g.actions.idle, this.state === 'screamPrep' ? 1.8 : 1.0, 0.18);
      }
    }

    // Klibin anahtarlamadığı kemiklerde birikme olmaması için mixer'dan önce rest quaternion/scale'e dön
    for (const [k, q] of Object.entries(g.restQuats)) {
      const b = g.bones[k as keyof typeof g.bones];
      if (b) {
        b.quaternion.copy(q);
        const rs = g.restScales[k];
        if (rs) b.scale.copy(rs);
      }
    }

    g.mixer.update(dt);

    // Tüm türler için ortak, birikmesiz quaternion/ölçek/morph animasyon katmanı
    const tmpQ = new THREE.Quaternion();
    const tmpE = new THREE.Euler();
    const mulQ = (bone: THREE.Object3D | null, ex: number, ey: number, ez: number) => {
      if (!bone) return;
      tmpQ.setFromEuler(tmpE.set(ex, ey, ez, 'XYZ'));
      bone.quaternion.multiply(tmpQ);
    };

    let extraLiftY = 0;
    let extraTiltX = 0;
    let extraTiltZ = 0;

    if (this.alive) {
      const sway = Math.sin(time * 1.35 + this.id) * 0.055;
      const breath = Math.sin(time * 2.1 + this.id * 1.7) * 0.035;
      const twitch = Math.sin(time * 3.7 + this.id * 2) > 0.92 ? 0.065 : 0;

      if (this.type === 'slow') {
        // Doktor V2: kambur gövde, öne düşmüş baş, asimetrik omuzlar, sarkık idle kollar
        mulQ(g.bones.spine, 0.10 + breath * 0.45, 0, 0.05 + sway * 0.35);
        mulQ(g.bones.neck, 0.10 + breath * 0.35, 0, 0.06);
        mulQ(g.bones.head, 0.13 + breath * 0.45, 0.06 + twitch, 0.13 + sway * 0.4);
        mulQ(g.bones.leftShoulder, 0.10, 0, -0.18);
        mulQ(g.bones.rightShoulder, -0.06, 0, 0.14);
        if (!moving) {
          mulQ(g.bones.leftArm, -0.28 + sway * 0.5, 0.08, -0.10);
          mulQ(g.bones.rightArm, -0.14 - sway * 0.4, -0.06, 0.08);
          mulQ(g.bones.leftFore, -0.22 + breath * 0.35, 0, 0);
          mulQ(g.bones.rightFore, -0.14 - breath * 0.25, 0, 0);
        }
      } else if (this.type === 'fast') {
        // Hızlı: baş öne uzanır (yüz okunur), koşarken gövde alçalır, ani duruşta ağırlık öne taşınır
        const runFactor = moving ? Math.min(1, this.lastActualSpeed / Math.max(0.5, this.spec.speed)) : 0;
        const lunge = this.stopLunge;
        mulQ(g.bones.spine, 0.05 + runFactor * 0.16 + lunge * 0.20, 0, sway * 0.35);
        mulQ(g.bones.neck, 0.06 + runFactor * 0.08 + lunge * 0.08, 0, 0.04);
        mulQ(g.bones.head, -0.18 - runFactor * 0.12 + twitch, 0.04, 0.08 + sway * 0.25);
        mulQ(g.bones.leftShoulder, 0.10, 0, -0.10);
        mulQ(g.bones.rightShoulder, 0.10, 0, 0.10);
        if (!moving) {
          mulQ(g.bones.leftArm, -0.24 + sway * 0.5 + lunge * 0.20, 0.06, -0.08);
          mulQ(g.bones.rightArm, -0.20 - sway * 0.45 + lunge * 0.20, -0.06, 0.08);
        }
        extraLiftY = -0.10 * runFactor - 0.04 * lunge;
        extraTiltX = 0.07 * runFactor + 0.14 * lunge;
      } else if (this.type === 'heavy') {
        // Dayanıklı: ağır adımlar, geniş kambur omuzlar ve belirgin adım salınımı
        const stride = moving ? Math.sin(this.walkPhase) : 0;
        const stomp = moving ? Math.abs(Math.sin(this.walkPhase)) : 0;
        mulQ(g.bones.spine, 0.09 + breath * 0.4, stride * 0.05, stride * 0.06 + 0.02);
        mulQ(g.bones.neck, 0.10, 0, 0.03);
        mulQ(g.bones.head, 0.11 + breath * 0.35, -stride * 0.04 + twitch * 0.5, 0.06);
        mulQ(g.bones.leftShoulder, 0.08, 0, -0.12 + stride * 0.06);
        mulQ(g.bones.rightShoulder, 0.08, 0, 0.12 + stride * 0.06);
        if (!moving) {
          mulQ(g.bones.leftArm, -0.18 + sway * 0.3, 0.04, -0.14);
          mulQ(g.bones.rightArm, -0.16 - sway * 0.3, -0.04, 0.14);
        }
        extraLiftY = -0.045 * stomp;
        extraTiltZ = stride * 0.055;
      } else if (this.type === 'screamer') {
        // Çığlıkçı: çığlık öncesinde göğüs genişler, baş geriye çekilir ve çene 3B olarak açılır
        let screamP = 0;
        if (this.state === 'screamPrep') {
          screamP = Math.min(1, this.stateT / Math.max(0.01, this.spec.screamPrepDur));
        } else if (this.state === 'scream') {
          screamP = 1;
        }
        const jitter = screamP > 0 ? Math.sin(time * 36) * 0.04 * screamP : 0;

        if (screamP > 0) {
          // Göğüs şişmesi (karanlıkta siluette de okunur)
          const chestBone = g.bones.chest ?? g.bones.spine;
          if (chestBone) {
            const rs = g.restScales[g.bones.chest ? 'chest' : 'spine'] ?? new THREE.Vector3(1, 1, 1);
            chestBone.scale.set(
              rs.x * (1 + 0.18 * screamP),
              rs.y * (1 + 0.06 * screamP),
              rs.z * (1 + 0.26 * screamP),
            );
          }
          // Baş belirgin biçimde geriye çekilir, omuzlar açılır
          mulQ(g.bones.spine, -0.16 * screamP, 0, jitter);
          mulQ(g.bones.neck, -0.24 * screamP, 0, jitter * 0.7);
          mulQ(g.bones.head, -0.34 * screamP, jitter, 0);
          mulQ(g.bones.leftShoulder, -0.14 * screamP, 0, -0.22 * screamP);
          mulQ(g.bones.rightShoulder, -0.14 * screamP, 0, 0.22 * screamP);
          mulQ(g.bones.leftArm, -0.28 * screamP, 0, -0.24 * screamP);
          mulQ(g.bones.rightArm, -0.28 * screamP, 0, 0.24 * screamP);
        } else {
          // Huzursuz, titrek enfekte idle duruşu
          mulQ(g.bones.spine, 0.08 + breath * 0.45, 0, sway * 0.4);
          mulQ(g.bones.neck, 0.08, 0, -0.06);
          mulQ(g.bones.head, 0.10 + breath * 0.4, twitch * 1.4, -0.12 + sway * 0.5);
          if (!moving) {
            mulQ(g.bones.leftArm, -0.24 + sway * 0.5, 0.06, -0.08);
            mulQ(g.bones.rightArm, -0.20 - sway * 0.5, -0.06, 0.08);
          }
        }

        // Menteşeli 3B alt çene açılımı (idle: hafif aralık → screamPrep/scream: geniş açık)
        if (g.jawPivot) {
          g.jawPivot.rotation.x = 0.10 + 0.58 * screamP;
        }
        if (g.jawMorphMesh?.morphTargetInfluences) {
          g.jawMorphMesh.morphTargetInfluences[0] = 0.14 + 0.86 * screamP;
        }
      }
    } else {
      if (g.jawPivot) g.jawPivot.rotation.x = 0.22;
      if (g.jawMorphMesh?.morphTargetInfluences) g.jawMorphMesh.morphTargetInfluences[0] = 0.2;
    }

    // Gimbal-lock ve iskelet katlanmasını önlemek için tür duruşu + hareket eğilme katmanı
    const fl = this.flinch;
    let tiltX = g.baseTiltX + extraTiltX;
    let tiltZ = g.baseTiltZ + extraTiltZ;
    let liftY = extraLiftY;
    let scaleY = 1;

    if (this.state === 'screamPrep') {
      const p = Math.min(1, this.stateT / Math.max(0.01, this.spec.screamPrepDur));
      tiltX = -0.18 * p;
      tiltZ = Math.sin(time * 32) * 0.045 * p;
      scaleY = 1 + p * 0.06;
    } else if (this.state === 'scream') {
      tiltX = -0.22 + Math.sin(time * 38) * 0.04;
      tiltZ = Math.sin(time * 44) * 0.06;
      scaleY = 1.08 + Math.sin(time * 30) * 0.03;
    } else if (this.state === 'windup') {
      const p = Math.min(1, this.stateT / Math.max(0.01, this.spec.windupDur));
      tiltX = g.baseTiltX - 0.18 * p;
    } else if (this.state === 'attack') {
      tiltX = g.baseTiltX + 0.26;
      liftY = 0.04;
    } else if (this.state === 'stagger') {
      const p = Math.max(0, 1 - this.stateT / Math.max(0.01, this.spec.staggerDur));
      tiltX = -0.22 * p;
      tiltZ = 0.14 * p * (this.id % 2 === 0 ? 1 : -1);
    }

    if (fl > 0 && this.alive) {
      tiltX -= fl * 0.12;
      tiltZ += fl * 0.06 * Math.sin(time * 25 + this.id);
    }

    if (this.state !== 'dead') {
      this.root.rotation.x = tiltX;
      this.root.rotation.z = tiltZ;
      this.root.position.y = liftY;
      g.model.scale.set(g.baseScale.x, g.baseScale.y * scaleY, g.baseScale.z);
    } else {
      this.root.rotation.z = 0;
      g.model.scale.copy(g.baseScale);
    }

    // Çığlıkçı: gövdeyi kırmızıya boyamak yerine yalnızca çığlık hazırlığı/anında lokal uyarı ışığı
    if (g.screamLight) {
      if (this.state === 'screamPrep') {
        const p = Math.min(1, this.stateT / Math.max(0.01, this.spec.screamPrepDur));
        const flash = 0.6 + 0.4 * Math.sin(time * (14 + p * 20));
        g.screamLight.intensity = (1.6 + p * 4.5) * flash;
        g.screamLight.color.setHex(p > 0.65 ? 0xff2210 : 0xff8020);
      } else if (this.state === 'scream') {
        g.screamLight.intensity = 6.5;
      } else {
        g.screamLight.intensity = 0;
      }
    }
  }

  private updateFallbackRig(dt: number, time: number): void {
    const r = this.rig;
    const a = this.anim();
    const { pose, k } = poseFor(a, this.walkPhase, this.stateT, time, this.limp);
    applyPose(r, pose, k, dt);
    r.bones.chest.rotation.x += this.flinch * 0.25;
    r.bones.head.rotation.x += this.flinch * 0.35;
    const walking = a === 'walk';
    r.bones.hips.position.y = r.hipsBaseY - (walking ? Math.abs(Math.sin(this.walkPhase)) * 0.045 : 0);
    if (this.state === 'dead') {
      const t = Math.min(1, this.deadT / 0.75);
      const e = t * t;
      this.root.rotation.x = e * (Math.PI / 2 - 0.08);
      this.root.position.y = e * 0.13;
    } else {
      this.root.rotation.x = 0;
    }
  }

  dispose(): void {
    if (this.glb) {
      this.glb.mixer.stopAllAction();
      this.glb.mixer.uncacheRoot(this.glb.model);
      this.glb.model.traverse((o) => {
        const sm = o as THREE.SkinnedMesh;
        if (sm.isSkinnedMesh && sm.skeleton) sm.skeleton.dispose();
      });
    }
    this.rig.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) mat?.dispose();
      }
    });
  }
}
