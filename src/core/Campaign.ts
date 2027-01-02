/**
 * karantina-03 — 8 Bölümlük Karantina ve Tahliye Senaryo Durum Makinesi
 * Tüm görev kimlikleri, ön koşullar, bulmacalar, kararlar ve kayıt verileri tek kaynaktan yönetilir.
 */

export type CircuitMode = 'none' | 'lights' | 'doors' | 'both';
export type DataCenterChoice = 'broadcast' | 'shutdown' | null;
export type EvacRoute = 'loud' | 'quiet';

export interface PersonnelMatch {
  badgeId: string;
  shift: string;
  name: string;
}

export const PERSONNEL_POOL: PersonnelMatch[] = [
  { badgeId: 'S7-408', shift: 'GECE-B', name: 'Dr. K. Arslan' },
  { badgeId: 'S7-219', shift: 'GECE-A', name: 'Müh. E. Yılmaz' },
  { badgeId: 'S7-734', shift: 'VARDİYA-3', name: 'Tekn. D. Kaya' },
  { badgeId: 'S7-512', shift: 'GECE-C', name: 'Uzm. S. Demir' },
];

export interface CampaignState {
  // Bölüm 1: Sessiz Vardiya
  terminalUsed: boolean;
  starterAmmoPicked: boolean;
  // Bölüm 2: Yedek Güç (2 devre + sigorta)
  circuitMode: CircuitMode;
  fusePicked: boolean;
  fuseInstalled: boolean;
  powerOn: boolean;
  // Bölüm 3: Yükleme Deposu (forklift kestirmesi + yük yönlendirme)
  forkliftBypassOpened: boolean;
  freightRerouted: boolean;
  // Bölüm 4: Karantina Laboratuvarı (havalandırma basıncı + kayıt + asansör)
  valveA: number; // 0..3 (her adım +20 kPa)
  valveB: number; // 0..3 (her adım -10 kPa) -> hedef net: 40 + A*20 - B*10 = 60 kPa (örn. A=2, B=2 veya A=1, B=0)
  pressureStabilized: boolean;
  raf04Opened: boolean;
  logRead: boolean;
  elevatorCalled: boolean;
  // Bölüm 5: Batı Bakım Katı (su basmış elektrik bölümü + kestirme)
  waterDrained: boolean;
  westPowerCut: boolean;
  westReinforcementsWoken: boolean;
  shortcutOpened: boolean;
  // Bölüm 6: Veri Merkezi (personel eşleştirme + final seçimi)
  targetPersonnelIdx: number;
  dataCenterUnlocked: boolean;
  dataChoice: DataCenterChoice;
  // Bölüm 7: Karantina İhlali (sıkışan servis kapısı / kestirme aşımı)
  breachActive: boolean;
  breachCleared: boolean;
  // Bölüm 8: Son Tahliye
  loadingDoorOpened: boolean;
  quietDoorOpened: boolean;
  evacRoute: EvacRoute;
  evacRadioCalled: boolean;
  evacBoarded: boolean;
  // İstatistik
  logsFound: string[];
}

export function createInitialCampaignState(seedIdx?: number): CampaignState {
  const idx =
    typeof seedIdx === 'number' && Number.isFinite(seedIdx)
      ? Math.abs(Math.floor(seedIdx)) % PERSONNEL_POOL.length
      : Math.floor(Math.random() * PERSONNEL_POOL.length);
  return {
    terminalUsed: false,
    starterAmmoPicked: false,
    circuitMode: 'none',
    fusePicked: false,
    fuseInstalled: false,
    powerOn: false,
    forkliftBypassOpened: false,
    freightRerouted: false,
    valveA: 0,
    valveB: 2, // Başlangıç basıncı: 40 + 0 - 20 = 20 kPa (Düşük! Hedef: 60 kPa)
    pressureStabilized: false,
    raf04Opened: false,
    logRead: false,
    elevatorCalled: false,
    waterDrained: false,
    westPowerCut: false,
    westReinforcementsWoken: false,
    shortcutOpened: false,
    targetPersonnelIdx: idx,
    dataCenterUnlocked: false,
    dataChoice: null,
    breachActive: false,
    breachCleared: false,
    loadingDoorOpened: false,
    quietDoorOpened: false,
    evacRoute: 'quiet',
    evacRadioCalled: false,
    evacBoarded: false,
    logsFound: [],
  };
}

/** Havalandırma basıncı hesabı (kPa). Hedef güvenli aralık: tam 60 kPa. */
export function computeVentPressure(s: Pick<CampaignState, 'valveA' | 'valveB'>): number {
  return 40 + s.valveA * 20 - s.valveB * 10;
}

