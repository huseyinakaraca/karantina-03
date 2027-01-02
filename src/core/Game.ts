import * as THREE from 'three';
import { Materials } from '../assets/Materials';
import { AudioEngine } from '../audio/Audio';
import { Input } from './Input';
import { Player } from '../player/Player';
import { WeaponManager } from '../weapons/WeaponManager';
import type { WeaponId } from '../weapons/Weapon';
import { WeaponView } from '../weapons/WeaponView';
import { getLoadedWeaponGlbCount, isWeaponGlbLoaded, preloadAllWeaponGlbs } from '../weapons/WeaponGlbLoader';
import { getLoadedGeneratorPropCount, preloadGeneratorProps } from '../world/GeneratorPropsLoader';
import { preloadMaintenanceProps } from '../world/MaintenancePropsLoader';
import { RecoilSystem } from '../weapons/Recoil';
import { Interactable, Level, LevelEvents } from '../world/Level';
import { TestArena } from '../world/TestArena';
import { LookdevEvac } from '../world/LookdevEvac';
import { HUD, ScreenMode } from '../ui/HUD';
import { Minimap } from '../ui/Minimap';
import { PostFX } from './PostFX';
import {
  applyGraphicsPreset, CHECKPOINT_KEY, CheckpointId, CheckpointSave, clearCheckpoint, FpsLimit, GraphicsProfile, loadCheckpoint, PLAYTEST_CHECKPOINT_KEY, loadSettings, saveCheckpoint, saveSettings, Settings,
} from '../save/Save';
import { isPlaytestSearch, PlaytestTracker } from '../save/Playtest';
import { Infected, WorldCtx } from '../enemies/Infected';
import { isInfectedGlbLoaded, preloadInfectedModel, setLegacyDoctorMode } from '../enemies/InfectedModelLoader';
import {
  DataCenterChoice,
  getCurrentChapter,
  getEndingSummary,
  getShortObjective,
  getTargetPersonnel,
} from './Campaign';

const FIXED_DT = 1 / 60;
type ActiveWorld = Level | TestArena | LookdevEvac;

export class Game {
  private renderer: THREE.WebGLRenderer;
  private postFx: PostFX;
  private rendererName = 'unknown';
  private camera: THREE.PerspectiveCamera;
  private mats!: Materials;
  private audio = new AudioEngine();
  private input: Input;
  private settings: Settings;
  private hud: HUD;
  private level!: ActiveWorld;
  private isArena = false;
  private minimap: Minimap;
  private isLookdev = false;
  private isPlaytest = false;
  private playtest = new PlaytestTracker();
  private ready = false;
  private loadTimings = { texturesMs: 0, sceneMs: 0, glbMs: 0, shaderCompileMs: 0, totalMs: 0 };
  private player!: Player;
  private weapons = new WeaponManager();
  private recoil = new RecoilSystem();
  private weaponView!: WeaponView;
  private forceAds = false;
  private flashlight!: THREE.SpotLight;
  private flashTarget!: THREE.Object3D;

  private mode: ScreenMode = 'loading';
  private objective = 'Güvenlik terminalini incele';
  private elapsed = 0;
  private kills = 0;
  private time = 0;
  private acc = 0;
  private lastTs = 0;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private fps = 60;
  private frameMs = 16.6;
  private lastRenderCpuMs = 0;
  private lastSimCpuMs = 0;
  private lastOnUseMs = 0;
  private recentFrameSamples: { t: number; ms: number }[] = [];
  private recent5sMs: number[] = [];
  private worst10sMs = 16.6;
  private nextFrameDueMs = 0;
  private dynamicScaleOffset = 0;
  private autoResTimer = 0;
  private autoResGoodStreak = 0;
  private autoResSumMs = 0;
  private autoResFrames = 0;
  private activeSpikeName = '';
  private activeSpikePeakMs = 0;
  private activeSpikeUntil = 0;
  private lastInteractionEvent: { name: string; peakMs: number } | null = null;
  private lockWanted = false;
  private lockRequestedAt = 0;
  private pendingShotTimer = 0;
  private pendingShotWeaponId: WeaponId | null = null;
  private displayedInteractable: Interactable | null = null;
  private inputStats = {
    ePressed: 0,
    eTargetMatched: 0,
    eCompleted: 0,
    pistolClicks: 0,
    pistolShots: 0,
    pistolBufferedShots: 0,
    pistolDropped: { switching: 0, cooldown: 0, reloading: 0, empty: 0, unlocked: 0 },
    hitchesOver100ms: [] as { name: string; ms: number }[],
  };
  private raf = 0;
  private shotBlockSprint = 0;
  private cinT = 0;
  private cinFinished = false;
  private cinSummary = '';
  private cinVec = new THREE.Vector3();

  constructor(private canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.settings = loadSettings();
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.postFx = new PostFX(this.renderer);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.renderer.shadowMap.enabled = this.settings.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    // Gerçek grafik işleyici bilgisini oku (SwiftShader vs donanım GPU ayrımı)
    const gl = this.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    this.rendererName = String(
      dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    );

    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.audio.setVolume(this.settings.volume);

    this.camera = new THREE.PerspectiveCamera(this.settings.fov, window.innerWidth / window.innerHeight, 0.05, 80);
    this.input = new Input(canvas);
    this.input.onLockChange = (locked) => {
      if (locked) {
        // Zafer, ölüm veya menü ekranındayken geç gelen kilit hemen bırakılır
        if (this.mode !== 'playing') {
          this.clearPendingShot();
          this.input.clearAll();
          this.input.unlock();
          return;
        }
        this.lockRequestedAt = 0;
        this.clearPendingShot();
        this.hud.setLockRetryPrompt(false);
        this.input.clearAll();
      } else if (this.mode === 'playing' && this.lockWanted) {
        this.pauseGame(false);
      }
    };
    this.input.onLockError = () => {
      if (this.mode === 'playing' && this.lockWanted) {
        this.pauseGame(true);
      }
    };
    this.input.onFocusLoss = () => {
      this.clearPendingShot();
      if (this.mode === 'playing') {
        this.pauseGame(false);
      }
    };

    const qs = new URLSearchParams(window.location.search);
    this.isPlaytest = isPlaytestSearch(window.location.search);

    this.minimap = new Minimap(uiRoot);
    this.hud = new HUD(uiRoot, this.settings, {
      playtestMode: this.isPlaytest,
      onStart: () => this.startGame(false),
      onContinue: () => this.continueFromCheckpoint(),
      onStartArena: () => this.startGame(true),
      onResume: () => this.resumeGame(),
      onRestart: () => this.restartGame(),
      onMenu: () => this.goToMenu(),
      onSettingsChange: (s) => this.applySettings(s),
      onSettingsPreview: (s) => {
        this.audio.setVolume(s.volume);
        this.renderer.toneMappingExposure = 1.25 * (s.brightness / 100);
      },
      onDataChoice: (choice) => this.handleDataCenterChoice(choice),
      onTerminalClose: () => this.closeDataCenterTerminal(),
      onDownloadReport: (fmt) => {
        if (this.playtest.downloadReport(fmt)) {
          this.hud.toast(`Test raporu indirildi (.${fmt})`, 2.4);
        }
      },
    });
    this.syncCheckpointButtons();

    const arenaParam = qs.get('arena');
    const startLookdev = qs.get('lookdev') === '1';
    const startArena = !startLookdev && import.meta.env.DEV && (arenaParam === '1' || arenaParam === 'doctor');
    const doctor4x = !startLookdev && import.meta.env.DEV && arenaParam === 'doctor';
    if (import.meta.env.DEV && qs.get('legacy') === '1') setLegacyDoctorMode(true);
    this.isLookdev = startLookdev;

    this.hud.setMode('loading');
    this.hud.setReady(false);
    window.addEventListener('resize', () => this.onResize());
    this.exposeDebug();
    this.lastTs = performance.now();
    this.raf = requestAnimationFrame((ts) => this.loop(ts));

    void this.bootAsync(maxAniso, startArena, doctor4x, startLookdev);
  }

  /** Ağır başlangıç işlerini (dokular, tesis, GLB, paralel shader derleme) kareler arasına bölerek yürütür. */
  private async bootAsync(maxAniso: number, startArena: boolean, doctor4x: boolean, startLookdev = false): Promise<void> {
    const tBoot = performance.now();
    // Ön planda bir sonraki çizim karesini bekler; sekme arka plandaysa setTimeout ile yüklemenin durmasını önler
    const yieldFrame = () =>
      new Promise<void>((r) => {
        let done = false;
        const go = () => { if (!done) { done = true; r(); } };
        requestAnimationFrame(go);
        setTimeout(go, 60);
      });

    // İlk yükleme ekranının hemen çizilmesi için bir kare bekle
    this.hud.setLoadingStage('Dokular hazırlanıyor...');
    await yieldFrame();

    const tTex = performance.now();
    this.mats = await Materials.createAsync(maxAniso, yieldFrame);
    this.mats.applyWeaponEnvMap(this.renderer);
    this.loadTimings.texturesMs = Math.round(performance.now() - tTex);

    this.hud.setLoadingStage('Tesis hazırlanıyor...');
    await yieldFrame();

    const tScene = performance.now();
    this.buildWorld(startArena, doctor4x, false, startLookdev);
    this.loadTimings.sceneMs = Math.round(performance.now() - tScene);

    this.hud.setLoadingStage('Karakterler yükleniyor...');
    await yieldFrame();

    const tGlb = performance.now();
    const [glbOk, wpnGlbStatus, genPropCount, maintPropCount, envTex] = await Promise.all([
      preloadInfectedModel('./models/infected.glb'),
      preloadAllWeaponGlbs(),
      preloadGeneratorProps(),
      preloadMaintenanceProps(),
      this.mats.loadSceneEnvironment(this.renderer),
      this.mats.waitPolyHaven(),
    ]);
    if (envTex && this.level) {
      this.level.scene.environment = envTex;
      this.level.scene.environmentIntensity = this.isLookdev ? 0.75 : 0.35;
    }
    if (glbOk && this.level) this.level.attachGlbToAll();
    if (genPropCount > 0 && this.level instanceof Level) this.level.attachGeneratorProps();
    if (maintPropCount > 0 && this.level instanceof Level) this.level.attachMaintenanceProps();
    if (Object.values(wpnGlbStatus).some(Boolean) && this.weaponView) {
      this.weaponView.attachWeaponGlbs();
      if (this.level instanceof Level) this.level.attachWeaponWorldModels();
    }
    this.loadTimings.glbMs = Math.round(performance.now() - tGlb);

    this.hud.setLoadingStage('Işıklar hazırlanıyor...');
    await yieldFrame();

    const tSh = performance.now();
    await this.precompileShadersAsync();
    this.loadTimings.shaderCompileMs = Math.round(performance.now() - tSh);

    this.loadTimings.totalMs = Math.round(performance.now() - tBoot);
    this.ready = true;
    this.hud.setReady(true);

    if (startArena || startLookdev) {
      this.mode = 'playing';
      this.lockWanted = false;
      this.hud.setMode('playing');
    } else {
      this.mode = 'menu';
      this.hud.setMode('menu');
    }
  }

