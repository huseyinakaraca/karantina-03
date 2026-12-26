import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.argv[2] || 'http://127.0.0.1:5183';
const MODE = process.argv.includes('--before') ? 'before' : 'after';
const VERIFY = process.argv.includes('--verify');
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

async function openArena() {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(`${BASE}/?arena=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.__SEKTOR7__), { timeout: 20000 });
  await page.waitForFunction(() => window.__SEKTOR7__.getState().glbLoaded === true, { timeout: 25000 });
  await sleep(900);
  return { page, errors };
}

try {
  const report = { mode: MODE, errors: [] };

  // 1) 1m close-ups (Fast = idx 1 @ -1.4, Heavy = idx 2 @ 1.4, Screamer = idx 3 @ 4.2) + 8m all-4 lineup
  {
    const { page, errors } = await openArena();

    // 8m lineup (Doctor + Fast + Heavy + Screamer together)
    await page.evaluate(() => {
      window.__SEKTOR7__.selectWeapon(0);
      window.__SEKTOR7__.setAds(false);
      window.__SEKTOR7__.setFlashlight(true);
      window.__SEKTOR7__.teleport(0, 0.2, 0);
      window.__SEKTOR7__.setView(0, -0.04);
    });
    await sleep(700);
    await page.screenshot({ path: resolve(OUT, `arch-${MODE}-8m-all4.png`) });
    const st8 = await page.evaluate(() => window.__SEKTOR7__.getState());
    report.fps8m = st8.fps;
    report.frameMs8m = st8.frameMs;
    report.drawCalls8m = st8.drawCalls;
    report.triangles8m = st8.triangles;
    report.renderer = st8.rendererName;

    // 1m Fast (idx 1 @ -1.4, -7.8)
    await page.evaluate(() => {
      window.__SEKTOR7__.teleport(-1.4, -6.78, 0);
      window.__SEKTOR7__.setView(0, -0.10);
      window.__SEKTOR7__.setFlashlight(true);
    });
    await sleep(450);
    await page.screenshot({ path: resolve(OUT, `arch-${MODE}-fast-1m.png`) });

    // 1m Heavy (idx 2 @ 1.4, -7.8)
    await page.evaluate(() => {
      window.__SEKTOR7__.teleport(1.4, -6.78, 0);
      window.__SEKTOR7__.setView(0, -0.04);
      window.__SEKTOR7__.setFlashlight(true);
    });
    await sleep(450);
    await page.screenshot({ path: resolve(OUT, `arch-${MODE}-heavy-1m.png`) });

    // 1m Screamer (idx 3 @ 4.2, -7.8)
    await page.evaluate(() => {
      window.__SEKTOR7__.teleport(4.2, -6.78, 0);
      window.__SEKTOR7__.setView(0, -0.09);
      window.__SEKTOR7__.setFlashlight(true);
    });
    await sleep(450);
    await page.screenshot({ path: resolve(OUT, `arch-${MODE}-screamer-1m.png`) });

    report.errors.push(...errors);
    await page.close();
  }

  // 2) 3m Action/Attack shots (fresh arena so each enemy acts cleanly)
  // Fast 3m sprint/attack
  {
    const { page, errors } = await openArena();
    await page.evaluate(() => {
      window.__SEKTOR7__.teleport(-1.4, -4.4, 0);
      window.__SEKTOR7__.setView(0, -0.06);
      window.__SEKTOR7__.setFlashlight(true);
      window.__SEKTOR7__.wakeEnemy(1);
    });
    await sleep(650);
    await page.screenshot({ path: resolve(OUT, `arch-${MODE}-fast-3m.png`) });
    report.errors.push(...errors);
    await page.close();
  }

  // Heavy 3m stride/attack
  {
    const { page, errors } = await openArena();
    await page.evaluate(() => {
      window.__SEKTOR7__.teleport(1.4, -4.6, 0);
      window.__SEKTOR7__.setView(0, -0.05);
      window.__SEKTOR7__.setFlashlight(true);
      window.__SEKTOR7__.wakeEnemy(2);
    });
    await sleep(950);
    await page.screenshot({ path: resolve(OUT, `arch-${MODE}-heavy-3m.png`) });
    report.errors.push(...errors);
    await page.close();
  }

  // Screamer 3m screamPrep telegraph (dark/flashlight view)
  {
    const { page, errors } = await openArena();
    await page.evaluate(() => {
      window.__SEKTOR7__.teleport(4.2, -4.6, 0);
      window.__SEKTOR7__.setView(0, -0.06);
      window.__SEKTOR7__.setFlashlight(true);
      window.__SEKTOR7__.wakeEnemy(3);
    });
    await sleep(750);
    const scState = await page.evaluate(() => window.__SEKTOR7__.getState().infected[3]);
    report.screamer3mState = scState?.state;
    await page.screenshot({ path: resolve(OUT, `arch-${MODE}-screamer-3m.png`) });
    report.errors.push(...errors);
    await page.close();
  }

  // 3) Hitbox + death + main level completion verification (when --verify is passed)
  if (VERIFY) {
    // 3a) Arena hitbox + kill test on Fast, Heavy, Screamer
    const { page, errors } = await openArena();
    const combatResults = {};
    for (const [name, idx, x] of [['fast', 1, -1.4], ['heavy', 2, 1.4], ['screamer', 3, 4.2]]) {
      await page.evaluate((px) => {
        window.__SEKTOR7__.selectWeapon(3); // Taktik tüfek (hızlı doğrulama)
        window.__SEKTOR7__.teleport(px, -4.4, 0);
        window.__SEKTOR7__.setView(0, -0.04);
        window.__SEKTOR7__.setAds(true);
      }, x);
      await sleep(250);
      const hpBefore = await page.evaluate((i) => window.__SEKTOR7__.getState().infected[i].hp, idx);
      for (let s = 0; s < 14; s++) {
        const dead = await page.evaluate((i) => {
          const st = window.__SEKTOR7__.getState();
          const e = st.infected[i];
          if (e.state === 'dead') return true;
          const yaw = Math.atan2(-(e.x - st.player.x), -(e.z - st.player.z));
          window.__SEKTOR7__.setView(yaw, -0.04);
          window.__SEKTOR7__.fire();
          return false;
        }, idx);
        if (dead) break;
        await sleep(130);
      }
      await sleep(250);
      const after = await page.evaluate((i) => window.__SEKTOR7__.getState().infected[i], idx);
      combatResults[name] = { hpBefore, hpAfter: after.hp, state: after.state };
    }
    report.combat = combatResults;
    report.errors.push(...errors);
    await page.close();

    // 3b) Main level completion check (terminal -> generator -> warehouse exit)
    const lvlPage = await browser.newPage();
    await lvlPage.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
    const lvlErrors = [];
    lvlPage.on('console', (m) => { if (m.type() === 'error') lvlErrors.push(m.text()); });
    lvlPage.on('pageerror', (e) => lvlErrors.push(e.message));
    await lvlPage.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await lvlPage.waitForFunction(() => Boolean(window.__SEKTOR7__), { timeout: 20000 });
    await lvlPage.waitForFunction(() => window.__SEKTOR7__.getState().glbLoaded === true, { timeout: 25000 });
    await lvlPage.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        (b.textContent || '').toLowerCase().includes('oyuna'),
      );
      if (btn) btn.click();
    });
    await sleep(400);
    // Terminal etkileşimi
    await lvlPage.evaluate(() => { window.__SEKTOR7__.teleport(-3.2, -2.2, 0); });
    await sleep(150);
    const termId = await lvlPage.evaluate(() => window.__SEKTOR7__.interact());
    // Jeneratör etkileşimi
    await lvlPage.evaluate(() => { window.__SEKTOR7__.teleport(13.0, -12.6, 0); });
    await sleep(150);
    const genId = await lvlPage.evaluate(() => window.__SEKTOR7__.interact());
    await sleep(400);
    // Depo çıkış bölgesine geç
    await lvlPage.evaluate(() => { window.__SEKTOR7__.teleport(0, -15.5, 0); });
    await sleep(500);
    const endState = await lvlPage.evaluate(() => window.__SEKTOR7__.getState());
    report.levelCheck = { termId, genId, powerOn: endState.powerOn, mode: endState.mode };
    report.errors.push(...lvlErrors);
    await lvlPage.close();
  }

  console.log('=== ARCHETYPES CAPTURE ===');
  console.log(JSON.stringify(report, null, 2));
  if (report.errors.length) process.exitCode = 1;
} finally {
  await browser.close();
}
