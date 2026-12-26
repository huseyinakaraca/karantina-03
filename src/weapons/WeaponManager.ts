import { WEAPON_ORDER, WEAPON_SPECS, WeaponEvent, WeaponId, WeaponInstance } from './Weapon';

export type SwitchPhase = 'idle' | 'holster' | 'equip';

export interface WeaponManagerEvents {
  id: WeaponId;
  event: WeaponEvent | 'switchDone';
}

/** 4 silah arasında güvenli geçiş, doldurma iptali ve mühimmat yönetimi. */
export class WeaponManager {
  readonly weapons: WeaponInstance[];
  activeIndex = 0;
  pendingIndex = -1;
  switchPhase: SwitchPhase = 'idle';
  switchTimer = 0;
  readonly holsterDuration = 0.16;
  readonly equipDuration = 0.24;

  constructor() {
    this.weapons = WEAPON_ORDER.map((id) => new WeaponInstance(WEAPON_SPECS[id]));
  }

  get active(): WeaponInstance {
    return this.weapons[this.activeIndex];
  }

  get switching(): boolean {
    return this.switchPhase !== 'idle';
  }

  /** Silahın görsel inme/kalkma oranı (0 = elde, 1 = tamamen aşağıda). */
  get switchOffset(): number {
    if (this.switchPhase === 'holster') return Math.min(1, this.switchTimer / this.holsterDuration);
    if (this.switchPhase === 'equip') return 1 - Math.min(1, this.switchTimer / this.equipDuration);
    return 0;
  }

  select(index: number): boolean {
    const clamped = Math.max(0, Math.min(this.weapons.length - 1, index));
    if (clamped === this.activeIndex && this.switchPhase === 'idle') return false;
    if (clamped === this.pendingIndex && this.switchPhase === 'holster') return false;
    // Doldurmayı mühimmat kaybı/çoğalması olmadan iptal et
    this.active.cancelReload();
    this.pendingIndex = clamped;
    if (this.switchPhase === 'equip') {
      // Yarı yoldaysa hemen indirmeye dön
      this.switchPhase = 'holster';
      this.switchTimer = (1 - this.switchTimer / this.equipDuration) * this.holsterDuration;
    } else if (this.switchPhase === 'idle') {
      this.switchPhase = 'holster';
      this.switchTimer = 0;
    }
    return true;
  }

  cycle(delta: number): boolean {
    if (delta === 0) return false;
    const base = this.pendingIndex >= 0 ? this.pendingIndex : this.activeIndex;
    const n = this.weapons.length;
    const dir = delta > 0 ? 1 : -1;
    return this.select((base + dir + n) % n);
  }

  tryFire(): boolean {
    if (this.switching) return false;
    return this.active.fire();
  }

  tryReload(): boolean {
    if (this.switching) return false;
    return this.active.startReload();
  }

  addUniversalAmmo(mult = 1): void {
    for (const w of this.weapons) {
      w.addReserve(Math.round(w.spec.ammoPerPickup * mult));
    }
  }

  refillAll(): void {
    for (const w of this.weapons) w.refill();
  }

  reset(): void {
    for (const w of this.weapons) w.reset();
    this.activeIndex = 0;
    this.pendingIndex = -1;
    this.switchPhase = 'idle';
    this.switchTimer = 0;
  }

  update(dt: number): WeaponManagerEvents[] {
    const out: WeaponManagerEvents[] = [];

    if (this.switchPhase === 'holster') {
      this.switchTimer += dt;
      if (this.switchTimer >= this.holsterDuration) {
        this.activeIndex = this.pendingIndex >= 0 ? this.pendingIndex : this.activeIndex;
        this.pendingIndex = -1;
        this.switchPhase = 'equip';
        this.switchTimer = 0;
        out.push({ id: this.active.spec.id, event: 'switchDone' });
      }
    } else if (this.switchPhase === 'equip') {
      this.switchTimer += dt;
      if (this.switchTimer >= this.equipDuration) {
        this.switchPhase = 'idle';
        this.switchTimer = 0;
      }
    }

    // Aktif silahın zamanlayıcılarını güncelle (pasif silahların soğuması da insin)
    for (let i = 0; i < this.weapons.length; i++) {
      const w = this.weapons[i];
      if (i === this.activeIndex) {
        w.update(dt);
        for (const ev of w.drain()) out.push({ id: w.spec.id, event: ev });
      } else {
        if (w.cooldown > 0) w.cooldown = Math.max(0, w.cooldown - dt);
        w.drain();
      }
    }

    return out;
  }
}