export function isPressureSafe(s: Pick<CampaignState, 'valveA' | 'valveB'>): boolean {
  return computeVentPressure(s) === 60;
}

/** Su basmış elektrik bölümü güvenli mi? (Suyu tahliye et VEYA elektriği kes) */
export function isWestHazardCleared(s: Pick<CampaignState, 'waterDrained' | 'westPowerCut'>): boolean {
  return s.waterDrained || s.westPowerCut;
}

/** Veri merkezi hedef personel kaydı (her oynayışta çözülebilir ve kayda dahil). */
export function getTargetPersonnel(s: Pick<CampaignState, 'targetPersonnelIdx'>): PersonnelMatch {
  const i = Math.abs(Math.floor(s.targetPersonnelIdx || 0)) % PERSONNEL_POOL.length;
  return PERSONNEL_POOL[i];
}

export interface MissingMission {
  id: string;
  label: string;
  location: string;
}

/**
 * Zorunlu ana görevler (sessiz çıkış kilidi ve tahliye durum özeti tek kaynaktan beslenir).
 * İsteğe bağlı kayıtlar, tüm silahlar, tüm zombiler veya hem pompa hem kesici zorunlu değildir.
 */
export function getMissingMandatoryMissions(s: CampaignState): MissingMission[] {
  const out: MissingMission[] = [];
  if (!s.powerOn) out.push({ id: 'power', label: 'Gücü aç', location: 'Jeneratör Odası' });
  if (!s.terminalUsed) out.push({ id: 'terminal', label: 'Depo geçiş izni ver', location: 'Güvenlik Noktası' });
  if (!s.freightRerouted) out.push({ id: 'freight', label: 'Sıkışan yükü yönlendir', location: 'Yükleme Deposu' });
  if (!s.pressureStabilized) out.push({ id: 'pressure', label: 'Havalandırmayı 60 kPa yap', location: 'Laboratuvar' });
  if (!s.elevatorCalled) out.push({ id: 'elevator', label: 'Çıkış terminalini onayla', location: 'Laboratuvar' });
  if (!isWestHazardCleared(s)) out.push({ id: 'west_hazard', label: 'Elektrikli suyu gider (pompa veya kesici)', location: 'Batı Bakım' });
  if (s.dataChoice === null) out.push({ id: 'data_choice', label: 'Tahliye yetkisini doğrula', location: 'Veri Merkezi' });
  return out;
}

/** Sessiz bakım yolu yalnızca tüm zorunlu ana görevler tamamlandığında açılabilir. */
export function canOpenQuietExit(s: CampaignState): boolean {
  return getMissingMandatoryMissions(s).length === 0;
}

/** Oyuncunun zaferi tetiklemesi için telsiz çağrısı + kurtarma aracına biniş gerekir. */
export function canTriggerVictory(s: CampaignState): boolean {
  return s.evacRadioCalled && s.evacBoarded;
}

/** Aktif bölüm numarası (1..8). Terminal/başlangıç mühimmatı atlanıp jeneratöre geçildiyse gerçek ilerlemeyi yansıtır. */
export function getCurrentChapter(s: CampaignState): number {
  const startedGen = s.circuitMode !== 'none' || s.fusePicked || s.fuseInstalled || s.powerOn;
  if ((!s.terminalUsed || !s.starterAmmoPicked) && !startedGen) return 1;
  if (!s.powerOn) return 2;
  if (!s.freightRerouted) return 3;
  if (!s.elevatorCalled) return 4;
  if (!isWestHazardCleared(s)) return 5;
  if (s.dataChoice === null) return 6;
  if (s.breachActive && !s.breachCleared && !s.loadingDoorOpened && !s.quietDoorOpened) return 7;
  return 8;
}

