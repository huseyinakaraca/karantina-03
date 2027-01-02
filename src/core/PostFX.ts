import * as THREE from 'three';
import {
  BlendFunction,
  BloomEffect,
  BrightnessContrastEffect,
  Effect,
  EffectComposer,
  EffectPass,
  HueSaturationEffect,
  NormalPass,
  RenderPass,
  SSAOEffect,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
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
  // Keep compiled passes while releasing full-size targets of inactive profiles.
  private readonly standby = new Map<PostFxMode, EffectComposer>();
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

    if (this.scene !== scene || this.camera !== camera) {
      this.dispose();
    } else if (this.composer) {
      this.composer.setSize(64, 64, false);
      this.standby.set(this.mode, this.composer);
      this.composer = null;
    }
    this.scene = scene;
    this.camera = camera;
    this.mode = nextMode;

    if (nextMode === 'off') return;
    const cached = this.standby.get(nextMode);
    if (cached) {
      this.standby.delete(nextMode);
      this.composer = cached;
      return;
    }

    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;

    // HDR (HalfFloatType) tamponu: emissiveIntensity > 1 olan lambaların Bloom'da parlamasını sağlar.
    // N8AOPostPass WebGL2/D3D11 derinlik okumasında bozulma yapmasın diye multisampling=0 tutulur.
    const composer = new EffectComposer(this.renderer, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: 0,
    });

    composer.addPass(new RenderPass(scene, camera));

    let ssao: SSAOEffect | null = null;
    if (nextMode === 'high') {
      const normalPass = new NormalPass(scene, camera);
      composer.addPass(normalPass);
      ssao = new SSAOEffect(camera, normalPass.texture, {
        blendFunction: BlendFunction.MULTIPLY,
        samples: 16,
        rings: 4,
        radius: 0.14,
        intensity: 1.4,
        luminanceInfluence: 0.55,
        bias: 0.035,
        worldDistanceThreshold: 22,
        worldDistanceFalloff: 4,
        worldProximityThreshold: 0.6,
        worldProximityFalloff: 0.25,
      });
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

    if (ssao) {
      composer.addPass(
        new EffectPass(camera, ssao, bloom, colorContrast, colorGrade, vignette, toneMapping),
      );
    } else {
      composer.addPass(
        new EffectPass(camera, bloom, colorContrast, colorGrade, vignette, toneMapping),
      );
    }
    composer.setSize(w, h, false);
    this.composer = composer;
  }

  setSize(width: number, height: number): void {
    if (!this.composer) return;
    this.composer.setSize(width, height, false);
  }

  getInputBuffer(): THREE.WebGLRenderTarget | null {
    return this.composer?.inputBuffer ?? null;
  }

  /** EffectComposer shader'larını açılışta tek seferde ısıtır. */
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
    for (const composer of this.standby.values()) composer.dispose();
    this.standby.clear();
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
  }
}
