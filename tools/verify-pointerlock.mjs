import puppeteer from 'puppeteer-core';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = process.argv[2] || 'http://localhost:5173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: false,
  defaultViewport: null,
  args: ['--window-size=1280,720'],
});

try {
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__SEKTOR7__?.getState().glbLoaded === true, { timeout: 25000 });
  await sleep(600);

  // 1) Gerçek tıklama ile Yeni Oyun -> senkron requestPointerLock()
  await page.click('#btn-play');
  await sleep(500);
  const afterPlay = await page.evaluate(() => {
    const c = document.querySelector('canvas');
    const st = window.__SEKTOR7__.getState();
    return {
      isFullscreen: Boolean(document.fullscreenElement),
      pointerLocked: document.pointerLockElement === c,
      mode: st.mode,
      mag: st.ammo.mag,
      yaw0: st.player.yaw,
    };
  });

  // 2) Aynı yönde movementX ile >2 tam tur dönüş kontrolü
  let yawAfterTurns = afterPlay.yaw0;
  if (afterPlay.pointerLocked) {
    await page.evaluate(() => {
      for (let i = 0; i < 60; i++) {
        window.dispatchEvent(new MouseEvent('mousemove', { movementX: 110, movementY: 0 }));
      }
    });
    await sleep(200);
    yawAfterTurns = await page.evaluate(() => window.__SEKTOR7__.getState().player.yaw);
  }
  const fullTurns = Math.abs(yawAfterTurns - afterPlay.yaw0) / (Math.PI * 2);

  // 3) Esc / pointer lock çıkışı -> duraklatma + tuş temizliği
  await page.keyboard.down('KeyW');
  await sleep(80);
  await page.evaluate(() => document.exitPointerLock());
  await sleep(300);
  const afterEsc = await page.evaluate(() => ({
    pointerLocked: Boolean(document.pointerLockElement),
    mode: window.__SEKTOR7__.getState().mode,
  }));
  await page.keyboard.up('KeyW');

  // 4) Devam Et tıklaması -> yeniden kilit
  await page.click('#btn-resume');
  await sleep(450);
  const afterResume = await page.evaluate(() => {
    const c = document.querySelector('canvas');
    return {
      pointerLocked: document.pointerLockElement === c,
      mode: window.__SEKTOR7__.getState().mode,
    };
  });

  // 5) Kilit hatası yedeği ("Oyuna dönmek için tıkla") doğrulaması
  await page.evaluate(() => {
    document.exitPointerLock();
  });
  await sleep(250);
  const retryFallback = await page.evaluate(async () => {
    const c = document.querySelector('canvas');
    const orig = c.requestPointerLock.bind(c);
    c.requestPointerLock = () => Promise.reject(new DOMException('Denied', 'SecurityError'));
    document.querySelector('#btn-resume').click();
    await new Promise((r) => setTimeout(r, 120));
    const res = {
      mode: window.__SEKTOR7__.getState().mode,
      resumeBtnText: document.querySelector('#btn-resume').textContent,
      noticeVisible: getComputedStyle(document.querySelector('#pause-lock-notice')).display !== 'none',
    };
    c.requestPointerLock = orig;
    return res;
  });

  // 6) Zafer Rota A (Gürültülü Yükleme Kapısı): Esc'ye basmadan kilit bırakma + Tekrar Oyna (yeniden kilit, ateş yok)
  await page.click('#btn-resume');
  await sleep(350);
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(13.0, -12.6, 0);
    window.__SEKTOR7__.interact(); // generator
    window.__SEKTOR7__.teleport(2.2, -47.2, 0);
    window.__SEKTOR7__.interact(); // open_loading_door
  });
  await sleep(250);
  await page.keyboard.down('KeyW');
  await page.evaluate(() => { window.__SEKTOR7__.teleport(0, -53.2, 0); });
  await sleep(450);
  await page.keyboard.up('KeyW');
  const loudVictory = await page.evaluate(() => ({
    mode: window.__SEKTOR7__.getState().mode,
    evacRoute: window.__SEKTOR7__.getState().evacRoute,
    pointerLocked: Boolean(document.pointerLockElement),
    pauseActive: document.querySelector('#scr-pause').classList.contains('active'),
  }));

  // Esc'ye basmadan Tekrar Oyna'ya tıkla -> yeniden kilit + ilk tıklama ateş etmesin
  await page.click('#btn-vic-restart');
  await sleep(450);
  const afterVicRestart = await page.evaluate(() => {
    const c = document.querySelector('canvas');
    const st = window.__SEKTOR7__.getState();
    return {
      mode: st.mode,
      pointerLocked: document.pointerLockElement === c,
      mag: st.ammo.mag,
    };
  });

  // 7) Zafer Rota B (Sessiz Bakım Yolu): Esc'ye basmadan kilit bırakma + Ana Menü
  await page.evaluate(() => {
    window.__SEKTOR7__.teleport(13.0, -12.6, 0);
    window.__SEKTOR7__.interact(); // generator
    window.__SEKTOR7__.teleport(-11.4, -47.2, 0);
    window.__SEKTOR7__.interact(); // open_quiet_door
    window.__SEKTOR7__.teleport(-13.0, -53.2, 0);
  });
  await sleep(450);
  const quietVictory = await page.evaluate(() => ({
    mode: window.__SEKTOR7__.getState().mode,
    evacRoute: window.__SEKTOR7__.getState().evacRoute,
    pointerLocked: Boolean(document.pointerLockElement),
    pauseActive: document.querySelector('#scr-pause').classList.contains('active'),
  }));

  await page.click('#btn-vic-menu');
  await sleep(350);
  const afterVicMenu = await page.evaluate(() => ({
    mode: window.__SEKTOR7__.getState().mode,
    pointerLocked: Boolean(document.pointerLockElement),
  }));

  // 8) Ölüm ekranı: Esc'ye basmadan kilit bırakma ve duraklatma ekranının üstüne gelmemesi
  await page.click('#btn-play');
  await sleep(400);
  await page.keyboard.down('KeyW');
  await page.evaluate(() => { window.__SEKTOR7__.damagePlayer(250); });
  await sleep(400);
  await page.keyboard.up('KeyW');
  const afterDeath = await page.evaluate(() => ({
    mode: window.__SEKTOR7__.getState().mode,
    pointerLocked: Boolean(document.pointerLockElement),
    pauseActive: document.querySelector('#scr-pause').classList.contains('active'),
  }));

  const report = {
    afterPlay,
    fullTurns: Number(fullTurns.toFixed(2)),
    afterEsc,
    afterResume,
    retryFallback,
    loudVictory,
    afterVicRestart,
    quietVictory,
    afterVicMenu,
    afterDeath,
    errors,
  };
  console.log('=== POINTER LOCK VERIFICATION ===');
  console.log(JSON.stringify(report, null, 2));

  const ok =
    errors.length === 0 &&
    !afterPlay.isFullscreen &&
    afterPlay.pointerLocked &&
    afterPlay.mode === 'playing' &&
    afterPlay.mag === 12 &&
    fullTurns >= 2.0 &&
    !afterEsc.pointerLocked &&
    afterEsc.mode === 'paused' &&
    afterResume.pointerLocked &&
    afterResume.mode === 'playing' &&
    retryFallback.mode === 'paused' &&
    retryFallback.resumeBtnText === 'Oyuna dönmek için tıkla' &&
    retryFallback.noticeVisible &&
    loudVictory.mode === 'victory' &&
    loudVictory.evacRoute === 'loud' &&
    !loudVictory.pointerLocked &&
    !loudVictory.pauseActive &&
    afterVicRestart.mode === 'playing' &&
    afterVicRestart.pointerLocked &&
    afterVicRestart.mag === 12 &&
    quietVictory.mode === 'victory' &&
    quietVictory.evacRoute === 'quiet' &&
    !quietVictory.pointerLocked &&
    !quietVictory.pauseActive &&
    afterVicMenu.mode === 'menu' &&
    !afterVicMenu.pointerLocked &&
    afterDeath.mode === 'dead' &&
    !afterDeath.pointerLocked &&
    !afterDeath.pauseActive;

  if (!ok) process.exitCode = 1;
} finally {
  await browser.close();
}
