import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const PORT = 5184;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const ARTIFACT_DIR = path.resolve(process.cwd(), 'artifacts');
const VIDEO_TMP_P1 = path.join(ARTIFACT_DIR, 'video-tmp-5b-p1');
const VIDEO_TMP_P2 = path.join(ARTIFACT_DIR, 'video-tmp-5b-p2');
const FINAL_MP4 = path.join(ARTIFACT_DIR, 'phase5b-dual-online.mp4');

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

async function waitForClawPhase(page, targetPhases, timeoutMs = 16000) {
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

async function main() {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  fs.rmSync(VIDEO_TMP_P1, { recursive: true, force: true });
  fs.rmSync(VIDEO_TMP_P2, { recursive: true, force: true });
  fs.mkdirSync(VIDEO_TMP_P1, { recursive: true });
  fs.mkdirSync(VIDEO_TMP_P2, { recursive: true });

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

    // Launch TWO completely independent browser contexts (Player 1 Host & Player 2 Guest)!
    const contextP1 = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
      recordVideo: { dir: VIDEO_TMP_P1, size: { width: 1280, height: 720 } },
    });
    const contextP2 = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
      recordVideo: { dir: VIDEO_TMP_P2, size: { width: 1280, height: 720 } },
    });

    const pageP1 = await contextP1.newPage();
    const pageP2 = await contextP2.newPage();

    const errors = [];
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

    // Load BOTH players simultaneously at t=0 so dual-screen WebM streams start in sync
    await Promise.all([
      pageP1.goto(
        `${BASE_URL}/?source=dummy-static&name=${encodeURIComponent('真新镇小智')}`,
        { waitUntil: 'networkidle' }
      ),
      pageP2.goto(
        `${BASE_URL}/?source=dummy-static&name=${encodeURIComponent('洗翠小茂')}`,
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
        window.__PEEK_CLAW__.setTheme('pokemon');
        window.__PEEK_CLAW__.setPipVisible(false);
        window.__PEEK_CLAW__.setManualHeadPose(0, 3.8, 56);
      }),
      pageP2.evaluate(() => {
        window.__PEEK_CLAW__.setTheme('pokemon');
        window.__PEEK_CLAW__.setPipVisible(false);
        window.__PEEK_CLAW__.setManualHeadPose(0, 3.8, 56);
      }),
    ]);
    await pageP1.waitForTimeout(350);

    // === ACT 1: P1 Creates 4-Char Room -> P2 Joins via Invite URL (?room=XXXX) ===
    await pageP1.click('#btn-open-race');
    await pageP1.waitForFunction(
      () => Boolean(window.__PEEK_CLAW__.getRaceSnapshot().online.roomCode),
      null,
      { timeout: 6000 }
    );
    await pageP1.click('[data-dur="30"]');
    await pageP1.waitForTimeout(350);

    const roomCode = await pageP1.evaluate(
      () => window.__PEEK_CLAW__.getRaceSnapshot().online.roomCode
    );
    assert(
      roomCode && /^[A-Z0-9]{4}$/.test(roomCode),
      `Expected valid 4-char room code, got: ${roomCode}`
    );
    await pageP1.screenshot({
      path: path.join(ARTIFACT_DIR, 'phase5b-p1-create.png'),
    });

    // Player 2 opens the shared invite link directly!
    await pageP2.goto(
      `${BASE_URL}/?source=dummy-static&name=${encodeURIComponent('洗翠小茂')}&room=${roomCode}`,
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
      window.__PEEK_CLAW__.setTheme('pokemon');
      window.__PEEK_CLAW__.setPipVisible(false);
      window.__PEEK_CLAW__.setManualHeadPose(0, 3.8, 56);
    });

    // Wait until P1 also sees P2 paired
    await pageP1.waitForFunction(
      () => window.__PEEK_CLAW__.getRaceSnapshot().online.p2Connected === true,
      null,
      { timeout: 6000 }
    );
    await pageP1.waitForTimeout(450);

    await Promise.all([
      pageP1.screenshot({ path: path.join(ARTIFACT_DIR, 'phase5b-p1-paired.png') }),
      pageP2.screenshot({ path: path.join(ARTIFACT_DIR, 'phase5b-p2-joined.png') }),
    ]);

    const p2LobbySnap = await pageP2.evaluate(() =>
      window.__PEEK_CLAW__.getRaceSnapshot()
    );
    assert(
      p2LobbySnap.durationSec === 30 && p2LobbySnap.online.p1Name === '真新镇小智',
      `P2 did not receive Host's room rules/name: ${JSON.stringify(p2LobbySnap)}`
    );

    // === ACT 2: Host Clicks Start -> Both Enter 3-2-1 Countdown & Live 30s Online Race ===
    await pageP1.click('#btn-start-online-race');

    await Promise.all([
      waitForRaceStatus(pageP1, 'RACING', 8000),
      waitForRaceStatus(pageP2, 'RACING', 8000),
    ]);

    const [p1StartSnap, p2StartSnap, p1InitialHash, p2InitialHash] = await Promise.all([
      pageP1.evaluate(() => window.__PEEK_CLAW__.getRaceSnapshot()),
      pageP2.evaluate(() => window.__PEEK_CLAW__.getRaceSnapshot()),
      pageP1.evaluate(() => window.__PEEK_CLAW__.getLayoutHash()),
      pageP2.evaluate(() => window.__PEEK_CLAW__.getLayoutHash()),
    ]);
    assert(
      p1StartSnap.matchSeed === p2StartSnap.matchSeed,
      `Match seed mismatch: P1=${p1StartSnap.matchSeed} vs P2=${p2StartSnap.matchSeed}`
    );
    assert(
      p1InitialHash.length === 8 && p1InitialHash === p2InitialHash,
      `Authoritative host layoutHash mismatch! P1=${p1InitialHash} vs P2=${p2InitialHash}`
    );

    // === ACT 3: Simultaneous Cross-Browser Gameplay! ===
    // Both players lean slightly right to see their neighbor bay + 3D Rival Monitor while grabbing!
    await Promise.all([
      pageP1.evaluate(() => window.__PEEK_CLAW__.setManualHeadPose(9.5, 2.8, 54)),
      pageP2.evaluate(() => window.__PEEK_CLAW__.setManualHeadPose(9.5, 2.8, 54)),
    ]);

    // Round 1 simultaneous grabs on exposed surface plushies!
    const [p1Target1, p2Target1] = await Promise.all([
      getExposedPlushPos(pageP1, 'pikachu', { x: 1.85, z: -9.2 }),
      getExposedPlushPos(pageP2, 'cyndaquil', { x: -3.5, z: -11.5 }),
    ]);

    await Promise.all([
      driveGantryTo(pageP1, p1Target1.x, p1Target1.z),
      driveGantryTo(pageP2, p2Target1.x, p2Target1.z),
    ]);
    await pageP1.waitForTimeout(380);
    await Promise.all([
      pageP1.evaluate(() => window.__PEEK_CLAW__.dropClaw()),
      pageP2.evaluate(() => window.__PEEK_CLAW__.dropClaw()),
    ]);

    await Promise.all([
      waitForClawPhase(pageP1, 'LIFTING', 9000),
      waitForClawPhase(pageP2, 'LIFTING', 9000),
    ]);
    await pageP1.waitForTimeout(420);

    // Capture simultaneous live race screenshots from BOTH players' perspectives!
    await Promise.all([
      pageP1.screenshot({ path: path.join(ARTIFACT_DIR, 'phase5b-p1-live.png') }),
      pageP2.screenshot({ path: path.join(ARTIFACT_DIR, 'phase5b-p2-live.png') }),
    ]);

    await Promise.all([
      waitForClawPhase(pageP1, 'IDLE', 16000),
      waitForClawPhase(pageP2, 'IDLE', 16000),
    ]);

    // Round 2 grabs: P1 grabs exposed Piplup while P2 grabs exposed Eevee!
    const [p1Piplup, p2Eevee] = await Promise.all([
      getExposedPlushPos(pageP1, 'piplup', { x: 6.0, z: -12.0 }),
      getExposedPlushPos(pageP2, 'eevee', { x: -1.5, z: -18.8 }),
    ]);
    await Promise.all([
      driveGantryTo(pageP1, p1Piplup.x, p1Piplup.z),
      driveGantryTo(pageP2, p2Eevee.x, p2Eevee.z),
    ]);
    await pageP1.waitForTimeout(360);
    await Promise.all([
      pageP1.evaluate(() => window.__PEEK_CLAW__.dropClaw()),
      pageP2.evaluate(() => window.__PEEK_CLAW__.dropClaw()),
    ]);
    await Promise.all([
      waitForClawPhase(pageP1, 'IDLE', 16000),
      waitForClawPhase(pageP2, 'IDLE', 16000),
    ]);

    // === ACT 4: Buzzer-Beater Overtime by P1 on Exposed Mew -> Authoritative Dual-Browser Finish ===
    await Promise.all([
      pageP1.evaluate(() => window.__PEEK_CLAW__.setManualHeadPose(0, 4.0, 55)),
      pageP2.evaluate(() => window.__PEEK_CLAW__.setManualHeadPose(0, 4.0, 55)),
    ]);
    const p1Mew = await getExposedPlushPos(pageP1, 'mew', { x: 0.0, z: -27.5 });
    await driveGantryTo(pageP1, p1Mew.x, p1Mew.z);

    while (true) {
      const rs = await pageP1.evaluate(() => window.__PEEK_CLAW__.getRaceSnapshot());
      if (rs.status !== 'RACING' || rs.remainingSec <= 1.8) break;
      await pageP1.waitForTimeout(80);
    }

    await pageP1.evaluate(() => window.__PEEK_CLAW__.dropClaw());

    await Promise.all([
      waitForRaceStatus(pageP1, 'OVERTIME', 6000),
      waitForRaceStatus(pageP2, 'OVERTIME', 6000),
    ]);

    const [p1Fin, p2Fin] = await Promise.all([
      waitForRaceStatus(pageP1, 'FINISHED', 20000),
      waitForRaceStatus(pageP2, 'FINISHED', 20000),
    ]);
    await pageP1.waitForTimeout(500);

    await Promise.all([
      pageP1.screenshot({ path: path.join(ARTIFACT_DIR, 'phase5b-p1-result.png') }),
      pageP2.screenshot({ path: path.join(ARTIFACT_DIR, 'phase5b-p2-result.png') }),
    ]);

    // Hold Podium 2.5s for clear video viewing
    await pageP1.waitForTimeout(2400);

    const [p1NetStats, p2NetStats] = await Promise.all([
      pageP1.evaluate(() => window.__PEEK_CLAW__.getNetSyncStats()),
      pageP2.evaluate(() => window.__PEEK_CLAW__.getNetSyncStats()),
    ]);
    assert(
      p1NetStats.maxStatePacketBytes > 0 &&
        p1NetStats.maxStatePacketBytes <= 6144 &&
        p2NetStats.maxStatePacketBytes > 0 &&
        p2NetStats.maxStatePacketBytes <= 6144,
      `Quantized state packet exceeded 6KB budget: P1=${p1NetStats.maxStatePacketBytes}, P2=${p2NetStats.maxStatePacketBytes}`
    );

    // Assert 100% cross-client score & winner consistency!
    assert(
      p1Fin.me.count === p2Fin.rival.count &&
        p1Fin.rival.count === p2Fin.me.count &&
        p1Fin.me.rarityScore === p2Fin.rival.rarityScore,
      `Cross-client score desync! P1=${JSON.stringify(p1Fin.me)} vs P2.rival=${JSON.stringify(p2Fin.rival)}`
    );
    const winnerConsistent =
      (p1Fin.winner === 'me' && p2Fin.winner === 'rival') ||
      (p1Fin.winner === 'rival' && p2Fin.winner === 'me') ||
      (p1Fin.winner === 'draw' && p2Fin.winner === 'draw');
    assert(
      winnerConsistent,
      `Cross-client winner mismatch: P1=${p1Fin.winner}, P2=${p2Fin.winner}`
    );

    // === ACT 5: Synchronized Two-Player Rematch Handshake (1/2 -> 2/2 -> Game 2 Countdown!) ===
    const firstSeed = p1Fin.matchSeed;
    await pageP2.click('#btn-race-rematch');
    await pageP1.waitForFunction(
      () => window.__PEEK_CLAW__.getRaceSnapshot().online.rivalRematchReady === true,
      null,
      { timeout: 5000 }
    );
    await pageP1.waitForTimeout(400);
    await pageP1.click('#btn-race-rematch');

    const [p1RematchSnap, p2RematchSnap] = await Promise.all([
      waitForRaceStatus(pageP1, 'COUNTDOWN', 6000),
      waitForRaceStatus(pageP2, 'COUNTDOWN', 6000),
    ]);
    const [p1RematchHash, p2RematchHash] = await Promise.all([
      pageP1.evaluate(() => window.__PEEK_CLAW__.getLayoutHash()),
      pageP2.evaluate(() => window.__PEEK_CLAW__.getLayoutHash()),
    ]);
    assert(
      p1RematchSnap.matchSeed === p2RematchSnap.matchSeed &&
        p1RematchSnap.matchSeed !== firstSeed,
      `Expected fresh synchronized rematch seed! old=${firstSeed}, newP1=${p1RematchSnap.matchSeed}, newP2=${p2RematchSnap.matchSeed}`
    );
    assert(
      p1RematchHash.length === 8 &&
        p1RematchHash === p2RematchHash &&
        p1RematchHash !== p1InitialHash,
      `Expected fresh synchronized rematch layoutHash! old=${p1InitialHash}, P1=${p1RematchHash}, P2=${p2RematchHash}`
    );
    await pageP1.waitForTimeout(800);

    const [m1, m2] = await Promise.all([
      pageP1.evaluate(() => window.__PEEK_CLAW__.getMetrics()),
      pageP2.evaluate(() => window.__PEEK_CLAW__.getMetrics()),
    ]);

    const v1Obj = pageP1.video();
    const v2Obj = pageP2.video();
    await contextP1.close();
    await contextP2.close();

    const webm1 = v1Obj ? await v1Obj.path() : null;
    const webm2 = v2Obj ? await v2Obj.path() : null;

    if (webm1 && webm2 && fs.existsSync(webm1) && fs.existsSync(webm2)) {
      execFileSync(
        '/opt/homebrew/bin/ffmpeg',
        [
          '-y',
          '-i',
          webm1,
          '-i',
          webm2,
          '-filter_complex',
          '[0:v]scale=960:540[left];[1:v]scale=960:540[right];[left][right]hstack=inputs=2[v]',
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
          FINAL_MP4,
        ],
        { stdio: 'pipe' }
      );
    }

    const report = {
      roomCode,
      p1Fps: Number(m1.fps.toFixed(1)),
      p2Fps: Number(m2.fps.toFixed(1)),
      pingMs: p1Fin.online.pingMs,
      consoleErrors: errors,
      p1Final: {
        name: p1Fin.me.name,
        count: p1Fin.me.count,
        rarityScore: p1Fin.me.rarityScore,
        caughtIds: p1Fin.me.caughtItems.map((i) => i.id),
        winner: p1Fin.winner,
      },
      p2Final: {
        name: p2Fin.me.name,
        count: p2Fin.me.count,
        rarityScore: p2Fin.me.rarityScore,
        caughtIds: p2Fin.me.caughtItems.map((i) => i.id),
        winner: p2Fin.winner,
      },
      initialLayoutHash: p1InitialHash,
      rematchLayoutHash: p1RematchHash,
      maxStatePacketBytesP1: p1NetStats.maxStatePacketBytes,
      maxStatePacketBytesP2: p2NetStats.maxStatePacketBytes,
      rematchLaunchedWithNewSeed: p1RematchSnap.matchSeed,
      splitScreenVideoMp4: fs.existsSync(FINAL_MP4)
        ? 'artifacts/phase5b-dual-online.mp4'
        : null,
      screenshots: [
        'artifacts/phase5b-p1-create.png',
        'artifacts/phase5b-p1-paired.png',
        'artifacts/phase5b-p2-joined.png',
        'artifacts/phase5b-p1-live.png',
        'artifacts/phase5b-p2-live.png',
        'artifacts/phase5b-p1-result.png',
        'artifacts/phase5b-p2-result.png',
      ],
    };

    console.log('=== PHASE 5B DUAL-BROWSER ONLINE PVP REPORT ===');
    console.log(JSON.stringify(report, null, 2));

    assert(errors.length === 0, `Expected 0 runtime errors, got: ${errors.join('; ')}`);
    assert(fs.existsSync(FINAL_MP4), 'Failed to produce split-screen MP4!');

    console.log('✅ PHASE 5B DUAL-BROWSER ONLINE ROOM, LIVE SYNC & REMATCH PASSED!');
  } finally {
    if (browser) await browser.close();
    vite.kill('SIGTERM');
    fs.rmSync(VIDEO_TMP_P1, { recursive: true, force: true });
    fs.rmSync(VIDEO_TMP_P2, { recursive: true, force: true });
    if (viteErr.trim()) {
      console.error('Vite stderr:', viteErr);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
