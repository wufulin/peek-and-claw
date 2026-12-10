import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import {
  assert,
  driveGantryTo,
  findChromeExecutable,
  findFfmpeg,
  makeContactSheet,
  startViteServer,
  transcodeToMp4,
  waitForPhase,
  waitForServer,
} from './lib/e2e-utils.mjs';

const PORT = 5194;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const OUT_DIR = path.resolve(process.cwd(), 'artifacts/pile-p4');
const VIDEO_TMP_AI = path.join(OUT_DIR, 'video-tmp-ai');
const VIDEO_TMP_P1 = path.join(OUT_DIR, 'video-tmp-p1');
const VIDEO_TMP_P2 = path.join(OUT_DIR, 'video-tmp-p2');
const AI_MP4 = path.join(OUT_DIR, 'playtest-ai.mp4');
const PVP_MP4 = path.join(OUT_DIR, 'playtest-pvp.mp4');
const FINAL_MP4 = path.join(OUT_DIR, 'playtest.mp4');
const CONTACT_SHEET = path.join(OUT_DIR, 'contact-sheet-p4.png');

async function waitForRaceStatus(page, targetStatus, timeoutMs = 22000) {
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

async function getExposedTarget(page, preferredSpecies = null) {
  return page.evaluate((species) => {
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
      const m = valid.find((c) => c.speciesId === species);
      if (m) return m;
    }
    return valid.find((c) => c.speciesId !== 'caramel_capybara') ?? valid[0] ?? exposed[0] ?? null;
  }, preferredSpecies);
}

