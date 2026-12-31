import {
  applyGraphicsPreset,
  DEFAULT_SETTINGS,
  EffectsQuality,
  FpsLimit,
  GraphicsProfile,
  Settings,
  ShadowQuality,
} from '../save/Save';
import { DataCenterChoice, PERSONNEL_POOL, PersonnelMatch } from '../core/Campaign';

export type ScreenMode = 'loading' | 'menu' | 'playing' | 'paused' | 'terminal' | 'dead' | 'victory' | 'cinematic';

export interface HudState {
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  stamina: number;
  exhausted: boolean;
  weaponName: string;
  activeSlot: number;
  unlockedSlots: boolean[];
  mag: number;
  reserve: number;
  reloading: boolean;
  ads: boolean;
  flashlight: boolean;
  objective: string;
  interact: string | null;
  hurtFlash: number;
  alarm: boolean;
}

export interface HudCallbacks {
  playtestMode?: boolean;
  onStart(): void;
  onContinue?(): void;
  onStartArena?(): void;
  onResume(): void;
  onRestart(): void;
  onMenu(): void;
  onSettingsChange(s: Settings): void;
  onSettingsPreview?(s: Settings): void;
  onDataChoice?(choice: Exclude<DataCenterChoice, null>): void;
  onTerminalClose?(): void;
  onDownloadReport?(fmt: 'md' | 'json'): void;
}

export class HUD {
  private root: HTMLElement;
  private damageEl!: HTMLElement;
  private alarmEl!: HTMLElement;
  private hudEl!: HTMLElement;
  private objEl!: HTMLElement;
  private crossEl!: HTMLElement;
  private hitEl!: HTMLElement;
  private interactEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private hpBox!: HTMLElement;
  private hpVal!: HTMLElement;
  private armorVal!: HTMLElement;
  private hpBar!: HTMLElement;
  private armorBar!: HTMLElement;
  private stamBar!: HTMLElement;
  private menuContinueBtn!: HTMLElement;
  private deadContinueBtn!: HTMLElement;
  private victoryDesc!: HTMLElement;
  private weaponNameEl!: HTMLElement;
  private slotEls: HTMLElement[] = [];
  private ammoMag!: HTMLElement;
  private ammoRes!: HTMLElement;
  private ammoStatus!: HTMLElement;
  private perfEl!: HTMLElement;
  private perfTextEl!: HTMLElement;
  private perfCanvas!: HTMLCanvasElement;
  private perfCtx: CanvasRenderingContext2D | null = null;
  private loadingEl!: HTMLElement;
  private loadingStageEl!: HTMLElement;
  private playBtn!: HTMLButtonElement;
  private menuEl!: HTMLElement;
  private pauseEl!: HTMLElement;
  private pauseLockNotice!: HTMLElement;
  private pauseResumeBtn!: HTMLElement;
  private settingsEl!: HTMLElement;
  private controlsEl!: HTMLElement;
  private deadEl!: HTMLElement;
  private victoryEl!: HTMLElement;
  private cinEl!: HTMLElement;
  private cinFadeEl!: HTMLElement;
  private cinCardEl!: HTMLElement;
  private cinDescEl!: HTMLElement;
  private cinSkipEl!: HTMLElement;
  private terminalEl!: HTMLElement;
  private termStepEl!: HTMLElement;
  private termRecordsEl!: HTMLElement;
  private termChoicesEl!: HTMLElement;
  private termStatusEl!: HTMLElement;
  private deadStats!: HTMLElement;
  private victoryStats!: HTMLElement;

  private toastTimer = 0;
  private hitTimer = 0;
  private subBack: 'menu' | 'paused' = 'menu';
  private perfVisible = false;
  private draftSettings: Settings;
  private syncSettingsForm!: () => void;

  constructor(container: HTMLElement, private settings: Settings, private cb: HudCallbacks) {
    this.root = container;
    this.draftSettings = { ...settings };
    this.build();
  }

  get isPerfVisible(): boolean {
    return this.perfVisible;
  }

