import * as THREE from 'three';
import { Body, CollisionWorld, makeBody } from '../physics/Colliders';
import type { Vec2 } from '../physics/Nav';
import type { Input } from '../core/Input';

export interface PlayerCallbacks {
  onFootstep(run: boolean, crouch: boolean): void;
  onLand(): void;
  onJump(): void;
  onFlashlightToggle(on: boolean): void;
}

export class Player {
  readonly body: Body;
  readonly maxHp = 100;
  readonly maxArmor = 50;
  readonly maxStamina = 100;
  hp = 100;
  armor = 0;
  stamina = 100;
  exhausted = false;
  private staminaRegenDelay = 0;
  yaw = 0;   // 0 = -Z yönüne bakar
  pitch = 0;
  vx = 0;
  vz = 0;

  crouching = false;
  sprinting = false;
  ads = false;
  flashlightOn = true;
  hurtFlash = 0;
  shake = 0;
  bobPhase = 0;
  private lastBobHalf = 0;
  private eyeHeight = 1.62;
  private wasGrounded = true;
  private currentFov = 78;
  private swayYaw = 0;
  private swayPitch = 0;
  speedNorm = 0;

  constructor(startX: number, startZ: number, startYaw = 0) {
    this.body = makeBody(startX, 0, startZ, 0.34, 1.8);
    this.yaw = startYaw;
  }

  get alive(): boolean { return this.hp > 0; }
  get x(): number { return this.body.x; }
  get y(): number { return this.body.y; }
  get z(): number { return this.body.z; }
  get eyeY(): number { return this.body.y + this.eyeHeight; }
  get lookLag(): { x: number; y: number } { return { x: this.swayYaw, y: this.swayPitch }; }

  reset(x: number, z: number, yaw: number, baseFov: number): void {
    this.body.x = x; this.body.y = 0; this.body.z = z; this.body.vy = 0;
    this.body.height = 1.8; this.body.grounded = true;
    this.vx = 0; this.vz = 0;
    this.yaw = yaw; this.pitch = 0;
    this.hp = this.maxHp;
    this.armor = 0;
    this.stamina = this.maxStamina;
    this.exhausted = false;
    this.staminaRegenDelay = 0;
    this.crouching = false; this.sprinting = false; this.ads = false;
    this.flashlightOn = true;
    this.hurtFlash = 0; this.shake = 0; this.bobPhase = 0; this.lastBobHalf = 0;
    this.eyeHeight = 1.62; this.wasGrounded = true;
    this.currentFov = baseFov;
    this.swayYaw = 0; this.swayPitch = 0; this.speedNorm = 0;
  }