/** HUD'da gösterilecek tek kısa Türkçe görev cümlesi. */
export function getShortObjective(s: CampaignState): string {
  const startedGen = s.circuitMode !== 'none' || s.fusePicked || s.fuseInstalled || s.powerOn;
  if (!startedGen) {
    if (!s.terminalUsed && !s.starterAmmoPicked) return 'Başlangıç 9mm mühimmatını al ve güvenlik terminalini incele.';
    if (s.terminalUsed && !s.starterAmmoPicked) return 'Kasadaki 9mm mühimmatı al ve bakım geçidine ilerle.';
    if (!s.terminalUsed && s.starterAmmoPicked) return 'Güvenlik terminalini incele ve bakım geçidine ulaş.';
  }
  if (!s.powerOn) {
    if (s.circuitMode === 'none') {
      if (s.fusePicked) return 'Yedek sigortayı jeneratör panosuna tak ve gücü aç.';
      return 'Jeneratör odasında yedek güç devresini seç.';
    }
    if (!s.fusePicked) return 'Bakım odasından yedek sigortayı bul.';
    return 'Sigortayı jeneratör panosuna tak ve kapı gücünü aç.';
  }
  if (!s.terminalUsed) return 'Güvenlik terminalinden depo geçişine izin ver.';
  if (!s.freightRerouted) return 'Depoda yük kontrol panelinden sıkışan yükü yönlendir.';
  if (!s.pressureStabilized) return 'Laboratuvarda havalandırma basıncını 60 kPa yap.';
  if (!s.elevatorCalled) return 'Karantina kaydını oku ve tahliye asansörünü çağır.';
  if (!isWestHazardCleared(s)) return 'Batı bakımda suyu tahliye et veya elektriği kes.';
  if (s.dataChoice === null) return 'Veri merkezinde hatalı tahliye yetkisini bul ve karar ver.';
  if (s.breachActive && !s.breachCleared && !s.loadingDoorOpened && !s.quietDoorOpened) {
    return 'Sıkışan servis kapısını aç veya kestirmeden tahliyeye ulaş.';
  }
  if (s.loadingDoorOpened || s.quietDoorOpened) {
    if (!s.evacRadioCalled) return 'Tahliye telsizinden konumunu bildir.';
    return 'Kurtarma aracına binip tahliyeyi tamamla.';
  }
  return 'Yükleme kapısını hızla aç veya bakım yolundan sessizce çık.';
}

/** Final sonuç ekranı için seçime + rotaya özel kısa Türkçe özet. */
export function getEndingSummary(s: Pick<CampaignState, 'dataChoice' | 'evacRoute'>): string {
  const routeTxt =
    s.evacRoute === 'loud'
      ? 'Yükleme kapısını alarm altında açarak hızlı tahliye yaptın.'
      : 'Bakım hattının mekanik kilidini çözerek sessizce çıktın.';
  const choiceTxt =
    s.dataChoice === 'broadcast'
      ? 'Karantina ihlali kanıtları dış merkeze iletildi; tahliye protokolü durduruldu.'
      : 'Otomatik tahliye sistemi yerel olarak kapatıldı; enfekte sızıntısı sessizce önlendi.';
  return `${routeTxt} ${choiceTxt}`;
}

