import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const arg = (name, def = '') => {
  const f = process.argv.find((a) => a.startsWith(`--${name}=`));
  return f ? f.slice(name.length + 3) : def;
};
const hasFlag = (name) => process.argv.includes(`--${name}`);

const BASE = arg('url', 'http://127.0.0.1:4173');
const TRIALS = parseInt(arg('trials', '3'), 10) || 3;
const RESTARTS = parseInt(arg('restarts', '10'), 10) || 10;
const DO_TRACE = hasFlag('trace');
const SKIP_RESTARTS = hasFlag('no-restarts');
const SKIP_TRIALS = hasFlag('no-trials');
const OUT_JSON = arg('out', '');
const W = 1920;
const H = 1080;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForReady(page, timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const ok = await page.evaluate(() => Boolean(window.__SEKTOR7__?.getState().ready));
    if (ok) return Date.now() - start;
    await sleep(120);
  }
  throw new Error('Timed out waiting for __SEKTOR7__.ready');
}

async function installDetailedRecorder(page) {
  await page.evaluate(() => {
    const CAP = 36000;
    const dts = new Float32Array(CAP);
    const ts = new Float64Array(CAP);
    const renderMs = new Float32Array(CAP);
    const simMs = new Float32Array(CAP);
    let len = 0;
    let last = 0;
    let active = true;
    const longTasks = [];
    const marks = [];

    if (typeof PerformanceObserver !== 'undefined') {
      try {
        const po = new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            longTasks.push({ t: e.startTime, dur: Number(e.duration.toFixed(1)), name: e.name });
          }
        });
        po.observe({ type: 'longtask', buffered: false });
      } catch { /* ignore */ }
    }

    const tick = (now) => {
      if (last > 0 && len < CAP) {
        const dt = now - last;
        if (dt > 0.1 && dt < 30000) {
          const st = window.__SEKTOR7__?.getState();
          dts[len] = dt;
          ts[len] = now;
          renderMs[len] = st?.lastRenderCpuMs ?? 0;
          simMs[len] = st?.lastSimCpuMs ?? 0;
          len++;
        }
      }
      last = now;
      if (active) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);

    window.__S7_DIAG__ = {
      mark: (name) => {
        const st = window.__SEKTOR7__.getState();
        const t = performance.now();
        marks.push({
          name,
          t,
          mode: st.mode,
          activeWeapon: st.activeWeapon,
          shotgunGlbLoaded: st.shotgunGlbLoaded,
          shotgunGlbActive: st.shotgunGlbActive,
          onUseMs: st.lastOnUseMs,
          drawCalls: st.drawCalls,
          triangles: st.triangles,
        });
        return t;
      },
      windowStats: (tStart, tEnd) => {
        let n = 0, sum = 0, maxRaf = 0, maxRender = 0, maxSim = 0, o50 = 0, o100 = 0;
        let maxRafOffset = 0;
        for (let i = 0; i < len; i++) {
          if (ts[i] >= tStart && ts[i] <= tEnd) {
            const d = dts[i];
            n++; sum += d;
            if (d > maxRaf) { maxRaf = d; maxRafOffset = ts[i] - tStart; }
            if (renderMs[i] > maxRender) maxRender = renderMs[i];
            if (simMs[i] > maxSim) maxSim = simMs[i];
            if (d > 50) o50++;
            if (d > 100) o100++;
          }
        }
        const lts = longTasks
          .filter((l) => l.t >= tStart - 50 && l.t <= tEnd)
          .map((l) => ({ offsetMs: Math.round(l.t - tStart), durMs: l.dur }));
        return {
          frames: n,
          avgFps: n ? Number((1000 / (sum / n)).toFixed(1)) : 0,
          maxRafMs: Number(maxRaf.toFixed(1)),
          maxRafOffsetMs: Math.round(maxRafOffset),
          maxRenderCpuMs: Number(maxRender.toFixed(1)),
          maxSimCpuMs: Number(maxSim.toFixed(1)),
          over50: o50,
          over100: o100,
          longTasks: lts,
        };
      },
      stop: () => { active = false; },
    };
  });
}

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
        if (Math.hypot(dx, dz) < 0.75) return true;
        window.__SEKTOR7__.setView(Math.atan2(-dx, -dz), -0.04);
        return false;
      }, tx, tz);
      if (done) break;
      await sleep(45);
    }
  } finally {
    if (sprint) await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyW');
    await sleep(60);
  }
}

