import * as THREE from 'three';

export const BONES = [
  'hips', 'spine', 'chest', 'neck', 'head', 'jaw',
  'shoulderL', 'upperArmL', 'foreArmL', 'handL',
  'shoulderR', 'upperArmR', 'foreArmR', 'handR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR',
] as const;
export type BoneName = typeof BONES[number];
export type Pose = Partial<Record<BoneName, [number, number, number]>>;

export interface InfectedRig {
  root: THREE.Group;
  bones: Record<BoneName, THREE.Object3D>;
  hipsBaseY: number;
  materials: THREE.Material[];
  eyes: THREE.Mesh[];
}

/** Enfekte için kemik hiyerarşisi (iskelet) ve ona bağlı gövde parçaları. Animasyon kemik dönüşleriyle sürülür. */
export function buildInfectedRig(variant = 0): InfectedRig {
  const skinTones = [0x6b7468, 0x77715f, 0x5f6e6d];
  const clothTones = [0x2a3a3d, 0x3a3027, 0x34302e];
  const pantsTones = [0x1c2124, 0x232018, 0x1a1c24];
  const skin = new THREE.MeshStandardMaterial({ color: skinTones[variant % 3], roughness: 0.78, metalness: 0 });
  const veins = new THREE.MeshStandardMaterial({ color: 0x3f4a47, roughness: 0.8 });
  const cloth = new THREE.MeshStandardMaterial({ color: clothTones[variant % 3], roughness: 0.95 });
  const pants = new THREE.MeshStandardMaterial({ color: pantsTones[variant % 3], roughness: 0.95 });
  const blood = new THREE.MeshStandardMaterial({ color: 0x3d0b0c, roughness: 0.35, metalness: 0.1 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1a0c05, emissive: 0xffa030, emissiveIntensity: 2.2, roughness: 0.4 });
  const teeth = new THREE.MeshStandardMaterial({ color: 0x9a9170, roughness: 0.6 });
  const boot = new THREE.MeshStandardMaterial({ color: 0x14100d, roughness: 0.85 });

  const root = new THREE.Group();
  const bones = {} as Record<BoneName, THREE.Object3D>;
  const mk = (name: BoneName, parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Object3D => {
    const o = new THREE.Object3D(); o.name = name; o.position.set(x, y, z); parent.add(o); bones[name] = o; return o;
  };
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
  };
  const limb = (parent: THREE.Object3D, len: number, rTop: number, rBot: number, mat: THREE.Material, off = 0): THREE.Mesh => {
    const g = new THREE.CylinderGeometry(rTop, rBot, len, 10, 1); g.translate(0, -len / 2 - off, 0);
    const m = new THREE.Mesh(g, mat); m.castShadow = true; parent.add(m); return m;
  };

  const hipsY = 0.95;
  const hips = mk('hips', root, 0, hipsY, 0);
  mesh(new THREE.BoxGeometry(0.34, 0.2, 0.2), pants, hips, 0, 0, 0);
  const spine = mk('spine', hips, 0, 0.08, 0);
  mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.3, 10), cloth, spine, 0, 0.13, 0);
  const chest = mk('chest', spine, 0, 0.28, 0);
  const chestMesh = mesh(new THREE.BoxGeometry(0.4, 0.34, 0.23), cloth, chest, 0, 0.08, 0);
  chestMesh.scale.set(1, 1, 1);
  mesh(new THREE.BoxGeometry(0.2, 0.18, 0.02), blood, chest, 0.08, 0.06, -0.12); // yırtık/kan
  mesh(new THREE.BoxGeometry(0.1, 0.12, 0.02), veins, chest, -0.1, 0.12, -0.121);
  const neck = mk('neck', chest, 0, 0.27, 0);
  mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.12, 8), skin, neck, 0, 0.03, 0);
  const head = mk('head', neck, 0, 0.1, -0.01);
  const skull = mesh(new THREE.SphereGeometry(0.115, 14, 12), skin, head, 0, 0.1, 0);
  skull.scale.set(0.92, 1.08, 1.0);
  mesh(new THREE.BoxGeometry(0.05, 0.03, 0.03), skin, head, 0, 0.09, -0.115); // burun
  mesh(new THREE.BoxGeometry(0.06, 0.06, 0.02), blood, head, 0.07, 0.15, -0.07);
  const eyes: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const e = mesh(new THREE.SphereGeometry(0.018, 8, 6), eyeMat, head, s * 0.04, 0.12, -0.1); eyes.push(e);
    mesh(new THREE.BoxGeometry(0.05, 0.012, 0.02), veins, head, s * 0.04, 0.145, -0.1);
  }
  const jaw = mk('jaw', head, 0, 0.045, -0.02);
  mesh(new THREE.BoxGeometry(0.085, 0.035, 0.09), skin, jaw, 0, -0.015, -0.04);
  mesh(new THREE.BoxGeometry(0.07, 0.012, 0.012), teeth, jaw, 0, 0.005, -0.082);
  mesh(new THREE.BoxGeometry(0.07, 0.01, 0.01), blood, jaw, 0, -0.03, -0.075);

  const arm = (side: 'L' | 'R', sx: number) => {
    const sh = mk(`shoulder${side}` as BoneName, chest, sx * 0.22, 0.22, 0);
    mesh(new THREE.SphereGeometry(0.07, 8, 8), cloth, sh);
    const ua = mk(`upperArm${side}` as BoneName, sh, 0, 0, 0);
    limb(ua, 0.3, 0.06, 0.05, cloth);
    const fa = mk(`foreArm${side}` as BoneName, ua, 0, -0.3, 0);
    limb(fa, 0.28, 0.048, 0.04, skin);
    if (side === 'R') mesh(new THREE.BoxGeometry(0.09, 0.1, 0.09), blood, fa, 0, -0.12, 0);
    const hand = mk(`hand${side}` as BoneName, fa, 0, -0.28, 0);
    mesh(new THREE.BoxGeometry(0.09, 0.1, 0.035), skin, hand, 0, -0.05, 0);
    for (let i = 0; i < 4; i++) { // pençe gibi parmaklar
      const f = mesh(new THREE.BoxGeometry(0.014, 0.075, 0.014), skin, hand, -0.033 + i * 0.022, -0.125, 0);
      f.rotation.x = 0.35;
    }
  };
  arm('L', -1); arm('R', 1);

  const leg = (side: 'L' | 'R', sx: number) => {
    const th = mk(`thigh${side}` as BoneName, hips, sx * 0.1, -0.06, 0);
    limb(th, 0.46, 0.085, 0.065, pants);
    const sn = mk(`shin${side}` as BoneName, th, 0, -0.46, 0);
    limb(sn, 0.44, 0.06, 0.05, pants);
    if (side === 'L') mesh(new THREE.BoxGeometry(0.11, 0.12, 0.11), blood, sn, 0.01, -0.2, -0.02);
    const ft = mk(`foot${side}` as BoneName, sn, 0, -0.44, 0);
    mesh(new THREE.BoxGeometry(0.1, 0.07, 0.25), boot, ft, 0, -0.03, -0.05);
  };
  leg('L', -1); leg('R', 1);

  return { root, bones, hipsBaseY: hipsY, materials: [skin, veins, cloth, pants, blood, eyeMat, teeth, boot], eyes };
}

