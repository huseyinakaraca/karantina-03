import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = process.argv[2] || 'http://127.0.0.1:5179/?arena=1';
const OUT = resolve('docs/screens');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launchChrome() {
  const common = ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1280,720', '--enable-webgl', '--ignore-gpu-blocklist'];
  try {
    const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: [...common, '--use-gl=angle', '--use-angle=d3d11'] });
    const p = await b.newPage();
    const ok = await p.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2'))).catch(() => false);
    await p.close();
    if (ok) return { browser: b, mode: 'd3d11' };
    await b.close();
  } catch { /* fallback */ }
  const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: [...common, '--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader'] });
  return { browser: b, mode: 'swiftshader' };
}

const { browser, mode: glMode } = await launchChrome();
const errors = [];
const checks = [];
const assert = (name, ok, detail = '') => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ` — ${detail}` : ''}`);
};

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.__SEKTOR7__), { timeout: 20000 });
  await page.waitForFunction(() => window.__SEKTOR7__.getState().glbLoaded === true, { timeout: 20000 });
  await sleep(1000);

  const init = await page.evaluate(() => window.__SEKTOR7__.getState());
  console.log(`Arena Chrome mode: ${glMode} | Renderer: ${init.rendererName}`);
  assert('Arena loaded with 4 GLB archetypes', init.arena === true && init.infected.length === 4 && init.infected.every((i) => i.usingGlb),
    `types=${init.infected.map((i) => i.type).join(',')}`);

  // All 4 infected side-by-side overview screenshot
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(0, 0.2, 0);
    window.__SEKTOR7__.setView(0, -0.04);
  });
  await sleep(500);
  await page.screenshot({ path: resolve(OUT, 'arena-enemies.png') });
  console.log('Saved arena-enemies.png');

  // Capture all 4 weapon views & fire each
  const shots = [
    { idx: 0, file: 'weapon-1-pistol.png', target: [-4.2, -7.8] },
    { idx: 1, file: 'weapon-2-shotgun.png', target: [-1.4, -7.8] },
    { idx: 2, file: 'weapon-3-smg.png', target: [1.4, -7.8] },
    { idx: 3, file: 'weapon-4-rifle.png', target: [4.2, -7.8] },
  ];

  for (const s of shots) {
    await page.evaluate(({ idx, tx, tz }) => {
      const px = tx * 0.5, pz = -2.2;
      const yaw = Math.atan2(-(tx - px), -(tz - pz));
      window.__SEKTOR7__.selectWeapon(idx);
      window.__SEKTOR7__.teleport(px, pz, yaw);
      window.__SEKTOR7__.setView(yaw, -0.03);
    }, { idx: s.idx, tx: s.target[0], tz: s.target[1] });
    await sleep(350);
    const before = await page.evaluate(() => window.__SEKTOR7__.getState());
    await page.evaluate(() => window.__SEKTOR7__.fire());
    await sleep(40);
    await page.screenshot({ path: resolve(OUT, s.file) });
    await sleep(250);
    const after = await page.evaluate(() => window.__SEKTOR7__.getState());
    assert(`Weapon ${s.idx + 1} (${after.activeWeapon}) fires cleanly`, after.ammo.mag === before.ammo.mag - 1, `mag=${before.ammo.mag}->${after.ammo.mag}`);
  }

  // Test shotgun shell-by-shell reload + fire interrupt (fire 2 extra shells so reload takes >1s)
  await page.evaluate(() => { window.__SEKTOR7__.selectWeapon(1); });
  for (let i = 0; i < 2; i++) {
    await sleep(860);
    await page.evaluate(() => window.__SEKTOR7__.fire());
  }
  await sleep(860);
  await page.evaluate(() => window.__SEKTOR7__.reloadWeapon());
  await sleep(650);
  const midReload = await page.evaluate(() => window.__SEKTOR7__.getState());
  const sgFired = await page.evaluate(() => window.__SEKTOR7__.fire());
  await sleep(120);
  const afterInt = await page.evaluate(() => window.__SEKTOR7__.getState());
  assert('Shotgun reload active & fire-interruptible', midReload.ammo.reloading === true && sgFired && !afterInt.ammo.reloading,
    `reloading=${midReload.ammo.reloading}->${afterInt.ammo.reloading}, mag=${afterInt.ammo.mag}`);

  console.log('\n=== METRICS (Dev Test Arena) ===');
  console.log(JSON.stringify({
    rendererName: afterInt.rendererName,
    fps: afterInt.fps,
    frameMs: afterInt.frameMs,
    drawCalls: afterInt.drawCalls,
    triangles: afterInt.triangles,
  }));
  console.log(`Console errors: ${errors.length}`, errors);
  if (checks.some((c) => !c.ok) || errors.length) process.exitCode = 1;
} finally {
  await browser.close();
}
