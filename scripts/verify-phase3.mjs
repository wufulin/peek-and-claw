import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { ensureSoloCredit } from './lib/e2e-utils.mjs';

const PORT = 5181;
const URL = `http://127.0.0.1:${PORT}/?source=dummy-static`;
const ARTIFACT_DIR = path.resolve(process.cwd(), 'artifacts');
const VIDEO_TMP_DIR = path.join(ARTIFACT_DIR, 'video-tmp');
const FINAL_MP4 = path.join(ARTIFACT_DIR, 'phase3-playtest.mp4');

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

async function waitForPhase(page, targetPhases, timeoutMs = 15000) {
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
      window.__PEEK_CLAW__.setManualHeadPose(0, 4.5, 56);
    });
    await page.waitForTimeout(450);

    // === SCENARIO 1: Front-Left Safety Drop Near Chute ===
    await driveGantryTo(page, -4.4, -7.2);
    await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());
    await waitForPhase(page, 'GRABBING');
    await page.waitForTimeout(280);
    const emptyBottomSnap = await page.evaluate(() =>
      window.__PEEK_CLAW__.getClawSnapshot()
    );
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase3-empty-bottom.png'),
    });
    await waitForPhase(page, 'IDLE');

    // === SCENARIO 2: Head-Peek Alignment + 5 Real Physical Grabs on Top Exposed Plushies (>= 2 captures) ===
    let savedGrabShot = false;
    let savedLiftShot = false;
    let savedDropShot = false;
    let savedScoredShot = false;

    const triedIds = [];
    for (let attempt = 0; attempt < 5; attempt++) {
      const target = await page.evaluate((tried) => {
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
      }, triedIds);
      if (!target) break;
      triedIds.push(target.instanceId);

      if (attempt === 0) {
        await page.evaluate(() => window.__PEEK_CLAW__.setManualHeadPose(-10, 4.5, 56));
      }
      await driveGantryTo(page, target.com.x, target.com.z);
      if (attempt === 0) {
        await page.evaluate(() => window.__PEEK_CLAW__.setManualHeadPose(0, 5.0, 56));
      }
      await page.waitForTimeout(450);
      await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());
      await waitForPhase(page, 'GRABBING', 9000);
      await page.waitForTimeout(360);
      if (!savedGrabShot) {
        await page.screenshot({
          path: path.join(ARTIFACT_DIR, 'phase3-pikachu-grab.png'),
        });
        savedGrabShot = true;
      }

      await waitForPhase(page, ['LIFTING', 'IDLE'], 9000);
      await page.waitForTimeout(550);
      if (!savedLiftShot) {
        await page.screenshot({
          path: path.join(ARTIFACT_DIR, 'phase3-pikachu-lift.png'),
        });
        savedLiftShot = true;
      }

      const endPhase = await waitForPhase(page, ['RELEASING', 'SCORING', 'IDLE'], 16000);
      if (endPhase.phase === 'RELEASING' && !savedDropShot) {
        await page.waitForTimeout(180);
        await page.screenshot({
          path: path.join(ARTIFACT_DIR, 'phase3-pikachu-drop.png'),
        });
        savedDropShot = true;
      }
      const postPhase = await waitForPhase(page, ['SCORING', 'IDLE'], 10000);
      if (postPhase.phase === 'SCORING' && !savedScoredShot) {
        await page.waitForTimeout(250);
        await page.screenshot({
          path: path.join(ARTIFACT_DIR, 'phase3-pikachu-scored.png'),
        });
        savedScoredShot = true;
      }
      await waitForPhase(page, 'IDLE', 10000);
    }

    // === SCENARIO 3: Off-Center Unstable / Slip Test (Emergent Physical Tilt & Slip) ===
    let observedNonSolidOrSlip = false;
    let slipGrabQuality = 'none';
    for (let t = 0; t < 2; t++) {
      const slipTarget = await page.evaluate(() => {
        const exposed = window.__PEEK_CLAW__.getExposedPlushies(30);
        return (
          exposed.find(
            (p) =>
              p.speciesId !== 'mew' &&
              !(p.com.x < -2.6 && p.com.z > -11.2) &&
              p.com.x >= -7.5 &&
              p.com.x <= 7.5
          ) ?? exposed[0]
        );
      });
      if (!slipTarget) break;
      const beforeCaps = await page.evaluate(
        () => window.__PEEK_CLAW__.getClawSnapshot().totalCaptureCount
      );
      await driveGantryTo(
        page,
        Math.max(-9.5, Math.min(9.5, slipTarget.com.x + 1.35)),
        slipTarget.com.z
      );
      await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());
      await waitForPhase(page, 'LIFTING', 9000);
      slipGrabQuality = await page.evaluate(
        () => window.__PEEK_CLAW__.getClawSnapshot().lastGrabQuality
      );
      await page.waitForTimeout(420);
      if (t === 0) {
        await page.screenshot({
          path: path.join(ARTIFACT_DIR, 'phase3-eevee-slip.png'),
        });
      }
      await waitForPhase(page, 'IDLE', 15000);
      const afterCaps = await page.evaluate(
        () => window.__PEEK_CLAW__.getClawSnapshot().totalCaptureCount
      );
      if (
        slipGrabQuality === 'unstable' ||
        slipGrabQuality === 'miss' ||
        afterCaps === beforeCaps
      ) {
        observedNonSolidOrSlip = true;
        break;
      }
    }

    const finalSnap = await page.evaluate(() =>
      window.__PEEK_CLAW__.getClawSnapshot()
    );
    const runtimeMetrics = await page.evaluate(() =>
      window.__PEEK_CLAW__.getMetrics()
    );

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
          '22',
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
      emptyFloorDropClearanceCm: Number(
        emptyBottomSnap.floorClearanceCm.toFixed(2)
      ),
      minFloorClearanceObservedCm: Number(
        finalSnap.minFloorClearanceObservedCm.toFixed(2)
      ),
      slipTestGrabQuality: slipGrabQuality,
      observedNonSolidOrSlip,
      totalCaptureCount: finalSnap.totalCaptureCount,
      capturedIds: finalSnap.capturedIds,
      escapedPlushCount: finalSnap.escapedPlushCount,
      videoMp4: fs.existsSync(FINAL_MP4) ? 'artifacts/phase3-playtest.mp4' : null,
      keyframes: [
        'artifacts/phase3-empty-bottom.png',
        'artifacts/phase3-pikachu-grab.png',
        'artifacts/phase3-pikachu-lift.png',
        'artifacts/phase3-pikachu-drop.png',
        'artifacts/phase3-pikachu-scored.png',
        'artifacts/phase3-eevee-slip.png',
      ],
    };

    console.log('=== PHASE 3 PHYSICS PLAYTEST REPORT ===');
    console.log(JSON.stringify(report, null, 2));

    assert(errors.length === 0, `Expected 0 runtime errors, got: ${errors.join('; ')}`);
    assert(
      finalSnap.minFloorClearanceObservedCm >= 0.25,
      `FLOOR PENETRATION DETECTED! minClearance=${finalSnap.minFloorClearanceObservedCm.toFixed(2)}cm`
    );
    assert(
      finalSnap.escapedPlushCount === 0,
      `PLUSH ESCAPED CABINET! count=${finalSnap.escapedPlushCount}`
    );
    assert(
      finalSnap.totalCaptureCount >= 2,
      `Expected >= 2 physical captures across 5 exposed attempts, got ${finalSnap.totalCaptureCount}`
    );
    assert(
      observedNonSolidOrSlip,
      'Expected off-center grab test to produce unstable/miss telemetry or emergent slip!'
    );
    assert(
      fs.existsSync(FINAL_MP4),
      'Failed to produce MP4 playtest recording!'
    );

    console.log('✅ PHASE 3 HARD PHYSICS INVARIANTS PASSED!');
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
