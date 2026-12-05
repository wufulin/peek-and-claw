import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const PORT = 5180;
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
    await page.waitForFunction(() => Boolean(window.__PEEK_CLAW__), null, {
      timeout: 10000,
    });

    // Give textures & GPU shader warm-up a moment before timing & screenshots
    await page.waitForTimeout(800);

    // 1) Verify Phase 1 stabilization & FPS metrics remain rock solid with Phase 2 visuals
    await page.evaluate(() => {
      window.__PEEK_CLAW__.setTheme('pokemon');
      window.__PEEK_CLAW__.setDummyNoiseAmplitude(0.9);
      window.__PEEK_CLAW__.resetJitterWindow();
    });
    await page.waitForTimeout(2200);

    const staticMetrics = await page.evaluate(() =>
      window.__PEEK_CLAW__.getMetrics()
    );

    // 2) Multi-angle screenshots for Dream Loop visual inspection
    const capturePose = async (name, x, y, z, hidePip = false) => {
      await page.evaluate(
        ([px, py, pz, hide]) => {
          window.__PEEK_CLAW__.setPipVisible(!hide);
          window.__PEEK_CLAW__.setManualHeadPose(px, py, pz);
        },
        [x, y, z, hidePip]
      );
      await page.waitForTimeout(260);
      const metrics = await page.evaluate(() =>
        window.__PEEK_CLAW__.getMetrics()
      );
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, `phase2-${name}.png`),
      });
      return metrics;
    };

    const centerM = await capturePose('center', 0, 0, 56, false);
    const leftM = await capturePose('left', -18, 0, 56, true);
    const rightM = await capturePose('right', 18, 0, 56, true);
    const upM = await capturePose('up', 0, 10, 56, true);
    const closerM = await capturePose('closeup', 0, -1.5, 32, true);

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
        closeup: {
          x: Number(closerM.anchorScreenX.toFixed(1)),
          y: Number(closerM.anchorScreenY.toFixed(1)),
        },
      },
      consoleErrors: errors,
      screenshots: [
        'artifacts/phase2-center.png',
        'artifacts/phase2-left.png',
        'artifacts/phase2-right.png',
        'artifacts/phase2-up.png',
        'artifacts/phase2-closeup.png',
      ],
    };

    console.log('=== PHASE 2 VERIFICATION REPORT ===');
    console.log(JSON.stringify(report, null, 2));

    assert(errors.length === 0, `Expected 0 runtime errors, got: ${errors.join('; ')}`);
    assert(
      staticMetrics.filteredJitterPx < 1.0,
      `Stabilized static jitter must be < 1.0px, got ${staticMetrics.filteredJitterPx.toFixed(2)}px`
    );
    assert(
      staticMetrics.fps >= 30,
      `Expected smooth rendering (>=30 FPS), got ${staticMetrics.fps.toFixed(1)} FPS`
    );

    const leftDeltaX = centerM.anchorScreenX - leftM.anchorScreenX;
    const rightDeltaX = rightM.anchorScreenX - centerM.anchorScreenX;
    assert(leftDeltaX > 45 && rightDeltaX > 45, 'Off-axis horizontal parallax regression');
    assert(Math.abs(leftDeltaX - rightDeltaX) < 3.0, 'Horizontal parallax symmetry regression');

    console.log('✅ PHASE 2 TECHNICAL REGRESSION CHECKS PASSED — READY FOR VISUAL JUDGE!');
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
