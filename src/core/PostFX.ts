import * as THREE from 'three';
import {
  BlendFunction,
  BloomEffect,
  BrightnessContrastEffect,
  Effect,
  EffectComposer,
  EffectPass,
  HueSaturationEffect,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import type { EffectsQuality, GraphicsProfile } from '../save/Save';

export type PostFxMode = 'off' | 'medium' | 'high';

/**
 * BloomEffect (mipmapBlur) öncesi HalfFloatType (float16) tamponundaki
 * NaN / Infinity / negatif değerleri sıfırlar ve sonlu HDR parlamayı 12.0 ile sınırlar.
 */
class HdrSanitizeEffect extends Effect {
  constructor() {
    super(
      'HdrSanitizeEffect',
      `
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec3 c = inputColor.rgb;
        c.r = (c.r >= 0.0 && c.r <= 65000.0) ? min(c.r, 12.0) : 0.0;
        c.g = (c.g >= 0.0 && c.g <= 65000.0) ? min(c.g, 12.0) : 0.0;
        c.b = (c.b >= 0.0 && c.b <= 65000.0) ? min(c.b, 12.0) : 0.0;
        outputColor = vec4(c, inputColor.a);
      }
      `,
      { blendFunction: BlendFunction.SET },
    );
  }
}

/**
 * Grafik profiline bağlı Post-Processing yöneticisi:
 * - low: kapalı (doğrudan WebGLRenderer)
 * - medium: Bloom + Vignette + Color Grading + ACES Filmic Tone Mapping
 * - high: medium + N8AO temas gölgesi (SSAO)
 */
export class PostFX {
  private composer: EffectComposer | null = null;
  private aoPass: N8AOPostPass | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.Camera | null = null;
  private mode: PostFxMode = 'off';

  constructor(private renderer: THREE.WebGLRenderer) {}

  get activeMode(): PostFxMode {
    return this.mode;
  }

  get enabled(): boolean {
    return this.mode !== 'off' && this.composer !== null;
  }

  static resolveMode(profile: GraphicsProfile, effectsQuality: EffectsQuality): PostFxMode {
    if (profile === 'low') return 'off';
    if (profile === 'high') return 'high';
    if (profile === 'medium') return 'medium';
    // custom profilde effectsQuality belirler
    return effectsQuality === 'low' ? 'off' : effectsQuality === 'high' ? 'high' : 'medium';
  }

  configure(
    scene: THREE.Scene,
    camera: THREE.Camera,
    profile: GraphicsProfile,
    effectsQuality: EffectsQuality,
  ): void {
    const nextMode = PostFX.resolveMode(profile, effectsQuality);
    if (nextMode === this.mode && this.scene === scene && this.camera === camera) {
      return;
    }

    this.dispose();
    this.scene = scene;
    this.camera = camera;
    this.mode = nextMode;

    if (nextMode === 'off') return;

    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;

    // HDR (HalfFloatType) tamponu: emissiveIntensity > 1 olan lambaların Bloom'da parlamasını sağlar
    const composer = new EffectComposer(this.renderer, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: nextMode === 'high' ? 2 : 0,
    });

    composer.addPass(new RenderPass(scene, camera));

    if (nextMode === 'high') {
      const aoPass = new N8AOPostPass(scene, camera, w, h);
      aoPass.setQualityMode('Low');
      aoPass.configuration.aoRadius = 1.45;
      aoPass.configuration.distanceFalloff = 0.85;
      aoPass.configuration.intensity = 2.1;
      aoPass.configuration.halfRes = true;
      aoPass.configuration.color = new THREE.Color(0x05090d);
      composer.addPass(aoPass);
      this.aoPass = aoPass;
    }

    const bloom = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: 0.92,
      luminanceSmoothing: 0.28,
      intensity: 0.42,
      radius: 0.62,
    });

    const colorContrast = new BrightnessContrastEffect({
      brightness: 0.0,
      contrast: 0.06,
    });

    const colorGrade = new HueSaturationEffect({
      hue: -0.02,
      saturation: 0.06,
    });

    const vignette = new VignetteEffect({
      eskil: false,
      offset: 0.32,
      darkness: 0.42,
    });

    const toneMapping = new ToneMappingEffect({
      mode: ToneMappingMode.ACES_FILMIC,
    });

    // Bloom mipmapBlur piramidi NaN/Infinity yaymasın diye HDR tamponunu temizle
    composer.addPass(new EffectPass(camera, new HdrSanitizeEffect()));

    composer.addPass(
      new EffectPass(camera, bloom, colorContrast, colorGrade, vignette, toneMapping),
    );
    composer.setSize(w, h, false);
    this.composer = composer;
  }

  setSize(width: number, height: number): void {
    if (!this.composer) return;
    this.composer.setSize(width, height, false);
    this.aoPass?.setSize(width, height);
  }

  getInputBuffer(): THREE.WebGLRenderTarget | null {
    return this.composer?.inputBuffer ?? null;
  }

  /** EffectComposer (RenderPass + N8AO + EffectPass) shader'larını açılışta tek seferde ısıtır. */
  warmup(): void {
    if (!this.composer || this.mode === 'off') return;
    const prevShadowAuto = this.renderer.shadowMap.autoUpdate;
    this.renderer.shadowMap.autoUpdate = false;
    try {
      this.composer.render(0);
    } finally {
      this.renderer.shadowMap.autoUpdate = prevShadowAuto;
    }
  }

  render(dt?: number): void {
    if (this.composer && this.mode !== 'off') {
      this.composer.render(dt);
    } else if (this.scene && this.camera) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose(): void {
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    this.aoPass = null;
  }
}
