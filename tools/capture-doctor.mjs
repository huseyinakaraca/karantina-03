import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.argv[2] || 'http://127.0.0.1:5183';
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

async function runPass(tag, url, testCombat) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.__SEKTOR7__), { timeout: 20000 });
  await page.waitForFunction(() => window.__SEKTOR7__.getState().glbLoaded === true, { timeout: 25000 });
  await sleep(1000);

  // 1m close-up on Doctor #0 (-4.2, -7.8)
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(-4.2, -6.78, 0);
    window.__SEKTOR7__.setView(0, -0.10);
  });
  await sleep(450);
  await page.screenshot({ path: resolve(OUT, `doctor-${tag}-1m.png`) });

  // 3m full-body on Doctor #1 (-1.4, -7.8)
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(-1.4, -4.8, 0);
    window.__SEKTOR7__.setView(0, -0.06);
  });
  await sleep(450);
  await page.screenshot({ path: resolve(OUT, `doctor-${tag}-3m.png`) });

  // 4 copies visible simultaneously (8m view) + steady FPS measurement
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(0, 0.2, 0);
    window.__SEKTOR7__.setView(0, -0.05);
  });
  await sleep(900);
  await page.screenshot({ path: resolve(OUT, `doctor-${tag}-4x.png`) });
  const st4x = await page.evaluate(() => window.__SEKTOR7__.getState());

  let combat = null;
  if (testCombat) {
    // 1. Vücut/kafa isabeti + yürüyüş + ölüm kontrolü
    await page.evaluate(() => {
      window.__SEKTOR7__.selectWeapon(0);
      window.__SEKTOR7__.teleport(-4.2, -4.2, 0);
      window.__SEKTOR7__.setView(0, -0.04);
      window.__SEKTOR7__.setAds(true);
    });
    await sleep(350);
    const hp0 = await page.evaluate(() => window.__SEKTOR7__.getState().infected[0].hp);
    await page.evaluate(() => window.__SEKTOR7__.fire());
    await sleep(220);
    const after1 = await page.evaluate(() => window.__SEKTOR7__.getState().infected[0]);
    // 4 atış daha → ölüm
    for (let i = 0; i < 4; i++) {
      await sleep(220);
      await page.evaluate(() => {
        const st = window.__SEKTOR7__.getState();
        const d = st.infected[0];
        if (d.state === 'dead') return;
        const yaw = Math.atan2(-(d.x - st.player.x), -(d.z - st.player.z));
        window.__SEKTOR7__.setView(yaw, -0.04);
        window.__SEKTOR7__.fire();
      });
    }
    await sleep(350);
    const afterKill = await page.evaluate(() => window.__SEKTOR7__.getState());
    combat = { hp0, after1Hp: after1.hp, after1State: after1.state, deadState: afterKill.infected[0].state, kills: afterKill.kills };
  }

  await page.close();
  return {
    tag,
    rendererName: st4x.rendererName,
    fps4x: st4x.fps,
    frameMs4x: st4x.frameMs,
    drawCalls4x: st4x.drawCalls,
    triangles4x: st4x.triangles,
    combat,
    errors,
  };
}

try {
  if (process.argv.includes('--v2')) {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(`${BASE}/?arena=doctor`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => Boolean(window.__SEKTOR7__), { timeout: 20000 });
    await page.waitForFunction(() => window.__SEKTOR7__.getState().glbLoaded === true, { timeout: 25000 });
    await sleep(900);

    // 1) 1m flashlight ON
    await page.evaluate(() => {
      window.__SEKTOR7__.teleport(-4.2, -6.78, 0);
      window.__SEKTOR7__.setView(0, -0.10);
      window.__SEKTOR7__.setFlashlight(true);
    });
    await sleep(450);
    await page.screenshot({ path: resolve(OUT, 'doctor-v2-1m-light-on.png') });

    // 2) 1m flashlight OFF
    await page.evaluate(() => {
      window.__SEKTOR7__.setFlashlight(false);
    });
    await sleep(450);
    await page.screenshot({ path: resolve(OUT, 'doctor-v2-1m-light-off.png') });

    // 3) 3m walking toward player (Doctor #1 at -1.4, -7.8)
    await page.evaluate(() => {
      window.__SEKTOR7__.teleport(-1.4, -3.9, 0);
      window.__SEKTOR7__.setView(0, -0.06);
      window.__SEKTOR7__.setFlashlight(true);
      window.__SEKTOR7__.wakeEnemy(1);
    });
    await sleep(750);
    const walkState = await page.evaluate(() => {
      const st = window.__SEKTOR7__.getState();
      const d = st.infected[1];
      const dist = Math.hypot(d.x - st.player.x, d.z - st.player.z);
      return { state: d.state, dist: Number(dist.toFixed(2)), x: d.x, z: d.z, fps: st.fps, renderer: st.rendererName };
    });
    await page.screenshot({ path: resolve(OUT, 'doctor-v2-3m-walking.png') });

    console.log('=== DOCTOR V2 CAPTURE ===');
    console.log(JSON.stringify({ walkState, errors }, null, 2));
    await page.close();
    if (errors.length) process.exitCode = 1;
  } else {
    const before = await runPass('before', `${BASE}/?arena=doctor&legacy=1`, false);
    const after = await runPass('after', `${BASE}/?arena=doctor`, true);
    console.log('=== DOCTOR COMPARISON ===');
    console.log(JSON.stringify({ before, after }, null, 2));
    if (before.errors.length || after.errors.length || !after.combat || after.combat.deadState !== 'dead') {
      process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
}