  private build(): void {
    this.root.innerHTML = `
      <div class="vignette"></div>
      <div class="damage-flash" id="dmg-flash"></div>
      <div class="alarm-tint" id="alarm-tint"></div>

      <div class="hud" id="hud">
        <div class="hud-objective">
          <div class="label">GÖREV</div>
          <div id="hud-obj">Güvenlik terminalini incele</div>
        </div>
        <div class="hud-perf" id="hud-perf">
          <div id="hud-perf-text"></div>
          <canvas class="hud-perf-graph" id="hud-perf-canvas" width="196" height="32"></canvas>
        </div>
        <div class="hud-toast" id="hud-toast"></div>
        <div class="hud-crosshair" id="hud-cross">
          <span class="bar top"></span><span class="bar bot"></span>
          <span class="bar lft"></span><span class="bar rgt"></span>
          <span class="dot"></span>
        </div>
        <div class="hud-hitmarker" id="hud-hit">
          <span class="h1"></span><span class="h2"></span>
          <span class="h3"></span><span class="h4"></span>
        </div>
        <div class="hud-interact" id="hud-interact"></div>
        <div class="hud-keys-hint">WASD Hareket · 1–4 / Tekerlek Silah · Sol Tık Ateş · Sağ Tık Nişan · R Doldur · F Fener · E Etkileşim</div>
        <div class="hud-bottom">
          <div class="hud-health" id="hud-hp-box">
            <div class="unit">SAĞLIK · ZIRH / DAYANIKLILIK</div>
            <div style="display:flex;align-items:baseline;gap:12px">
              <div class="val" id="hud-hp">100</div>
              <div id="hud-armor" style="font-size:15px;font-weight:700;color:#68b8e8;letter-spacing:0.06em">ZIRH 0</div>
            </div>
            <div class="bar-bg"><div class="bar-fill" id="hud-hp-bar" style="width:100%"></div></div>
            <div class="bar-bg" style="height:4px;margin-top:3px"><div id="hud-armor-bar" style="height:100%;width:0%;background:#56b2e8;transition:width .12s"></div></div>
            <div class="hud-stamina-bg"><div class="hud-stamina-fill" id="hud-stam-bar" style="width:100%"></div></div>
          </div>
          <div class="hud-right">
            <div class="hud-weapon-slots" id="hud-slots">
              <div class="hud-slot active" data-slot="0"><span class="num">1</span>TABANCA</div>
              <div class="hud-slot" data-slot="1"><span class="num">2</span>POMPALI</div>
              <div class="hud-slot" data-slot="2"><span class="num">3</span>H. MAKİNELİ</div>
              <div class="hud-slot" data-slot="3"><span class="num">4</span>T. TÜFEK</div>
            </div>
            <div class="hud-ammo">
              <div class="weapon-name" id="hud-wname">9MM TABANCA</div>
              <div class="nums"><span id="hud-mag">12</span> <span class="res">/ <span id="hud-res">24</span></span></div>
              <div class="status" id="hud-ammo-status"></div>
            </div>
          </div>
        </div>
      </div>

      <div class="overlay active" id="scr-loading" style="background:#06090b">
        <div class="panel" style="max-width:440px;text-align:left">
          <div class="tag">karantina-03 · BAŞLATILIYOR</div>
          <h2 style="margin-bottom:8px">KARANTİNA PROTOKOLÜ</h2>
          <p class="desc" id="loading-stage" style="color:#9ad8c8;margin:0">Dokular hazırlanıyor...</p>
        </div>
      </div>

      <div class="overlay menu-left" id="scr-menu">
        <div class="panel transparent">
          <div class="tag">BİRİM 03 · 4. AŞAMA</div>
          <div class="title">karantina-03</div>
          <div class="subtitle">KARANTİNA PROTOKOLÜ</div>
          <div class="btn-col">
            <button class="btn primary" id="btn-continue" style="display:none" disabled>Devam Et (Son Kayıt)</button>
            <button class="btn primary" id="btn-play" disabled>Yeni Oyun</button>
            ${import.meta.env.DEV ? '<button class="btn" id="btn-arena" disabled>Test Alanı (DEV)</button>' : ''}
            <button class="btn" id="btn-menu-settings">Ayarlar</button>
            <button class="btn" id="btn-menu-controls">Kontroller</button>
          </div>
        </div>
      </div>

      <div class="overlay" id="scr-pause">
        <div class="panel">
          <div class="tag">DURAKLATILDI</div>
          <h2>karantina-03</h2>
          <p class="desc" id="pause-lock-notice" style="display:none;color:#ffb84d;margin-bottom:12px"></p>
          <div class="btn-col">
            <button class="btn primary" id="btn-resume">Devam Et</button>
            <button class="btn" id="btn-pause-settings">Ayarlar</button>
            <button class="btn" id="btn-pause-controls">Kontroller</button>
            <button class="btn" id="btn-pause-restart">Yeniden Başlat</button>
            ${this.cb.playtestMode ? '<button class="btn" id="btn-pause-report-md">Test Raporunu İndir (.md)</button><button class="btn" id="btn-pause-report-json">Test Raporunu İndir (.json)</button>' : ''}
            <button class="btn danger" id="btn-pause-menu">Ana Menü</button>
          </div>
        </div>
      </div>

      <div class="overlay" id="scr-settings">
        <div class="panel settings-panel">
          <div class="tag">SİSTEM · AYARLAR</div>
          <h2 style="margin-bottom:10px">AYARLAR</h2>
          <div class="settings-tabs" role="tablist">
            <button class="settings-tab active" data-tab="video" role="tab">Görüntü</button>
            <button class="settings-tab" data-tab="audio" role="tab">Ses &amp; Oynanış</button>
            <button class="settings-tab" data-tab="controls" role="tab">Kontroller</button>
          </div>
          <div class="settings-body">
            <div class="settings-pane active" id="pane-video">
              <div class="setting-row">
                <label for="opt-graphics">Grafik Kalitesi</label>
                <select id="opt-graphics">
                  <option value="low">Düşük</option>
                  <option value="medium">Orta</option>
                  <option value="high">Yüksek</option>
                  <option value="custom">Özel</option>
                </select>
                <span class="val" id="val-graphics">Orta</span>
              </div>
              <div class="setting-row">
                <label for="opt-scale">Çizim Ölçeği</label>
                <input type="range" id="opt-scale" min="60" max="125" step="5" value="${this.settings.renderScale}" />
                <span class="val" id="val-scale" style="min-width:118px">${this.settings.renderScale}%</span>
              </div>
              <div class="setting-row">
                <label for="opt-fps">FPS Sınırı</label>
                <select id="opt-fps">
                  <option value="30">30 FPS</option>
                  <option value="60">60 FPS</option>
                  <option value="90">90 FPS</option>
                  <option value="120">120 FPS</option>
                  <option value="144">144 FPS</option>
                  <option value="0">Sınırsız (Monitör VSync)</option>
                </select>
                <span class="val" id="val-fps">Sınırsız</span>
              </div>
              <div class="setting-note">Tarayıcı üst sınırı monitör yenileme hızına (VSync) bağlıdır; hareket ve ateş hızı FPS’ten bağımsızdır.</div>
              <div class="setting-row">
                <label for="opt-shadow-q">Gölgeler</label>
                <select id="opt-shadow-q">
                  <option value="off">Kapalı</option>
                  <option value="low">Düşük (512)</option>
                  <option value="medium">Orta (1024)</option>
                  <option value="high">Yüksek (1536)</option>
                </select>
                <span class="val" id="val-shadow-q">Orta</span>
              </div>
              <div class="setting-row">
                <label for="opt-effects">Efekt Yoğunluğu</label>
                <select id="opt-effects">
                  <option value="low">Düşük</option>
                  <option value="medium">Orta</option>
                  <option value="high">Yüksek</option>
                </select>
                <span class="val" id="val-effects">Orta</span>
              </div>
              <div class="setting-row">
                <label for="opt-bright">Parlaklık</label>
                <input type="range" id="opt-bright" min="70" max="140" step="5" value="${this.settings.brightness}" />
                <span class="val" id="val-bright">${this.settings.brightness}%</span>
              </div>
              <div class="cal-strip" id="cal-strip" title="Parlaklık kalibrasyonu">
                <div class="cal-box cal-dark">KARANLIK DEPO</div>
                <div class="cal-box cal-mid">ORTA TON</div>
                <div class="cal-box cal-bright">AÇIK TERMİNAL</div>
              </div>
              <div class="setting-row">
                <label for="opt-autores">Otomatik Çözünürlük</label>
                <select id="opt-autores">
                  <option value="off">Kapalı</option>
                  <option value="60">Hedef 60 FPS</option>
                  <option value="90">Hedef 90 FPS</option>
                </select>
                <span class="val" id="val-autores">Kapalı</span>
              </div>
              <div class="setting-row">
                <label>Tam Ekran</label>
                <button class="btn" id="btn-fullscreen" style="padding:6px 14px;min-width:150px;text-align:center">Kapalı</button>
                <span class="val" id="val-fullscreen">Pencere</span>
              </div>
            </div>

            <div class="settings-pane" id="pane-audio">
              <div class="setting-row">
                <label for="opt-vol">Ses Düzeyi</label>
                <input type="range" id="opt-vol" min="0" max="1" step="0.05" value="${this.settings.volume}" />
                <span class="val" id="val-vol">${Math.round(this.settings.volume * 100)}%</span>
              </div>
              <div class="setting-row">
                <label for="opt-sens">Fare Hassasiyeti</label>
                <input type="range" id="opt-sens" min="0.2" max="3" step="0.05" value="${this.settings.sensitivity}" />
                <span class="val" id="val-sens">${this.settings.sensitivity.toFixed(2)}</span>
              </div>
              <div class="setting-row">
                <label for="opt-fov">Görüş Alanı (FOV)</label>
                <input type="range" id="opt-fov" min="60" max="100" step="1" value="${this.settings.fov}" />
                <span class="val" id="val-fov">${this.settings.fov}°</span>
              </div>
              <div class="setting-row">
                <label for="opt-shake">Kamera Sallantısı / Salınım</label>
                <input type="range" id="opt-shake" min="0" max="100" step="5" value="${this.settings.cameraShake}" />
                <span class="val" id="val-shake">${this.settings.cameraShake}%</span>
              </div>
              <div class="setting-note">Kamera sallantısını azaltmak yalnızca görsel salınımı düşürür; nişan ve isabet hesabı değişmez.</div>
            </div>

            <div class="settings-pane" id="pane-controls">
              <div class="controls-grid" style="margin-bottom:6px">
                <kbd>W A S D</kbd><span>Hareket</span>
                <kbd>Fare</kbd><span>Bakış (Pointer Lock)</span>
                <kbd>1–4 / Tekerlek</kbd><span>Silah Değiştir</span>
                <kbd>Sol / Sağ Tık</kbd><span>Ateş Et / Nişan Al</span>
                <kbd>Shift / Ctrl</kbd><span>Koş / Çömel</span>
                <kbd>Space / R</kbd><span>Zıpla / Doldur</span>
                <kbd>F / E</kbd><span>El Feneri / Etkileşim</span>
                <kbd>F3 / Esc</kbd><span>Performans / Duraklat</span>
              </div>
            </div>
          </div>
          <div class="settings-footer">
            <button class="btn primary" id="btn-settings-apply">Uygula</button>
            <button class="btn" id="btn-settings-reset">Varsayılana Dön</button>
            <button class="btn" id="btn-settings-cancel">İptal</button>
          </div>
        </div>
      </div>

      <div class="overlay" id="scr-controls">
        <div class="panel">
          <div class="tag">TUŞLAR</div>
          <h2>KONTROLLER</h2>
          <div class="controls-grid">
            <kbd>W A S D</kbd><span>Hareket</span>
            <kbd>Fare</kbd><span>Bakış (Pointer Lock)</span>
            <kbd>Sol Tık</kbd><span>Ateş Et</span>
            <kbd>Sağ Tık</kbd><span>Nişan Al</span>
            <kbd>Shift</kbd><span>Koş</span>
            <kbd>Ctrl / C</kbd><span>Çömel</span>
            <kbd>Space</kbd><span>Zıpla</span>
            <kbd>R</kbd><span>Şarjör Değiştir</span>
            <kbd>F</kbd><span>El Feneri</span>
            <kbd>E</kbd><span>Etkileşim</span>
            <kbd>F3</kbd><span>Performans Bilgisi</span>
            <kbd>Esc</kbd><span>Duraklat</span>
          </div>
          <div class="btn-col">
            <button class="btn primary" id="btn-controls-back">Geri</button>
          </div>
        </div>
      </div>

      <div class="overlay" id="scr-dead">
        <div class="panel" style="border-top-color: var(--danger)">
          <div class="tag" style="color: var(--danger)">BAĞLANTI KOPTU</div>
          <h2>HAYATTA KALAMADIN</h2>
          <div class="stats-box" id="dead-stats"></div>
          <div class="btn-col">
            <button class="btn primary" id="btn-dead-continue" style="display:none">Son Kayıttan Devam Et</button>
            <button class="btn" id="btn-dead-restart">Baştan Başlat</button>
            ${this.cb.playtestMode ? '<button class="btn" id="btn-dead-report-md">Test Raporunu İndir (.md)</button><button class="btn" id="btn-dead-report-json">Test Raporunu İndir (.json)</button>' : ''}
            <button class="btn" id="btn-dead-menu">Ana Menü</button>
          </div>
        </div>
      </div>

      <div class="overlay" id="scr-terminal">
        <div class="panel" style="max-width:560px;text-align:left;border-top-color:#68e8ff">
          <div class="tag" style="color:#68e8ff">SEKTÖR-7 · VERİ MERKEZİ TERMİNALİ</div>
          <h2 style="margin-bottom:6px">TAHLİYE YETKİ DOĞRULAMA</h2>
          <p class="desc" id="term-step" style="margin-bottom:10px">Sunucu odasındaki vardiya panosuna göre hatalı tahliye yetkisini seç.</p>
          <div class="btn-col" id="term-records" style="margin-bottom:10px"></div>
          <div id="term-choices" style="display:none;margin-bottom:12px">
            <p class="desc" style="color:#ffcf66;margin-bottom:8px">Hatalı yetki doğrulandı: Tahliye sistemi enfekte personeli sağlıklı işaretliyor. Nihai kararını ver:</p>
            <div class="btn-col">
              <button class="btn primary" id="btn-dc-broadcast">Kanıtı Dışarı Gönder (Alarm Riski)</button>
              <button class="btn" id="btn-dc-shutdown">Tahliye Sistemini Yerel Kapat (Sessiz)</button>
            </div>
          </div>
          <p class="desc" id="term-status" style="color:#68e8ff;min-height:18px;margin-bottom:10px"></p>
          <div class="btn-col">
            <button class="btn" id="btn-term-close">Terminali Kapat (Oyuna Dön)</button>
          </div>
        </div>
      </div>

      <div class="overlay" id="scr-victory">
        <div class="panel" style="border-top-color: var(--ok)">
          <div class="tag" style="color: var(--ok)">TAHLİYE TAMAMLANDI</div>
          <h2>SEKTÖR-7’DEN ÇIKTIN</h2>
          <p class="desc" id="victory-desc">Tesis tahliye alanına ulaşıldı.</p>
          <div class="stats-box" id="victory-stats"></div>
          <div class="btn-col">
            <button class="btn primary" id="btn-vic-restart">Tekrar Oyna</button>
            ${this.cb.playtestMode ? '<button class="btn" id="btn-vic-report-md">Test Raporunu İndir (.md)</button><button class="btn" id="btn-vic-report-json">Test Raporunu İndir (.json)</button>' : ''}
            <button class="btn" id="btn-vic-menu">Ana Menü</button>
          </div>
        </div>
      </div>

      <div class="overlay" id="scr-cinematic" style="background:transparent;pointer-events:none">
        <div id="cin-fade" style="position:fixed;inset:0;background:#000;opacity:0;pointer-events:none"></div>
        <div id="cin-card" style="position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;opacity:0;padding:24px;pointer-events:none">
          <div style="font-size:13px;letter-spacing:0.28em;color:#62f09c;margin-bottom:10px">karantina-03 · TAHLİYE TAMAMLANDI</div>
          <h1 id="cin-title" style="font-size:clamp(34px,5vw,60px);letter-spacing:0.14em;color:#f2fbf6;margin:0 0 14px;text-shadow:0 4px 28px rgba(0,0,0,0.9)">KURTULDUNUZ</h1>
          <p id="cin-desc" style="max-width:560px;font-size:16px;line-height:1.55;color:#cbe0d6;margin:0"></p>
        </div>
        <div id="cin-skip" style="position:fixed;right:26px;bottom:22px;padding:7px 14px;background:rgba(6,10,12,0.72);border:1px solid rgba(255,255,255,0.28);color:#e4ecef;font-size:13px;letter-spacing:0.08em;border-radius:3px">Boşluk · Atla</div>
      </div>
    `;

    const q = (id: string) => this.root.querySelector<HTMLElement>(id)!;
    this.damageEl = q('#dmg-flash');
    this.alarmEl = q('#alarm-tint');
    this.hudEl = q('#hud');
    this.objEl = q('#hud-obj');
    this.crossEl = q('#hud-cross');
    this.hitEl = q('#hud-hit');
    this.interactEl = q('#hud-interact');
    this.toastEl = q('#hud-toast');
    this.hpBox = q('#hud-hp-box');
    this.hpVal = q('#hud-hp');
    this.armorVal = q('#hud-armor');
    this.hpBar = q('#hud-hp-bar');
    this.armorBar = q('#hud-armor-bar');
    this.stamBar = q('#hud-stam-bar');
    this.menuContinueBtn = q('#btn-continue');
    this.deadContinueBtn = q('#btn-dead-continue');
    this.victoryDesc = q('#victory-desc');
    this.weaponNameEl = q('#hud-wname');
    this.slotEls = Array.from(this.root.querySelectorAll<HTMLElement>('.hud-slot'));
    this.ammoMag = q('#hud-mag');
    this.ammoRes = q('#hud-res');
    this.ammoStatus = q('#hud-ammo-status');
    this.perfEl = q('#hud-perf');
    this.perfTextEl = q('#hud-perf-text');
    this.perfCanvas = q('#hud-perf-canvas') as HTMLCanvasElement;
    this.perfCtx = this.perfCanvas.getContext('2d');
    this.loadingEl = q('#scr-loading');
    this.loadingStageEl = q('#loading-stage');
    this.playBtn = q('#btn-play') as HTMLButtonElement;
    this.menuEl = q('#scr-menu');
    this.pauseEl = q('#scr-pause');
    this.pauseLockNotice = q('#pause-lock-notice');
    this.pauseResumeBtn = q('#btn-resume');
    this.settingsEl = q('#scr-settings');
    this.controlsEl = q('#scr-controls');
    this.deadEl = q('#scr-dead');
    this.victoryEl = q('#scr-victory');
    this.cinEl = q('#scr-cinematic');
    this.cinFadeEl = q('#cin-fade');
    this.cinCardEl = q('#cin-card');
    this.cinDescEl = q('#cin-desc');
    this.cinSkipEl = q('#cin-skip');
    this.terminalEl = q('#scr-terminal');
    this.termStepEl = q('#term-step');
    this.termRecordsEl = q('#term-records');
    this.termChoicesEl = q('#term-choices');
    this.termStatusEl = q('#term-status');
    this.deadStats = q('#dead-stats');
    this.victoryStats = q('#victory-stats');

    q('#btn-dc-broadcast').onclick = () => this.cb.onDataChoice?.('broadcast');
    q('#btn-dc-shutdown').onclick = () => this.cb.onDataChoice?.('shutdown');
    q('#btn-term-close').onclick = () => this.cb.onTerminalClose?.();

    q('#btn-play').onclick = () => this.cb.onStart();
    this.menuContinueBtn.onclick = () => this.cb.onContinue?.();
    this.deadContinueBtn.onclick = () => this.cb.onContinue?.();
    const arenaBtn = this.root.querySelector<HTMLElement>('#btn-arena');
    if (arenaBtn) arenaBtn.onclick = () => this.cb.onStartArena?.();
    q('#btn-resume').onclick = () => this.cb.onResume();
    q('#btn-pause-restart').onclick = () => this.cb.onRestart();
    q('#btn-pause-menu').onclick = () => this.cb.onMenu();
    q('#btn-dead-restart').onclick = () => this.cb.onRestart();
    q('#btn-dead-menu').onclick = () => this.cb.onMenu();
    q('#btn-vic-restart').onclick = () => this.cb.onRestart();
    q('#btn-vic-menu').onclick = () => this.cb.onMenu();
    if (this.cb.playtestMode) {
      for (const id of ['#btn-pause-report-md', '#btn-dead-report-md', '#btn-vic-report-md']) {
        const el = this.root.querySelector<HTMLElement>(id);
        if (el) el.onclick = () => this.cb.onDownloadReport?.('md');
      }
      for (const id of ['#btn-pause-report-json', '#btn-dead-report-json', '#btn-vic-report-json']) {
        const el = this.root.querySelector<HTMLElement>(id);
        if (el) el.onclick = () => this.cb.onDownloadReport?.('json');
      }
    }

    q('#btn-menu-settings').onclick = () => { this.subBack = 'menu'; this.openSettings('video'); };
    q('#btn-pause-settings').onclick = () => { this.subBack = 'paused'; this.openSettings('video'); };
    q('#btn-menu-controls').onclick = () => { this.subBack = 'menu'; this.openSettings('controls'); };
    q('#btn-pause-controls').onclick = () => { this.subBack = 'paused'; this.openSettings('controls'); };
    q('#btn-controls-back').onclick = () => this.setMode(this.subBack);

    const tabBtns = Array.from(this.root.querySelectorAll<HTMLElement>('.settings-tab'));
    const switchTab = (tab: string) => {
      tabBtns.forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
      ['video', 'audio', 'controls'].forEach((id) => q(`#pane-${id}`).classList.toggle('active', id === tab));
    };
    tabBtns.forEach((b) => { b.onclick = () => switchTab(b.dataset.tab || 'video'); });

    const gfx = q('#opt-graphics') as HTMLSelectElement;
    const scale = q('#opt-scale') as HTMLInputElement;
    const fpsSel = q('#opt-fps') as HTMLSelectElement;
    const shSel = q('#opt-shadow-q') as HTMLSelectElement;
    const effSel = q('#opt-effects') as HTMLSelectElement;
    const bright = q('#opt-bright') as HTMLInputElement;
    const autoRes = q('#opt-autores') as HTMLSelectElement;
    const fsBtn = q('#btn-fullscreen');
    const sens = q('#opt-sens') as HTMLInputElement;
    const fov = q('#opt-fov') as HTMLInputElement;
    const vol = q('#opt-vol') as HTMLInputElement;
    const shake = q('#opt-shake') as HTMLInputElement;
    const calStrip = q('#cal-strip');

    const labelGfx = (g: GraphicsProfile) =>
      g === 'low' ? 'Düşük' : g === 'high' ? 'Yüksek' : g === 'custom' ? 'Özel' : 'Orta';
    const labelQ = (v: string) =>
      v === 'off' ? 'Kapalı' : v === 'low' ? 'Düşük' : v === 'high' ? 'Yüksek' : 'Orta';

    const updateFullscreenUi = () => {
      const on = Boolean(document.fullscreenElement);
      fsBtn.textContent = on ? 'Tam Ekrandan Çık' : 'Tam Ekran Yap';
      q('#val-fullscreen').textContent = on ? 'Açık' : 'Pencere';
    };
    document.addEventListener('fullscreenchange', updateFullscreenUi);
    fsBtn.onclick = () => {
      if (document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => {});
      } else {
        void document.documentElement.requestFullscreen?.().catch(() => {});
      }
    };

