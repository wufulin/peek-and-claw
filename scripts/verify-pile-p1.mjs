import fs from 'node:fs';
import path from 'node:path';
import {
  assert,
  driveGantryTo,
  ensureSoloCredit,
  launchHeadlessChrome,
  makeContactSheet,
  startViteServer,
  transcodeToMp4,
  waitForPhase,
  waitForServer,
} from './lib/e2e-utils.mjs';

const PORT = 5191;
const URL = `http://127.0.0.1:${PORT}/?source=dummy-static`;
const OUT_DIR = path.resolve(process.cwd(), 'artifacts/pile-p1');
const VIDEO_TMP_DIR = path.join(OUT_DIR, 'video-tmp');
const FINAL_MP4 = path.join(OUT_DIR, 'playtest.mp4');
const CONTACT_SHEET = path.join(OUT_DIR, 'contact-sheet-p1.png');

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.rmSync(VIDEO_TMP_DIR, { recursive: true, force: true });
  fs.mkdirSync(VIDEO_TMP_DIR, { recursive: true });

  const vite = startViteServer(PORT);
  let browser;
  let recordedWebmPath = null;

  try {
    await waitForServer(`http://127.0.0.1:${PORT}/`);
    browser = await launchHeadlessChrome();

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
      { timeout: 20000 }
    );

    await page.evaluate(() => {
      window.__PEEK_CLAW__.setTheme('fluffyland');
      window.__PEEK_CLAW__.setPipVisible(false);
      window.__PEEK_CLAW__.setHudCollapsed({ top: true, bottom: true });
      window.__PEEK_CLAW__.setManualHeadPose(0, 5.0, 54);
    });
    await page.waitForTimeout(800);

    // 1) Measure FPS & Render Stats (P1-B01 & P1-B03)
    const fpsSamples = [];
    for (let i = 0; i < 6; i++) {
      await page.waitForTimeout(160);
      const m = await page.evaluate(() => window.__PEEK_CLAW__.getMetrics());
      fpsSamples.push(m.fps);
    }
    const meanFps = fpsSamples.reduce((a, b) => a + b, 0) / fpsSamples.length;
    const renderStats = await page.evaluate(() =>
      window.__PEEK_CLAW__.getRenderStats()
    );
    const initialMetrics = await page.evaluate(() =>
      window.__PEEK_CLAW__.getPileMetrics()
    );
    const initialSnap = await page.evaluate(() =>
      window.__PEEK_CLAW__.getClawSnapshot()
    );

    // Keyframe 1: Front Overview
    await page.screenshot({
      path: path.join(OUT_DIR, 'p1-front-overview.png'),
    });

    // Keyframe 2 & 3: Left/Right Head-Peek Off-Axis Parallax
    await page.evaluate(() => window.__PEEK_CLAW__.setManualHeadPose(-15, 5.5, 50));
    await page.waitForTimeout(350);
    await page.screenshot({
      path: path.join(OUT_DIR, 'p1-head-peek-left.png'),
    });

    await page.evaluate(() => window.__PEEK_CLAW__.setManualHeadPose(15, 5.5, 50));
    await page.waitForTimeout(350);
    await page.screenshot({
      path: path.join(OUT_DIR, 'p1-head-peek-right.png'),
    });

    // Keyframe 4: Elevated Closer Overview of Pile + Nebula Unicorn Crest + Display Rails
    await page.evaluate(() => window.__PEEK_CLAW__.setManualHeadPose(0, 12.5, 36));
    await page.waitForTimeout(350);
    await page.screenshot({
      path: path.join(OUT_DIR, 'p1-elevated-closeup.png'),
    });

    await ensureSoloCredit(page);
    // Keyframe 4B: Macro Plushie PBR Realism & Sleek Metallic Coiled-Cord Claw Close-Up
    await page.evaluate(() => {
      window.__PEEK_CLAW__.setClawPosition(0.8, -14.0);
      window.__PEEK_CLAW__.setManualHeadPose(0.8, 5.5, 50);
    });
    await page.waitForTimeout(350);
    await page.screenshot({
      path: path.join(OUT_DIR, 'p1-plush-realism-closeup.png'),
      clip: { x: 320, y: 120, width: 640, height: 500 },
    });
    await page.evaluate(() => window.__PEEK_CLAW__.setClawPosition(0, -18.0));

    // Keyframe 5: Tight Macro Chute Close-Up (3.6cm Acrylic Guard, coral rim, PRIZE DROP badge, empty chute)
    await page.evaluate(() => window.__PEEK_CLAW__.setManualHeadPose(-8.0, 7.5, 42));
    await page.waitForTimeout(350);
    await page.screenshot({
      path: path.join(OUT_DIR, 'p1-chute-closeup.png'),
      clip: { x: 165, y: 375, width: 470, height: 340 },
    });

    // Keyframe 6: Rapier3D Debug Collider Wireframe Overlay
    await page.evaluate(() => {
      window.__PEEK_CLAW__.setManualHeadPose(0, 8.5, 42);
      window.__PEEK_CLAW__.setDebugColliders(true);
    });
    await page.waitForTimeout(350);
    await page.screenshot({
      path: path.join(OUT_DIR, 'p1-collider-wireframe.png'),
    });
    await page.evaluate(() => {
      window.__PEEK_CLAW__.setDebugColliders(false);
      window.__PEEK_CLAW__.setManualHeadPose(0, 5.5, 52);
    });
    await page.waitForTimeout(250);

    // 2) Evaluate Species Collider Coverage (P1-B02)
    const coverageReports = await page.evaluate(() =>
      window.__PEEK_CLAW__.evaluateColliderCoverage()
    );

    // Finish the paid macro shot before testing the between-plays refill.
    assert(await page.isDisabled('#btn-reset-plush'), 'Paid aim must lock the refill control');
    await page.click('#btn-drop-claw');
    await waitForPhase(page, 'GRABBING', 10000);
    const firstPlay = await waitForPhase(page, 'IDLE', 16000);
    assert(firstPlay.dropAttemptCount === 1, 'One token must start one physical drop');

    // 3) Live Animated Pour on Key 'R' (P1-B04)
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(850);
    const midPourSnap = await page.evaluate(() =>
      window.__PEEK_CLAW__.getClawSnapshot()
    );
    await page.screenshot({
      path: path.join(OUT_DIR, 'p1-pour-midair.png'),
    });

    const pourStartMs = Date.now();
    let settledAfterPour = false;
    let postPourSnap = midPourSnap;
    while (Date.now() - pourStartMs < 7500) {
      postPourSnap = await page.evaluate(() =>
        window.__PEEK_CLAW__.getClawSnapshot()
      );
      if (
        postPourSnap &&
        !postPourSnap.pouringActive &&
        postPourSnap.sleepingCount >= postPourSnap.plushStates.length - 2
      ) {
        settledAfterPour = true;
        break;
      }
      await page.waitForTimeout(120);
    }
    const postPourMetrics = await page.evaluate(() =>
      window.__PEEK_CLAW__.getPileMetrics()
    );
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(OUT_DIR, 'p1-pour-settled.png'),
    });

    // 4) Transitional Claw Drop onto Top Exposed Plushie (P1-B05)
    const exposed = await page.evaluate(() =>
      window.__PEEK_CLAW__.getExposedPlushies(8)
    );
    assert(exposed.length > 0, 'No exposed plushies found for P1-B05 drop test');
    const target = exposed[0];
    await driveGantryTo(page, target.com.x, target.com.z);
    await page.waitForTimeout(250);
    const preDropSnap = await page.evaluate(() =>
      window.__PEEK_CLAW__.getClawSnapshot()
    );
    const surfaceBeforeDropY = preDropSnap.clawFootprintSurfaceY;

    await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());
    await waitForPhase(page, 'GRABBING', 10000);
    await page.waitForTimeout(340);
    const grabBottomSnap = await page.evaluate(() =>
      window.__PEEK_CLAW__.getClawSnapshot()
    );
    await page.screenshot({
      path: path.join(OUT_DIR, 'p1-claw-drop-on-pile.png'),
    });
    await waitForPhase(page, 'IDLE', 16000);

    const finalSnap = await page.evaluate(() =>
      window.__PEEK_CLAW__.getClawSnapshot()
    );

    const videoObj = page.video();
    await context.close();
    if (videoObj) {
      recordedWebmPath = await videoObj.path();
    }

    const mp4Ok = transcodeToMp4(recordedWebmPath, FINAL_MP4);
    const sheetOk = mp4Ok ? makeContactSheet(FINAL_MP4, CONTACT_SHEET, 0.85, '4x3') : false;

    const worstCoverage = Math.min(...coverageReports.map((r) => r.coverageRatio));
    const worstExcess = Math.max(...coverageReports.map((r) => r.volumeExcessRatio));

    const results = {
      'P1-B01': {
        passed: errors.length === 0 && meanFps >= 55,
        errors,
        meanFps: Number(meanFps.toFixed(1)),
        fpsSamples: fpsSamples.map((v) => Number(v.toFixed(1))),
      },
      'P1-B02': {
        passed: worstCoverage >= 0.9 && worstExcess <= 0.12,
        worstCoverage: Number(worstCoverage.toFixed(4)),
        worstExcess: Number(worstExcess.toFixed(4)),
        species: coverageReports.map((r) => ({
          speciesId: r.speciesId,
          coverageRatio: Number(r.coverageRatio.toFixed(4)),
          volumeExcessRatio: Number(r.volumeExcessRatio.toFixed(4)),
        })),
      },
      'P1-B03': {
        passed: renderStats.calls <= 350,
        renderStats,
      },
      'P1-B04': {
        passed:
          midPourSnap.pouringActive === true &&
          settledAfterPour &&
          postPourMetrics.chuteExclusionViolations === 0 &&
          postPourMetrics.maxHeightAboveFloorCm <= 11.4 &&
          postPourMetrics.featured.found &&
          postPourMetrics.featured.posZ <= -22.0 &&
          postPourMetrics.featured.unblockedRays >= 2 &&
          postPourMetrics.featured.occlusionRatio <= 0.6 &&
          postPourSnap.escapedPlushCount === 0,
        midPourActive: midPourSnap.pouringActive,
        midPourCount: midPourSnap.plushStates.length,
        settledAfterPour,
        postPourSleeping: postPourSnap.sleepingCount,
        postPourTotal: postPourSnap.plushStates.length,
        postPourChuteViolations: postPourMetrics.chuteExclusionViolations,
        postPourMaxHeightCm: Number(postPourMetrics.maxHeightAboveFloorCm.toFixed(2)),
        postPourFeatured: postPourMetrics.featured,
        postPourEscaped: postPourSnap.escapedPlushCount,
      },
      'P1-B05': {
        // Phase 2 replaced transitional raycast stop with true physical contact lowering where
        // prongs wrap around the plushie's waist below the top surface while respecting floor clearance.
        passed:
          finalSnap.minFloorClearanceObservedCm >= 0.25 &&
          finalSnap.escapedPlushCount === 0 &&
          grabBottomSnap.lowestTipY <= surfaceBeforeDropY + 0.35 &&
          grabBottomSnap.lowestTipY >= -10.85,
        target: {
          instanceId: target.instanceId,
          speciesId: target.speciesId,
          com: target.com,
          topY: Number(target.topY.toFixed(2)),
        },
        surfaceBeforeDropY: Number(surfaceBeforeDropY.toFixed(2)),
        grabLowestTipY: Number(grabBottomSnap.lowestTipY.toFixed(2)),
        tipSurfaceErrorCm: Number(
          Math.abs(grabBottomSnap.lowestTipY - surfaceBeforeDropY).toFixed(3)
        ),
        minFloorClearanceObservedCm: Number(
          finalSnap.minFloorClearanceObservedCm.toFixed(2)
        ),
        capturedCount: finalSnap.totalCaptureCount,
      },
      initialPile: {
        totalPlush: initialSnap.plushStates.length,
        sleepingCount: initialSnap.sleepingCount,
        layoutHash: initialSnap.layoutHash,
        metrics: initialMetrics,
      },
      artifacts: {
        mp4: mp4Ok ? 'artifacts/pile-p1/playtest.mp4' : null,
        contactSheet: sheetOk ? 'artifacts/pile-p1/contact-sheet-p1.png' : null,
      },
    };

    fs.writeFileSync(
      path.join(OUT_DIR, 'e2e-report.json'),
      JSON.stringify(results, null, 2)
    );

    console.log('=== PHASE 1 BROWSER E2E REPORT ===');
    console.log(JSON.stringify(results, null, 2));

    assert(results['P1-B01'].passed, `P1-B01 failed: ${JSON.stringify(results['P1-B01'])}`);
    assert(results['P1-B02'].passed, `P1-B02 failed: ${JSON.stringify(results['P1-B02'])}`);
    assert(results['P1-B03'].passed, `P1-B03 failed: ${JSON.stringify(results['P1-B03'])}`);
    assert(results['P1-B04'].passed, `P1-B04 failed: ${JSON.stringify(results['P1-B04'])}`);
    assert(results['P1-B05'].passed, `P1-B05 failed: ${JSON.stringify(results['P1-B05'])}`);
    assert(mp4Ok && sheetOk, 'Failed to generate playtest.mp4 or contact-sheet-p1.png');

    console.log('\nALL PHASE 1 BROWSER E2E CHECKS PASSED!');
  } finally {
    if (browser) await browser.close();
    vite.stop();
    fs.rmSync(VIDEO_TMP_DIR, { recursive: true, force: true });
    if (vite.getStderr().trim()) {
      console.error('Vite stderr:', vite.getStderr().trim());
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
