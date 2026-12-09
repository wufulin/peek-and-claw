import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import {
  assert,
  driveGantryTo,
  findChromeExecutable,
  makeContactSheet,
  startViteServer,
  transcodeToMp4,
  waitForPhase,
  waitForServer,
} from './lib/e2e-utils.mjs';

const PORT = 5193;
const URL = `http://127.0.0.1:${PORT}/?source=dummy-static`;
const OUT_DIR = path.resolve(process.cwd(), 'artifacts/pile-p3');
const VIDEO_TMP_DIR = path.join(OUT_DIR, 'video-tmp');
const FINAL_MP4 = path.join(OUT_DIR, 'playtest.mp4');
const CONTACT_SHEET = path.join(OUT_DIR, 'contact-sheet-p3.png');

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.rmSync(VIDEO_TMP_DIR, { recursive: true, force: true });
  fs.mkdirSync(VIDEO_TMP_DIR, { recursive: true });

  const vite = startViteServer(PORT);
  let browser;
  let recordedWebmPath = null;

  try {
    await waitForServer(URL);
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
      window.__PEEK_CLAW__.setHudCollapsed({ top: true, bottom: true });
      window.__PEEK_CLAW__.setManualHeadPose(0, 5.0, 56);
      window.__PEEK_CLAW__.setGripPreset('arcade');
      window.__PEEK_CLAW__.resetPlushies({ animatePour: false, seed: 20261208 });
    });
    await page.waitForTimeout(450);

    // ==================== P3-B03 (Solo FPS & Draw Calls) ====================
    const soloFpsSamples = [];
    for (let i = 0; i < 6; i++) {
      await page.waitForTimeout(160);
      const m = await page.evaluate(() => window.__PEEK_CLAW__.getMetrics());
      soloFpsSamples.push(m.fps);
    }
    const soloMeanFps =
      soloFpsSamples.reduce((s, v) => s + v, 0) / soloFpsSamples.length;
    const soloRenderStats = await page.evaluate(() =>
      window.__PEEK_CLAW__.getRenderStats()
    );

    // ==================== P3-B01: Raycasted Surface-Normal Reticle (<= 0.05 cm) ====================
    const reticleProbes = [
      [0.0, -18.0],
      [4.5, -14.0],
      [-3.5, -24.0],
      [5.5, -9.5],
    ];
    let maxReticleErrorCm = 0;
    let reticleNormalsValid = true;
    const reticleDetails = [];

    for (let idx = 0; idx < reticleProbes.length; idx++) {
      const [rx, rz] = reticleProbes[idx];
      await page.evaluate(
        ([x, z]) => {
          window.__PEEK_CLAW__.setClawPosition(x, z);
        },
        [rx, rz]
      );
      await page.waitForTimeout(140);
      const sample = await page.evaluate(() => {
        const snap = window.__PEEK_CLAW__.getClawSnapshot();
        const ret = window.__PEEK_CLAW__.getReticleDebugState();
        const rn = snap.surfaceNormalBelowClaw ?? { x: 0, y: 1, z: 0 };
        const rnLen = Math.hypot(rn.x, rn.y, rn.z) || 1;
        const dot =
          (ret.normal.x * rn.x + ret.normal.y * rn.y + ret.normal.z * rn.z) / rnLen;
        return {
          surfY: snap.surfaceYBelowClaw,
          retY: ret.pos.y,
          errY: Math.abs(ret.pos.y - snap.surfaceYBelowClaw),
          visible: ret.visible,
          normal: ret.normal,
          normalAlignmentDot: dot,
        };
      });
      if (sample.errY > maxReticleErrorCm) maxReticleErrorCm = sample.errY;
      if (!sample.visible || sample.normalAlignmentDot < 0.99) {
        reticleNormalsValid = false;
      }
      reticleDetails.push({
        x: rx,
        z: rz,
        errYCm: Number(sample.errY.toFixed(4)),
        normalY: Number(sample.normal.y.toFixed(3)),
        normalAlignmentDot: Number(sample.normalAlignmentDot.toFixed(4)),
      });
      if (idx === 1) {
        // Aim reticle over a contrasting non-blue exposed plushie so the normal-aligned cyan+gold ring pops clearly!
        const frontTop = await page.evaluate(() => {
          const exp = window.__PEEK_CLAW__.getExposedPlushies(30);
          return (
            exp
              .filter(
                (c) =>
                  c.exposure >= 0.8 &&
                  c.speciesId !== 'piplup' &&
                  c.speciesId !== 'oshawott' &&
                  c.speciesId !== 'snorlax' &&
                  c.com.x >= -3.0 &&
                  c.com.x <= 6.5 &&
                  c.com.z >= -17.0 &&
                  c.com.z <= -6.0
              )
              .sort((a, b) => b.topY - a.topY)[0] ?? exp[0]
          );
        });
        if (frontTop) {
          await page.evaluate(
            ([x, z]) => {
              window.__PEEK_CLAW__.setClawPosition(x, z);
              window.__PEEK_CLAW__.setManualHeadPose(x * 0.45, 10.5, 31);
            },
            [frontTop.com.x, frontTop.com.z]
          );
          await page.waitForTimeout(220);
        }
        await page.screenshot({ path: path.join(OUT_DIR, 'p3-reticle-closeup.png') });
        await page.evaluate(() => window.__PEEK_CLAW__.setManualHeadPose(0, 5.0, 56));
      }
    }

    // ==================== P3-B02: Floor-Proximity Contact Shadow Gating (< 0.5 cm) ====================
    // Check shadowed plushies at rest AND while lifting a plushie mid-air
    const shadowAtRestCheck = await page.evaluate(() => {
      const snap = window.__PEEK_CLAW__.getClawSnapshot();
      const shadowed = new Set(window.__PEEK_CLAW__.getShadowedInstanceIds());
      const upperStackedWithShadow = [];
      for (const p of snap.plushStates) {
        if (p.captured || !p.visible) continue;
        // Plushies whose exact rotated lowest surface is >= 0.50 cm above floor must NEVER show a floor disc!
        if (p.lowestHeightAboveFloorCm >= 0.5 && shadowed.has(p.instanceId)) {
          upperStackedWithShadow.push({
            id: p.instanceId,
            lowestHeightAboveFloorCm: Number(p.lowestHeightAboveFloorCm.toFixed(3)),
          });
        }
      }
      return {
        totalShadowed: shadowed.size,
        upperStackedWithShadow,
      };
    });

    // ==================== P3-B04: Rear Display Rails Visible & Zero Claw Collision ====================
    await page.evaluate(() => {
      window.__PEEK_CLAW__.setClawPosition(0, -31.5);
    });
    await page.waitForTimeout(160);
    const displayRailInfo = await page.evaluate(() =>
      window.__PEEK_CLAW__.getDisplayRailDebugInfo()
    );

    // ==================== Scenario 1 (P3-B05): Slip Over Pile -> Authentic Mid-Air Slip & Scatter ====================
    const slipAttempts = [
      { offsetX: 0.92, seed: 20261208 },
      { offsetX: 1.12, seed: 20261208 },
      { offsetX: -0.98, seed: 20261208 },
      { offsetX: 1.32, seed: 20261208 },
      { offsetX: -1.18, seed: 4242 },
      { offsetX: 0.95, seed: 4242 },
      { offsetX: 1.15, seed: 4242 },
      { offsetX: 0.96, seed: 11 },
      { offsetX: -1.05, seed: 31337 },
      { offsetX: 1.12, seed: 99991 },
      { offsetX: -1.15, seed: 123457 },
      { offsetX: 1.02, seed: 790521 },
      { offsetX: -0.92, seed: 654321 },
      { offsetX: 1.22, seed: 654321 },
    ];
    let slipObserved = false;
    let slipShotCaptured = false;
    let slipOutcome = { capturedDelta: 0, maxNeighborDispCm: 0 };
    let slipOffsetUsed = slipAttempts[0].offsetX;

    for (const attempt of slipAttempts) {
      slipOffsetUsed = attempt.offsetX;
      const slipSetup = await page.evaluate(({ offsetX, seed }) => {
        window.__PEEK_CLAW__.resetAudioEventCount();
        const scen = window.__PEEK_CLAW__.spawnTestScenario('slip-over-pile', {
          offsetX,
          seed,
        });
        window.__PEEK_CLAW__.setManualHeadPose(1.5, 8.0, 44);
        const snap = window.__PEEK_CLAW__.getClawSnapshot();
        const beforePos = {};
        for (const p of snap.plushStates) {
          beforePos[p.instanceId] = { x: p.pos.x, y: p.pos.y, z: p.pos.z };
        }
        return {
          targetId: scen.targetInstanceIds[0] ?? '',
          slipCountBefore: window.__PEEK_CLAW__.getSlipEventCount(),
          capturesBefore: snap.totalCaptureCount,
          beforePos,
        };
      }, attempt);
      await page.waitForTimeout(180);
      await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());
      await waitForPhase(page, ['LIFTING', 'RETURNING', 'IDLE'], 9000);

      let trialSlipped = false;
      for (let k = 0; k < 180; k++) {
        const st = await page.evaluate((beforeSlip) => {
          const snap = window.__PEEK_CLAW__.getClawSnapshot();
          return {
            phase: snap.phase,
            slipped: window.__PEEK_CLAW__.getSlipEventCount() > beforeSlip,
          };
        }, slipSetup.slipCountBefore);
        if (st.slipped) {
          trialSlipped = true;
          // Wait ~75 ms so the tumbling plushie is visibly falling below the prongs onto the pile!
          await page.waitForTimeout(75);
          await page.screenshot({ path: path.join(OUT_DIR, 'p3-slip-scatter.png') });
          slipShotCaptured = true;
          break;
        }
        if (st.phase === 'IDLE') break;
        await page.waitForTimeout(45);
      }
      await waitForPhase(page, 'IDLE', 15000);
      await page.waitForTimeout(450);

      const trialOutcome = await page.evaluate(
        ({ targetId, capturesBefore, slipCountBefore, beforePos }) => {
          const snap = window.__PEEK_CLAW__.getClawSnapshot();
          let maxNeighborDispCm = 0;
          for (const p of snap.plushStates) {
            if (p.instanceId === targetId) continue;
            const b = beforePos[p.instanceId];
            if (!b) continue;
            const d = Math.hypot(p.pos.x - b.x, p.pos.y - b.y, p.pos.z - b.z);
            if (d > maxNeighborDispCm) maxNeighborDispCm = d;
          }
          return {
            slippedNow: window.__PEEK_CLAW__.getSlipEventCount() > slipCountBefore,
            capturedDelta: snap.totalCaptureCount - capturesBefore,
            maxNeighborDispCm: Number(maxNeighborDispCm.toFixed(3)),
          };
        },
        slipSetup
      );
      if (trialOutcome.slippedNow) trialSlipped = true;
      slipOutcome = {
        capturedDelta: trialOutcome.capturedDelta,
        maxNeighborDispCm: trialOutcome.maxNeighborDispCm,
      };
      if (trialSlipped && trialOutcome.capturedDelta === 0 && trialOutcome.maxNeighborDispCm >= 0.5) {
        slipObserved = true;
        break;
      }
    }
    if (!slipShotCaptured) {
      await page.screenshot({ path: path.join(OUT_DIR, 'p3-slip-scatter.png') });
    }

    // Also drop a plushie directly onto the acrylic chute lip to guarantee both plush-plush & plush-cabinet audio
    // ==================== Scenario 2A: Chute-Lip Bounce IN ====================
    await page.evaluate(() => {
      window.__PEEK_CLAW__.setManualHeadPose(-5.5, 8.5, 42);
      window.__PEEK_CLAW__.spawnTestScenario('chute-lip', {
        offsetX: -0.85,
        seed: 20261208,
      });
    });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT_DIR, 'p3-chute-lip-in.png') });
    await page.waitForTimeout(1100);
    const lipInCaptured = await page.evaluate(
      () => window.__PEEK_CLAW__.getClawSnapshot().totalCaptureCount
    );

    // ==================== Scenario 2B: Chute-Lip Bounce OUT ====================
    await page.evaluate(() => {
      window.__PEEK_CLAW__.spawnTestScenario('chute-lip', {
        offsetX: 0.65,
        seed: 20261208,
      });
    });
    await page.waitForTimeout(340);
    await page.screenshot({ path: path.join(OUT_DIR, 'p3-chute-lip-out.png') });
    await page.waitForTimeout(1000);
    const audioEventCountAfterDrops = await page.evaluate(() =>
      window.__PEEK_CLAW__.getAudioEventCount()
    );

    // ==================== Scenario 3: Inverted (Head-First 180°) Drop Into Chute ====================
    await page.evaluate(() => {
      window.__PEEK_CLAW__.setManualHeadPose(-6.0, 8.0, 42);
      window.__PEEK_CLAW__.spawnTestScenario('inverted-drop', {
        orientationIndex: 1,
        seed: 20261208,
      });
    });
    await page.waitForTimeout(210);
    await page.screenshot({ path: path.join(OUT_DIR, 'p3-inverted-drop.png') });
    await page.waitForTimeout(1200);
    const invertedCapturedCount = await page.evaluate(
      () => window.__PEEK_CLAW__.getClawSnapshot().totalCaptureCount
    );

    // ==================== Scenario 4: Double Catch (1 Claw -> 2 Distinct Captures) ====================
    await page.evaluate(() => {
      window.__PEEK_CLAW__.setManualHeadPose(-5.5, 8.5, 44);
      window.__PEEK_CLAW__.spawnTestScenario('double-catch', { seed: 20261208 });
    });
    await page.waitForTimeout(130);
    await page.screenshot({ path: path.join(OUT_DIR, 'p3-double-catch.png') });
    await page.waitForTimeout(1400);
    const doubleCatchCount = await page.evaluate(
      () => window.__PEEK_CLAW__.getClawSnapshot().totalCaptureCount
    );

    // ==================== 5 Consecutive Live Play Rounds + Lifted Shadow Check ====================
    await page.evaluate(() => {
      window.__PEEK_CLAW__.setManualHeadPose(0, 5.0, 56);
      window.__PEEK_CLAW__.resetPlushies({ animatePour: false, seed: 20261208 });
    });
    await page.waitForTimeout(350);

    let liftedShadowViolation = false;
    let savedLiftShadowShot = false;
    const triedIds = [];

    for (let round = 0; round < 5; round++) {
      const target = await page.evaluate((tried) => {
        const triedSet = new Set(tried);
        const exposed = window.__PEEK_CLAW__.getExposedPlushies(30);
        const reachable = exposed.filter(
          (c) =>
            !(c.com.x < -2.6 && c.com.z > -11.2) &&
            c.com.x >= -8.0 &&
            c.com.x <= 8.0 &&
            c.com.z >= -29.5 &&
            c.com.z <= -7.0 &&
            c.speciesId !== 'snorlax'
        );
        const fresh = reachable.filter((c) => !triedSet.has(c.instanceId));
        return fresh[0] ?? reachable[0] ?? exposed[0];
      }, triedIds);
      if (!target) break;
      triedIds.push(target.instanceId);

      await driveGantryTo(page, target.com.x, target.com.z);
      await page.waitForTimeout(460);
      await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());
      await waitForPhase(page, ['LIFTING', 'IDLE'], 9000);
      await page.waitForTimeout(480);

      const midLiftCheck = await page.evaluate(() => {
        const snap = window.__PEEK_CLAW__.getClawSnapshot();
        const shadowed = new Set(window.__PEEK_CLAW__.getShadowedInstanceIds());
        const heldShadowed = snap.heldInstanceIds.filter((id) => shadowed.has(id));
        return {
          heldCount: snap.heldInstanceIds.length,
          heldShadowed,
        };
      });
      if (midLiftCheck.heldShadowed.length > 0) {
        liftedShadowViolation = true;
      }
      if (!savedLiftShadowShot && midLiftCheck.heldCount > 0) {
        await page.screenshot({ path: path.join(OUT_DIR, 'p3-shadow-gating.png') });
        savedLiftShadowShot = true;
      }

      await waitForPhase(page, 'IDLE', 16000);
      await page.waitForTimeout(200);
    }

    const fiveRoundCaptures = await page.evaluate(
      () => window.__PEEK_CLAW__.getClawSnapshot().totalCaptureCount
    );

    // ==================== P3-B03 (Race Mode FPS >= 50 & Draw Calls <= 700) ====================
    await page.evaluate(() => {
      window.__PEEK_CLAW__.startAiRace({
        durationSec: 30,
        difficulty: 'normal',
        seed: 790521,
      });
    });
    await page.waitForTimeout(3000); // wait past countdown into RACING
    const raceFpsSamples = [];
    for (let i = 0; i < 6; i++) {
      await page.waitForTimeout(180);
      const m = await page.evaluate(() => window.__PEEK_CLAW__.getMetrics());
      raceFpsSamples.push(m.fps);
    }
    const raceMeanFps =
      raceFpsSamples.reduce((s, v) => s + v, 0) / raceFpsSamples.length;
    const raceRenderStats = await page.evaluate(() =>
      window.__PEEK_CLAW__.getRenderStats()
    );
    await page.screenshot({ path: path.join(OUT_DIR, 'p3-race-perf.png') });
    await page.evaluate(() => window.__PEEK_CLAW__.exitRace());
    await page.waitForTimeout(200);

    const videoObj = page.video();
    await context.close();
    if (videoObj) {
      recordedWebmPath = await videoObj.path();
    }

    const mp4Ok = transcodeToMp4(recordedWebmPath, FINAL_MP4);
    const sheetOk = makeContactSheet(FINAL_MP4, CONTACT_SHEET, 0.25, '4x3');

    const results = {
      'P3-B01': {
        passed: maxReticleErrorCm <= 0.05 && reticleNormalsValid,
        maxReticleErrorCm: Number(maxReticleErrorCm.toFixed(4)),
        reticleNormalsValid,
        probes: reticleDetails,
      },
      'P3-B02': {
        passed:
          shadowAtRestCheck.upperStackedWithShadow.length === 0 &&
          !liftedShadowViolation,
        totalShadowedAtRest: shadowAtRestCheck.totalShadowed,
        upperStackedWithShadow: shadowAtRestCheck.upperStackedWithShadow,
        liftedShadowViolation,
      },
      'P3-B03': {
        passed:
          errors.length === 0 &&
          soloMeanFps >= 55 &&
          raceMeanFps >= 50 &&
          soloRenderStats.calls <= 350 &&
          raceRenderStats.calls <= 700,
        errors,
        soloMeanFps: Number(soloMeanFps.toFixed(1)),
        raceMeanFps: Number(raceMeanFps.toFixed(1)),
        soloDrawCalls: soloRenderStats.calls,
        raceDrawCalls: raceRenderStats.calls,
      },
      'P3-B04': {
        passed:
          displayRailInfo.visible &&
          displayRailInfo.showcaseCount === 5 &&
          displayRailInfo.minClawZClearanceCm > 0.1,
        ...displayRailInfo,
      },
      'P3-B05': {
        passed: audioEventCountAfterDrops > 0,
        audioEventCountAfterDrops,
      },
      scenarios: {
        slipObserved,
        slipOffsetUsed,
        slipCapturedDelta: slipOutcome.capturedDelta,
        slipMaxNeighborDispCm: slipOutcome.maxNeighborDispCm,
        lipInCaptured,
        invertedCapturedCount,
        doubleCatchCount,
        fiveRoundCaptures,
      },
      artifacts: {
        mp4: mp4Ok ? 'artifacts/pile-p3/playtest.mp4' : null,
        contactSheet: sheetOk ? 'artifacts/pile-p3/contact-sheet-p3.png' : null,
      },
    };

    fs.writeFileSync(
      path.join(OUT_DIR, 'e2e-report.json'),
      JSON.stringify(results, null, 2)
    );

    console.log('=== PHASE 3 BROWSER E2E REPORT ===');
    console.log(JSON.stringify(results, null, 2));

    assert(results['P3-B01'].passed, `P3-B01 failed: ${JSON.stringify(results['P3-B01'])}`);
    assert(results['P3-B02'].passed, `P3-B02 failed: ${JSON.stringify(results['P3-B02'])}`);
    assert(results['P3-B03'].passed, `P3-B03 failed: ${JSON.stringify(results['P3-B03'])}`);
    assert(results['P3-B04'].passed, `P3-B04 failed: ${JSON.stringify(results['P3-B04'])}`);
    assert(results['P3-B05'].passed, `P3-B05 failed: ${JSON.stringify(results['P3-B05'])}`);
    assert(
      slipObserved &&
        slipOutcome.capturedDelta === 0 &&
        slipOutcome.maxNeighborDispCm >= 0.5 &&
        doubleCatchCount === 2 &&
        invertedCapturedCount >= 1 &&
        lipInCaptured >= 1,
      `Scenario checks failed: ${JSON.stringify(results.scenarios)}`
    );
    assert(mp4Ok && sheetOk, 'Failed to produce playtest.mp4 or contact-sheet-p3.png');

    console.log('\n✅ ALL PHASE 3 BROWSER E2E CHECKS PASSED!');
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
