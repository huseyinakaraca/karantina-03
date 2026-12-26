import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = process.argv[2] || 'http://localhost:5173/';
const DURATION_SEC = Number(process.argv[3] || 60);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ÖNEMLİ: Özel GPU bayrağı (--use-angle, --ignore-gpu-blocklist) YOK, headless DEĞİL, defaultViewport: null (gerçek DPR!)
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: false,
  defaultViewport: null,
  args: ['--window-size=1920,1080'],
});

try {
  const page = await browser.newPage();
  const cdp = await page.createCDPSession();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  // İlk yükleme süresini ve takılmalarını ölçmek için sayfa yüklenmeden önce rAF izleyicisi enjekte et
  await page.evaluateOnNewDocument(() => {
    const frames = [];
    let phase = 'load';
    let last = performance.now();
    window.__DIAG__ = {
      frames,
      setPhase: (p) => { phase = p; },
    };
    function track(now) {
      const dt = now - last;
      last = now;
      frames.push({ t: now, dt, phase });
      requestAnimationFrame(track);
    }
    requestAnimationFrame(track);
  });

  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.__SEKTOR7__), { timeout: 25000 });
  await page.waitForFunction(() => window.__SEKTOR7__.getState().glbLoaded === true, { timeout: 30000 });
  await sleep(1500);

  const envInfo = await page.evaluate(() => {
    const st = window.__SEKTOR7__.getState();
    const c = document.querySelector('canvas');
    return {
      renderer: st.rendererName,
      graphicsProfile: st.graphicsProfile,
      renderResolution: st.renderResolution || `${c?.width}x${c?.height}`,
      cssSize: `${window.innerWidth}x${window.innerHeight}`,
      dpr: window.devicePixelRatio,
      drawCalls: st.drawCalls,
      triangles: st.triangles,
      savedSettings: localStorage.getItem('sektor7.settings.v1'),
    };
  });

  // Oyunu başlat
  await page.evaluate(() => {
    window.__DIAG__.setPhase('start');
    const btn = document.querySelector('#btn-play');
    if (btn) btn.click();
  });
  await sleep(600);

  // Jeneratörü aç ve depoya gir (gerçekçi yoğun oynanış için)
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(13.0, -12.6, 0);
    window.__SEKTOR7__.interact();
    window.__SEKTOR7__.teleport(0, -6.2, 0);
  });
  await sleep(500);

  // Chrome Performance Trace başlat (ilk 15 sn'lik yoğun bölümde en pahalı JS/GPU çağrılarını yakalar)
  const traceChunks = [];
  cdp.on('Tracing.dataCollected', (e) => traceChunks.push(...(e.value || [])));
  await cdp.send('Tracing.start', {
    categories: 'devtools.timeline,v8.execute,blink.user_timing,gpu',
    options: 'sampling-frequency=10000',
  });
  let traceActive = true;

  // 60 saniyelik normal oynanış senaryosu: hızlı dönüş, yürüme, fener aç/kapa, ateş, düşman karşılaşması
  const startMs = Date.now();
  const totalMs = DURATION_SEC * 1000;
  let step = 0;

  while (Date.now() - startMs < totalMs) {
    const elapsed = (Date.now() - startMs) / 1000;
    if (traceActive && elapsed >= 15) {
      traceActive = false;
      const traceDone = new Promise((res) => cdp.once('Tracing.tracingComplete', res));
      await cdp.send('Tracing.end');
      await traceDone;
    }

    const cycle = step % 5;
    if (cycle === 0) {
      // Hızlı fare dönüşü
      await page.evaluate(() => window.__DIAG__.setPhase('fast_turn'));
      for (let i = 0; i < 16; i++) {
        await page.evaluate((k) => {
          window.__SEKTOR7__.setView(Math.sin(k * 0.45) * 1.6, Math.sin(k * 0.3) * 0.18);
        }, i);
        await sleep(55);
      }
    } else if (cycle === 1) {
      // Yürüme / koşma
      await page.evaluate(() => window.__DIAG__.setPhase('walk'));
      await page.keyboard.down('KeyW');
      await sleep(750);
      await page.keyboard.up('KeyW');
      await page.keyboard.down('KeyS');
      await sleep(650);
      await page.keyboard.up('KeyS');
    } else if (cycle === 2) {
      // Fener aç/kapa
      await page.evaluate(() => window.__DIAG__.setPhase('flashlight'));
      for (let i = 0; i < 4; i++) {
        await page.evaluate((on) => window.__SEKTOR7__.setFlashlight(on), i % 2 === 0);
        await sleep(260);
      }
      await page.evaluate(() => window.__SEKTOR7__.setFlashlight(true));
    } else if (cycle === 3) {
      // Ateş ve şarjör
      await page.evaluate(() => window.__DIAG__.setPhase('fire'));
      for (let i = 0; i < 5; i++) {
        await page.evaluate(() => window.__SEKTOR7__.fire());
        await sleep(220);
      }
      await page.evaluate(() => window.__SEKTOR7__.reloadWeapon());
      await sleep(450);
    } else {
      // Düşmanla karşılaşma (4 düşman aktif + dönüş + ateş)
      await page.evaluate(() => {
        window.__DIAG__.setPhase('combat');
        window.__SEKTOR7__.teleport(0.4, -10.2, 0);
        for (let i = 0; i < 4; i++) window.__SEKTOR7__.wakeEnemy(i);
      });
      for (let i = 0; i < 6; i++) {
        await page.evaluate((k) => {
          window.__SEKTOR7__.setView((k - 3) * 0.14, -0.04);
          window.__SEKTOR7__.fire();
        }, i);
        await sleep(240);
      }
    }
    step++;
  }

  if (traceActive) {
    const traceDone = new Promise((res) => cdp.once('Tracing.tracingComplete', res));
    await cdp.send('Tracing.end');
    await traceDone;
  }

  // Trace özetini çıkar (en uzun süren event'ler)
  const longEvents = traceChunks
    .filter((e) => e.ph === 'X' && (e.dur || 0) >= 15000) // >= 15 ms
    .sort((a, b) => (b.dur || 0) - (a.dur || 0))
    .slice(0, 20)
    .map((e) => ({ name: e.name, cat: e.cat, ms: Number((e.dur / 1000).toFixed(1)), data: e.args?.data?.functionName || e.args?.data?.type || '' }));

  // Kare istatistiklerini hesapla (load vs ongoing gameplay + olay bazlı kırılım)
  const summary = await page.evaluate(() => {
    const all = window.__DIAG__.frames.slice(1); // ilk rAF hariç
    const calc = (arr) => {
      if (!arr.length) return { frames: 0, avgFps: 0, avgMs: 0, maxMs: 0, over50: 0, over100: 0 };
      const dts = arr.map((f) => f.dt);
      const avgMs = dts.reduce((a, b) => a + b, 0) / dts.length;
      const maxMs = Math.max(...dts);
      return {
        frames: arr.length,
        avgFps: Number((1000 / avgMs).toFixed(1)),
        avgMs: Number(avgMs.toFixed(2)),
        maxMs: Number(maxMs.toFixed(1)),
        over50: dts.filter((d) => d > 50).length,
        over100: dts.filter((d) => d > 100).length,
      };
    };
    const loadFrames = all.filter((f) => f.phase === 'load' || f.phase === 'start');
    const playFrames = all.filter((f) => f.phase !== 'load' && f.phase !== 'start');
    const byPhase = {};
    for (const p of ['fast_turn', 'walk', 'flashlight', 'fire', 'combat']) {
      byPhase[p] = calc(playFrames.filter((f) => f.phase === p));
    }
    return {
      initialLoad: calc(loadFrames),
      ongoingPlay: calc(playFrames),
      byPhase,
    };
  });

  const outReport = { url: URL, durationSec: DURATION_SEC, envInfo, summary, topLongTraceEvents: longEvents, errors };
  writeFileSync(resolve('tools/stutter-report.json'), JSON.stringify(outReport, null, 2));
  console.log('=== STUTTER DIAGNOSIS ===');
  console.log(JSON.stringify(outReport, null, 2));
} finally {
  await browser.close();
}
