import * as THREE from 'three';
import type { Collider } from '../physics/Colliders';

export interface DoorOptions {
  cx: number; cz: number;
  width: number; height: number;
  /** Panelin ince olduğu eksen: 'x' → panel x yönünde ince (geçiş x ekseninde). */
  normal: 'x' | 'z';
  auto: boolean;
  locked: boolean;
  /** Durum lambasının kapıya göre yönü ('left' | 'right'). */
  lampSide?: 'left' | 'right';
  /** Lambanın bakacağı duvar yüzü (+1 veya -1). */
  lampFace?: 1 | -1;
  /** Özel lamba Y yüksekliği (varsayılan: height + 0.22). */
  lampY?: number;
  /** Güç yoksa ve yedek besleme yoksa lamba sönük kalır. */
  powered?: boolean;
  /** Özel merkezi durum göstergesi kullanılan kapılarda varsayılan yan lambayı gizler. */
  hideLamp?: boolean;
  /** Yatay orta takviye kirişinin yerel Y yüksekliği (varsayılan: 0.02). */
  midBarY?: number;
}

/** Yukarı kayan kapı. Çarpışma kutusu yeterince açıldığında devre dışı kalır. */
export class Door {
  open = 0;
  target = 0;
  locked: boolean;
  powered: boolean;
  awaitingApproval = false;
  readonly auto: boolean;
  readonly group = new THREE.Group();
  readonly panel: THREE.Mesh;
  readonly lamp: THREE.Mesh;
  onMove?: (opening: boolean) => void;
  private lampMat: THREE.MeshStandardMaterial;
  private lampGlowMat: THREE.MeshBasicMaterial;
  private leafMat: THREE.MeshStandardMaterial;
  private trimMat: THREE.MeshStandardMaterial;
  private ownedMats: THREE.Material[] = [];
  private baseY: number;

