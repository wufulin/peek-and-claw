import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

export function findChromeExecutable() {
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

export async function waitForServer(url, timeoutMs = 15000) {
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

export function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

export function startViteServer(port) {
  const vite = spawn(
    'pnpm',
    ['exec', 'vite', '--port', String(port), '--strictPort', '--host', '127.0.0.1'],
    { stdio: ['ignore', 'pipe', 'pipe'], env: process.env }
  );
  let stderr = '';
  vite.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });
  return {
    proc: vite,
    getStderr: () => stderr,
    stop: () => vite.kill('SIGTERM'),
  };
}

export async function launchHeadlessChrome(extraArgs = []) {
  return chromium.launch({
    headless: true,
    executablePath: findChromeExecutable(),
    args: [
      '--use-gl=angle',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--autoplay-policy=no-user-gesture-required',
      '--no-sandbox',
      ...extraArgs,
    ],
  });
}

export async function ensureSoloCredit(page) {
  await page.waitForFunction(() =>
    !document.querySelector('#stick').disabled || !document.querySelector('#insert-coin').disabled
  );
  if (await page.isEnabled('#stick')) return;
  // The first click on an empty wallet claims free tokens.
  if ((await page.textContent('#credits')) === '00') await page.click('#insert-coin');
  await page.click('#insert-coin');
  await page.waitForFunction(() => !document.querySelector('#stick').disabled);
}

export async function driveGantryTo(page, targetX, targetZ, timeoutMs = 6000) {
  if (await page.evaluate(() => window.__PEEK_CLAW__.getRaceSnapshot().status === 'IDLE')) {
    await ensureSoloCredit(page);
  }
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

export async function waitForPhase(page, targetPhases, timeoutMs = 15000) {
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

export function findFfmpeg() {
  for (const p of ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', 'ffmpeg']) {
    if (p === 'ffmpeg' || fs.existsSync(p)) return p;
  }
  return 'ffmpeg';
}

export function transcodeToMp4(webmPath, mp4Path) {
  if (!webmPath || !fs.existsSync(webmPath)) return false;
  execFileSync(
    findFfmpeg(),
    [
      '-y',
      '-i',
      webmPath,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '22',
      '-movflags',
      '+faststart',
      mp4Path,
    ],
    { stdio: 'pipe' }
  );
  return fs.existsSync(mp4Path);
}

/**
 * Generates a 4x3 tiled contact sheet sampled at 1 fps from an MP4 recording
 * so visual QA sub-agents can inspect motion continuity alongside full keyframes.
 */
export function makeContactSheet(mp4Path, outPngPath, fps = 1, tile = '4x3') {
  if (!mp4Path || !fs.existsSync(mp4Path)) return false;
  execFileSync(
    findFfmpeg(),
    [
      '-y',
      '-i',
      mp4Path,
      '-vf',
      `fps=${fps},scale=420:-1,tile=${tile}`,
      '-frames:v',
      '1',
      outPngPath,
    ],
    { stdio: 'pipe' }
  );
  return fs.existsSync(outPngPath);
}
