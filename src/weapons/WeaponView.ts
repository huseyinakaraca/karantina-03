import * as THREE from 'three';
import type { Materials } from '../assets/Materials';
import { muzzleFlashTexture } from '../assets/ProceduralTextures';
import type { WeaponId, WeaponInstance } from './Weapon';

interface Casing {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  bounced: boolean;
}

interface RigHandle {
  group: THREE.Group;
  muzzleLocal: THREE.Vector3;
  ejectLocal: THREE.Vector3;
  basePos: THREE.Vector3;
  adsPos: THREE.Vector3;
  flashScale: number;
  // İsteğe bağlı hareketli parçalar
  slide?: THREE.Group;
  mag?: THREE.Group;
  magRest?: THREE.Vector3;
  pump?: THREE.Group;
  pumpRestZ?: number;
  shellMesh?: THREE.Mesh;
  leftHand: THREE.Group;
  leftRest: THREE.Vector3;
  rightHand: THREE.Group;
}

/**
 * 4 özgün 1. şahıs silah modeli + eldivenli eller:
 * 1. Geliştirilmiş 9mm Tabanca
 * 2. Pompalı Tüfek (hareketli kurma kolu + tek tek kırmızı fişek yükleme)
 * 3. Hafif Makineli (kompakt gövde + kırmızı nokta nişangâh)
 * 4. Taktik Tüfek (quad-rail + holografik nişangâh + kavisli şarjör)
 */
export class WeaponView {
  readonly root = new THREE.Group();
  private rigs = new Map<WeaponId, RigHandle>();
  private activeId: WeaponId = 'pistol';
  private flashGroup = new THREE.Group();
  private flashLight: THREE.PointLight;
  private flashT = 0;

  private recoilPos = 0;
  private recoilVel = 0;
  private recoilPitch = 0;
  private recoilPitchVel = 0;
  private recoilRoll = 0;
  private slideKick = 0;
  private pumpAnim = 0; // 0..1 pompa hareketi
  private adsAlpha = 0;
  private sprintAlpha = 0;

  private casings: Casing[] = [];
  private brassGeo = new THREE.CylinderGeometry(0.0046, 0.0046, 0.019, 8);
  private shellGeo = new THREE.CylinderGeometry(0.0085, 0.0085, 0.056, 10);
  private shellMat: THREE.MeshStandardMaterial;

