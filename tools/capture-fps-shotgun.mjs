import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.argv[2] || 'http://localhost:5173';
const MODE = process.argv.includes('--before') ? 'before' : 'after';
const RECORD_VIDEO = process.argv.includes('--video');
const WITH_PERF = process.argv.includes('--perf');
const OUT = resolve('docs/screens');
mkdirSync(OUT, { recursive: true });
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
  const cdp = await page.createCDPSession();
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });

  const errors = [];
  let totalTransferBytes = 0;
  let glbTransferBytes = 0;
  const reqUrls = new Map();
  cdp.on('Network.requestWillBeSent', (e) => reqUrls.set(e.requestId, e.request.url));
  cdp.on('Network.loadingFinished', (e) => {
    const len = e.encodedDataLength || 0;
    totalTransferBytes += len;
    if ((reqUrls.get(e.requestId) || '').includes('s7-shotgun')) glbTransferBytes += len;
  });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(`${BASE}/?lookdev=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__SEKTOR7__?.getState().ready === true, { timeout: 35000 });
  await sleep(600);

  // Sabit kamera: (0, -49.2), Doktor 3m önde (0, -52.2), Pompalı (slot 1)
  await page.evaluate(() => {
    window.__SEKTOR7__.selectWeapon(1);
    window.__SEKTOR7__.setAds(false);
    window.__SEKTOR7__.setFlashlight(true);
    window.__SEKTOR7__.teleport(0, -49.2, 0);
    window.__SEKTOR7__.setView(0, -0.04);
  });
  await sleep(450);
  await page.screenshot({ path: resolve(OUT, `fps-${MODE}-hip.png`) });

  // Sağ tıkla nişan (ADS)
  await page.evaluate(() => window.__SEKTOR7__.setAds(true));
  await sleep(450);
  await page.screenshot({ path: resolve(OUT, `fps-${MODE}-ads.png`) });

  // Pompalama ortası (ateş + ~320ms sonra ön kabza geride)
  await page.evaluate(() => {
    window.__SEKTOR7__.setAds(false);
  });
  await sleep(300);
  await page.evaluate(() => window.__SEKTOR7__.fire());
  await sleep(220);
  await page.screenshot({ path: resolve(OUT, `fps-${MODE}-pump.png`) });
  await sleep(650);

  // Fişek yükleme yakın planı (after için)
  if (MODE === 'after') {
    await page.evaluate(() => window.__SEKTOR7__.reloadWeapon());
    await sleep(460);
    await page.screenshot({ path: resolve(OUT, 'fps-after-reload.png') });
    await sleep(600);
    // Doldurmayı ateşle kesme kontrolü
    await page.evaluate(() => window.__SEKTOR7__.fire());
    await sleep(500);
  }

  // 15 saniyelik kesintisiz oyun içi video
  if (RECORD_VIDEO) {
    const b64 = await page.evaluate(async () => {
      const canvas = document.querySelector('canvas');
      const stream = canvas.captureStream(30);
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_500_000 });
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      const done = new Promise((r) => { rec.onstop = r; });
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      rec.start();
      // 0-4s yürüyüş + bakış
      for (let i = 0; i < 18; i++) {
        window.__SEKTOR7__.teleport(Math.sin(i * 0.25) * 0.65, -49.2 - i * 0.02, 0);
        window.__SEKTOR7__.setView(Math.sin(i * 0.25) * 0.14, -0.04);
        await wait(180);
      }
      // 4-8s nişan + 2 ateş + pompalama
      window.__SEKTOR7__.setAds(true);
      await wait(600);
      window.__SEKTOR7__.fire();
      await wait(1200);
      window.__SEKTOR7__.fire();
      await wait(1200);
      // 8-12s normal tutuş + ateş + tek tek doldurma + ateşle kesme
      window.__SEKTOR7__.setAds(false);
      await wait(500);
      window.__SEKTOR7__.reloadWeapon();
      await wait(1600);
      window.__SEKTOR7__.fire(); // doldurmayı kes!
      await wait(1200);
      // 12-15s silah değişimi (tabanca -> pompalı)
      window.__SEKTOR7__.selectWeapon(0);
      await wait(900);
      window.__SEKTOR7__.selectWeapon(1);
      await wait(1200);
      rec.stop();
      await done;
      const buf = await new Blob(chunks, { type: mime }).arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin);
    });
    writeFileSync(resolve(OUT, 'fps-shotgun-15s.webm'), Buffer.from(b64, 'base64'));
  }

  let perf60 = null;
  if (WITH_PERF) {
    await page.bringToFront();
    perf60 = await page.evaluate(async () => {
      const dts = [];
      let last = 0;
      const start = performance.now();
      let running = true;
      const track = (now) => {
        if (last > 0) {
          const dt = now - last;
          if (dt > 0.5 && dt < 2000) dts.push(dt);
        }
        last = now;
        if (running) requestAnimationFrame(track);
      };
      requestAnimationFrame(track);
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      let k = 0;
      while (performance.now() - start < 60000) {
        const c = k % 4;
        if (c === 0) {
          window.__SEKTOR7__.setAds(false);
          for (let i = 0; i < 8; i++) {
            window.__SEKTOR7__.setView(Math.sin(i * 0.45) * 0.4, -0.04);
            await wait(70);
          }
        } else if (c === 1) {
          window.__SEKTOR7__.setAds(true);
          await wait(300);
          window.__SEKTOR7__.fire();
          await wait(850);
        } else if (c === 2) {
          window.__SEKTOR7__.setAds(false);
          window.__SEKTOR7__.reloadWeapon();
          await wait(950);
        } else {
          window.__SEKTOR7__.fire();
          await wait(850);
        }
        k++;
      }
      running = false;
      const sorted = [...dts].sort((a, b) => b - a);
      const avgMs = dts.reduce((a, b) => a + b, 0) / Math.max(1, dts.length);
      const lowCount = Math.max(1, Math.ceil(sorted.length * 0.01));
      const low1Ms = sorted.slice(0, lowCount).reduce((a, b) => a + b, 0) / lowCount;
      return {
        frames: dts.length,
        avgFps: Number((1000 / avgMs).toFixed(1)),
        low1Fps: Number((1000 / low1Ms).toFixed(1)),
        maxMs: Number((sorted[0] || 0).toFixed(1)),
        over50: dts.filter((d) => d > 50).length,
        over100: dts.filter((d) => d > 100).length,
      };
    });
  }

  const st = await page.evaluate(() => window.__SEKTOR7__.getState());
  console.log('=== FPS SHOTGUN BENCHMARK ===');
  console.log(JSON.stringify({
    mode: MODE,
    renderer: st.rendererName,
    renderResolution: st.renderResolution,
    shotgunGlbActive: st.shotgunGlbActive ?? false,
    totalTransferMB: Number((totalTransferBytes / 1048576).toFixed(2)),
    glbTransferKB: Number((glbTransferBytes / 1024).toFixed(1)),
    drawCalls: st.drawCalls,
    triangles: st.triangles,
    perf60,
    errors,
  }, null, 2));
  if (errors.length) process.exitCode = 1;
} finally {
  await browser.close();
}
