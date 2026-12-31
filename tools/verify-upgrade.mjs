import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.argv[2] || 'http://127.0.0.1:4173';
const OUT = resolve('docs/screens/upgrade');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: [
    '--window-size=1280,720',
    '--use-gl=angle',
    '--use-angle=swiftshader-webgl',
    '--enable-webgl',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
  ],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__SEKTOR7__?.getState?.().ready === true, { timeout: 60000 });
  await page.click('#btn-play');
  await sleep(700);

  // Yüksek profil (N8AO + Bloom + Vignette + Color Grading + HDRI)
  await page.evaluate(() => {
    window.__SEKTOR7__.setGraphicsProfile('high');
    window.__SEKTOR7__.setFlashlight(true);
    window.__SEKTOR7__.teleport(0, 2.0, 0.35);
    window.__SEKTOR7__.setView(0.25, -0.05);
  });
  await sleep(1200);
  const stHigh = await page.evaluate(() => window.__SEKTOR7__.getState());
  await page.screenshot({ path: resolve(OUT, '01_checkpoint_high.png') });

  // Depo (duvar breakup + decal + volumetric koni + bloom)
  await page.evaluate(() => {
    window.__SEKTOR7__.jumpChapter(3);
    window.__SEKTOR7__.selectWeapon(1);
    window.__SEKTOR7__.teleport(0, -8.5, 0);
    window.__SEKTOR7__.setView(0.0, -0.04);
  });
  await sleep(1000);
  await page.screenshot({ path: resolve(OUT, '02_warehouse_high.png') });

  // Jeneratör odası (yeni bake edilmiş Blender PBR + AO proplar)
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(12.2, -12.2, -0.15);
    window.__SEKTOR7__.setView(-0.22, -0.14);
  });
  await sleep(1000);
  await page.screenshot({ path: resolve(OUT, '03_generator_pbr_high.png') });

  // Su basmış elektrik bölümü (hareketli normal-map su shader'ı)
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(-10.5, -19.2, 0.0);
    window.__SEKTOR7__.setView(0.0, -0.24);
  });
  await sleep(1000);
  await page.screenshot({ path: resolve(OUT, '04_flooded_water_high.png') });

  // Dış yağmurlu tahliye rampası (ıslak beton + daylight shadow + HDRI 0.75)
  await page.evaluate(() => {
    window.__SEKTOR7__.jumpChapter(8);
    window.__SEKTOR7__.teleport(0, -49.5, 0);
    window.__SEKTOR7__.setView(0.05, -0.08);
  });
  await sleep(1400);
  await page.screenshot({ path: resolve(OUT, '05_evac_rain_high.png') });

  // Orta profil ve Düşük profil karşılaştırması (depo)
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(0, -8.5, 0);
    window.__SEKTOR7__.setView(0.0, -0.04);
    window.__SEKTOR7__.setGraphicsProfile('medium');
  });
  await sleep(800);
  const stMed = await page.evaluate(() => window.__SEKTOR7__.getState());
  await page.screenshot({ path: resolve(OUT, '06_warehouse_medium.png') });

  await page.evaluate(() => {
    window.__SEKTOR7__.setGraphicsProfile('low');
  });
  await sleep(700);
  const stLow = await page.evaluate(() => window.__SEKTOR7__.getState());
  await page.screenshot({ path: resolve(OUT, '07_warehouse_low.png') });

  console.log(JSON.stringify({
    postFx: { high: stHigh.postFxMode, medium: stMed.postFxMode, low: stLow.postFxMode },
    hasEnvMap: stHigh.hasEnvMap,
    generatorPropsLoaded: stHigh.generatorPropsLoaded,
    errorCount: errors.length,
    errors,
  }, null, 2));
} finally {
  await browser.close();
}
