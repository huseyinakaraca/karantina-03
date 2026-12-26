export type PistolEvent = 'shot' | 'dry' | 'reloadStart' | 'magOut' | 'magIn' | 'slideRelease' | 'reloadDone';

/** Tabanca mantığı (görselden bağımsız, test edilebilir). */
export class Pistol {
  readonly magSize = 12;
  readonly fireInterval = 0.16;
  readonly reloadDuration = 2.3;
  readonly magOutAt = 0.45;
  readonly magInAt = 1.55;
  readonly slideAt = 1.85;

  mag = 12;
  reserve = 12;
  cooldown = 0;
  /** Şarjör değiştirme süresi (sn); -1 = değişmiyor. */
  reloadTime = -1;
  private flags = { out: false, in: false, slide: false };
  events: PistolEvent[] = [];

  get reloading(): boolean { return this.reloadTime >= 0; }
  get reloadProgress(): number { return this.reloading ? this.reloadTime / this.reloadDuration : 0; }
  get slideLocked(): boolean { return this.mag === 0 && !this.reloading; }

  canFire(): boolean { return !this.reloading && this.cooldown <= 0 && this.mag > 0; }

  fire(): boolean {
    if (this.reloading || this.cooldown > 0) return false;
    if (this.mag <= 0) { this.cooldown = 0.25; this.events.push('dry'); return false; }
    this.mag--; this.cooldown = this.fireInterval; this.events.push('shot');
    return true;
  }

  startReload(): boolean {
    if (this.reloading || this.reserve <= 0 || this.mag >= this.magSize) return false;
    this.reloadTime = 0; this.flags = { out: false, in: false, slide: false };
    this.events.push('reloadStart');
    return true;
  }

  addReserve(n: number): void { this.reserve += n; }

  update(dt: number): void {
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);
    if (!this.reloading) return;
    this.reloadTime += dt;
    const t = this.reloadTime;
    if (!this.flags.out && t >= this.magOutAt) { this.flags.out = true; this.events.push('magOut'); }
    if (!this.flags.in && t >= this.magInAt) {
      this.flags.in = true;
      // Eski şarjördeki mermiler yedeğe döner (toplam mermi korunur)
      const pool = this.reserve + this.mag;
      this.mag = Math.min(this.magSize, pool); this.reserve = pool - this.mag;
      this.events.push('magIn');
    }
    if (!this.flags.slide && t >= this.slideAt) { this.flags.slide = true; this.events.push('slideRelease'); }
    if (t >= this.reloadDuration) { this.reloadTime = -1; this.events.push('reloadDone'); }
  }

  drain(): PistolEvent[] { const e = this.events; this.events = []; return e; }
}
