import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.argv[2] || 'http://127.0.0.1:5183';
const MODE = process.argv.includes('--before') ? 'before' : 'after';
const PROFILES = MODE === 'before' ? ['default'] : ['low', 'medium', 'high'];
const OUT = resolve('docs/screens');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: [
    '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
    '--window-size=1920,1080', '--enable-webgl', '--ignore-gpu-blocklist',
    '--use-gl=angle', '--use-angle=d3d11',
  ],
});

/** rAF ile ~2.2 sn boyunca gerçek kare sürelerini toplayıp ortalama FPS ve %1 low FPS hesaplar. */
async function measureFrames(page, durationMs = 2200, fireIntervalMs = 0) {
  return page.evaluate(async (dur, fireMs) => {
    const dts = [];
    let last = performance.now();
    const start = last;
    let nextFire = fireMs > 0 ? start + 150 : Infinity;
    await new Promise((res) => {
      function tick(now) {
        const dt = now - last;
        last = now;
        if (dt > 0.5 && dt < 250) dts.push(dt);
        if (now >= nextFire) {
          window.__SEKTOR7__?.fire();
          nextFire = now + fireMs;
        }
        if (now - start >= dur) return res();
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
    if (!dts.length) return { avgFps: 0, low1Fps: 0, avgMs: 0, p99Ms: 0, samples: 0 };
    const sorted = [...dts].sort((a, b) => b - a); // en yavaşlar başta
    const avgMs = dts.reduce((a, b) => a + b, 0) / dts.length;
    const lowCount = Math.max(1, Math.ceil(sorted.length * 0.01));
    const low1Ms = sorted.slice(0, lowCount).reduce((a, b) => a + b, 0) / lowCount;
    const p99Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.01))];
    return {
      avgFps: Number((1000 / avgMs).toFixed(1)),
      low1Fps: Number((1000 / low1Ms).toFixed(1)),
      avgMs: Number(avgMs.toFixed(2)),
      p99Ms: Number(p99Ms.toFixed(2)),
      samples: dts.length,
    };
  }, durationMs, fireIntervalMs);
}

async function runProfile(profile, captureTransfer) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
  const cdp = await page.createCDPSession();
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });

  const errors = [];
  let totalEncodedBytes = 0;
  let totalDecodedBytes = 0;
  const largeAssets = [];
  const reqUrls = new Map();

  cdp.on('Network.requestWillBeSent', (e) => reqUrls.set(e.requestId, e.request.url));
  cdp.on('Network.loadingFinished', (e) => {
    totalEncodedBytes += e.encodedDataLength || 0;
    const url = reqUrls.get(e.requestId) || '';
    if ((e.encodedDataLength || 0) > 100_000) {
      largeAssets.push({ url: url.replace(BASE, ''), mb: Number((e.encodedDataLength / 1048576).toFixed(2)) });
    }
  });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', async (r) => {
    if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`);
    try {
      const len = Number(r.headers()['content-length'] || 0);
      totalDecodedBytes += len;
    } catch { /* ignore */ }
  });
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(`${BASE}/`, { waitUntil: 'networkidle0', timeout: 45000 });
  await page.waitForFunction(() => Boolean(window.__SEKTOR7__), { timeout: 20000 });
  await page.waitForFunction(() => window.__SEKTOR7__.getState().glbLoaded === true, { timeout: 25000 });
  await sleep(600);

  if (profile !== 'default') {
    await page.evaluate((p) => {
      window.__SEKTOR7__.setGraphicsProfile?.(p);
    }, profile);
    await sleep(350);
  }

  // 1) İlk açılış (menü / başlangıç sahnesi)
  const initialTransferMB = Number((totalEncodedBytes / 1048576).toFixed(2));
  const initialPerf = await measureFrames(page, 1800, 0);

  // Oyunu başlat
  await page.evaluate(() => {
    localStorage.removeItem('sektor7.checkpoint.v1');
    const btn = document.querySelector('#btn-play');
    if (btn) btn.click();
  });
  await sleep(450);

  // Jeneratörü aç -> depo ışıkları yansın
  await page.evaluate(() => { window.__SEKTOR7__.teleport(13.0, -12.6, 0); });
  await sleep(150);
  await page.evaluate(() => window.__SEKTOR7__.interact());
  await sleep(450);

  // 2) Depo ölçümü
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(0, -6.2, 0);
    window.__SEKTOR7__.setView(0, -0.04);
    window.__SEKTOR7__.setFlashlight(true);
  });
  await sleep(450);
  const warehousePerf = await measureFrames(page, 1800, 0);

  // 3) Yoğun çatışma ölçümü (aynı kamera, 4 düşman uyanık + seri ateş + partikül + ekran görüntüsü)
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(0.4, -10.0, 0);
    window.__SEKTOR7__.setView(0.05, -0.04);
    window.__SEKTOR7__.setFlashlight(true);
    for (let i = 0; i < 4; i++) window.__SEKTOR7__.wakeEnemy(i);
    // Çatışmada silah ateş edebilmek için 0. slot dolu kalsın
    window.__SEKTOR7__.selectWeapon(0);
  });
  await sleep(300);
  if (profile !== 'default') {
    await page.screenshot({ path: resolve(OUT, `p4-profile-${profile}.png`) });
  }
  const combatPerf = await measureFrames(page, 2400, 260);
  const st = await page.evaluate(() => window.__SEKTOR7__.getState());
  const levelTransferMB = Number((totalEncodedBytes / 1048576).toFixed(2));

  await page.close();
  return {
    profile,
    renderer: st.rendererName,
    viewport: '1920x1080',
    renderResolution: st.renderResolution || '1920x1080',
    initialTransferMB,
    levelTransferMB,
    initialPerf,
    warehousePerf,
    combatPerf,
    drawCalls: st.drawCalls,
    triangles: st.triangles,
    boomboxLoaded: st.boomboxLoaded,
    largeAssets: captureTransfer ? largeAssets.sort((a, b) => b.mb - a.mb).slice(0, 8) : undefined,
    errors,
  };
}

try {
  const results = [];
  for (let i = 0; i < PROFILES.length; i++) {
    results.push(await runProfile(PROFILES[i], i === 0));
  }
  console.log('=== PHASE 4 BENCHMARK ===');
  console.log(JSON.stringify({ mode: MODE, results }, null, 2));
  if (results.some((r) => r.errors.length > 0)) process.exitCode = 1;
} finally {
  await browser.close();
}