async function tapKey(page, code, holdMs = 95) {
  await page.keyboard.down(code);
  await sleep(holdMs);
  await page.keyboard.up(code);
  await sleep(80);
}

async function captureTracedAction(page, cdp, label, doTrace, fn) {
  if (!doTrace) return await fn();
  const topEvents = [];
  const onData = (e) => {
    const arr = e.value;
    if (!arr) return;
    for (let i = 0; i < arr.length; i++) {
      const ev = arr[i];
      if (ev.ph === 'X' && ev.dur && ev.dur >= 10000) {
        const cat = ev.cat || '';
        if (cat.includes('devtools.timeline') || cat.includes('v8') || cat.includes('blink') || cat.includes('gpu') || cat.includes('webaudio')) {
          const fnName = ev.args?.data?.functionName || ev.args?.data?.type || ev.args?.name || '';
          topEvents.push({
            name: ev.name + (fnName ? `:${fnName}` : ''),
            durMs: Number((ev.dur / 1000).toFixed(1)),
          });
        }
      }
    }
  };
  cdp.on('Tracing.dataCollected', onData);
  const donePromise = new Promise((res) => {
    const t = setTimeout(res, 6000);
    cdp.once('Tracing.tracingComplete', () => { clearTimeout(t); res(); });
  });
  await cdp.send('Tracing.start', {
    categories: 'devtools.timeline,v8.execute,blink.user_timing,webaudio,gpu',
  });
  let res;
  try {
    res = await fn();
  } finally {
    try { await cdp.send('Tracing.end'); } catch { /* ignore */ }
    await donePromise;
    cdp.off('Tracing.dataCollected', onData);
  }
  topEvents.sort((a, b) => b.durMs - a.durMs);
  res.traceTop = topEvents.slice(0, 14);
  res.traceLabel = label;
  return res;
}

