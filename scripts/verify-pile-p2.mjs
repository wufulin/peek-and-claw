import fs from 'node:fs';
import path from 'node:path';
import {
  assert,
  driveGantryTo,
  launchHeadlessChrome,
  makeContactSheet,
  startViteServer,
  transcodeToMp4,
  waitForPhase,
  waitForServer,
} from './lib/e2e-utils.mjs';

const PORT = 5192;
const URL = `http://127.0.0.1:${PORT}/?source=dummy-static`;
const OUT_DIR = path.resolve(process.cwd(), 'artifacts/pile-p2');
const VIDEO_TMP_DIR = path.join(OUT_DIR, 'video-tmp');
const FINAL_MP4 = path.join(OUT_DIR, 'playtest.mp4');
const CONTACT_SHEET = path.join(OUT_DIR, 'contact-sheet-p2.png');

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
      window.__PEEK_CLAW__.setTheme('pokemon');
      window.__PEEK_CLAW__.setPipVisible(false);
      window.__PEEK_CLAW__.setManualHeadPose(0, 4.5, 56);
      window.__PEEK_CLAW__.setGripPreset('arcade');
    });
    await page.waitForTimeout(450);

    // Sample baseline FPS
    const fpsSamples = [];
    for (let i = 0; i < 4; i++) {
      await page.waitForTimeout(160);
      const m = await page.evaluate(() => window.__PEEK_CLAW__.getMetrics());
      fpsSamples.push(m.fps);
    }
    const meanFps = fpsSamples.reduce((s, v) => s + v, 0) / fpsSamples.length;

    // ==================== P2-B03: Pendulum Sway Damping after Abrupt Gantry Stop ====================
    await driveGantryTo(page, -4.5, -18.0);
    await page.waitForTimeout(300);
    // Sprint right for 400ms then abruptly halt — capture peak swing visually + telemetry!
    await page.evaluate(() => window.__PEEK_CLAW__.setGantryInput(1, 0));
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__PEEK_CLAW__.setGantryInput(0, 0));
    let peakStopSway = 0;
    let savedSwayShot = false;
    for (let i = 0; i < 14; i++) {
      await page.waitForTimeout(30);
      const tel = await page.evaluate(() => window.__PEEK_CLAW__.getGrabTelemetry());
      const mag = Math.hypot(tel.swayX, tel.swayZ);
      if (mag > peakStopSway) peakStopSway = mag;
      if (!savedSwayShot && i >= 2 && mag >= 0.07) {
        await page.screenshot({ path: path.join(OUT_DIR, 'p2-sway-swing.png') });
        savedSwayShot = true;
      }
    }
    if (!savedSwayShot) {
      await page.screenshot({ path: path.join(OUT_DIR, 'p2-sway-swing.png') });
    }
    await page.waitForTimeout(1600);
    const settledSwayTel = await page.evaluate(() =>
      window.__PEEK_CLAW__.getGrabTelemetry()
    );
    const settledSwayMag = Math.hypot(settledSwayTel.swayX, settledSwayTel.swayZ);

    // ==================== P2-B02 & P2-B01: 5 Exposed Grabs + Angle Alignment + Contact Sway ====================
    let maxVisualAngleDiffRad = 0;
    let peakContactReaction = 0;
    let capturedCenteredShot = false;
    let capturedLiftShot = false;
    let capturedWireframeShot = false;

    const sampleVisualVsPhysics = async () => {
      const sample = await page.evaluate(() => {
        const snap = window.__PEEK_CLAW__.getClawSnapshot();
        const vis = window.__PEEK_CLAW__.getVisualProngAngles();
        const tel = window.__PEEK_CLAW__.getGrabTelemetry();
        let maxDiff = 0;
        for (let i = 0; i < 3; i++) {
          const d = Math.abs((vis[i] ?? 0) - (snap.prongAngles[i] ?? 0));
          if (d > maxDiff) maxDiff = d;
        }
        const hReact = Math.hypot(tel.horizontalReactionX, tel.horizontalReactionZ);
        return { maxDiff, hReact, phase: snap.phase, held: snap.heldInstanceIds.length };
      });
      if (sample.maxDiff > maxVisualAngleDiffRad) {
        maxVisualAngleDiffRad = sample.maxDiff;
      }
      if (sample.hReact > peakContactReaction) {
        peakContactReaction = sample.hReact;
      }
      return sample;
    };

    const grabAttempts = [];
    const triedIds = [];
    for (let attempt = 0; attempt < 5; attempt++) {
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
      // Wait like a real arcade player for the live steel-cable pendulum swing to calm (< 0.03 rad) before dropping
      await page
        .waitForFunction(
          () => {
            const s = window.__PEEK_CLAW__.getClawSnapshot();
            return s && Math.hypot(s.swayX, s.swayZ) < 0.03;
          },
          null,
          { timeout: 1400 }
        )
        .catch(() => {});
      await sampleVisualVsPhysics();
      await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());

      await waitForPhase(page, 'GRABBING', 8000);
      await page.waitForTimeout(420);
      await sampleVisualVsPhysics();

      if (!capturedCenteredShot) {
        await page.screenshot({ path: path.join(OUT_DIR, 'p2-centered-grab.png') });
        capturedCenteredShot = true;
      }

      await waitForPhase(page, ['LIFTING', 'IDLE'], 8000);
      await page.waitForTimeout(480);
      const midLift = await sampleVisualVsPhysics();
      if (!capturedLiftShot && midLift.held > 0) {
        await page.screenshot({ path: path.join(OUT_DIR, 'p2-centered-lift.png') });
        capturedLiftShot = true;
      } else if (capturedLiftShot && !capturedWireframeShot && midLift.held > 0) {
        // Close-up camera wireframe shot while claw is actively cradling a plushie in mid-air!
        await page.evaluate(
          ([tx]) => {
            window.__PEEK_CLAW__.setManualHeadPose(tx * 0.45, 5.2, 31);
            window.__PEEK_CLAW__.setDebugColliders(true);
          },
          [target.com.x]
        );
        await page.waitForTimeout(160);
        await page.screenshot({ path: path.join(OUT_DIR, 'p2-claw-wireframe.png') });
        await page.evaluate(() => {
          window.__PEEK_CLAW__.setDebugColliders(false);
          window.__PEEK_CLAW__.setManualHeadPose(0, 5.0, 56);
        });
        capturedWireframeShot = true;
      }

      await waitForPhase(page, 'IDLE', 16000);
      await page.waitForTimeout(250);
      const afterSnap = await page.evaluate(() =>
        window.__PEEK_CLAW__.getClawSnapshot()
      );
      grabAttempts.push({
        attempt: attempt + 1,
        target: target.instanceId,
        species: target.speciesId,
        totalCapturedSoFar: afterSnap.totalCaptureCount,
        lastGrabQuality: afterSnap.lastGrabQuality,
      });
    }

    const afterFiveSnap = await page.evaluate(() =>
      window.__PEEK_CLAW__.getClawSnapshot()
    );
    const fiveGrabCaptures = afterFiveSnap.totalCaptureCount;

    // ==================== Scenario: Off-center mid-air tilt/slip ====================
    // Pick an unobstructed front-upper exposed plushie (z >= -17.5) with an elevated camera
    // so the tilted plushie losing grip mid-air between the prongs is 100% clear!
    const offTarget = await page.evaluate(() => {
      const exposed = window.__PEEK_CLAW__.getExposedPlushies(35);
      const candidates = exposed
        .filter(
          (c) =>
            c.exposure >= 0.8 &&
            c.speciesId !== 'snorlax' &&
            c.speciesId !== 'gengar' &&
            !(c.com.x < -2.6 && c.com.z > -11.2) &&
            c.com.x >= -6.5 &&
            c.com.x <= 6.5 &&
            c.com.z >= -17.5 &&
            c.com.z <= -6.2
        )
        .sort((a, b) => b.topY * 2.0 + b.com.z * 0.25 - (a.topY * 2.0 + a.com.z * 0.25));
      return candidates[0] ?? exposed[0];
    });
    if (offTarget) {
      await page.evaluate(
        ([x]) => window.__PEEK_CLAW__.setManualHeadPose(x * 0.35, 9.0, 44),
        [offTarget.com.x]
      );
      await driveGantryTo(page, offTarget.com.x + 1.0, offTarget.com.z);
      await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());
      await waitForPhase(page, 'LIFTING', 9000);
      let shotTaken = false;
      for (let k = 0; k < 10; k++) {
        await page.waitForTimeout(35);
        const st = await page.evaluate((id) => {
          const snap = window.__PEEK_CLAW__.getClawSnapshot();
          const p = snap.plushStates.find((x) => x.instanceId === id);
          return {
            phase: snap.phase,
            held: snap.heldInstanceIds.includes(id),
            liftH: p ? p.liftHeight : 0,
          };
        }, offTarget.instanceId);
        if (k >= 3 && (st.held || st.liftH > 0.5)) {
          await page.screenshot({ path: path.join(OUT_DIR, 'p2-offcenter-slip.png') });
          shotTaken = true;
          break;
        }
      }
      if (!shotTaken) {
        await page.screenshot({ path: path.join(OUT_DIR, 'p2-offcenter-slip.png') });
      }
      await waitForPhase(page, 'IDLE', 15000);
      await page.evaluate(() => window.__PEEK_CLAW__.setManualHeadPose(0, 5.0, 56));
    }

    // ==================== Scenario: Snorlax heavy grab / slip ====================
    // Official test seed 31337 places a huge unobstructed Snorlax right at the front-center (2.8, -4.3),
    // cleanly within claw prong reach from maxZ = -4.75 with zero foreground occlusion!
    await page.evaluate(() => {
      window.__PEEK_CLAW__.resetPlushies({ animatePour: false, seed: 31337 });
      window.__PEEK_CLAW__.setManualHeadPose(2.5, 9.0, 44);
    });
    await page.waitForTimeout(260);
    const snorlaxTarget = await page.evaluate(() => {
      const exposed = window.__PEEK_CLAW__.getExposedPlushies(60);
      const frontSnorlax = exposed
        .filter((c) => c.speciesId === 'snorlax' && c.com.z >= -9.0)
        .sort((a, b) => b.com.z - a.com.z);
      return (
        frontSnorlax[0] ??
        exposed.find((c) => c.speciesId === 'snorlax') ??
        null
      );
    });
    if (snorlaxTarget) {
      const aimX = Math.max(-9.2, Math.min(9.2, snorlaxTarget.com.x));
      const aimZ = Math.max(-31.0, Math.min(-4.75, snorlaxTarget.com.z));
      await driveGantryTo(page, aimX, aimZ);
      await page.waitForTimeout(480);
      await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());
      await waitForPhase(page, 'GRABBING', 9000);
      await page.waitForTimeout(450);
      await waitForPhase(page, ['LIFTING', 'IDLE'], 9000);
      await page.waitForTimeout(140);
      await page.screenshot({ path: path.join(OUT_DIR, 'p2-snorlax-slip.png') });
      await waitForPhase(page, 'IDLE', 15000);
    }
    await page.evaluate(() => {
      window.__PEEK_CLAW__.resetPlushies({ animatePour: false, seed: 20261208 });
      window.__PEEK_CLAW__.setManualHeadPose(0, 5.0, 56);
    });
    await page.waitForTimeout(240);

    // ==================== Scenario: Single-prong flank nudge ====================
    // Pick an unobstructed front-right elevated plushie so all 3 prongs (1 engaging the edge,
    // 2 clear in open air) and the plushie tilting/rolling are 100% visible!
    const nudgeTarget = await page.evaluate(() => {
      const exposed = window.__PEEK_CLAW__.getExposedPlushies(35);
      const frontClear = exposed
        .filter(
          (c) =>
            c.exposure >= 0.8 &&
            c.speciesId !== 'snorlax' &&
            c.com.x >= 0.5 &&
            c.com.x <= 6.8 &&
            c.com.z >= -16.5 &&
            c.com.z <= -6.0
        )
        .sort((a, b) => b.topY * 2.0 + b.com.z * 0.35 - (a.topY * 2.0 + a.com.z * 0.35));
      return frontClear[0] ?? exposed[0];
    });
    if (nudgeTarget) {
      await page.evaluate(
        ([x]) => window.__PEEK_CLAW__.setManualHeadPose(x * 0.5, 9.5, 42),
        [nudgeTarget.com.x]
      );
      await driveGantryTo(
        page,
        Math.min(9.2, nudgeTarget.com.x + 2.1),
        Math.max(-31.0, Math.min(-4.75, nudgeTarget.com.z))
      );
      await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());
      await waitForPhase(page, 'GRABBING', 9000);
      await page.waitForTimeout(360);
      await page.screenshot({ path: path.join(OUT_DIR, 'p2-single-prong-nudge.png') });
      await waitForPhase(page, 'IDLE', 15000);
      await page.evaluate(() => window.__PEEK_CLAW__.setManualHeadPose(0, 5.0, 56));
    }

    // ==================== Scenario: Buried plushie pull / pile disturbance ====================
    const buriedTarget = await page.evaluate(() => {
      const all = window.__PEEK_CLAW__.getExposedPlushies(60);
      return (
        [...all]
          .reverse()
          .find(
            (c) =>
              c.exposure < 0.45 &&
              !(c.com.x < -2.6 && c.com.z > -11.2) &&
              c.com.x >= -7.2 &&
              c.com.x <= 7.2 &&
              c.com.z >= -28.0 &&
              c.com.z <= -9.0
          ) ?? all[all.length - 1]
      );
    });
    if (buriedTarget) {
      await driveGantryTo(page, buriedTarget.com.x, buriedTarget.com.z);
      await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());
      await waitForPhase(page, ['LIFTING', 'IDLE'], 9000);
      await page.waitForTimeout(550);
      await page.screenshot({ path: path.join(OUT_DIR, 'p2-buried-pull.png') });
      await waitForPhase(page, 'IDLE', 15000);
    }

    // ==================== P2-B04: Debug HUD Telemetry & Grip Preset Selector ====================
    // Reset to clean seed 20261208 so HUD telemetry screenshot captures an active mid-air solid hold
    // (plushie visibly cradled in claw + matching solid quality + grip margin > 1.25x + asymmetric angles!)
    await page.evaluate(() => {
      window.__PEEK_CLAW__.resetPlushies({ animatePour: false, seed: 20261208 });
      window.__PEEK_CLAW__.setManualHeadPose(0, 5.0, 56);
      window.__PEEK_CLAW__.setHudCollapsed({ top: false, bottom: false });
      document.getElementById('btn-toggle-panel')?.click();
    });
    await page.waitForTimeout(260);

    const hudTarget = await page.evaluate(() => {
      const exposed = window.__PEEK_CLAW__.getExposedPlushies(30);
      return (
        exposed.find(
          (c) =>
            c.speciesId === 'mew' ||
            (c.exposure >= 1.0 &&
              c.speciesId !== 'snorlax' &&
              c.speciesId !== 'gengar' &&
              !(c.com.x < -2.6 && c.com.z > -11.2) &&
              c.com.x >= -7.0 &&
              c.com.x <= 7.0 &&
              c.com.z >= -27.0 &&
              c.com.z <= -8.0)
        ) ?? exposed[0]
      );
    });
    if (hudTarget) {
      await driveGantryTo(page, hudTarget.com.x, hudTarget.com.z);
      await page.waitForTimeout(480);
      await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());
      await waitForPhase(page, ['LIFTING', 'IDLE'], 9000);
      await page.waitForTimeout(420);
    }

    // Capture HUD screenshot RIGHT during active mid-air hold BEFORE toggling presets!
    await page.screenshot({ path: path.join(OUT_DIR, 'p2-hud-telemetry.png') });

    const hudTelemetry = await page.evaluate(() => {
      const qualityText =
        document.getElementById('tele-grab-quality')?.textContent?.trim() ?? '';
      const marginText =
        document.getElementById('tele-grip-margin')?.textContent?.trim() ?? '';
      const anglesText =
        document.getElementById('tele-prong-angles')?.textContent?.trim() ?? '';
      const presetEl = document.getElementById('debug-grip-preset');
      const presetBefore = presetEl ? presetEl.value : '';
      window.__PEEK_CLAW__.setGripPreset('casual');
      const presetAfterCasual = window.__PEEK_CLAW__.getGripPreset();
      window.__PEEK_CLAW__.setGripPreset('arcade');
      const presetRestored = window.__PEEK_CLAW__.getGripPreset();
      return {
        qualityText,
        marginText,
        anglesText,
        presetBefore,
        presetAfterCasual,
        presetRestored,
      };
    });

    await waitForPhase(page, 'IDLE', 16000);

    const finalSnap = await page.evaluate(() =>
      window.__PEEK_CLAW__.getClawSnapshot()
    );
    const renderStats = await page.evaluate(() =>
      window.__PEEK_CLAW__.getRenderStats()
    );

    const videoObj = page.video();
    await context.close();
    if (videoObj) {
      recordedWebmPath = await videoObj.path();
    }

    const mp4Ok = transcodeToMp4(recordedWebmPath, FINAL_MP4);
    const sheetOk = makeContactSheet(FINAL_MP4, CONTACT_SHEET, 0.22, '4x3');

    const results = {
      'P2-B01': {
        passed:
          errors.length === 0 &&
          meanFps >= 55 &&
          fiveGrabCaptures >= 2 &&
          finalSnap.escapedPlushCount === 0 &&
          finalSnap.minFloorClearanceObservedCm >= 0.25,
        errors,
        meanFps: Number(meanFps.toFixed(1)),
        fiveGrabCaptures,
        totalCaptures: finalSnap.totalCaptureCount,
        minFloorClearanceObservedCm: Number(
          finalSnap.minFloorClearanceObservedCm.toFixed(2)
        ),
        escapedPlushCount: finalSnap.escapedPlushCount,
        renderCalls: renderStats.calls,
        grabAttempts,
      },
      'P2-B02': {
        passed: maxVisualAngleDiffRad <= 0.01 && capturedWireframeShot,
        maxVisualAngleDiffRad: Number(maxVisualAngleDiffRad.toFixed(5)),
        wireframeShot: 'artifacts/pile-p2/p2-claw-wireframe.png',
      },
      'P2-B03': {
        passed:
          peakStopSway >= 0.025 &&
          settledSwayMag < peakStopSway * 0.4 &&
          peakContactReaction > 20,
        peakStopSwayRad: Number(peakStopSway.toFixed(4)),
        settledSwayRad: Number(settledSwayMag.toFixed(4)),
        peakContactReactionForce: Number(peakContactReaction.toFixed(1)),
      },
      'P2-B04': {
        passed:
          hudTelemetry.qualityText.length > 0 &&
          hudTelemetry.marginText.includes('×') &&
          hudTelemetry.anglesText.includes('°') &&
          hudTelemetry.presetBefore === 'arcade' &&
          hudTelemetry.presetAfterCasual === 'casual' &&
          hudTelemetry.presetRestored === 'arcade',
        ...hudTelemetry,
      },
      artifacts: {
        mp4: mp4Ok ? 'artifacts/pile-p2/playtest.mp4' : null,
        contactSheet: sheetOk ? 'artifacts/pile-p2/contact-sheet-p2.png' : null,
      },
    };

    fs.writeFileSync(
      path.join(OUT_DIR, 'e2e-report.json'),
      JSON.stringify(results, null, 2)
    );

    console.log('=== PHASE 2 BROWSER E2E REPORT ===');
    console.log(JSON.stringify(results, null, 2));

    assert(results['P2-B01'].passed, `P2-B01 failed: ${JSON.stringify(results['P2-B01'])}`);
    assert(results['P2-B02'].passed, `P2-B02 failed: ${JSON.stringify(results['P2-B02'])}`);
    assert(results['P2-B03'].passed, `P2-B03 failed: ${JSON.stringify(results['P2-B03'])}`);
    assert(results['P2-B04'].passed, `P2-B04 failed: ${JSON.stringify(results['P2-B04'])}`);
    assert(mp4Ok && sheetOk, 'Failed to generate playtest.mp4 or contact-sheet-p2.png');

    console.log('\n✅ ALL PHASE 2 BROWSER E2E CHECKS PASSED!');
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