  private buildWorld(arenaMode: boolean, doctor4x = false, compileSync = true, lookdevMode = false): void {
    this.isLookdev = lookdevMode;
    this.isArena = !lookdevMode && Boolean(import.meta.env.DEV && arenaMode);
    if (this.level) {
      this.weaponView?.dispose();
      this.level.dispose();
    }

    const events: LevelEvents = {
      onTerminalUsed: () => {
        this.audio.beep(true);
        if (this.level instanceof Level) {
          this.objective = getShortObjective(this.level.campaign);
          if (this.level.powerOn) {
            this.hud.toast('Depo geçiş izni onaylandı! Depo kapısı açıldı.', 3.6);
          } else {
            this.hud.toast('Depo geçiş izni kaydedildi! Kapıyı açmak için Bakım Geçidinden jeneratörü çalıştır.', 4.2);
          }
        } else {
          this.objective = 'Bakım geçidinden jeneratör odasına ulaş';
          this.hud.toast('Güç kesik! Bakım geçidinden jeneratörü çalıştır.', 4.0);
        }
      },
      onPowerOn: () => {
        this.audio.generatorStart(this.level.genPos);
        this.audio.powerSurge(this.level.genPos);
        this.audio.alarm({ x: 0, y: 2.5, z: -7 });
        if (this.level instanceof Level) {
          this.objective = getShortObjective(this.level.campaign);
          if (this.level.terminalUsed) {
            this.hud.toast('Jeneratör aktif! Güvenlik kapısının kilidi açıldı.', 4.2);
          } else {
            this.hud.toast('Jeneratör aktif! Depo kapısını açmak için güvenlik terminalinden geçiş izni ver.', 4.4);
          }
        } else {
          this.objective = 'Güvenlik noktasına dön ve depoya geç';
          this.hud.toast('Jeneratör aktif! Güvenlik kapısının kilidi açıldı.', 4.2);
        }
      },
      onLampOn: (pos) => this.audio.lampOn(pos),
      onAmmoPickup: (amount) => {
        // Evrensel mühimmat paketi (12 → 1x, 24 → 2x)
        const mult = amount >= 24 ? 2 : 1;
        this.weapons.addUniversalAmmo(mult);
        this.audio.pickup();
        this.hud.toast(`Mühimmat alındı (tüm silahlar +${mult === 2 ? '2' : '1'} şarjör)`, 2.2);
        if (this.level instanceof Level) {
          this.objective = getShortObjective(this.level.campaign);
        }
      },
      onMedkitPickup: (amount) => {
        if (!this.player.heal(amount)) {
          this.hud.toast('Sağlığın zaten tam.', 1.8);
          return false;
        }
        if (this.isPlaytest) this.playtest.recordMedkit();
        this.audio.pickup();
        this.hud.toast(`+${amount} sağlık yenilendi`, 2.0);
        return true;
      },
      onArmorPickup: (amount) => {
        if (!this.player.addArmor(amount)) {
          this.hud.toast('Zırhın zaten tam.', 1.8);
          return false;
        }
        if (this.isPlaytest) this.playtest.recordArmor();
        this.audio.pickup();
        this.hud.toast(`+${amount} zırh kuşanıldı`, 2.0);
        return true;
      },
      onWeaponPickup: (id) => {
        const idx = this.weapons.unlock(id);
        this.audio.pickup();
        if (idx >= 0) {
          this.weapons.select(idx);
          const name = this.weapons.weapons[idx].spec.name;
          if (this.isPlaytest) this.playtest.recordWeaponFound(name);
          this.hud.toast(`Yeni silah bulundu: ${name} (${idx + 1})`, 3.2);
        }
      },
      onDoorMove: (pos, open) => this.audio.door(pos, open),
      onBoomboxUse: (pos) => {
        this.audio.evacuationAnnouncement(pos);
        this.hud.toast(
          'TAHLİYE ANONSU — SEKTÖR-7: Biyolojik sızıntı doğrulandı. Tüm personel Depo ve Araştırma Kanadı üzerinden tahliye rampasına ilerlesin.',
          5.0,
        );
      },
      onResearchLogRead: () => {
        this.audio.beep(true);
        this.hud.toast(
          'KAYIT 07-B — SIZINTI RAPORU\nKrio-kapsül 04 soğutma arızası sonrası biyolojik etken havalandırmaya karıştı.\nDr. Arslan acil karantinayı başlattı; tahliye sistemi enfekteleri hatalı etiketliyor.',
          7.0,
        );
      },
      onElevatorCalled: () => {
        this.audio.alarm({ x: 1.8, y: 2.5, z: -37.5 });
        this.objective = 'Çığlıkçıyı aş, batı bakım katından tahliye alanına ulaş';
        this.hud.toast('Tahliye çağrıldı! Batı bakım kapısı açıldı — çığlıkçı yaklaşıyor!', 4.5);
      },
      onShortcutOpened: () => {
        this.audio.beep(true);
        this.hud.toast('Güvenlik noktasına dönen bakım kestirmesi açıldı.', 3.2);
      },
      onEvacDoorOpened: (route) => {
        if (this.isPlaytest) this.playtest.recordEvacRoute(route);
        if (route === 'loud') {
          this.audio.alarm({ x: 0, y: 3.0, z: -48.0 });
          this.objective = 'Yükleme kapısından yağmurlu tahliye rampasına çık!';
          this.hud.toast('YÜKLEME KAPISI AÇILDI! Alarm düşmanları uyardı — hızla çık!', 4.2);
        } else {
          this.audio.beep(true);
          this.objective = 'Sessiz bakım yolundan yağmurlu tahliye rampasına çık';
          this.hud.toast('Bakım geçidi sessizce açıldı — alarm tetiklenmedi.', 3.6);
        }
      },
      onStartEvacCinematic: () => {
        this.startEvacCinematic();
      },
      onCheckpointReached: (cpId) => {
        this.saveCurrentCheckpoint(cpId);
      },
      onCampaignNotice: (msg, dur) => {
        this.audio.beep(true);
        this.hud.toast(msg, dur ?? 3.4);
      },
      onOpenDataCenterTerminal: () => {
        this.openDataCenterTerminal();
      },
      onCampaignChanged: () => {
        if (this.level instanceof Level) {
          this.objective = getShortObjective(this.level.campaign);
          if (this.isPlaytest) this.playtest.setChapter(getCurrentChapter(this.level.campaign));
        }
      },
    };

    if (this.isLookdev) {
      this.level = new LookdevEvac(this.mats, events);
      this.player = new Player(0, -49.2, 0);
      this.objective = 'LOOKDEV — Yağmurlu Tahliye Rampası · Pompalı · Doktor (3 m)';
    } else if (this.isArena) {
      this.level = new TestArena(this.mats, {
        ...events,
        onRefillAmmo: () => {
          this.weapons.refillAll();
          this.audio.pickup();
          this.hud.toast('Tüm silahlar dolduruldu.', 2.0);
        },
        onRespawnEnemies: () => {
          this.audio.beep(true);
          this.hud.toast('Enfekteler yeniden canlandırıldı.', 2.0);
        },
      }, doctor4x);
      this.player = new Player(0, 2.2, 0);
      this.objective = 'DEV TEST ALANI — 1–4 Silah Değiştir · E İkmal';
    } else {
      this.level = new Level(this.mats, events);
      this.player = new Player(0, 2.2, 0);
      this.objective = 'Güvenlik terminalini incele';
    }

    if (this.mats.sceneEnvMap) {
      this.level.scene.environment = this.mats.sceneEnvMap;
      this.level.scene.environmentIntensity = this.isLookdev ? 0.75 : 0.35;
    }

    this.level.attachGlbToAll();
    this.minimap.setLevel(this.level as any);
    // Ana senaryoda yalnızca tabanca açık; yeni oyunda 9/0 başlar (kasa +24 verir)
    this.weapons.reset(this.isArena || this.isLookdev);
    if (!this.isArena && !this.isLookdev) {
      this.weapons.weapons[0].mag = 9;
      this.weapons.weapons[0].reserve = 0;
      this.objective = getShortObjective((this.level as Level).campaign);
    }
    if (this.isLookdev) {
      this.weapons.activeIndex = 1; // Pompalı tüfek
      this.weapons.weapons[1].reserve = 96;
    }
    this.recoil.reset();
    this.forceAds = false;
    this.weaponView = new WeaponView(this.mats, this.level.scene);
    this.weaponView.setActive(this.weapons.active.spec.id);

    // El feneri: kameraya yakın, yumuşak penumbra ve normalBias ile 1m'de sert yüz gölgesi/yanak patlaması önlenir
    this.flashlight = new THREE.SpotLight(0xfff0d4, this.isArena ? 6.2 : 11.2, 26, Math.PI * 0.21, 0.80, 1.45);
    this.flashlight.position.set(0.02, 0.08, -0.32);
    this.flashlight.castShadow = this.settings.shadows;
    this.flashlight.shadow.mapSize.set(1024, 1024);
    this.flashlight.shadow.bias = -0.0004;
    this.flashlight.shadow.normalBias = 0.04;
    this.flashlight.shadow.radius = 4;
    this.flashTarget = new THREE.Object3D();
    this.flashTarget.position.set(0, -0.03, -5);
    this.flashlight.target = this.flashTarget;

    while (this.camera.children.length > 0) this.camera.remove(this.camera.children[0]);
    this.camera.add(this.weaponView.root, this.weaponView.lightsGroup, this.flashlight, this.flashTarget);
    this.level.scene.add(this.camera);
    this.applyDisplaySettings(this.settings);
    if (compileSync) {
      if (!this.ready) {
        void this.precompileShadersAsync();
      } else if (typeof this.renderer.initTexture === 'function') {
        const uniqTex = new Set<THREE.Texture>();
        if (this.weaponView) for (const t of this.weaponView.getWarmupTextures()) uniqTex.add(t);
        if (this.level instanceof Level) for (const t of this.level.getWarmupTextures()) uniqTex.add(t);
        for (const t of uniqTex) this.renderer.initTexture(t);
      }
    }

    this.elapsed = 0;
    this.kills = 0;
    this.shotBlockSprint = 0;
  }

