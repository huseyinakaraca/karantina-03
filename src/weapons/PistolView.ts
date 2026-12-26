import * as THREE from 'three';
import type { Materials } from '../assets/Materials';
import { muzzleFlashTexture } from '../assets/ProceduralTextures';
import type { Pistol } from '../weapons/Pistol';

interface Casing {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  bounced: boolean;
}

/**
 * Özgün, ayrıntılı 1. şahıs tabanca ve eldivenli eller.
 * Geri tepme, sürgü hareketi, boş kilit, ağız parlaması, kovan ve görünür şarjör değişimi içerir.
 */
export class PistolView {
  readonly root = new THREE.Group();
  private gun = new THREE.Group();
  private slide = new THREE.Group();
  private mag = new THREE.Group();
  private leftHand = new THREE.Group();
  private rightHand = new THREE.Group();
  private trigger: THREE.Mesh;
  private flashGroup = new THREE.Group();
  private flashLight: THREE.PointLight;
  private flashT = 0;

  private recoilPos = 0;
  private recoilVel = 0;
  private recoilPitch = 0;
  private recoilPitchVel = 0;
  private slideKick = 0;
  private adsAlpha = 0;
  private sprintAlpha = 0;
  private basePos = new THREE.Vector3(0.19, -0.17, -0.35);
  private adsPos = new THREE.Vector3(0, -0.118, -0.29);

  private casings: Casing[] = [];
  private casingGeo = new THREE.CylinderGeometry(0.0046, 0.0046, 0.019, 8);
  private muzzleLocal = new THREE.Vector3(0, 0.045, -0.175);
  private ejectLocal = new THREE.Vector3(0.02, 0.05, -0.02);

