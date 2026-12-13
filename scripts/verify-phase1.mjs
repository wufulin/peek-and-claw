import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { ensureSoloCredit } from './lib/e2e-utils.mjs';

const PORT = 5179;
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
      // server not ready yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for Vite server at ${url}`);
}

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function main() {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });

  const vite = spawn(
    'pnpm',
    ['exec', 'vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
    {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    }
  );

  let viteErr = '';
  vite.stderr.on('data', (chunk) => {
    viteErr += chunk.toString();
  });

  let browser;
  try {
    await waitForServer(`http://127.0.0.1:${PORT}/`);

    const executablePath = findChromeExecutable();
    browser = await chromium.launch({
      headless: true,
      executablePath,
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
    await page.waitForFunction(() => Boolean(window.__PEEK_CLAW__), null, {
      timeout: 10000,
    });

    // Wait ~2.2s in dummy-static mode with realistic noisy sensor tremor
    await page.evaluate(() => {
      // Amplitude 0.90cm produces realistic ~5.5-7.5px raw tremor at mid-depth (similar to raw webcam)
      window.__PEEK_CLAW__.setDummyNoiseAmplitude(0.9);
      window.__PEEK_CLAW__.resetJitterWindow();
    });
    await page.waitForTimeout(2200);

    const staticMetrics = await page.evaluate(() =>
      window.__PEEK_CLAW__.getMetrics()
    );

    // Capture off-axis deterministic perspectives
    const capturePose = async (name, x, y, z) => {
      await page.evaluate(
        ([px, py, pz]) => {
          window.__PEEK_CLAW__.setManualHeadPose(px, py, pz);
        },
        [x, y, z]
      );
      await page.waitForTimeout(180);
      const metrics = await page.evaluate(() =>
        window.__PEEK_CLAW__.getMetrics()
      );
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, `phase1-${name}.png`),
      });
      return metrics;
    };

    const centerM = await capturePose('center', 0, 0, 56);
    const leftM = await capturePose('left', -18, 0, 56);
    const rightM = await capturePose('right', 18, 0, 56);
    const upM = await capturePose('up', 0, 10, 56);
    const closerM = await capturePose('closer', 0, 0, 34);

    // Verify both input paths on the same credit.
    await ensureSoloCredit(page);
    const snapshot = () => page.evaluate(() => window.__PEEK_CLAW__.getClawSnapshot());
    const beforeMove = await snapshot();
    await page.keyboard.down('KeyD');
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(300);
    await page.keyboard.up('KeyD');
    await page.keyboard.up('KeyW');
    const afterKeys = await snapshot();
    assert(afterKeys.clawX > beforeMove.clawX && afterKeys.clawZ < beforeMove.clawZ,
      'Diagonal keyboard input must move the gantry on both axes');

    const stick = await page.locator('#stick').boundingBox();
    const x = stick.x + stick.width / 2;
    const y = stick.y + stick.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - stick.width, y);
    await page.waitForTimeout(300);
    await page.mouse.up();
    const released = await snapshot();
    assert(released.clawX < afterKeys.clawX, 'Dragging beyond the stick must keep steering');
    await page.waitForTimeout(200);
    assert((await snapshot()).clawX === released.clawX, 'Releasing the stick must stop the gantry');

    const report = {
      fps: Number(staticMetrics.fps.toFixed(1)),
      rawJitterPx: Number(staticMetrics.rawJitterPx.toFixed(2)),
      filteredJitterPx: Number(staticMetrics.filteredJitterPx.toFixed(2)),
      parallax: {
        center: {
          x: Number(centerM.anchorScreenX.toFixed(1)),
          y: Number(centerM.anchorScreenY.toFixed(1)),
        },
        left: {
          x: Number(leftM.anchorScreenX.toFixed(1)),
          y: Number(leftM.anchorScreenY.toFixed(1)),
        },
        right: {
          x: Number(rightM.anchorScreenX.toFixed(1)),
          y: Number(rightM.anchorScreenY.toFixed(1)),
        },
        up: {
          x: Number(upM.anchorScreenX.toFixed(1)),
          y: Number(upM.anchorScreenY.toFixed(1)),
        },
        closer: {
          x: Number(closerM.anchorScreenX.toFixed(1)),
          y: Number(closerM.anchorScreenY.toFixed(1)),
        },
      },
      consoleErrors: errors,
      screenshots: [
        'artifacts/phase1-center.png',
        'artifacts/phase1-left.png',
        'artifacts/phase1-right.png',
        'artifacts/phase1-up.png',
        'artifacts/phase1-closer.png',
      ],
    };

    console.log('=== PHASE 1 VERIFICATION REPORT ===');
    console.log(JSON.stringify(report, null, 2));

    assert(errors.length === 0, `Expected 0 runtime errors, got: ${errors.join('; ')}`);
    assert(
      staticMetrics.rawJitterPx > 2.0,
      `Raw simulated jitter too small (${staticMetrics.rawJitterPx.toFixed(2)}px) — test signal invalid`
    );
    assert(
      staticMetrics.filteredJitterPx < 1.0,
      `Stabilized static jitter must be < 1.0px, got ${staticMetrics.filteredJitterPx.toFixed(2)}px`
    );
    assert(
      staticMetrics.fps >= 30,
      `Expected smooth headless rendering (>=30 FPS), got ${staticMetrics.fps.toFixed(1)} FPS`
    );

    // Verify off-axis window parallax physics:
    // Eye leans LEFT -> deep point behind glass shifts LEFT on screen (smaller X)
    const leftDeltaX = centerM.anchorScreenX - leftM.anchorScreenX;
    const rightDeltaX = rightM.anchorScreenX - centerM.anchorScreenX;
    assert(
      leftDeltaX > 40,
      `Left peek parallax direction/magnitude wrong: deltaX=${leftDeltaX.toFixed(1)}px`
    );
    assert(
      rightDeltaX > 40,
      `Right peek parallax direction/magnitude wrong: deltaX=${rightDeltaX.toFixed(1)}px`
    );
    assert(
      Math.abs(leftDeltaX - rightDeltaX) < 3.0,
      `Left/Right parallax should be symmetric: left=${leftDeltaX.toFixed(1)}px vs right=${rightDeltaX.toFixed(1)}px`
    );

    // Eye moves UP -> deep point shifts toward top of window (smaller screen Y)
    const upDeltaY = centerM.anchorScreenY - upM.anchorScreenY;
    assert(
      upDeltaY > 25,
      `Upward peek parallax direction/magnitude wrong: deltaY=${upDeltaY.toFixed(1)}px`
    );

    // Depth projects around the glass centre, which sits above the control deck.
    const glassCenter = await page.locator('.bezel').evaluate(el => {
      const rect = el.getBoundingClientRect();
      return rect.top + rect.height / 2;
    });
    const distFromCenterFar = Math.abs(centerM.anchorScreenY - glassCenter);
    const distFromCenterNear = Math.abs(closerM.anchorScreenY - glassCenter);
    assert(
      Math.abs(distFromCenterFar - distFromCenterNear) > 10,
      `Z-axis depth scaling had no measurable effect: far=${distFromCenterFar.toFixed(1)}px vs near=${distFromCenterNear.toFixed(1)}px`
    );

    console.log('✅ ALL PHASE 1 AUTOMATED CHECKS PASSED!');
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