async function runSingleTrial(trialIdx) {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: false,
    defaultViewport: null,
    args: [`--window-size=${W},${H}`],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
    const cdp = await page.createCDPSession();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await cdp.send('Page.bringToFront');
    await page.bringToFront();
    const readyMs = await waitForReady(page, 60000);
    await page.evaluate(() => {
      localStorage.removeItem('sektor7.checkpoint.v1');
      window.__SEKTOR7__.setGraphicsProfile('medium');
    });
    const init = await page.evaluate(() => ({
      st: window.__SEKTOR7__.getState(),
      ua: navigator.userAgent,
      dpr: window.devicePixelRatio,
    }));

    console.error(`[trial ${trialIdx + 1}] ready in ${readyMs}ms`);
    // Start New Game via #btn-play and ensure focus so automated window stays in playing mode
    await page.evaluate(() => {
      const btn = document.querySelector('#btn-play');
      if (btn) btn.click();
    });
    await sleep(300);
    // If automated pointer-lock rejection paused the window, resume via #btn-resume
    const stStart = await page.evaluate(() => window.__SEKTOR7__.getState().mode);
    if (stStart === 'paused') {
      await page.evaluate(() => document.querySelector('#btn-resume')?.click());
      await sleep(250);
    }
    await installDetailedRecorder(page);
    await sleep(900);

    // 1) Security Terminal (real WASD walk + E)
    console.error(`[trial ${trialIdx + 1}] walking to security terminal...`);
    await walkTo(page, -3.2, -1.9, 8000, false);
    const termRes = await captureTracedAction(page, cdp, 'terminal_E', DO_TRACE && trialIdx === 0, async () => {
      const t0 = await page.evaluate(() => window.__S7_DIAG__.mark('terminal_E'));
      await tapKey(page, 'KeyE');
      const onUseMs = await page.evaluate(() => window.__SEKTOR7__.getState().lastOnUseMs);
      await sleep(2400);
      const tEnd = await page.evaluate(() => performance.now());
      const st = await page.evaluate(() => window.__SEKTOR7__.getState());
      const winImmediate = await page.evaluate((a, b) => window.__S7_DIAG__.windowStats(a, b), t0, t0 + 800);
      const winAfter3s = await page.evaluate((a, b) => window.__S7_DIAG__.windowStats(a, b), t0, tEnd);
      return {
        onUseMs,
        terminalUsed: st.terminalUsed,
        immediate800ms: winImmediate,
        after3s: winAfter3s,
      };
    });

    console.error(`[trial ${trialIdx + 1}] terminal_E done (used=${termRes.terminalUsed}), walking to generator & shotgun...`);
    // Wait until maintenanceDoor opens before walking through
    for (let w = 0; w < 20; w++) {
      const open = await page.evaluate(() => window.__SEKTOR7__.getState().maintenanceDoorOpen);
      if (open > 0.75) break;
      await sleep(150);
    }

    // 2) Walk through Maintenance -> Fuse -> Generator -> Security Door -> Warehouse -> Shotgun
    await walkTo(page, 4.2, 1.0, 8000);
    await walkTo(page, 12.2, 1.0, 9000);
    await walkTo(page, 11.8, -7.8, 9000);
    await tapKey(page, 'KeyE');
    await sleep(250);
    await walkTo(page, 13.0, -10.2, 6000);
    await walkTo(page, 13.0, -12.8, 7000, false);
    await tapKey(page, 'KeyE');
    await sleep(500);

    // Return to security door -> warehouse (triggers warehouse_entry checkpoint!)
    await walkTo(page, 13.0, -10.0, 7000);
    await walkTo(page, 12.6, 1.0, 10000);
    await walkTo(page, 3.6, 1.0, 10000);
    await walkTo(page, 3.5, -2.5, 6000);
    await walkTo(page, 3.5, -6.8, 8000);
    await sleep(350);

    // Walk to Shotgun Locker (3.4, -14.2)
    await walkTo(page, 3.1, -14.2, 9000);
    await sleep(250);

    console.error(`[trial ${trialIdx + 1}] at shotgun locker, picking up...`);
    const sgRes = await captureTracedAction(page, cdp, 'shotgun_pickup_E', DO_TRACE && trialIdx === 0, async () => {
      const pre = await page.evaluate(() => ({
        shotgunGlbLoaded: window.__SEKTOR7__.getState().shotgunGlbLoaded,
        shotgunGlbActive: window.__SEKTOR7__.getState().shotgunGlbActive,
        activeWeapon: window.__SEKTOR7__.getState().activeWeapon,
      }));
      const t0 = await page.evaluate(() => window.__S7_DIAG__.mark('shotgun_pickup_E'));
      await tapKey(page, 'KeyE');
      const onUseMs = await page.evaluate(() => window.__SEKTOR7__.getState().lastOnUseMs);
      await sleep(1600);
      const tEnd = await page.evaluate(() => performance.now());
      const post = await page.evaluate(() => ({
        shotgunGlbLoaded: window.__SEKTOR7__.getState().shotgunGlbLoaded,
        shotgunGlbActive: window.__SEKTOR7__.getState().shotgunGlbActive,
        activeWeapon: window.__SEKTOR7__.getState().activeWeapon,
        unlocked: window.__SEKTOR7__.getState().unlockedWeapons,
      }));
      const win = await page.evaluate((a, b) => window.__S7_DIAG__.windowStats(a, b), t0, tEnd);
      return { pre, post, onUseMs, pickupWindow: win };
    });

    // First shot with shotgun
    const tShot = await page.evaluate(() => performance.now());
    await page.evaluate(() => window.__SEKTOR7__.fire());
    await sleep(900);
    const shotWin = await page.evaluate((a, b) => window.__S7_DIAG__.windowStats(a, b), tShot, tShot + 850);

    // First reload with shotgun
    const tRel = await page.evaluate(() => performance.now());
    await tapKey(page, 'KeyR');
    await sleep(900);
    const reloadWin = await page.evaluate((a, b) => window.__S7_DIAG__.windowStats(a, b), tRel, tRel + 850);

    // Subsequent weapon switch (Pistol -> Shotgun)
    await tapKey(page, 'Digit1');
    await sleep(500);
    const tSw = await page.evaluate(() => performance.now());
    await tapKey(page, 'Digit2');
    await sleep(700);
    const switch2Win = await page.evaluate((a, b) => window.__S7_DIAG__.windowStats(a, b), tSw, tSw + 650);

    // Post-checkpoint load -> select shotgun
    const tCp = await page.evaluate(() => performance.now());
    const cpOk = await page.evaluate(() => window.__SEKTOR7__.continueCheckpoint());
    await sleep(800);
    const cpWin = await page.evaluate((a, b) => window.__S7_DIAG__.windowStats(a, b), tCp, tCp + 750);

    // Data Center Modal Terminal check (on trial 1): verify terminal UI is responsive while world pauses, and reading time is not a freeze
    let modalTerminal = null;
    if (trialIdx === 0) {
      await page.evaluate(() => window.__SEKTOR7__.teleport(-21.3, -28.6, Math.PI / 2));
      await sleep(250);
      const tOpen = await page.evaluate(() => performance.now());
      await tapKey(page, 'KeyE');
      await sleep(250);
      const openedMode = await page.evaluate(() => window.__SEKTOR7__.getState().mode);
      // Spend 1.2s reading / interacting with modal terminal, then close via button
      await sleep(1200);
      const closedOk = await page.evaluate(() => {
        const btn = document.querySelector('#btn-term-close');
        if (btn) { btn.click(); return true; }
        return false;
      });
      await sleep(250);
      const resumedMode = await page.evaluate(() => window.__SEKTOR7__.getState().mode);
      const modalWin = await page.evaluate((a, b) => window.__S7_DIAG__.windowStats(a, b), tOpen, tOpen + 1800);
      modalTerminal = { openedMode, closedOk, resumedMode, maxRafMs: modalWin.maxRafMs, maxRenderCpuMs: modalWin.maxRenderCpuMs };
    }

    return {
      trial: trialIdx + 1,
      readyMs,
      loadTimings: init.st.loadTimings,
      env: {
        renderer: init.st.rendererName,
        chrome: (init.ua.match(/Chrome\/[\d.]+/) || ['unknown'])[0],
        profile: init.st.graphicsProfile,
        dpr: init.dpr,
        renderResolution: init.st.renderResolution,
      },
      terminal_E: termRes,
      shotgun_pickup_E: sgRes,
      shotgun_first_shot: shotWin,
      shotgun_first_reload: reloadWin,
      shotgun_switch_2nd: switch2Win,
      checkpoint_continue: { ok: cpOk, win: cpWin },
      modal_terminal: modalTerminal,
      errors,
    };
  } finally {
    await browser.close();
  }
}

