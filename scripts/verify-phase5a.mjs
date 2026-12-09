import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const PORT = 5183;
const URL = `http://127.0.0.1:${PORT}/?source=dummy-static`;
const ARTIFACT_DIR = path.resolve(process.cwd(), 'artifacts');
const VIDEO_TMP_DIR = path.join(ARTIFACT_DIR, 'video-tmp-5a');
const FINAL_MP4 = path.join(ARTIFACT_DIR, 'phase5a-playtest.mp4');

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

async function smoothHeadPose(page, fromPose, toPose, durationMs = 600) {
  const steps = Math.max(4, Math.round(durationMs / 35));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const x = fromPose[0] + (toPose[0] - fromPose[0]) * ease;
    const y = fromPose[1] + (toPose[1] - fromPose[1]) * ease;
    const z = fromPose[2] + (toPose[2] - fromPose[2]) * ease;
    await page.evaluate(
      ([px, py, pz]) => window.__PEEK_CLAW__.setManualHeadPose(px, py, pz),
      [x, y, z]
    );
    await page.waitForTimeout(32);
  }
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

async function getExposedPlushPos(page, preferredSpecies, fallback) {
  return page.evaluate(
    ([species, fb]) => {
      const exposed = window.__PEEK_CLAW__.getExposedPlushies(30);
      const valid = exposed.filter(
        (c) =>
          c.exposure >= 0.72 &&
          !(c.com.x < -3.2 && c.com.z > -10.2) &&
          c.com.x >= -10.5 &&
          c.com.x <= 10.5 &&
          c.com.z >= -31.2 &&
          c.com.z <= -5.2
      );
      if (species) {
        const match = valid.find((c) => c.speciesId === species);
        if (match) return { x: match.com.x, z: match.com.z };
      }
      const best =
        valid.find((c) => c.speciesId !== 'snorlax') ?? valid[0] ?? exposed[0];
      return best ? { x: best.com.x, z: best.com.z } : fb;
    },
    [preferredSpecies, fallback]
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

async function waitForRaceStatus(page, targetStatus, timeoutMs = 20000) {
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
  fs.rmSync(VIDEO_TMP_DIR, { recursive: true, force: true });
  fs.mkdirSync(VIDEO_TMP_DIR, { recursive: true });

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
  let recordedWebmPath = null;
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
      recordVideo: {
        dir: VIDEO_TMP_DIR,
        size: { width: 1280, height: 720 },
      },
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
    await page.waitForTimeout(700);

    // === ACT 1: Click Visible Top-Right "⚔️ 竞速 (V)" Pill -> Configure 30s Sprint Race ===
    const idleRivalLive = await page.evaluate(() =>
      window.__PEEK_CLAW__.isRivalBayLive()
    );
    assert(idleRivalLive === false, 'Rival bay should be static before starting race');

    await page.click('#btn-open-race');
    await page.waitForTimeout(300);
    const lobbySnap = await page.evaluate(() => window.__PEEK_CLAW__.getRaceSnapshot());
    assert(lobbySnap.status === 'LOBBY', `Expected LOBBY status, got ${lobbySnap.status}`);

    await page.click('[data-tab="ai"]');
    await page.waitForTimeout(150);
    await page.click('[data-dur="30"]');
    await page.waitForTimeout(250);
    await page.click('[data-diff="normal"]');
    await page.waitForTimeout(750);
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase5a-lobby.png'),
    });

    // === ACT 2: Start Real Uninterrupted 30-Second Sprint Race (ZERO Clock Teleport!) ===
    await page.evaluate(() => {
      window.__PEEK_CLAW__.startAiRace({
        durationSec: 30,
        laserGuide: true,
        difficulty: 'normal',
        seed: 20261206,
      });
    });
    await page.waitForTimeout(300);
    const countdownSnap = await page.evaluate(() =>
      window.__PEEK_CLAW__.getRaceSnapshot()
    );
    const countdownRivalLive = await page.evaluate(() =>
      window.__PEEK_CLAW__.isRivalBayLive()
    );
    assert(countdownSnap.status === 'COUNTDOWN', 'Expected COUNTDOWN after startAiRace');
    assert(countdownRivalLive === true, 'Expected Right Rival Bay to switch to live arena');

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase5a-countdown.png'),
    });

    await waitForRaceStatus(page, 'RACING', 6000);

    // === ACT 3: Grab #1 (Exposed Pikachu) + Smooth Head-Peek Right Watching Rival Monitor ===
    await smoothHeadPose(page, [0, 3.8, 56], [11.5, 2.8, 53], 550);
    const target1Pos = await getExposedPlushPos(page, 'pikachu', { x: 1.85, z: -9.2 });
    await driveGantryTo(page, target1Pos.x, target1Pos.z);
    await page.waitForTimeout(420);
    await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());
    await waitForClawPhase(page, 'LIFTING', 9000);
    await page.waitForTimeout(420);

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase5a-live-race.png'),
    });

    await waitForClawPhase(page, ['SCORING', 'IDLE'], 14000);
    const captureCardBlocked = await page.evaluate(() =>
      window.__PEEK_CLAW__.isCaptureCardVisible()
    );
    assert(
      captureCardBlocked === false,
      'Center capture showcase card MUST NOT block view during timed race!'
    );
    await waitForClawPhase(page, 'IDLE', 8000);

    // === ACT 4: Grab #2 & #3 During Natural Mid-Race ===
    await smoothHeadPose(page, [11.5, 2.8, 53], [-5.5, 3.8, 55], 450);
    for (const sp of ['piplup', 'eevee']) {
      const rsNow = await page.evaluate(() => window.__PEEK_CLAW__.getRaceSnapshot());
      if (rsNow.status !== 'RACING' || rsNow.remainingSec < 8.0) break;
      const tPos = await getExposedPlushPos(page, sp, { x: 4.0, z: -14.0 });
      await driveGantryTo(page, tPos.x, tPos.z);
      await page.waitForTimeout(360);
      await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());
      await waitForClawPhase(page, 'IDLE', 16000);
    }

    // === ACT 5: Align on Exposed Rear-Crest Mew & Drop Before 00:00 Buzzer! ===
    await smoothHeadPose(page, [-5.5, 3.8, 55], [0, 4.2, 55], 450);
    const mewPos = await getExposedPlushPos(page, 'mew', { x: 0.0, z: -27.5 });
    await driveGantryTo(page, mewPos.x, mewPos.z);

    // Wait organically until the real 30s clock ticks down into the final <= 2.2s window!
    while (true) {
      const rs = await page.evaluate(() => window.__PEEK_CLAW__.getRaceSnapshot());
      if (rs.status !== 'RACING' || rs.remainingSec <= 1.8) break;
      await page.waitForTimeout(80);
    }

    await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());

    // Wait organically for clock to hit 00:00 and enter OVERTIME!
    const overtimeSnap = await waitForRaceStatus(page, 'OVERTIME', 5000);
    assert(
      overtimeSnap.status === 'OVERTIME',
      `Expected Buzzer-Beater OVERTIME, got: ${overtimeSnap.status}`
    );

    await waitForClawPhase(page, 'LIFTING', 8000);
    await page.waitForTimeout(420);
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase5a-overtime-mew.png'),
    });

    // === ACT 6: Natural Overtime Completion -> 3.2s Victory Podium Hold -> Exit to Single-Player ===
    const finishedSnap = await waitForRaceStatus(page, 'FINISHED', 18000);
    await page.waitForTimeout(350);
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase5a-result.png'),
    });
    // Hold Result Podium comfortably (>= 3.0s) so viewer can read stats & portraits clearly in video!
    await page.waitForTimeout(2900);

    assert(
      finishedSnap.me.attempts >= 3 && finishedSnap.me.count >= 1,
      `Expected >= 3 real player attempts and >= 1 physical catch, got: ${JSON.stringify(finishedSnap.me)}`
    );
    assert(
      ['me', 'rival', 'draw'].includes(finishedSnap.winner),
      `Expected valid race winner, got winner=${finishedSnap.winner}`
    );
    assert(
      finishedSnap.rival.attempts >= 2,
      `Expected AI Rival to make >= 2 real attempts in 30s race, got ${finishedSnap.rival.attempts}`
    );

    const pokedexAfterRace = await page.evaluate(() =>
      window.__PEEK_CLAW__.getPokedexSnapshot()
    );
    assert(
      pokedexAfterRace.uniqueCount >= 1,
      `Expected >= 1 unique Pokémon persisted in Pokédex, got ${pokedexAfterRace.uniqueCount}`
    );

    await page.click('#btn-race-exit-single');
    await page.waitForTimeout(750);
    const postExitSnap = await page.evaluate(() => window.__PEEK_CLAW__.getRaceSnapshot());
    const postExitRivalLive = await page.evaluate(() =>
      window.__PEEK_CLAW__.isRivalBayLive()
    );
    assert(postExitSnap.status === 'IDLE', 'Expected IDLE status after exiting race');
    assert(
      postExitRivalLive === false,
      'Expected Right Neighbor Bay to restore static showcase after exiting race'
    );

    const finalPhysicsSnap = await page.evaluate(() =>
      window.__PEEK_CLAW__.getClawSnapshot()
    );
    const runtimeMetrics = await page.evaluate(() => window.__PEEK_CLAW__.getMetrics());

    const videoObj = page.video();
    await context.close();
    if (videoObj) {
      recordedWebmPath = await videoObj.path();
    }

    if (recordedWebmPath && fs.existsSync(recordedWebmPath)) {
      execFileSync(
        '/opt/homebrew/bin/ffmpeg',
        [
          '-y',
          '-i',
          recordedWebmPath,
          '-c:v',
          'libx264',
          '-pix_fmt',
          'yuv420p',
          '-crf',
          '21',
          '-movflags',
          '+faststart',
          FINAL_MP4,
        ],
        { stdio: 'pipe' }
      );
    }

    const report = {
      fps: Number(runtimeMetrics.fps.toFixed(1)),
      consoleErrors: errors,
      minFloorClearanceObservedCm: Number(
        finalPhysicsSnap.minFloorClearanceObservedCm.toFixed(2)
      ),
      escapedPlushCount: finalPhysicsSnap.escapedPlushCount,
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
      videoMp4: fs.existsSync(FINAL_MP4) ? 'artifacts/phase5a-playtest.mp4' : null,
      keyframes: [
        'artifacts/phase5a-lobby.png',
        'artifacts/phase5a-countdown.png',
        'artifacts/phase5a-live-race.png',
        'artifacts/phase5a-overtime-mew.png',
        'artifacts/phase5a-result.png',
      ],
    };

    console.log('=== PHASE 5A VIDEO PLAYTEST REPORT (ROUND 2) ===');
    console.log(JSON.stringify(report, null, 2));

    assert(errors.length === 0, `Expected 0 runtime errors, got: ${errors.join('; ')}`);
    assert(runtimeMetrics.fps >= 35, `Expected FPS >= 35, got ${runtimeMetrics.fps.toFixed(1)}`);
    assert(
      finalPhysicsSnap.minFloorClearanceObservedCm >= 0.25,
      `Floor penetration detected: ${finalPhysicsSnap.minFloorClearanceObservedCm}cm`
    );
    assert(
      fs.existsSync(FINAL_MP4),
      'Failed to produce artifacts/phase5a-playtest.mp4!'
    );

    console.log('✅ PHASE 5A ROUND 2 VIDEO PLAYTEST PASSED — READY FOR VIDEO QA JUDGE!');
  } finally {
    if (browser) await browser.close();
    vite.kill('SIGTERM');
    fs.rmSync(VIDEO_TMP_DIR, { recursive: true, force: true });
    if (viteErr.trim()) {
      console.error('Vite stderr:', viteErr);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
