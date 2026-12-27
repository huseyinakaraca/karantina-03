import type { Settings } from '../save/Save';
import { DataCenterChoice, PERSONNEL_POOL, PersonnelMatch } from '../core/Campaign';

export type ScreenMode = 'loading' | 'menu' | 'playing' | 'paused' | 'terminal' | 'dead' | 'victory';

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
  onStart(): void;
  onContinue?(): void;
  onStartArena?(): void;
  onResume(): void;
  onRestart(): void;
  onMenu(): void;
  onSettingsChange(s: Settings): void;
  onDataChoice?(choice: Exclude<DataCenterChoice, null>): void;
  onTerminalClose?(): void;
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

  constructor(container: HTMLElement, private settings: Settings, private cb: HudCallbacks) {
    this.root = container;
    this.build();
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
        <div class="hud-perf" id="hud-perf"></div>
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
          <div class="tag">SEKTÖR-7 · BAŞLATILIYOR</div>
          <h2 style="margin-bottom:8px">KARANTİNA PROTOKOLÜ</h2>
          <p class="desc" id="loading-stage" style="color:#9ad8c8;margin:0">Dokular hazırlanıyor...</p>
        </div>
      </div>

      <div class="overlay menu-left" id="scr-menu">
        <div class="panel transparent">
          <div class="tag">BİRİM 03 · 4. AŞAMA</div>
          <div class="title">SEKTÖR-7</div>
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
          <h2>SEKTÖR-7</h2>
          <p class="desc" id="pause-lock-notice" style="display:none;color:#ffb84d;margin-bottom:12px">Oyunu ayrı bir Chrome penceresinde aç: http://127.0.0.1:5188/</p>
          <div class="btn-col">
            <button class="btn primary" id="btn-resume">Devam Et</button>
            <button class="btn" id="btn-pause-settings">Ayarlar</button>
            <button class="btn" id="btn-pause-controls">Kontroller</button>
            <button class="btn" id="btn-pause-restart">Yeniden Başlat</button>
            <button class="btn danger" id="btn-pause-menu">Ana Menü</button>
          </div>
        </div>
      </div>

      <div class="overlay" id="scr-settings">
        <div class="panel">
          <div class="tag">SİSTEM</div>
          <h2>AYARLAR</h2>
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
            <label for="opt-vol">Ses Düzeyi</label>
            <input type="range" id="opt-vol" min="0" max="1" step="0.05" value="${this.settings.volume}" />
            <span class="val" id="val-vol">${Math.round(this.settings.volume * 100)}%</span>
          </div>
          <div class="setting-row">
            <label for="opt-graphics">Grafik Profili</label>
            <select id="opt-graphics" style="background:#0f181c;color:#e4ecee;border:1px solid rgba(130,175,185,0.35);padding:5px 10px;border-radius:3px;font:inherit">
              <option value="low" ${this.settings.graphics === 'low' ? 'selected' : ''}>Düşük</option>
              <option value="medium" ${this.settings.graphics === 'medium' ? 'selected' : ''}>Orta</option>
              <option value="high" ${this.settings.graphics === 'high' ? 'selected' : ''}>Yüksek</option>
            </select>
            <span class="val" id="val-graphics">${this.settings.graphics === 'low' ? 'Düşük' : this.settings.graphics === 'high' ? 'Yüksek' : 'Orta'}</span>
          </div>
          <div class="setting-row">
            <label for="opt-shadows">Gölgeler</label>
            <input type="checkbox" id="opt-shadows" ${this.settings.shadows ? 'checked' : ''} />
            <span class="val"></span>
          </div>
          <div class="btn-col" style="margin-top:16px">
            <button class="btn primary" id="btn-settings-back">Geri</button>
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
            <button class="btn" id="btn-vic-menu">Ana Menü</button>
          </div>
        </div>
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

    q('#btn-menu-settings').onclick = () => { this.subBack = 'menu'; this.showSub('settings'); };
    q('#btn-pause-settings').onclick = () => { this.subBack = 'paused'; this.showSub('settings'); };
    q('#btn-menu-controls').onclick = () => { this.subBack = 'menu'; this.showSub('controls'); };
    q('#btn-pause-controls').onclick = () => { this.subBack = 'paused'; this.showSub('controls'); };
    q('#btn-settings-back').onclick = () => this.setMode(this.subBack);
    q('#btn-controls-back').onclick = () => this.setMode(this.subBack);

    const sens = q('#opt-sens') as HTMLInputElement;
    const fov = q('#opt-fov') as HTMLInputElement;
    const vol = q('#opt-vol') as HTMLInputElement;
    const gfx = q('#opt-graphics') as HTMLSelectElement;
    const sh = q('#opt-shadows') as HTMLInputElement;
    gfx.onchange = () => {
      const p = (gfx.value === 'low' || gfx.value === 'high' ? gfx.value : 'medium') as Settings['graphics'];
      this.settings.graphics = p;
      this.settings.shadows = p !== 'low';
      sh.checked = this.settings.shadows;
      q('#val-graphics').textContent = p === 'low' ? 'Düşük' : p === 'high' ? 'Yüksek' : 'Orta';
      this.cb.onSettingsChange({ ...this.settings });
    };
    sens.oninput = () => {
      this.settings.sensitivity = parseFloat(sens.value);
      q('#val-sens').textContent = this.settings.sensitivity.toFixed(2);
      this.cb.onSettingsChange({ ...this.settings });
    };
    fov.oninput = () => {
      this.settings.fov = parseInt(fov.value, 10);
      q('#val-fov').textContent = `${this.settings.fov}°`;
      this.cb.onSettingsChange({ ...this.settings });
    };
    vol.oninput = () => {
      this.settings.volume = parseFloat(vol.value);
      q('#val-vol').textContent = `${Math.round(this.settings.volume * 100)}%`;
      this.cb.onSettingsChange({ ...this.settings });
    };
    sh.onchange = () => {
      this.settings.shadows = sh.checked;
      this.cb.onSettingsChange({ ...this.settings });
    };
  }

  private hideAllOverlays(): void {
    [this.loadingEl, this.menuEl, this.pauseEl, this.terminalEl, this.settingsEl, this.controlsEl, this.deadEl, this.victoryEl].forEach((el) => el.classList.remove('active'));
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
    profile: string,
  ): void {
    if (!this.perfVisible) return;
    const shortGpu = gpuName.length > 54 ? `${gpuName.slice(0, 54)}…` : gpuName;
    this.perfEl.textContent =
      `FPS: ${fps.toFixed(0)} (${frameMs.toFixed(1)} ms) | 10sn Max: ${worst10sMs.toFixed(1)} ms\n` +
      `Çözünürlük: ${renderRes} (DPR ${window.devicePixelRatio.toFixed(2)}) | Profil: ${profile}\n` +
      `GPU: ${shortGpu}\n` +
      `Draw: ${calls} | Tri: ${tris}`;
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
