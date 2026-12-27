import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.argv[2] || 'http://127.0.0.1:5183';
const OUT = resolve('docs/screens');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: false,
  defaultViewport: null,
  args: ['--window-size=1600,900'],
});

async function pressKey(page, code, ms = 120) {
  await page.keyboard.down(code);
  await sleep(ms);
  await page.keyboard.up(code);
  await sleep(120);
}

async function waitForReady(page, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const ok = await page.evaluate(() => Boolean(window.__SEKTOR7__?.getState().ready));
    if (ok) return;
    await sleep(250);
  }
  throw new Error('Timed out waiting for __SEKTOR7__.getState().ready');
}

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 900, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') { errors.push(m.text()); console.error('[PAGE ERR]', m.text()); } });
  page.on('pageerror', (e) => { errors.push(e.message); console.error('[PAGE EXCEPTION]', e.message); });

  const tStart = Date.now();
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.bringToFront();
  await waitForReady(page);
  await sleep(350);

  // Ana menüden Yeni Oyun
  await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').toLowerCase().includes('yeni oyun'));
    if (btn) btn.click();
  });
  await sleep(450);

  // 1) Başlangıç ekran görüntüsü (Bölüm 1)
  await page.screenshot({ path: resolve(OUT, 'camp-01-start.png') });

  // Erken zafer koruması testi: görevler bitmeden tahliye bölgesine gidilirse zafer tetiklenmemeli!
  await page.evaluate(() => window.__SEKTOR7__.teleport(-4.0, -53.0, 0));
  await sleep(250);
  const earlyVictoryBlocked = await page.evaluate(() => window.__SEKTOR7__.getState().mode === 'playing');

  // Bölüm 1: Güvenlik terminaline dön, gerçek E tuşuyla etkileşim
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(-3.2, -1.5, 0.5);
    window.__SEKTOR7__.setView(0.5, -0.05);
  });
  await sleep(200);
  await pressKey(page, 'KeyE', 140);
  const stCh1 = await page.evaluate(() => window.__SEKTOR7__.getState());

  // Bölüm 2: Yedek sigorta al + jeneratör odasında sigortayı takıp çift devreyi aç
  await page.evaluate(() => window.__SEKTOR7__.teleport(12.2, -7.8, Math.PI / 2));
  await sleep(200);
  await pressKey(page, 'KeyE', 140); // spare_fuse
  await page.evaluate(() => window.__SEKTOR7__.teleport(14.5, -12.2, 0));
  await sleep(200);
  await pressKey(page, 'KeyE', 140); // install_fuse -> powerOn + circuitMode='both'
  const stCh2 = await page.evaluate(() => window.__SEKTOR7__.getState());

  // Bölüm 3: Depoya gir (otomatik kayıt warehouse_entry) + ilk pompalı alımında kare süresi ölç + yük yönlendirme paneli
  await page.evaluate(() => window.__SEKTOR7__.teleport(2.4, -14.2, -Math.PI / 2));
  await sleep(300);
  const pickupHitchMs = await page.evaluate(async () => {
    const dts = [];
    let last = 0;
    let run = true;
    const raf = (now) => {
      if (last > 0) dts.push(now - last);
      last = now;
      if (run) requestAnimationFrame(raf);
    };
    requestAnimationFrame(raf);
    await new Promise((r) => setTimeout(r, 120));
    window.__SEKTOR7__.interact(); // weapon_shotgun
    await new Promise((r) => setTimeout(r, 650));
    run = false;
    return Number(Math.max(0, ...dts).toFixed(1));
  });
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(3.6, -22.5, -0.3);
    window.__SEKTOR7__.setView(-0.3, -0.04);
  });
  await sleep(350);
  await page.screenshot({ path: resolve(OUT, 'camp-02-warehouse.png') });
  await pressKey(page, 'KeyE', 140); // freight_panel -> unlocks researchDoor
  const stCh3 = await page.evaluate(() => window.__SEKTOR7__.getState());

  // Bölüm 4: Laboratuvar havalandırma basıncını 2x Vana A ile 60 kPa yap + karantina kaydı + asansör terminali
  await page.evaluate(() => window.__SEKTOR7__.teleport(-3.2, -35.2, Math.PI / 2));
  await sleep(250);
  await page.screenshot({ path: resolve(OUT, 'camp-03-lab.png') });
  await pressKey(page, 'KeyE', 140); // valveA=1 (40 kPa)
  await pressKey(page, 'KeyE', 140); // valveA=2 (60 kPa!)
  await page.evaluate(() => window.__SEKTOR7__.teleport(-3.2, -30.1, 0));
  await sleep(180);
  await pressKey(page, 'KeyE', 140); // research_log
  await page.evaluate(() => window.__SEKTOR7__.teleport(1.8, -36.0, 0));
  await sleep(180);
  await pressKey(page, 'KeyE', 140); // elevator_terminal -> unlocks labExitDoor
  const stCh4 = await page.evaluate(() => window.__SEKTOR7__.getState());

  // Bölüm 5: Batı Bakım Katı -> suyu tahliye et + başlangıç kestirmesini aç
  await page.evaluate(() => window.__SEKTOR7__.teleport(-7.6, -28.2, 0));
  await sleep(250);
  await pressKey(page, 'KeyE', 140); // drain_west_water -> unlocks dataCenterDoor
  await page.evaluate(() => window.__SEKTOR7__.teleport(-6.8, -2.0, -Math.PI / 2));
  await sleep(180);
  await pressKey(page, 'KeyE', 140); // unlock_shortcut
  const stCh5 = await page.evaluate(() => window.__SEKTOR7__.getState());

  // Bölüm 6: Veri Merkezi -> ekran görüntüsü + güvenli terminal aç + personel eşleştir + 'broadcast' seç
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(-19.5, -28.4, Math.PI / 2);
    window.__SEKTOR7__.setView(Math.PI / 2, -0.04);
  });
  await sleep(350);
  await page.screenshot({ path: resolve(OUT, 'camp-04-datacenter.png') });
  await page.evaluate(() => window.__SEKTOR7__.teleport(-20.4, -28.6, Math.PI / 2));
  await sleep(180);
  await pressKey(page, 'KeyE', 140); // datacenter_terminal -> opens modal (mode='terminal')
  await sleep(250);
  const terminalSafeMode = await page.evaluate(() => window.__SEKTOR7__.getState().mode);
  // Modal içinde doğru personeli bulup tıkla, ardından 'broadcast' düğmesine tıkla
  await page.evaluate(() => {
    const st = window.__SEKTOR7__.getState();
    const targetIdx = st.campaign.targetPersonnelIdx;
    const btns = Array.from(document.querySelectorAll('#term-records button'));
    if (btns[targetIdx]) btns[targetIdx].click();
  });
  await sleep(200);
  await page.evaluate(() => {
    const b = document.querySelector('#btn-dc-broadcast');
    if (b) b.click();
  });
  await sleep(250);
  const stCh6 = await page.evaluate(() => window.__SEKTOR7__.getState());

  // Bölüm 7: Karantina İhlali -> sıkışan kapıyı elle aç -> tahliye holüne geç (pre_evac otomatik kayıt)
  await page.evaluate(() => window.__SEKTOR7__.teleport(-8.4, -39.8, 0));
  await sleep(200);
  await pressKey(page, 'KeyE', 140); // clear_breach_door
  await page.evaluate(() => window.__SEKTOR7__.teleport(-6.0, -45.0, 0));
  await sleep(350); // triggers pre_evac checkpoint!
  const stCh7 = await page.evaluate(() => window.__SEKTOR7__.getState());

  // Bölüm 8 (Rota 1: Gürültülü Yükleme Kapısı) -> aç -> yağmurlu rampada ekran görüntüsü + zafer!
  await page.evaluate(() => window.__SEKTOR7__.teleport(2.0, -46.2, 0));
  await sleep(200);
  await pressKey(page, 'KeyE', 140); // open_loading_door
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(-2.0, -50.2, 0);
    window.__SEKTOR7__.setView(0, -0.04);
  });
  await sleep(350);
  await page.screenshot({ path: resolve(OUT, 'camp-05-evac.png') });
  // Gerçek W yürüyüşüyle çıkış bölgesine adım at (Z < -51.5)
  await pressKey(page, 'KeyW', 750);
  await sleep(300);
  const route1Victory = await page.evaluate(() => window.__SEKTOR7__.getState().mode);

  // Sayfa yenileme + pre_evac kaydından devam + Rota 2 (Sessiz Bakım Kapısı) zaferi!
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForReady(page);
  await sleep(300);
  const cpLoaded = await page.evaluate(() => window.__SEKTOR7__.continueCheckpoint());
  await sleep(300);
  const cpState = await page.evaluate(() => window.__SEKTOR7__.getState());
  await page.evaluate(() => window.__SEKTOR7__.teleport(-11.4, -46.2, 0));
  await sleep(200);
  await pressKey(page, 'KeyE', 140); // open_quiet_door
  await page.evaluate(() => window.__SEKTOR7__.teleport(-13.0, -53.0, 0));
  await sleep(300);
  const route2Victory = await page.evaluate(() => window.__SEKTOR7__.getState().mode);

  // Ölüm -> Kayıttan Devam + Esc kontrolü
  await page.evaluate(() => {
    window.__SEKTOR7__.continueCheckpoint();
    window.__SEKTOR7__.damagePlayer(999);
  });
  await sleep(250);
  const deadMode = await page.evaluate(() => window.__SEKTOR7__.getState().mode);
  await page.evaluate(() => window.__SEKTOR7__.continueCheckpoint());
  await sleep(250);
  await page.keyboard.press('Escape');
  await sleep(200);
  const escPausedMode = await page.evaluate(() => window.__SEKTOR7__.getState().mode);

  // ?arena=1 ve ?lookdev=1 sağlamlık kontrolü
  await page.goto(`${BASE}/?arena=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await waitForReady(page);
  const arenaOk = await page.evaluate(() => window.__SEKTOR7__.getState().shotgunGlbActive === true);

  await page.goto(`${BASE}/?lookdev=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await waitForReady(page);
  const lookdevOk = await page.evaluate(() => window.__SEKTOR7__.getState().shotgunGlbActive === true);

  const autoSec = Number(((Date.now() - tStart) / 1000).toFixed(1));
  console.log('=== CAMPAIGN 45MIN VERIFY ===');
  console.log(JSON.stringify({
    autoDurationSec: autoSec,
    earlyVictoryBlocked,
    ch1Terminal: stCh1.campaign.terminalUsed,
    ch2PowerBoth: stCh2.campaign.powerOn && stCh2.campaign.circuitMode === 'both',
    pickupHitchMs,
    ch3Freight: stCh3.campaign.freightRerouted,
    ch4PressureAndElev: stCh4.campaign.pressureStabilized && stCh4.campaign.elevatorCalled,
    ch5WestAndShortcut: stCh5.campaign.waterDrained && stCh5.campaign.shortcutOpened,
    ch6TerminalSafeMode: terminalSafeMode,
    ch6Choice: stCh6.campaign.dataChoice,
    ch7BreachCleared: stCh7.campaign.breachCleared,
    preEvacCheckpoint: stCh7.checkpointId,
    route1Victory,
    reloadContinueOk: cpLoaded && cpState.campaign?.dataChoice === 'broadcast',
    route2Victory,
    deadMode,
    escPausedMode,
    arenaOk,
    lookdevOk,
    errors,
  }, null, 2));

  if (
    errors.length ||
    !earlyVictoryBlocked ||
    route1Victory !== 'victory' ||
    route2Victory !== 'victory' ||
    terminalSafeMode !== 'terminal' ||
    !arenaOk ||
    !lookdevOk
  ) {
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
