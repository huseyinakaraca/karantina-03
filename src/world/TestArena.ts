import * as THREE from 'three';
import { Materials, boxGeo } from '../assets/Materials';
import { radialSpriteTexture, signTexture } from '../assets/ProceduralTextures';
import { CollisionWorld, ColliderTag } from '../physics/Colliders';
import { NavGrid } from '../physics/Nav';
import { Infected, InfectedType } from '../enemies/Infected';
import type { Door } from './Door';
import type { Interactable, LevelEvents } from './Level';

interface Particle {
  mesh: THREE.Sprite;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

/**
 * Yalnızca geliştirme modunda (import.meta.env.DEV) açılan silah & düşman karşılaştırma test alanı.
 * Level ile aynı ortak arayüzü sağlar.
 */
export class TestArena {
  readonly scene = new THREE.Scene();
  readonly world = new CollisionWorld();
  readonly nav: NavGrid;
  readonly doors: Door[] = [];
  readonly interactables: Interactable[] = [];
  infected: Infected[] = [];

  terminalUsed = true;
  powerOn = true;
  readonly genPos = new THREE.Vector3(0, 1.4, -10);
  readonly securityDoor = { locked: false, open: 1 };
  readonly maintenanceDoor = { locked: false, open: 1 };

  private particles: Particle[] = [];
  private dustTex: THREE.CanvasTexture;
  private bloodTex: THREE.CanvasTexture;
  private sparkTex: THREE.CanvasTexture;

  constructor(
    private mats: Materials,
    private events: LevelEvents & { onRefillAmmo?(): void; onRespawnEnemies?(): void },
    private doctorCompare4x = false,
  ) {
    this.scene.background = new THREE.Color(0x0c1316);
    this.scene.fog = new THREE.FogExp2(0x0c1316, 0.022);

    this.dustTex = radialSpriteTexture('rgba(190,200,205,0.85)', 'rgba(120,130,135,0)', 'rgba(155,165,170,0.45)');
    this.bloodTex = radialSpriteTexture('rgba(130,10,14,0.95)', 'rgba(50,3,5,0)', 'rgba(95,8,12,0.58)');
    this.sparkTex = radialSpriteTexture('rgba(255,240,180,1)', 'rgba(255,140,30,0)', 'rgba(255,175,65,0.65)');

    // İyi aydınlatılmış poligon
    this.scene.add(new THREE.HemisphereLight(0xaac4d0, 0x262c2e, 1.05));
    const dir = new THREE.DirectionalLight(0xfff4e0, 1.2);
    dir.position.set(5, 10, 6);
    this.scene.add(dir);

    const W = 22, D = 18, H = 4.6, T = 0.25;
    this.decor(0, -0.05, -2, W + 0.4, 0.1, D + 0.4, mats.floor, 0.25);
    this.decor(0, H + 0.05, -2, W + 0.4, 0.1, D + 0.4, mats.concrete, 0.25);
    this.solid(0, H / 2, -11, W + 0.4, H, T, mats.concreteBlock);
    this.solid(0, H / 2, 7, W + 0.4, H, T, mats.concrete);
    this.solid(-11, H / 2, -2, T, H, D + 0.4, mats.concrete);
    this.solid(11, H / 2, -2, T, H, D + 0.4, mats.concrete);

    // Mesafe şeritleri (5m / 10m / 15m)
    for (const z of [0, -4, -8]) {
      this.decor(0, 0.008, z, W - 2, 0.01, 0.1, mats.lineYellow);
    }
    this.decor(0, 0.008, -1.5, 0.12, 0.01, 14, mats.lineWhite);

    // Tavan lambaları
    for (const lx of [-6, 0, 6]) {
      const l = new THREE.PointLight(0xeef6ff, 8, 18, 1.5);
      l.position.set(lx, H - 0.35, -3);
      this.scene.add(l);
      const fix = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.26), new THREE.MeshBasicMaterial({ color: 0xeef6ff }));
      fix.position.set(lx, H - 0.06, -3);
      this.scene.add(fix);
    }

    // Siper duvarı (duvar arkasından hasar testi için sol kenarda)
    this.solid(-7.5, 1.15, -2.8, 3.2, 2.3, 0.4, mats.steel, 'wall');
    this.sign(-7.5, 2.75, -2.55, 0, 'SİPER TESTİ', 'DUVAR ARKASINDAN HASAR ENGELİ', '#132122', '#70e8c0', 2.2, 0.42);

    // Tür tabelaları
    const lanes: [number, string, string, string][] = [
      [-4.2, 'YAVAŞ', '100 HP · YÜRÜR', '#6dffb0'],
      [-1.4, 'HIZLI', '70 HP · KOŞAR', '#ff8855'],
      [1.4, 'DAYANIKLI', '240 HP · AĞIR', '#88ccff'],
      [4.2, 'ÇIĞLIKÇI', '115 HP · VURULUNCA SUSAR', '#ff4e36'],
    ];
    for (const [x, t, sub, fg] of lanes) {
      this.sign(x, 3.1, -10.8, 0, t, sub, '#121b1d', fg, 2.4, 0.56);
    }

