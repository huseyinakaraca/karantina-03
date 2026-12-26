import type { WeaponId } from './Weapon';

export interface RecoilProfile {
  /** Silahın geriye itilme darbesi (m/s). */
  kickVel: number;
  /** Namlu şahlanması darbesi (rad/s). */
  muzzleVel: number;
  /** Kamera dikey darbesi (rad, yukarı). */
  camPitchKick: number;
  /** Kamera yatay rastgele darbe genliği (rad). */
  camYawSpread: number;
  /** Seri atışta biriken dikey/yatay sapma katsayısı. */
  sustainedGain: number;
  /** İlk atış çarpanı (taktik tüfekte belirgin ilk atış). */
  firstShotMult: number;
  /** Kamera yükselme hızı (hızlı darbe). */
  camRiseRate: number;
  /** Kamera toparlanma hızı (daha yavaş, sönümlü dönüş). */
  camRecoverRate: number;
  /** Silah yay sabitleri (hızlı tepki, sönümlü dönüş). */
  kickStiffness: number;
  kickDamping: number;
  muzzleStiffness: number;
  muzzleDamping: number;
  /** Nişanda (ADS) kamera tepkisi çarpanı. */
  adsMult: number;
}

export const RECOIL_PROFILES: Record<WeaponId, RecoilProfile> = {
  // Tabanca: kısa, keskin tepki ve hızlı sönüm
  pistol: {
    kickVel: 1.15,
    muzzleVel: 3.4,
    camPitchKick: 0.022,
    camYawSpread: 0.005,
    sustainedGain: 0.14,
    firstShotMult: 1.0,
    camRiseRate: 34,
    camRecoverRate: 8.5,
    kickStiffness: 240,
    kickDamping: 26,
    muzzleStiffness: 200,
    muzzleDamping: 22,
    adsMult: 0.72,
  },
  // Pompalı: güçlü omuz darbesi, belirgin namlu kalkışı, yavaş toparlanma
  shotgun: {
    kickVel: 2.55,
    muzzleVel: 6.4,
    camPitchKick: 0.072,
    camYawSpread: 0.014,
    sustainedGain: 0.1,
    firstShotMult: 1.05,
    camRiseRate: 28,
    camRecoverRate: 4.8,
    kickStiffness: 165,
    kickDamping: 21,
    muzzleStiffness: 135,
    muzzleDamping: 18,
    adsMult: 0.82,
  },
  // Hafif makineli: hafif darbe + seri atışla biriken yatay/dikey sapma
  smg: {
    kickVel: 0.78,
    muzzleVel: 2.0,
    camPitchKick: 0.013,
    camYawSpread: 0.012,
    sustainedGain: 0.34,
    firstShotMult: 0.9,
    camRiseRate: 38,
    camRecoverRate: 9.2,
    kickStiffness: 270,
    kickDamping: 28,
    muzzleStiffness: 220,
    muzzleDamping: 24,
    adsMult: 0.68,
  },
  // Taktik tüfek: belirgin ilk atış + kontrollü yükseliş
  rifle: {
    kickVel: 1.38,
    muzzleVel: 3.2,
    camPitchKick: 0.028,
    camYawSpread: 0.0065,
    sustainedGain: 0.22,
    firstShotMult: 1.32,
    camRiseRate: 32,
    camRecoverRate: 6.4,
    kickStiffness: 210,
    kickDamping: 24,
    muzzleStiffness: 175,
    muzzleDamping: 20,
    adsMult: 0.65,
  },
};

const SUB_DT = 1 / 120;

/**
 * 3 ayrı kanallı geri tepme sistemi:
 * 1) weaponKick (Z geriye hareket)
 * 2) weaponPitch / weaponRoll (namlu kalkışı)
 * 3) camPitch / camYaw (kamera açısal tepkisi — nişan ve isabetle eşleşir)
 *
 * Dahili 1/120 sn alt-adım ile 30, 60 ve 144 FPS'te birebir tutarlı davranır.
 * Oyuncu fareyle aşağı/yana düzeltme yaptığında toparlanma bunu geri almaz.
 */
export class RecoilSystem {
  weaponKick = 0;
  private weaponKickVel = 0;
  weaponPitch = 0;
  private weaponPitchVel = 0;
  weaponRoll = 0;

  /** Kameraya eklenen güncel geri tepme açıları (radyan). */
  camPitch = 0;
  camYaw = 0;
  private camPitchTarget = 0;
  private camYawTarget = 0;

  /** Seri atış birikimi (0..1). */
  heat = 0;
  private burstCount = 0;
  private sinceShot = 10;
  private acc = 0;
  private activeProfile: RecoilProfile = RECOIL_PROFILES.pistol;

  /** Deterministik testler için isteğe bağlı PRNG (varsayılan Math.random). */
  constructor(private rng: () => number = Math.random) {}