    const updateResReadout = (sc: number) => {
      const effDpr = Math.min(window.devicePixelRatio || 1, 2);
      const rw = Math.max(320, Math.round(window.innerWidth * effDpr * (sc / 100)));
      const rh = Math.max(180, Math.round(window.innerHeight * effDpr * (sc / 100)));
      q('#val-scale').textContent = `${sc}% · ${rw}×${rh}`;
    };

    this.syncSettingsForm = () => {
      const d = this.draftSettings;
      gfx.value = d.graphics;
      q('#val-graphics').textContent = labelGfx(d.graphics);
      scale.value = String(d.renderScale);
      updateResReadout(d.renderScale);
      fpsSel.value = String(d.fpsLimit);
      q('#val-fps').textContent = d.fpsLimit === 0 ? 'Sınırsız' : `${d.fpsLimit} FPS`;
      shSel.value = d.shadowQuality;
      q('#val-shadow-q').textContent = labelQ(d.shadowQuality);
      effSel.value = d.effectsQuality;
      q('#val-effects').textContent = labelQ(d.effectsQuality);
      bright.value = String(d.brightness);
      q('#val-bright').textContent = `${d.brightness}%`;
      calStrip.style.filter = `brightness(${(d.brightness / 100).toFixed(2)})`;
      autoRes.value = d.autoResolution ? String(d.autoResTarget) : 'off';
      q('#val-autores').textContent = d.autoResolution ? `${d.autoResTarget} FPS` : 'Kapalı';
      vol.value = String(d.volume);
      q('#val-vol').textContent = `${Math.round(d.volume * 100)}%`;
      sens.value = String(d.sensitivity);
      q('#val-sens').textContent = d.sensitivity.toFixed(2);
      fov.value = String(d.fov);
      q('#val-fov').textContent = `${d.fov}°`;
      shake.value = String(d.cameraShake);
      q('#val-shake').textContent = `${d.cameraShake}%`;
      updateFullscreenUi();
    };

