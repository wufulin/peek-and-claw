import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const PORT = 5181;
const URL = `http://127.0.0.1:${PORT}/?source=dummy-static`;
const ARTIFACT_DIR = path.resolve(process.cwd(), 'artifacts');
const VIDEO_TMP_DIR = path.join(ARTIFACT_DIR, 'video-tmp');
const FINAL_MP4 = path.join(ARTIFACT_DIR, 'phase3-playtest.mp4');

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

    // Slightly elevated natural viewing angle so both plushies & chute pit read super clearly
    await page.evaluate(() => {
      window.__PEEK_CLAW__.setTheme('pokemon');
      window.__PEEK_CLAW__.setPipVisible(false);
      window.__PEEK_CLAW__.setManualHeadPose(0, 4.5, 56);
    });
    await page.waitForTimeout(450);

    // === SCENARIO 1: Empty Floor Safety Drop (Crystal-Clear Front-Left Open Floor Pocket) ===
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

    // === SCENARIO 2: Head-Peek Alignment + Precision Capture of Top Exposed Plushie ===
    const firstTarget = await page.evaluate(() => {
      const exposed = window.__PEEK_CLAW__.getExposedPlushies(12);
      const pika = exposed.find((p) => p.speciesId === 'pikachu');
      return pika ?? exposed[0];
    });
    await page.evaluate(() => window.__PEEK_CLAW__.setManualHeadPose(-10, 4.5, 56));
    await driveGantryTo(page, firstTarget.com.x, firstTarget.com.z);
    await page.evaluate(() => window.__PEEK_CLAW__.setManualHeadPose(0, 5.0, 56));
    await page.waitForTimeout(180);
    await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());
    await waitForPhase(page, 'GRABBING');
    await page.waitForTimeout(360);
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase3-pikachu-grab.png'),
    });
    await waitForPhase(page, 'LIFTING');
    await page.waitForTimeout(550);
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase3-pikachu-lift.png'),
    });
    await waitForPhase(page, 'RELEASING');
    await page.waitForTimeout(220);
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase3-pikachu-drop.png'),
    });
    await waitForPhase(page, ['SCORING', 'IDLE']);
    await page.waitForTimeout(300);
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase3-pikachu-scored.png'),
    });
    await waitForPhase(page, 'IDLE');

    // === SCENARIO 3: Off-Center Unstable Grip (Dramatic Mid-Air Lift + Slip Test) ===
    const slipTarget = await page.evaluate(() => {
      const exposed = window.__PEEK_CLAW__.getExposedPlushies(12);
      return exposed.find((p) => p.speciesId !== 'mew') ?? exposed[0];
    });
    await driveGantryTo(
      page,
      Math.max(-10.0, Math.min(10.0, slipTarget.com.x + 1.45)),
      slipTarget.com.z
    );
    await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());
    await waitForPhase(page, 'LIFTING');
    const slipGrabQuality = await page.evaluate(
      () => window.__PEEK_CLAW__.getClawSnapshot().lastGrabQuality
    );
    await page.waitForTimeout(420);
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase3-eevee-slip.png'),
    });
    await waitForPhase(page, 'IDLE');
    await page.waitForTimeout(300);

    // === SCENARIO 4: Rear-Crest Physical Capture of Mew (no floating pedestal!) ===
    const mewTarget = await page.evaluate(() => {
      const exposed = window.__PEEK_CLAW__.getExposedPlushies(60);
      const m = exposed.find((p) => p.speciesId === 'mew');
      if (m) return m.com;
      const snap = window.__PEEK_CLAW__.getClawSnapshot();
      const s = snap.plushStates.find((p) => p.speciesId === 'mew');
      return s ? s.pos : { x: 0, z: -26 };
    });
    await driveGantryTo(page, mewTarget.x, mewTarget.z);
    await page.evaluate(() => window.__PEEK_CLAW__.dropClaw());
    await waitForPhase(page, 'GRABBING');
    await page.waitForTimeout(360);
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase3-mew-grab.png'),
    });
    await waitForPhase(page, ['SCORING', 'IDLE'], 16000);
    await page.waitForTimeout(450);
    await waitForPhase(page, 'IDLE');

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

    // Transcode recorded Playwright WebM into crisp H.264 MP4 for Video QA Sub-agent review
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
      capturedIds: finalSnap.capturedIds,
      escapedPlushCount: finalSnap.escapedPlushCount,
      videoMp4: fs.existsSync(FINAL_MP4) ? 'artifacts/phase3-playtest.mp4' : null,
      keyframes: [
        'artifacts/phase3-empty-bottom.png',
        'artifacts/phase3-pikachu-grab.png',
        'artifacts/phase3-pikachu-lift.png',
        'artifacts/phase3-pikachu-drop.png',
        'artifacts/phase3-pikachu-scored.png',
        'artifacts/phase3-mew-grab.png',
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
      finalSnap.totalCaptureCount >= 1 && finalSnap.capturedIds.length >= 1,
      `Expected at least 1 plush captured, got: ${JSON.stringify(finalSnap.capturedIds)}`
    );
    assert(
      finalSnap.capturedIds.includes('mew'),
      `Expected Mew to be captured from rear crest, got: ${JSON.stringify(finalSnap.capturedIds)}`
    );
    assert(
      fs.existsSync(FINAL_MP4),
      'Failed to produce MP4 playtest recording for Video QA Sub-agent!'
    );

    console.log('✅ PHASE 3 HARD PHYSICS INVARIANTS PASSED — READY FOR VIDEO QA SUB-AGENT!');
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
