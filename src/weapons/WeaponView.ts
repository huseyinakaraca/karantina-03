import { operatorHand, serviceSlide } from './Operator';
import { cloneWeaponGlb, disposeWeaponGlbInstances, isWeaponGlbLoaded } from './WeaponGlbLoader';
import * as THREE from 'three';
import type { Materials } from '../assets/Materials';
import { muzzleFlashTexture } from '../assets/ProceduralTextures';
import { WEAPON_ORDER, type WeaponId, type WeaponInstance } from './Weapon';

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
  /** ADS konumunda nişangâh/optik noktası tam ekran merkezine (0,0) hizalanır. */
  adsPos: THREE.Vector3;
  flashScale: number;
  slide?: THREE.Object3D;
  slideRestZ?: number;
  mag?: THREE.Object3D;
  magRest?: THREE.Vector3;
  pump?: THREE.Object3D;
  pumpRestZ?: number;
  shellMesh?: THREE.Object3D;
  leftHand: THREE.Object3D;
  leftRest: THREE.Vector3;
  leftRestRot: THREE.Euler;
  rightHand: THREE.Object3D;
  isGlb?: boolean;
  weaponScale?: number;
}

/** Yuvarlatılmış kenarlı (beveled) kutu geometrisi — kutu hissini kırar. */
function bevelBox(w: number, h: number, d: number, r = 0.004): THREE.BufferGeometry {
  const b = Math.min(r, w * 0.28, h * 0.28, d * 0.28);
  const hw = Math.max(0.001, w / 2 - b);
  const hh = Math.max(0.001, h / 2 - b);
  const s = new THREE.Shape();
  s.moveTo(-hw, -hh);
  s.lineTo(hw, -hh);
  s.lineTo(hw, hh);
  s.lineTo(-hw, hh);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.001, d - b * 2),
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geo.center();
  return geo;
}

/**
 * 4 yenilenmiş 1. şahıs silah modeli + eklemli eldivenli eller:
 * - Kenarları yuvarlatılmış gövdeler, parça birleşimleri, yüzey derinliği
 * - Mat polimer, işlenmiş metal, eloksallı alaşım ve kauçuk malzeme ayrımı
 * - Her silaha özel tutuş, ekran merkezine hizalı nişangâh (ADS) ve görünür doldurma
 */
export class WeaponView {
  readonly root = new THREE.Group();
  /** Sabit görünür ışık grubu: gizlenmez, yalnızca intensity=0 yapılır (NUM_POINT_LIGHTS değişmez). */
  readonly lightsGroup = new THREE.Group();
  private readonly keyLight: THREE.PointLight;
  private readonly rimLight: THREE.PointLight;
  private readonly underFill: THREE.PointLight;
  private rigs = new Map<WeaponId, RigHandle>();
  private activeId: WeaponId = 'pistol';
  private flashGroup = new THREE.Group();
  private flashLight: THREE.PointLight;
  private flashT = 0;

  private slideKick = 0;
  private pumpAnim = 0;
  private adsAlpha = 0;
  private sprintAlpha = 0;
  private glbActive = new Set<WeaponId>();
  private glbSkeletons: THREE.Skeleton[] = [];
  private sharedMats: Set<THREE.Material>;
  private shotgunLeftPos = new THREE.Vector3();
  private shotgunLeftInit = false;

  private casings: Casing[] = [];
  private casingPool: THREE.Mesh[] = [];
  private casingCursor = 0;
  private brassGeo = new THREE.CylinderGeometry(0.0046, 0.0046, 0.019, 8);
  private shellGeo = new THREE.CylinderGeometry(0.0085, 0.0085, 0.056, 10);
  private shellMat: THREE.MeshStandardMaterial;
  private flashTex: THREE.CanvasTexture;
  private flashMat: THREE.MeshBasicMaterial;
  private effectScale = 0.7;