  reset(): void {
    this.weaponKick = 0; this.weaponKickVel = 0;
    this.weaponPitch = 0; this.weaponPitchVel = 0;
    this.weaponRoll = 0;
    this.camPitch = 0; this.camYaw = 0;
    this.camPitchTarget = 0; this.camYawTarget = 0;
    this.heat = 0; this.burstCount = 0; this.sinceShot = 10;
    this.acc = 0;
  }

  /** Atış anında 3 kanala da darbe uygular. */
  kick(id: WeaponId, ads: boolean): void {
    const p = RECOIL_PROFILES[id];
    this.activeProfile = p;
    const isFirst = this.sinceShot > 0.35;
    if (isFirst) this.burstCount = 0;
    this.burstCount++;
    this.sinceShot = 0;

    const firstMult = isFirst ? p.firstShotMult : 1.0;
    const adsScale = ads ? p.adsMult : 1.0;
    const bloomMult = 1 + this.heat * p.sustainedGain;

    this.weaponKickVel += p.kickVel * (ads ? 0.78 : 1.0);
    this.weaponPitchVel += p.muzzleVel * (ads ? 0.62 : 1.0);
    this.weaponRoll = (this.rng() - 0.5) * (id === 'shotgun' ? 0.055 : 0.022);

    const pitchAdd = p.camPitchKick * firstMult * adsScale * bloomMult;
    const yawDir = this.rng() * 2 - 1;
    const yawAdd = yawDir * p.camYawSpread * adsScale * (1 + this.heat * p.sustainedGain * 1.4);

    this.camPitchTarget = Math.min(0.28, this.camPitchTarget + pitchAdd);
    this.camYawTarget = Math.max(-0.14, Math.min(0.14, this.camYawTarget + yawAdd));
    this.heat = Math.min(1, this.heat + (id === 'smg' ? 0.16 : id === 'rifle' ? 0.2 : 0.25));
  }

  /**
   * Oyuncunun fareyle yaptığı açısal düzeltmeyi (dPitch < 0 = aşağı çekme) geri tepme
   * toparlanmasından düşer; böylece toparlanma oyuncunun nişanını geri itmez.
   */
  onPlayerLook(dYaw: number, dPitch: number): void {
    if (dPitch < 0 && this.camPitchTarget > 0) {
      const comp = Math.min(this.camPitchTarget, -dPitch);
      this.camPitchTarget -= comp;
      this.camPitch = Math.max(0, this.camPitch - comp * 0.85);
    }
    if (dYaw !== 0 && Math.sign(dYaw) !== Math.sign(this.camYawTarget) && Math.abs(this.camYawTarget) > 1e-5) {
      const comp = Math.min(Math.abs(this.camYawTarget), Math.abs(dYaw));
      this.camYawTarget -= Math.sign(this.camYawTarget) * comp;
      this.camYaw -= Math.sign(this.camYaw) * Math.min(Math.abs(this.camYaw), comp * 0.85);
    }
  }

  /** Sabit alt-adımlı güncelleme: 30, 60 ve 144 FPS'te tutarlı sonuç verir. */
  update(dt: number): void {
    this.acc = Math.min(0.12, this.acc + Math.max(0, dt));
    while (this.acc >= SUB_DT) {
      this.stepSub(SUB_DT);
      this.acc -= SUB_DT;
    }
  }

  private stepSub(dt: number): void {
    const p = this.activeProfile;
    this.sinceShot += dt;
    if (this.sinceShot > 0.12) {
      this.heat = Math.max(0, this.heat - dt * 1.6);
    }

    // 1. Silah Z geriye hareket yayı
    this.weaponKickVel += (-p.kickStiffness * this.weaponKick - p.kickDamping * this.weaponKickVel) * dt;
    this.weaponKick = Math.max(-0.015, Math.min(0.11, this.weaponKick + this.weaponKickVel * dt));

    // 2. Silah namlu şahlanması yayı
    this.weaponPitchVel += (-p.muzzleStiffness * this.weaponPitch - p.muzzleDamping * this.weaponPitchVel) * dt;
    this.weaponPitch = Math.max(-0.03, Math.min(0.36, this.weaponPitch + this.weaponPitchVel * dt));
    this.weaponRoll *= Math.exp(-15 * dt);

    // 3. Kamera tepkisi: hedefe hızlı çık, hedeften yavaş ve sönümlü toparlan
    const rise = 1 - Math.exp(-p.camRiseRate * dt);
    this.camPitch += (this.camPitchTarget - this.camPitch) * rise;
    this.camYaw += (this.camYawTarget - this.camYaw) * rise;

    const rec = Math.exp(-p.camRecoverRate * dt);
    this.camPitchTarget *= rec;
    this.camYawTarget *= rec;
    if (Math.abs(this.camPitchTarget) < 1e-5) this.camPitchTarget = 0;
    if (Math.abs(this.camYawTarget) < 1e-5) this.camYawTarget = 0;
  }
}