  constructor(private mats: Materials, private worldScene: THREE.Scene) {
    this.shellMat = new THREE.MeshStandardMaterial({ color: 0xb01e18, roughness: 0.45, metalness: 0.1 });

    this.rigs.set('pistol', this.buildPistol());
    this.rigs.set('shotgun', this.buildShotgun());
    this.rigs.set('smg', this.buildSmg());
    this.rigs.set('rifle', this.buildRifle());

    for (const [id, r] of this.rigs) {
      r.group.visible = id === this.activeId;
      this.root.add(r.group);
    }

    // Paylaşılan ağız parlaması
    const flashTex = muzzleFlashTexture();
    const flashMat = new THREE.MeshBasicMaterial({
      map: flashTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      opacity: 0.96,
    });
    const p1 = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), flashMat);
    const p2 = p1.clone(); p2.rotation.z = Math.PI / 4;
    const p3 = p1.clone(); p3.rotation.y = Math.PI / 2;
    this.flashGroup.add(p1, p2, p3);
    this.flashGroup.visible = false;
    this.root.add(this.flashGroup);

    this.flashLight = new THREE.PointLight(0xffbe60, 0, 8, 2);
    this.root.add(this.flashLight);
  }

  private buildGlovedHand(side: 1 | -1, gripStyle: 'pistol' | 'forend'): THREE.Group {
    const g = new THREE.Group();
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.06, 0.074), this.mats.glove);
    palm.position.set(0, 0, 0.01);
    g.add(palm);

    const knuckle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.016, 0.042), this.mats.gunBlack);
    knuckle.position.set(0, 0.025, -0.008);
    g.add(knuckle);

    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.015, 0.046), this.mats.glove);
      if (gripStyle === 'pistol') {
        f.position.set(-side * 0.028, -0.012 + i * 0.015, -0.034);
        f.rotation.y = side * 0.25;
      } else {
        f.position.set(-0.02 + i * 0.014, 0.022, -0.032);
        f.rotation.x = -0.35;
      }
      g.add(f);
    }

    const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.016, 0.048), this.mats.glove);
    thumb.position.set(-side * 0.018, 0.035, -0.028);
    thumb.rotation.set(-0.2, -side * 0.25, 0);
    g.add(thumb);

    const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.042, 0.08, 10), this.mats.glove);
    wrist.rotation.x = Math.PI / 2 - 0.14;
    wrist.position.set(side * 0.016, -0.022, 0.08);
    g.add(wrist);

    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.056, 0.28, 10), this.mats.sleeve);
    sleeve.rotation.x = Math.PI / 2 - 0.18;
    sleeve.position.set(side * 0.05, -0.055, 0.23);
    g.add(sleeve);
    return g;
  }

  // ---------- 1. Geliştirilmiş 9mm Tabanca ----------
  private buildPistol(): RigHandle {
    const group = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.034, 0.215), this.mats.polymer);
    frame.position.set(0, 0.006, -0.052);
    group.add(frame);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.011, 0.075), this.mats.gunBlack);
    rail.position.set(0, -0.011, -0.11);
    const tac = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.055, 12), this.mats.gunSteel);
    tac.rotation.x = Math.PI / 2; tac.position.set(0, -0.022, -0.118);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.009, 10), new THREE.MeshBasicMaterial({ color: 0xffe4aa }));
    lens.position.set(0, -0.022, -0.146); lens.rotation.y = Math.PI;
    group.add(rail, tac, lens);

    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.115, 0.05), this.mats.polymer);
    grip.position.set(0, -0.056, 0.032); grip.rotation.x = 0.26;
    const gripBack = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.02, 0.036), this.mats.rubber);
    gripBack.position.set(0, 0.012, 0.048);
    const hammer = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.022, 0.014), this.mats.gunSteel);
    hammer.position.set(0, 0.032, 0.062); hammer.rotation.x = -0.35;
    group.add(grip, gripBack, hammer);

    const tgB = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.006, 0.055), this.mats.polymer);
    tgB.position.set(0, -0.035, -0.028);
    const tgF = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.032, 0.007), this.mats.polymer);
    tgF.position.set(0, -0.02, -0.054);
    const trig = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.022, 0.008), this.mats.gunSteel);
    trig.position.set(0, -0.02, -0.024); trig.rotation.x = 0.25;
    group.add(tgB, tgF, trig);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.185, 14), this.mats.gunSteel);
    barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.042, -0.075);
    const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.012, 10), this.mats.rubber);
    bore.rotation.x = Math.PI / 2; bore.position.set(0, 0.042, -0.165);
    group.add(barrel, bore);

    const slide = new THREE.Group();
    slide.position.set(0, 0.042, -0.042);
    const sMain = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.036, 0.208), this.mats.gunSteel);
    const sBevel = new THREE.Mesh(new THREE.BoxGeometry(0.027, 0.009, 0.204), this.mats.gunBlack);
    sBevel.position.y = 0.021;
    const port = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.017, 0.042), this.mats.gunBlack);
    port.position.set(0.011, 0.01, -0.01);
    slide.add(sMain, sBevel, port);
    for (let i = 0; i < 6; i++) {
      for (const s of [-1, 1]) {
        const ser = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.025, 0.004), this.mats.gunBlack);
        ser.position.set(s * 0.018, 0, 0.048 + i * 0.008);
        slide.add(ser);
      }
    }
    const tritG = new THREE.MeshBasicMaterial({ color: 0x6dffb0 });
    const rl = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.011, 0.012), this.mats.gunBlack); rl.position.set(-0.009, 0.029, 0.092);
    const rr = rl.clone(); rr.position.x = 0.009;
    const dl = new THREE.Mesh(new THREE.SphereGeometry(0.0023, 6, 6), tritG); dl.position.set(-0.009, 0.03, 0.099);
    const dr = dl.clone(); dr.position.x = 0.009;
    const fp = new THREE.Mesh(new THREE.BoxGeometry(0.0055, 0.013, 0.011), this.mats.gunBlack); fp.position.set(0, 0.029, -0.094);
    const fd = new THREE.Mesh(new THREE.SphereGeometry(0.0025, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffd25a })); fd.position.set(0, 0.031, -0.088);
    slide.add(rl, rr, dl, dr, fp, fd);
    group.add(slide);

    const mag = new THREE.Group();
    const magRest = new THREE.Vector3(0, -0.068, 0.032);
    mag.position.copy(magRest); mag.rotation.x = 0.26;
    mag.add(new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.115, 0.036), this.mats.gunBlack));
    const mb = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.012, 0.046), this.mats.polymer); mb.position.set(0, -0.06, -0.002);
    const topR = new THREE.Mesh(new THREE.CylinderGeometry(0.0046, 0.0046, 0.024, 8), this.mats.brass);
    topR.rotation.x = Math.PI / 2; topR.position.set(0, 0.059, -0.002);
    mag.add(mb, topR);
    group.add(mag);

    const rightHand = this.buildGlovedHand(1, 'pistol');
    rightHand.position.set(0.028, -0.058, 0.068);
    const leftHand = this.buildGlovedHand(-1, 'pistol');
    const leftRest = new THREE.Vector3(-0.042, -0.068, 0.035);
    leftHand.position.copy(leftRest);
    group.add(rightHand, leftHand);

    return {
      group,
      muzzleLocal: new THREE.Vector3(0, 0.044, -0.18),
      ejectLocal: new THREE.Vector3(0.022, 0.05, -0.02),
      basePos: new THREE.Vector3(0.19, -0.165, -0.34),
      adsPos: new THREE.Vector3(0, -0.112, -0.28),
      flashScale: 0.9,
      slide,
      mag,
      magRest,
      leftHand,
      leftRest,
      rightHand,
    };
  }

  // ---------- 2. Pompalı Tüfek ----------
  private buildShotgun(): RigHandle {
    const group = new THREE.Group();
    // Gövde (alıcı)
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.072, 0.24), this.mats.gunBlack);
    receiver.position.set(0, 0.012, -0.02);
    group.add(receiver);
    // Kovan atım açıklığı
    const ePort = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.028, 0.08), this.mats.gunSteel);
    ePort.position.set(0.026, 0.022, -0.02);
    group.add(ePort);

    // Namlu (kalın çelik)
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.017, 0.56, 14), this.mats.gunSteel);
    barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.034, -0.38);
    const choke = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.03, 14), this.mats.gunBlack);
    choke.rotation.x = Math.PI / 2; choke.position.set(0, 0.034, -0.65);
    // Alt fişek tüpü
    const magTube = new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.0135, 0.44, 12), this.mats.gunBlack);
    magTube.rotation.x = Math.PI / 2; magTube.position.set(0, -0.002, -0.32);
    const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.064, 0.026), this.mats.gunSteel);
    clamp.position.set(0, 0.016, -0.49);
    group.add(barrel, choke, magTube, clamp);

    // Isı kalkanı
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.01, 0.36), this.mats.gunBlack);
    shield.position.set(0, 0.052, -0.30);
    group.add(shield);

    // Ghost-ring arka & kırmızı fiber ön nişangâh
    const rearRing = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0026, 8, 16), this.mats.gunBlack);
    rearRing.position.set(0, 0.064, 0.07);
    const rearGlow = new THREE.Mesh(new THREE.SphereGeometry(0.0024, 6, 6), new THREE.MeshBasicMaterial({ color: 0x6dffb0 }));
    rearGlow.position.set(0, 0.064, 0.072);
    const frontPost = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.022, 0.014), this.mats.gunBlack);
    frontPost.position.set(0, 0.058, -0.62);
    const frontBead = new THREE.Mesh(new THREE.SphereGeometry(0.0042, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff4a2a }));
    frontBead.position.set(0, 0.07, -0.62);
    group.add(rearRing, frontPost, frontBead);

    // Dipçik ve ahşap/polimer kabza
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.092, 0.24), this.mats.wood);
    stock.position.set(0, -0.028, 0.21); stock.rotation.x = 0.2;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.1, 0.052), this.mats.wood);
    grip.position.set(0, -0.05, 0.09); grip.rotation.x = 0.42;
    group.add(stock, grip);

    // Hareketli pompa (kurma kolu)
    const pump = new THREE.Group();
    const pumpRestZ = -0.32;
    pump.position.set(0, -0.008, pumpRestZ);
    const forend = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.19, 12), this.mats.wood);
    forend.rotation.x = Math.PI / 2;
    pump.add(forend);
    for (let i = 0; i < 6; i++) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.027, 0.0028, 6, 14), this.mats.rubber);
      rib.position.z = -0.075 + i * 0.03;
      pump.add(rib);
    }
    group.add(pump);

    // Yükleme animasyonunda görünen kırmızı fişek
    const shellMesh = new THREE.Mesh(this.shellGeo, this.shellMat);
    shellMesh.rotation.x = Math.PI / 2;
    shellMesh.position.set(0, -0.06, -0.04);
    const brassCap = new THREE.Mesh(new THREE.CylinderGeometry(0.0088, 0.0088, 0.015, 10), this.mats.brass);
    brassCap.position.y = -0.024;
    shellMesh.add(brassCap);
    shellMesh.visible = false;
    group.add(shellMesh);

    const rightHand = this.buildGlovedHand(1, 'pistol');
    rightHand.position.set(0.032, -0.058, 0.12);
    const leftHand = this.buildGlovedHand(-1, 'forend');
    const leftRest = new THREE.Vector3(-0.005, -0.042, -0.31);
    leftHand.position.copy(leftRest);
    group.add(rightHand, leftHand);

    return {
      group,
      muzzleLocal: new THREE.Vector3(0, 0.034, -0.68),
      ejectLocal: new THREE.Vector3(0.04, 0.03, -0.02),
      basePos: new THREE.Vector3(0.18, -0.175, -0.32),
      adsPos: new THREE.Vector3(0, -0.118, -0.25),
      flashScale: 1.65,
      pump,
      pumpRestZ,
      shellMesh,
      leftHand,
      leftRest,
      rightHand,
    };
  }

  // ---------- 3. Hafif Makineli (SMG) ----------
  private buildSmg(): RigHandle {
    const group = new THREE.Group();
    // Kompakt gövde
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.064, 0.30), this.mats.polymer);
    body.position.set(0, 0.014, -0.06);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.028, 0.31), this.mats.gunBlack);
    upper.position.set(0, 0.048, -0.065);
    group.add(body, upper);

    // Delikli namlu ceket ve susturucu ucu
    const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.15, 12), this.mats.gunSteel);
    shroud.rotation.x = Math.PI / 2; shroud.position.set(0, 0.028, -0.28);
    const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.014, 0.06, 12), this.mats.gunBlack);
    muzzle.rotation.x = Math.PI / 2; muzzle.position.set(0, 0.028, -0.37);
    group.add(shroud, muzzle);

    // Dikey ön tutamak
    const vGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.015, 0.085, 10), this.mats.rubber);
    vGrip.position.set(0, -0.048, -0.18);
    group.add(vGrip);

    // Kabza & katlanır dipçik
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.105, 0.048), this.mats.polymer);
    grip.position.set(0, -0.048, 0.055); grip.rotation.x = 0.25;
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.016, 0.18), this.mats.gunSteel);
    stock.position.set(0, 0.03, 0.18);
    group.add(grip, stock);

    // Kırmızı nokta (Red Dot) nişangâh
    const optBase = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.014, 0.058), this.mats.gunBlack);
    optBase.position.set(0, 0.068, -0.02);
    const optFrameL = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.036, 0.046), this.mats.gunBlack); optFrameL.position.set(-0.016, 0.09, -0.02);
    const optFrameR = optFrameL.clone(); optFrameR.position.x = 0.016;
    const optFrameT = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.004, 0.046), this.mats.gunBlack); optFrameT.position.set(0, 0.107, -0.02);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.028, 0.028), new THREE.MeshBasicMaterial({ color: 0x388890, transparent: true, opacity: 0.18, side: THREE.DoubleSide }));
    glass.position.set(0, 0.09, -0.022);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 6, 6), new THREE.MeshBasicMaterial({ color: 0xff2820 }));
    dot.position.set(0, 0.09, -0.021);
    group.add(optBase, optFrameL, optFrameR, optFrameT, glass, dot);

    // İnce çubuk şarjör
    const mag = new THREE.Group();
    const magRest = new THREE.Vector3(0, -0.095, -0.085);
    mag.position.copy(magRest); mag.rotation.x = 0.12;
    mag.add(new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.185, 0.034), this.mats.gunBlack));
    group.add(mag);

    const rightHand = this.buildGlovedHand(1, 'pistol');
    rightHand.position.set(0.028, -0.056, 0.095);
    const leftHand = this.buildGlovedHand(-1, 'forend');
    const leftRest = new THREE.Vector3(-0.015, -0.058, -0.175);
    leftHand.position.copy(leftRest);
    group.add(rightHand, leftHand);

    return {
      group,
      muzzleLocal: new THREE.Vector3(0, 0.028, -0.41),
      ejectLocal: new THREE.Vector3(0.032, 0.035, -0.02),
      basePos: new THREE.Vector3(0.18, -0.18, -0.34),
      adsPos: new THREE.Vector3(0, -0.145, -0.22),
      flashScale: 0.95,
      mag,
      magRest,
      leftHand,
      leftRest,
      rightHand,
    };
  }

  // ---------- 4. Taktik Tüfek ----------
  private buildRifle(): RigHandle {
    const group = new THREE.Group();
    // Üst & alt alıcı
    const lower = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.056, 0.25), this.mats.gunBlack);
    lower.position.set(0, 0.008, -0.02);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.036, 0.26), this.mats.gunSteel);
    upper.position.set(0, 0.046, -0.025);
    const railTop = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.008, 0.48), this.mats.gunBlack);
    railTop.position.set(0, 0.068, -0.14);
    group.add(lower, upper, railTop);

    // Quad-rail el kundağı + namlu + alev gizleyen
    const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.05, 0.28), this.mats.crateOlive);
    handguard.position.set(0, 0.036, -0.29);
    const railSideL = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.018, 0.24), this.mats.gunBlack); railSideL.position.set(-0.027, 0.036, -0.29);
    const railSideR = railSideL.clone(); railSideR.position.x = 0.027;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.26, 12), this.mats.gunSteel);
    barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.038, -0.49);
    const brake = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.015, 0.055, 10), this.mats.gunBlack);
    brake.rotation.x = Math.PI / 2; brake.position.set(0, 0.038, -0.62);
    group.add(handguard, railSideL, railSideR, barrel, brake);

    // Açılı ön tutamak
    const angledGrip = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.032, 0.085), this.mats.polymer);
    angledGrip.position.set(0, -0.002, -0.28); angledGrip.rotation.x = -0.35;
    group.add(angledGrip);

    // Taktik dipçik + kabza
    const bufferTube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.16, 10), this.mats.gunBlack);
    bufferTube.rotation.x = Math.PI / 2; bufferTube.position.set(0, 0.036, 0.18);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.105, 0.12), this.mats.polymer);
    stock.position.set(0, 0.01, 0.24);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.105, 0.05), this.mats.polymer);
    grip.position.set(0, -0.052, 0.068); grip.rotation.x = 0.28;
    group.add(bufferTube, stock, grip);

    // Holografik nişangâh
    const holoBase = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.018, 0.085), this.mats.gunBlack);
    holoBase.position.set(0, 0.078, -0.04);
    const holoL = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.042, 0.068), this.mats.gunBlack); holoL.position.set(-0.02, 0.106, -0.04);
    const holoR = holoL.clone(); holoR.position.x = 0.02;
    const holoT = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.006, 0.068), this.mats.gunBlack); holoT.position.set(0, 0.127, -0.04);
    const hGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.035, 0.035), new THREE.MeshBasicMaterial({ color: 0x358075, transparent: true, opacity: 0.18, side: THREE.DoubleSide }));
    hGlass.position.set(0, 0.106, -0.042);
    const reticleRing = new THREE.Mesh(new THREE.TorusGeometry(0.0055, 0.0009, 6, 16), new THREE.MeshBasicMaterial({ color: 0x4cff96 }));
    reticleRing.position.set(0, 0.106, -0.041);
    const reticleDot = new THREE.Mesh(new THREE.SphereGeometry(0.0014, 6, 6), new THREE.MeshBasicMaterial({ color: 0x4cff96 }));
    reticleDot.position.set(0, 0.106, -0.041);
    group.add(holoBase, holoL, holoR, holoT, hGlass, reticleRing, reticleDot);

    // Kavisli STANAG şarjör
    const mag = new THREE.Group();
    const magRest = new THREE.Vector3(0, -0.078, -0.092);
    mag.position.copy(magRest); mag.rotation.x = 0.18;
    const mTop = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.11, 0.056), this.mats.gunSteel);
    const mBot = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.08, 0.054), this.mats.gunSteel);
    mBot.position.set(0, -0.08, -0.015); mBot.rotation.x = 0.25;
    mag.add(mTop, mBot);
    group.add(mag);

    const rightHand = this.buildGlovedHand(1, 'pistol');
    rightHand.position.set(0.03, -0.058, 0.105);
    const leftHand = this.buildGlovedHand(-1, 'forend');
    const leftRest = new THREE.Vector3(-0.01, -0.032, -0.28);
    leftHand.position.copy(leftRest);
    group.add(rightHand, leftHand);

    return {
      group,
      muzzleLocal: new THREE.Vector3(0, 0.038, -0.66),
      ejectLocal: new THREE.Vector3(0.034, 0.044, -0.01),
      basePos: new THREE.Vector3(0.185, -0.185, -0.32),
      adsPos: new THREE.Vector3(0, -0.162, -0.21),
      flashScale: 1.25,
      mag,
      magRest,
      leftHand,
      leftRest,
      rightHand,
    };
  }

  setActive(id: WeaponId): void {
    if (id === this.activeId) return;
    this.activeId = id;
    for (const [k, r] of this.rigs) r.group.visible = k === id;
    this.flashT = 0;
    this.flashGroup.visible = false;
    this.flashLight.intensity = 0;
    this.recoilPos = 0; this.recoilVel = 0;
    this.recoilPitch = 0; this.recoilPitchVel = 0;
    this.slideKick = 0; this.pumpAnim = 0;
  }

  onShot(id: WeaponId, cam: THREE.PerspectiveCamera, kick: number, pitch: number): void {
    const r = this.rigs.get(id)!;
    this.recoilVel += kick;
    this.recoilPitchVel += pitch;
    this.recoilRoll = (Math.random() - 0.5) * (id === 'shotgun' ? 0.06 : 0.025);
    this.slideKick = id === 'pistol' ? 0.048 : 0.0;
    this.flashT = id === 'shotgun' ? 0.08 : 0.05;
    this.flashGroup.position.copy(r.muzzleLocal);
    r.group.add(this.flashGroup);
    r.group.add(this.flashLight);
    this.flashLight.position.copy(r.muzzleLocal).add(new THREE.Vector3(0, 0.02, -0.08));
    this.flashGroup.visible = true;
    this.flashGroup.rotation.z = Math.random() * Math.PI * 2;
    this.flashGroup.scale.setScalar(r.flashScale * (0.85 + Math.random() * 0.4));
    this.flashLight.intensity = id === 'shotgun' ? 9.5 : id === 'rifle' ? 7.5 : 5.5;

    this.spawnCasing(r, id === 'shotgun', cam);
  }

  triggerPump(): void {
    this.pumpAnim = 1.0;
  }

  private spawnCasing(r: RigHandle, isShell: boolean, cam: THREE.PerspectiveCamera): void {
    const mesh = new THREE.Mesh(isShell ? this.shellGeo : this.brassGeo, isShell ? this.shellMat : this.mats.brass);
    const wp = r.ejectLocal.clone();
    r.group.localToWorld(wp);
    mesh.position.copy(wp);
    const quat = cam.getWorldQuaternion(new THREE.Quaternion());
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quat);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);
    const vel = right.multiplyScalar(1.7 + Math.random() * 0.9)
      .addScaledVector(up, 1.2 + Math.random() * 0.5)
      .addScaledVector(back, 0.3 + Math.random() * 0.4);
    const rotVel = new THREE.Vector3(16 + Math.random() * 14, 12 + Math.random() * 12, 14);
    this.worldScene.add(mesh);
    this.casings.push({ mesh, vel, rotVel, life: 4.5, bounced: false });
    if (this.casings.length > 28) {
      const old = this.casings.shift()!;
      this.worldScene.remove(old.mesh);
    }
  }

  clearCasings(): void {
    for (const c of this.casings) this.worldScene.remove(c.mesh);
    this.casings = [];
  }

  update(
    dt: number,
    weapon: WeaponInstance,
    opts: {
      ads: boolean;
      sprinting: boolean;
      speedNorm: number;
      bobPhase: number;
      lookLag: { x: number; y: number };
      switchOffset: number;
      time: number;
      onCasingBounce?: (pos: { x: number; y: number; z: number }) => void;
    },
  ): void {
    if (weapon.spec.id !== this.activeId) this.setActive(weapon.spec.id);
    const r = this.rigs.get(this.activeId)!;

    // Geri tepme yay sistemi
    this.recoilVel += (-210 * this.recoilPos - 21 * this.recoilVel) * dt;
    this.recoilPos = Math.max(-0.02, Math.min(0.14, this.recoilPos + this.recoilVel * dt));
    this.recoilPitchVel += (-175 * this.recoilPitch - 17 * this.recoilPitchVel) * dt;
    this.recoilPitch = Math.max(-0.04, Math.min(0.45, this.recoilPitch + this.recoilPitchVel * dt));
    this.recoilRoll *= Math.exp(-14 * dt);

    this.slideKick = Math.max(0, this.slideKick - dt * 0.42);
    if (this.pumpAnim > 0) this.pumpAnim = Math.max(0, this.pumpAnim - dt * 2.9);

    if (this.flashT > 0) {
      this.flashT -= dt;
      this.flashLight.intensity = Math.max(0, (this.flashT / 0.06) * 7.5);
      if (this.flashT <= 0) {
        this.flashGroup.visible = false;
        this.flashLight.intensity = 0;
      }
    }

    const wantAds = opts.ads && !weapon.reloading && opts.switchOffset < 0.1;
    this.adsAlpha += ((wantAds ? 1 : 0) - this.adsAlpha) * (1 - Math.exp(-14 * dt));
    const wantSprint = opts.sprinting && !wantAds && !weapon.reloading && opts.speedNorm > 0.3 && opts.switchOffset < 0.1;
    this.sprintAlpha += ((wantSprint ? 1 : 0) - this.sprintAlpha) * (1 - Math.exp(-10 * dt));

    const px = THREE.MathUtils.lerp(r.basePos.x, r.adsPos.x, this.adsAlpha);
    const py = THREE.MathUtils.lerp(r.basePos.y, r.adsPos.y, this.adsAlpha);
    const pz = THREE.MathUtils.lerp(r.basePos.z, r.adsPos.z, this.adsAlpha);
    const bobScale = 1 - this.adsAlpha * 0.82;
    const bobX = Math.cos(opts.bobPhase) * 0.01 * opts.speedNorm * bobScale;
    const bobY = Math.abs(Math.sin(opts.bobPhase)) * 0.011 * opts.speedNorm * bobScale;
    const idleX = Math.sin(opts.time * 1.1) * 0.0018 * bobScale;
    const idleY = Math.cos(opts.time * 1.7) * 0.0022 * bobScale;

    // Geçiş animasyonu (inme/kalkma)
    const sw = opts.switchOffset;
    let ox = px + bobX + idleX + opts.lookLag.x * 0.3 + this.sprintAlpha * -0.05;
    let oy = py - bobY + idleY + opts.lookLag.y * 0.25 + this.sprintAlpha * -0.055 - sw * 0.32;
    let oz = pz + this.recoilPos + this.sprintAlpha * 0.02 + sw * 0.1;
    let rx = this.recoilPitch + this.sprintAlpha * -0.45 + opts.lookLag.y * 0.65 - sw * 0.55;
    let ry = this.sprintAlpha * 0.52 + opts.lookLag.x * 0.85;
    let rz = this.recoilRoll + this.sprintAlpha * -0.2 + opts.lookLag.x * 0.35;

    // Varsayılan parça konumları
    if (r.mag && r.magRest) r.mag.position.copy(r.magRest);
    if (r.shellMesh) r.shellMesh.visible = false;
    r.leftHand.position.copy(r.leftRest);
    r.leftHand.rotation.set(0, 0, 0);

    // Pompalı kurma kolu hareketi
    if (r.pump && r.pumpRestZ !== undefined) {
      const pull = Math.sin(this.pumpAnim * Math.PI) * 0.095;
      r.pump.position.z = r.pumpRestZ + pull;
      r.leftHand.position.z = r.leftRest.z + pull;
    }

    // Tabanca sürgü hareketi
    if (r.slide) {
      const slideLock = weapon.slideLocked ? 0.044 : 0;
      r.slide.position.z = -0.042 + Math.max(this.slideKick, slideLock);
    }

    // Görünür şarjör / fişek değiştirme animasyonları
    if (weapon.reloading) {
      if (weapon.spec.reloadMode === 'mag' && r.mag && r.magRest) {
        const t = weapon.reloadTime;
        const dur = weapon.spec.reloadDuration;
        const outT = weapon.spec.magOutAt;
        const inT = weapon.spec.magInAt;
        if (t < outT) {
          const p = smooth(t / outT);
          rx += p * -0.2; ry += p * 0.34; rz += p * -0.32; oy += p * 0.02;
          r.leftHand.position.set(
            THREE.MathUtils.lerp(r.leftRest.x, r.magRest.x - 0.015, p),
            THREE.MathUtils.lerp(r.leftRest.y, r.magRest.y - 0.04, p),
            THREE.MathUtils.lerp(r.leftRest.z, r.magRest.z + 0.01, p),
          );
        } else if (t < (outT + inT) * 0.5) {
          const p = smooth((t - outT) / Math.max(0.01, (inT - outT) * 0.5));
          rx += -0.2; ry += 0.34; rz += -0.32; oy += 0.02;
          r.mag.position.y = r.magRest.y - p * 0.24;
          r.leftHand.position.set(r.magRest.x - 0.015, r.magRest.y - 0.04 - p * 0.24, r.magRest.z + 0.02);
        } else if (t < inT) {
          const p = smooth((t - (outT + inT) * 0.5) / Math.max(0.01, (inT - outT) * 0.5));
          rx += -0.2; ry += 0.34; rz += -0.32; oy += 0.02 + (p > 0.88 ? 0.012 : 0);
          r.mag.position.y = r.magRest.y - 0.24 + p * 0.24;
          r.leftHand.position.set(r.magRest.x - 0.015, r.magRest.y - 0.28 + p * 0.24, r.magRest.z + 0.02);
        } else {
          const p = smooth((t - inT) / Math.max(0.01, dur - inT));
          rx += -0.2 * (1 - p); ry += 0.34 * (1 - p); rz += -0.32 * (1 - p); oy += 0.02 * (1 - p);
          if (r.slide && p < 0.55) {
            r.slide.position.z = -0.042 + Math.sin((p / 0.55) * Math.PI) * 0.046;
          }
          r.leftHand.position.set(
            THREE.MathUtils.lerp(r.magRest.x - 0.015, r.leftRest.x, p),
            THREE.MathUtils.lerp(r.magRest.y, r.leftRest.y, p),
            THREE.MathUtils.lerp(r.magRest.z + 0.02, r.leftRest.z, p),
          );
        }
      } else if (weapon.spec.reloadMode === 'shell' && r.shellMesh) {
        // Pompalı: tek tek fişek yükleme animasyonu
        const ph = weapon.shellPhase;
        if (ph === 'start') {
          const p = smooth(weapon.shellTimer / weapon.spec.shellStart);
          rz += p * 0.38; rx += p * 0.14; oy += p * 0.03;
          r.leftHand.position.lerpVectors(r.leftRest, new THREE.Vector3(-0.02, -0.14, -0.04), p);
        } else if (ph === 'insert') {
          const p = smooth(weapon.shellTimer / weapon.spec.shellStep);
          rz += 0.38; rx += 0.14; oy += 0.03 + (p > 0.85 ? 0.01 : 0);
          r.shellMesh.visible = true;
          const up = Math.sin(p * Math.PI);
          r.shellMesh.position.set(-0.01 * (1 - p), -0.11 + p * 0.105, -0.04);
          r.leftHand.position.set(-0.02, -0.14 + up * 0.1, -0.04);
        } else if (ph === 'end') {
          const p = smooth(weapon.shellTimer / weapon.spec.shellEnd);
          rz += 0.38 * (1 - p); rx += 0.14 * (1 - p); oy += 0.03 * (1 - p);
          r.leftHand.position.lerpVectors(new THREE.Vector3(-0.02, -0.11, -0.04), r.leftRest, p);
        }
      }
    }

    r.group.position.set(ox, oy, oz);
    r.group.rotation.set(rx, ry, rz);

    // Kovan / fişek fiziği
    for (let i = this.casings.length - 1; i >= 0; i--) {
      const c = this.casings[i];
      c.life -= dt;
      c.vel.y -= 14 * dt;
      c.mesh.position.addScaledVector(c.vel, dt);
      c.mesh.rotation.x += c.rotVel.x * dt;
      c.mesh.rotation.y += c.rotVel.y * dt;
      c.mesh.rotation.z += c.rotVel.z * dt;
      if (c.mesh.position.y < 0.012) {
        c.mesh.position.y = 0.012;
        if (!c.bounced) {
          c.bounced = true;
          opts.onCasingBounce?.({ x: c.mesh.position.x, y: 0.02, z: c.mesh.position.z });
        }
        c.vel.y = Math.abs(c.vel.y) * 0.34;
        c.vel.x *= 0.6;
        c.vel.z *= 0.6;
        c.rotVel.multiplyScalar(0.5);
      }
      if (c.life <= 0) {
        this.worldScene.remove(c.mesh);
        this.casings.splice(i, 1);
      }
    }
  }
}

function smooth(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
}
