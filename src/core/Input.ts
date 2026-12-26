/** Klavye + fare girdisi, Pointer Lock. */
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

  constructor(private el: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (['Space', 'ControlLeft', 'Tab', 'F3'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code); this.pressed.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.mouseButtons.clear(); });
    window.addEventListener('mousedown', (e) => {
      if ((e.target as HTMLElement)?.closest('button, input, .overlay')) return;
      this.mouseButtons.add(e.button); this.mousePressed.add(e.button);
    });
    window.addEventListener('mouseup', (e) => this.mouseButtons.delete(e.button));
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      // Tarayıcı pointer-lock sıçrama anomalilerini filtrele, ham piksel oranını koru
      if (Math.abs(e.movementX) < 350 && Math.abs(e.movementY) < 350) {
        this.dx += e.movementX; this.dy += e.movementY;
      }
    });
    window.addEventListener('wheel', (e) => {
      if (!this.locked) return;
      if (e.deltaY !== 0) this.wheelDelta += Math.sign(e.deltaY);
    }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.el;
      if (!this.locked) { this.keys.clear(); this.mouseButtons.clear(); }
      this.onLockChange?.(this.locked);
    });
    document.addEventListener('pointerlockerror', () => this.onLockError?.());
  }

  lock(): void {
    const opts = { unadjustedMovement: true } as unknown as undefined;
    try {
      const p = (this.el.requestPointerLock as (o?: unknown) => Promise<void> | void)({ unadjustedMovement: true });
      if (p && typeof (p as Promise<void>).catch === 'function') {
        (p as Promise<void>).catch(() => {
          // ham fare girdisi desteklenmiyorsa normal kilide düş
          try { void (this.el.requestPointerLock as () => void)(); } catch { /* yoksay */ }
        });
      }
    } catch { this.el.requestPointerLock(); }
    void opts;
  }
  unlock(): void { if (document.pointerLockElement) document.exitPointerLock(); }

  down(code: string): boolean { return this.keys.has(code); }
  hit(code: string): boolean { return this.pressed.has(code); }
  mouseDown(b: number): boolean { return this.mouseButtons.has(b); }
  mouseHit(b: number): boolean { return this.mousePressed.has(b); }

  /** Kare sonunda çağrılır. */
  endFrame(): void { this.pressed.clear(); this.mousePressed.clear(); this.dx = 0; this.dy = 0; this.wheelDelta = 0; }
  /** Menü / yeniden başlatma geçişlerinde bekleyen tüm girişleri temizler. */
  clearAll(): void { this.keys.clear(); this.pressed.clear(); this.mouseButtons.clear(); this.mousePressed.clear(); this.dx = 0; this.dy = 0; this.wheelDelta = 0; }
}
