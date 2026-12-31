import type { GraphicsProfile } from './Save';
import type { ScreenMode } from '../ui/HUD';

export const PLAYTEST_SESSION_KEY = 'sektor7.playtest.session.v1';
const MAX_HITCHES = 60;
const MAX_MARKERS = 50;
const TARGET_MINUTES = 45;

export const CHAPTER_NAMES: Record<number, string> = {
  1: 'Sessiz Vardiya',
  2: 'Yedek Güç',
  3: 'Yükleme Deposu',
  4: 'Karantina Laboratuvarı',
  5: 'Batı Bakım Katı',
  6: 'Veri Merkezi',
  7: 'Karantina İhlali',
  8: 'Son Tahliye',
};

export interface ChapterPlaytestStats {
  chapter: number;
  name: string;
  enteredAtSec: number | null;
  completedAtSec: number | null;
  activeSec: number;
  deaths: number;
  damageTaken: number;
  ammoSpent: number;
  medkitsUsed: number;
  armorUsed: number;
  weaponsFound: string[];
  decisions: string[];
  hitchesOver100: number;
}

export interface HitchEntry {
  chapter: number;
  elapsedSec: number;
  frameMs: number;
  lastInteraction: string;
  graphicsProfile: GraphicsProfile;
}

export interface IssueMarker {
  chapter: number;
  elapsedSec: number;
  objective: string;
  note: string;
}

export interface PlaytestSession {
  version: 1;
  sessionId: string;
  startedAtIso: string;
  updatedAtIso: string;
  completed: boolean;
  evacRoute: 'loud' | 'quiet' | null;
  dataChoice: 'broadcast' | 'shutdown' | null;
  graphicsProfile: GraphicsProfile;
  currentChapter: number;
  activePlaySec: number;
  terminalReadSec: number;
  pausedSec: number;
  chapters: Record<number, ChapterPlaytestStats>;
  hitches: HitchEntry[];
  markers: IssueMarker[];
}

function makeEmptyChapters(): Record<number, ChapterPlaytestStats> {
  const out: Record<number, ChapterPlaytestStats> = {};
  for (let ch = 1; ch <= 8; ch++) {
    out[ch] = {
      chapter: ch,
      name: CHAPTER_NAMES[ch],
      enteredAtSec: null,
      completedAtSec: null,
      activeSec: 0,
      deaths: 0,
      damageTaken: 0,
      ammoSpent: 0,
      medkitsUsed: 0,
      armorUsed: 0,
      weaponsFound: [],
      decisions: [],
      hitchesOver100: 0,
    };
  }
  return out;
}

function genSessionId(): string {
  const t = Date.now().toString(36);
  const r = Math.floor(Math.random() * 0xffff).toString(36).padStart(3, '0');
  return `pt-${t}-${r}`;
}

export function isPlaytestSearch(search: string): boolean {
  return new URLSearchParams(search).get('playtest') === '1';
}

