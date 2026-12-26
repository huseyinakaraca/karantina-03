export type WeaponId = 'pistol' | 'shotgun' | 'smg' | 'rifle';
export type ReloadMode = 'mag' | 'shell';
export type WeaponEvent =
  | 'shot'
  | 'dry'
  | 'reloadStart'
  | 'magOut'
  | 'magIn'
  | 'slideRelease'
  | 'shellIn'
  | 'pump'
  | 'reloadDone'
  | 'reloadInterrupted';

export interface WeaponSpec {
  id: WeaponId;
  slot: number;
  name: string;
  shortName: string;
  auto: boolean;
  magSize: number;
  startReserve: number;
  maxReserve: number;
  ammoPerPickup: number;
  fireInterval: number;
  pellets: number;
  spread: number;
  adsSpread: number;
  dmg: { head: number; body: number; legs: number };
  falloffStart: number;
  falloffEnd: number;
  minDamageMult: number;
  reloadMode: ReloadMode;
  reloadDuration: number;
  magOutAt: number;
  magInAt: number;
  slideAt: number;
  shellStart: number;
  shellStep: number;
  shellEnd: number;
  recoilKick: number;
  recoilPitch: number;
  adsFovDelta: number;
  hasPump: boolean;
}

export const WEAPON_ORDER: WeaponId[] = ['pistol', 'shotgun', 'smg', 'rifle'];

export const WEAPON_SPECS: Record<WeaponId, WeaponSpec> = {
  pistol: {
    id: 'pistol',
    slot: 1,
    name: '9mm Tabanca',
    shortName: 'TABANCA',
    auto: false,
    magSize: 12,
    startReserve: 24,
    maxReserve: 96,
    ammoPerPickup: 12,
    fireInterval: 0.15,
    pellets: 1,
    spread: 0.005,
    adsSpread: 0.001,
    dmg: { head: 58, body: 34, legs: 22 },
    falloffStart: 16,
    falloffEnd: 40,
    minDamageMult: 0.65,
    reloadMode: 'mag',
    reloadDuration: 2.1,
    magOutAt: 0.42,
    magInAt: 1.4,
    slideAt: 1.72,
    shellStart: 0,
    shellStep: 0,
    shellEnd: 0,
    recoilKick: 1.35,
    recoilPitch: 3.9,
    adsFovDelta: -15,
    hasPump: false,
  },
  shotgun: {
    id: 'shotgun',
    slot: 2,
    name: 'Pompalı Tüfek',
    shortName: 'POMPALI',
    auto: false,
    magSize: 6,
    startReserve: 18,
    maxReserve: 48,
    ammoPerPickup: 6,
    fireInterval: 0.78,
    pellets: 8,
    spread: 0.048,
    adsSpread: 0.030,
    dmg: { head: 22, body: 14, legs: 10 },
    falloffStart: 10,
    falloffEnd: 24,
    minDamageMult: 0.3,
    reloadMode: 'shell',
    reloadDuration: 0,
    magOutAt: 0,
    magInAt: 0,
    slideAt: 0,
    shellStart: 0.35,
    shellStep: 0.48,
    shellEnd: 0.35,
    recoilKick: 2.9,
    recoilPitch: 7.4,
    adsFovDelta: -10,
    hasPump: true,
  },
  smg: {
    id: 'smg',
    slot: 3,
    name: 'Hafif Makineli',
    shortName: 'H. MAKİNELİ',
    auto: true,
    magSize: 30,
    startReserve: 60,
    maxReserve: 180,
    ammoPerPickup: 30,
    fireInterval: 0.088,
    pellets: 1,
    spread: 0.018,
    adsSpread: 0.006,
    dmg: { head: 30, body: 18, legs: 12 },
    falloffStart: 12,
    falloffEnd: 32,
    minDamageMult: 0.5,
    reloadMode: 'mag',
    reloadDuration: 1.95,
    magOutAt: 0.38,
    magInAt: 1.3,
    slideAt: 1.62,
    shellStart: 0,
    shellStep: 0,
    shellEnd: 0,
    recoilKick: 0.85,
    recoilPitch: 2.2,
    adsFovDelta: -14,
    hasPump: false,
  },
  rifle: {
    id: 'rifle',
    slot: 4,
    name: 'Taktik Tüfek',
    shortName: 'T. TÜFEK',
    auto: true,
    magSize: 24,
    startReserve: 48,
    maxReserve: 144,
    ammoPerPickup: 24,
    fireInterval: 0.135,
    pellets: 1,
    spread: 0.011,
    adsSpread: 0.0025,
    dmg: { head: 68, body: 40, legs: 26 },
    falloffStart: 22,
    falloffEnd: 50,
    minDamageMult: 0.72,
    reloadMode: 'mag',
    reloadDuration: 2.35,
    magOutAt: 0.48,
    magInAt: 1.55,
    slideAt: 1.95,
    shellStart: 0,
    shellStep: 0,
    shellEnd: 0,
    recoilKick: 1.55,
    recoilPitch: 3.4,
    adsFovDelta: -22,
    hasPump: false,
  },
};

export type ShellPhase = 'none' | 'start' | 'insert' | 'end';

/** 4 silah türünün ortak mantık sınıfı (görselden bağımsız, test edilebilir). */
export class WeaponInstance {
  mag: number;
  reserve: number;
  cooldown = 0;
  reloadTime = -1;
  shellPhase: ShellPhase = 'none';
  shellTimer = 0;
  pumpTimer = 0;
  private pumpPending = false;
  private flags = { out: false, in: false, slide: false };
  events: WeaponEvent[] = [];