    gfx.onchange = () => {
      const v = gfx.value as GraphicsProfile;
      if (v === 'low' || v === 'medium' || v === 'high') {
        this.draftSettings = applyGraphicsPreset(this.draftSettings, v);
      } else {
        this.draftSettings.graphics = 'custom';
      }
      this.syncSettingsForm();
    };
    scale.oninput = () => {
      this.draftSettings.renderScale = parseInt(scale.value, 10);
      this.draftSettings.graphics = 'custom';
      this.syncSettingsForm();
    };
    fpsSel.onchange = () => {
      this.draftSettings.fpsLimit = parseInt(fpsSel.value, 10) as FpsLimit;
      this.syncSettingsForm();
    };
    shSel.onchange = () => {
      this.draftSettings.shadowQuality = shSel.value as ShadowQuality;
      this.draftSettings.shadows = this.draftSettings.shadowQuality !== 'off';
      this.draftSettings.graphics = 'custom';
      this.syncSettingsForm();
    };
    effSel.onchange = () => {
      this.draftSettings.effectsQuality = effSel.value as EffectsQuality;
      this.draftSettings.graphics = 'custom';
      this.syncSettingsForm();
    };
    bright.oninput = () => {
      this.draftSettings.brightness = parseInt(bright.value, 10);
      this.syncSettingsForm();
      this.cb.onSettingsPreview?.({ ...this.draftSettings });
    };
    autoRes.onchange = () => {
      if (autoRes.value === 'off') {
        this.draftSettings.autoResolution = false;
      } else {
        this.draftSettings.autoResolution = true;
        this.draftSettings.autoResTarget = autoRes.value === '90' ? 90 : 60;
      }
      this.syncSettingsForm();
    };
    vol.oninput = () => {
      this.draftSettings.volume = parseFloat(vol.value);
      this.syncSettingsForm();
      this.cb.onSettingsPreview?.({ ...this.draftSettings });
    };
    sens.oninput = () => {
      this.draftSettings.sensitivity = parseFloat(sens.value);
      this.syncSettingsForm();
    };
    fov.oninput = () => {
      this.draftSettings.fov = parseInt(fov.value, 10);
      this.syncSettingsForm();
    };
    shake.oninput = () => {
      this.draftSettings.cameraShake = parseInt(shake.value, 10);
      this.syncSettingsForm();
    };