  constructor(private mats: Materials, private worldScene: THREE.Scene) {
    this.sharedMats = new Set<THREE.Material>();
    for (const v of Object.values(mats)) {
      if (v && (v as THREE.Material).isMaterial) this.sharedMats.add(v as THREE.Material);
    }
    this.shellMat = new THREE.MeshStandardMaterial({ color: 0xb2221a, roughness: 0.42, metalness: 0.08 });

    // Kısa menzilli 1. şahıs silah/eldiven ışık seti (kenarları şekillendirir, koyu eldiven/metali patlatmaz)
    // decay=1.0: yakın kovan/duvar geçişlerinde float16 (HalfFloatType) 1/d^2 taşmasını önler.
    this.keyLight = new THREE.PointLight(0xd2e4f0, 0.56, 1.05, 1.0);
    this.keyLight.position.set(-0.28, 0.30, -0.04);
    this.rimLight = new THREE.PointLight(0xffdfb8, 0.34, 0.95, 1.0);
    this.rimLight.position.set(0.42, 0.36, -0.14);
    this.underFill = new THREE.PointLight(0x88a4b2, 0.26, 0.85, 1.0);
    this.underFill.position.set(0.0, -0.28, -0.10);
    this.lightsGroup.add(this.keyLight, this.rimLight, this.underFill);

    this.rigs.set('pistol', isWeaponGlbLoaded('pistol') ? this.buildGlbPlaceholder('pistol') : this.buildPistol());
    this.rigs.set('shotgun', isWeaponGlbLoaded('shotgun') ? this.buildGlbPlaceholder('shotgun') : this.buildShotgun());
    this.rigs.set('smg', isWeaponGlbLoaded('smg') ? this.buildGlbPlaceholder('smg') : this.buildSmg());
    this.rigs.set('rifle', isWeaponGlbLoaded('rifle') ? this.buildGlbPlaceholder('rifle') : this.buildRifle());
    this.attachWeaponGlbs();

    for (const [id, r] of this.rigs) {
      r.group.visible = id === this.activeId;
      this.root.add(r.group);
    }

    this.flashTex = muzzleFlashTexture();
    this.flashMat = new THREE.MeshBasicMaterial({
      map: this.flashTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      opacity: 0.96,
    });
    const p1 = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), this.flashMat);
    const p2 = p1.clone(); p2.rotation.z = Math.PI / 4;
    const p3 = p1.clone(); p3.rotation.y = Math.PI / 2;
    this.flashGroup.add(p1, p2, p3);
    this.flashGroup.visible = false;
    this.root.add(this.flashGroup);

    // Kovan havuzu: çatışmada yeni Mesh tahsis etmez
    for (let i = 0; i < 28; i++) {
      const m = new THREE.Mesh(this.brassGeo, this.mats.brass);
      m.visible = false;
      this.worldScene.add(m);
      this.casingPool.push(m);
    }

    this.flashLight = new THREE.PointLight(0xffbe60, 0, 10, 2);
    this.lightsGroup.add(this.flashLight);
  }

  /** Silah ışıklarını NUM_POINT_LIGHTS değiştirmeden (visible=true tutarak) açıp kapatır. */
  setLightsActive(on: boolean): void {
    this.keyLight.intensity = on ? 0.56 : 0;
    this.rimLight.intensity = on ? 0.34 : 0;
    this.underFill.intensity = on ? 0.26 : 0;
    if (!on) this.flashLight.intensity = 0;
  }

  /**
   * Eklemli parmaklar, başparmak, karbon kemik koruması, dikiş çizgileri,
   * cırt cırtlı bileklik ve kumaş kıvrımlı kol içeren eldivenli el.
   */
  private buildGlovedHand(side: 1 | -1, gripStyle: 'pistolRight' | 'pistolLeft' | 'forend' | 'vgrip'): THREE.Group {
    const g = new THREE.Group();

    // Avuç içi (yuvarlatılmış) + dikiş şeridi
    const palm = new THREE.Mesh(bevelBox(0.058, 0.056, 0.078, 0.01), this.mats.glove);
    palm.position.set(0, 0, 0.012);
    g.add(palm);

    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.005, 0.068), this.mats.gloveSeam);
    seam.position.set(0, 0.014, 0.008);
    g.add(seam);

    // Kalıplı karbon kemik koruması (4 boğum)
    const guard = new THREE.Mesh(bevelBox(0.058, 0.014, 0.026, 0.005), this.mats.gunAlloy);
    guard.position.set(0, 0.027, -0.015);
    g.add(guard);
    for (let i = 0; i < 4; i++) {
      const kn = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 8, 6), this.mats.gunBlack);
      kn.position.set(-0.021 + i * 0.014, 0.029, -0.024);
      g.add(kn);
    }

    // 4 eklemli parmak (proksimal + distal boğum)
    for (let i = 0; i < 4; i++) {
      const fGroup = new THREE.Group();
      const seg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.0072, 0.0078, 0.032, 8), this.mats.glove);
      seg1.rotation.x = Math.PI / 2;
      seg1.position.z = -0.016;
      const joint = new THREE.Mesh(new THREE.SphereGeometry(0.0072, 8, 6), this.mats.gloveSeam);
      joint.position.z = -0.032;
      const seg2 = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.007, 0.028, 8), this.mats.glove);
      seg2.rotation.x = Math.PI / 2 + 0.55;
      seg2.position.set(0, -0.01, -0.042);
      fGroup.add(seg1, joint, seg2);

      if (gripStyle === 'pistolRight' || gripStyle === 'pistolLeft') {
        fGroup.position.set(-side * 0.022, -0.016 + i * 0.014, -0.02);
        fGroup.rotation.y = side * (i === 3 && gripStyle === 'pistolRight' ? 0.12 : 0.42);
        fGroup.rotation.x = i === 3 && gripStyle === 'pistolRight' ? -0.15 : 0.1;
      } else if (gripStyle === 'vgrip') {
        fGroup.position.set(-side * 0.022, -0.016 + i * 0.014, -0.018);
        fGroup.rotation.y = side * 0.55;
      } else {
        // Alt kundak kavrayışı (pompalı / tüfek sol el)
        fGroup.position.set(-0.016, 0.013, 0.021 - i * 0.016);
        fGroup.rotation.order = 'YXZ';
        fGroup.rotation.y = -Math.PI / 2;
        fGroup.rotation.x = 0.82 - i * 0.08;
        fGroup.scale.setScalar([0.98, 1.04, 1, 0.85][i]);
      }
      g.add(fGroup);
    }

    // 2 boğumlu başparmak
    const thumb = new THREE.Group();
    const th1 = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0092, 0.034, 8), this.mats.glove);
    th1.rotation.x = Math.PI / 2; th1.position.z = -0.016;
    const th2 = new THREE.Mesh(new THREE.CylinderGeometry(0.0074, 0.0082, 0.026, 8), this.mats.gloveSeam);
    th2.rotation.x = Math.PI / 2 - 0.18; th2.position.set(0, 0.004, -0.042);
    thumb.add(th1, th2);
    if (gripStyle === 'forend') {
      thumb.position.set(0.028, 0.028, -0.006);
      thumb.rotation.set(-0.22, 0.35, 0);
    } else {
      thumb.position.set(-side * 0.018, 0.031, -0.012);
      thumb.rotation.set(-0.12, -side * 0.18, 0);
    }
    g.add(thumb);

    // Cırt cırtlı eldiven bileği + doğal açılı kumaş kıvrımlı kol
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.038, 0.056, 14), this.mats.glove);
    cuff.rotation.x = Math.PI / 2 - 0.08;
    cuff.position.set(side * 0.010, -0.014, 0.070);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.0355, 0.0042, 6, 16), this.mats.rubber);
    strap.position.set(side * 0.010, -0.014, 0.072);
    g.add(cuff, strap);

    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.052, 0.28, 14), this.mats.sleeve);
    sleeve.rotation.x = Math.PI / 2 - 0.12;
    sleeve.position.set(side * 0.042, -0.044, 0.222);
    g.add(sleeve);

    // İnce koyu kumaş kıvrım dikişleri (abartılı beyaz halkalar yerine doğal kat)
    for (let i = 0; i < 3; i++) {
      const fold = new THREE.Mesh(new THREE.TorusGeometry(0.0425 + i * 0.0022, 0.0028, 6, 16), this.mats.gloveSeam);
      fold.position.set(side * (0.022 + i * 0.011), -0.025 - i * 0.009, 0.115 + i * 0.044);
      fold.rotation.y = side * 0.12;
      g.add(fold);
    }

    return g;
  }

  // ---------- 1. Yenilenmiş 9mm Taktik Tabanca ----------
  private buildPistol(): RigHandle {
    const group = new THREE.Group();

    // Alt polimer gövde (yuvarlatılmış kenar + parça çizgisi)
    const frame = new THREE.Mesh(bevelBox(0.031, 0.032, 0.214, 0.0045), this.mats.gunPolymer);
    frame.position.set(0, 0.007, -0.05);
    group.add(frame);

    // Picatinny alt ray dişleri + kompakt fener modülü
    for (let i = 0; i < 4; i++) {
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.005, 0.008), this.mats.gunBlack);
      slot.position.set(0, -0.011, -0.092 - i * 0.015);
      group.add(slot);
    }
    const tacBody = new THREE.Mesh(bevelBox(0.025, 0.022, 0.068, 0.005), this.mats.gunAlloy);
    tacBody.position.set(0, -0.023, -0.114);
    const tacBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.0115, 0.014, 14), this.mats.gunSteel);
    tacBezel.rotation.x = Math.PI / 2; tacBezel.position.set(0, -0.023, -0.15);
    const tacLens = new THREE.Mesh(new THREE.CircleGeometry(0.0085, 12), new THREE.MeshBasicMaterial({ color: 0xffe4aa }));
    tacLens.position.set(0, -0.023, -0.158); tacLens.rotation.y = Math.PI;
    group.add(tacBody, tacBezel, tacLens);

    // Ergonomik kabza + kauçuk yan paneller + kuyruk çıkıntısı + horoz
    const grip = new THREE.Mesh(bevelBox(0.030, 0.114, 0.049, 0.006), this.mats.gunPolymer);
    grip.position.set(0, -0.056, 0.032); grip.rotation.x = 0.26;
    const gripRubberL = new THREE.Mesh(bevelBox(0.004, 0.078, 0.036, 0.0015), this.mats.rubber);
    gripRubberL.position.set(-0.0155, -0.056, 0.032); gripRubberL.rotation.x = 0.26;
    const gripRubberR = gripRubberL.clone(); gripRubberR.position.x = 0.0155;
    const beavertail = new THREE.Mesh(bevelBox(0.026, 0.015, 0.036, 0.004), this.mats.gunPolymer);
    beavertail.position.set(0, 0.013, 0.052);
    const hammer = new THREE.Mesh(bevelBox(0.010, 0.021, 0.014, 0.002), this.mats.gunSteel);
    hammer.position.set(0, 0.032, 0.064); hammer.rotation.x = -0.35;
    const slideStop = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.007, 0.026), this.mats.gunSteel);
    slideStop.position.set(-0.017, 0.019, 0.004);
    group.add(grip, gripRubberL, gripRubberR, beavertail, hammer, slideStop);

    // Tetik korkuluğu ve kavisli tetik
    const tgB = new THREE.Mesh(bevelBox(0.015, 0.006, 0.054, 0.002), this.mats.gunPolymer);
    tgB.position.set(0, -0.034, -0.028);
    const tgF = new THREE.Mesh(bevelBox(0.015, 0.032, 0.007, 0.002), this.mats.gunPolymer);
    tgF.position.set(0, -0.019, -0.053);
    const trig = new THREE.Mesh(bevelBox(0.006, 0.022, 0.007, 0.0015), this.mats.gunSteel);
    trig.position.set(0, -0.018, -0.022); trig.rotation.x = 0.28;
    group.add(tgB, tgF, trig);

    // Namlu + yatak
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0086, 0.0086, 0.19, 16), this.mats.gunSteel);
    barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.041, -0.076);
    const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0048, 0.012, 12), this.mats.rubber);
    bore.rotation.x = Math.PI / 2; bore.position.set(0, 0.041, -0.17);
    group.add(barrel, bore);

    // İşlenmiş metal sürgü (pahlı üst, ön/arka oluklar, oyuk kovan atım penceresi)
    const slide = new THREE.Group();
    slide.position.set(0, 0.041, -0.042);
    const housing = serviceSlide(this.mats);
    const portRecess = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.016, 0.044), this.mats.rubber);
    portRecess.position.set(0.010, 0.010, -0.012);
    const breech = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.011, 0.036), this.mats.gunSteel);
    breech.position.set(0.004, 0.010, -0.012);
    slide.add(housing, portRecess, breech);

    // Arka & ön sürgü olukları
    for (let i = 0; i < 6; i++) {
      for (const s of [-1, 1]) {
        const ser = new THREE.Mesh(new THREE.BoxGeometry(0.0026, 0.022, 0.0036), this.mats.gunBlack);
        ser.position.set(s * 0.0172, 0, 0.046 + i * 0.0075);
        slide.add(ser);
      }
    }
    for (let i = 0; i < 4; i++) {
      for (const s of [-1, 1]) {
        const serF = new THREE.Mesh(new THREE.BoxGeometry(0.0024, 0.018, 0.0034), this.mats.gunBlack);
        serF.position.set(s * 0.0172, 0, -0.068 - i * 0.0075);
        slide.add(serF);
      }
    }

    // Gez ve Arpacık (ekran merkezine tam hizalı: Y = 0.041 + 0.029 = 0.070)
    const tritG = new THREE.MeshBasicMaterial({ color: 0x6dffb0 });
    const rl = new THREE.Mesh(bevelBox(0.008, 0.011, 0.012, 0.0015), this.mats.gunBlack); rl.position.set(-0.0085, 0.027, 0.092);
    const rr = rl.clone(); rr.position.x = 0.0085;
    const dl = new THREE.Mesh(new THREE.SphereGeometry(0.0021, 8, 8), tritG); dl.position.set(-0.0085, 0.029, 0.0985);
    const dr = dl.clone(); dr.position.x = 0.0085;
    const fp = new THREE.Mesh(bevelBox(0.005, 0.012, 0.011, 0.001), this.mats.gunBlack); fp.position.set(0, 0.027, -0.095);
    const fd = new THREE.Mesh(new THREE.SphereGeometry(0.0023, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffd25a })); fd.position.set(0, 0.029, -0.089);
    slide.add(rl, rr, dl, dr, fp, fd);
    group.add(slide);

    // Çıkarılabilir şarjör
    const mag = new THREE.Group();
    const magRest = new THREE.Vector3(0, -0.068, 0.032);
    mag.position.copy(magRest); mag.rotation.x = 0.26;
    mag.add(new THREE.Mesh(bevelBox(0.022, 0.114, 0.035, 0.0025), this.mats.gunAlloy));
    const mb = new THREE.Mesh(bevelBox(0.029, 0.012, 0.046, 0.0025), this.mats.gunPolymer); mb.position.set(0, -0.06, -0.002);
    const topR = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.024, 8), this.mats.brass);
    topR.rotation.x = Math.PI / 2; topR.position.set(0, 0.058, -0.002);
    mag.add(mb, topR);
    group.add(mag);

    // İki elli taktik tabanca tutuşu (sürgüyle çakışmaz)
    const rightHand = operatorHand(1, this.mats);
    rightHand.position.set(0.028, -0.056, 0.066);
    const leftHand = operatorHand(-1, this.mats);
    const leftRest = new THREE.Vector3(-0.038, -0.066, 0.034);
    const leftRestRot = new THREE.Euler(0, 0.12, 0);
    leftHand.position.copy(leftRest);
    leftHand.rotation.copy(leftRestRot);
    group.add(rightHand, leftHand);

    return {
      group,
      muzzleLocal: new THREE.Vector3(0, 0.041, -0.185),
      ejectLocal: new THREE.Vector3(0.022, 0.052, -0.015),
      basePos: new THREE.Vector3(0.185, -0.155, -0.34),
      adsPos: new THREE.Vector3(0, -0.070, -0.27), // sightY = 0.070 → tam (0,0) merkez!
      flashScale: 0.88,
      slide,
      mag,
      magRest,
      leftHand,
      leftRest,
      leftRestRot,
      rightHand,
    };
  }

  // ---------- 2. Yenilenmiş Pompalı Tüfek ----------
  private buildShotgun(): RigHandle {
    const group = new THREE.Group();

    // Pahlı alıcı gövde + oyuk kovan penceresi + yan yedek fişeklik (4 kırmızı fişek)
    const receiver = new THREE.Mesh(bevelBox(0.050, 0.070, 0.245, 0.007), this.mats.gunAlloy);
    receiver.position.set(0, 0.014, -0.02);
    const ePort = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.026, 0.078), this.mats.rubber);
    ePort.position.set(0.024, 0.022, -0.025);
    const boltFace = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.022, 0.062), this.mats.gunSteel);
    boltFace.position.set(0.021, 0.022, -0.025);
    group.add(receiver, ePort, boltFace);

    // Yan fişeklik (sol tarafta 4 kırmızı fişek — karanlıkta bile pompalı siluetini belli eder)
    const saddle = new THREE.Mesh(bevelBox(0.012, 0.036, 0.11, 0.002), this.mats.gunPolymer);
    saddle.position.set(-0.029, 0.012, -0.025);
    group.add(saddle);
    for (let i = 0; i < 4; i++) {
      const sh = new THREE.Mesh(this.shellGeo, this.shellMat);
      sh.position.set(-0.035, 0.014, -0.062 + i * 0.024);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0088, 0.0088, 0.014, 10), this.mats.brass);
      cap.position.y = 0.024;
      sh.add(cap);
      group.add(sh);
    }

    // Kalın çelik namlu + soğutma kalkanı + alt fişek tüpü + namlu kelepçesi
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0155, 0.0168, 0.57, 16), this.mats.gunSteel);
    barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.034, -0.385);
    const choke = new THREE.Mesh(new THREE.CylinderGeometry(0.0185, 0.0185, 0.032, 16), this.mats.gunAlloy);
    choke.rotation.x = Math.PI / 2; choke.position.set(0, 0.034, -0.66);
    const magTube = new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.0135, 0.45, 14), this.mats.gunAlloy);
    magTube.rotation.x = Math.PI / 2; magTube.position.set(0, -0.002, -0.325);
    const tubeCap = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.026, 14), this.mats.gunSteel);
    tubeCap.rotation.x = Math.PI / 2; tubeCap.position.set(0, -0.002, -0.555);
    const clamp = new THREE.Mesh(bevelBox(0.036, 0.064, 0.026, 0.004), this.mats.gunSteel);
    clamp.position.set(0, 0.016, -0.50);
    // Kavisli delikli soğutma kalkanı + üst Picatinny ray + alıcı pimleri
    const heatShield = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0195, 0.020, 0.36, 14, 1, true, -Math.PI * 0.55, Math.PI * 1.1),
      this.mats.gunBlack,
    );
    heatShield.rotation.x = Math.PI / 2;
    heatShield.rotation.z = Math.PI;
    heatShield.position.set(0, 0.035, -0.32);
    const topRail = new THREE.Mesh(bevelBox(0.022, 0.006, 0.16, 0.0015), this.mats.gunBlack);
    topRail.position.set(0, 0.051, -0.02);
    for (let i = 0; i < 2; i++) {
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.0032, 0.0032, 0.053, 8), this.mats.gunSteel);
      pin.rotation.z = Math.PI / 2;
      pin.position.set(0, 0.004, 0.015 - i * 0.048);
      group.add(pin);
    }
    group.add(barrel, choke, magTube, tubeCap, clamp, heatShield, topRail);

    // Koruyucu kulaklı Ghost-ring arka & kırmızı fiber ön nişangâh (sightY = 0.068 → tam merkez)
    const rearBase = new THREE.Mesh(bevelBox(0.028, 0.010, 0.034, 0.002), this.mats.gunAlloy);
    rearBase.position.set(0, 0.053, 0.066);
    const rearRing = new THREE.Mesh(new THREE.TorusGeometry(0.0105, 0.0021, 8, 22), this.mats.gunSteel);
    rearRing.position.set(0, 0.068, 0.066);
    for (const sx of [-0.0145, 0.0145]) {
      const ear = new THREE.Mesh(bevelBox(0.0038, 0.022, 0.024, 0.0012), this.mats.gunAlloy);
      ear.position.set(sx, 0.066, 0.066);
      ear.rotation.z = sx < 0 ? 0.12 : -0.12;
      group.add(ear);
    }
    const frontPost = new THREE.Mesh(bevelBox(0.007, 0.020, 0.016, 0.0015), this.mats.gunBlack);
    frontPost.position.set(0, 0.056, -0.635);
    const frontBead = new THREE.Mesh(new THREE.SphereGeometry(0.0036, 10, 10), new THREE.MeshBasicMaterial({ color: 0xff4222 }));
    frontBead.position.set(0, 0.068, -0.635);
    group.add(rearBase, rearRing, frontPost, frontBead);

    // Kauçuk pedli dipçik & kabza
    const stock = new THREE.Mesh(bevelBox(0.044, 0.090, 0.24, 0.008), this.mats.gunPolymer);
    stock.position.set(0, -0.026, 0.21); stock.rotation.x = 0.18;
    const grip = new THREE.Mesh(bevelBox(0.035, 0.10, 0.050, 0.007), this.mats.rubber);
    grip.position.set(0, -0.048, 0.095); grip.rotation.x = 0.42;
    group.add(stock, grip);

    // Hareketli konturlu, tırtıklı ön kabza (pompa) — uç durdurucularla el kavrayışı netleşir
    const pump = new THREE.Group();
    const pumpRestZ = -0.32;
    pump.position.set(0, -0.006, pumpRestZ);
    const forend = new THREE.Mesh(new THREE.CylinderGeometry(0.0245, 0.0265, 0.21, 18), this.mats.gunPolymer);
    forend.rotation.x = Math.PI / 2;
    const stopF = new THREE.Mesh(new THREE.CylinderGeometry(0.0285, 0.025, 0.018, 16), this.mats.rubber);
    stopF.rotation.x = Math.PI / 2; stopF.position.z = -0.102;
    const stopB = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.029, 0.018, 16), this.mats.rubber);
    stopB.rotation.x = Math.PI / 2; stopB.position.z = 0.102;
    pump.add(forend, stopF, stopB);
    for (let i = 0; i < 9; i++) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.0258, 0.0022, 6, 18), this.mats.rubber);
      rib.position.z = -0.084 + i * 0.021;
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

    const rightHand = this.buildGlovedHand(1, 'pistolRight');
    rightHand.position.set(0.032, -0.056, 0.125);
    rightHand.rotation.set(0.04, -0.06, 0.05);
    const leftHand = this.buildGlovedHand(-1, 'forend');
    const leftRest = new THREE.Vector3(-0.008, -0.040, -0.312);
    const leftRestRot = new THREE.Euler(0.08, 0.12, -0.16);
    leftHand.position.copy(leftRest);
    leftHand.rotation.copy(leftRestRot);
    group.add(rightHand, leftHand);

    return {
      group,
      muzzleLocal: new THREE.Vector3(0, 0.034, -0.69),
      ejectLocal: new THREE.Vector3(0.042, 0.030, -0.025),
      basePos: new THREE.Vector3(0.185, -0.17, -0.31),
      adsPos: new THREE.Vector3(0, -0.068, -0.24), // sightY = 0.068 → tam (0,0) merkez!
      flashScale: 1.65,
      pump,
      pumpRestZ,
      shellMesh,
      leftHand,
      leftRest,
      leftRestRot,
      rightHand,
    };
  }

  // ---------- 3. Yenilenmiş Hafif Makineli (SMG) ----------
  private buildSmg(): RigHandle {
    const group = new THREE.Group();

    // Kompakt kademeli gövde (alt polimer + üst eloksallı alaşım)
    const lower = new THREE.Mesh(bevelBox(0.042, 0.056, 0.275, 0.006), this.mats.gunPolymer);
    lower.position.set(0, 0.012, -0.055);
    const upper = new THREE.Mesh(bevelBox(0.045, 0.032, 0.295, 0.005), this.mats.gunAlloy);
    upper.position.set(0, 0.048, -0.06);
    const ePort = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.018, 0.05), this.mats.rubber);
    ePort.position.set(0.022, 0.048, -0.04);
    // Kurma kolu (sol tarafta belirgin çıkıntı)
    const chHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.028, 10), this.mats.gunSteel);
    chHandle.rotation.z = Math.PI / 2; chHandle.position.set(-0.032, 0.050, -0.165);
    group.add(lower, upper, ePort, chHandle);

    // Üst Picatinny ray dişleri
    for (let i = 0; i < 9; i++) {
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.005, 0.010), this.mats.gunBlack);
      tooth.position.set(0, 0.066, 0.03 - i * 0.024);
      group.add(tooth);
    }

    // Delikli namlu ceketi + kısa susturucu
    const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.0185, 0.0195, 0.14, 14), this.mats.gunAlloy);
    shroud.rotation.x = Math.PI / 2; shroud.position.set(0, 0.032, -0.265);
    const supp = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.105, 16), this.mats.gunSteel);
    supp.rotation.x = Math.PI / 2; supp.position.set(0, 0.032, -0.375);
    group.add(shroud, supp);

    // Dikey kauçuk ön tutamak
    const vGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.015, 0.088, 12), this.mats.rubber);
    vGrip.position.set(0, -0.048, -0.175);
    group.add(vGrip);

    // Kabza & katlanır tel dipçik
    const grip = new THREE.Mesh(bevelBox(0.032, 0.105, 0.046, 0.006), this.mats.rubber);
    grip.position.set(0, -0.048, 0.052); grip.rotation.x = 0.25;
    for (const s of [-0.015, 0.015]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.18, 8), this.mats.gunSteel);
      rod.rotation.x = Math.PI / 2; rod.position.set(s, 0.032, 0.175);
      group.add(rod);
    }
    const butt = new THREE.Mesh(bevelBox(0.036, 0.075, 0.018, 0.004), this.mats.rubber);
    butt.position.set(0, 0.018, 0.26);
    group.add(grip, butt);

    // Kompakt açık refleks kırmızı nokta (sightY = 0.094 → tam ekran merkezi)
    const optBase = new THREE.Mesh(bevelBox(0.034, 0.014, 0.058, 0.002), this.mats.gunBlack);
    optBase.position.set(0, 0.072, -0.02);
    const optL = new THREE.Mesh(bevelBox(0.0045, 0.034, 0.042, 0.001), this.mats.gunAlloy); optL.position.set(-0.016, 0.094, -0.02);
    const optR = optL.clone(); optR.position.x = 0.016;
    const optT = new THREE.Mesh(bevelBox(0.036, 0.0045, 0.042, 0.001), this.mats.gunAlloy); optT.position.set(0, 0.111, -0.02);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.028, 0.028), new THREE.MeshBasicMaterial({ color: 0x3a8896, transparent: true, opacity: 0.16, side: THREE.DoubleSide }));
    glass.position.set(0, 0.094, -0.022);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0019, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff2820 }));
    dot.position.set(0, 0.094, -0.021);
    group.add(optBase, optL, optR, optT, glass, dot);

    // Hafif kavisli 30'luk çubuk şarjör
    const mag = new THREE.Group();
    const magRest = new THREE.Vector3(0, -0.098, -0.088);
    mag.position.copy(magRest); mag.rotation.x = 0.14;
    mag.add(new THREE.Mesh(bevelBox(0.022, 0.19, 0.034, 0.003), this.mats.gunBlack));
    group.add(mag);

    const rightHand = this.buildGlovedHand(1, 'pistolRight');
    rightHand.position.set(0.028, -0.056, 0.092);
    const leftHand = this.buildGlovedHand(-1, 'vgrip');
    const leftRest = new THREE.Vector3(-0.022, -0.055, -0.172);
    const leftRestRot = new THREE.Euler(0, 0, 0);
    leftHand.position.copy(leftRest);
    group.add(rightHand, leftHand);

    return {
      group,
      muzzleLocal: new THREE.Vector3(0, 0.032, -0.435),
      ejectLocal: new THREE.Vector3(0.032, 0.048, -0.04),
      basePos: new THREE.Vector3(0.18, -0.175, -0.33),
      adsPos: new THREE.Vector3(0, -0.094, -0.21), // sightY = 0.094 → tam (0,0) merkez!
      flashScale: 0.92,
      mag,
      magRest,
      leftHand,
      leftRest,
      leftRestRot,
      rightHand,
    };
  }

  // ---------- 4. Yenilenmiş Taktik Tüfek ----------
  private buildRifle(): RigHandle {
    const group = new THREE.Group();

    // Üst & alt alıcı (işlenmiş metal + eloksallı alaşım birleşimi)
    const lower = new THREE.Mesh(bevelBox(0.046, 0.056, 0.245, 0.006), this.mats.gunAlloy);
    lower.position.set(0, 0.008, -0.02);
    const upper = new THREE.Mesh(bevelBox(0.049, 0.036, 0.255, 0.005), this.mats.gunSteel);
    upper.position.set(0, 0.046, -0.025);
    const ePort = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.018, 0.062), this.mats.rubber);
    ePort.position.set(0.024, 0.046, -0.02);
    const brassDef = new THREE.Mesh(bevelBox(0.012, 0.014, 0.014, 0.002), this.mats.gunAlloy);
    brassDef.position.set(0.027, 0.044, 0.02);
    group.add(lower, upper, ePort, brassDef);

    // Daha uzun M-LOK / Picatinny el kundağı + ray dişleri + soğutma yarıkları
    const handguard = new THREE.Mesh(bevelBox(0.046, 0.050, 0.34, 0.007), this.mats.crateOlive);
    handguard.position.set(0, 0.036, -0.32);
    group.add(handguard);
    for (let i = 0; i < 16; i++) {
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.005, 0.011), this.mats.gunBlack);
      tooth.position.set(0, 0.066, 0.06 - i * 0.032);
      group.add(tooth);
    }
    for (let i = 0; i < 5; i++) {
      for (const s of [-1, 1]) {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.011, 0.036), this.mats.rubber);
        vent.position.set(s * 0.0235, 0.036, -0.20 - i * 0.058);
        group.add(vent);
      }
    }

    // Serbest salınımlı namlu + 3 dişli alev gizleyen
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.28, 14), this.mats.gunSteel);
    barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.038, -0.54);
    const brake = new THREE.Mesh(new THREE.CylinderGeometry(0.0155, 0.0145, 0.062, 12), this.mats.gunBlack);
    brake.rotation.x = Math.PI / 2; brake.position.set(0, 0.038, -0.68);
    group.add(barrel, brake);

    // Açılı polimer ön tutamak
    const angledGrip = new THREE.Mesh(bevelBox(0.028, 0.030, 0.095, 0.005), this.mats.rubber);
    angledGrip.position.set(0, -0.001, -0.31); angledGrip.rotation.x = -0.32;
    group.add(angledGrip);

    // Taktik dipçik & kabza
    const bufferTube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.16, 12), this.mats.gunAlloy);
    bufferTube.rotation.x = Math.PI / 2; bufferTube.position.set(0, 0.036, 0.18);
    const stock = new THREE.Mesh(bevelBox(0.044, 0.105, 0.125, 0.007), this.mats.gunPolymer);
    stock.position.set(0, 0.008, 0.245);
    const grip = new THREE.Mesh(bevelBox(0.032, 0.105, 0.048, 0.006), this.mats.rubber);
    grip.position.set(0, -0.052, 0.068); grip.rotation.x = 0.28;
    group.add(bufferTube, stock, grip);

    // İnce çerçeveli, yuvarlatılmış kapüşonlu Holografik Optik (sightY = 0.106 → tam ekran merkezi)
    const holoBase = new THREE.Mesh(bevelBox(0.036, 0.011, 0.086, 0.0025), this.mats.gunAlloy);
    holoBase.position.set(0, 0.075, -0.042);

    // İnce yuvarlatılmış optik çerçeve (ExtrudeGeometry + iç pencere boşluğu)
    const ow = 0.0205, oh = 0.0185, cr = 0.0055, wall = 0.0027;
    const outer = new THREE.Shape();
    outer.moveTo(-ow, -oh);
    outer.lineTo(ow, -oh);
    outer.lineTo(ow, oh - cr);
    outer.absarc(ow - cr, oh - cr, cr, 0, Math.PI / 2, false);
    outer.lineTo(-ow + cr, oh);
    outer.absarc(-ow + cr, oh - cr, cr, Math.PI / 2, Math.PI, false);
    outer.closePath();

    const iw = ow - wall, ih = oh - wall, icr = Math.max(0.002, cr - wall * 0.7);
    const hole = new THREE.Path();
    hole.moveTo(-iw, -ih + 0.001);
    hole.lineTo(iw, -ih + 0.001);
    hole.lineTo(iw, ih - icr);
    hole.absarc(iw - icr, ih - icr, icr, 0, Math.PI / 2, false);
    hole.lineTo(-iw + icr, ih);
    hole.absarc(-iw + icr, ih - icr, icr, Math.PI / 2, Math.PI, false);
    hole.closePath();
    outer.holes.push(hole);

    const hoodGeo = new THREE.ExtrudeGeometry(outer, {
      depth: 0.046,
      bevelEnabled: true,
      bevelThickness: 0.0014,
      bevelSize: 0.0012,
      bevelSegments: 2,
      curveSegments: 8,
    });
    hoodGeo.center();
    const holoHood = new THREE.Mesh(hoodGeo, this.mats.gunAlloy);
    holoHood.position.set(0, 0.104, -0.042);

    // Ön pil yuvası + sol QD ray kilidi & bağlantı cıvataları + sağ/üst ayar taretleri
    const battBox = new THREE.Mesh(bevelBox(0.028, 0.012, 0.026, 0.003), this.mats.gunBlack);
    battBox.position.set(0, 0.085, -0.072);
    const qdClamp = new THREE.Mesh(bevelBox(0.007, 0.012, 0.048, 0.002), this.mats.gunSteel);
    qdClamp.position.set(-0.020, 0.074, -0.040);
    const qdLever = new THREE.Mesh(bevelBox(0.005, 0.006, 0.024, 0.0015), this.mats.gunSteel);
    qdLever.position.set(-0.024, 0.074, -0.024);
    qdLever.rotation.y = 0.18;
    const bolt1 = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.006, 6), this.mats.gunSteel);
    bolt1.rotation.z = Math.PI / 2; bolt1.position.set(-0.022, 0.074, -0.056);
    const bolt2 = bolt1.clone(); bolt2.position.z = -0.024;
    const windTurret = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.006, 10), this.mats.gunSteel);
    windTurret.rotation.z = Math.PI / 2; windTurret.position.set(0.021, 0.092, -0.042);
    const elevTurret = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0038, 0.005, 10), this.mats.gunSteel);
    elevTurret.position.set(0.013, 0.082, -0.058);

    const hGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.035, 0.031), new THREE.MeshBasicMaterial({ color: 0x35887a, transparent: true, opacity: 0.12, side: THREE.DoubleSide }));
    hGlass.position.set(0, 0.106, -0.043);
    const reticleRing = new THREE.Mesh(new THREE.TorusGeometry(0.0056, 0.00075, 6, 24), new THREE.MeshBasicMaterial({ color: 0x4cff96 }));
    reticleRing.position.set(0, 0.106, -0.042);
    const reticleDot = new THREE.Mesh(new THREE.SphereGeometry(0.0013, 8, 8), new THREE.MeshBasicMaterial({ color: 0x4cff96 }));
    reticleDot.position.set(0, 0.106, -0.042);
    group.add(holoBase, holoHood, battBox, qdClamp, qdLever, bolt1, bolt2, windTurret, elevTurret, hGlass, reticleRing, reticleDot);

    // Kavisli kaburgalı STANAG şarjör
    const mag = new THREE.Group();
    const magRest = new THREE.Vector3(0, -0.080, -0.092);
    mag.position.copy(magRest); mag.rotation.x = 0.16;
    const mTop = new THREE.Mesh(bevelBox(0.026, 0.112, 0.056, 0.003), this.mats.gunSteel);
    const mBot = new THREE.Mesh(bevelBox(0.026, 0.082, 0.054, 0.003), this.mats.gunSteel);
    mBot.position.set(0, -0.082, -0.015); mBot.rotation.x = 0.25;
    mag.add(mTop, mBot);
    group.add(mag);

    const rightHand = this.buildGlovedHand(1, 'pistolRight');
    rightHand.position.set(0.030, -0.058, 0.105);
    const leftHand = this.buildGlovedHand(-1, 'forend');
    const leftRest = new THREE.Vector3(-0.012, -0.036, -0.31);
    const leftRestRot = new THREE.Euler(0, 0, 0);
    leftHand.position.copy(leftRest);
    group.add(rightHand, leftHand);

    return {
      group,
      muzzleLocal: new THREE.Vector3(0, 0.038, -0.72),
      ejectLocal: new THREE.Vector3(0.034, 0.046, -0.02),
      basePos: new THREE.Vector3(0.185, -0.18, -0.30),
      adsPos: new THREE.Vector3(0, -0.106, -0.19), // sightY = 0.106 → tam (0,0) merkez!
      flashScale: 1.25,
      mag,
      magRest,
      leftHand,
      leftRest,
      leftRestRot,
      rightHand,
    };
  }

  /** GLB zaten önbellekteyse yedek prosedürel geometrileri oluşturmadan hafif yer tutucu döndürür. */
  private buildGlbPlaceholder(id: WeaponId): RigHandle {
    const group = new THREE.Group();
    const dummyL = new THREE.Object3D();
    const dummyR = new THREE.Object3D();
    const spec = GLB_RIG_SPECS[id];
    return {
      group,
      muzzleLocal: spec.muzzleLocal.clone(),
      ejectLocal: spec.ejectLocal.clone(),
      basePos: spec.basePos.clone(),
      adsPos: spec.adsPos.clone(),
      flashScale: spec.flashScale,
      leftHand: dummyL,
      leftRest: new THREE.Vector3(),
      leftRestRot: new THREE.Euler(),
      rightHand: dummyR,
      isGlb: true,
      weaponScale: 1.12,
    };
  }

  /** Önbellekteki 4 V2 silah GLB'sini güvenli biçimde ilgili rig'lere bağlar. */
  attachWeaponGlbs(): number {
    let attached = 0;
    for (const id of WEAPON_ORDER) {
      if (this.glbActive.has(id)) continue;
      const r = this.rigs.get(id);
      if (!r) continue;
      const glb = cloneWeaponGlb(id, this.mats);
      if (!glb || !glb.leftHand || !glb.rightHand) continue;

      // Yedek prosedürel çocukların geometrilerini ve paylaşılmayan materyallerini temizle
      for (const ch of [...r.group.children]) {
        if (ch === this.flashGroup || ch === this.flashLight) continue;
        ch.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          if (m.geometry && m.geometry !== this.shellGeo && m.geometry !== this.brassGeo) m.geometry.dispose();
          const ml = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of ml) {
            if (mat && !this.sharedMats.has(mat) && mat !== this.shellMat && mat !== this.flashMat) mat.dispose();
          }
        });
        r.group.remove(ch);
      }

      const spec = GLB_RIG_SPECS[id];
      r.basePos.copy(spec.basePos);
      r.adsPos.copy(spec.adsPos);
      r.muzzleLocal.copy(spec.muzzleLocal);
      r.ejectLocal.copy(spec.ejectLocal);
      r.flashScale = spec.flashScale;

      r.group.add(glb.root);
      this.glbSkeletons.push(...glb.skeletons);
      r.slide = glb.slide ?? undefined;
      r.slideRestZ = glb.slide ? glb.slide.position.z : undefined;
      r.mag = glb.mag ?? undefined;
      r.magRest = glb.mag ? glb.mag.position.clone() : undefined;
      r.pump = glb.pump ?? undefined;
      r.pumpRestZ = glb.pump ? glb.pump.position.z : undefined;

      if (id === 'shotgun') {
        if (glb.shellMesh) {
          r.shellMesh = glb.shellMesh;
        } else {
          const shellMesh = new THREE.Mesh(this.shellGeo, this.shellMat);
          shellMesh.rotation.x = Math.PI / 2;
          shellMesh.position.set(0, -0.06, -0.04);
          const brassCap = new THREE.Mesh(new THREE.CylinderGeometry(0.0088, 0.0088, 0.015, 10), this.mats.brass);
          brassCap.position.y = -0.024;
          shellMesh.add(brassCap);
          shellMesh.visible = false;
          r.group.add(shellMesh);
          r.shellMesh = shellMesh;
        }
        r.shellMesh.visible = false;
      } else {
        r.shellMesh = undefined;
      }

      r.leftHand = glb.leftHand;
      r.leftRest = glb.leftHand.position.clone();
      r.leftRestRot = glb.leftHand.rotation.clone();
      r.rightHand = glb.rightHand;
      r.isGlb = true;
      r.weaponScale = glb.weaponScale;

      if (id === 'shotgun') {
        this.shotgunLeftPos.copy(r.leftRest);
        this.shotgunLeftInit = true;
      }
      this.glbActive.add(id);
      attached++;
    }
    return attached;
  }

  /** Geriye dönük uyumluluk: mevcut çağıranlar için tüm GLB'leri bağlar. */
  attachShotgunGlb(): boolean {
    this.attachWeaponGlbs();
    return this.glbActive.has('shotgun');
  }

  isUsingShotgunGlb(): boolean {
    return this.glbActive.has('shotgun');
  }

  isUsingWeaponGlb(id: WeaponId): boolean {
    return this.glbActive.has(id);
  }

  /** Ön shader derlemesi ve 64x64 GPU ısınma karesi için tüm silah + parlama + kovanları geçici görünür yapar. */
  setAllVisibleForPrecompile(allVisible: boolean): void {
    for (const [k, r] of this.rigs) {
      r.group.visible = allVisible ? true : k === this.activeId;
    }
    this.flashGroup.visible = allVisible;
    if (allVisible) {
      this.flashGroup.position.set(0, 0, -0.6);
      this.flashLight.intensity = 4.0;
      if (this.casingPool[0]) {
        this.casingPool[0].geometry = this.brassGeo;
        this.casingPool[0].material = this.mats.brass;
        this.casingPool[0].position.set(0, 1.5, -1.5);
        this.casingPool[0].visible = true;
      }
      if (this.casingPool[1]) {
        this.casingPool[1].geometry = this.shellGeo;
        this.casingPool[1].material = this.shellMat;
        this.casingPool[1].position.set(0.1, 1.5, -1.5);
        this.casingPool[1].visible = true;
      }
    } else {
      this.flashLight.intensity = 0;
      if (this.casingPool[0]) this.casingPool[0].visible = false;
      if (this.casingPool[1]) this.casingPool[1].visible = false;
    }
  }

  setEffectScale(scale: number): void {
    this.effectScale = Math.max(0.2, Math.min(1, scale));
  }

  getWarmupTextures(): THREE.Texture[] {
    const out: THREE.Texture[] = [this.flashTex];
    for (const r of this.rigs.values()) {
      r.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          const s = mat as THREE.MeshStandardMaterial;
          if (s?.map) out.push(s.map);
          if (s?.normalMap) out.push(s.normalMap);
          if (s?.roughnessMap) out.push(s.roughnessMap);
        }
      });
    }
    return out;
  }

  dispose(): void {
    this.clearCasings();
    for (const m of this.casingPool) this.worldScene.remove(m);
    this.casingPool = [];
    this.brassGeo.dispose();
    this.shellGeo.dispose();
    this.shellMat.dispose();
    this.flashTex.dispose();
    this.flashMat.dispose();
    this.flashGroup.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry) m.geometry.dispose();
    });
    disposeWeaponGlbInstances(this.glbSkeletons);
    this.glbSkeletons = [];
    // Prosedürel silahların (GLB kullanmayanlar) kendi geometrilerini ve paylaşılmayan materyallerini temizle
    for (const [id, r] of this.rigs) {
      if (this.glbActive.has(id)) {
        // Sadece pompalı için sonradan eklediğimiz yedek shellMesh'i temizle
        if (id === 'shotgun' && r.shellMesh && r.shellMesh.parent === r.group) {
          r.shellMesh.traverse((o) => {
            const m = o as THREE.Mesh;
            if (m.isMesh && m.geometry && m.geometry !== this.shellGeo && m.geometry !== this.brassGeo) {
              m.geometry.dispose();
            }
          });
        }
        continue;
      }
      r.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if (m.geometry) m.geometry.dispose();
        const ml = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of ml) {
          if (mat && !this.sharedMats.has(mat) && mat !== this.shellMat && mat !== this.flashMat) mat.dispose();
        }
      });
    }
  }

  setActive(id: WeaponId): void {
    if (id === this.activeId) return;
    this.activeId = id;
    for (const [k, r] of this.rigs) r.group.visible = k === id;
    this.flashT = 0;
    this.flashGroup.visible = false;
    this.flashLight.intensity = 0;
    this.slideKick = 0;
    this.pumpAnim = 0;
  }

  onShot(id: WeaponId, cam: THREE.PerspectiveCamera): void {
    const r = this.rigs.get(id)!;
    this.slideKick = id === 'pistol' ? 0.048 : 0.0;
    this.flashT = id === 'shotgun' ? 0.065 : 0.042;
    this.flashGroup.position.copy(r.muzzleLocal);
    r.group.add(this.flashGroup);
    r.group.updateWorldMatrix(true, false);
    this.lightsGroup.updateWorldMatrix(true, false);
    const flashPos = r.muzzleLocal.clone().add(new THREE.Vector3(0, 0.02, -0.12));
    r.group.localToWorld(flashPos);
    this.lightsGroup.worldToLocal(flashPos);
    this.flashLight.position.copy(flashPos);
    this.flashGroup.visible = true;
    this.flashGroup.rotation.z = Math.random() * Math.PI * 2;
    this.flashGroup.scale.setScalar(r.flashScale * (0.85 + Math.random() * 0.35));
    this.flashLight.intensity = id === 'shotgun' ? 8.5 : id === 'rifle' ? 6.5 : 5.0;

    this.spawnCasing(r, id === 'shotgun', cam);
  }

  triggerPump(): void {
    this.pumpAnim = 1.0;
  }

  private spawnCasing(r: RigHandle, isShell: boolean, cam: THREE.PerspectiveCamera): void {
    if (this.effectScale < 0.4 && Math.random() > 0.5) return;
    if (this.casingPool.length === 0) return;
    const mesh = this.casingPool[this.casingCursor++ % this.casingPool.length];
    mesh.geometry = isShell ? this.shellGeo : this.brassGeo;
    mesh.material = isShell ? this.shellMat : this.mats.brass;
    const wp = r.ejectLocal.clone();
    r.group.localToWorld(wp);
    mesh.position.copy(wp);
    mesh.rotation.set(0, 0, 0);
    mesh.visible = true;
    const quat = cam.getWorldQuaternion(new THREE.Quaternion());
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quat);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);
    const vel = right.multiplyScalar(1.7 + Math.random() * 0.85)
      .addScaledVector(up, 1.2 + Math.random() * 0.5)
      .addScaledVector(back, 0.25 + Math.random() * 0.4);
    const rotVel = new THREE.Vector3(16 + Math.random() * 14, 12 + Math.random() * 12, 14);
    const existingIdx = this.casings.findIndex((c) => c.mesh === mesh);
    if (existingIdx >= 0) this.casings.splice(existingIdx, 1);
    this.casings.push({ mesh, vel, rotVel, life: 4.0 * this.effectScale + 0.8, bounced: false });
  }

  clearCasings(): void {
    for (const c of this.casings) c.mesh.visible = false;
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
      recoilKick: number;
      recoilPitch: number;
      recoilRoll: number;
      time: number;
      swayScale?: number;
      onCasingBounce?: (pos: { x: number; y: number; z: number }) => void;
    },
  ): void {
    if (weapon.spec.id !== this.activeId) this.setActive(weapon.spec.id);
    const r = this.rigs.get(this.activeId)!;

    this.slideKick = Math.max(0, this.slideKick - dt * 0.44);
    if (this.pumpAnim > 0) this.pumpAnim = Math.max(0, this.pumpAnim - dt * 2.8);

    if (this.flashT > 0) {
      this.flashT -= dt;
      this.flashLight.intensity = Math.max(0, (this.flashT / 0.055) * 6.5);
      if (this.flashT <= 0) {
        this.flashGroup.visible = false;
        this.flashLight.intensity = 0;
      }
    }

    const wantAds = opts.ads && !weapon.reloading && opts.switchOffset < 0.1;
    this.adsAlpha += ((wantAds ? 1 : 0) - this.adsAlpha) * (1 - Math.exp(-15 * dt));
    const wantSprint = opts.sprinting && !wantAds && !weapon.reloading && opts.speedNorm > 0.3 && opts.switchOffset < 0.1;
    this.sprintAlpha += ((wantSprint ? 1 : 0) - this.sprintAlpha) * (1 - Math.exp(-10 * dt));

    const px = THREE.MathUtils.lerp(r.basePos.x, r.adsPos.x, this.adsAlpha);
    const py = THREE.MathUtils.lerp(r.basePos.y, r.adsPos.y, this.adsAlpha);
    const pz = THREE.MathUtils.lerp(r.basePos.z, r.adsPos.z, this.adsAlpha);

    // ADS'te nişangâhın ekran merkezinden kaymaması için sallanma/gecikme yumuşatılır
    const swayMult = opts.swayScale ?? 1;
    const hipWeight = (1 - this.adsAlpha * 0.92) * swayMult;
    const bobX = Math.cos(opts.bobPhase) * 0.009 * opts.speedNorm * hipWeight;
    const bobY = Math.abs(Math.sin(opts.bobPhase)) * 0.010 * opts.speedNorm * hipWeight;
    const idleX = Math.sin(opts.time * 1.1) * 0.0016 * hipWeight;
    const idleY = Math.cos(opts.time * 1.7) * 0.002 * hipWeight;

    const sw = opts.switchOffset;
    let ox = px + bobX + idleX + opts.lookLag.x * 0.28 * hipWeight + this.sprintAlpha * -0.05;
    let oy = py - bobY + idleY + opts.lookLag.y * 0.22 * hipWeight + this.sprintAlpha * -0.055 - sw * 0.32;
    let oz = pz + opts.recoilKick + this.sprintAlpha * 0.02 + sw * 0.1;
    let rx = opts.recoilPitch + this.sprintAlpha * -0.45 + opts.lookLag.y * 0.55 * hipWeight - sw * 0.55;
    let ry = this.sprintAlpha * 0.52 + opts.lookLag.x * 0.72 * hipWeight;
    let rz = opts.recoilRoll + this.sprintAlpha * -0.2 + opts.lookLag.x * 0.28 * hipWeight;

    if (r.mag && r.magRest) r.mag.position.copy(r.magRest);
    if (r.shellMesh) r.shellMesh.visible = false;
    const targetLeftPos = r.leftRest.clone();
    const targetLeftRot = r.leftRestRot.clone();

    const wScale = r.weaponScale ?? 1;
    if (r.pump && r.pumpRestZ !== undefined) {
      const pull = Math.sin(this.pumpAnim * Math.PI) * 0.095;
      r.pump.position.z = r.pumpRestZ + pull / (r.isGlb ? wScale : 1);
      targetLeftPos.z = r.leftRest.z + pull;
      targetLeftPos.y = r.leftRest.y - pull * 0.03;
      if (!r.isGlb) {
        targetLeftRot.x = r.leftRestRot.x - pull * 0.65;
      }
    }

    if (r.slide) {
      const slideLock = weapon.slideLocked ? 0.044 : 0;
      const baseSlideZ = r.slideRestZ ?? -0.042;
      r.slide.position.z = baseSlideZ + Math.max(this.slideKick, slideLock) / (r.isGlb ? wScale : 1);
    }

    // Görünür şarjör / fişek değiştirme animasyonu (el gerçekten şarjörü çıkarıp takar)
    if (weapon.reloading) {
      if (weapon.spec.reloadMode === 'mag' && r.mag && r.magRest) {
        const t = weapon.reloadTime;
        const dur = weapon.spec.reloadDuration;
        const outT = weapon.spec.magOutAt;
        const inT = weapon.spec.magInAt;
        const magDrop = r.isGlb ? 0.22 / wScale : 0.24;
        if (r.isGlb) {
          if (t < outT) {
            const p = smooth(t / outT);
            rx += p * -0.18; ry += p * 0.34; rz += p * -0.32; oy += p * 0.02;
            targetLeftPos.set(r.leftRest.x, r.leftRest.y - 0.03 * p, r.leftRest.z + 0.01 * p);
          } else if (t < (outT + inT) * 0.5) {
            const p = smooth((t - outT) / Math.max(0.01, (inT - outT) * 0.5));
            rx += -0.18; ry += 0.34; rz += -0.32; oy += 0.02;
            r.mag.position.y = r.magRest.y - p * magDrop;
            targetLeftPos.set(r.leftRest.x, r.leftRest.y - 0.03 - p * 0.14, r.leftRest.z + 0.01 + p * 0.02);
          } else if (t < inT) {
            const p = smooth((t - (outT + inT) * 0.5) / Math.max(0.01, (inT - outT) * 0.5));
            rx += -0.18; ry += 0.34; rz += -0.32; oy += 0.02 + (p > 0.88 ? 0.012 : 0);
            r.mag.position.y = r.magRest.y - magDrop + p * magDrop;
            targetLeftPos.set(r.leftRest.x, r.leftRest.y - 0.17 + p * 0.14, r.leftRest.z + 0.03 - p * 0.01);
          } else {
            const p = smooth((t - inT) / Math.max(0.01, dur - inT));
            rx += -0.18 * (1 - p); ry += 0.34 * (1 - p); rz += -0.32 * (1 - p); oy += 0.02 * (1 - p);
            if (r.slide && p < 0.55) {
              const baseSlideZ = r.slideRestZ ?? -0.042;
              r.slide.position.z = baseSlideZ + Math.sin((p / 0.55) * Math.PI) * 0.046 / wScale;
            }
            targetLeftPos.set(
              r.leftRest.x,
              r.leftRest.y - 0.03 * (1 - p),
              r.leftRest.z + 0.02 * (1 - p),
            );
          }
        } else {
          if (t < outT) {
            const p = smooth(t / outT);
            rx += p * -0.18; ry += p * 0.34; rz += p * -0.32; oy += p * 0.02;
            targetLeftPos.set(
              THREE.MathUtils.lerp(r.leftRest.x, r.magRest.x - 0.016, p),
              THREE.MathUtils.lerp(r.leftRest.y, r.magRest.y - 0.045, p),
              THREE.MathUtils.lerp(r.leftRest.z, r.magRest.z + 0.012, p),
            );
          } else if (t < (outT + inT) * 0.5) {
            const p = smooth((t - outT) / Math.max(0.01, (inT - outT) * 0.5));
            rx += -0.18; ry += 0.34; rz += -0.32; oy += 0.02;
            r.mag.position.y = r.magRest.y - p * magDrop;
            targetLeftPos.set(r.magRest.x - 0.016, r.magRest.y - 0.045 - p * 0.24, r.magRest.z + 0.02);
          } else if (t < inT) {
            const p = smooth((t - (outT + inT) * 0.5) / Math.max(0.01, (inT - outT) * 0.5));
            rx += -0.18; ry += 0.34; rz += -0.32; oy += 0.02 + (p > 0.88 ? 0.012 : 0);
            r.mag.position.y = r.magRest.y - magDrop + p * magDrop;
            targetLeftPos.set(r.magRest.x - 0.016, r.magRest.y - 0.285 + p * 0.24, r.magRest.z + 0.02);
          } else {
            const p = smooth((t - inT) / Math.max(0.01, dur - inT));
            rx += -0.18 * (1 - p); ry += 0.34 * (1 - p); rz += -0.32 * (1 - p); oy += 0.02 * (1 - p);
            if (r.slide && p < 0.55) {
              r.slide.position.z = -0.042 + Math.sin((p / 0.55) * Math.PI) * 0.046;
            }
            targetLeftPos.set(
              THREE.MathUtils.lerp(r.magRest.x - 0.016, r.leftRest.x, p),
              THREE.MathUtils.lerp(r.magRest.y, r.leftRest.y, p),
              THREE.MathUtils.lerp(r.magRest.z + 0.02, r.leftRest.z, p),
            );
          }
        }
      } else if (weapon.spec.reloadMode === 'shell' && r.shellMesh) {
        const ph = weapon.shellPhase;
        const shellTarget = r.isGlb
          ? new THREE.Vector3(r.leftRest.x + 0.02, r.leftRest.y - 0.09, r.leftRest.z + 0.20)
          : new THREE.Vector3(-0.024, -0.125, -0.035);
        const shellEndTarget = r.isGlb
          ? new THREE.Vector3(r.leftRest.x + 0.02, r.leftRest.y - 0.07, r.leftRest.z + 0.20)
          : new THREE.Vector3(-0.024, -0.105, -0.035);
        if (ph === 'start') {
          const p = smooth(weapon.shellTimer / weapon.spec.shellStart);
          rz += p * 0.34; rx += p * 0.12; oy += p * 0.025;
          targetLeftPos.lerpVectors(r.leftRest, shellTarget, p);
          if (!r.isGlb) {
            targetLeftRot.set(r.leftRestRot.x + p * 0.25, r.leftRestRot.y + p * 0.2, r.leftRestRot.z - p * 0.35);
          }
        } else if (ph === 'insert') {
          const p = smooth(weapon.shellTimer / weapon.spec.shellStep);
          rz += 0.34; rx += 0.12; oy += 0.025 + (p > 0.85 ? 0.01 : 0);
          r.shellMesh.visible = true;
          const up = Math.sin(p * Math.PI);
          r.shellMesh.position.set(-0.01 * (1 - p), -0.105 + p * 0.095, -0.035);
          targetLeftPos.set(shellTarget.x, shellTarget.y + up * 0.095, shellTarget.z);
          if (!r.isGlb) {
            targetLeftRot.set(r.leftRestRot.x + 0.25, r.leftRestRot.y + 0.2, r.leftRestRot.z - 0.35);
          }
        } else if (ph === 'end') {
          const p = smooth(weapon.shellTimer / weapon.spec.shellEnd);
          rz += 0.34 * (1 - p); rx += 0.12 * (1 - p); oy += 0.025 * (1 - p);
          targetLeftPos.lerpVectors(shellEndTarget, r.leftRest, p);
          if (!r.isGlb) {
            targetLeftRot.set(
              r.leftRestRot.x + 0.25 * (1 - p),
              r.leftRestRot.y + 0.2 * (1 - p),
              r.leftRestRot.z - 0.35 * (1 - p),
            );
          }
        }
      }
    }

    // Pompalıda doldurma ateşle kesilirse sol el ışınlanmadan ön kabzaya yumuşak döner
    if (this.activeId === 'shotgun') {
      if (!this.shotgunLeftInit) {
        this.shotgunLeftPos.copy(targetLeftPos);
        this.shotgunLeftInit = true;
      }
      if (this.pumpAnim > 0.001) {
        // Pompalama sırasında el ön kabzaya birebir kilitli kalır (kayma olmaz!)
        this.shotgunLeftPos.copy(targetLeftPos);
      } else {
        const k = 1 - Math.exp(-22 * dt);
        this.shotgunLeftPos.lerp(targetLeftPos, k);
      }
      r.leftHand.position.copy(this.shotgunLeftPos);
      r.leftHand.rotation.copy(targetLeftRot);
    } else {
      r.leftHand.position.copy(targetLeftPos);
      r.leftHand.rotation.copy(targetLeftRot);
    }

    r.group.position.set(ox, oy, oz);
    r.group.rotation.set(rx, ry, rz);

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
        c.mesh.visible = false;
        this.casings.splice(i, 1);
      }
    }
  }
}

