import puppeteer from 'puppeteer-core';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DIST = resolve('dist');
const OUT = resolve('docs/screens');
mkdirSync(OUT, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.glb': 'model/gltf-binary',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  const filePath = join(DIST, urlPath === '/' ? 'index.html' : decodeURIComponent(urlPath));
  if (!filePath.startsWith(DIST) || !existsSync(filePath) || statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const type = MIME[extname(filePath).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type });
  res.end(readFileSync(filePath));
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { port } = server.address();
const URL = `http://127.0.0.1:${port}/`;
console.log(`Serving dist/ at ${URL}`);

async function launchChrome() {
  const common = ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1280,720', '--enable-webgl', '--ignore-gpu-blocklist'];
  try {
    const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: [...common, '--use-gl=angle', '--use-angle=d3d11'] });
    const p = await b.newPage();
    const ok = await p.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2'))).catch(() => false);
    await p.close();
    if (ok) return { browser: b, mode: 'd3d11' };
    await b.close();
  } catch { /* fallback to swiftshader */ }
  const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: [...common, '--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader'] });
  return { browser: b, mode: 'swiftshader' };
}

const { browser, mode: glMode } = await launchChrome();
console.log(`Chrome launch mode: ${glMode}`);

const errors = [];
const warnings = [];
const checks = [];
const assert = (name, ok, detail = '') => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ` — ${detail}` : ''}`);
};

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error') errors.push(t);
    else if (m.type() === 'warning' && !t.includes('Pointer Lock')) warnings.push(t);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push(`HTTP ${res.status()} ${res.url()}`);
  });
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.__SEKTOR7__), { timeout: 20000 });
  await page.waitForFunction(() => window.__SEKTOR7__.getState().glbLoaded === true, { timeout: 20000 });
  await page.waitForFunction(() => window.__SEKTOR7__.getState().fluentIconsLoaded === true, { timeout: 15000 });
  await page.waitForFunction(() => window.__SEKTOR7__.getState().boomboxLoaded === true, { timeout: 20000 });
  await sleep(1000);

  const init = await page.evaluate(() => window.__SEKTOR7__.getState());
  console.log(`GPU Renderer: ${init.rendererName}`);
  assert('WebGL2 active', init.webgl2 === true, `webgl2=${init.webgl2}`);
  assert('GLB infected model loaded', init.glbLoaded === true && init.infected.every((i) => i.usingGlb), `count=${init.infected.length}`);
  assert('Fluent SVG icons loaded', init.fluentIconsLoaded === true, `loaded=${init.fluentIconsLoaded}`);
  assert('BoomBox GLB loaded & unlit before power', init.boomboxLoaded === true && init.boomboxLit === false, `loaded=${init.boomboxLoaded}, lit=${init.boomboxLit}`);
  assert('All 4 infected archetypes present',
    new Set(init.infected.map((i) => i.type)).size === 4,
    `types=${init.infected.map((i) => i.type).join(',')}`);
  assert('Starts in menu mode', init.mode === 'menu', `mode=${init.mode}`);

  // Start Game
  await page.click('#btn-play');
  await sleep(600);
  const started = await page.evaluate(() => window.__SEKTOR7__.getState());
  assert('Entered playing mode (no phantom shot)', started.mode === 'playing' && started.ammo.mag === 12, `mag=${started.ammo.mag}`);

  // Terminal close-up screenshot with Fluent icons
  await page.evaluate(() => {
    const px = -3.35, pz = -1.35;
    const yaw = Math.atan2(-(-3.7 - px), -(-2.62 - pz));
    window.__SEKTOR7__.teleport(px, pz, yaw);
    window.__SEKTOR7__.setView(yaw, -0.22);
  });
  await sleep(400);
  await page.screenshot({ path: resolve(OUT, '06-terminal-icons.png') });
  console.log('Saved 06-terminal-icons.png');
  const termId = await page.evaluate(() => window.__SEKTOR7__.interact());
  assert('Security terminal used', termId === 'terminal', `id=${termId}`);

  // 1.6m narrow maintenance door via real WASD
  await page.evaluate(() => window.__SEKTOR7__.teleport(3.6, 1.0, -Math.PI / 2));
  const doorStart = await page.evaluate(() => window.__SEKTOR7__.getState().elapsed);
  await page.keyboard.down('KeyW');
  const doorDeadline = Date.now() + 12000;
  while (Date.now() < doorDeadline) {
    await sleep(200);
    const st = await page.evaluate(() => window.__SEKTOR7__.getState());
    if (st.player.x > 5.8 || st.elapsed - doorStart > 2.2) break;
  }
  await page.keyboard.up('KeyW');
  await sleep(150);
  const afterDoor = await page.evaluate(() => window.__SEKTOR7__.getState());
  assert('Traversed 1.6m maintenance door', afterDoor.player.x > 5.4, `x=${afterDoor.player.x}, doorOpen=${afterDoor.maintenanceDoorOpen}`);

  // Ammo pickup (universal ammo)
  await page.evaluate(() => window.__SEKTOR7__.teleport(12.0, -3.5, Math.PI));
  await sleep(200);
  const ammoId = await page.evaluate(() => window.__SEKTOR7__.interact());
  const afterAmmo = await page.evaluate(() => window.__SEKTOR7__.getState());
  assert('Universal corridor ammo pickup', ammoId === 'ammo_corridor' && afterAmmo.weapons[0].reserve >= 36 && afterAmmo.weapons[1].reserve >= 30,
    `pistol=${afterAmmo.weapons[0].reserve}, shotgun=${afterAmmo.weapons[1].reserve}`);

  // Generator activation
  await page.evaluate(() => window.__SEKTOR7__.teleport(13.0, -11.4, 0));
  await sleep(250);
  const genId = await page.evaluate(() => window.__SEKTOR7__.interact());
  assert('Generator activated', genId === 'generator', `id=${genId}`);

  // Wait for wake
  const wakeDeadline = Date.now() + 10000;
  let afterPower = await page.evaluate(() => window.__SEKTOR7__.getState());
  while (Date.now() < wakeDeadline && afterPower.infected[0].state === 'dormant') {
    await sleep(250);
    afterPower = await page.evaluate(() => window.__SEKTOR7__.getState());
  }
  assert('Power on & security door unlocked', afterPower.powerOn && !afterPower.securityDoorLocked);
  assert('BoomBox lit after generator power', afterPower.boomboxLit === true, `lit=${afterPower.boomboxLit}`);

  // BoomBox repeatable interaction & close-up screenshot
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(13.0, -6.2, -Math.PI / 2);
    window.__SEKTOR7__.setView(-Math.PI / 2, -0.32);
  });
  await sleep(400);
  const bb1 = await page.evaluate(() => window.__SEKTOR7__.interact());
  const bb2 = await page.evaluate(() => window.__SEKTOR7__.interact());
  const afterBB = await page.evaluate(() => window.__SEKTOR7__.getState());
  await sleep(200);
  await page.screenshot({ path: resolve(OUT, '07-boombox.png') });
  console.log('Saved 07-boombox.png');
  assert('BoomBox repeatable announcement & non-blocking objective',
    bb1 === 'boombox' && bb2 === 'boombox' && afterBB.boomboxPlayCount === 2 && afterBB.objective.includes('depoya'),
    `count=${afterBB.boomboxPlayCount}, obj=${afterBB.objective}`);

  assert('Infected woke up & chases', afterPower.infected[0].state !== 'dormant', `state=${afterPower.infected[0].state}`);

  // Capture 03-combat-after.png from exact same angle as Phase 1's 03-combat.png!
  await page.evaluate(() => {
    const st = window.__SEKTOR7__.getState();
    const inf = st.infected[0];
    const px = Math.max(-3.0, Math.min(2.0, inf.x - 1.2));
    const pz = Math.max(-10.5, Math.min(-5.6, inf.z - 2.6));
    const yaw = Math.atan2(-(inf.x - px), -(inf.z - pz));
    window.__SEKTOR7__.selectWeapon(0);
    window.__SEKTOR7__.teleport(px, pz, yaw);
    window.__SEKTOR7__.setView(yaw, -0.04);
  });
  await sleep(300);
  const preShot = await page.evaluate(() => {
    const st = window.__SEKTOR7__.getState();
    const inf = st.infected[0];
    const yaw = Math.atan2(-(inf.x - st.player.x), -(inf.z - st.player.z));
    window.__SEKTOR7__.setView(yaw, -0.02);
    return st;
  });
  await page.evaluate(() => window.__SEKTOR7__.fire());
  await sleep(45);
  await page.screenshot({ path: resolve(OUT, '03-combat-after.png') });
  console.log('Saved 03-combat-after.png');
  await sleep(250);
  const postShot = await page.evaluate(() => window.__SEKTOR7__.getState());
  assert('Pistol damaged GLB infected', postShot.infected[0].hp < preShot.infected[0].hp, `hp=${preShot.infected[0].hp}->${postShot.infected[0].hp}`);

  // Kill infected #0
  for (let i = 0; i < 5; i++) {
    await sleep(220);
    await page.evaluate(() => {
      const st = window.__SEKTOR7__.getState();
      const inf = st.infected[0];
      if (inf.state === 'dead') return;
      const yaw = Math.atan2(-(inf.x - st.player.x), -(inf.z - st.player.z));
      window.__SEKTOR7__.setView(yaw, -0.02);
      window.__SEKTOR7__.fire();
    });
  }
  await sleep(200);
  const afterKill = await page.evaluate(() => window.__SEKTOR7__.getState());
  assert('Infected kill registered', afterKill.infected[0].state === 'dead' && afterKill.kills >= 1, `kills=${afterKill.kills}`);

  // Death & Restart
  await page.evaluate(() => window.__SEKTOR7__.damagePlayer(200));
  await sleep(250);
  await page.click('#btn-dead-restart');
  await sleep(500);
  const restarted = await page.evaluate(() => window.__SEKTOR7__.getState());
  assert('Restart cleanly resets state',
    restarted.mode === 'playing' && restarted.player.hp === 100 && restarted.ammo.mag === 12 && !restarted.powerOn && restarted.securityDoorLocked,
    `hp=${restarted.player.hp}, mag=${restarted.ammo.mag}`);

  // Victory
  await page.evaluate(() => { window.__SEKTOR7__.teleport(13.0, -12.0, 0); window.__SEKTOR7__.interact(); });
  await sleep(350);
  await page.evaluate(() => window.__SEKTOR7__.teleport(0, -12.5, 0));
  await sleep(350);
  const vic = await page.evaluate(() => window.__SEKTOR7__.getState());
  assert('Victory screen triggered', vic.mode === 'victory', `mode=${vic.mode}`);

  console.log('\n=== METRICS (Level 1 Production) ===');
  console.log(JSON.stringify({
    rendererName: postShot.rendererName,
    fps: postShot.fps,
    frameMs: postShot.frameMs,
    drawCalls: postShot.drawCalls,
    triangles: postShot.triangles,
  }));
  console.log(`Console errors: ${errors.length}`, errors);
  console.log(`Warnings: ${warnings.length}`);
  if (checks.some((c) => !c.ok) || errors.length) process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
