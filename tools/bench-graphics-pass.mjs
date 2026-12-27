import puppeteer from 'puppeteer-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const arg = (name, def = '') => {
  const f = process.argv.find((a) => a.startsWith(`--${name}=`));
  return f ? f.slice(name.length + 3) : def;
};
const hasFlag = (name) => process.argv.includes(`--${name}`);

const BASE = arg('url', 'http://127.0.0.1:5183');
const TAG = arg('tag', 'before');
const SIZE = arg('size', '1920x1080');
const [W, H] = SIZE.split('x').map((n) => parseInt(n, 10) || 1920);
const RUN_COLD = hasFlag('cold');
const RUN_PROFILES = hasFlag('profiles');
const RUN_RESTARTS = hasFlag('restarts');
const OUT_JSON = arg('out', '');
const SCREENS_DIR = resolve('docs/screens');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForReady(page, timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const ok = await page.evaluate(() => Boolean(window.__SEKTOR7__?.getState().ready));
    if (ok) return Date.now() - start;
    await sleep(150);
  }
  throw new Error('Timed out waiting for __SEKTOR7__.ready');
}

/** Zero-GC ring buffer recorder installed in page context */
async function installRecorder(page) {
  await page.evaluate(() => {
    const CAP = 36000;
    const dts = new Float32Array(CAP);
    const ts = new Float64Array(CAP);
    let len = 0;
    let last = 0;
    let active = true;
    const events = [];
    const ePressLog = { count: 0 };
    window.addEventListener('keydown', (e) => { if (e.code === 'KeyE' && !e.repeat) ePressLog.count++; }, true);

    const tick = (now) => {
      if (last > 0 && len < CAP) {
        const dt = now - last;
        if (dt > 0.2 && dt < 15000) {
          dts[len] = dt;
          ts[len] = now;
          len++;
        }
      }
      last = now;
      if (active) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);

    window.__S7_REC__ = {
      mark: (name) => {
        const st = window.__SEKTOR7__.getState();
        events.push({
          name,
          t: performance.now(),
          ePresses: ePressLog.count,
          mode: st.mode,
          locked: Boolean(document.pointerLockElement),
          drawCalls: st.drawCalls,
          triangles: st.triangles,
        });
      },
      summary: () => {
        active = false;
        const winStats = (tStart, tEnd) => {
          let n = 0, sum = 0, max = 0, o50 = 0, o100 = 0;
          const arr = [];
          for (let i = 0; i < len; i++) {
            if (ts[i] >= tStart && ts[i] <= tEnd) {
              const d = dts[i];
              n++; sum += d;
              if (d > max) max = d;
              if (d > 50) o50++;
              if (d > 100) o100++;
              arr.push(d);
            }
          }
          arr.sort((a, b) => b - a);
          const lowN = Math.max(1, Math.ceil(arr.length * 0.01));
          const lowMs = arr.slice(0, lowN).reduce((a, b) => a + b, 0) / lowN;
          return {
            frames: n,
            avgFps: n ? Number((1000 / (sum / n)).toFixed(1)) : 0,
            low1Fps: n ? Number((1000 / lowMs).toFixed(1)) : 0,
            maxMs: Number(max.toFixed(1)),
            over50: o50,
            over100: o100,
          };
        };
        const eventReports = events.map((ev) => ({
          name: ev.name,
          mode: ev.mode,
          locked: ev.locked,
          drawCalls: ev.drawCalls,
          triangles: ev.triangles,
          before2s: winStats(ev.t - 2000, ev.t - 1),
          after5s: winStats(ev.t, ev.t + 5000),
        }));
        return {
          totalFrames: len,
          ePressTotal: ePressLog.count,
          overall: len ? winStats(ts[0], ts[len - 1]) : null,
          events: eventReports,
        };
      },
    };
  });
}

/** Real WASD + yaw steering walk to a target (x, z) — NO teleport! */
async function walkTo(page, tx, tz, maxMs = 12000, sprint = true) {
  const start = Date.now();
  await page.keyboard.down('KeyW');
  if (sprint) await page.keyboard.down('ShiftLeft');
  try {
    while (Date.now() - start < maxMs) {
      const done = await page.evaluate((x, z) => {
        const p = window.__SEKTOR7__.getState().player;
        const dx = x - p.x;
        const dz = z - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.75) return true;
        const yaw = Math.atan2(-dx, -dz);
        window.__SEKTOR7__.setView(yaw, -0.04);
        return false;
      }, tx, tz);
      if (done) break;
      await sleep(45);
    }
  } finally {
    if (sprint) await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyW');
    await sleep(80);
  }
}