function smooth(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
}

const GLB_RIG_SPECS: Record<WeaponId, {
  basePos: THREE.Vector3;
  adsPos: THREE.Vector3;
  muzzleLocal: THREE.Vector3;
  ejectLocal: THREE.Vector3;
  flashScale: number;
}> = {
  pistol: {
    basePos: new THREE.Vector3(0.098, -0.104, -0.232),
    adsPos: new THREE.Vector3(0, -0.049, -0.185),
    muzzleLocal: new THREE.Vector3(0, 0.025, -0.195),
    ejectLocal: new THREE.Vector3(0.022, 0.025, -0.063),
    flashScale: 0.88,
  },
  shotgun: {
    basePos: new THREE.Vector3(0.110, -0.108, -0.260),
    adsPos: new THREE.Vector3(0, -0.052, -0.210),
    muzzleLocal: new THREE.Vector3(0, 0.027, -0.810),
    ejectLocal: new THREE.Vector3(0.028, 0.020, -0.081),
    flashScale: 1.65,
  },
  smg: {
    basePos: new THREE.Vector3(0.106, -0.106, -0.240),
    adsPos: new THREE.Vector3(0, -0.087, -0.185),
    muzzleLocal: new THREE.Vector3(0, 0.016, -0.465),
    ejectLocal: new THREE.Vector3(0.028, 0.014, -0.090),
    flashScale: 0.92,
  },
  rifle: {
    basePos: new THREE.Vector3(0.112, -0.108, -0.252),
    adsPos: new THREE.Vector3(0, -0.088, -0.185),
    muzzleLocal: new THREE.Vector3(0, 0.018, -0.705),
    ejectLocal: new THREE.Vector3(0.026, 0.018, -0.076),
    flashScale: 1.25,
  },
};
