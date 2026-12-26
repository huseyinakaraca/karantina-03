import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = process.argv[2] || 'http://127.0.0.1:5182/?arena=1';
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

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.__SEKTOR7__), { timeout: 20000 });
  await page.waitForFunction(() => window.__SEKTOR7__.getState().glbLoaded === true, { timeout: 25000 });
  await sleep(900);

  // Sabit poligon açısı (5m mesafeden hedef hattına bakar)
  const resetView = () => page.evaluate(() => {
    window.__SEKTOR7__.setAds(false);
    window.__SEKTOR7__.teleport(0, -2.5, 0);
    window.__SEKTOR7__.setView(0, -0.04);
  });

  // 1. 4 silah: Normal tutuş (Hip) + Nişan (ADS)
  const weapons = [
    { idx: 0, name: 'w1-pistol' },
    { idx: 1, name: 'w2-shotgun' },
    { idx: 2, name: 'w3-smg' },
    { idx: 3, name: 'w4-rifle' },
  ];

  for (const w of weapons) {
    await resetView();
    await page.evaluate((i) => window.__SEKTOR7__.selectWeapon(i), w.idx);
    await sleep(350);
    await page.screenshot({ path: resolve(OUT, `${w.name}-hip.png`) });

    await page.evaluate(() => window.__SEKTOR7__.setAds(true));
    await sleep(450);
    await page.screenshot({ path: resolve(OUT, `${w.name}-ads.png`) });
  }

  // 2. Tabanca ateş & toparlanma ardışık kareleri (ADS'te geri tepme + sönüm)
  await resetView();
  await page.evaluate(() => {
    window.__SEKTOR7__.selectWeapon(0);
    window.__SEKTOR7__.teleport(-4.2, -2.8, 0); // 5m mesafeden hedef #0'a tam nişan
    window.__SEKTOR7__.setView(0, -0.05);
    window.__SEKTOR7__.setAds(true);
  });
  await sleep(450);
  const pPre = await page.evaluate(() => ({ hp: window.__SEKTOR7__.getState().infected[0].hp, rec: window.__SEKTOR7__.getRecoil() }));
  await page.screenshot({ path: resolve(OUT, 'seq-pistol-1.png') });
  await page.evaluate(() => window.__SEKTOR7__.fire());
  await sleep(35);
  const pPeak = await page.evaluate(() => window.__SEKTOR7__.getRecoil());
  await page.screenshot({ path: resolve(OUT, 'seq-pistol-2.png') });
  await sleep(140);
  const pMid = await page.evaluate(() => window.__SEKTOR7__.getRecoil());
  await page.screenshot({ path: resolve(OUT, 'seq-pistol-3.png') });
  await sleep(380);
  const pEnd = await page.evaluate(() => ({ hp: window.__SEKTOR7__.getState().infected[0].hp, rec: window.__SEKTOR7__.getRecoil() }));
  await page.screenshot({ path: resolve(OUT, 'seq-pistol-4.png') });
  console.log('Pistol ADS 5m hit:', pPre.hp, '->', pEnd.hp, '| recoil peak:', pPeak.camPitch, 'mid:', pMid.camPitch, 'end:', pEnd.rec.camPitch);

  // 3. Taktik Tüfek ateş & toparlanma ardışık kareleri (~12m mesafeden ADS isabet doğrulaması)
  await page.evaluate(() => {
    window.__SEKTOR7__.selectWeapon(3);
    const st = window.__SEKTOR7__.getState();
    const h = st.infected[2];
    const px = h.x, pz = h.z + 11.5;
    const yaw = Math.atan2(-(h.x - px), -(h.z - pz));
    window.__SEKTOR7__.teleport(px, pz, yaw);
    window.__SEKTOR7__.setView(yaw, -0.02);
    window.__SEKTOR7__.setAds(true);
  });
  await sleep(450);
  const rPre = await page.evaluate(() => {
    const st = window.__SEKTOR7__.getState();
    const h = st.infected[2];
    const yaw = Math.atan2(-(h.x - st.player.x), -(h.z - st.player.z));
    window.__SEKTOR7__.setView(yaw, -0.02);
    return { hp: h.hp, rec: window.__SEKTOR7__.getRecoil() };
  });
  await page.screenshot({ path: resolve(OUT, 'seq-rifle-1.png') });
  await page.evaluate(() => window.__SEKTOR7__.fire());
  await sleep(35);
  const rPeak = await page.evaluate(() => window.__SEKTOR7__.getRecoil());
  await page.screenshot({ path: resolve(OUT, 'seq-rifle-2.png') });
  await sleep(160);
  const rMid = await page.evaluate(() => window.__SEKTOR7__.getRecoil());
  await page.screenshot({ path: resolve(OUT, 'seq-rifle-3.png') });
  await sleep(450);
  const rEnd = await page.evaluate(() => ({ hp: window.__SEKTOR7__.getState().infected[2].hp, rec: window.__SEKTOR7__.getRecoil() }));
  await page.screenshot({ path: resolve(OUT, 'seq-rifle-4.png') });
  console.log('Rifle ADS 12m hit:', rPre.hp, '->', rEnd.hp, '| recoil peak:', rPeak.camPitch, 'mid:', rMid.camPitch, 'end:', rEnd.rec.camPitch);

  const st = await page.evaluate(() => window.__SEKTOR7__.getState());
  console.log('=== WEAPON ARENA METRICS ===');
  console.log(JSON.stringify({
    rendererName: st.rendererName,
    fps: st.fps,
    frameMs: st.frameMs,
    drawCalls: st.drawCalls,
    triangles: st.triangles,
    errors,
  }));
  if (errors.length || pEnd.hp >= pPre.hp || rEnd.hp >= rPre.hp) process.exitCode = 1;
} finally {
  await browser.close();
}