  damage(amount: number, _from?: Vec2): void {
    if (!this.alive) return;
    let remaining = amount;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, remaining * 0.6);
      this.armor = Math.max(0, this.armor - absorbed);
      remaining -= absorbed;
    }
    this.hp = Math.max(0, this.hp - remaining);
    this.hurtFlash = Math.min(1, this.hurtFlash + 0.75);
    this.shake = Math.min(1, this.shake + 0.55);
  }

  heal(amount: number): boolean {
    if (!this.alive || this.hp >= this.maxHp) return false;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    return true;
  }

  addArmor(amount: number): boolean {
    if (!this.alive || this.armor >= this.maxArmor) return false;
    this.armor = Math.min(this.maxArmor, this.armor + amount);
    return true;
  }

  applyLook(dx: number, dy: number, sensitivity: number): { dYaw: number; dPitch: number } {
    if (!this.alive) return { dYaw: 0, dPitch: 0 };
    const mult = this.ads ? 0.55 : 1;
    const scale = 0.0021 * sensitivity * mult;
    const clampedDy = Math.max(-220, Math.min(220, dy));
    const dYaw = -dx * scale;
    const prevPitch = this.pitch;
    this.yaw += dYaw;
    this.pitch = Math.max(-1.48, Math.min(1.48, this.pitch - clampedDy * scale));
    const dPitch = this.pitch - prevPitch;
    this.swayYaw = THREE.MathUtils.clamp(this.swayYaw - dx * 0.00042, -0.036, 0.036);
    this.swayPitch = THREE.MathUtils.clamp(this.swayPitch - clampedDy * 0.00042, -0.03, 0.03);
    return { dYaw, dPitch };
  }

  update(
    dt: number,
    input: Input,
    world: CollisionWorld,
    baseFov: number,
    cb: PlayerCallbacks,
    opts?: { blockSprint?: boolean; adsFovDelta?: number },
  ): void {
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.9);
    this.shake = Math.max(0, this.shake - dt * 3.4);
    this.swayYaw *= Math.exp(-12 * dt);
    this.swayPitch *= Math.exp(-12 * dt);

    if (!this.alive) {
      this.vx *= Math.exp(-8 * dt);
      this.vz *= Math.exp(-8 * dt);
      world.stepBody(this.body, this.vx * dt, this.vz * dt, dt);
      this.eyeHeight = THREE.MathUtils.lerp(this.eyeHeight, 0.35, 1 - Math.exp(-5 * dt));
      return;
    }

    if (input.hit('KeyF')) {
      this.flashlightOn = !this.flashlightOn;
      cb.onFlashlightToggle(this.flashlightOn);
    }

    // Çömelme
    const wantCrouch = input.down('ControlLeft') || input.down('ControlRight') || input.down('KeyC');
    if (wantCrouch) {
      this.crouching = true;
      this.body.height = 1.2;
    } else if (this.crouching && world.canOccupy(this.body, 1.8)) {
      this.crouching = false;
      this.body.height = 1.8;
    }
    const targetEye = this.crouching ? 1.05 : 1.62;
    this.eyeHeight += (targetEye - this.eyeHeight) * (1 - Math.exp(-12 * dt));

    // Giriş yönü
    let moveF = 0, moveR = 0;
    if (input.down('KeyW') || input.down('ArrowUp')) moveF += 1;
    if (input.down('KeyS') || input.down('ArrowDown')) moveF -= 1;
    if (input.down('KeyD') || input.down('ArrowRight')) moveR += 1;
    if (input.down('KeyA') || input.down('ArrowLeft')) moveR -= 1;
    const len = Math.hypot(moveF, moveR);
    if (len > 1) { moveF /= len; moveR /= len; }

    this.ads = input.mouseDown(2);
    const wantsSprint =
      (input.down('ShiftLeft') || input.down('ShiftRight')) &&
      moveF > 0.2 &&
      !this.crouching &&
      !this.ads &&
      !opts?.blockSprint;

    if (wantsSprint && !this.exhausted && this.stamina > 0) {
      this.sprinting = true;
      this.stamina = Math.max(0, this.stamina - 24 * dt);
      this.staminaRegenDelay = 0.75;
      if (this.stamina <= 0) {
        this.exhausted = true;
        this.sprinting = false;
      }
    } else {
      this.sprinting = false;
      if (this.staminaRegenDelay > 0) {
        this.staminaRegenDelay = Math.max(0, this.staminaRegenDelay - dt);
      } else {
        this.stamina = Math.min(this.maxStamina, this.stamina + 18 * dt);
        if (this.exhausted && this.stamina >= 20) this.exhausted = false;
      }
    }

    const maxSpeed = this.crouching ? 2.2 : this.ads ? 2.6 : this.sprinting ? 6.4 : 4.2;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const wishX = (fx * moveF + rx * moveR) * maxSpeed;
    const wishZ = (fz * moveF + rz * moveR) * maxSpeed;

    const hasInput = len > 0.01;
    const rate = this.body.grounded ? (hasInput ? 38 : 28) : 10;
    const k = 1 - Math.exp(-rate * dt);
    this.vx += (wishX - this.vx) * k;
    this.vz += (wishZ - this.vz) * k;

    // Zıplama
    if (input.hit('Space') && this.body.grounded) {
      this.body.vy = 7.4;
      this.body.grounded = false;
      cb.onJump();
    }

    world.stepBody(this.body, this.vx * dt, this.vz * dt, dt);

    if (!this.wasGrounded && this.body.grounded) cb.onLand();
    this.wasGrounded = this.body.grounded;

    // Yürüme sallanması + ayak sesi
    const horizSpeed = Math.hypot(this.vx, this.vz);
    this.speedNorm = Math.min(1, horizSpeed / 6.4);
    if (this.body.grounded && horizSpeed > 0.5) {
      const freq = this.sprinting ? 12.2 : this.crouching ? 6.8 : 9.0;
      this.bobPhase += dt * freq * Math.min(1.15, horizSpeed / maxSpeed + 0.15);
      const half = Math.floor(this.bobPhase / Math.PI);
      if (half !== this.lastBobHalf) {
        this.lastBobHalf = half;
        cb.onFootstep(this.sprinting, this.crouching);
      }
    }

    // FOV geçişi
    const adsDelta = opts?.adsFovDelta ?? -15;
    const targetFov = baseFov + (this.ads ? adsDelta : this.sprinting && horizSpeed > 3.5 ? 5 : 0);
    this.currentFov += (targetFov - this.currentFov) * (1 - Math.exp(-10 * dt));
  }

  applyCamera(cam: THREE.PerspectiveCamera, time: number, recoilPitch = 0, recoilYaw = 0, shakeScale = 1): void {
    const ss = Math.max(0, Math.min(1, shakeScale));
    const bobAmp = this.body.grounded ? Math.min(1, this.speedNorm * 1.4) * (this.crouching ? 0.018 : this.sprinting ? 0.055 : 0.032) : 0;
    const bobScale = (this.ads ? 0.25 : 1) * ss;
    const bobY = Math.sin(this.bobPhase * 2) * bobAmp * 0.5 * bobScale;
    const bobX = Math.cos(this.bobPhase) * bobAmp * 0.35 * bobScale;
    const idleY = Math.sin(time * 1.5) * 0.003 * bobScale;
    const sh = this.shake * this.shake * 0.04 * ss;
    const sx = (Math.random() - 0.5) * sh;
    const sy = (Math.random() - 0.5) * sh;
    cam.position.set(this.body.x + bobX, this.eyeY + bobY + idleY, this.body.z);
    cam.rotation.order = 'YXZ';
    cam.rotation.y = this.yaw + recoilYaw + sx;
    cam.rotation.x = Math.max(-1.5, Math.min(1.5, this.pitch + recoilPitch + sy + (this.alive ? 0 : 0.18)));
    cam.rotation.z = this.alive ? -bobX * 0.22 : 0.55;
    if (Math.abs(cam.fov - this.currentFov) > 0.02) {
      cam.fov = this.currentFov;
      cam.updateProjectionMatrix();
    }
  }

  getForward(out = new THREE.Vector3(), recoilPitch = 0, recoilYaw = 0): THREE.Vector3 {
    const p = Math.max(-1.5, Math.min(1.5, this.pitch + recoilPitch));
    const y = this.yaw + recoilYaw;
    const cp = Math.cos(p);
    return out.set(-Math.sin(y) * cp, Math.sin(p), -Math.cos(y) * cp).normalize();
  }
}