    // Etkileşimli mühimmat ikmal masası
    this.solid(4.2, 0.45, 2.5, 1.2, 0.9, 0.7, mats.steelDark, 'prop');
    const ammoVisual = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.3), new THREE.MeshStandardMaterial({ color: 0x35502c, emissive: 0x558822, emissiveIntensity: 0.35 }));
    ammoVisual.position.set(4.2, 1.02, 2.5);
    this.scene.add(ammoVisual);
    this.interactables.push({
      id: 'arena_ammo',
      label: '[E] Tüm Silahları Doldur',
      pos: new THREE.Vector3(4.2, 1.1, 2.5),
      radius: 2.4,
      used: false,
      enabled: true,
      onUse: () => {
        this.events.onRefillAmmo?.();
        const it = this.interactables.find((i) => i.id === 'arena_ammo');
        if (it) it.used = false;
      },
    });

    // Enfekte yeniden canlandırma konsolu
    this.solid(-4.2, 0.45, 2.5, 1.2, 0.9, 0.7, mats.steelDark, 'prop');
    const btnVis = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.2, 0.26), new THREE.MeshStandardMaterial({ color: 0x88221c, emissive: 0xff3822, emissiveIntensity: 0.6 }));
    btnVis.position.set(-4.2, 1.0, 2.5);
    this.scene.add(btnVis);
    this.interactables.push({
      id: 'arena_respawn',
      label: '[E] Enfekteleri Yeniden Canlandır',
      pos: new THREE.Vector3(-4.2, 1.1, 2.5),
      radius: 2.4,
      used: false,
      enabled: true,
      onUse: () => {
        this.respawnEnemies();
        this.events.onRespawnEnemies?.();
        const it = this.interactables.find((i) => i.id === 'arena_respawn');
        if (it) it.used = false;
      },
    });

    this.nav = new NavGrid(this.world, -11.5, -11.5, 11.5, 7.5, 0.4, 0.4, ['door', 'glass']);
    this.respawnEnemies();
  }

  private solid(cx: number, cy: number, cz: number, w: number, h: number, d: number, mat: THREE.Material, tag: ColliderTag = 'wall'): void {
    const m = new THREE.Mesh(boxGeo(w, h, d, 0.5), mat);
    m.position.set(cx, cy, cz);
    m.receiveShadow = true;
    this.scene.add(m);
    this.world.add([cx - w / 2, cy - h / 2, cz - d / 2], [cx + w / 2, cy + h / 2, cz + d / 2], tag);
  }

  private decor(cx: number, cy: number, cz: number, w: number, h: number, d: number, mat: THREE.Material, tile = 0.5): void {
    const m = new THREE.Mesh(boxGeo(w, h, d, tile), mat);
    m.position.set(cx, cy, cz);
    m.receiveShadow = true;
    this.scene.add(m);
  }

  private sign(x: number, y: number, z: number, ry: number, title: string, sub: string, bg: string, fg: string, w = 2.0, h = 0.5): void {
    const tex = signTexture(title, sub, { bg, fg, border: fg });
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: new THREE.Color(fg), emissiveMap: tex, emissiveIntensity: 0.35, roughness: 0.4 });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    face.position.set(x, y, z);
    face.rotation.y = ry;
    this.scene.add(face);
  }

  respawnEnemies(): void {
    for (const inf of this.infected) this.scene.remove(inf.root);
    this.infected = [];
    const defs: [number, number, InfectedType][] = this.doctorCompare4x
      ? [
          [-4.2, -7.8, 'slow'],
          [-1.4, -7.8, 'slow'],
          [1.4, -7.8, 'slow'],
          [4.2, -7.8, 'slow'],
        ]
      : [
          [-4.2, -7.8, 'slow'],
          [-1.4, -7.8, 'fast'],
          [1.4, -7.8, 'heavy'],
          [4.2, -7.8, 'screamer'],
        ];
    defs.forEach(([x, z, t], i) => {
      const inf = new Infected(i, x, z, Math.PI, i % 3, t); // Oyuncuya (+Z) bakar
      this.infected.push(inf);
      this.scene.add(inf.root);
    });
  }

  attachGlbToAll(): void {
    for (const inf of this.infected) inf.tryAttachGlb();
  }

  wakeAllInfected(): void {
    for (const inf of this.infected) inf.wake(0);
  }

  spawnImpact(pos: THREE.Vector3, kind: 'wall' | 'blood'): void {
    const count = kind === 'blood' ? 10 : 6;
    const tex = kind === 'blood' ? this.bloodTex : Math.random() < 0.5 ? this.sparkTex : this.dustTex;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.95 });
      const s = new THREE.Sprite(mat);
      s.scale.setScalar(kind === 'blood' ? 0.14 : 0.08);
      s.position.copy(pos);
      this.scene.add(s);
      this.particles.push({
        mesh: s,
        vel: new THREE.Vector3((Math.random() - 0.5) * 3.2, 0.6 + Math.random() * 2.2, (Math.random() - 0.5) * 3.2),
        life: 0.35 + Math.random() * 0.2,
        maxLife: 0.55,
      });
    }
  }

  update(dt: number, _time: number, _actors: { x: number; z: number }[]): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.vel.y -= 8.5 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.material.opacity = Math.max(0, p.life / p.maxLife);
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
      }
    }
  }

  inExitZone(_x: number, _z: number): boolean {
    return false;
  }

  dispose(): void {
    for (const p of this.particles) { this.scene.remove(p.mesh); p.mesh.material.dispose(); }
    this.particles = [];
  }
}