export function fmtDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export class PlaytestTracker {
  private session: PlaytestSession | null = null;
  private dirty = false;
  private lastPersistAt = 0;

  constructor(private storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined = globalThis.localStorage) {}

  get activeSession(): PlaytestSession | null {
    return this.session;
  }

  /** Yeni Oyun ile benzersiz bir test oturumu başlatır. */
  startNewSession(graphicsProfile: GraphicsProfile): PlaytestSession {
    const now = new Date().toISOString();
    const chapters = makeEmptyChapters();
    chapters[1].enteredAtSec = 0;
    this.session = {
      version: 1,
      sessionId: genSessionId(),
      startedAtIso: now,
      updatedAtIso: now,
      completed: false,
      evacRoute: null,
      dataChoice: null,
      graphicsProfile,
      currentChapter: 1,
      activePlaySec: 0,
      terminalReadSec: 0,
      pausedSec: 0,
      chapters,
      hitches: [],
      markers: [],
    };
    this.persist(true);
    return this.session;
  }

  /** Devam Et, ölümden devam veya sayfa yenileme sonrası mevcut oturumu kaldığı yerden sürdürür. */
  resumeOrLoadSession(graphicsProfile: GraphicsProfile, fallbackChapter = 1): PlaytestSession {
    if (this.session) {
      this.session.graphicsProfile = graphicsProfile;
      this.setChapter(fallbackChapter);
      return this.session;
    }
    const loaded = this.loadFromStorage();
    if (loaded) {
      this.session = loaded;
      this.session.graphicsProfile = graphicsProfile;
      this.setChapter(fallbackChapter);
      return this.session;
    }
    const fresh = this.startNewSession(graphicsProfile);
    this.setChapter(fallbackChapter);
    return fresh;
  }

  loadFromStorage(): PlaytestSession | null {
    try {
      const raw = this.storage?.getItem(PLAYTEST_SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as PlaytestSession;
      if (!parsed || parsed.version !== 1 || typeof parsed.sessionId !== 'string') return null;
      const chapters = makeEmptyChapters();
      for (let ch = 1; ch <= 8; ch++) {
        const src = parsed.chapters?.[ch];
        if (src) {
          chapters[ch] = {
            ...chapters[ch],
            ...src,
            chapter: ch,
            name: CHAPTER_NAMES[ch],
            weaponsFound: Array.isArray(src.weaponsFound) ? [...src.weaponsFound] : [],
            decisions: Array.isArray(src.decisions) ? [...src.decisions] : [],
          };
        }
      }
      return {
        ...parsed,
        chapters,
        hitches: Array.isArray(parsed.hitches) ? parsed.hitches.slice(0, MAX_HITCHES) : [],
        markers: Array.isArray(parsed.markers) ? parsed.markers.slice(0, MAX_MARKERS) : [],
      };
    } catch {
      return null;
    }
  }

  /** Her karede localStorage'a yazmaz; yalnızca olay anında veya belirlenen aralıkta kaydeder. */
  persist(force = false): void {
    if (!this.session) return;
    const now = Date.now();
    if (!force && (!this.dirty || now - this.lastPersistAt < 4000)) return;
    this.session.updatedAtIso = new Date(now).toISOString();
    try {
      this.storage?.setItem(PLAYTEST_SESSION_KEY, JSON.stringify(this.session));
      this.dirty = false;
      this.lastPersistAt = now;
    } catch { /* özel mod vb. */ }
  }

  /** Aktif oyun, terminal okuma ve duraklatma sürelerini ayırır; arka plan sekmesini saymaz. */
  tick(rawDtSec: number, mode: ScreenMode, docHidden: boolean): void {
    if (!this.session || docHidden) return;
    const dt = Math.min(0.25, Math.max(0, rawDtSec));
    if (dt <= 0) return;
    if (mode === 'playing') {
      this.session.activePlaySec += dt;
      const ch = this.session.chapters[this.session.currentChapter];
      if (ch) ch.activeSec += dt;
      this.dirty = true;
    } else if (mode === 'terminal') {
      this.session.terminalReadSec += dt;
      this.dirty = true;
    } else if (mode === 'paused') {
      this.session.pausedSec += dt;
      this.dirty = true;
    }
  }

  /** Bölüm geçişlerini kaydeder; aynı bölüm tekrar girildiğinde başlangıç/bitişi iki kez yazmaz. */
  setChapter(chapter: number): void {
    if (!this.session) return;
    const clamped = Math.max(1, Math.min(8, Math.floor(chapter)));
    const prev = this.session.currentChapter;
    if (clamped > prev) {
      for (let c = prev; c < clamped; c++) {
        const entry = this.session.chapters[c];
        if (entry && entry.completedAtSec === null) {
          entry.completedAtSec = Number(this.session.activePlaySec.toFixed(1));
        }
      }
    }
    this.session.currentChapter = clamped;
    const cur = this.session.chapters[clamped];
    if (cur && cur.enteredAtSec === null) {
      cur.enteredAtSec = Number(this.session.activePlaySec.toFixed(1));
    }
    this.dirty = true;
    if (clamped !== prev) this.persist(true);
  }

  setGraphicsProfile(profile: GraphicsProfile): void {
    if (!this.session) return;
    this.session.graphicsProfile = profile;
    this.dirty = true;
  }

  recordDamage(amount: number): void {
    if (!this.session || amount <= 0) return;
    const ch = this.session.chapters[this.session.currentChapter];
    if (ch) ch.damageTaken = Math.round((ch.damageTaken + amount) * 10) / 10;
    this.dirty = true;
  }

  recordDeath(): void {
    if (!this.session) return;
    const ch = this.session.chapters[this.session.currentChapter];
    if (ch) ch.deaths += 1;
    this.persist(true);
  }

  recordAmmoSpent(count = 1): void {
    if (!this.session || count <= 0) return;
    const ch = this.session.chapters[this.session.currentChapter];
    if (ch) ch.ammoSpent += count;
    this.dirty = true;
  }

  recordMedkit(): void {
    if (!this.session) return;
    const ch = this.session.chapters[this.session.currentChapter];
    if (ch) ch.medkitsUsed += 1;
    this.persist(true);
  }

  recordArmor(): void {
    if (!this.session) return;
    const ch = this.session.chapters[this.session.currentChapter];
    if (ch) ch.armorUsed += 1;
    this.persist(true);
  }

  recordWeaponFound(weaponName: string): void {
    if (!this.session) return;
    const ch = this.session.chapters[this.session.currentChapter];
    if (ch && !ch.weaponsFound.includes(weaponName)) {
      ch.weaponsFound.push(weaponName);
      this.persist(true);
    }
  }

  recordDecision(label: string): void {
    if (!this.session) return;
    const ch = this.session.chapters[this.session.currentChapter];
    if (ch && !ch.decisions.includes(label)) {
      ch.decisions.push(label);
      this.persist(true);
    }
  }

  recordDataChoice(choice: 'broadcast' | 'shutdown'): void {
    if (!this.session) return;
    this.session.dataChoice = choice;
    this.recordDecision(choice === 'broadcast' ? 'Veri Merkezi: Kanıt Gönderildi' : 'Veri Merkezi: Sistem Yerel Kapatıldı');
  }

  recordEvacRoute(route: 'loud' | 'quiet'): void {
    if (!this.session) return;
    this.session.evacRoute = route;
    this.recordDecision(route === 'loud' ? 'Tahliye: Yükleme Rampası (Gürültülü)' : 'Tahliye: Bakım Hattı (Sessiz)');
  }

  recordVictory(): void {
    if (!this.session) return;
    const ch8 = this.session.chapters[8];
    if (ch8 && ch8.completedAtSec === null) {
      ch8.completedAtSec = Number(this.session.activePlaySec.toFixed(1));
    }
    this.session.completed = true;
    this.persist(true);
  }

  recordHitch(frameMs: number, lastInteraction: string, graphicsProfile: GraphicsProfile): void {
    if (!this.session || frameMs <= 100) return;
    const ch = this.session.chapters[this.session.currentChapter];
    if (ch) ch.hitchesOver100 += 1;
    if (this.session.hitches.length < MAX_HITCHES) {
      this.session.hitches.push({
        chapter: this.session.currentChapter,
        elapsedSec: Number(this.session.activePlaySec.toFixed(1)),
        frameMs: Number(frameMs.toFixed(1)),
        lastInteraction: lastInteraction || 'oynanis',
        graphicsProfile,
      });
    }
    this.dirty = true;
  }

  addIssueMarker(objective: string): IssueMarker | null {
    if (!this.session) return null;
    if (this.session.markers.length >= MAX_MARKERS) return null;
    const marker: IssueMarker = {
      chapter: this.session.currentChapter,
      elapsedSec: Number(this.session.activePlaySec.toFixed(1)),
      objective,
      note: 'Burada sorun yaşadım',
    };
    this.session.markers.push(marker);
    this.persist(true);
    return marker;
  }

  buildMarkdownReport(): string {
    const s = this.session ?? this.loadFromStorage();
    if (!s) return '# karantina-03 Oyuncu Test Raporu\n\nAktif test oturumu bulunamadı.\n';

    const activeMin = s.activePlaySec / 60;
    const diffMin = activeMin - TARGET_MINUTES;
    const diffLabel =
      Math.abs(diffMin) < 0.5
        ? '45 dakikalık tasarım hedefine çok yakın'
        : diffMin < 0
          ? `45 dakikalık tasarım hedefinden ${Math.abs(diffMin).toFixed(1)} dk kısa`
          : `45 dakikalık tasarım hedefinden ${diffMin.toFixed(1)} dk uzun`;

    const lines: string[] = [
      '# karantina-03 — Yerel Oyuncu Test Raporu',
      '',
      `- **Oturum Kimliği:** \`${s.sessionId}\``,
      `- **Durum:** ${s.completed ? 'Tamamlandı (Tahliye)' : `Devam Ediyor / Yarıda Bırakıldı (Bölüm ${s.currentChapter})`}`,
      `- **Grafik Profili:** ${s.graphicsProfile}`,
      `- **Aktif Oynanış Süresi:** ${fmtDuration(s.activePlaySec)} (${activeMin.toFixed(1)} dk) — ${diffLabel}`,
      `- **Terminal Okuma Süresi:** ${fmtDuration(s.terminalReadSec)}`,
      `- **Duraklatma Süresi:** ${fmtDuration(s.pausedSec)}`,
      `- **Veri Merkezi Kararı:** ${s.dataChoice === 'broadcast' ? 'Kanıt Gönderildi' : s.dataChoice === 'shutdown' ? 'Yerel Kapatıldı' : 'Henüz seçilmedi'}`,
      `- **Tahliye Rotası:** ${s.evacRoute === 'loud' ? 'Yükleme Rampası (Gürültülü)' : s.evacRoute === 'quiet' ? 'Bakım Hattı (Sessiz)' : 'Henüz seçilmedi'}`,
      '',
      '> **Not:** Bu rapor tek bir yerel oynanış oturumunun ölçümüdür; tek bir denemenin süresi veya zorluk deneyimi bütün oyunculara genellenemez.',
      '',
      '## Bölüm Bazında Özet',
      '',
      '| Bölüm | Adı | Aktif Süre | Ölüm | Alınan Hasar | Harcanan Mermi | İyileştirme | Bulunan Silahlar | >100 ms Takılma | Kararlar / Çözümler |',
      '|---|---|---:|---:|---:|---:|---:|---|---:|---|',
    ];

    for (let ch = 1; ch <= 8; ch++) {
      const c = s.chapters[ch];
      const weapons = c.weaponsFound.length ? c.weaponsFound.join(', ') : '-';
      const decs = c.decisions.length ? c.decisions.join('; ') : '-';
      lines.push(
        `| ${ch} | ${c.name} | ${fmtDuration(c.activeSec)} | ${c.deaths} | ${c.damageTaken} | ${c.ammoSpent} | ${c.medkitsUsed} | ${weapons} | ${c.hitchesOver100} | ${decs} |`,
      );
    }

    lines.push('', `## 100 ms Üzeri Takılmalar (${s.hitches.length}/${MAX_HITCHES} kayıt)`, '');
    if (s.hitches.length === 0) {
      lines.push('Aktif oynanış sırasında 100 ms üzerinde kare kaydedilmedi.');
    } else {
      lines.push('| Bölüm | Oynanış Zamanı | Kare Süresi | Son Etkileşim | Profil |', '|---|---:|---:|---|---|');
      for (const h of s.hitches) {
        lines.push(`| ${h.chapter} | ${fmtDuration(h.elapsedSec)} | ${h.frameMs.toFixed(1)} ms | ${h.lastInteraction} | ${h.graphicsProfile} |`);
      }
    }

    lines.push('', `## Oyuncu Sorun İşaretleri (F4) (${s.markers.length}/${MAX_MARKERS})`, '');
    if (s.markers.length === 0) {
      lines.push('F4 ile işaretlenen sorun yok.');
    } else {
      lines.push('| Bölüm | Oynanış Zamanı | Görev | Not |', '|---|---:|---|---|');
      for (const m of s.markers) {
        lines.push(`| ${m.chapter} | ${fmtDuration(m.elapsedSec)} | ${m.objective} | ${m.note} |`);
      }
    }
    lines.push('');
    return lines.join('\n');
  }

  buildJsonReport(): string {
    const s = this.session ?? this.loadFromStorage();
    return JSON.stringify(s ?? { error: 'no-active-session' }, null, 2);
  }

  downloadReport(fmt: 'md' | 'json'): boolean {
    const s = this.session ?? this.loadFromStorage();
    if (!s || typeof document === 'undefined') return false;
    this.persist(true);
    const content = fmt === 'md' ? this.buildMarkdownReport() : this.buildJsonReport();
    const mime = fmt === 'md' ? 'text/markdown;charset=utf-8' : 'application/json;charset=utf-8';
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sektor7-playtest-${s.sessionId}.${fmt}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }
}