  constructor(readonly opts: DoorOptions, readonly collider: Collider, _panelMat: THREE.Material, frameMat: THREE.Material, hazardMat: THREE.Material) {
    this.locked = opts.locked;
    this.powered = opts.powered ?? true;
    this.auto = opts.auto;
    const t = 0.10, { width: w, height: h } = opts;
    const sx = opts.normal === 'x' ? t : w, sz = opts.normal === 'x' ? w : t;

    // Tek parça endüstriyel çelik bakım kapısı (dolap kapağı tekrarını önler)
    this.leafMat = new THREE.MeshStandardMaterial({ color: 0x26383a, roughness: 0.56, metalness: 0.62 });
    this.trimMat = new THREE.MeshStandardMaterial({ color: 0x171d1f, roughness: 0.64, metalness: 0.72 });
    this.ownedMats.push(this.leafMat, this.trimMat);

    this.panel = new THREE.Mesh(new THREE.BoxGeometry(sx, h - 0.02, sz), this.leafMat);
    this.panel.castShadow = true; this.panel.receiveShadow = true;
    this.baseY = h / 2 + 0.005;
    this.panel.position.set(opts.cx, this.baseY, opts.cz);

    // Alt tehlike şeridi: ön ve arka yüzde iki ayrı ince plaka (kanat kenarları ve kasa ile sıfır Z-fighting)
    const hzW = Math.max(0.1, w - 0.04);
    const hzGeo = new THREE.PlaneGeometry(hzW, 0.24);
    for (const faceSign of [-1, 1]) {
      const hz = new THREE.Mesh(hzGeo, hazardMat);
      if (opts.normal === 'x') {
        hz.position.set(faceSign * (t / 2 + 0.004), -h / 2 + 0.155, 0);
        hz.rotation.y = faceSign > 0 ? Math.PI / 2 : -Math.PI / 2;
      } else {
        hz.position.set(0, -h / 2 + 0.155, faceSign * (t / 2 + 0.004));
        hz.rotation.y = faceSign > 0 ? 0 : Math.PI;
      }
      this.panel.add(hz);
    }

    // Yatay takviye kirişi + iki dikey kenar çıtası + kol (tümü panel ile birlikte hareket eder)
    const bar = new THREE.Mesh(new THREE.BoxGeometry(opts.normal === 'x' ? t + 0.036 : w * 0.88, 0.09, opts.normal === 'x' ? w * 0.88 : t + 0.036), this.trimMat);
    bar.position.y = opts.midBarY ?? 0.02; this.panel.add(bar);
    const topRib = new THREE.Mesh(new THREE.BoxGeometry(opts.normal === 'x' ? t + 0.024 : w * 0.92, 0.06, opts.normal === 'x' ? w * 0.92 : t + 0.024), this.trimMat);
    topRib.position.y = h / 2 - 0.18; this.panel.add(topRib);
    for (const side of [-1, 1]) {
      const stile = new THREE.Mesh(new THREE.BoxGeometry(opts.normal === 'x' ? t + 0.018 : 0.07, h - 0.34, opts.normal === 'x' ? 0.07 : t + 0.018), this.trimMat);
      if (opts.normal === 'x') stile.position.set(0, 0.14, side * (w / 2 - 0.06));
      else stile.position.set(side * (w / 2 - 0.06), 0.14, 0);
      this.panel.add(stile);
    }
    // Kapı tutma kolu (çift yönlü)
    for (const faceSign of [-1, 1]) {
      const handle = new THREE.Mesh(new THREE.BoxGeometry(opts.normal === 'x' ? 0.04 : 0.24, 0.045, opts.normal === 'x' ? 0.24 : 0.04), this.trimMat);
      if (opts.normal === 'x') handle.position.set(faceSign * (t / 2 + 0.03), -0.08, w * 0.28);
      else handle.position.set(w * 0.28, -0.08, faceSign * (t / 2 + 0.03));
      this.panel.add(handle);
    }
    this.group.add(this.panel);

    // Duvara entegre çelik çerçeve (üst kiriş ve dikmeler köşelerde ve duvarda eş-düzlem çakışmaz)
    const fw = 0.13, fd = 0.30;
    const mkF = (x: number, y: number, z: number, a: number, b: number, c: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(a, b, c), frameMat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; this.group.add(m);
    };
    const jambH = Math.max(0.2, h - 0.006);
    if (opts.normal === 'x') {
      mkF(opts.cx, h + fw / 2 + 0.008, opts.cz, fd + 0.024, fw, w + fw * 2 + 0.016);
      mkF(opts.cx, jambH / 2, opts.cz - w / 2 - fw / 2 - 0.006, fd, jambH, fw);
      mkF(opts.cx, jambH / 2, opts.cz + w / 2 + fw / 2 + 0.006, fd, jambH, fw);
    } else {
      mkF(opts.cx, h + fw / 2 + 0.008, opts.cz, w + fw * 2 + 0.016, fw, fd + 0.024);
      mkF(opts.cx - w / 2 - fw / 2 - 0.006, jambH / 2, opts.cz, fw, jambH, fd);
      mkF(opts.cx + w / 2 + fw / 2 + 0.006, jambH / 2, opts.cz, fw, jambH, fd);
    }

    // Duvara sıfır sabitlenmiş metal kasalı, buzlu camlı endüstriyel durum lambası (+ duvara hafif yansıma)
    const lampGroup = new THREE.Group();
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.055), this.trimMat);
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.022), frameMat);
    bezel.position.z = 0.028;
    this.lampMat = new THREE.MeshStandardMaterial({
      color: 0x162022,
      emissive: 0xff2a18,
      emissiveIntensity: 2.0,
      roughness: 0.42,
      metalness: 0.1,
    });
    this.lamp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.022), this.lampMat);
    this.lamp.position.z = 0.036;
    // Duvara hafifçe vuran yumuşak durum ışığı halesi (ek global PointLight maliyeti olmadan)
    const glowCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    let glowTex: THREE.CanvasTexture | null = null;
    if (glowCanvas) {
      glowCanvas.width = 64; glowCanvas.height = 64;
      const gctx = glowCanvas.getContext('2d')!;
      const gr = gctx.createRadialGradient(32, 32, 2, 32, 32, 30);
      gr.addColorStop(0, 'rgba(255,255,255,0.45)');
      gr.addColorStop(0.5, 'rgba(255,255,255,0.14)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      gctx.fillStyle = gr; gctx.fillRect(0, 0, 64, 64);
      glowTex = new THREE.CanvasTexture(glowCanvas);
    }
    this.lampGlowMat = new THREE.MeshBasicMaterial({
      color: 0xff2a18,
      map: glowTex ?? undefined,
      transparent: true,
      opacity: glowTex ? 0.55 : 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.55), this.lampGlowMat);
    halo.position.z = -0.008;
    lampGroup.add(halo, housing, bezel, this.lamp);
    const sideSign = opts.lampSide === 'left' ? -1 : 1;
    const faceSign = opts.lampFace ?? 1;
    const ly = opts.lampY ?? h + 0.22;
    if (opts.normal === 'x') {
      const zOff = (w / 2 + fw + 0.16) * (faceSign > 0 ? -sideSign : sideSign);
      lampGroup.position.set(opts.cx + faceSign * 0.155, ly, opts.cz + zOff);
      lampGroup.rotation.y = faceSign > 0 ? Math.PI / 2 : -Math.PI / 2;
    } else {
      const xOff = (w / 2 + fw + 0.16) * (faceSign > 0 ? sideSign : -sideSign);
      lampGroup.position.set(opts.cx + xOff, ly, opts.cz + faceSign * 0.155);
      lampGroup.rotation.y = faceSign > 0 ? 0 : Math.PI;
    }
    if (!opts.hideLamp) this.group.add(lampGroup);
    this.updateLamp();
  }

  updateLamp(): void {
    if (!this.powered) {
      this.lampMat.emissive.setHex(0x000000);
      this.lampMat.emissiveIntensity = 0;
      this.lampGlowMat.opacity = 0;
      return;
    }
    const c = this.locked
      ? (this.awaitingApproval ? 0xffb824 : 0xff2a18)
      : 0x28ff78;
    this.lampMat.emissive.setHex(c);
    this.lampMat.emissiveIntensity = 2.0;
    this.lampGlowMat.color.setHex(c);
    this.lampGlowMat.opacity = this.lampGlowMat.map ? 0.52 : 0;
  }

  setPowered(v: boolean): void { this.powered = v; this.updateLamp(); }
  setAwaitingApproval(v: boolean): void { this.awaitingApproval = v; this.updateLamp(); }
  setLocked(v: boolean): void { this.locked = v; if (v) this.target = 0; this.updateLamp(); }
  command(open: boolean): void {
    if (this.locked && open) return;
    if ((open ? 1 : 0) !== this.target) { this.target = open ? 1 : 0; this.onMove?.(open); }
    this.updateLamp();
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry) m.geometry.dispose();
    });
    this.lampMat.dispose();
    this.lampGlowMat.map?.dispose();
    this.lampGlowMat.dispose();
    for (const m of this.ownedMats) m.dispose();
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
    this.panel.position.y = this.baseY + this.open * (this.opts.height + 0.06);
    this.collider.enabled = this.open < 0.85;
  }
}
