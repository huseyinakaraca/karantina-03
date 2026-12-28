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
      if (document.hidden) {
        this.clearAll();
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
      // Tarayıcı pointer-lock sıçrama anomalilerini filtrele, movementX/movementY kullan
      if (Math.abs(e.movementX) < 350 && Math.abs(e.movementY) < 350) {
        this.dx += e.movementX; this.dy += e.movementY;
      }
    });
    window.addEventListener('wheel', (e) => {
      if (!this.isLocked) return;
      if (e.deltaY !== 0) this.wheelDelta += Math.sign(e.deltaY);
    }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.el;
      if (!this.locked) this.clearAll();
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
    try {
      const res = (this.el.requestPointerLock as () => Promise<void> | void)();
      if (res && typeof (res as Promise<void>).catch === 'function') {
        (res as Promise<void>).catch(() => {
          this.locked = false;
          this.clearAll();
          this.onLockError?.();
        });
      }
      return true;
    } catch {
      this.locked = false;
      this.clearAll();
      this.onLockError?.();
      return false;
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

  /** Kare sonunda çağrılır. */
  endFrame(): void { this.pressed.clear(); this.mousePressed.clear(); this.dx = 0; this.dy = 0; this.wheelDelta = 0; }
  /** Menü / duraklatma / yeniden başlatma geçişlerinde bekleyen tüm girişleri temizler. */
  clearAll(): void { this.keys.clear(); this.pressed.clear(); this.mouseButtons.clear(); this.mousePressed.clear(); this.dx = 0; this.dy = 0; this.wheelDelta = 0; }
}