export const ZERO: [number, number, number] = [0, 0, 0];

/** Kemik dönüşlerini hedef poza yumuşakça yaklaştırır. */
export function applyPose(rig: InfectedRig, pose: Pose, k: number, dt: number): void {
  const a = 1 - Math.exp(-k * dt);
  for (const name of BONES) {
    const t = pose[name] ?? ZERO;
    const r = rig.bones[name].rotation;
    r.x += (t[0] - r.x) * a; r.y += (t[1] - r.y) * a; r.z += (t[2] - r.z) * a;
  }
}

export type AnimState = 'idle' | 'walk' | 'windup' | 'attack' | 'recover' | 'stagger' | 'dead';

/** Duruma göre hedef poz üretir. `ph` yürüme fazı, `t` durum süresi, `limp` topallama. */
export function poseFor(state: AnimState, ph: number, t: number, time: number, limp: number): { pose: Pose; k: number } {
  const s = Math.sin(ph), c = Math.cos(ph);
  switch (state) {
    case 'walk': {
      const aL = 0.55 - limp * 0.25, aR = 0.55;
      return {
        k: 14,
        pose: {
          hips: [0, s * 0.14, c * 0.05],
          spine: [-0.2, -s * 0.12, 0.04],
          chest: [-0.1, -s * 0.1, 0],
          neck: [0.12, 0, 0.1],
          head: [0.08, s * 0.1, 0.22],
          jaw: [0.25 + Math.sin(time * 3) * 0.08, 0, 0],
          upperArmL: [1.25 + s * 0.1, 0, 0.12], foreArmL: [0.35, 0, 0], handL: [0.35, 0, 0],
          upperArmR: [0.85 - s * 0.1, 0, -0.08], foreArmR: [0.55, 0, 0], handR: [0.5, 0, 0],
          thighL: [s * aL, 0, 0], shinL: [-(0.15 + Math.max(0, c) * 0.75), 0, 0], footL: [0.15, 0, 0],
          thighR: [-s * aR, 0, 0], shinR: [-(0.15 + Math.max(0, -c) * 0.75), 0, 0], footR: [0.15, 0, 0],
        },
      };
    }
    case 'windup': {
      const p = Math.min(1, t / 0.6);
      return {
        k: 9,
        pose: {
          hips: [0, 0.15, 0], spine: [0.05 + 0.2 * p, 0, 0], chest: [0.15 * p, 0, 0], neck: [0.3 * p, 0, 0], head: [0.4 * p, 0, 0.1], jaw: [0.75, 0, 0],
          upperArmL: [2.6 * p, 0, 0.35], foreArmL: [0.7, 0, 0], handL: [0.3, 0, 0],
          upperArmR: [2.7 * p, 0, -0.35], foreArmR: [0.8, 0, 0], handR: [0.3, 0, 0],
          thighL: [0.2, 0, 0], shinL: [-0.3, 0, 0], thighR: [-0.25, 0, 0], shinR: [-0.4, 0, 0],
        },
      };
    }
    case 'attack':
      return {
        k: 34,
        pose: {
          hips: [0, -0.1, 0], spine: [-0.6, 0, 0], chest: [-0.35, 0, 0], neck: [-0.15, 0, 0], head: [-0.3, 0, 0], jaw: [0.9, 0, 0],
          upperArmL: [0.35, 0, 0.2], foreArmL: [0.25, 0, 0], handL: [0.4, 0, 0],
          upperArmR: [0.25, 0, -0.2], foreArmR: [0.25, 0, 0], handR: [0.4, 0, 0],
          thighL: [-0.35, 0, 0], shinL: [-0.2, 0, 0], thighR: [0.5, 0, 0], shinR: [-0.6, 0, 0],
        },
      };
    case 'recover':
      return { k: 8, pose: { spine: [-0.3, 0, 0], chest: [-0.15, 0, 0], head: [0.1, 0, 0.15], jaw: [0.3, 0, 0], upperArmL: [0.7, 0, 0.1], upperArmR: [0.6, 0, -0.1], foreArmL: [0.3, 0, 0], foreArmR: [0.3, 0, 0] } };
    case 'stagger':
      return {
        k: 22,
        pose: {
          hips: [0.04, 0.14, 0.06], spine: [0.22, 0.1, 0.08], chest: [0.18, 0.14, 0.08], neck: [0.2, 0, 0.14], head: [0.32, 0.2, 0.2], jaw: [0.55, 0, 0],
          upperArmL: [0.55, 0, 0.55], foreArmL: [0.65, 0, 0], upperArmR: [0.65, 0, -0.55], foreArmR: [0.55, 0, 0],
          thighL: [0.24, 0, 0], shinL: [-0.35, 0, 0], thighR: [-0.24, 0, 0], shinR: [-0.25, 0, 0],
        },
      };
    case 'dead':
      return {
        k: 7,
        pose: {
          hips: [0, 0.2, 0.1], spine: [0.1, 0, 0.1], chest: [0.05, 0, 0], neck: [0.2, 0, 0.3], head: [0.25, 0.3, 0.4], jaw: [0.8, 0, 0],
          upperArmL: [0.3, 0, 1.1], foreArmL: [0.4, 0, 0], upperArmR: [-0.3, 0, -1.3], foreArmR: [0.2, 0, 0],
          thighL: [0.15, 0, -0.35], shinL: [-0.1, 0, 0], thighR: [0.05, 0, 0.3], shinR: [-0.35, 0, 0],
        },
      };
    default: { // idle
      const b = Math.sin(time * 1.6);
      return {
        k: 6,
        pose: {
          hips: [0, Math.sin(time * 0.7) * 0.1, Math.sin(time * 0.9) * 0.04],
          spine: [-0.22 + b * 0.02, 0, 0.05], chest: [-0.08 + b * 0.03, 0, 0], neck: [0.15, 0, 0.1],
          head: [0.12 + Math.sin(time * 2.3) * 0.05, Math.sin(time * 0.6) * 0.3, 0.25 + Math.sin(time * 1.1) * 0.06],
          jaw: [0.3 + Math.sin(time * 2) * 0.1, 0, 0],
          upperArmL: [0.5 + b * 0.04, 0, 0.14], foreArmL: [0.3, 0, 0], handL: [0.3, 0, 0],
          upperArmR: [0.35, 0, -0.14], foreArmR: [0.4, 0, 0], handR: [0.3, 0, 0],
          thighL: [0.05, 0, 0.03], thighR: [-0.04, 0, -0.03], shinL: [-0.05, 0, 0], shinR: [-0.08, 0, 0],
        },
      };
    }
  }
}