function hstackImages(leftPng, rightPng, outPng) {
  const ffmpeg = findFfmpeg();
  execFileSync(
    ffmpeg,
    [
      '-y',
      '-i',
      leftPng,
      '-i',
      rightPng,
      '-filter_complex',
      '[0:v]scale=960:540[l];[1:v]scale=960:540[r];[l][r]hstack=inputs=2[v]',
      '-map',
      '[v]',
      outPng,
    ],
    { stdio: 'pipe' }
  );
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const d of [VIDEO_TMP_AI, VIDEO_TMP_P1, VIDEO_TMP_P2]) {
    fs.rmSync(d, { recursive: true, force: true });
    fs.mkdirSync(d, { recursive: true });
  }

  const vite = startViteServer(PORT);
  let browser;

  try {
    await waitForServer(`${BASE_URL}/`);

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

    const errors = [];

    // ==================== ACT 1 (P4-B01): Full 30s Pro AI Race ====================
    const aiCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
      recordVideo: { dir: VIDEO_TMP_AI, size: { width: 1280, height: 720 } },
    });
    const aiPage = await aiCtx.newPage();
    aiPage.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`[AI] console.error: ${msg.text()}`);
    });
    aiPage.on('pageerror', (err) => {
      errors.push(`[AI] pageerror: ${err.message}`);
    });

    await aiPage.goto(`${BASE_URL}/?source=dummy-static`, { waitUntil: 'networkidle' });
    await aiPage.waitForFunction(
      () => Boolean(window.__PEEK_CLAW__ && window.__PEEK_CLAW__.isPhysicsReady()),
      null,
      { timeout: 15000 }
    );
    await aiPage.evaluate(() => {
      window.__PEEK_CLAW__.setTheme('fluffyland');
      window.__PEEK_CLAW__.setPipVisible(false);
      window.__PEEK_CLAW__.setHudCollapsed({ top: true, bottom: true });
      window.__PEEK_CLAW__.setManualHeadPose(10.0, 4.2, 52);
      window.__PEEK_CLAW__.startAiRace({
        durationSec: 30,
        laserGuide: false,
        difficulty: 'pro',
        seed: 20261208,
      });
    });

    await waitForRaceStatus(aiPage, 'RACING', 8000);
    await aiPage.waitForTimeout(350);

    const expectedPlushCount = await aiPage.evaluate(
      () => window.__PEEK_CLAW__.getClawSnapshot().plushStates.length
    );

    const aiRaceFpsSamples = [];
    let maxRivalProngAngleDiffRad = 0;
    let rivalPlushCountObserved = 0;
    let aiLiveShotTaken = false;

    const sampleAiTelemetry = async () => {
      const t = await aiPage.evaluate(() => {
        const m = window.__PEEK_CLAW__.getMetrics();
        const stats = window.__PEEK_CLAW__.getRenderStats();
        const rSnap = window.__PEEK_CLAW__.getRivalSnapshot();
        const rVis = window.__PEEK_CLAW__.getRivalVisualProngAngles();
        let diff = 0;
        if (rSnap && rVis) {
          for (let i = 0; i < 3; i++) {
            const d = Math.abs((rSnap.prongAngles[i] ?? 0) - (rVis[i] ?? 0));
            if (d > diff) diff = d;
          }
        }
        return {
          fps: m.fps,
          calls: stats.calls,
          rivalLive: window.__PEEK_CLAW__.isRivalBayLive(),
          rivalPlushCount: rSnap?.plushStates?.length ?? 0,
          prongDiff: diff,
        };
      });
      aiRaceFpsSamples.push(t.fps);
      if (t.prongDiff > maxRivalProngAngleDiffRad) {
        maxRivalProngAngleDiffRad = t.prongDiff;
      }
      if (t.rivalPlushCount > rivalPlushCountObserved) {
        rivalPlushCountObserved = t.rivalPlushCount;
      }
      return t;
    };

    const initialAiSample = await sampleAiTelemetry();

    // Player plays 3 aimed grabs against Pro AI across the real 30s sprint
    const preferredOrder = ['honey_bear', 'seasalt_penguin', 'cream_bunny', 'nebula_unicorn'];
    for (let round = 0; round < preferredOrder.length; round++) {
      const rs = await aiPage.evaluate(() => window.__PEEK_CLAW__.getRaceSnapshot());
      if (rs.status !== 'RACING' || rs.remainingSec < 4.5) break;

      const target = await getExposedTarget(aiPage, preferredOrder[round]);
      if (!target) break;
      await driveGantryTo(aiPage, target.com.x, target.com.z);
      await aiPage.waitForTimeout(360);
      await aiPage.evaluate(() => window.__PEEK_CLAW__.dropClaw());
      await waitForPhase(aiPage, ['LIFTING', 'IDLE'], 9000);
      await aiPage.waitForTimeout(350);
      await sampleAiTelemetry();
      if (!aiLiveShotTaken) {
        await aiPage.screenshot({ path: path.join(OUT_DIR, 'p4-ai-race-live.png') });
        aiLiveShotTaken = true;
      }
      await waitForPhase(aiPage, 'IDLE', 15000);
      await sampleAiTelemetry();
    }

    // Wait for natural 30s finish (plus any overtime)
    const aiFin = await waitForRaceStatus(aiPage, 'FINISHED', 35000);
    await aiPage.waitForTimeout(400);
    await aiPage.screenshot({ path: path.join(OUT_DIR, 'p4-ai-race-result.png') });
    await aiPage.waitForTimeout(1200);

    const aiRaceMeanFps =
      aiRaceFpsSamples.reduce((s, v) => s + v, 0) /
      Math.max(1, aiRaceFpsSamples.length);

    const aiVideoObj = aiPage.video();
    await aiCtx.close();
    const aiWebm = aiVideoObj ? await aiVideoObj.path() : null;
    if (aiWebm && fs.existsSync(aiWebm)) {
      transcodeToMp4(aiWebm, AI_MP4);
    }

    // ==================== ACT 2 (P4-B02): Dual-Browser Online 1v1 PvP + Rematch ====================
    const ctxP1 = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
      recordVideo: { dir: VIDEO_TMP_P1, size: { width: 1280, height: 720 } },
    });
    const ctxP2 = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
      recordVideo: { dir: VIDEO_TMP_P2, size: { width: 1280, height: 720 } },
    });
    const pageP1 = await ctxP1.newPage();
    const pageP2 = await ctxP2.newPage();

    for (const [label, pg] of [
      ['P1', pageP1],
      ['P2', pageP2],
    ]) {
      pg.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(`[${label}] console.error: ${msg.text()}`);
      });
      pg.on('pageerror', (err) => {
        errors.push(`[${label}] pageerror: ${err.message}`);
      });
    }

    await Promise.all([
      pageP1.goto(
        `${BASE_URL}/?source=dummy-static&name=${encodeURIComponent('房主绒绒')}`,
        { waitUntil: 'networkidle' }
      ),
      pageP2.goto(
        `${BASE_URL}/?source=dummy-static&name=${encodeURIComponent('奶油对手')}`,
        { waitUntil: 'networkidle' }
      ),
    ]);
    await Promise.all([
      pageP1.waitForFunction(
        () => Boolean(window.__PEEK_CLAW__ && window.__PEEK_CLAW__.isPhysicsReady()),
        null,
        { timeout: 15000 }
      ),
      pageP2.waitForFunction(
        () => Boolean(window.__PEEK_CLAW__ && window.__PEEK_CLAW__.isPhysicsReady()),
        null,
        { timeout: 15000 }
      ),
    ]);
    await Promise.all([
      pageP1.evaluate(() => {
        window.__PEEK_CLAW__.setTheme('fluffyland');
        window.__PEEK_CLAW__.setPipVisible(false);
        window.__PEEK_CLAW__.setHudCollapsed({ top: true, bottom: true });
        window.__PEEK_CLAW__.setManualHeadPose(9.5, 4.2, 52);
      }),
      pageP2.evaluate(() => {
        window.__PEEK_CLAW__.setTheme('fluffyland');
        window.__PEEK_CLAW__.setPipVisible(false);
        window.__PEEK_CLAW__.setHudCollapsed({ top: true, bottom: true });
        window.__PEEK_CLAW__.setManualHeadPose(9.5, 4.2, 52);
      }),
    ]);

    // P1 creates 4-char room (30s) -> P2 joins via invite URL
    await pageP1.click('#btn-open-race');
    await pageP1.waitForFunction(
      () => Boolean(window.__PEEK_CLAW__.getRaceSnapshot().online.roomCode),
      null,
      { timeout: 6000 }
    );
    await pageP1.click('[data-dur="30"]');
    await pageP1.waitForTimeout(250);
    const roomCode = await pageP1.evaluate(
      () => window.__PEEK_CLAW__.getRaceSnapshot().online.roomCode
    );

    await pageP2.goto(
      `${BASE_URL}/?source=dummy-static&name=${encodeURIComponent('奶油对手')}&room=${roomCode}`,
      { waitUntil: 'networkidle' }
    );
    await pageP2.waitForFunction(
      () =>
        Boolean(
          window.__PEEK_CLAW__ &&
            window.__PEEK_CLAW__.isPhysicsReady() &&
            window.__PEEK_CLAW__.getRaceSnapshot().online.mySlot === 'p2'
        ),
      null,
      { timeout: 15000 }
    );
    await pageP2.evaluate(() => {
      window.__PEEK_CLAW__.setTheme('fluffyland');
      window.__PEEK_CLAW__.setPipVisible(false);
      window.__PEEK_CLAW__.setHudCollapsed({ top: true, bottom: true });
      window.__PEEK_CLAW__.setManualHeadPose(9.5, 4.2, 52);
    });
    await pageP1.waitForFunction(
      () => window.__PEEK_CLAW__.getRaceSnapshot().online.p2Connected === true,
      null,
      { timeout: 6000 }
    );
    await pageP1.waitForTimeout(300);

    // Host starts online match -> both enter RACING with identical authoritative layoutHash!
    await pageP1.click('#btn-start-online-race');
    await Promise.all([
      waitForRaceStatus(pageP1, 'RACING', 8000),
      waitForRaceStatus(pageP2, 'RACING', 8000),
    ]);
    await pageP1.waitForTimeout(250);

    const [p1InitialHash, p2InitialHash, p1RivalLive, p2RivalLive] =
      await Promise.all([
        pageP1.evaluate(() => window.__PEEK_CLAW__.getLayoutHash()),
        pageP2.evaluate(() => window.__PEEK_CLAW__.getLayoutHash()),
        pageP1.evaluate(() => window.__PEEK_CLAW__.isRivalBayLive()),
        pageP2.evaluate(() => window.__PEEK_CLAW__.isRivalBayLive()),
      ]);

    // Round 1 simultaneous grabs across both browsers!
    const [t1, t2] = await Promise.all([
      getExposedTarget(pageP1, 'honey_bear'),
      getExposedTarget(pageP2, 'cream_bunny'),
    ]);
    await Promise.all([
      driveGantryTo(pageP1, t1.com.x, t1.com.z),
      driveGantryTo(pageP2, t2.com.x, t2.com.z),
    ]);
    await pageP1.waitForTimeout(380);
    await Promise.all([
      pageP1.evaluate(() => window.__PEEK_CLAW__.dropClaw()),
      pageP2.evaluate(() => window.__PEEK_CLAW__.dropClaw()),
    ]);
    await Promise.all([
      waitForPhase(pageP1, ['LIFTING', 'IDLE'], 9000),
      waitForPhase(pageP2, ['LIFTING', 'IDLE'], 9000),
    ]);
    await pageP1.waitForTimeout(380);

    const p1LivePng = path.join(OUT_DIR, 'p4-pvp-p1-live.png');
    const p2LivePng = path.join(OUT_DIR, 'p4-pvp-p2-live.png');
    await Promise.all([
      pageP1.screenshot({ path: p1LivePng }),
      pageP2.screenshot({ path: p2LivePng }),
    ]);
    hstackImages(p1LivePng, p2LivePng, path.join(OUT_DIR, 'p4-pvp-split-live.png'));

    const [p1RivalMirrorCount, p2RivalMirrorCount, p1DrawStats, p2DrawStats] =
      await Promise.all([
        pageP1.evaluate(
          () => window.__PEEK_CLAW__.getRivalSnapshot()?.plushStates?.length ?? 0
        ),
        pageP2.evaluate(
          () => window.__PEEK_CLAW__.getRivalSnapshot()?.plushStates?.length ?? 0
        ),
        pageP1.evaluate(() => window.__PEEK_CLAW__.getRenderStats()),
        pageP2.evaluate(() => window.__PEEK_CLAW__.getRenderStats()),
      ]);

    await Promise.all([
      waitForPhase(pageP1, 'IDLE', 15000),
      waitForPhase(pageP2, 'IDLE', 15000),
    ]);

    // Round 2 simultaneous grabs!
    const [t1b, t2b] = await Promise.all([
      getExposedTarget(pageP1, 'seasalt_penguin'),
      getExposedTarget(pageP2, 'yuzu_duck'),
    ]);
    await Promise.all([
      driveGantryTo(pageP1, t1b.com.x, t1b.com.z),
      driveGantryTo(pageP2, t2b.com.x, t2b.com.z),
    ]);
    await pageP1.waitForTimeout(350);
    await Promise.all([
      pageP1.evaluate(() => window.__PEEK_CLAW__.dropClaw()),
      pageP2.evaluate(() => window.__PEEK_CLAW__.dropClaw()),
    ]);
    await Promise.all([
      waitForPhase(pageP1, 'IDLE', 15000),
      waitForPhase(pageP2, 'IDLE', 15000),
    ]);

    // Fast-forward remaining clock to 1.5s & let P1 perform a buzzer-beater grab into OVERTIME -> FINISHED
    const tFeatured = await getExposedTarget(pageP1, 'nebula_unicorn');
    if (tFeatured) {
      await driveGantryTo(pageP1, tFeatured.com.x, tFeatured.com.z);
    }
    await pageP1.evaluate(() => window.__PEEK_CLAW__.setRaceRemainingSec(1.2));
    await pageP1.waitForTimeout(200);
    await pageP1.evaluate(() => window.__PEEK_CLAW__.dropClaw());

    const [p1Fin, p2Fin] = await Promise.all([
      waitForRaceStatus(pageP1, 'FINISHED', 20000),
      waitForRaceStatus(pageP2, 'FINISHED', 20000),
    ]);
    await pageP1.waitForTimeout(400);

    const p1ResPng = path.join(OUT_DIR, 'p4-pvp-p1-result.png');
    const p2ResPng = path.join(OUT_DIR, 'p4-pvp-p2-result.png');
    await Promise.all([
      pageP1.screenshot({ path: p1ResPng }),
      pageP2.screenshot({ path: p2ResPng }),
    ]);
    hstackImages(p1ResPng, p2ResPng, path.join(OUT_DIR, 'p4-pvp-split-result.png'));

    const [p1Net, p2Net] = await Promise.all([
      pageP1.evaluate(() => window.__PEEK_CLAW__.getNetSyncStats()),
      pageP2.evaluate(() => window.__PEEK_CLAW__.getNetSyncStats()),
    ]);

    // Synchronized Rematch -> verify BOTH get the exact same BRAND-NEW layoutHash!
    const oldSeed = p1Fin.matchSeed;
    await pageP2.click('#btn-race-rematch');
    await pageP1.waitForFunction(
      () => window.__PEEK_CLAW__.getRaceSnapshot().online.rivalRematchReady === true,
      null,
      { timeout: 6000 }
    );
    await pageP1.click('#btn-race-rematch');

    const [p1Rematch, p2Rematch] = await Promise.all([
      waitForRaceStatus(pageP1, 'COUNTDOWN', 8000),
      waitForRaceStatus(pageP2, 'COUNTDOWN', 8000),
    ]);
    await pageP1.waitForTimeout(350);
    const [p1RematchHash, p2RematchHash] = await Promise.all([
      pageP1.evaluate(() => window.__PEEK_CLAW__.getLayoutHash()),
      pageP2.evaluate(() => window.__PEEK_CLAW__.getLayoutHash()),
    ]);

    const p1RemPng = path.join(OUT_DIR, 'p4-pvp-p1-rematch.png');
    const p2RemPng = path.join(OUT_DIR, 'p4-pvp-p2-rematch.png');
    await Promise.all([
      pageP1.screenshot({ path: p1RemPng }),
      pageP2.screenshot({ path: p2RemPng }),
    ]);
    hstackImages(p1RemPng, p2RemPng, path.join(OUT_DIR, 'p4-pvp-split-rematch.png'));

    const [m1, m2] = await Promise.all([
      pageP1.evaluate(() => window.__PEEK_CLAW__.getMetrics()),
      pageP2.evaluate(() => window.__PEEK_CLAW__.getMetrics()),
    ]);

    const v1Obj = pageP1.video();
    const v2Obj = pageP2.video();
    await ctxP1.close();
    await ctxP2.close();

    const webm1 = v1Obj ? await v1Obj.path() : null;
    const webm2 = v2Obj ? await v2Obj.path() : null;
    const ffmpeg = findFfmpeg();

    if (webm1 && webm2 && fs.existsSync(webm1) && fs.existsSync(webm2)) {
      execFileSync(
        ffmpeg,
        [
          '-y',
          '-ss',
          '3',
          '-i',
          webm1,
          '-ss',
          '3',
          '-i',
          webm2,
          '-filter_complex',
          '[0:v]scale=640:360[left];[1:v]scale=640:360[right];[left][right]hstack=inputs=2,pad=1280:720:0:180:color=0x0b1526[v]',
          '-map',
          '[v]',
          '-c:v',
          'libx264',
          '-pix_fmt',
          'yuv420p',
          '-crf',
          '22',
          '-movflags',
          '+faststart',
          PVP_MP4,
        ],
        { stdio: 'pipe' }
      );
    }

    // Concatenate AI Race MP4 + Split-Screen Online PvP MP4 into unified playtest.mp4 & contact sheet
    let finalMp4Ok = false;
    let sheetOk = false;
    if (fs.existsSync(AI_MP4) && fs.existsSync(PVP_MP4)) {
      const concatListPath = path.join(OUT_DIR, 'concat-list.txt');
      fs.writeFileSync(
        concatListPath,
        `file '${AI_MP4.replace(/'/g, "'\\''")}'\nfile '${PVP_MP4.replace(/'/g, "'\\''")}'\n`
      );
      execFileSync(
        ffmpeg,
        [
          '-y',
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          concatListPath,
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
      fs.rmSync(concatListPath, { force: true });
      finalMp4Ok = fs.existsSync(FINAL_MP4);
      if (finalMp4Ok) {
        // Sample 15 evenly spaced gameplay frames across both AI Race & Dual-Browser Online PvP (skipping initial boot)
        execFileSync(
          ffmpeg,
          [
            '-y',
            '-ss',
            '3',
            '-i',
            FINAL_MP4,
            '-vf',
            'fps=0.22,scale=420:-1,tile=5x3',
            '-frames:v',
            '1',
            CONTACT_SHEET,
          ],
          { stdio: 'pipe' }
        );
        sheetOk = fs.existsSync(CONTACT_SHEET);
      }
    }

    const scoreSyncConsistent =
      p1Fin.me.count === p2Fin.rival.count &&
      p1Fin.rival.count === p2Fin.me.count &&
      p1Fin.me.rarityScore === p2Fin.rival.rarityScore &&
      ((p1Fin.winner === 'me' && p2Fin.winner === 'rival') ||
        (p1Fin.winner === 'rival' && p2Fin.winner === 'me') ||
        (p1Fin.winner === 'draw' && p2Fin.winner === 'draw'));

    const report = {
      'P4-B01': {
        passed:
          errors.length === 0 &&
          initialAiSample.rivalLive &&
          rivalPlushCountObserved === expectedPlushCount &&
          maxRivalProngAngleDiffRad <= 0.03 &&
          aiRaceMeanFps >= 50 &&
          initialAiSample.calls <= 700 &&
          aiFin.me.attempts >= 3 &&
          aiFin.rival.attempts >= 2 &&
          aiFin.me.count + aiFin.rival.count >= 1,
        aiRaceMeanFps: Number(aiRaceMeanFps.toFixed(1)),
        aiRaceDrawCalls: initialAiSample.calls,
        rivalLive: initialAiSample.rivalLive,
        rivalPlushCount: rivalPlushCountObserved,
        expectedPlushCount,
        maxRivalProngAngleDiffRad: Number(maxRivalProngAngleDiffRad.toFixed(5)),
        me: {
          attempts: aiFin.me.attempts,
          count: aiFin.me.count,
          rarityScore: aiFin.me.rarityScore,
        },
        rival: {
          name: aiFin.rival.name,
          attempts: aiFin.rival.attempts,
          count: aiFin.rival.count,
          rarityScore: aiFin.rival.rarityScore,
        },
        winner: aiFin.winner,
      },
      'P4-B02': {
        passed:
          errors.length === 0 &&
          p1InitialHash.length === 8 &&
          p1InitialHash === p2InitialHash &&
          p1RivalLive &&
          p2RivalLive &&
          p1RivalMirrorCount === expectedPlushCount &&
          p2RivalMirrorCount === expectedPlushCount &&
          p1Net.maxStatePacketBytes > 0 &&
          p1Net.maxStatePacketBytes <= 6144 &&
          p2Net.maxStatePacketBytes > 0 &&
          p2Net.maxStatePacketBytes <= 6144 &&
          scoreSyncConsistent &&
          p1Rematch.matchSeed === p2Rematch.matchSeed &&
          p1Rematch.matchSeed !== oldSeed &&
          p1RematchHash.length === 8 &&
          p1RematchHash === p2RematchHash &&
          p1RematchHash !== p1InitialHash,
        roomCode,
        initialLayoutHashP1: p1InitialHash,
        initialLayoutHashP2: p2InitialHash,
        rematchLayoutHashP1: p1RematchHash,
        rematchLayoutHashP2: p2RematchHash,
        p1RivalMirrorCount,
        p2RivalMirrorCount,
        p1MaxPacketBytes: p1Net.maxStatePacketBytes,
        p2MaxPacketBytes: p2Net.maxStatePacketBytes,
        p1DrawCalls: p1DrawStats.calls,
        p2DrawCalls: p2DrawStats.calls,
        p1Fps: Number(m1.fps.toFixed(1)),
        p2Fps: Number(m2.fps.toFixed(1)),
        scoreSyncConsistent,
        p1Score: { count: p1Fin.me.count, rarityScore: p1Fin.me.rarityScore, winner: p1Fin.winner },
        p2Score: { count: p2Fin.me.count, rarityScore: p2Fin.me.rarityScore, winner: p2Fin.winner },
      },
      errors,
      artifacts: {
        aiMp4: fs.existsSync(AI_MP4) ? 'artifacts/pile-p4/playtest-ai.mp4' : null,
        pvpMp4: fs.existsSync(PVP_MP4) ? 'artifacts/pile-p4/playtest-pvp.mp4' : null,
        mp4: finalMp4Ok ? 'artifacts/pile-p4/playtest.mp4' : null,
        contactSheet: sheetOk ? 'artifacts/pile-p4/contact-sheet-p4.png' : null,
      },
    };

    fs.writeFileSync(
      path.join(OUT_DIR, 'e2e-report.json'),
      JSON.stringify(report, null, 2)
    );

    console.log('=== PHASE 4 BROWSER E2E REPORT ===');
    console.log(JSON.stringify(report, null, 2));

    assert(report['P4-B01'].passed, `P4-B01 failed: ${JSON.stringify(report['P4-B01'])}`);
    assert(report['P4-B02'].passed, `P4-B02 failed: ${JSON.stringify(report['P4-B02'])}`);
    assert(finalMp4Ok && sheetOk, 'Failed to produce playtest.mp4 or contact-sheet-p4.png');

    console.log('\n✅ ALL PHASE 4 BROWSER E2E CHECKS PASSED!');
  } finally {
    if (browser) await browser.close();
    vite.stop();
    for (const d of [VIDEO_TMP_AI, VIDEO_TMP_P1, VIDEO_TMP_P2]) {
      fs.rmSync(d, { recursive: true, force: true });
    }
    if (vite.getStderr().trim()) {
      console.error('Vite stderr:', vite.getStderr().trim());
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