/** Eski kayıtlarla tam uyumlu güvenli normalizasyon. */
export function sanitizeCampaignState(
  raw: unknown,
  legacyWorld?: {
    terminalUsed?: boolean;
    powerOn?: boolean;
    logRead?: boolean;
    elevatorCalled?: boolean;
    shortcutOpened?: boolean;
    loadingDoorOpened?: boolean;
    quietDoorOpened?: boolean;
  },
): CampaignState {
  const base = createInitialCampaignState(0);
  if (legacyWorld) {
    base.terminalUsed = Boolean(legacyWorld.terminalUsed);
    base.starterAmmoPicked = Boolean(legacyWorld.terminalUsed || legacyWorld.powerOn);
    base.powerOn = Boolean(legacyWorld.powerOn);
    if (base.powerOn) {
      base.circuitMode = 'both';
      base.fusePicked = true;
      base.fuseInstalled = true;
    }
    base.logRead = Boolean(legacyWorld.logRead);
    base.elevatorCalled = Boolean(legacyWorld.elevatorCalled);
    if (base.elevatorCalled) {
      base.freightRerouted = true;
      base.pressureStabilized = true;
    }
    base.shortcutOpened = Boolean(legacyWorld.shortcutOpened);
    base.loadingDoorOpened = Boolean(legacyWorld.loadingDoorOpened);
    base.quietDoorOpened = Boolean(legacyWorld.quietDoorOpened);
    if (base.loadingDoorOpened) base.evacRoute = 'loud';
  }
  if (!raw || typeof raw !== 'object') return base;
  const o = raw as Record<string, unknown>;
  const cm = o.circuitMode;
  const dc = o.dataChoice;
  const powerOnVal = typeof o.powerOn === 'boolean' ? o.powerOn : base.powerOn;
  const freightReroutedVal = typeof o.freightRerouted === 'boolean' ? o.freightRerouted : base.freightRerouted;
  const pressureStabilizedVal = typeof o.pressureStabilized === 'boolean' ? o.pressureStabilized : base.pressureStabilized;
  const logReadVal = typeof o.logRead === 'boolean' ? o.logRead : base.logRead;
  const elevatorCalledVal = typeof o.elevatorCalled === 'boolean' ? o.elevatorCalled : base.elevatorCalled;
  const waterDrainedVal = typeof o.waterDrained === 'boolean' ? o.waterDrained : base.waterDrained;
  const westPowerCutVal = typeof o.westPowerCut === 'boolean' ? o.westPowerCut : base.westPowerCut;
  const alreadyPastWarehouse =
    freightReroutedVal || pressureStabilizedVal || logReadVal || elevatorCalledVal || waterDrainedVal || westPowerCutVal;
  const terminalUsedVal =
    (typeof o.terminalUsed === 'boolean' ? o.terminalUsed : base.terminalUsed) || (powerOnVal && alreadyPastWarehouse);
  const dataChoiceVal: DataCenterChoice = dc === 'broadcast' || dc === 'shutdown' ? dc : base.dataChoice;
  const legacyAdvanced = dataChoiceVal !== null;
  const waterDrainedOut = (typeof o.waterDrained === 'boolean' ? o.waterDrained : base.waterDrained) || (legacyAdvanced && !(typeof o.westPowerCut === 'boolean' && o.westPowerCut));
  const westPowerCutOut = typeof o.westPowerCut === 'boolean' ? o.westPowerCut : base.westPowerCut;
  const loadingOut = typeof o.loadingDoorOpened === 'boolean' ? o.loadingDoorOpened : base.loadingDoorOpened;
  const quietOut = typeof o.quietDoorOpened === 'boolean' ? o.quietDoorOpened : base.quietDoorOpened;
  return {
    terminalUsed: terminalUsedVal || legacyAdvanced,
    starterAmmoPicked: typeof o.starterAmmoPicked === 'boolean' ? o.starterAmmoPicked : (powerOnVal || base.starterAmmoPicked),
    circuitMode: cm === 'none' || cm === 'lights' || cm === 'doors' || cm === 'both' ? cm : base.circuitMode,
    fusePicked: typeof o.fusePicked === 'boolean' ? o.fusePicked : base.fusePicked,
    fuseInstalled: typeof o.fuseInstalled === 'boolean' ? o.fuseInstalled : base.fuseInstalled,
    powerOn: powerOnVal || legacyAdvanced,
    forkliftBypassOpened: typeof o.forkliftBypassOpened === 'boolean' ? o.forkliftBypassOpened : base.forkliftBypassOpened,
    freightRerouted: freightReroutedVal || elevatorCalledVal,
    valveA: typeof o.valveA === 'number' && Number.isFinite(o.valveA) ? Math.max(0, Math.min(3, Math.floor(o.valveA))) : base.valveA,
    valveB: typeof o.valveB === 'number' && Number.isFinite(o.valveB) ? Math.max(0, Math.min(3, Math.floor(o.valveB))) : base.valveB,
    pressureStabilized: pressureStabilizedVal || elevatorCalledVal,
    raf04Opened: typeof o.raf04Opened === 'boolean' ? o.raf04Opened : base.raf04Opened,
    logRead: logReadVal,
    elevatorCalled: elevatorCalledVal,
    waterDrained: waterDrainedOut,
    westPowerCut: westPowerCutOut,
    westReinforcementsWoken: typeof o.westReinforcementsWoken === 'boolean' ? o.westReinforcementsWoken : base.westReinforcementsWoken,
    shortcutOpened: typeof o.shortcutOpened === 'boolean' ? o.shortcutOpened : base.shortcutOpened,
    targetPersonnelIdx:
      typeof o.targetPersonnelIdx === 'number' && Number.isFinite(o.targetPersonnelIdx)
        ? Math.abs(Math.floor(o.targetPersonnelIdx)) % PERSONNEL_POOL.length
        : base.targetPersonnelIdx,
    dataCenterUnlocked: typeof o.dataCenterUnlocked === 'boolean' ? o.dataCenterUnlocked : base.dataCenterUnlocked,
    dataChoice: dataChoiceVal,
    breachActive: typeof o.breachActive === 'boolean' ? o.breachActive : base.breachActive,
    breachCleared: (typeof o.breachCleared === 'boolean' ? o.breachCleared : base.breachCleared) || loadingOut || quietOut,
    loadingDoorOpened: loadingOut,
    quietDoorOpened: quietOut,
    evacRoute: o.evacRoute === 'loud' || o.evacRoute === 'quiet' ? o.evacRoute : base.evacRoute,
    evacRadioCalled: typeof o.evacRadioCalled === 'boolean' ? o.evacRadioCalled : base.evacRadioCalled,
    evacBoarded: typeof o.evacBoarded === 'boolean' ? o.evacBoarded : base.evacBoarded,
    logsFound: Array.isArray(o.logsFound) ? o.logsFound.filter((x): x is string => typeof x === 'string') : base.logsFound,
  };
}
