import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.argv[2] || 'http://127.0.0.1:5183';
const MODE = process.argv.includes('--before') ? 'before' : 'after';
const RECORD_VIDEOS = process.argv.includes('--videos');
const OUT = resolve('docs/screens');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: [
    '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
    '--window-size=1280,720', '--enable-webgl', '--ignore-gpu-blocklist',
    '--use-gl=angle', '--use-angle=d3d11',
  ],
});

async function openReady(url, clickPlay = false) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.__SEKTOR7__), { timeout: 20000 });
  await page.waitForFunction(() => window.__SEKTOR7__.getState().glbLoaded === true, { timeout: 25000 });
  if (clickPlay) {
    // Ana bölümü menüden başlat (Oyuna Başla butonu — CSS uppercase olabilir)
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        (b.textContent || '').toLowerCase().includes('oyuna'),
      );
      if (btn) btn.click();
    });
  }
  await sleep(700);
  return { page, errors };
}

async function recordRecoilVideo(page, weaponIdx, filename) {
  await page.evaluate((idx) => {
    window.__SEKTOR7__.teleport(0, 1.8, 0);
    window.__SEKTOR7__.setView(0, -0.02);
    window.__SEKTOR7__.selectWeapon(idx);
    window.__SEKTOR7__.setAds(idx === 3); // tüfekte nişan + ateş, tabancada kalça
    window.__SEKTOR7__.setFlashlight(true);
  }, weaponIdx);
  await sleep(400);

  const b64 = await page.evaluate(async (isRifle) => {
    const canvas = document.querySelector('canvas');
    const stream = canvas.captureStream(30);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : 'video/webm';
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 3_500_000 });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    const done = new Promise((res) => { rec.onstop = res; });

    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    rec.start();
    await wait(350);
    // 1. tek atış ve tam toparlanma
    window.__SEKTOR7__.fire();
    await wait(550);
    // 2. hızlı 3'lü seri atış ve tam toparlanma
    for (let i = 0; i < 3; i++) {
      window.__SEKTOR7__.fire();
      await wait(isRifle ? 140 : 210);
    }
    await wait(750);
    rec.stop();
    await done;

    const blob = new Blob(chunks, { type: mime });
    const buf = await blob.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }, weaponIdx === 3);

  writeFileSync(resolve(OUT, filename), Buffer.from(b64, 'base64'));
}

try {
  const report = { mode: MODE, errors: [] };

  // 1) TEST ALANI (?arena=doctor): Tabanca hip, Taktik Tüfek ADS, Doktor 1m fener açık
  {
    const { page, errors } = await openReady(`${BASE}/?arena=doctor`, false);

    // Tabanca hipfire
    await page.evaluate(() => {
      window.__SEKTOR7__.teleport(0, 2.2, 0);
      window.__SEKTOR7__.setView(0, -0.02);
      window.__SEKTOR7__.selectWeapon(0);
      window.__SEKTOR7__.setAds(false);
      window.__SEKTOR7__.setFlashlight(true);
    });
    await sleep(450);
    await page.screenshot({ path: resolve(OUT, `lp-${MODE}-arena-pistol.png`) });

    // Taktik tüfek ADS
    await page.evaluate(() => {
      window.__SEKTOR7__.selectWeapon(3);
      window.__SEKTOR7__.setAds(true);
    });
    await sleep(450);
    await page.screenshot({ path: resolve(OUT, `lp-${MODE}-arena-rifle-ads.png`) });

    // Doktor 1m fener açık
    await page.evaluate(() => {
      window.__SEKTOR7__.selectWeapon(0);
      window.__SEKTOR7__.setAds(false);
      window.__SEKTOR7__.teleport(-4.2, -6.78, 0);
      window.__SEKTOR7__.setView(0, -0.10);
      window.__SEKTOR7__.setFlashlight(true);
    });
    await sleep(450);
    await page.screenshot({ path: resolve(OUT, `lp-${MODE}-arena-doctor-1m.png`) });

    if (RECORD_VIDEOS) {
      await recordRecoilVideo(page, 0, 'recoil-pistol.webm');
      await recordRecoilVideo(page, 3, 'recoil-rifle.webm');
    }

    const st = await page.evaluate(() => window.__SEKTOR7__.getState());
    report.arenaFps = st.fps;
    report.renderer = st.rendererName;
    report.errors.push(...errors);
    await page.close();
  }

  // 2) KARANLIK DEPO (Ana bölüm, jeneratör kapalı): Tabanca + eldiven, Taktik Tüfek ADS, Doktor 1m fener açık
  {
    const { page, errors } = await openReady(`${BASE}/`, true);

    // Karanlık depoda tabanca ve eldiven (doktorun 3.2m gerisinden)
    await page.evaluate(() => {
      window.__SEKTOR7__.teleport(0.4, -4.6, 0);
      window.__SEKTOR7__.setView(0.12, -0.04);
      window.__SEKTOR7__.selectWeapon(0);
      window.__SEKTOR7__.setAds(false);
      window.__SEKTOR7__.setFlashlight(true);
    });
    await sleep(450);
    await page.screenshot({ path: resolve(OUT, `lp-${MODE}-warehouse-pistol.png`) });

    // Karanlık depoda taktik tüfek ADS
    await page.evaluate(() => {
      window.__SEKTOR7__.selectWeapon(3);
      window.__SEKTOR7__.setAds(true);
    });
    await sleep(450);
    await page.screenshot({ path: resolve(OUT, `lp-${MODE}-warehouse-rifle-ads.png`) });

    // Karanlık depoda doktor 1m fener açık (doktor -0.4, -7.2 konumunda -Z'ye bakıyor → -8.22'den yüzüne bak)
    await page.evaluate(() => {
      window.__SEKTOR7__.selectWeapon(0);
      window.__SEKTOR7__.setAds(false);
      window.__SEKTOR7__.teleport(-0.4, -8.22, Math.PI);
      window.__SEKTOR7__.setView(Math.PI, -0.08);
      window.__SEKTOR7__.setFlashlight(true);
    });
    await sleep(450);
    await page.screenshot({ path: resolve(OUT, `lp-${MODE}-warehouse-doctor-1m.png`) });

    const st = await page.evaluate(() => window.__SEKTOR7__.getState());
    report.warehouseFps = st.fps;
    report.errors.push(...errors);
    await page.close();
  }

  console.log('=== LIGHTING PASS CAPTURE ===');
  console.log(JSON.stringify(report, null, 2));
  if (report.errors.length) process.exitCode = 1;
} finally {
  await browser.close();
}
