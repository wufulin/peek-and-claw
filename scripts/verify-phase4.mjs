import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { ensureSoloCredit } from './lib/e2e-utils.mjs';

const PORT = 5182;
const URL = `http://127.0.0.1:${PORT}/?source=dummy-static`;
const ARTIFACT_DIR = path.resolve(process.cwd(), 'artifacts');

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/Chromium',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for Vite server at ${url}`);
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function driveGantryTo(page, targetX, targetZ, timeoutMs = 6000) {
  await ensureSoloCredit(page);
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const done = await page.evaluate(
      ([tx, tz]) => {
        const snap = window.__PEEK_CLAW__.getClawSnapshot();
        if (!snap || snap.phase !== 'IDLE') return false;
        const dx = tx - snap.clawX;
        const dz = tz - snap.clawZ;
        if (Math.hypot(dx, dz) < 0.25) {
          window.__PEEK_CLAW__.setGantryInput(0, 0);
          window.__PEEK_CLAW__.setClawPosition(tx, tz);
          return true;
        }
        const ix = Math.abs(dx) > 0.15 ? Math.sign(dx) : 0;
        const iz = Math.abs(dz) > 0.15 ? Math.sign(dz) : 0;
        window.__PEEK_CLAW__.setGantryInput(ix, iz);
        return false;
      },
      [targetX, targetZ]
    );
    if (done) return;
    await page.waitForTimeout(35);
  }
  await page.evaluate(
    ([tx, tz]) => {
      window.__PEEK_CLAW__.setGantryInput(0, 0);
      window.__PEEK_CLAW__.setClawPosition(tx, tz);
    },
    [targetX, targetZ]
  );
}

async function waitForPhase(page, targetPhases, timeoutMs = 14000) {
  const set = new Set(Array.isArray(targetPhases) ? targetPhases : [targetPhases]);
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const snap = await page.evaluate(() => window.__PEEK_CLAW__.getClawSnapshot());
    if (snap && set.has(snap.phase)) return snap;
    await page.waitForTimeout(40);
  }
  const last = await page.evaluate(() => window.__PEEK_CLAW__.getClawSnapshot());
  throw new Error(
    `Timed out waiting for phase [${[...set].join(', ')}], stuck in ${last?.phase}`
  );
}

