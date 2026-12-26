import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.argv[2] || 'http://localhost:5173';
const MODE = process.argv.includes('--before') ? 'before' : 'after';
const RECORD_VIDEO = process.argv.includes('--video');
const PLAY_SEC = Number(process.argv.find((a) => a.startsWith('--sec='))?.split('=')[1] || 60);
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
  cdp.on('Network.loadingFinished', (e) => { totalTransferBytes += e.encodedDataLength || 0; });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  await page.evaluateOnNewDocument(() => {
    const t0 = performance.now();
    const bootDts = [];
    let last = t0;
    let trackBoot = true;
    window.__LD__ = { bootDts, stopBoot: () => { trackBoot = false; } };
    function tick(now) {
      const dt = now - last; last = now;
      if (trackBoot) { bootDts.push(dt); requestAnimationFrame(tick); }
    }
    requestAnimationFrame(tick);
  });

  const targetUrl = MODE === 'before' ? `${BASE}/` : `${BASE}/?lookdev=1`;
  const tNav = Date.now();
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => {
    const g = window.__SEKTOR7__;
    if (!g) return false;
    const st = g.getState();
    return st.ready === true && st.glbLoaded === true;
  }, { timeout: 35000 });
  const bootMs = Date.now() - tNav;
  await sleep(450);

  const bootMetrics = await page.evaluate(() => {
    window.__LD__.stopBoot();
    const dts = window.__LD__.bootDts.slice(1);
    return {
      bootMaxFrameMs: Number(Math.max(0, ...dts).toFixed(1)),
      bootOver100: dts.filter((d) => d > 100).length,
      timings: window.__SEKTOR7__.getState().loadTimings,
    };
  });

  if (MODE === 'before') {
    // Mevcut ana haritada tahliye rampasına git + pompalı aç + doktoru 3m önüne getir
    await page.click('#btn-play');
    await sleep(400);
    await page.evaluate(() => {
      window.__SEKTOR7__.teleport(13.0, -12.6, 0);
      window.__SEKTOR7__.interact(); // generator
      window.__SEKTOR7__.teleport(3.4, -14.2, 0);
      window.__SEKTOR7__.interact(); // weapon_shotgun
      window.__SEKTOR7__.teleport(2.2, -47.2, 0);
      window.__SEKTOR7__.interact(); // open_loading_door
      window.__SEKTOR7__.selectWeapon(1); // shotgun
      window.__SEKTOR7__.setAds(false);
      window.__SEKTOR7__.setFlashlight(true);
      window.__SEKTOR7__.teleport(-1.2, -49.2, 0);
      window.__SEKTOR7__.setView(0, -0.04);
    });
    await sleep(500);
  } else {
    // ?lookdev=1 doğrudan tahliye rampası + pompalı + 3m doktor ile açılır
    await page.evaluate(() => {
      window.__SEKTOR7__.selectWeapon(1);
      window.__SEKTOR7__.setAds(false);
      window.__SEKTOR7__.setFlashlight(true);
      window.__SEKTOR7__.teleport(0, -49.2, 0);
      window.__SEKTOR7__.setView(0, -0.04);
    });
    await sleep(500);
  }

  // 1) Aynı kamera: Fener Açık (1080p)
  await page.screenshot({ path: resolve(OUT, `lookdev-${MODE}-light-on.png`) });

  // 2) Aynı kamera: Fener Kapalı (1080p)
  await page.evaluate(() => window.__SEKTOR7__.setFlashlight(false));
  await sleep(350);
  await page.screenshot({ path: resolve(OUT, `lookdev-${MODE}-light-off.png`) });

  // 3) Aynı kamera: Nişan (ADS) + Fener Açık (1080p)
  await page.evaluate(() => {
    window.__SEKTOR7__.setFlashlight(true);
    window.__SEKTOR7__.setAds(true);
  });
  await sleep(400);
  await page.screenshot({ path: resolve(OUT, `lookdev-${MODE}-ads.png`) });
  await page.evaluate(() => window.__SEKTOR7__.setAds(false));
  await sleep(250);

  // 4) İsteğe bağlı 15 saniyelik oynanış videosu (yürüyüş, nişan, ateş, pompalama)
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
      // 0-4s: ileri/yana yürüyüş ve kamerayla rampayı & doktoru süzme
      for (let i = 0; i < 20; i++) {
        window.__SEKTOR7__.teleport(Math.sin(i * 0.25) * 0.75, -49.2 - i * 0.03, 0);
        window.__SEKTOR7__.setView(Math.sin(i * 0.25) * 0.14, -0.04);
        await wait(160);
      }
      // 4-6s: fener kapa/aç
      window.__SEKTOR7__.setFlashlight(false);
      await wait(1100);
      window.__SEKTOR7__.setFlashlight(true);
      await wait(700);
      // 6-11s: nişan (ADS) + 2 ateş + pompalama hareketi
      window.__SEKTOR7__.setAds(true);
      await wait(650);
      window.__SEKTOR7__.fire();
      await wait(1200);
      window.__SEKTOR7__.fire();
      await wait(1200);
      // 11-15s: normal tutuşta 1 ateş + pompalama + şarjör fişeği doldurma
      window.__SEKTOR7__.setAds(false);
      await wait(500);
      window.__SEKTOR7__.fire();
      await wait(1150);
      window.__SEKTOR7__.reloadWeapon();
      await wait(1800);

      rec.stop();
      await done;
      const buf = await new Blob(chunks, { type: mime }).arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin);
    });
    writeFileSync(resolve(OUT, 'lookdev-gameplay.webm'), Buffer.from(b64, 'base64'));
  }

  // 5) 60 saniyelik performans ölçümü (aynı çözünürlük)
  const perf60 = await page.evaluate(async (sec) => {
    const dts = [];
    let last = performance.now();
    const start = last;
    const dur = sec * 1000;
    const track = (now) => {
      const dt = now - last; last = now;
      if (dt > 0.5 && dt < 2000) dts.push(dt);
      if (now - start < dur) requestAnimationFrame(track);
    };
    requestAnimationFrame(track);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    let k = 0;
    while (performance.now() - start < dur) {
      const c = k % 4;
      if (c === 0) {
        window.__SEKTOR7__.setAds(false);
        for (let i = 0; i < 8; i++) {
          window.__SEKTOR7__.setView(Math.sin(i * 0.45) * 0.45, -0.04);
          await wait(70);
        }
      } else if (c === 1) {
        window.__SEKTOR7__.setAds(true);
        await wait(350);
        window.__SEKTOR7__.fire();
        await wait(900);
      } else if (c === 2) {
        window.__SEKTOR7__.setFlashlight(false);
        await wait(450);
        window.__SEKTOR7__.setFlashlight(true);
        await wait(450);
      } else {
        window.__SEKTOR7__.setAds(false);
        window.__SEKTOR7__.reloadWeapon();
        await wait(900);
      }
      k++;
    }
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
  }, PLAY_SEC);

  const st = await page.evaluate(() => window.__SEKTOR7__.getState());
  const report = {
    mode: MODE,
    url: targetUrl,
    renderer: st.rendererName,
    renderResolution: st.renderResolution,
    transferMB: Number((totalTransferBytes / 1048576).toFixed(2)),
    bootMs,
    ...bootMetrics,
    perf60,
    drawCalls: st.drawCalls,
    triangles: st.triangles,
    errors,
  };
  console.log('=== LOOKDEV BENCHMARK ===');
  console.log(JSON.stringify(report, null, 2));
  if (errors.length) process.exitCode = 1;
} finally {
  await browser.close();
}