  constructor(readonly spec: WeaponSpec) {
    this.mag = spec.magSize;
    this.reserve = spec.startReserve;
  }

  get reloading(): boolean {
    return this.spec.reloadMode === 'mag' ? this.reloadTime >= 0 : this.shellPhase !== 'none';
  }

  get reloadProgress(): number {
    if (!this.reloading) return 0;
    if (this.spec.reloadMode === 'mag') return Math.min(1, this.reloadTime / this.spec.reloadDuration);
    if (this.shellPhase === 'start') return Math.min(1, this.shellTimer / this.spec.shellStart) * 0.25;
    if (this.shellPhase === 'insert') return 0.25 + (this.mag / this.spec.magSize) * 0.65;
    return 0.9 + Math.min(1, this.shellTimer / this.spec.shellEnd) * 0.1;
  }

  get slideLocked(): boolean {
    return this.spec.id === 'pistol' && this.mag === 0 && !this.reloading;
  }

  reset(): void {
    this.mag = this.spec.magSize;
    this.reserve = this.spec.startReserve;
    this.cooldown = 0;
    this.reloadTime = -1;
    this.shellPhase = 'none';
    this.shellTimer = 0;
    this.pumpTimer = 0;
    this.pumpPending = false;
    this.flags = { out: false, in: false, slide: false };
    this.events = [];
  }

  refill(): void {
    this.cancelReload();
    this.mag = this.spec.magSize;
    this.reserve = this.spec.maxReserve;
  }

  addReserve(amount: number): void {
    this.reserve = Math.min(this.spec.maxReserve, this.reserve + amount);
  }

  damageFor(zone: 'head' | 'body' | 'legs', dist: number): number {
    const base = this.spec.dmg[zone];
    if (dist <= this.spec.falloffStart) return base;
    const t = Math.min(1, (dist - this.spec.falloffStart) / Math.max(0.001, this.spec.falloffEnd - this.spec.falloffStart));
    const mult = 1 - t * (1 - this.spec.minDamageMult);
    return Math.round(base * mult);
  }

  /** Silah değiştirme veya kesme sırasında mühimmat çoğalmasını/kaybını önler. */
  cancelReload(): boolean {
    if (!this.reloading) return false;
    this.reloadTime = -1;
    this.shellPhase = 'none';
    this.shellTimer = 0;
    this.flags = { out: false, in: false, slide: false };
    this.events.push('reloadInterrupted');
    return true;
  }

  fire(): boolean {
    if (this.cooldown > 0) return false;
    // Pompalı: tek tek yükleme sırasında içeride fişek varsa ateş ederek yüklemeyi kes!
    if (this.reloading) {
      if (this.spec.reloadMode === 'shell' && this.mag > 0) {
        this.cancelReload();
      } else {
        return false;
      }
    }
    if (this.mag <= 0) {
      this.cooldown = 0.25;
      this.events.push('dry');
      return false;
    }
    this.mag--;
    this.cooldown = this.spec.fireInterval;
    this.events.push('shot');
    if (this.spec.hasPump) {
      this.pumpPending = true;
      this.pumpTimer = 0.14;
    }
    return true;
  }

  startReload(): boolean {
    if (this.reloading || this.reserve <= 0 || this.mag >= this.spec.magSize) return false;
    if (this.spec.reloadMode === 'mag') {
      this.reloadTime = 0;
      this.flags = { out: false, in: false, slide: false };
    } else {
      this.shellPhase = 'start';
      this.shellTimer = 0;
    }
    this.events.push('reloadStart');
    return true;
  }

  update(dt: number): void {
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);

    if (this.pumpPending) {
      this.pumpTimer -= dt;
      if (this.pumpTimer <= 0) {
        this.pumpPending = false;
        this.events.push('pump');
      }
    }

    if (!this.reloading) return;

    if (this.spec.reloadMode === 'mag') {
      this.reloadTime += dt;
      const t = this.reloadTime;
      if (!this.flags.out && t >= this.spec.magOutAt) {
        this.flags.out = true;
        this.events.push('magOut');
      }
      if (!this.flags.in && t >= this.spec.magInAt) {
        this.flags.in = true;
        // Atomik transfer: toplam mermi her zaman korunur
        const need = this.spec.magSize - this.mag;
        const take = Math.min(need, this.reserve);
        this.mag += take;
        this.reserve -= take;
        this.events.push('magIn');
      }
      if (!this.flags.slide && t >= this.spec.slideAt) {
        this.flags.slide = true;
        this.events.push('slideRelease');
      }
      if (t >= this.spec.reloadDuration) {
        this.reloadTime = -1;
        this.events.push('reloadDone');
      }
    } else {
      // Pompalı: tek tek fişek yükleme
      this.shellTimer += dt;
      if (this.shellPhase === 'start') {
        if (this.shellTimer >= this.spec.shellStart) {
          this.shellPhase = 'insert';
          this.shellTimer = 0;
        }
      } else if (this.shellPhase === 'insert') {
        if (this.shellTimer >= this.spec.shellStep) {
          this.shellTimer -= this.spec.shellStep;
          if (this.mag < this.spec.magSize && this.reserve > 0) {
            this.mag++;
            this.reserve--;
            this.events.push('shellIn');
          }
          if (this.mag >= this.spec.magSize || this.reserve <= 0) {
            this.shellPhase = 'end';
            this.shellTimer = 0;
          }
        }
      } else if (this.shellPhase === 'end') {
        if (this.shellTimer >= this.spec.shellEnd) {
          this.shellPhase = 'none';
          this.shellTimer = 0;
          this.events.push('pump');
          this.events.push('reloadDone');
        }
      }
    }
  }

  drain(): WeaponEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }
}