  private applyDisplaySettings(s: Settings): void {
    const effDpr = Math.min(window.devicePixelRatio || 1, 2);
    const effectiveScale = Math.max(60, Math.min(125, s.renderScale + (s.autoResolution ? this.dynamicScaleOffset : 0)));
    const targetRatio = effDpr * (effectiveScale / 100);
    if (Math.abs(this.renderer.getPixelRatio() - targetRatio) > 0.005) {
      this.renderer.setPixelRatio(targetRatio);
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    }

    this.renderer.toneMappingExposure = 1.25 * (s.brightness / 100);

    const shadowsOn = s.shadowQuality !== 'off';
    const wantType = THREE.PCFShadowMap;
    if (this.renderer.shadowMap.enabled !== shadowsOn || this.renderer.shadowMap.type !== wantType) {
      this.renderer.shadowMap.enabled = shadowsOn;
      this.renderer.shadowMap.type = wantType;
      this.renderer.shadowMap.needsUpdate = true;
    }

    if (this.flashlight) {
      this.flashlight.castShadow = shadowsOn;
      const sz = s.shadowQuality === 'high' ? 1536 : s.shadowQuality === 'low' ? 512 : 1024;
      if (!shadowsOn) {
        if (this.flashlight.shadow.map) {
          this.flashlight.shadow.map.dispose();
          this.flashlight.shadow.map = null;
        }
      } else if (this.flashlight.shadow.mapSize.x !== sz) {
        this.flashlight.shadow.mapSize.set(sz, sz);
        this.flashlight.shadow.map?.dispose();
        this.flashlight.shadow.map = null;
      }
    }

    const effScale = s.effectsQuality === 'low' ? 0.35 : s.effectsQuality === 'high' ? 1.0 : 0.7;
    this.weaponView?.setEffectScale(effScale);
    if (this.level instanceof Level) {
      this.level.applyEffectsQuality(s.effectsQuality, shadowsOn);
    } else if (this.level instanceof LookdevEvac) {
      this.level.setDaylightShadows(shadowsOn);
    }
    if (this.level) {
      this.postFx.configure(this.level.scene, this.camera, s.graphics, s.effectsQuality);
      this.postFx.setSize(window.innerWidth, window.innerHeight);
    }
  }