  constructor(private mats: Materials, private worldScene: THREE.Scene) {
    this.root.add(this.gun);
    this.gun.position.copy(this.basePos);

    // ----- Tabanca Gövdesi (Polimer) -----
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.036, 0.215), mats.polymer);
    frame.position.set(0, 0.006, -0.052);
    frame.castShadow = false;
    this.gun.add(frame);

    // Taktik ray + alt fener modülü
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.012, 0.075), mats.gunBlack);
    rail.position.set(0, -0.012, -0.11);
    this.gun.add(rail);
    const tacLight = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.052, 12), mats.gunSteel);
    tacLight.rotation.x = Math.PI / 2;
    tacLight.position.set(0, -0.022, -0.118);
    this.gun.add(tacLight);
    const lensMat = new THREE.MeshStandardMaterial({ color: 0xffe8c0, emissive: 0xffe0a0, emissiveIntensity: 1.4, roughness: 0.1 });
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.009, 12), lensMat);
    lens.position.set(0, -0.022, -0.145);
    lens.rotation.y = Math.PI;
    this.gun.add(lens);

    // Kabza (eğimli)
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.115, 0.052), mats.polymer);
    grip.position.set(0, -0.058, 0.032);
    grip.rotation.x = 0.26;
    this.gun.add(grip);
    // Kuyruk çıkıntısı (beavertail)
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.016, 0.036), mats.polymer);
    tail.position.set(0, 0.012, 0.048);
    this.gun.add(tail);

    // Tetik korkuluğu ve tetik
    const tgBottom = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.006, 0.055), mats.polymer);
    tgBottom.position.set(0, -0.036, -0.028);
    this.gun.add(tgBottom);
    const tgFront = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.032, 0.007), mats.polymer);
    tgFront.position.set(0, -0.02, -0.054);
    this.gun.add(tgFront);
    this.trigger = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.022, 0.008), mats.gunSteel);
    this.trigger.position.set(0, -0.02, -0.024);
    this.trigger.rotation.x = 0.25;
    this.gun.add(this.trigger);

    // Namlu (sabit)
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.185, 14), mats.gunSteel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.042, -0.075);
    this.gun.add(barrel);
    const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0048, 0.012, 10), mats.rubber);
    bore.rotation.x = Math.PI / 2;
    bore.position.set(0, 0.042, -0.165);
    this.gun.add(bore);

    // ----- Hareketli Sürgü (Slide) -----
    this.slide.position.set(0, 0.042, -0.042);
    this.gun.add(this.slide);
    const slideMain = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.036, 0.205), mats.gunSteel);
    this.slide.add(slideMain);
    const slideTop = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.008, 0.202), mats.gunBlack);
    slideTop.position.set(0, 0.02, 0);
    this.slide.add(slideTop);
    // Kovan atım boşluğu
    const port = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.018, 0.042), mats.gunBlack);
    port.position.set(0.011, 0.01, -0.01);
    this.slide.add(port);
    // Sürgü olukları (serrations)
    for (let i = 0; i < 6; i++) {
      for (const s of [-1, 1]) {
        const g = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.026, 0.004), mats.gunBlack);
        g.position.set(s * 0.0175, 0, 0.048 + i * 0.008);
        this.slide.add(g);
      }
    }
    // Nişangâhlar (Tritium yeşil noktalar)
    const tritium = new THREE.MeshBasicMaterial({ color: 0x6dffb0 });
    const rearL = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.011, 0.012), mats.gunBlack);
    rearL.position.set(-0.009, 0.028, 0.09);
    const rearR = rearL.clone();
    rearR.position.x = 0.009;
    this.slide.add(rearL, rearR);
    const dotL = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 6, 6), tritium);
    dotL.position.set(-0.009, 0.029, 0.0965);
    const dotR = dotL.clone();
    dotR.position.x = 0.009;
    const frontPost = new THREE.Mesh(new THREE.BoxGeometry(0.0055, 0.013, 0.011), mats.gunBlack);
    frontPost.position.set(0, 0.028, -0.094);
    const frontDot = new THREE.Mesh(new THREE.SphereGeometry(0.0024, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffd25a }));
    frontDot.position.set(0, 0.03, -0.088);
    this.slide.add(dotL, dotR, frontPost, frontDot);

    // ----- Çıkarılabilir Şarjör -----
    this.mag.position.set(0, -0.068, 0.032);
    this.mag.rotation.x = 0.26;
    this.gun.add(this.mag);
    const magBody = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.115, 0.036), mats.gunBlack);
    this.mag.add(magBody);
    const magBase = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.012, 0.046), mats.polymer);
    magBase.position.set(0, -0.06, -0.002);
    this.mag.add(magBase);
    const topRound = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0048, 0.026, 8), mats.brass);
    topRound.rotation.x = Math.PI / 2;
    topRound.position.set(0, 0.06, -0.002);
    this.mag.add(topRound);

    // ----- Sağ Eldivenli El (Kabzayı tutar) -----
    this.rightHand.position.set(0.026, -0.065, 0.075);
    this.gun.add(this.rightHand);
    this.buildHand(this.rightHand, 1);

    // ----- Sol Eldivenli El (Destek / Şarjör değişim animasyonu) -----
    this.leftHand.position.set(-0.045, -0.08, 0.045);
    this.gun.add(this.leftHand);
    this.buildHand(this.leftHand, -1);

    // ----- Ağız Parlaması -----
    const flashTex = muzzleFlashTexture();
    const flashMat = new THREE.MeshBasicMaterial({
      map: flashTex, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide, opacity: 0.95,
    });
    const fp1 = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), flashMat);
    const fp2 = fp1.clone(); fp2.rotation.z = Math.PI / 4;
    const fp3 = fp1.clone(); fp3.rotation.y = Math.PI / 2;
    this.flashGroup.add(fp1, fp2, fp3);
    this.flashGroup.position.copy(this.muzzleLocal);
    this.flashGroup.visible = false;
    this.gun.add(this.flashGroup);

    this.flashLight = new THREE.PointLight(0xffb858, 0, 7, 2);
    this.flashLight.position.copy(this.muzzleLocal).add(new THREE.Vector3(0, 0.02, -0.08));
    this.gun.add(this.flashLight);
  }

  private buildHand(group: THREE.Group, side: 1 | -1): void {
    // Avuç içi
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.062, 0.078), this.mats.glove);
    palm.position.set(0, 0, 0.01);
    group.add(palm);
    // Kemik koruması
    const knuckle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.016, 0.044), this.mats.gunBlack);
    knuckle.position.set(0, 0.026, -0.008);
    group.add(knuckle);
    // Parmaklar (kabza etrafına sarılmış)
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.016, 0.048), this.mats.glove);
      f.position.set(-side * 0.028, -0.012 + i * 0.016, -0.036);
      f.rotation.y = side * 0.25;
      group.add(f);
    }
    // Başparmak
    const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.017, 0.017, 0.052), this.mats.glove);
    thumb.position.set(-side * 0.018, 0.038, -0.032);
    thumb.rotation.set(-0.22, -side * 0.2, 0);
    group.add(thumb);
    // Bilek & petrol yeşili üniforma kolu
    const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.075, 10), this.mats.glove);
    wrist.rotation.x = Math.PI / 2 - 0.15;
    wrist.position.set(side * 0.014, -0.02, 0.08);
    group.add(wrist);
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.054, 0.26, 10), this.mats.sleeve);
    sleeve.rotation.x = Math.PI / 2 - 0.2;
    sleeve.position.set(side * 0.048, -0.055, 0.22);
    group.add(sleeve);
  }

  onShot(cam: THREE.PerspectiveCamera, onBounce?: (pos: { x: number; y: number; z: number }) => void): void {
    this.recoilVel += 1.45;
    this.recoilPitchVel += 4.2;
    this.slideKick = 0.048;
    this.flashT = 0.055;
    this.flashGroup.visible = true;
    this.flashGroup.rotation.z = Math.random() * Math.PI * 2;
    this.flashGroup.scale.setScalar(0.85 + Math.random() * 0.45);
    this.flashLight.intensity = 6.5;
    this.spawnCasing(cam, onBounce);
  }

  private spawnCasing(cam: THREE.PerspectiveCamera, onBounce?: (pos: { x: number; y: number; z: number }) => void): void {
    const mesh = new THREE.Mesh(this.casingGeo, this.mats.brass);
    const worldPos = this.ejectLocal.clone();
    this.gun.localToWorld(worldPos);
    mesh.position.copy(worldPos);
    const quat = cam.getWorldQuaternion(new THREE.Quaternion());
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quat);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);
    const vel = right.multiplyScalar(1.8 + Math.random() * 0.8)
      .addScaledVector(up, 1.3 + Math.random() * 0.5)
      .addScaledVector(back, 0.3 + Math.random() * 0.4);
    const rotVel = new THREE.Vector3(18 + Math.random() * 14, 12 + Math.random() * 12, 16);
    this.worldScene.add(mesh);
    this.casings.push({ mesh, vel, rotVel, life: 4.5, bounced: false });
    if (this.casings.length > 24) {
      const old = this.casings.shift()!;
      this.worldScene.remove(old.mesh);
    }
    void onBounce;
  }

  clearCasings(): void {
    for (const c of this.casings) this.worldScene.remove(c.mesh);
    this.casings = [];
  }

  update(
    dt: number,
    pistol: Pistol,
    opts: { ads: boolean; sprinting: boolean; speedNorm: number; bobPhase: number; lookLag: { x: number; y: number }; time: number; onCasingBounce?: (pos: { x: number; y: number; z: number }) => void },
  ): void {
    // Geri tepme yay sistemi
    const kPos = 220, dPos = 22;
    this.recoilVel += (-kPos * this.recoilPos - dPos * this.recoilVel) * dt;
    this.recoilPos = Math.max(-0.02, Math.min(0.09, this.recoilPos + this.recoilVel * dt));

    const kP = 180, dP = 18;
    this.recoilPitchVel += (-kP * this.recoilPitch - dP * this.recoilPitchVel) * dt;
    this.recoilPitch = Math.max(-0.05, Math.min(0.32, this.recoilPitch + this.recoilPitchVel * dt));

    this.trigger.rotation.x = 0.25 + (pistol.cooldown > 0.08 ? 0.35 : 0);

    // Sürgü hareketi ve boşta geride kilitlenme
    this.slideKick = Math.max(0, this.slideKick - dt * 0.42);
    let slideTarget = pistol.slideLocked ? 0.044 : 0;

    // Ağız parlaması sönümlemesi
    if (this.flashT > 0) {
      this.flashT -= dt;
      this.flashLight.intensity = Math.max(0, (this.flashT / 0.055) * 6.5);
      if (this.flashT <= 0) {
        this.flashGroup.visible = false;
        this.flashLight.intensity = 0;
      }
    }

    // ADS & Sprint geçişleri
    const wantAds = opts.ads && !pistol.reloading;
    this.adsAlpha += ((wantAds ? 1 : 0) - this.adsAlpha) * (1 - Math.exp(-14 * dt));
    const wantSprint = opts.sprinting && !wantAds && !pistol.reloading && opts.speedNorm > 0.3;
    this.sprintAlpha += ((wantSprint ? 1 : 0) - this.sprintAlpha) * (1 - Math.exp(-10 * dt));

    // Temel pozisyon + yürüme sallanması + bakış gecikmesi
    const px = THREE.MathUtils.lerp(this.basePos.x, this.adsPos.x, this.adsAlpha);
    const py = THREE.MathUtils.lerp(this.basePos.y, this.adsPos.y, this.adsAlpha);
    const pz = THREE.MathUtils.lerp(this.basePos.z, this.adsPos.z, this.adsAlpha);
    const bobScale = 1 - this.adsAlpha * 0.8;
    const bobX = Math.cos(opts.bobPhase) * 0.011 * opts.speedNorm * bobScale;
    const bobY = Math.abs(Math.sin(opts.bobPhase)) * 0.012 * opts.speedNorm * bobScale;
    const idleX = Math.sin(opts.time * 1.1) * 0.002 * bobScale;
    const idleY = Math.cos(opts.time * 1.7) * 0.0025 * bobScale;

    let rx = this.recoilPitch + this.sprintAlpha * -0.45 + opts.lookLag.y * 0.7;
    let ry = this.sprintAlpha * 0.48 + opts.lookLag.x * 0.9;
    let rz = this.sprintAlpha * -0.18 + opts.lookLag.x * 0.4;
    let ox = px + bobX + idleX + opts.lookLag.x * 0.35 + this.sprintAlpha * -0.04;
    let oy = py - bobY + idleY + opts.lookLag.y * 0.3 + this.sprintAlpha * -0.045;
    let oz = pz + this.recoilPos + this.sprintAlpha * 0.02;

    // ----- Görünür Şarjör Değiştirme Animasyonu -----
    let magX = 0, magY = -0.068, magZ = 0.032, magRx = 0.26;
    let lhX = -0.045, lhY = -0.08, lhZ = 0.045, lhRx = 0, lhRy = 0;

    if (pistol.reloading) {
      const t = pistol.reloadTime;
      if (t < 0.45) {
        // Silahı eğ, sol el şarjöre gider
        const p = smooth(t / 0.45);
        rx += p * -0.22; ry += p * 0.38; rz += p * -0.36; ox += p * -0.04; oy += p * 0.02;
        lhX = THREE.MathUtils.lerp(-0.045, -0.018, p);
        lhY = THREE.MathUtils.lerp(-0.08, -0.115, p);
        lhZ = THREE.MathUtils.lerp(0.045, 0.04, p);
      } else if (t < 1.0) {
        // Eski şarjörü aşağı çek
        const p = smooth((t - 0.45) / 0.55);
        rx += -0.22; ry += 0.38; rz += -0.36; ox += -0.04; oy += 0.02;
        magY = -0.068 - p * 0.22;
        magZ = 0.032 + p * 0.04;
        lhX = -0.018; lhY = -0.115 - p * 0.2; lhZ = 0.04 + p * 0.03;
      } else if (t < 1.55) {
        // Yeni şarjörü yukarı tak
        const p = smooth((t - 1.0) / 0.55);
        rx += -0.22; ry += 0.38; rz += -0.36; ox += -0.04; oy += 0.02 + (p > 0.85 ? 0.012 : 0);
        magY = -0.288 + p * 0.22;
        magZ = 0.072 - p * 0.04;
        lhX = -0.018; lhY = -0.315 + p * 0.2; lhZ = 0.07 - p * 0.03;
      } else if (t < 1.9) {
        // Sol el sürgüyü çeker
        const p = smooth((t - 1.55) / 0.35);
        const pull = Math.sin(p * Math.PI);
        rx += -0.22 * (1 - p * 0.4); ry += 0.38 * (1 - p * 0.3); rz += -0.36 * (1 - p * 0.3);
        ox += -0.04 * (1 - p * 0.3); oy += 0.02 * (1 - p * 0.3);
        slideTarget = pull * 0.046;
        lhX = THREE.MathUtils.lerp(-0.018, -0.032, p);
        lhY = THREE.MathUtils.lerp(-0.115, 0.052, p);
        lhZ = THREE.MathUtils.lerp(0.04, 0.02 + pull * 0.045, p);
        lhRx = -0.35 * p;
      } else {
        // Atış pozisyonuna dönüş
        const p = smooth((t - 1.9) / Math.max(0.01, pistol.reloadDuration - 1.9));
        rx += -0.132 * (1 - p); ry += 0.266 * (1 - p); rz += -0.252 * (1 - p);
        ox += -0.028 * (1 - p); oy += 0.014 * (1 - p);
        lhX = THREE.MathUtils.lerp(-0.032, -0.045, p);
        lhY = THREE.MathUtils.lerp(0.052, -0.08, p);
        lhZ = THREE.MathUtils.lerp(0.02, 0.045, p);
        lhRx = -0.35 * (1 - p);
      }
    }

    this.gun.position.set(ox, oy, oz);
    this.gun.rotation.set(rx, ry, rz);
    this.slide.position.z = -0.042 + Math.max(this.slideKick, slideTarget);
    this.mag.position.set(magX, magY, magZ);
    this.mag.rotation.x = magRx;
    this.leftHand.position.set(lhX, lhY, lhZ);
    this.leftHand.rotation.set(lhRx, lhRy, 0);

    // Kovan fiziği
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
        c.vel.y = Math.abs(c.vel.y) * 0.35;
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