async function main() {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });

  const vite = spawn(
    'pnpm',
    ['exec', 'vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
    { stdio: ['ignore', 'pipe', 'pipe'], env: process.env }
  );

  let viteErr = '';
  vite.stderr.on('data', (chunk) => {
    viteErr += chunk.toString();
  });

  let browser;
  try {
    await waitForServer(`http://127.0.0.1:${PORT}/`);

    browser = await chromium.launch({
      headless: true,
      executablePath: findChromeExecutable(),
      args: [
        '--use-gl=angle',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--autoplay-policy=no-user-gesture-required',
        '--no-sandbox',
      ],
    });

    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    const errors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('pageerror', (err) => {
      errors.push(`pageerror: ${err.message}`);
    });

    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.waitForFunction(
      () => Boolean(window.__PEEK_CLAW__ && window.__PEEK_CLAW__.isPhysicsReady()),
      null,
      { timeout: 15000 }
    );

    await page.evaluate(() => {
      window.__PEEK_CLAW__.setTheme('pokemon');
      window.__PEEK_CLAW__.setPipVisible(false);
      window.__PEEK_CLAW__.setManualHeadPose(0, 4.5, 56);
    });
    await page.waitForTimeout(350);

    // === 0. COLLAPSIBLE TOP & BOTTOM HUD BARS ===
    const defaultHudState = await page.evaluate(() => window.__PEEK_CLAW__.getHudState());
    assert(
      defaultHudState.topCollapsed === true && defaultHudState.bottomCollapsed === true,
      `Expected both HUD bars collapsed by default, got: ${JSON.stringify(defaultHudState)}`
    );
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase4-hud-collapsed.png'),
    });

    // Click top & bottom expand pills to verify interactive expansion
    await page.click('#btn-toggle-top-hud');
    await page.click('#btn-toggle-bottom-hud');
    await page.waitForTimeout(220);
    const expandedHudState = await page.evaluate(() => window.__PEEK_CLAW__.getHudState());
    assert(
      expandedHudState.topCollapsed === false && expandedHudState.bottomCollapsed === false,
      `Expected both HUD bars expanded after clicking fold toggles, got: ${JSON.stringify(expandedHudState)}`
    );
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase4-hud-expanded.png'),
    });

    // Press shortcut U to fold both back cleanly
    await page.keyboard.press('KeyU');
    await page.waitForTimeout(150);
    const refoldedHudState = await page.evaluate(() => window.__PEEK_CLAW__.getHudState());
    assert(
      refoldedHudState.topCollapsed === true && refoldedHudState.bottomCollapsed === true,
      `Expected shortcut U to fold both HUD bars, got: ${JSON.stringify(refoldedHudState)}`
    );

    // === 1. BLIND VINYL BGM SELECTOR & AUDIO ENGINE ===
    await page.evaluate(() => window.__PEEK_CLAW__.openVinylPlayer());
    await page.waitForTimeout(300);

    const blindAudio = await page.evaluate(() => window.__PEEK_CLAW__.getAudioSettings());
    const blindCardTitles = await page.$$eval('#vinyl-track-list .vinyl-meta strong', (els) =>
      els.map((e) => e.textContent?.trim() ?? '')
    );
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase4-vinyl-blind.png'),
    });

    assert(blindAudio.stylesRevealed === false, 'Vinyl selector should start in blind mode');
    assert(
      blindCardTitles.length === 3 &&
        blindCardTitles[0].includes('A') &&
        blindCardTitles[1].includes('B') &&
        blindCardTitles[2].includes('C'),
      `Expected blind vinyl labels A/B/C, got: ${JSON.stringify(blindCardTitles)}`
    );

    // Cycle all 3 tracks and reveal styles
    await page.evaluate(() => {
      window.__PEEK_CLAW__.selectBgmTrack('hisui-toybox');
      window.__PEEK_CLAW__.selectBgmTrack('ufo-kawaii');
      window.__PEEK_CLAW__.setStylesRevealed(true);
    });
    await page.waitForTimeout(250);

    const revealedAudio = await page.evaluate(() => window.__PEEK_CLAW__.getAudioSettings());
    const revealedCardTitles = await page.$$eval('#vinyl-track-list .vinyl-meta strong', (els) =>
      els.map((e) => e.textContent?.trim() ?? '')
    );
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase4-vinyl-revealed.png'),
    });

    assert(revealedAudio.trackId === 'ufo-kawaii', 'Expected active track ufo-kawaii');
    assert(revealedAudio.stylesRevealed === true, 'Expected stylesRevealed === true');
    assert(
      revealedCardTitles.length === 3 &&
        !revealedCardTitles.some((t) => t.includes('候选黑胶')),
      `Expected revealed track titles, got: ${JSON.stringify(revealedCardTitles)}`
    );

    // Mute toggle round-trip
    await page.evaluate(() => window.__PEEK_CLAW__.toggleMute());
    const mutedState = await page.evaluate(() => window.__PEEK_CLAW__.getAudioSettings().muted);
    assert(mutedState === true, 'Expected muted === true after toggleMute()');
    await page.evaluate(() => window.__PEEK_CLAW__.toggleMute());
    const unmutedState = await page.evaluate(() => window.__PEEK_CLAW__.getAudioSettings().muted);
    assert(unmutedState === false, 'Expected muted === false after second toggleMute()');

    await page.evaluate(() => window.__PEEK_CLAW__.closeVinylPlayer());
    await page.waitForTimeout(200);

    // === 2. LIVE EXPOSED PLUSH CAPTURE + HOLOGRAPHIC SHOWCASE CARD & 3D PORTRAIT ===
    const triedForCard = [];
    for (let attempt = 0; attempt < 5; attempt++) {
      const targetPlush = await page.evaluate((tried) => {
        const triedSet = new Set(tried);
        const exposed = window.__PEEK_CLAW__.getExposedPlushies(30);
        const reachable = exposed.filter(
          (p) =>
            !(p.com.x < -2.6 && p.com.z > -11.2) &&
            p.com.x >= -8.0 &&
            p.com.x <= 8.0 &&
            p.com.z >= -29.5 &&
            p.com.z <= -7.0 &&
            p.speciesId !== 'snorlax' &&
            p.speciesId !== 'gengar'
        );
        const fresh = reachable.filter((p) => !triedSet.has(p.instanceId));
        return fresh[0] ?? reachable[0] ?? exposed[0];
      }, triedForCard);
      if (!targetPlush) break;
      triedForCard.push(targetPlush.instanceId);
      await driveGantryTo(page, targetPlush.com.x, targetPlush.com.z);
      await page.waitForTimeout(460);
      await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());
      await waitForPhase(page, ['SCORING', 'IDLE'], 16000);
      await page.waitForTimeout(300);
      const cardShown = await page.evaluate(() =>
        window.__PEEK_CLAW__.isCaptureCardVisible()
      );
      if (cardShown) break;
      await waitForPhase(page, 'IDLE', 8000);
    }
    await page.waitForFunction(
      () => window.__PEEK_CLAW__.isCaptureCardVisible(),
      null,
      { timeout: 6000 }
    );
    await page.waitForTimeout(350);

    const captureCardCheck = await page.evaluate(() => {
      const img = document.querySelector('#capture-card .capture-portrait-img');
      const name = document.querySelector('#capture-card .capture-name-row h2')?.textContent?.trim() ?? '';
      const newBadge = document.querySelector('#capture-card .new-badge');
      return {
        visible: window.__PEEK_CLAW__.isCaptureCardVisible(),
        naturalWidth: img instanceof HTMLImageElement ? img.naturalWidth : 0,
        naturalHeight: img instanceof HTMLImageElement ? img.naturalHeight : 0,
        name,
        newBadgeVisible: Boolean(newBadge),
      };
    });
    const postCapturePokedex = await page.evaluate(() =>
      window.__PEEK_CLAW__.getPokedexSnapshot()
    );
    const caughtId = Object.keys(postCapturePokedex.entries)[0];
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase4-capture-card.png'),
    });

    assert(captureCardCheck.visible, 'Capture card should be visible after capture');
    assert(
      captureCardCheck.naturalWidth >= 128 && captureCardCheck.naturalHeight >= 128,
      `Capture card 3D portrait failed to render: ${JSON.stringify(captureCardCheck)}`
    );
    assert(
      captureCardCheck.name.length > 0,
      `Expected Pokémon name on capture card, got: ${captureCardCheck.name}`
    );
    assert(captureCardCheck.newBadgeVisible, 'Expected NEW! badge on first catch');
    assert(
      postCapturePokedex.uniqueCount >= 1 &&
        Boolean(caughtId) &&
        postCapturePokedex.entries[caughtId]?.count >= 1,
      `Unexpected Pokédex after catch: ${JSON.stringify(postCapturePokedex)}`
    );

    // === 3. FULL PAGE RELOAD PERSISTENCE (localStorage) + POKÉDEX MODAL ===
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForFunction(
      () => Boolean(window.__PEEK_CLAW__ && window.__PEEK_CLAW__.isPhysicsReady()),
      null,
      { timeout: 15000 }
    );
    await page.evaluate(() => {
      window.__PEEK_CLAW__.setTheme('pokemon');
      window.__PEEK_CLAW__.setPipVisible(false);
      window.__PEEK_CLAW__.setManualHeadPose(0, 4.5, 56);
    });
    await page.waitForTimeout(350);

    const persistedPokedex = await page.evaluate(() =>
      window.__PEEK_CLAW__.getPokedexSnapshot()
    );
    const persistedAudio = await page.evaluate(() =>
      window.__PEEK_CLAW__.getAudioSettings()
    );
    assert(
      persistedPokedex.uniqueCount === postCapturePokedex.uniqueCount &&
        Boolean(caughtId) &&
        persistedPokedex.entries[caughtId]?.count ===
          postCapturePokedex.entries[caughtId]?.count,
      `Pokédex did not persist across reload: ${JSON.stringify(persistedPokedex)}`
    );
    assert(
      persistedAudio.trackId === 'ufo-kawaii' && persistedAudio.stylesRevealed === true,
      `Audio settings did not persist across reload: ${JSON.stringify(persistedAudio)}`
    );

    // Open Pokédex modal and inspect 1 unlocked + 8 locked silhouettes
    await page.evaluate(() => window.__PEEK_CLAW__.openPokedex());
    await page.waitForTimeout(300);

    const pokedexDom = await page.evaluate(() => {
      const unlocked = document.querySelectorAll('#pokedex-grid .dex-tile.unlocked').length;
      const locked = document.querySelectorAll('#pokedex-grid .dex-tile.locked').length;
      const imgs = [...document.querySelectorAll('#pokedex-grid .dex-tile-img')];
      const loadedImgs = imgs.filter(
        (el) => el instanceof HTMLImageElement && el.naturalWidth >= 128
      ).length;
      const distinctSrcs = new Set(
        imgs
          .filter((el) => el instanceof HTMLImageElement)
          .map((el) => el.src)
      ).size;
      return { unlocked, locked, total: unlocked + locked, loadedImgs, distinctSrcs };
    });

    // Click unlocked Pikachu card to test voice/fanfare replay
    await page.click('#pokedex-grid .dex-tile.unlocked');
    await page.waitForTimeout(250);

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase4-pokedex.png'),
    });

    assert(
      pokedexDom.unlocked === persistedPokedex.uniqueCount &&
        pokedexDom.locked === 9 - persistedPokedex.uniqueCount &&
        pokedexDom.loadedImgs === 9 &&
        pokedexDom.distinctSrcs === 9,
      `Unexpected Pokédex DOM state: ${JSON.stringify(pokedexDom)}`
    );

    // Verify clearPokedex() cleanly resets storage
    await page.evaluate(() => window.__PEEK_CLAW__.clearPokedex());
    const clearedSnap = await page.evaluate(() => window.__PEEK_CLAW__.getPokedexSnapshot());
    assert(clearedSnap.uniqueCount === 0, 'clearPokedex() should reset uniqueCount to 0');

    const runtimeMetrics = await page.evaluate(() => window.__PEEK_CLAW__.getMetrics());

    const report = {
      fps: Number(runtimeMetrics.fps.toFixed(1)),
      consoleErrors: errors,
      blindCardTitles,
      revealedCardTitles,
      captureCardCheck,
      persistedUniqueCount: persistedPokedex.uniqueCount,
      persistedTrackId: persistedAudio.trackId,
      pokedexDom,
      screenshots: [
        'artifacts/phase4-vinyl-blind.png',
        'artifacts/phase4-vinyl-revealed.png',
        'artifacts/phase4-capture-card.png',
        'artifacts/phase4-pokedex.png',
      ],
    };

    console.log('=== PHASE 4 AUDIO & POKÉDEX E2E REPORT ===');
    console.log(JSON.stringify(report, null, 2));

    assert(errors.length === 0, `Expected 0 runtime errors, got: ${errors.join('; ')}`);
    assert(runtimeMetrics.fps >= 35, `Expected FPS >= 35, got ${runtimeMetrics.fps.toFixed(1)}`);

    console.log('✅ PHASE 4 AUDIO, CAPTURE CARD & POKÉDEX E2E VERIFICATION PASSED!');
  } finally {
    if (browser) await browser.close();
    vite.kill('SIGTERM');
    if (viteErr.trim()) {
      console.error('Vite stderr:', viteErr);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
