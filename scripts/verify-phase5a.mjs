import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const PORT = 5183;
const URL = `http://127.0.0.1:${PORT}/?source=dummy-static`;
const ARTIFACT_DIR = path.resolve(process.cwd(), 'artifacts');

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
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

async function waitForClawPhase(page, targetPhases, timeoutMs = 15000) {
  const set = new Set(Array.isArray(targetPhases) ? targetPhases : [targetPhases]);
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const snap = await page.evaluate(() => window.__PEEK_CLAW__.getClawSnapshot());
    if (snap && set.has(snap.phase)) return snap;
    await page.waitForTimeout(40);
  }
  const last = await page.evaluate(() => window.__PEEK_CLAW__.getClawSnapshot());
  throw new Error(
    `Timed out waiting for claw phase [${[...set].join(', ')}], stuck in ${last?.phase}`
  );
}

async function waitForRaceStatus(page, targetStatus, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const rs = await page.evaluate(() => window.__PEEK_CLAW__.getRaceSnapshot());
    if (rs.status === targetStatus) return rs;
    await page.waitForTimeout(45);
  }
  const last = await page.evaluate(() => window.__PEEK_CLAW__.getRaceSnapshot());
  throw new Error(
    `Timed out waiting for race status '${targetStatus}', stuck in '${last.status}'`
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
      viewport: { width: 1440, height: 810 },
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
      window.__PEEK_CLAW__.setManualHeadPose(0, 3.8, 56);
    });
    await page.waitForTimeout(300);

    // 1) Verify Right Neighbor Bay starts in lightweight static mode when idle
    const idleRivalLive = await page.evaluate(() =>
      window.__PEEK_CLAW__.isRivalBayLive()
    );
    assert(idleRivalLive === false, 'Rival bay should be static before starting race');

    // 2) Open Race Lobby via shortcut V & configure options
    await page.keyboard.press('KeyV');
    await page.waitForTimeout(220);
    const lobbySnap = await page.evaluate(() => window.__PEEK_CLAW__.getRaceSnapshot());
    assert(lobbySnap.status === 'LOBBY', `Expected LOBBY status, got ${lobbySnap.status}`);

    await page.click('[data-dur="60"]');
    await page.click('[data-diff="pro"]');
    await page.waitForTimeout(150);
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase5a-lobby.png'),
    });

    // 3) Start 60s Seeded AI Race -> verify 3-2-1 countdown & Live Rival Bay activation!
    await page.evaluate(() => {
      window.__PEEK_CLAW__.startAiRace({
        durationSec: 60,
        laserGuide: true,
        difficulty: 'pro',
        seed: 20261206,
      });
    });
    await page.waitForTimeout(150);
    const countdownSnap = await page.evaluate(() =>
      window.__PEEK_CLAW__.getRaceSnapshot()
    );
    const countdownRivalLive = await page.evaluate(() =>
      window.__PEEK_CLAW__.isRivalBayLive()
    );
    assert(countdownSnap.status === 'COUNTDOWN', 'Expected COUNTDOWN after startAiRace');
    assert(countdownRivalLive === true, 'Expected Right Rival Bay to switch to live arena');

    await waitForRaceStatus(page, 'RACING', 6000);

    // Lean head slightly right (+8.5cm) to peek at Right Neighbor Rival Bay while grabbing Pikachu!
    await page.evaluate(() => {
      window.__PEEK_CLAW__.setManualHeadPose(8.5, 2.6, 54);
    });

    const pikachuPos = await page.evaluate(() => {
      const p = window.__PEEK_CLAW__
        .getClawSnapshot()
        .plushStates.find((s) => s.id === 'pikachu');
      return p ? p.pos : { x: 1.85, z: -9.2 };
    });

    await driveGantryTo(page, pikachuPos.x, pikachuPos.z);
    await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());
    await waitForClawPhase(page, 'LIFTING', 8000);
    await page.waitForTimeout(420);

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase5a-live-race.png'),
    });

    // Wait for Pikachu to fall down chute and score without center blocking popup!
    await waitForClawPhase(page, ['SCORING', 'IDLE'], 14000);
    await page.waitForTimeout(200);
    const captureCardBlocked = await page.evaluate(() =>
      window.__PEEK_CLAW__.isCaptureCardVisible()
    );
    assert(
      captureCardBlocked === false,
      'Center capture showcase card MUST NOT block view during timed race!'
    );

    const midRaceSnap = await page.evaluate(() => window.__PEEK_CLAW__.getRaceSnapshot());
    assert(
      midRaceSnap.me.count >= 1 && midRaceSnap.me.rarityScore >= 100,
      `Expected player catch count >= 1 after Pikachu grab, got: ${JSON.stringify(midRaceSnap.me)}`
    );

    await waitForClawPhase(page, 'IDLE', 8000);

    // 4) Verify Buzzer-Beater Overtime Protection on Legendary Mew (0.0, -29.5)!
    await driveGantryTo(page, 0.0, -29.5);
    await page.evaluate(() => {
      window.__PEEK_CLAW__.setRaceRemainingSec(0.45);
      window.__PEEK_CLAW__.dropClaw();
    });
    await page.waitForTimeout(700);

    const overtimeSnap = await page.evaluate(() => window.__PEEK_CLAW__.getRaceSnapshot());
    assert(
      overtimeSnap.status === 'OVERTIME',
      `Expected Buzzer-Beater OVERTIME when claw dropped before 00:00, got: ${overtimeSnap.status}`
    );

    const finishedSnap = await waitForRaceStatus(page, 'FINISHED', 18000);
    await page.waitForTimeout(300);

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase5a-result.png'),
    });

    assert(
      finishedSnap.me.count >= 2 && finishedSnap.me.rarityScore >= 450,
      `Expected Buzzer-Beater Mew (+350) to count toward final score, got: ${JSON.stringify(finishedSnap.me)}`
    );
    assert(
      finishedSnap.rival.attempts >= 1,
      `Expected AI Rival to have actively attempted grabs in Right Bay, got attempts=${finishedSnap.rival.attempts}`
    );

    const pokedexAfterRace = await page.evaluate(() =>
      window.__PEEK_CLAW__.getPokedexSnapshot()
    );
    assert(
      pokedexAfterRace.uniqueCount >= 2,
      `Expected race catches to persist into local Pokédex, got uniqueCount=${pokedexAfterRace.uniqueCount}`
    );

    // 5) Exit back to single-player cleanly
    await page.click('#btn-race-exit-single');
    await page.waitForTimeout(200);
    const postExitSnap = await page.evaluate(() => window.__PEEK_CLAW__.getRaceSnapshot());
    const postExitRivalLive = await page.evaluate(() =>
      window.__PEEK_CLAW__.isRivalBayLive()
    );
    assert(postExitSnap.status === 'IDLE', 'Expected IDLE status after exiting race');
    assert(
      postExitRivalLive === false,
      'Expected Right Neighbor Bay to restore static showcase after exiting race'
    );

    const runtimeMetrics = await page.evaluate(() => window.__PEEK_CLAW__.getMetrics());

    const report = {
      fps: Number(runtimeMetrics.fps.toFixed(1)),
      consoleErrors: errors,
      meFinal: {
        count: finishedSnap.me.count,
        rarityScore: finishedSnap.me.rarityScore,
        attempts: finishedSnap.me.attempts,
        caughtIds: finishedSnap.me.caughtItems.map((i) => i.id),
      },
      rivalFinal: {
        name: finishedSnap.rival.name,
        count: finishedSnap.rival.count,
        rarityScore: finishedSnap.rival.rarityScore,
        attempts: finishedSnap.rival.attempts,
        caughtIds: finishedSnap.rival.caughtItems.map((i) => i.id),
      },
      winner: finishedSnap.winner,
      winReason: finishedSnap.winReason,
      pokedexUniqueCount: pokedexAfterRace.uniqueCount,
      screenshots: [
        'artifacts/phase5a-lobby.png',
        'artifacts/phase5a-live-race.png',
        'artifacts/phase5a-result.png',
      ],
    };

    console.log('=== PHASE 5A TIMED RACE & RIVAL BAY REPORT ===');
    console.log(JSON.stringify(report, null, 2));

    assert(errors.length === 0, `Expected 0 runtime errors, got: ${errors.join('; ')}`);
    assert(runtimeMetrics.fps >= 35, `Expected FPS >= 35, got ${runtimeMetrics.fps.toFixed(1)}`);

    console.log('✅ PHASE 5A TIMED RACE, OVERTIME & LIVE RIVAL BAY VERIFICATION PASSED!');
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