async function runRestartMemoryAudit(cycles) {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: false,
    defaultViewport: null,
    args: [`--window-size=${W},${H}`],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
    const cdp = await page.createCDPSession();
    await cdp.send('Performance.enable');
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.bringToFront();
    await waitForReady(page, 60000);
    await page.evaluate(() => window.__SEKTOR7__.setGraphicsProfile('medium'));

    const clickBtn = async (substr) => {
      await page.evaluate((s) => {
        const btn = Array.from(document.querySelectorAll('button')).find(
          (b) => (b.textContent || '').toLowerCase().includes(s) && b.offsetParent !== null,
        );
        if (btn) btn.click();
      }, substr);
    };

    const sample = async (label) => {
      const m = await cdp.send('Performance.getMetrics');
      const heap = m.metrics.find((x) => x.name === 'JSHeapUsedSize')?.value ?? 0;
      const st = await page.evaluate(() => window.__SEKTOR7__.getState());
      return {
        cycle: label,
        textures: st.memory.textures,
        geometries: st.memory.geometries,
        programs: st.memory.programs,
        jsHeapMB: Number((heap / (1024 * 1024)).toFixed(2)),
        drawCalls: st.drawCalls,
        shotgunGlbActive: st.shotgunGlbActive,
        infectedCount: st.infected.length,
        fluentIconsLoaded: st.fluentIconsLoaded,
      };
    };

    // 2 warmup cycles + N measured cycles (with shotgun equipped every cycle to verify boneTexture disposal!)
    console.error(`[restarts] running 2 warmup + ${cycles} measured cycles...`);
    const total = cycles + 2;
    const rows = [];
    for (let i = 1; i <= total; i++) {
      await clickBtn('yeni oyun');
      await sleep(500);
      // Equip shotgun and step forward so GLB boneTextures + elapsed > 0 are active on every cycle
      await page.evaluate(() => window.__SEKTOR7__.selectWeapon(1));
      await page.keyboard.down('KeyW');
      await sleep(200);
      await page.keyboard.up('KeyW');
      await sleep(250);
      if (i > 2) {
        rows.push(await sample(i - 2));
      }
      // Esc -> Ana Menü
      await tapKey(page, 'Escape');
      await sleep(200);
      await clickBtn('ana menü');
      await sleep(350);
    }

    // Functional check on final cycle: start game, select shotgun, verify GLB, infected, terminal
    await clickBtn('yeni oyun');
    await sleep(500);
    await page.evaluate(() => window.__SEKTOR7__.selectWeapon(1));
    await sleep(300);
    const finalCheck = await page.evaluate(() => {
      const st = window.__SEKTOR7__.getState();
      return {
        mode: st.mode,
        activeWeapon: st.activeWeapon,
        shotgunGlbActive: st.shotgunGlbActive,
        infectedCount: st.infected.length,
        glbLoaded: st.glbLoaded,
        fluentIconsLoaded: st.fluentIconsLoaded,
      };
    });

    return {
      warmupCycles: 2,
      measuredCycles: cycles,
      first: rows[0],
      fifth: rows[Math.min(4, rows.length - 1)],
      last: rows[rows.length - 1],
      delta1to10: {
        textures: rows[rows.length - 1].textures - rows[0].textures,
        geometries: rows[rows.length - 1].geometries - rows[0].geometries,
        programs: rows[rows.length - 1].programs - rows[0].programs,
        jsHeapMB: Number((rows[rows.length - 1].jsHeapMB - rows[0].jsHeapMB).toFixed(2)),
      },
      delta6to10: rows.length >= 10 ? {
        textures: rows[9].textures - rows[5].textures,
        geometries: rows[9].geometries - rows[5].geometries,
        programs: rows[9].programs - rows[5].programs,
      } : null,
      rows,
      finalCheck,
      errors,
    };
  } finally {
    await browser.close();
  }
}

const out = {
  url: BASE,
  timestamp: new Date().toISOString(),
  trials: [],
  restarts: null,
};

if (!SKIP_TRIALS) {
  for (let i = 0; i < TRIALS; i++) {
    out.trials.push(await runSingleTrial(i));
  }
}
if (!SKIP_RESTARTS) {
  out.restarts = await runRestartMemoryAudit(RESTARTS);
}

if (OUT_JSON) writeFileSync(OUT_JSON, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
