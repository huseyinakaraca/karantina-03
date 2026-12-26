import * as THREE from 'three';
import type { Collider } from '../physics/Colliders';

export interface DoorOptions {
  cx: number; cz: number;
  width: number; height: number;
  /** Panelin ince olduğu eksen: 'x' → panel x yönünde ince (geçiş x ekseninde). */
  normal: 'x' | 'z';
  auto: boolean;
  locked: boolean;
}

/** Yukarı kayan kapı. Çarpışma kutusu yeterince açıldığında devre dışı kalır. */
export class Door {
  open = 0;
  target = 0;
  locked: boolean;
  readonly auto: boolean;
  readonly group = new THREE.Group();
  readonly panel: THREE.Mesh;
  readonly lamp: THREE.Mesh;
  readonly lampLight: THREE.PointLight;
  onMove?: (opening: boolean) => void;
  private lampMat: THREE.MeshStandardMaterial;
  private baseY: number;

  constructor(readonly opts: DoorOptions, readonly collider: Collider, panelMat: THREE.Material, frameMat: THREE.Material, hazardMat: THREE.Material) {
    this.locked = opts.locked; this.auto = opts.auto;
    const t = 0.12, { width: w, height: h } = opts;
    const sx = opts.normal === 'x' ? t : w, sz = opts.normal === 'x' ? w : t;
    this.panel = new THREE.Mesh(new THREE.BoxGeometry(sx, h, sz), panelMat);
    this.panel.castShadow = true; this.panel.receiveShadow = true;
    this.baseY = h / 2;
    this.panel.position.set(opts.cx, this.baseY, opts.cz);
    // tehlike şeridi (alt)
    const hz = new THREE.Mesh(new THREE.BoxGeometry(sx + (opts.normal === 'x' ? 0.02 : 0), 0.3, sz + (opts.normal === 'z' ? 0.02 : 0)), hazardMat);
    hz.position.y = -h / 2 + 0.15; this.panel.add(hz);
    // kol/kilit kutusu
    const bar = new THREE.Mesh(new THREE.BoxGeometry(opts.normal === 'x' ? t + 0.06 : w * 0.7, 0.1, opts.normal === 'x' ? w * 0.7 : t + 0.06), frameMat);
    bar.position.y = 0.1; this.panel.add(bar);
    this.group.add(this.panel);
    // çerçeve
    const fw = 0.12, fd = 0.4;
    const mkF = (x: number, y: number, z: number, a: number, b: number, c: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(a, b, c), frameMat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; this.group.add(m);
    };
    if (opts.normal === 'x') {
      mkF(opts.cx, h + fw / 2, opts.cz, fd, fw, w + fw * 2);
      mkF(opts.cx, h / 2, opts.cz - w / 2 - fw / 2, fd, h, fw);
      mkF(opts.cx, h / 2, opts.cz + w / 2 + fw / 2, fd, h, fw);
    } else {
      mkF(opts.cx, h + fw / 2, opts.cz, w + fw * 2, fw, fd);
      mkF(opts.cx - w / 2 - fw / 2, h / 2, opts.cz, fw, h, fd);
      mkF(opts.cx + w / 2 + fw / 2, h / 2, opts.cz, fw, h, fd);
    }
    // durum lambası
    this.lampMat = new THREE.MeshStandardMaterial({ color: 0x110000, emissive: 0xff1a10, emissiveIntensity: 2.5 });
    this.lamp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.06), this.lampMat);
    const off = 0.3;
    this.lamp.position.set(opts.normal === 'x' ? opts.cx + off : opts.cx + w / 2 + 0.3, h + 0.25, opts.normal === 'x' ? opts.cz : opts.cz);
    if (opts.normal === 'x') { this.lamp.position.set(opts.cx + 0.21, h + 0.2, opts.cz + w / 2 + 0.2); this.lamp.rotation.y = Math.PI / 2; }
    else this.lamp.position.set(opts.cx + w / 2 + 0.2, h + 0.2, opts.cz + 0.21);
    this.group.add(this.lamp);
    this.lampLight = new THREE.PointLight(0xff2010, 1.2, 4, 2);
    this.lampLight.position.copy(this.lamp.position); this.lampLight.position.y -= 0.1;
    this.lampLight.position.x += opts.normal === 'x' ? 0.3 : 0; this.lampLight.position.z += opts.normal === 'z' ? 0.3 : 0;
    this.group.add(this.lampLight);
    this.updateLamp();
  }

  updateLamp(): void {
    const c = this.locked ? 0xff1a10 : this.open > 0.05 || this.target > 0 ? 0x30ff70 : 0xffa020;
    this.lampMat.emissive.setHex(c); this.lampLight.color.setHex(c);
  }

  setLocked(v: boolean): void { this.locked = v; if (v) this.target = 0; this.updateLamp(); }
  command(open: boolean): void {
    if (this.locked && open) return;
    if ((open ? 1 : 0) !== this.target) { this.target = open ? 1 : 0; this.onMove?.(open); }
    this.updateLamp();
  }

  update(dt: number, actors: { x: number; z: number }[]): void {
    if (this.auto && !this.locked) {
      const { cx, cz } = this.opts;
      const near = actors.some((a) => Math.hypot(a.x - cx, a.z - cz) < 2.0);
      if ((near ? 1 : 0) !== this.target) { this.target = near ? 1 : 0; this.onMove?.(near); this.updateLamp(); }
    }
    const speed = 1.4;
    if (this.open < this.target) this.open = Math.min(this.target, this.open + dt * speed);
    else if (this.open > this.target) this.open = Math.max(this.target, this.open - dt * speed);
    this.panel.position.y = this.baseY + this.open * (this.opts.height - 0.05);
    this.collider.enabled = this.open < 0.85;
  }
}
