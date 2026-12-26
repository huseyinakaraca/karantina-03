import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.argv[2] || 'http://127.0.0.1:5183';
const OUT = resolve('docs/screens');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const t0 = Date.now();
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: [
    '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
    '--window-size=1280,720', '--enable-webgl', '--ignore-gpu-blocklist',
    '--use-gl=angle', '--use-angle=d3d11',
  ],
});

try {
  const report = { errors: [] };

  // 1) Test Arena: 4 silah doğrudan erişilebilir kontrolü
  {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
    await page.goto(`${BASE}/?arena=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => Boolean(window.__SEKTOR7__), { timeout: 20000 });
    await page.waitForFunction(() => window.__SEKTOR7__.getState().glbLoaded === true, { timeout: 25000 });
    const st = await page.evaluate(() => window.__SEKTOR7__.getState());
    report.arenaAllUnlocked = st.unlockedWeapons.every(Boolean);
    report.renderer = st.rendererName;
    await page.close();
  }

  // 2) Ana Senaryo tam akış: açılış -> depo -> araştırma -> kestirme -> ölüm -> reload -> iki tahliye rotası
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error') report.errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) report.errors.push(`HTTP ${r.status()} ${r.url()}`); });
  page.on('pageerror', (e) => report.errors.push(e.message));

  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.__SEKTOR7__), { timeout: 20000 });
  await page.waitForFunction(() => window.__SEKTOR7__.getState().glbLoaded === true, { timeout: 25000 });
  await page.evaluate(() => {
    localStorage.removeItem('sektor7.checkpoint.v1');
    const btn = document.querySelector('#btn-play');
    if (btn) btn.click();
  });
  await sleep(450);

  const startSt = await page.evaluate(() => window.__SEKTOR7__.getState());
  report.startsWithPistolOnly =
    startSt.unlockedWeapons[0] === true &&
    startSt.unlockedWeapons[1] === false &&
    startSt.unlockedWeapons[2] === false &&
    startSt.unlockedWeapons[3] === false;

  // Güvenlik terminali & Jeneratör
  await page.evaluate(() => { window.__SEKTOR7__.teleport(-3.2, -2.2, 0); });
  await sleep(120);
  await page.evaluate(() => window.__SEKTOR7__.interact());
  await page.evaluate(() => { window.__SEKTOR7__.teleport(13.0, -12.6, 0); });
  await sleep(120);
  await page.evaluate(() => window.__SEKTOR7__.interact());
  await sleep(400);

  // Depo girişi → Otomatik Kayıt #1 (warehouse_entry) + Görsel 1 (Depo)
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(0.0, -6.4, 0);
    window.__SEKTOR7__.setView(0, -0.04);
    window.__SEKTOR7__.setFlashlight(true);
  });
  await sleep(500);
  const cp1 = await page.evaluate(() => window.__SEKTOR7__.getState().checkpointId);
  report.checkpoint1 = cp1;
  await page.screenshot({ path: resolve(OUT, 'p3-warehouse.png') });

  // Depo: Pompalı + Zırh keşfi
  await page.evaluate(() => { window.__SEKTOR7__.teleport(3.4, -14.2, 0); });
  await sleep(100);
  await page.evaluate(() => window.__SEKTOR7__.interact());
  await page.evaluate(() => { window.__SEKTOR7__.teleport(-4.1, -17.5, 0); });
  await sleep(100);
  await page.evaluate(() => window.__SEKTOR7__.interact());

  // Araştırma Kanadı: Görsel 2 + Karantina Kaydı + SMG + Asansör Terminali (Çığlıkçı)
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(-1.2, -28.0, 0);
    window.__SEKTOR7__.setView(0.18, -0.04);
    window.__SEKTOR7__.setFlashlight(true);
  });
  await sleep(450);
  await page.screenshot({ path: resolve(OUT, 'p3-research-wing.png') });

  await page.evaluate(() => { window.__SEKTOR7__.teleport(-3.8, -30.1, 0); });
  await sleep(100);
  await page.evaluate(() => window.__SEKTOR7__.interact()); // research_log
  await page.evaluate(() => { window.__SEKTOR7__.teleport(7.4, -34.0, 0); });
  await sleep(100);
  await page.evaluate(() => window.__SEKTOR7__.interact()); // weapon_smg
  await page.evaluate(() => { window.__SEKTOR7__.teleport(1.8, -37.1, 0); });
  await sleep(100);
  await page.evaluate(() => window.__SEKTOR7__.interact()); // elevator_terminal
  await sleep(300);

  // Araştırma çıkışı (Batı Bakım Katı) → Otomatik Kayıt #2 (research_exit)
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(-8.2, -34.0, Math.PI);
    window.__SEKTOR7__.setView(Math.PI, -0.04);
  });
  await sleep(450);
  const cp2 = await page.evaluate(() => window.__SEKTOR7__.getState());
  report.checkpoint2 = cp2.checkpointId;
  report.afterResearchUnlocked = cp2.unlockedWeapons;
  report.afterResearchArmor = cp2.player.armor;

  // Batı Bakım Katı: Taktik Tüfek + İç Gözlem Camı Görsel 3 + Başlangıca Kestirme
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(-10.5, -14.0, -Math.PI / 2);
    window.__SEKTOR7__.setView(-Math.PI / 2, -0.04);
  });
  await sleep(450);
  await page.screenshot({ path: resolve(OUT, 'p3-shortcut-wing.png') });
  await page.evaluate(() => window.__SEKTOR7__.interact()); // weapon_rifle
  await page.evaluate(() => { window.__SEKTOR7__.teleport(-5.7, -2.0, 0); });
  await sleep(120);
  const shortcutId = await page.evaluate(() => window.__SEKTOR7__.interact()); // unlock_shortcut
  report.shortcutUnlocked = shortcutId === 'unlock_shortcut';

  // Ölüm -> Son Kayıttan Devam Et doğrulaması
  await page.evaluate(() => { window.__SEKTOR7__.damagePlayer(250); });
  await sleep(250);
  const deadMode = await page.evaluate(() => window.__SEKTOR7__.getState().mode);
  const contOk = await page.evaluate(() => window.__SEKTOR7__.continueCheckpoint());
  await sleep(350);
  const afterDeathCont = await page.evaluate(() => window.__SEKTOR7__.getState());
  report.deathContinue = {
    deadMode,
    contOk,
    restoredMode: afterDeathCont.mode,
    restoredCp: afterDeathCont.checkpointId,
    restoredArmor: afterDeathCont.player.armor,
    restoredWeapons: afterDeathCont.unlockedWeapons,
  };

  // Sayfa yenileme (page.reload()) sonrası kayıt yükleme doğrulaması
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.__SEKTOR7__), { timeout: 20000 });
  await page.waitForFunction(() => window.__SEKTOR7__.getState().glbLoaded === true, { timeout: 25000 });
  await sleep(400);
  const reloadContOk = await page.evaluate(() => window.__SEKTOR7__.continueCheckpoint());
  await sleep(400);
  const afterReload = await page.evaluate(() => window.__SEKTOR7__.getState());
  report.reloadContinue = {
    reloadContOk,
    mode: afterReload.mode,
    checkpointId: afterReload.checkpointId,
    powerOn: afterReload.powerOn,
    armor: afterReload.player.armor,
    unlockedWeapons: afterReload.unlockedWeapons,
  };

  // Tahliye Seçenek A: Gürültülü Yükleme Kapısı + Yağmurlu Dış Rampa (Görsel 4)
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(2.2, -47.2, 0);
    window.__SEKTOR7__.setView(0.15, -0.04);
  });
  await sleep(200);
  await page.evaluate(() => window.__SEKTOR7__.interact()); // open_loading_door
  await sleep(550);
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(0, -49.2, 0);
    window.__SEKTOR7__.setView(0, -0.02);
  });
  await sleep(450);
  await page.screenshot({ path: resolve(OUT, 'p3-evac-loud.png') });
  await page.evaluate(() => { window.__SEKTOR7__.teleport(0, -53.2, 0); });
  await sleep(400);
  const loudEnd = await page.evaluate(() => window.__SEKTOR7__.getState());
  report.loudVictory = { mode: loudEnd.mode, evacRoute: loudEnd.evacRoute, fps: loudEnd.fps };

  // Tahliye Seçenek B: Son kayıttan devam -> Sessiz Bakım Yolu (Görsel 5) -> Zafer
  await page.evaluate(() => window.__SEKTOR7__.continueCheckpoint());
  await sleep(350);
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(-11.4, -47.2, 0);
    window.__SEKTOR7__.setView(0.15, -0.04);
  });
  await sleep(200);
  await page.evaluate(() => window.__SEKTOR7__.interact()); // open_quiet_door
  await sleep(500);
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(-13.0, -49.5, 0);
    window.__SEKTOR7__.setView(-0.18, -0.03);
  });
  await sleep(450);
  await page.screenshot({ path: resolve(OUT, 'p3-evac-quiet.png') });
  await page.evaluate(() => { window.__SEKTOR7__.teleport(-13.0, -53.2, 0); });
  await sleep(400);
  const quietEnd = await page.evaluate(() => window.__SEKTOR7__.getState());
  report.quietVictory = { mode: quietEnd.mode, evacRoute: quietEnd.evacRoute, fps: quietEnd.fps };

  report.automatedDurationSec = Number(((Date.now() - t0) / 1000).toFixed(1));
  console.log('=== PHASE 3 VERIFICATION ===');
  console.log(JSON.stringify(report, null, 2));

  const ok =
    report.errors.length === 0 &&
    report.arenaAllUnlocked &&
    report.startsWithPistolOnly &&
    report.checkpoint1 === 'warehouse_entry' &&
    report.checkpoint2 === 'research_exit' &&
    report.shortcutUnlocked &&
    report.deathContinue.deadMode === 'dead' &&
    report.deathContinue.restoredMode === 'playing' &&
    report.reloadContinue.reloadContOk &&
    report.reloadContinue.mode === 'playing' &&
    report.loudVictory.mode === 'victory' &&
    report.loudVictory.evacRoute === 'loud' &&
    report.quietVictory.mode === 'victory' &&
    report.quietVictory.evacRoute === 'quiet';

  if (!ok) process.exitCode = 1;
  await page.close();
} finally {
  await browser.close();
}