async function tapKey(page, code, holdMs = 110) {
  await page.keyboard.down(code);
  await sleep(holdMs);
  await page.keyboard.up(code);
  await sleep(120);
}

async function runColdCheck() {
  const tmpProfile = join(tmpdir(), `s7-cold-${Date.now()}`);
  mkdirSync(tmpProfile, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: false,
    defaultViewport: null,
    userDataDir: tmpProfile,
    args: [`--window-size=${W},${H}`],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.bringToFront();
    const readyMs = await waitForReady(page, 60000);
    const st = await page.evaluate(() => window.__SEKTOR7__.getState());
    return { readyMs, loadTimings: st.loadTimings };
  } finally {
    await browser.close();
    try { rmSync(tmpProfile, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

const report = {
  tag: TAG,
  url: BASE,
  requestedSize: `${W}x${H}`,
  timestamp: new Date().toISOString(),
  coldStartup: null,
  warmStartup: null,
  env: null,
  routePerf: null,
  restarts5x: null,
  profiles60s: null,
  errors: [],
};

if (RUN_COLD) {
  report.coldStartup = await runColdCheck();
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: false,
  defaultViewport: null,
  args: [`--window-size=${W},${H}`],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error') report.errors.push(m.text()); });
  page.on('pageerror', (e) => report.errors.push(e.message));

  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.bringToFront();
  const warmReadyMs = await waitForReady(page, 60000);
  const initState = await page.evaluate(() => ({
    st: window.__SEKTOR7__.getState(),
    ua: navigator.userAgent,
    dpr: window.devicePixelRatio,
    win: `${window.innerWidth}x${window.innerHeight}`,
  }));
  report.warmStartup = { readyMs: warmReadyMs, loadTimings: initState.st.loadTimings };
  report.env = {
    renderer: initState.st.rendererName,
    chrome: (initState.ua.match(/Chrome\/[\d.]+/) || ['unknown'])[0],
    profile: initState.st.graphicsProfile,
    dpr: initState.dpr,
    windowSize: initState.win,
    renderResolution: initState.st.renderResolution,
  };

  // Start game via UI button
  await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').toLowerCase().includes('yeni oyun'));
    if (btn) btn.click();
  });
  await sleep(400);
  await installRecorder(page);
  await sleep(2100); // 2s pre-event buffer

  // 1) Security Terminal (real WASD walk + E)
  await walkTo(page, -3.2, -1.6, 8000, false);
  await page.evaluate(() => window.__S7_REC__.mark('terminal_E'));
  await tapKey(page, 'KeyE');
  await sleep(2200);

  // 2) Walk through Maintenance Corridor -> Spare Fuse -> Generator
  await walkTo(page, 4.2, 1.0, 8000);
  await walkTo(page, 12.6, 1.0, 9000);
  await walkTo(page, 12.6, -7.8, 9000);
  await page.evaluate(() => window.__S7_REC__.mark('spare_fuse_E'));
  await tapKey(page, 'KeyE');
  await sleep(400);
  await walkTo(page, 13.0, -12.6, 8000);
  await walkTo(page, 14.5, -12.8, 5000, false);
  await page.evaluate(() => window.__S7_REC__.mark('generator_E'));
  await tapKey(page, 'KeyE');
  await sleep(2200);

  // 3) Return to Checkpoint -> enter Warehouse (triggers warehouse_entry auto-save!)
  await walkTo(page, 13.0, -10.0, 8000);
  await walkTo(page, 12.8, 1.0, 10000);
  await walkTo(page, 3.6, 1.0, 10000);
  await page.evaluate(() => window.__S7_REC__.mark('warehouse_autosave'));
  await walkTo(page, 3.5, -6.5, 9000);
  await sleep(1600);

  // 4) Walk to Shotgun pickup -> first shotgun pickup!
  await walkTo(page, 2.8, -14.2, 9000);
  await page.evaluate(() => window.__S7_REC__.mark('shotgun_pickup_E'));
  await tapKey(page, 'KeyE');
  await sleep(2200);

  // 5) Flashlight toggle + First shot + Combat burst
  await page.evaluate(() => window.__S7_REC__.mark('flashlight_F'));
  await tapKey(page, 'KeyF');
  await sleep(400);
  await tapKey(page, 'KeyF');
  await sleep(1200);

  await page.evaluate(() => {
    window.__S7_REC__.mark('first_shot');
    window.__SEKTOR7__.fire();
  });
  await sleep(1200);
  await page.evaluate(() => window.__SEKTOR7__.fire());
  await sleep(4000); // finish +5s post-event window

  report.routePerf = await page.evaluate(() => window.__S7_REC__.summary());

  // Optional 5x restart resource leak check
  if (RUN_RESTARTS) {
    const samples = [];
    for (let i = 0; i < 5; i++) {
      await page.evaluate(() => {
        const b = document.querySelector('#btn-pause-restart') || document.querySelector('#btn-play');
        if (window.__SEKTOR7__.getState().mode === 'playing') {
          window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }));
        }
        void b;
      });
      await sleep(180);
      await page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((el) => (el.textContent || '').toLowerCase().includes('yeniden başlat'));
        if (btn) btn.click();
      });
      await sleep(500);
      const mem = await page.evaluate((idx) => {
        const st = window.__SEKTOR7__.getState();
        return {
          iter: idx + 1,
          drawCalls: st.drawCalls,
          triangles: st.triangles,
          memory: st.memory ?? null,
        };
      }, i);
      samples.push(mem);
    }
    report.restarts5x = samples;
  }

  // Optional 60s dense combat across Low / Medium / High + screenshots
  if (RUN_PROFILES) {
    mkdirSync(SCREENS_DIR, { recursive: true });
    report.profiles60s = {};
    for (const prof of ['low', 'medium', 'high']) {
      await page.goto(`${BASE}/?arena=1`, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.bringToFront();
      await waitForReady(page, 60000);
      await page.evaluate((p) => {
        window.__SEKTOR7__.setGraphicsProfile(p);
        window.__SEKTOR7__.selectWeapon(1);
        window.__SEKTOR7__.setFlashlight(true);
        window.__SEKTOR7__.teleport(0, 1.8, 0);
        window.__SEKTOR7__.setView(0, -0.04);
      }, prof);
      await sleep(500);
      await page.screenshot({ path: resolve(SCREENS_DIR, `p4-gfx-${prof}.png`) });

      // Wake all arena enemies for identical dense combat across profiles
      const res = await page.evaluate(async () => {
        for (let i = 0; i < 8; i++) window.__SEKTOR7__.wakeEnemy(i);
        const CAP = 12000;
        const dts = new Float32Array(CAP);
        let len = 0;
        let last = 0;
        const start = performance.now();
        let running = true;
        const track = (now) => {
          if (last > 0 && len < CAP) {
            const dt = now - last;
            if (dt > 0.2 && dt < 2000) dts[len++] = dt;
          }
          last = now;
          if (running) requestAnimationFrame(track);
        };
        requestAnimationFrame(track);
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        let k = 0;
        while (performance.now() - start < 60000) {
          const ang = Math.sin(k * 0.35) * 0.45;
          window.__SEKTOR7__.setView(ang, -0.04);
          if (k % 6 === 0) window.__SEKTOR7__.fire();
          if (k % 18 === 0) window.__SEKTOR7__.reloadWeapon();
          await wait(160);
          k++;
        }
        running = false;
        const arr = Array.from(dts.subarray(0, len)).sort((a, b) => b - a);
        const sum = arr.reduce((a, b) => a + b, 0);
        const avgMs = sum / Math.max(1, len);
        const lowN = Math.max(1, Math.ceil(len * 0.01));
        const low1Ms = arr.slice(0, lowN).reduce((a, b) => a + b, 0) / lowN;
        const st = window.__SEKTOR7__.getState();
        return {
          frames: len,
          avgFps: Number((1000 / avgMs).toFixed(1)),
          low1Fps: Number((1000 / low1Ms).toFixed(1)),
          avgMs: Number(avgMs.toFixed(2)),
          maxMs: Number((arr[0] || 0).toFixed(1)),
          over50: arr.filter((d) => d > 50).length,
          over100: arr.filter((d) => d > 100).length,
          drawCalls: st.drawCalls,
          triangles: st.triangles,
          renderResolution: st.renderResolution,
        };
      });
      report.profiles60s[prof] = res;
    }
  }

  console.log('=== GRAPHICS PASS BENCHMARK ===');
  console.log(JSON.stringify(report, null, 2));
  if (OUT_JSON) writeFileSync(OUT_JSON, JSON.stringify(report, null, 2));
  if (report.errors.length) process.exitCode = 1;
} finally {
  await browser.close();
}
