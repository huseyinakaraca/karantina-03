import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = process.argv[2] || 'http://127.0.0.1:5181/?arena=1';
const TAG = process.argv[3] || 'before';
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

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.__SEKTOR7__), { timeout: 20000 });
  await page.waitForFunction(() => window.__SEKTOR7__.getState().glbLoaded === true, { timeout: 25000 });
  await sleep(1000);

  // 1m close-up (Slow at -4.2, -7.8)
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(-4.2, -6.75, 0);
    window.__SEKTOR7__.setView(0, -0.14);
  });
  await sleep(450);
  await page.screenshot({ path: resolve(OUT, `infected-${TAG}-1m.png`) });

  // 3m full-body (Heavy + Screamer / Slow + Fast — center on Heavy/Fast at 3m)
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(-1.4, -4.8, 0);
    window.__SEKTOR7__.setView(0, -0.06);
  });
  await sleep(450);
  await page.screenshot({ path: resolve(OUT, `infected-${TAG}-3m.png`) });

  // 8m wide shot (all 4 archetypes side-by-side at Z = -7.8)
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(0, 0.2, 0);
    window.__SEKTOR7__.setView(0, -0.05);
  });
  await sleep(600);
  await page.screenshot({ path: resolve(OUT, `infected-${TAG}-8m.png`) });

  const st = await page.evaluate(() => window.__SEKTOR7__.getState());
  console.log(`=== ${TAG.toUpperCase()} METRICS ===`);
  console.log(JSON.stringify({
    rendererName: st.rendererName,
    fps: st.fps,
    frameMs: st.frameMs,
    drawCalls: st.drawCalls,
    triangles: st.triangles,
    glbLoaded: st.glbLoaded,
    infected: st.infected.map((i) => ({ type: i.type, usingGlb: i.usingGlb })),
    errors,
  }));
  if (errors.length) process.exitCode = 1;
} finally {
  await browser.close();
}