    q('#btn-settings-apply').onclick = () => {
      this.settings = { ...this.draftSettings };
      this.cb.onSettingsChange({ ...this.settings });
      this.setMode(this.subBack);
    };
    q('#btn-settings-reset').onclick = () => {
      this.draftSettings = { ...DEFAULT_SETTINGS, bestTime: this.settings.bestTime };
      this.syncSettingsForm();
      this.cb.onSettingsPreview?.({ ...this.draftSettings });
    };
    q('#btn-settings-cancel').onclick = () => {
      this.draftSettings = { ...this.settings };
      this.cb.onSettingsPreview?.({ ...this.settings });
      this.setMode(this.subBack);
    };

    this.syncSettingsForm();
  }

  openSettings(tab: 'video' | 'audio' | 'controls' = 'video'): void {
    this.draftSettings = { ...this.settings };
    this.syncSettingsForm();
    const tabBtns = Array.from(this.root.querySelectorAll<HTMLElement>('.settings-tab'));
    tabBtns.forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    ['video', 'audio', 'controls'].forEach((id) => this.root.querySelector(`#pane-${id}`)?.classList.toggle('active', id === tab));
    this.hideAllOverlays();
    this.settingsEl.classList.add('active');
  }

  syncCommittedSettings(s: Settings): void {
    this.settings = { ...s };
    this.draftSettings = { ...s };
    this.syncSettingsForm();
  }

  private hideAllOverlays(): void {
    [this.loadingEl, this.menuEl, this.pauseEl, this.terminalEl, this.settingsEl, this.controlsEl, this.deadEl, this.victoryEl, this.cinEl].forEach((el) => el.classList.remove('active'));
  }

  setLoadingStage(text: string): void {
    this.loadingStageEl.textContent = text;
  }

  setReady(ready: boolean): void {
    this.playBtn.disabled = !ready;
    (this.menuContinueBtn as HTMLButtonElement).disabled = !ready;
    const arenaBtn = this.root.querySelector<HTMLButtonElement>('#btn-arena');
    if (arenaBtn) arenaBtn.disabled = !ready;
  }

  private showSub(which: 'settings' | 'controls'): void {
    this.hideAllOverlays();
    (which === 'settings' ? this.settingsEl : this.controlsEl).classList.add('active');
  }

  setLockRetryPrompt(show: boolean): void {
    this.pauseLockNotice.style.display = show ? '' : 'none';
    if (show) {
      const url = typeof window !== 'undefined' ? window.location.href : '';
      this.pauseLockNotice.textContent = `Fare kilidi alınamadı. Devam Et’e tekrar tıkla veya oyunu ayrı bir Chrome penceresinde aç: ${url}`;
    } else {
      this.pauseLockNotice.textContent = '';
    }
    this.pauseResumeBtn.textContent = 'Devam Et';
  }

  setMode(mode: ScreenMode): void {
    this.hideAllOverlays();
    this.hudEl.classList.toggle('active', mode === 'playing');
    if (mode === 'loading') this.loadingEl.classList.add('active');
    else if (mode === 'menu') this.menuEl.classList.add('active');
    else if (mode === 'paused') this.pauseEl.classList.add('active');
    else if (mode === 'terminal') this.terminalEl.classList.add('active');
    else if (mode === 'dead') this.deadEl.classList.add('active');
    else if (mode === 'victory') this.victoryEl.classList.add('active');
    else if (mode === 'cinematic') {
      this.toastEl.classList.remove('show');
      this.interactEl.classList.remove('show');
      this.toastTimer = 0;
      this.cinEl.classList.add('active');
    }
  }

  updateCinematic(fade: number, cardOpacity: number, desc: string, showSkip: boolean): void {
    this.cinFadeEl.style.opacity = String(Math.max(0, Math.min(1, fade)));
    this.cinCardEl.style.opacity = String(Math.max(0, Math.min(1, cardOpacity)));
    this.cinDescEl.textContent = desc;
    this.cinSkipEl.style.display = showSkip ? '' : 'none';
  }

  openDataCenterTerminal(target: PersonnelMatch, currentChoice: DataCenterChoice): void {
    this.termStatusEl.textContent = '';
    this.termRecordsEl.innerHTML = '';
    if (currentChoice !== null) {
      this.termStepEl.textContent = 'Veri merkezi kararı zaten kaydedildi.';
      this.termChoicesEl.style.display = 'none';
      this.termStatusEl.textContent =
        currentChoice === 'broadcast'
          ? 'Seçilen protokol: Kanıt dış merkeze iletildi (Alarm aktif).'
          : 'Seçilen protokol: Tahliye sistemi yerel olarak kapatıldı.';
      return;
    }
    this.termStepEl.textContent = `Sunucu panosundaki hatalı yetki kaydını seç (Personel No ve Vardiya eşleştir):`;
    this.termChoicesEl.style.display = 'none';
    for (const rec of PERSONNEL_POOL) {
      const btn = document.createElement('button');
      btn.className = 'btn';
      btn.textContent = `${rec.badgeId} · ${rec.shift} · ${rec.name}`;
      btn.onclick = () => {
        if (rec.badgeId === target.badgeId) {
          this.termStatusEl.textContent = `Doğrulandı: ${rec.badgeId} (${rec.shift}) hatalı yetki kaynağı.`;
          this.termChoicesEl.style.display = '';
          this.termRecordsEl.style.display = 'none';
        } else {
          this.termStatusEl.textContent = `${rec.badgeId} temiz görünüyor — sunucu odasındaki vardiya panosunu kontrol et.`;
        }
      };
      this.termRecordsEl.appendChild(btn);
    }
    this.termRecordsEl.style.display = '';
  }

  setHasCheckpoint(has: boolean, label?: string): void {
    this.menuContinueBtn.style.display = has ? '' : 'none';
    this.deadContinueBtn.style.display = has ? '' : 'none';
    if (has && label) {
      this.menuContinueBtn.textContent = `Devam Et (${label})`;
      this.deadContinueBtn.textContent = `Son Kayıttan Devam Et (${label})`;
    }
  }

  setVictoryRoute(route: 'loud' | 'quiet', customDesc?: string): void {
    this.victoryDesc.textContent =
      customDesc ??
      (route === 'loud'
        ? 'Yükleme kapısı hızla açıldı ve alarm altında tahliye rampasından yağmura çıkıldı.'
        : 'Uzun bakım geçidinden sessizce dolaşılarak alarm tetiklenmeden tahliye alanına ulaşıldı.');
  }

  showStats(
    mode: 'dead' | 'victory',
    elapsed: number,
    kills: number,
    total: number,
    bestTime: number | null,
    extra?: { logsFound?: number; routeLabel?: string; decisionLabel?: string },
  ): void {
    const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    const html = `
      <span class="k">Süre</span><span class="v">${fmt(elapsed)}</span>
      <span class="k">Etkisizleştirilen</span><span class="v">${kills} / ${total}</span>
      ${extra?.logsFound !== undefined ? `<span class="k">Bulunan Kayıtlar</span><span class="v">${extra.logsFound}</span>` : ''}
      ${extra?.routeLabel ? `<span class="k">Tahliye Rotası</span><span class="v">${extra.routeLabel}</span>` : ''}
      ${extra?.decisionLabel ? `<span class="k">Veri Merkezi Kararı</span><span class="v">${extra.decisionLabel}</span>` : ''}
      ${bestTime !== null ? `<span class="k">En İyi Süre</span><span class="v">${fmt(bestTime)}</span>` : ''}
    `;
    (mode === 'dead' ? this.deadStats : this.victoryStats).innerHTML = html;
  }

  toast(msg: string, dur = 3.2): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    this.toastTimer = dur;
  }

  hitmarker(crit = false): void {
    this.hitEl.classList.toggle('crit', crit);
    this.hitEl.style.opacity = '1';
    this.hitTimer = 0.14;
  }

  togglePerf(): void {
    this.perfVisible = !this.perfVisible;
    this.perfEl.classList.toggle('show', this.perfVisible);
  }

  updatePerf(
    fps: number,
    frameMs: number,
    worst10sMs: number,
    calls: number,
    tris: number,
    renderRes: string,
    gpuName: string,
    profileLabel: string,
    lastEvent: { name: string; peakMs: number } | null,
    recent5sMs?: number[],
  ): void {
    if (!this.perfVisible) return;
    const shortGpu = gpuName.length > 42 ? `${gpuName.slice(0, 42)}…` : gpuName;
    const evLine = lastEvent ? `\nSon: ${lastEvent.name} (${lastEvent.peakMs.toFixed(1)} ms)` : '';
    this.perfTextEl.textContent =
      `FPS: ${fps.toFixed(0)} (${frameMs.toFixed(1)} ms) | 10sn Max: ${worst10sMs.toFixed(1)} ms\n` +
      `Çözünürlük: ${renderRes} | Profil: ${profileLabel}\n` +
      `GPU: ${shortGpu}\n` +
      `Draw: ${calls} | Tri: ${tris}${evLine}`;

    if (this.perfCtx && recent5sMs && recent5sMs.length > 1) {
      const ctx = this.perfCtx;
      const cw = this.perfCanvas.width;
      const ch = this.perfCanvas.height;
      ctx.clearRect(0, 0, cw, ch);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(0, 0, cw, ch);
      // 16.7ms (60 FPS) ve 33.3ms (30 FPS) referans çizgileri
      const y60 = ch - (16.7 / 50) * ch;
      const y30 = ch - (33.3 / 50) * ch;
      ctx.strokeStyle = 'rgba(91,232,150,0.28)';
      ctx.beginPath(); ctx.moveTo(0, y60); ctx.lineTo(cw, y60); ctx.stroke();
      ctx.strokeStyle = 'rgba(240,168,56,0.28)';
      ctx.beginPath(); ctx.moveTo(0, y30); ctx.lineTo(cw, y30); ctx.stroke();

      const n = Math.min(recent5sMs.length, cw);
      const start = recent5sMs.length - n;
      for (let i = 0; i < n; i++) {
        const ms = recent5sMs[start + i];
        const h = Math.min(ch, (ms / 50) * ch);
        ctx.fillStyle = ms > 50 ? '#e23e34' : ms > 20 ? '#f0a838' : '#5be896';
        ctx.fillRect(cw - n + i, ch - h, 1, h);
      }
    }
  }

  update(dt: number, s: HudState, time: number): void {
    this.objEl.textContent = s.objective;
    this.hpVal.textContent = String(Math.ceil(s.hp));
    this.armorVal.textContent = `ZIRH ${Math.ceil(s.armor)}`;
    this.armorVal.style.opacity = s.armor > 0 ? '1' : '0.45';
    this.hpBar.style.width = `${Math.max(0, (s.hp / s.maxHp) * 100)}%`;
    this.armorBar.style.width = `${Math.max(0, (s.armor / Math.max(1, s.maxArmor)) * 100)}%`;
    this.hpBox.classList.toggle('low', s.hp <= 30);
    this.stamBar.style.width = `${Math.max(0, Math.min(100, s.stamina))}%`;
    this.stamBar.classList.toggle('exhausted', s.exhausted);

    this.weaponNameEl.textContent = s.weaponName.toUpperCase();
    this.slotEls.forEach((el, i) => {
      el.classList.toggle('active', i === s.activeSlot);
      const unlocked = s.unlockedSlots[i] ?? true;
      el.style.opacity = unlocked ? '' : '0.28';
      el.style.textDecoration = unlocked ? '' : 'line-through';
    });
    this.ammoMag.textContent = String(s.mag);
    this.ammoRes.textContent = String(s.reserve);
    this.ammoStatus.textContent = s.reloading
      ? 'DOLDURULUYOR...'
      : s.mag === 0
        ? '[R] ŞARJÖR BOŞ'
        : s.flashlight
          ? 'FENER: AÇIK'
          : 'FENER: KAPALI';

    this.crossEl.style.opacity = s.ads ? '0' : '1';
    if (s.interact) {
      this.interactEl.textContent = s.interact;
      this.interactEl.classList.add('show');
    } else {
      this.interactEl.classList.remove('show');
    }

    this.damageEl.style.opacity = String(Math.max(s.hurtFlash, s.hp <= 25 ? 0.25 + 0.12 * Math.sin(time * 5) : 0));
    this.alarmEl.style.opacity = s.alarm ? String(0.35 + 0.35 * Math.sin(time * 4.5)) : '0';

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.classList.remove('show');
    }
    if (this.hitTimer > 0) {
      this.hitTimer -= dt;
      this.hitEl.style.opacity = String(Math.max(0, this.hitTimer / 0.14));
    }
  }
}