  private applySettings(s: Settings): void {
    this.settings = { ...s };
    if (this.isPlaytest) this.playtest.setGraphicsProfile(s.graphics);
    if (!s.autoResolution) this.dynamicScaleOffset = 0;
    this.nextFrameDueMs = 0;
    saveSettings(this.settings);
    this.audio.setVolume(this.settings.volume);
    this.applyDisplaySettings(this.settings);
    if (this.mode !== 'playing') {
      this.camera.fov = this.settings.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  private beginInteractionSpike(name: string): void {
    this.activeSpikeName = name;
    this.activeSpikePeakMs = this.frameMs;
    this.activeSpikeUntil = this.time + 1.5;
    this.lastInteractionEvent = { name, peakMs: this.frameMs };
  }

  private onResize(): void {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.postFx.setSize(w, h);
  }

  private checkpointKey(): string {
    return this.isPlaytest ? PLAYTEST_CHECKPOINT_KEY : CHECKPOINT_KEY;
  }

  private syncCheckpointButtons(): void {
    const cp = loadCheckpoint(undefined, this.checkpointKey());
    const label =
      cp?.checkpointId === 'pre_evac'
        ? 'Tahliye Öncesi'
        : cp?.checkpointId === 'research_exit'
          ? 'Araştırma Çıkışı'
          : cp
            ? 'Depo Girişi'
            : undefined;
    this.hud.setHasCheckpoint(Boolean(cp), label);
  }

  private saveCurrentCheckpoint(checkpointId: CheckpointId): void {
    if (this.isArena || !(this.level instanceof Level)) return;
    this.objective = getShortObjective(this.level.campaign);
    const cp: CheckpointSave = {
      version: 1,
      checkpointId,
      savedAt: Date.now(),
      elapsed: this.elapsed,
      kills: this.kills,
      objective: this.objective,
      player: {
        x: this.player.x,
        z: this.player.z,
        yaw: this.player.yaw,
        hp: this.player.hp,
        armor: this.player.armor,
        stamina: this.player.stamina,
        flashlightOn: this.player.flashlightOn,
      },
      weapons: {
        activeIndex: this.weapons.activeIndex,
        slots: this.weapons.weapons.map((w, i) => ({
          unlocked: this.weapons.isUnlocked(i),
          mag: w.mag,
          reserve: w.reserve,
        })),
      },
      world: this.level.getWorldState(),
      enemies: this.level.infected.map((inf) => ({
        id: inf.id,
        hp: inf.hp,
        x: inf.body.x,
        z: inf.body.z,
        yaw: inf.yaw,
        state: inf.state,
      })),
    };
    saveCheckpoint(cp, undefined, this.checkpointKey());
    if (this.isPlaytest) this.playtest.persist(true);
    this.syncCheckpointButtons();
    this.hud.toast(
      checkpointId === 'warehouse_entry' ? 'Otomatik Kayıt: Depo Girişi' : 'Otomatik Kayıt: Araştırma Kanadı Çıkışı',
      2.6,
    );
  }

  continueFromCheckpoint(fromUserClick = true): boolean {
    const cp = loadCheckpoint(undefined, this.checkpointKey());
    if (!cp) return false;
    // Doğrudan tıklama olayı içinde, hiçbir yükleme/await olmadan önce Pointer Lock iste
    if (fromUserClick) this.input.lock();
    this.audio.init();
    this.audio.startAmbient();
    this.audio.resume();
    this.buildWorld(false);
    if (this.level instanceof Level) {
      this.level.applyWorldState(cp.world);
      // Düşman durumlarını geri yükle
      for (const es of cp.enemies) {
        const inf = this.level.infected.find((e) => e.id === es.id);
        if (!inf) continue;
        inf.body.x = es.x;
        inf.body.z = es.z;
        inf.yaw = es.yaw;
        inf.hp = es.hp;
        if (es.hp <= 0 || es.state === 'dead') {
          inf.markDeadDespawned();
        } else {
          inf.state = es.state as typeof inf.state;
        }
        inf.root.position.set(es.x, 0, es.z);
        inf.root.rotation.y = es.yaw;
      }
    }
    const safePos =
      this.level instanceof Level
        ? this.level.clampPlayerToWalkable(cp.player.x, cp.player.z)
        : { x: cp.player.x, z: cp.player.z };
    this.player.reset(safePos.x, safePos.z, cp.player.yaw, this.settings.fov);
    this.player.hp = cp.player.hp;
    this.player.armor = cp.player.armor;
    this.player.stamina = cp.player.stamina;
    this.player.flashlightOn = cp.player.flashlightOn;

    cp.weapons.slots.forEach((s, i) => {
      if (this.weapons.weapons[i]) {
        this.weapons.unlocked[i] = i === 0 ? true : s.unlocked;
        this.weapons.weapons[i].mag = s.mag;
        this.weapons.weapons[i].reserve = s.reserve;
      }
    });
    const activeIdx = this.weapons.isUnlocked(cp.weapons.activeIndex) ? cp.weapons.activeIndex : 0;
    this.weapons.activeIndex = activeIdx;
    this.weapons.pendingIndex = -1;
    this.weapons.switchPhase = 'idle';
    this.weaponView.setActive(this.weapons.active.spec.id);

    this.elapsed = cp.elapsed;
    this.kills = cp.kills;
    this.objective = cp.objective;
    if (this.isPlaytest) {
      const ch = this.level instanceof Level ? getCurrentChapter(this.level.campaign) : 1;
      this.playtest.resumeOrLoadSession(this.settings.graphics, ch);
    }

    this.clearPendingShot();
    this.displayedInteractable = null;
    this.input.clearAll();
    this.mode = 'playing';
    this.lockWanted = fromUserClick;
    this.lockRequestedAt = fromUserClick ? performance.now() : 0;
    this.hud.setLockRetryPrompt(false);
    this.hud.setMode('playing');
    this.hud.toast('Son kayıt yüklendi.', 2.2);
    return true;
  }

  /** Three.js compileAsync() + tekilleştirilmiş GPU doku yükleme ile açılışı uzatmadan ilk silah/ateş takılmalarını önler. */
  private async precompileShadersAsync(): Promise<void> {
    if (!this.level || !this.flashlight) return;
    const prevInt = this.flashlight.intensity;
    const prevWvVis = this.weaponView?.root.visible ?? true;
    this.flashlight.intensity = this.isArena ? 6.2 : 11.2;
    const uniqTex = new Set<THREE.Texture>();
    if (this.weaponView) {
      this.weaponView.root.visible = true;
      this.weaponView.setLightsActive(true);
      this.weaponView.setAllVisibleForPrecompile(true);
      for (const t of this.weaponView.getWarmupTextures()) uniqTex.add(t);
    }
    if (this.level instanceof Level) {
      this.level.setWarmupState(true);
      for (const t of this.level.getWarmupTextures()) uniqTex.add(t);
    }
    // Tüm enfekteleri geçici görünür yap ki ilk görünümde shader/doku derleme piki oluşmasın
    const hiddenInfected: Infected[] = [];
    for (const inf of this.level.infected) {
      if (!inf.isVisualVisible()) {
        inf.setVisualVisible(true);
        hiddenInfected.push(inf);
      }
    }
    if (typeof this.renderer.initTexture === 'function') {
      for (const t of uniqTex) this.renderer.initTexture(t);
    }
    const prevShadowAuto = this.renderer.shadowMap.autoUpdate;
    const prevScissorTest = this.renderer.getScissorTest();
    const prevViewport = new THREE.Vector4();
    const prevScissor = this.renderer.getScissor(new THREE.Vector4());
    this.renderer.getViewport(prevViewport);
    const prevTarget = this.renderer.getRenderTarget();
    // Warm up materials outside the starting camera's frustum too.
    const culled: THREE.Object3D[] = [];
    this.level.scene.traverseVisible(obj => {
      if (obj.frustumCulled && (obj instanceof THREE.Mesh || obj instanceof THREE.Points)) {
        culled.push(obj);
        obj.frustumCulled = false;
      }
    });
    try {
      const targetBuf = this.postFx.enabled ? this.postFx.getInputBuffer() : null;
      if (targetBuf) this.renderer.setRenderTarget(targetBuf);
      if (!document.hidden && typeof this.renderer.compileAsync === 'function') {
        let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
        try {
          await Promise.race([
            this.renderer.compileAsync(this.level.scene, this.camera),
            new Promise<void>((res) => {
              fallbackTimer = setTimeout(() => {
                fallbackTimer = null;
                this.renderer.compile(this.level.scene, this.camera);
                res();
              }, 8000);
            }),
          ]);
        } finally {
          if (fallbackTimer !== null) clearTimeout(fallbackTimer);
        }
      } else {
        this.renderer.compile(this.level.scene, this.camera);
      }
      // Compile the alternate post-processing pipeline at the target resolution
      // behind the loading screen, before switching profiles during play.
      if (this.postFx.enabled && this.level instanceof Level) {
        const alternate = this.postFx.activeMode === 'high' ? 'medium' : 'high';
        this.renderer.setRenderTarget(prevTarget);
        this.postFx.configure(this.level.scene, this.camera, alternate, alternate);
        this.postFx.setSize(window.innerWidth, window.innerHeight);
        this.postFx.warmup();
        this.postFx.configure(this.level.scene, this.camera, this.settings.graphics, this.settings.effectsQuality);
        this.postFx.setSize(window.innerWidth, window.innerHeight);
      }
      if (this.postFx.enabled) {
        // PostFX (RenderPass + N8AO + EffectPass) tek seferlik tam ısınma (yükleme ekranı altında)
        this.renderer.setRenderTarget(prevTarget);
        this.postFx.warmup();
      } else {
        // Ana ekran framebuffer'ına (ACESFilmic+sRGB) 32x32 kırpılmış tek ısınma karesi
        this.renderer.shadowMap.autoUpdate = false;
        this.renderer.setRenderTarget(null);
        this.renderer.setScissorTest(true);
        this.renderer.setScissor(0, 0, 32, 32);
        this.renderer.setViewport(0, 0, 32, 32);
        this.renderer.render(this.level.scene, this.camera);
      }
    } finally {
      this.renderer.setRenderTarget(prevTarget);
      for (const obj of culled) obj.frustumCulled = true;
      this.renderer.setScissor(prevScissor);
      this.renderer.setScissorTest(prevScissorTest);
      this.renderer.setViewport(prevViewport);
      this.renderer.shadowMap.autoUpdate = prevShadowAuto;
      for (const inf of hiddenInfected) inf.setVisualVisible(false);
      if (this.level instanceof Level) this.level.setWarmupState(false);
      if (this.weaponView) {
        this.weaponView.setAllVisibleForPrecompile(false);
        this.weaponView.root.visible = prevWvVis;
      }
      this.flashlight.intensity = prevInt;
    }
  }

  startGame(arena = false): void {
    this.cinT = 0;
    this.cinFinished = false;
    this.mode = 'playing';
    this.lockWanted = true;
    this.lockRequestedAt = performance.now();
    // Tıklama jesti kaybolmadan hemen önce senkron Pointer Lock iste
    this.input.lock();
    this.audio.init();
    this.audio.startAmbient();
    this.audio.resume();
    // Menüdeki mevcut temiz ana bölümü gereksiz yere yıkıp yeniden derleme (takılma önler)
    if (arena !== this.isArena || this.elapsed > 0 || !this.level) {
      this.buildWorld(arena);
    }
    if (this.isPlaytest && !arena) {
      this.playtest.startNewSession(this.settings.graphics);
    }
    this.clearPendingShot();
    this.displayedInteractable = null;
    this.input.clearAll();
    this.hud.setLockRetryPrompt(false);
    this.hud.setMode('playing');
  }

  resumeGame(): void {
    this.input.lock();
    this.audio.resume();
    this.clearPendingShot();
    this.input.clearAll();
    this.mode = 'playing';
    this.lockWanted = true;
    this.lockRequestedAt = performance.now();
    this.hud.setLockRetryPrompt(false);
    this.hud.setMode('playing');
  }

  pauseGame(lockFailed = false): void {
    if (this.isPlaytest) this.playtest.persist(true);
    this.clearPendingShot();
    this.input.clearAll();
    this.mode = 'paused';
    this.lockWanted = false;
    this.lockRequestedAt = 0;
    this.input.unlock();
    this.hud.setLockRetryPrompt(lockFailed);
    this.hud.setMode('paused');
  }

  private clearPendingShot(): void {
    this.pendingShotTimer = 0;
    this.pendingShotWeaponId = null;
  }

  private openDataCenterTerminal(): void {
    if (!(this.level instanceof Level)) return;
    this.mode = 'terminal';
    this.lockWanted = false;
    this.lockRequestedAt = 0;
    this.clearPendingShot();
    this.input.clearAll();
    this.input.unlock();
    this.audio.beep(true);
    this.hud.openDataCenterTerminal(getTargetPersonnel(this.level.campaign), this.level.campaign.dataChoice);
    this.hud.setMode('terminal');
  }

  private handleDataCenterChoice(choice: Exclude<DataCenterChoice, null>): void {
    if (!(this.level instanceof Level)) return;
    this.level.applyDataCenterDecision(choice);
    if (this.isPlaytest) this.playtest.recordDataChoice(choice);
    if (choice === 'broadcast') {
      this.audio.alarm({ x: -19.2, y: 2.5, z: -28.0 });
    } else {
      this.audio.beep(true);
    }
    this.objective = getShortObjective(this.level.campaign);
    this.closeDataCenterTerminal();
  }

  private closeDataCenterTerminal(): void {
    if (this.mode !== 'terminal') return;
    this.input.lock();
    this.clearPendingShot();
    this.input.clearAll();
    this.mode = 'playing';
    this.lockWanted = true;
    this.lockRequestedAt = performance.now();
    this.hud.setLockRetryPrompt(false);
    this.hud.setMode('playing');
  }

  restartGame(): void {
    this.cinT = 0;
    this.cinFinished = false;
    this.mode = 'playing';
    this.lockWanted = true;
    this.lockRequestedAt = performance.now();
    this.input.lock();
    this.audio.stopAmbient();
    this.audio.init();
    this.audio.startAmbient();
    this.audio.resume();
    this.buildWorld(this.isArena);
    if (this.isPlaytest && !this.isArena) {
      this.playtest.startNewSession(this.settings.graphics);
    }
    this.clearPendingShot();
    this.displayedInteractable = null;
    this.input.clearAll();
    this.hud.setLockRetryPrompt(false);
    this.hud.setMode('playing');
    this.hud.toast('Görev yeniden başlatıldı.', 2.2);
  }

  goToMenu(): void {
    this.cinT = 0;
    this.cinFinished = false;
    this.audio.stopAmbient();
    // startGame rebuilds the played world when a new session is requested.
    if (this.isArena || this.isLookdev || this.elapsed === 0) this.buildWorld(false);
    this.clearPendingShot();
    this.displayedInteractable = null;
    this.input.clearAll();
    this.mode = 'menu';
    this.lockWanted = false;
    this.lockRequestedAt = 0;
    this.input.unlock();
    this.hud.setMode('menu');
    this.syncCheckpointButtons();
  }

  private startEvacCinematic(): void {
    if (this.mode === 'cinematic' || this.cinFinished || !(this.level instanceof Level)) return;
    this.mode = 'cinematic';
    this.cinT = 0;
    this.cinFinished = false;
    this.cinSummary = getEndingSummary(this.level.campaign);
    this.lockWanted = false;
    this.lockRequestedAt = 0;
    this.clearPendingShot();
    this.input.clearAll();
    this.input.unlock();
    this.weaponView.root.visible = false;
    this.weaponView.setLightsActive(false);
    this.flashlight.intensity = 0;
    this.minimap.setVisible(false);
    this.audio.evacEngine();
    this.hud.setMode('cinematic');
    this.hud.updateCinematic(0, 0, this.cinSummary, true);
  }

  private finishEvacCinematic(): void {
    if (this.cinFinished) return;
    this.cinFinished = true;
    if (this.level instanceof Level) {
      this.level.campaign.evacBoarded = true;
    }
    if (this.isPlaytest) this.playtest.recordVictory();
    if (this.settings.bestTime === null || this.elapsed < this.settings.bestTime) {
      this.settings.bestTime = this.elapsed;
      saveSettings(this.settings);
    }
    // Bitmiş sinematiğe "Devam Et" ile geri dönülmesini önle
    clearCheckpoint(undefined, this.checkpointKey());
    this.goToMenu();
  }

  private fireShot(): void {
    if (this.isPlaytest) this.playtest.recordAmmoSpent(1);
    if (this.level instanceof Level) this.level.alertEnemiesNoise(this.player.x, this.player.z, 18.0);
    const weapon = this.weapons.active;
    const spec = weapon.spec;
    // İsabet yönü kamera geri tepmesiyle birebir eşleşir
    const baseFwd = this.player.getForward(new THREE.Vector3(), this.recoil.camPitch, this.recoil.camYaw);
    const ox = this.player.x, oy = this.player.eyeY, oz = this.player.z;
    const maxDist = 50;
    const spread = (this.player.ads || this.forceAds) ? spec.adsSpread : spec.spread;
    const ctx = this.makeWorldCtx();

    // Silahın dikey/yatay eksenleri (saçma dağılımı için)
    const upRef = new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(baseFwd, upRef).normalize();
    const up = new THREE.Vector3().crossVectors(right, baseFwd).normalize();

    let hitAny = false;
    let critAny = false;
    const damagedIds = new Set<number>();

    for (let p = 0; p < spec.pellets; p++) {
      const fwd = baseFwd.clone();
      if (spread > 0) {
        const sx = (Math.random() - 0.5) * 2 * spread;
        const sy = (Math.random() - 0.5) * 2 * spread;
        fwd.addScaledVector(right, sx).addScaledVector(up, sy).normalize();
      }

      const wallHit = this.level.world.raycast(ox, oy, oz, fwd.x, fwd.y, fwd.z, maxDist);
      let bestDist = wallHit ? wallHit.dist : maxDist;
      let hitEnemy: { inf: Infected; zone: 'head' | 'body' | 'legs'; dist: number } | null = null;

      for (const inf of this.level.infected) {
        const h = inf.rayHit(ox, oy, oz, fwd.x, fwd.y, fwd.z, bestDist);
        if (h && h.dist < bestDist) {
          bestDist = h.dist;
          hitEnemy = { inf, zone: h.zone, dist: h.dist };
        }
      }

      const hitPos = new THREE.Vector3(ox + fwd.x * bestDist, oy + fwd.y * bestDist, oz + fwd.z * bestDist);

      if (hitEnemy) {
        const dmg = weapon.damageFor(hitEnemy.zone, hitEnemy.dist);
        const killed = hitEnemy.inf.damage(dmg, hitEnemy.zone, ctx);
        this.level.spawnImpact(hitPos, 'blood');
        if (!damagedIds.has(hitEnemy.inf.id)) {
          damagedIds.add(hitEnemy.inf.id);
          this.audio.fleshHit(hitPos, hitEnemy.zone === 'head');
        }
        hitAny = true;
        if (hitEnemy.zone === 'head') critAny = true;
        if (killed) {
          this.kills++;
          this.audio.death(hitEnemy.inf.position);
        }
      } else if (wallHit && p % 2 === 0) {
        this.level.spawnImpact(hitPos, 'wall');
        if (p === 0) this.audio.impact(hitPos);
      }
    }

    if (hitAny) {
      this.audio.hitMarker();
      this.hud.hitmarker(critAny);
    }

    // Silah sesi yakındaki enfekteleri uyandırır (duvar arkasından uzak odaları erken uyandırmaz)
    const maxHear = spec.id === 'shotgun' ? 16 : 12;
    for (const inf of this.level.infected) {
      if (inf.state !== 'dormant') continue;
      const dx = inf.body.x - ox, dz = inf.body.z - oz;
      const dist = Math.hypot(dx, dz);
      if (dist > maxHear) continue;
      const blocked = this.level.world.raycast(
        ox, oy, oz,
        dx / Math.max(0.01, dist), 0, dz / Math.max(0.01, dist),
        dist - 0.35,
        ['wall', 'door'],
      );
      if (!blocked || dist < 7.5) {
        inf.wake(0.35);
      }
    }

    this.shotBlockSprint = 0.25;
    this.player.shake = Math.min(1, this.player.shake + (spec.id === 'shotgun' ? 0.34 : spec.id === 'rifle' ? 0.16 : 0.1));
  }

  private makeWorldCtx(): WorldCtx {
    return {
      world: this.level.world,
      nav: this.level.nav,
      player: { x: this.player.x, y: this.player.y, z: this.player.z, alive: this.player.alive },
      time: this.time,
      damagePlayer: (amt, from) => {
        if (this.mode !== 'playing') return;
        this.player.damage(amt, from);
        if (this.isPlaytest) this.playtest.recordDamage(amt);
        this.audio.hurt();
        if (!this.player.alive) {
          if (this.isPlaytest) this.playtest.recordDeath();
          this.mode = 'dead';
          this.lockWanted = false;
          this.lockRequestedAt = 0;
          this.clearPendingShot();
          this.input.clearAll();
          this.input.unlock();
          this.hud.showStats('dead', this.elapsed, this.kills, this.level.infected.length, this.settings.bestTime);
          this.hud.setMode('dead');
        }
      },
      onStep: (pos) => this.audio.enemyStep(pos),
      onGroan: (pos, i) => this.audio.groan(pos, i),
      onWindup: (pos) => this.audio.enemyWindup(pos),
      onSwing: (pos) => this.audio.enemySwing(pos),
      onScreamPrep: (pos) => {
        this.audio.screamPrep(pos);
        this.hud.toast('UYARI: Çığlıkçı hazırlanıyor — vur ve sustur!', 2.2);
      },
      onScreamBlast: (pos, radius) => {
        this.audio.screamBlast(pos);
        this.hud.toast('Çığlık! Yakındaki enfekteler sese yöneliyor!', 2.6);
        if (this.level instanceof Level) this.level.wakeLabReinforcements();
        for (const inf of this.level.infected) {
          if (inf.alive && Math.hypot(inf.body.x - pos.x, inf.body.z - pos.z) <= radius) {
            inf.wake(0);
          }
        }
      },
      onScreamInterrupted: () => {
        this.audio.screamInterrupt();
        this.hud.toast('Çığlık kesildi!', 1.5);
      },
    };
  }

  private getInteractTargetPoint(it: Interactable, out: THREE.Vector3): THREE.Vector3 {
    out.copy(it.pos);
    if (it.mesh && it.mesh.visible) {
      const box = new THREE.Box3().setFromObject(it.mesh);
      if (!box.isEmpty()) box.getCenter(out);
    }
    return out;
  }

  private isInteractableValid(it: Interactable | null): it is Interactable {
    if (!it || !it.enabled || it.used) return false;
    const ox = this.player.x;
    const oy = this.player.eyeY;
    const oz = this.player.z;
    const target = this.getInteractTargetPoint(it, new THREE.Vector3());
    const d = Math.hypot(target.x - ox, target.z - oz);
    if (d > it.radius) return false;

    const dx = target.x - ox;
    const dy = target.y - oy;
    const dz = target.z - oz;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return false;

    // Kamera yönü kontrolü: arkamdaki veya yan taraftaki nesneler seçilmez
    const fwd = this.player.getForward(new THREE.Vector3());
    const dot = (dx * fwd.x + dy * fwd.y + dz * fwd.z) / len;
    const minDot = d < 0.9 ? 0.55 : 0.72;
    if (dot < minDot) return false;

    // Görüş hattı kontrolü: duvar, kapı, cam veya başka bir prop arkasındaki hedef seçilmez
    if (len > 0.45) {
      const hit = this.level.world.raycast(
        ox, oy, oz,
        dx / len, dy / len, dz / len,
        Math.max(0.05, len - 0.35),
        ['wall', 'door', 'glass', 'prop'],
      );
      if (hit) return false;
    }
    return true;
  }

  private findNearestInteractable() {
    let best: typeof this.level.interactables[number] | null = null;
    let bestScore = Infinity;
    const ox = this.player.x;
    const oy = this.player.eyeY;
    const oz = this.player.z;
    const fwd = this.player.getForward(new THREE.Vector3());
    const target = new THREE.Vector3();
    for (const it of this.level.interactables) {
      if (!this.isInteractableValid(it)) continue;
      this.getInteractTargetPoint(it, target);
      const dx = target.x - ox;
      const dy = target.y - oy;
      const dz = target.z - oz;
      const len = Math.hypot(dx, dy, dz) || 1;
      const dot = (dx * fwd.x + dy * fwd.y + dz * fwd.z) / len;
      const d = Math.hypot(dx, dz);
      // Öncelik kesin bakış açısına, ikincil ağırlık mesafeye verilir
      const score = (1 - dot) * 4.2 + d * 0.22;
      if (score < bestScore) {
        best = it;
        bestScore = score;
      }
    }
    return best;
  }

  private dispatchWeaponEvents(events: ReturnType<WeaponManager['update']>, fromBuffer = false): void {
    for (const { id, event } of events) {
      if (event === 'shot') {
        if (id === 'pistol') {
          this.inputStats.pistolShots++;
          if (fromBuffer) this.inputStats.pistolBufferedShots++;
        }
        this.audio.shotWeapon(id);
        this.weaponView.onShot(id, this.camera);
        this.fireShot();
        this.recoil.kick(id, this.player.ads || this.forceAds);
      } else if (event === 'dry') this.audio.dry();
      else if (event === 'magOut') this.audio.magOut();
      else if (event === 'magIn') this.audio.magIn();
      else if (event === 'slideRelease') this.audio.slide();
      else if (event === 'shellIn') this.audio.shellIn();
      else if (event === 'pump') {
        this.audio.pump();
        this.weaponView.triggerPump();
      } else if (event === 'switchDone') {
        this.audio.weaponSwitch();
        this.weaponView.setActive(id);
      }
    }
  }

  private stepFixed(dt: number): void {
    this.elapsed += dt;
    this.shotBlockSprint = Math.max(0, this.shotBlockSprint - dt);

    const activeSpec = this.weapons.active.spec;
    this.player.update(
      dt,
      this.input,
      this.level.world,
      this.settings.fov,
      {
        onFootstep: (run, crouch) => {
          this.audio.footstep(run, crouch);
          if (run && this.level instanceof Level) {
            this.level.alertEnemiesNoise(this.player.x, this.player.z, 8.5);
          }
        },
        onLand: () => this.audio.land(),
        onJump: () => this.audio.jump(),
        onFlashlightToggle: () => this.audio.beep(this.player.flashlightOn),
      },
      { blockSprint: this.shotBlockSprint > 0 || this.weapons.switching, adsFovDelta: activeSpec.adsFovDelta },
    );

    // Etkileşim: HUD'da gösterilen hedef hâlâ geçerliyse öncelikle onu kullan
    if (this.input.hit('KeyE')) {
      this.inputStats.ePressed++;
      const matchedDisplayed = this.isInteractableValid(this.displayedInteractable);
      const near = matchedDisplayed ? this.displayedInteractable : this.findNearestInteractable();
      if (near) {
        if (matchedDisplayed) this.inputStats.eTargetMatched++;
        this.beginInteractionSpike(near.id);
        near.used = true;
        const tUse = performance.now();
        try {
          near.onUse();
          if (near.used) this.inputStats.eCompleted++;
        } catch (err) {
          near.used = false;
          console.error('Etkileşim hatası:', near.id, err);
        }
        this.lastOnUseMs = performance.now() - tUse;
        this.displayedInteractable = this.findNearestInteractable();
      } else if (this.level.securityDoor.locked && Math.hypot(this.player.x - 3.5, this.player.z + 4.0) < 2.6) {
        this.audio.denied();
        if (this.level instanceof Level && this.level.powerOn && !this.level.terminalUsed) {
          this.hud.toast('Kapı kilitli! Güvenlik terminalinden depo geçişine izin ver.', 2.8);
        } else {
          this.hud.toast('Kapı kilitli! Önce jeneratörü çalıştır.', 2.6);
        }
      }
    }

    // Silah geçişi: 1–4 tuşları ve fare tekerleği (bekleyen atış iptal edilir)
    if (this.player.alive) {
      let switched = false;
      if (this.input.hit('Digit1')) switched = this.weapons.select(0);
      else if (this.input.hit('Digit2')) switched = this.weapons.select(1);
      else if (this.input.hit('Digit3')) switched = this.weapons.select(2);
      else if (this.input.hit('Digit4')) switched = this.weapons.select(3);
      else if (this.input.wheelDelta !== 0) switched = this.weapons.cycle(this.input.wheelDelta);
      if (switched) this.clearPendingShot();

      if (activeSpec.auto) {
        if (this.input.isLocked && this.input.mouseDown(0)) this.weapons.tryFire();
      } else if (this.input.mouseHit(0)) {
        const isPistol = activeSpec.id === 'pistol';
        if (!this.input.isLocked) {
          if (isPistol) this.inputStats.pistolDropped.unlocked++;
        } else {
          if (isPistol) this.inputStats.pistolClicks++;
          const fired = this.weapons.tryFire();
          if (!fired) {
            const w = this.weapons.active;
            if (this.weapons.switching) {
              if (isPistol) this.inputStats.pistolDropped.switching++;
            } else if (w.mag <= 0 && !w.reloading) {
              if (isPistol) this.inputStats.pistolDropped.empty++;
            } else if (w.cooldown > 0 || w.reloading) {
              // Atış aralığı veya şarjör değişimi bitmeden <=100 ms önce gelen tek tıklamayı tamponla
              this.pendingShotTimer = 0.10;
              this.pendingShotWeaponId = activeSpec.id;
              if (isPistol) {
                if (w.reloading) this.inputStats.pistolDropped.reloading++;
                else this.inputStats.pistolDropped.cooldown++;
              }
            }
          }
        }
      }
      if (this.input.hit('KeyR')) this.weapons.tryReload();
    }

    const events = this.weapons.update(dt);
    this.dispatchWeaponEvents(events, false);

    // Bekleyen tek yarı-otomatik atış (100 ms penceresi; basılı tutmayla tetiklenmez)
    if (this.pendingShotTimer > 0) {
      this.pendingShotTimer = Math.max(0, this.pendingShotTimer - dt);
      if (
        !this.input.isLocked ||
        !this.player.alive ||
        this.weapons.switching ||
        this.weapons.active.spec.id !== this.pendingShotWeaponId
      ) {
        this.clearPendingShot();
      } else if (this.weapons.tryFire()) {
        const bufEvents = this.weapons.update(0.0001);
        this.dispatchWeaponEvents(bufEvents, true);
        this.clearPendingShot();
      }
    }

    const actors = [
      { x: this.player.x, z: this.player.z },
      ...this.level.infected.filter((i) => i.alive).map((i) => ({ x: i.body.x, z: i.body.z })),
    ];
    this.level.update(dt, this.time, actors);

    const ctx = this.makeWorldCtx();
    for (const inf of this.level.infected) inf.update(dt, ctx, this.level.infected);

    if (this.player.alive && this.level instanceof Level) {
      this.level.checkAutoSaveZones(this.player.x, this.player.z);
      const hazDmg = this.level.checkWestHazard(dt, this.player.x, this.player.z);
      if (hazDmg > 0) {
        this.makeWorldCtx().damagePlayer(hazDmg, { x: this.player.x, z: this.player.z });
        this.hud.toast('Elektrikli su! Suyu tahliye et veya batı elektrik kesicisini indir!', 2.2);
      }
    }

    const fwd = this.player.getForward();
    this.audio.setListener({ x: this.player.x, y: this.player.eyeY, z: this.player.z }, fwd);
    this.audio.tick(dt, { x: this.player.x, y: this.player.eyeY, z: this.player.z }, this.player.hp / this.player.maxHp);

      // Zaten sinematikteyken hasar/ölüm/pause tetiklenmesin
      if (this.mode === 'playing' && this.player.alive && this.level.inExitZone(this.player.x, this.player.z)) {
      if (this.isPlaytest) this.playtest.recordVictory();
      this.mode = 'victory';
      this.lockWanted = false;
      this.lockRequestedAt = 0;
      this.clearPendingShot();
      this.input.clearAll();
      this.input.unlock();
      let extra: { logsFound?: number; routeLabel?: string; decisionLabel?: string } | undefined;
      if (this.level instanceof Level) {
        const c = this.level.campaign;
        this.hud.setVictoryRoute(this.level.evacRoute, getEndingSummary(c));
        extra = {
          logsFound: c.logsFound.length,
          routeLabel: c.evacRoute === 'loud' ? 'Yükleme Rampası (Gürültülü)' : 'Bakım Hattı (Sessiz)',
          decisionLabel: c.dataChoice === 'broadcast' ? 'Kanıt Gönderildi' : 'Sistem Yerel Kapatıldı',
        };
      }
      if (this.settings.bestTime === null || this.elapsed < this.settings.bestTime) {
        this.settings.bestTime = this.elapsed;
        saveSettings(this.settings);
      }
      this.hud.showStats('victory', this.elapsed, this.kills, this.level.infected.length, this.settings.bestTime, extra);
      this.hud.setMode('victory');
    }
  }

  private loop(ts: number): void {
    this.raf = requestAnimationFrame((t) => this.loop(t));

    // FPS sınırı: atlanan karelerde input temizlenmez, hareket/ateş hızı değişmez
    if (ts < this.nextFrameDueMs - 0.35) return;
    const interval = 1000 / this.settings.fpsLimit;
    // Uzun bir duraklamadan sonra kaçan kareleri peş peşe çizme.
    if (this.nextFrameDueMs === 0 || ts - this.nextFrameDueMs >= interval) {
      this.nextFrameDueMs = ts;
    }
    this.nextFrameDueMs += interval;

    const rawDt = (ts - this.lastTs) / 1000;
    this.lastTs = ts;
    const dt = Math.min(0.1, Math.max(0.0001, rawDt));
    this.time += dt;

    const rawMs = rawDt * 1000;
    const isActivePlaying = !document.hidden && this.mode === 'playing';
    if (this.isPlaytest) {
      this.playtest.tick(rawDt, this.mode, document.hidden);
      if (isActivePlaying && rawMs > 100 && rawMs < 2000) {
        this.playtest.recordHitch(
          rawMs,
          this.activeSpikeName || this.lastInteractionEvent?.name || 'oynanis',
          this.settings.graphics,
        );
      }
      this.playtest.persist(false);
    }
    if (isActivePlaying && rawMs > 0 && rawMs < 2000) {
      this.recentFrameSamples.push({ t: this.time, ms: rawMs });
      const cutoff = this.time - 10;
      while (this.recentFrameSamples.length > 0 && this.recentFrameSamples[0].t < cutoff) {
        this.recentFrameSamples.shift();
      }
      if (this.hud.isPerfVisible) {
        this.recent5sMs.push(rawMs);
        if (this.recent5sMs.length > 220) this.recent5sMs.shift();
      }
      let mx = 0;
      for (const s of this.recentFrameSamples) if (s.ms > mx) mx = s.ms;
      this.worst10sMs = mx;

      // Etkileşim pik takibi (1.5 sn pencere) ve >100 ms donma günlüğü
      if (this.time <= this.activeSpikeUntil && this.activeSpikeName) {
        if (rawMs > this.activeSpikePeakMs) {
          this.activeSpikePeakMs = rawMs;
          this.lastInteractionEvent = { name: this.activeSpikeName, peakMs: rawMs };
        }
      }
      if (rawMs > 100) {
        this.inputStats.hitchesOver100ms.push({
          name: this.time <= this.activeSpikeUntil && this.activeSpikeName ? this.activeSpikeName : 'oynanis',
          ms: Number(rawMs.toFixed(1)),
        });
        if (this.inputStats.hitchesOver100ms.length > 32) this.inputStats.hitchesOver100ms.shift();
      }

      // Otomatik çözünürlük (yalnızca oynanışta, sürekli yük altında kademeli tepki)
      if (this.mode === 'playing' && this.settings.autoResolution) {
        this.autoResTimer += rawDt;
        this.autoResSumMs += rawMs;
        this.autoResFrames++;
        if (this.autoResTimer >= 1.5 && this.autoResFrames > 10) {
          const avgFps = 1000 / (this.autoResSumMs / this.autoResFrames);
          const target = this.settings.autoResTarget;
          if (avgFps < target * 0.92) {
            this.autoResGoodStreak = 0;
            const nextOff = Math.max(60 - this.settings.renderScale, this.dynamicScaleOffset - 5);
            if (nextOff !== this.dynamicScaleOffset) {
              this.dynamicScaleOffset = nextOff;
              this.applyDisplaySettings(this.settings);
            }
          } else if (avgFps >= target * 0.99 && this.dynamicScaleOffset < 0) {
            this.autoResGoodStreak += this.autoResTimer;
            if (this.autoResGoodStreak >= 3.0) {
              this.autoResGoodStreak = 0;
              this.dynamicScaleOffset = Math.min(0, this.dynamicScaleOffset + 3);
              this.applyDisplaySettings(this.settings);
            }
          }
          this.autoResTimer = 0;
          this.autoResSumMs = 0;
          this.autoResFrames = 0;
        }
      }
    }

    this.fpsAcc += rawDt;
    this.fpsFrames++;
    if (this.fpsAcc >= 0.4) {
      this.fps = this.fpsFrames / this.fpsAcc;
      this.frameMs = (this.fpsAcc / this.fpsFrames) * 1000;
      this.fpsAcc = 0; this.fpsFrames = 0;
      if (this.hud.isPerfVisible) {
        const effScale = Math.max(60, Math.min(125, this.settings.renderScale + (this.settings.autoResolution ? this.dynamicScaleOffset : 0)));
        const resStr = `${this.renderer.domElement.width}x${this.renderer.domElement.height} (${effScale}%)`;
        const profLabel =
          this.settings.graphics === 'low' ? 'Düşük' : this.settings.graphics === 'high' ? 'Yüksek' : this.settings.graphics === 'custom' ? 'Özel' : 'Orta';
        this.hud.updatePerf(
          this.fps,
          this.frameMs,
          this.worst10sMs,
          this.renderer.info.render.calls,
          this.renderer.info.render.triangles,
          resStr,
          this.rendererName,
          profLabel,
          this.lastInteractionEvent,
          this.recent5sMs,
        );
      }
    }

    if (this.input.hit('F3')) this.hud.togglePerf();
    if (this.input.hit('F4') && this.isPlaytest && this.mode === 'playing') {
      const mk = this.playtest.addIssueMarker(this.objective);
      if (mk) this.hud.toast(`Sorun işareti kaydedildi (Bölüm ${mk.chapter})`, 2.2);
    }
    if (this.input.hit('Escape')) {
      if (this.mode === 'playing') this.pauseGame();
      else if (this.mode === 'terminal') this.closeDataCenterTerminal();
    }

    // Tarayıcı Pointer Lock'ı sessizce reddettiyse veya odak kaybolduysa kilitsiz oynanışta kalma
    if (
      this.mode === 'playing' &&
      this.lockWanted &&
      !this.input.isLocked &&
      this.lockRequestedAt > 0 &&
      performance.now() - this.lockRequestedAt > 400
    ) {
      this.pauseGame(true);
    }

    if (this.mode === 'loading' || !this.level) {
      this.input.endFrame();
      return;
    }

    if (this.mode === 'menu') {
      this.weaponView.root.visible = false;
      this.weaponView.setLightsActive(false);
      this.flashlight.intensity = 10;
      const sx = Math.sin(this.time * 0.22) * 0.7;
      const sy = 1.68 + Math.sin(this.time * 0.45) * 0.06;
      this.camera.position.set(-0.6 + sx, sy, 2.35);
      this.camera.lookAt(-0.4, 1.35, -7.2);
      this.level.update(dt, this.time, []);
      this.level.infected.forEach((inf) => inf.update(dt, this.makeWorldCtx(), this.level.infected));
    } else if (this.mode === 'cinematic' && this.level instanceof Level) {
      if (this.input.hit('Space')) {
        this.finishEvacCinematic();
        this.input.endFrame();
        return;
      }
      this.cinT += dt;
      const t = this.cinT;
      this.level.updateEvacCinematic(t, dt);
      const vp = this.level.getEvacVehiclePos(this.cinVec);
      if (t < 2.0) {
        const u = Math.min(1, t / 2.0);
        this.camera.position.set(
          THREE.MathUtils.lerp(0.2, -0.9, u),
          THREE.MathUtils.lerp(1.55, 1.85, u),
          THREE.MathUtils.lerp(-53.2, -52.2, u),
        );
        this.camera.lookAt(vp.x, 1.35, vp.z);
      } else if (t < 5.0) {
        const u = Math.min(1, (t - 2.0) / 3.0);
        const e = u * u * (3 - 2 * u);
        this.camera.position.set(
          THREE.MathUtils.lerp(-0.9, -0.4, e),
          THREE.MathUtils.lerp(1.85, 2.38, e),
          THREE.MathUtils.lerp(-52.2, -50.2, e),
        );
        this.camera.lookAt(vp.x + 1.0, 1.35, vp.z);
      } else {
        this.camera.position.set(0.2, 2.48, -50.4);
        this.camera.lookAt(vp.x + 0.8, 1.35, vp.z);
      }
      const fade = t < 8.8 ? 0 : Math.min(1, (t - 8.8) / 1.4);
      const cardOp = t < 9.5 ? 0 : Math.min(1, (t - 9.5) / 0.9);
      this.hud.updateCinematic(fade, cardOp, this.cinSummary, t < 11.2);
      if (t >= 12.2) {
        this.finishEvacCinematic();
        this.input.endFrame();
        return;
      }
    } else if (this.mode === 'playing') {
      this.weaponView.root.visible = true;
      this.weaponView.setLightsActive(true);
      this.flashlight.intensity = this.player.flashlightOn ? (this.isArena ? 6.2 : 11.2) : 0;
      const lookDelta = this.input.isLocked
        ? this.player.applyLook(this.input.dx, this.input.dy, this.settings.sensitivity)
        : { dYaw: 0, dPitch: 0 };
      this.recoil.onPlayerLook(lookDelta.dYaw, lookDelta.dPitch);

      this.acc = Math.min(0.15, this.acc + dt);
      const tSim = performance.now();
      while (this.acc >= FIXED_DT && this.mode === 'playing') {
        this.stepFixed(FIXED_DT);
        this.input.endSimStep();
        this.acc -= FIXED_DT;
      }
      this.lastSimCpuMs = performance.now() - tSim;
      if (this.mode !== 'playing') {
        this.acc = 0;
        this.minimap.setVisible(false);
        const tRen = performance.now();
        if (this.postFx.enabled) {
          this.postFx.render(dt);
        } else {
          this.renderer.render(this.level.scene, this.camera);
        }
        this.lastRenderCpuMs = performance.now() - tRen;
        this.input.endFrame();
        return;
      }

      this.recoil.update(dt);
      const isAds = this.player.ads || this.forceAds;
      const shakeScale = this.settings.cameraShake / 100;
      this.player.applyCamera(this.camera, this.time, this.recoil.camPitch, this.recoil.camYaw, shakeScale);
      this.weaponView.update(dt, this.weapons.active, {
        ads: isAds,
        sprinting: this.player.sprinting && !isAds,
        speedNorm: this.player.speedNorm,
        bobPhase: this.player.bobPhase,
        lookLag: this.player.lookLag,
        switchOffset: this.weapons.switchOffset,
        recoilKick: this.recoil.weaponKick,
        recoilPitch: this.recoil.weaponPitch,
        recoilRoll: this.recoil.weaponRoll,
        time: this.time,
        swayScale: shakeScale,
        onCasingBounce: (p) => this.audio.casing(p),
      });

      const near = this.findNearestInteractable();
      this.displayedInteractable = near;
      const lockedPrompt = !near && this.level.securityDoor.locked && Math.hypot(this.player.x - 3.5, this.player.z + 4.0) < 2.6
        ? (this.level instanceof Level && this.level.powerOn && !this.level.terminalUsed
          ? '[Kilitli] Güvenlik Kapısı — Terminal Onayı Gerekli'
          : '[Kilitli] Güvenlik Kapısı — Güç Gerekli')
        : null;
      const active = this.weapons.active;
      this.minimap.update(dt, this.player.x, this.player.z, this.player.yaw, !this.isLookdev);
      this.hud.update(dt, {
        hp: this.player.hp,
        maxHp: this.player.maxHp,
        armor: this.player.armor,
        maxArmor: this.player.maxArmor,
        stamina: this.player.stamina,
        exhausted: this.player.exhausted,
        weaponName: active.spec.name,
        activeSlot: this.weapons.activeIndex,
        unlockedSlots: [...this.weapons.unlocked],
        mag: active.mag,
        reserve: active.reserve,
        reloading: active.reloading,
        ads: isAds,
        flashlight: this.player.flashlightOn,
        objective: this.objective,
        interact: near ? near.label : lockedPrompt,
        hurtFlash: this.player.hurtFlash,
        alarm: !this.isArena && this.level.powerOn,
      }, this.time);
    }

    const tRen = performance.now();
    if (this.postFx.enabled) {
      this.postFx.render(dt);
    } else {
      this.renderer.render(this.level.scene, this.camera);
    }
    this.lastRenderCpuMs = performance.now() - tRen;
    if (this.mode === 'playing') {
      this.input.endRenderFrame();
    } else {
      this.input.endFrame();
    }
  }

  /** Otomatik tarayıcı testi için salt-okunur tanılama arabirimi. */
  private exposeDebug(): void {
    (window as unknown as Record<string, unknown>).__SEKTOR7__ = {
      getState: () => {
        if (!this.level || !this.player) {
          return {
            mode: this.mode,
            ready: this.ready,
            glbLoaded: isInfectedGlbLoaded(),
            loadTimings: { ...this.loadTimings },
            rendererName: this.rendererName,
          };
        }
        const w = this.weapons.active;
        return {
          mode: this.mode,
          ready: this.ready,
          loadTimings: { ...this.loadTimings },
          arena: this.isArena,
          fps: Number(this.fps.toFixed(1)),
          frameMs: Number(this.frameMs.toFixed(2)),
          lastRenderCpuMs: Number(this.lastRenderCpuMs.toFixed(2)),
          lastSimCpuMs: Number(this.lastSimCpuMs.toFixed(2)),
          lastOnUseMs: Number(this.lastOnUseMs.toFixed(2)),
          drawCalls: this.renderer.info.render.calls,
          triangles: this.renderer.info.render.triangles,
          memory: {
            geometries: this.renderer.info.memory.geometries,
            textures: this.renderer.info.memory.textures,
            programs: this.renderer.info.programs?.length ?? 0,
          },
          lastInteractionEvent: this.lastInteractionEvent,
          settings: { ...this.settings },
          webgl2: this.renderer.capabilities.isWebGL2,
          rendererName: this.rendererName,
          graphicsProfile: this.settings.graphics,
          postFxMode: this.postFx.activeMode,
          hasEnvMap: Boolean(this.level.scene.environment),
          renderResolution: `${this.renderer.domElement.width}x${this.renderer.domElement.height}`,
          glbLoaded: isInfectedGlbLoaded(),
          weaponGlbsLoaded: getLoadedWeaponGlbCount(),
          generatorPropsLoaded: getLoadedGeneratorPropCount(),
          shotgunGlbLoaded: isWeaponGlbLoaded('shotgun'),
          shotgunGlbActive: this.weaponView?.isUsingShotgunGlb() ?? false,
          player: {
            x: Number(this.player.x.toFixed(2)),
            y: Number(this.player.y.toFixed(2)),
            z: Number(this.player.z.toFixed(2)),
            yaw: Number(this.player.yaw.toFixed(3)),
            pitch: Number(this.player.pitch.toFixed(3)),
            hp: this.player.hp,
            armor: this.player.armor,
            stamina: Number(this.player.stamina.toFixed(1)),
            exhausted: this.player.exhausted,
            crouching: this.player.crouching,
            flashlightOn: this.player.flashlightOn,
          },
          activeWeapon: w.spec.id,
          unlockedWeapons: [...this.weapons.unlocked],
          evacRoute: this.level instanceof Level ? this.level.evacRoute : null,
          chapter: this.level instanceof Level ? getCurrentChapter(this.level.campaign) : 0,
          campaign: this.level instanceof Level ? { ...this.level.campaign } : null,
          hasCheckpoint: Boolean(loadCheckpoint(undefined, this.checkpointKey())),
          checkpointId: loadCheckpoint(undefined, this.checkpointKey())?.checkpointId ?? null,
          playtestMode: this.isPlaytest,
          playtestSession: this.isPlaytest ? this.playtest.activeSession : null,
          ammo: { mag: w.mag, reserve: w.reserve, reloading: w.reloading },
          weapons: this.weapons.weapons.map((wp) => ({
            id: wp.spec.id,
            mag: wp.mag,
            reserve: wp.reserve,
            reloading: wp.reloading,
            shellPhase: wp.shellPhase,
          })),
          powerOn: this.level.powerOn,
          terminalUsed: this.level.terminalUsed,
          fluentIconsLoaded: this.level instanceof Level ? this.level.fluentIconsLoaded : false,
          boomboxLoaded: this.level instanceof Level ? this.level.boomboxLoaded : false,
          boomboxLit: this.level instanceof Level ? this.level.boomboxLit : false,
          boomboxPlayCount: this.level instanceof Level ? this.level.boomboxPlayCount : 0,
          securityDoorLocked: this.level.securityDoor.locked,
          securityDoorOpen: Number(this.level.securityDoor.open.toFixed(2)),
          maintenanceDoorOpen: Number(this.level.maintenanceDoor.open.toFixed(2)),
          kills: this.kills,
          elapsed: Number(this.elapsed.toFixed(2)),
          objective: this.objective,
          infected: this.level.infected.map((i) => ({
            id: i.id,
            type: i.type,
            usingGlb: i.usingGlb,
            state: i.state,
            hp: i.hp,
            maxHp: i.spec.hp,
            x: Number(i.body.x.toFixed(2)),
            z: Number(i.body.z.toFixed(2)),
          })),
        };
      },
      setView: (yaw: number, pitch: number) => { this.player.yaw = yaw; this.player.pitch = pitch; },
      damagePlayer: (amt: number) => { this.makeWorldCtx().damagePlayer(amt, { x: 0, z: 0 }); },
      teleport: (x: number, z: number, yaw?: number) => {
        this.player.body.x = x; this.player.body.z = z;
        if (yaw !== undefined) this.player.yaw = yaw;
      },
      interact: () => {
        const near = this.findNearestInteractable();
        if (near) { near.used = true; near.onUse(); return near.id; }
        return null;
      },
      selectWeapon: (idx: number) => {
        this.weapons.select(idx);
        // Anında geçiş (ekran görüntüsü testlerinde)
        this.weapons.activeIndex = Math.max(0, Math.min(3, idx));
        this.weapons.pendingIndex = -1;
        this.weapons.switchPhase = 'idle';
        this.weaponView.setActive(this.weapons.active.spec.id);
      },
      setAds: (on: boolean) => { this.forceAds = on; },
      setFlashlight: (on: boolean) => { this.player.flashlightOn = on; },
      wakeEnemy: (idx: number) => { this.level.infected[idx]?.wake(0); },
      continueCheckpoint: () => this.continueFromCheckpoint(false),
      setGraphicsProfile: (profile: GraphicsProfile) => {
        if (profile === 'low' || profile === 'medium' || profile === 'high') {
          const next = applyGraphicsPreset(this.settings, profile);
          this.applySettings(next);
          this.hud.syncCommittedSettings(next);
        }
      },
      setFpsLimit: (fps: FpsLimit) => {
        const next = { ...this.settings, fpsLimit: fps };
        this.applySettings(next);
        this.hud.syncCommittedSettings(next);
      },
      openSettings: (tab: 'video' | 'audio' | 'controls' = 'video') => {
        this.hud.openSettings(tab);
      },
      exportPerfReport: () => {
        if (!import.meta.env.DEV) return null;
        return {
          fps: Number(this.fps.toFixed(1)),
          frameMs: Number(this.frameMs.toFixed(2)),
          worst10sMs: Number(this.worst10sMs.toFixed(1)),
          drawCalls: this.renderer.info.render.calls,
          triangles: this.renderer.info.render.triangles,
          memory: { ...this.renderer.info.memory },
          renderResolution: `${this.renderer.domElement.width}x${this.renderer.domElement.height}`,
          graphics: this.settings.graphics,
          lastInteractionEvent: this.lastInteractionEvent,
          loadTimings: { ...this.loadTimings },
        };
      },
      getRecoil: () => ({
        weaponKick: Number(this.recoil.weaponKick.toFixed(4)),
        weaponPitch: Number(this.recoil.weaponPitch.toFixed(4)),
        camPitch: Number(this.recoil.camPitch.toFixed(4)),
        camYaw: Number(this.recoil.camYaw.toFixed(4)),
        heat: Number(this.recoil.heat.toFixed(3)),
      }),
      reloadWeapon: () => this.weapons.tryReload(),
      getPlaytestReport: (fmt: 'md' | 'json' = 'md') =>
        fmt === 'md' ? this.playtest.buildMarkdownReport() : this.playtest.buildJsonReport(),
      chooseDataCenter: (choice: 'broadcast' | 'shutdown') => {
        if (!import.meta.env.DEV) return false;
        this.handleDataCenterChoice(choice);
        return true;
      },
      jumpChapter: (ch: number) => {
        if (!import.meta.env.DEV || !(this.level instanceof Level)) return false;
        const c = this.level.campaign;
        if (ch >= 2) { c.terminalUsed = true; this.level.terminalUsed = true; }
        if (ch >= 3) { c.fusePicked = true; c.fuseInstalled = true; c.circuitMode = 'both'; c.powerOn = true; this.level.powerOn = true; }
        if (ch >= 4) { c.freightRerouted = true; }
        if (ch >= 5) { c.valveA = 2; c.valveB = 2; c.pressureStabilized = true; c.logRead = true; c.elevatorCalled = true; this.level.elevatorCalled = true; }
        if (ch >= 6) { c.waterDrained = true; }
        if (ch >= 7) { c.dataChoice = 'shutdown'; c.dataCenterUnlocked = true; c.breachActive = true; }
        if (ch >= 8) { c.breachCleared = true; }
        this.level.applyWorldState(this.level.getWorldState());
        this.objective = getShortObjective(this.level.campaign);
        const spots: Record<number, [number, number, number]> = {
          1: [0, 2.2, 0],
          2: [13.0, -11.5, 0],
          3: [0.0, -7.0, 0],
          4: [0.0, -28.0, 0],
          5: [-10.0, -30.5, Math.PI],
          6: [-19.2, -28.0, Math.PI / 2],
          7: [-10.0, -39.5, 0],
          8: [-6.0, -45.0, 0],
        };
        const sp = spots[Math.max(1, Math.min(8, Math.floor(ch)))] ?? spots[1];
        this.player.body.x = sp[0];
        this.player.body.z = sp[1];
        this.player.yaw = sp[2];
        return true;
      },
      getInputStats: () => ({
        ...this.inputStats,
        pistolDropped: { ...this.inputStats.pistolDropped },
        hitchesOver100ms: [...this.inputStats.hitchesOver100ms],
        pendingShotActive: this.pendingShotTimer > 0,
      }),
      resetInputStats: () => {
        this.inputStats = {
          ePressed: 0,
          eTargetMatched: 0,
          eCompleted: 0,
          pistolClicks: 0,
          pistolShots: 0,
          pistolBufferedShots: 0,
          pistolDropped: { switching: 0, cooldown: 0, reloading: 0, empty: 0, unlocked: 0 },
          hitchesOver100ms: [],
        };
      },
      fire: () => {
        const ok = this.weapons.tryFire();
        if (ok) {
          for (const { id, event } of this.weapons.update(0.001)) {
            if (event === 'shot') {
              this.audio.shotWeapon(id);
              this.weaponView.onShot(id, this.camera);
              this.fireShot();
              this.recoil.kick(id, this.player.ads || this.forceAds);
            }
          }
        }
        return ok;
      },
    };
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.audio.stopAmbient();
    this.postFx.dispose();
    this.level.dispose();
    this.renderer.dispose();
  }
}
