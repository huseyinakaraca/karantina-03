/** Klavye + fare girdisi ve Pointer Lock yöneticisi. */
export class Input {
  keys = new Set<string>();
  pressed = new Set<string>();
  mouseButtons = new Set<number>();
  mousePressed = new Set<number>();
  /** Birikmiş fare hareketi (piksel) ve tekerlek. */
  dx = 0; dy = 0;
  wheelDelta = 0;
  locked = false;
  private lockGraceUntil = 0;
  onLockChange?: (locked: boolean) => void;
  onLockError?: () => void;
  onFocusLoss?: () => void;

  constructor(private el: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (['Space', 'ControlLeft', 'Tab', 'F3', 'F4'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code); this.pressed.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.clearAll();
      this.onFocusLoss?.();
    });
    document.addEventListener('visibilitychange', () => {
      this.clearAll();
      if (document.hidden) {
        this.onFocusLoss?.();
      }
    });
    window.addEventListener('mousedown', (e) => {
      // Yalnızca oyun canvas'ı kilitliyken ateş/nişan girdisi kabul edilir (menü tıklaması ateş etmez)
      if (!this.isLocked) return;
      if ((e.target as HTMLElement)?.closest('button, input, select, .overlay')) return;
      this.mouseButtons.add(e.button); this.mousePressed.add(e.button);
    });
    window.addEventListener('mouseup', (e) => this.mouseButtons.delete(e.button));
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (!this.isLocked) return;
      const mx = e.movementX;
      const my = e.movementY;
      if (!Number.isFinite(mx) || !Number.isFinite(my)) return;
      // Kilit alma anındaki sentetik Chrome sıçramalarını yut (80 ms penceresi)
      if (performance.now() < this.lockGraceUntil && (Math.abs(mx) > 80 || Math.abs(my) > 60)) {
        return;
      }
      // Tarayıcı pointer-lock sıçrama anomalilerini filtrele (hızlı 360° yataya izin ver, ani aşağı sıçramayı kes)
      if (Math.abs(mx) > 300 || Math.abs(my) > 180) return;
      this.dx += mx;
      this.dy += my;
    });
    window.addEventListener('wheel', (e) => {
      if (!this.isLocked) return;
      if (e.deltaY !== 0) this.wheelDelta += Math.sign(e.deltaY);
    }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.el;
      // Hem kilit açılırken hem yeni kilit alınırken biriken fare hareketini ve tuşları temizle
      this.clearAll();
      if (this.locked) {
        this.lockGraceUntil = performance.now() + 80;
      }
      this.onLockChange?.(this.locked);
    });
    document.addEventListener('pointerlockerror', () => {
      this.locked = false;
      this.clearAll();
      this.onLockError?.();
    });
  }

  /** Gerçek tarayıcı Pointer Lock durumunu anlık doğrular. */
  get isLocked(): boolean {
    return document.pointerLockElement === this.el;
  }

  /**
   * Doğrudan kullanıcı tıklama olayı içinde, araya await/yükleme girmeden senkron çağrılmalıdır.
   * Başarısız olursa onLockError tetiklenir.
   */
  lock(): boolean {
    if (this.isLocked) {
      this.locked = true;
      return true;
    }
    if (typeof this.el.requestPointerLock !== 'function') {
      this.onLockError?.();
      return false;
    }
    const fail = () => {
      this.locked = false;
      this.clearAll();
      this.onLockError?.();
    };
    const fallbackPlainLock = () => {
      try {
        const res2 = (this.el.requestPointerLock as () => Promise<void> | void)();
        if (res2 && typeof (res2 as Promise<void>).catch === 'function') {
          (res2 as Promise<void>).catch(fail);
        }
      } catch {
        fail();
      }
    };
    try {
      const req = this.el.requestPointerLock as (opts?: { unadjustedMovement?: boolean }) => Promise<void> | void;
      const res = req.call(this.el, { unadjustedMovement: true });
      if (res && typeof (res as Promise<void>).catch === 'function') {
        (res as Promise<void>).catch((err: unknown) => {
          const name = (err as { name?: string })?.name;
          if (name === 'NotSupportedError') {
            fallbackPlainLock();
          } else {
            fail();
          }
        });
      }
      return true;
    } catch {
      fallbackPlainLock();
      return true;
    }
  }

  unlock(): void {
    if (document.pointerLockElement) {
      try { document.exitPointerLock(); } catch { /* yoksay */ }
    }
    this.locked = false;
  }

  down(code: string): boolean { return this.keys.has(code); }
  hit(code: string): boolean { return this.pressed.has(code); }
  mouseDown(b: number): boolean { return this.mouseButtons.has(b); }
  mouseHit(b: number): boolean { return this.mousePressed.has(b); }

  /** Kare/simülasyon ayrımı: UI tuşları render karesinde, oyun aksiyonları simülasyon adımında tüketilir. */
  private static readonly RENDER_KEYS = new Set<string>(['Escape', 'F3', 'F4']);

  /** Render karesi sonunda çağrılır: fare bakışı (dx/dy) ve UI tuşlarını temizler; simülasyon kenar girdilerini korur. */
  endRenderFrame(): void {
    this.dx = 0;
    this.dy = 0;
    for (const k of Input.RENDER_KEYS) this.pressed.delete(k);
  }

  /** Sabit adımlı fizik (stepFixed) sonunda çağrılır: simülasyon kenar girdilerini tek seferlik tüketir. */
  endSimStep(): void {
    for (const k of Array.from(this.pressed)) {
      if (!Input.RENDER_KEYS.has(k)) this.pressed.delete(k);
    }
    this.mousePressed.clear();
    this.wheelDelta = 0;
  }

  /** Yükleme / menü / duraklatma gibi simülasyon dışı karelerin sonunda tüm geçici girdileri temizler. */
  endFrame(): void {
    this.endRenderFrame();
    this.endSimStep();
  }

  /** Menü / duraklatma / yeniden başlatma geçişlerinde bekleyen tüm girişleri temizler. */
  clearAll(): void {
    this.keys.clear();
    this.pressed.clear();
    this.mouseButtons.clear();
    this.mousePressed.clear();
    this.dx = 0;
    this.dy = 0;
    this.wheelDelta = 0;
  }
}
