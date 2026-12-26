import puppeteer from 'puppeteer-core';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.argv[2] || 'http://127.0.0.1:5183';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: false,
  defaultViewport: null,
  args: ['--window-size=1920,1080'],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  // 1) Ana oyun: başlangıç -> güvenlik terminali (turkuaz ışık) -> depo pompalı alma (ilk alış takılma ölçümü)
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__SEKTOR7__?.getState().ready === true, { timeout: 35000 });
  await sleep(300);

  // Yeni Oyun düğmesine tıkla
  await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').toLowerCase().includes('yeni oyun'));
    if (btn) btn.click();
  });
  await sleep(450);
  const stStart = await page.evaluate(() => window.__SEKTOR7__.getState());

  // Depoda pompalı tüfeği yerden alma + ilk alış kare süresi (hitch) ölçümü
  const pickupPerf = await page.evaluate(async () => {
    // Pompalı alım noktasını bul ve etkileşime geç (veya doğrudan unlock+select ile ilk çizimi ölç)
    const dts = [];
    let last = performance.now();
    const start = last;
    const raf = (now) => {
      dts.push(now - last); last = now;
      if (now - start < 900) requestAnimationFrame(raf);
    };
    requestAnimationFrame(raf);
    await new Promise((r) => setTimeout(r, 120));
    // Depo pompalı konumu (-3.2, -13.6) yakınına ışınlan ve E ile yerden al
    window.__SEKTOR7__.teleport(-3.2, -13.6, 0);
    await new Promise((r) => setTimeout(r, 120));
    const interacted = window.__SEKTOR7__.interact();
    if (!interacted) {
      window.__SEKTOR7__.selectWeapon(1);
    }
    await new Promise((r) => setTimeout(r, 700));
    return {
      interacted,
      activeWeapon: window.__SEKTOR7__.getState().activeWeapon,
      shotgunGlbActive: window.__SEKTOR7__.getState().shotgunGlbActive,
      maxPickupFrameMs: Number(Math.max(0, ...dts).toFixed(1)),
    };
  });

  // Karanlık depo görüntüsü (kontrol için)
  await page.screenshot({ path: resolve('docs/screens/fps-after-warehouse.png') });

  // Ateş + tek tek doldurma + doldurmayı ateşle kesme + silah değiştirme
  const combatChecks = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    window.__SEKTOR7__.selectWeapon(1);
    await wait(150);
    const magBefore = window.__SEKTOR7__.getState().ammo.mag;
    const fired1 = window.__SEKTOR7__.fire();
    await wait(850);
    const magAfter1 = window.__SEKTOR7__.getState().ammo.mag;
    const fired2 = window.__SEKTOR7__.fire();
    await wait(850);
    const reloadStarted = window.__SEKTOR7__.reloadWeapon();
    await wait(520);
    const reloadingMid = window.__SEKTOR7__.getState().ammo.reloading;
    // Doldurmayı ateşle kes
    const fireInterrupted = window.__SEKTOR7__.fire();
    await wait(250);
    const reloadingAfterInterrupt = window.__SEKTOR7__.getState().ammo.reloading;
    // Silah değişimi (Tabanca -> Pompalı)
    window.__SEKTOR7__.selectWeapon(0);
    await wait(150);
    const sw0 = window.__SEKTOR7__.getState().activeWeapon;
    window.__SEKTOR7__.selectWeapon(1);
    await wait(150);
    const sw1 = window.__SEKTOR7__.getState().activeWeapon;
    return { magBefore, fired1, magAfter1, fired2, reloadStarted, reloadingMid, fireInterrupted, reloadingAfterInterrupt, sw0, sw1 };
  });

  // Esc -> Duraklat -> Devam Et döngüsü
  await page.keyboard.press('Escape');
  await sleep(250);
  const pausedMode = await page.evaluate(() => window.__SEKTOR7__.getState().mode);
  await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.toUpperCase().includes('DEVAM ET'));
    if (btn) btn.click();
  });
  await sleep(250);
  const resumedMode = await page.evaluate(() => window.__SEKTOR7__.getState().mode);

  // 2) ?arena=1 doğrulaması
  await page.goto(`${BASE}/?arena=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__SEKTOR7__?.getState().ready === true, { timeout: 35000 });
  await sleep(300);
  const arenaGlb = await page.evaluate(() => {
    window.__SEKTOR7__.selectWeapon(1);
    return window.__SEKTOR7__.getState().shotgunGlbActive;
  });

  console.log('=== FPS SHOTGUN FLOW VERIFY ===');
  console.log(JSON.stringify({
    mainStartGlb: stStart.shotgunGlbActive,
    pickupPerf,
    combatChecks,
    escResume: { pausedMode, resumedMode },
    arenaGlb,
    errors,
  }, null, 2));
  if (errors.length || !stStart.shotgunGlbActive || !arenaGlb) process.exitCode = 1;
} finally {
  await browser.close();
}
