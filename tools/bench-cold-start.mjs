import puppeteer from 'puppeteer-core';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = process.argv[2] || 'http://localhost:5173/';
const RUNS = Number(process.argv[3] || 3);
const WITH_PLAY60 = process.argv.includes('--play60');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: false,
  defaultViewport: null,
  args: ['--window-size=1920,1080'],
});

async function measureColdStart(runIdx) {
  const page = await browser.newPage();
  const cdp = await page.createCDPSession();
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });

  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  // Sayfa yüklenmeden önce rAF + PerformanceObserver(longtask) enjekte et
  await page.evaluateOnNewDocument(() => {
    const t0 = performance.now();
    const rafDts = [];
    const longTasks = [];
    let lastRaf = t0;
    let tracking = true;
    window.__COLD__ = {
      t0,
      firstPaintMs: null,
      rafDts,
      longTasks,
      stop: () => { tracking = false; },
    };
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.name === 'first-contentful-paint' && window.__COLD__.firstPaintMs === null) {
            window.__COLD__.firstPaintMs = Number(e.startTime.toFixed(1));
          }
        }
      }).observe({ type: 'paint', buffered: true });
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.duration >= 100) longTasks.push(Number(e.duration.toFixed(1)));
        }
      }).observe({ type: 'longtask', buffered: true });
    } catch { /* ignore */ }
    function tick(now) {
      const dt = now - lastRaf;
      lastRaf = now;
      if (tracking) {
        rafDts.push(dt);
        requestAnimationFrame(tick);
      }
    }
    requestAnimationFrame(tick);
  });

  const navStart = Date.now();
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  // Menü / Oyuna Başla etkileşime hazır olana dek bekle
  await page.waitForFunction(() => {
    const g = window.__SEKTOR7__;
    if (!g) return false;
    const st = g.getState();
    const btn = document.querySelector('#btn-play');
    const ready = st.ready !== undefined ? st.ready : st.glbLoaded === true;
    return ready && btn && !btn.disabled;
  }, { timeout: 35000 });
  const readyMs = Date.now() - navStart;
  await sleep(350);

  const metrics = await page.evaluate(() => {
    window.__COLD__.stop();
    const dts = window.__COLD__.rafDts.slice(1);
    const maxFrameMs = dts.length ? Math.max(...dts) : 0;
    const over100Frames = dts.filter((d) => d > 100).length;
    const st = window.__SEKTOR7__.getState();
    return {
      firstPaintMs: window.__COLD__.firstPaintMs,
      maxFrameMs: Number(maxFrameMs.toFixed(1)),
      over100Frames,
      longTasksOver100: window.__COLD__.longTasks.length,
      longTaskList: window.__COLD__.longTasks.slice(0, 10),
      timings: st.loadTimings || null,
      renderer: st.rendererName,
    };
  });

  let play60 = null;
  if (WITH_PLAY60 && runIdx === RUNS - 1) {
    // 60 sn oynanış: ilk hareket, fener, ateş ve çatışma
    await page.click('#btn-play');
    await sleep(450);
    await page.evaluate(() => {
      window.__SEKTOR7__.teleport(13.0, -12.6, 0);
      window.__SEKTOR7__.interact();
      window.__SEKTOR7__.teleport(0, -6.2, 0);
    });
    await sleep(300);

    const pFrames = await page.evaluate(async () => {
      const dts = [];
      let last = performance.now();
      const start = last;
      let step = 0;
      const runTick = (now) => {
        const dt = now - last;
        last = now;
        if (dt > 0.5 && dt < 2000) dts.push(dt);
        if (now - start < 60000) requestAnimationFrame(runTick);
      };
      requestAnimationFrame(runTick);

      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      while (performance.now() - start < 60000) {
        const c = step % 4;
        if (c === 0) {
          for (let i = 0; i < 10; i++) {
            window.__SEKTOR7__.setView(Math.sin(i * 0.5) * 1.4, Math.sin(i * 0.3) * 0.14);
            await wait(60);
          }
        } else if (c === 1) {
          for (let i = 0; i < 4; i++) {
            window.__SEKTOR7__.setFlashlight(i % 2 === 0);
            await wait(220);
          }
          window.__SEKTOR7__.setFlashlight(true);
        } else if (c === 2) {
          for (let i = 0; i < 4; i++) {
            window.__SEKTOR7__.fire();
            await wait(220);
          }
          window.__SEKTOR7__.reloadWeapon();
          await wait(350);
        } else {
          window.__SEKTOR7__.teleport(0.4, -10.2, 0);
          for (let i = 0; i < 4; i++) window.__SEKTOR7__.wakeEnemy(i);
          for (let i = 0; i < 5; i++) {
            window.__SEKTOR7__.setView((i - 2) * 0.15, -0.04);
            window.__SEKTOR7__.fire();
            await wait(220);
          }
        }
        step++;
      }
      const avgMs = dts.reduce((a, b) => a + b, 0) / Math.max(1, dts.length);
      return {
        frames: dts.length,
        avgFps: Number((1000 / avgMs).toFixed(1)),
        maxMs: Number(Math.max(0, ...dts).toFixed(1)),
        over50: dts.filter((d) => d > 50).length,
        over100: dts.filter((d) => d > 100).length,
      };
    });
    play60 = pFrames;
  }

  await page.close();
  return { run: runIdx + 1, readyMs, ...metrics, play60, errors };
}

try {
  const runs = [];
  for (let i = 0; i < RUNS; i++) {
    runs.push(await measureColdStart(i));
  }
  console.log('=== COLD START BENCHMARK ===');
  console.log(JSON.stringify({ url: URL, runs }, null, 2));
  if (runs.some((r) => r.errors.length > 0)) process.exitCode = 1;
} finally {
  await browser.close();
}
