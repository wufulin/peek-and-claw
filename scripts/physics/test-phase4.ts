import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocket } from 'ws';
import { attachRaceRoomHub } from '../../server/raceRoomHub.mjs';
import {
  buildPlushRosterFromLayout,
  decodeQuantizedSnapshot,
  encodeQuantizedSnapshot,
} from '../../src/network/SnapshotCodec';
import { ClawPhysicsWorld } from '../../src/physics/ClawPhysicsWorld';
import {
  CABINET_FLOOR_Y,
  CHUTE_CENTER_X,
  CHUTE_CENTER_Z,
  FIXED_DT,
} from '../../src/physics/PhysicsConfig';
import { CATALOG_HASH } from '../../src/physics/plush/PlushCatalog';
import { ArcadeAiRival, type AiDifficulty } from '../../src/race/ArcadeAiRival';
import { SnapshotInterpolator } from '../../src/race/SnapshotInterpolator';

const OUT_DIR = path.resolve(process.cwd(), 'artifacts/pile-p4');

const AI_SEEDS = [
  101, 202, 303, 404, 505, 606, 707, 808, 909, 1010,
  1111, 1212, 1313, 1414, 1515, 1616, 1717, 1818, 1919, 2020,
];

function waitForWsMessage(
  ws: WebSocket,
  predicate: (msg: Record<string, unknown>) => boolean,
  timeoutMs = 5000
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out waiting for WebSocket message'));
    }, timeoutMs);
    const onMessage = (raw: Buffer | string) => {
      try {
        const parsed = JSON.parse(String(raw)) as Record<string, unknown>;
        if (predicate(parsed)) {
          cleanup();
          resolve(parsed);
        }
      } catch {
        // ignore
      }
    };
    const cleanup = () => {
      clearTimeout(timer);
      ws.off('message', onMessage);
    };
    ws.on('message', onMessage);
  });
}

function openWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

async function runP4H01() {
  console.log('Running P4-H01 (20 seeds x 90s AI simulation: normal & pro)...');
  const ai = new ArcadeAiRival();
  await ai.init();

  const summaryByDiff: Record<
    AiDifficulty,
    {
      seeds: number;
      minAttempts: number;
      meanAttempts: number;
      minCaptures: number;
      maxCaptures: number;
      meanCaptures: number;
      maxNonIdleSec: number;
      totalNudgeAttempts: number;
      exceptions: number;
      perSeed: Array<{
        seed: number;
        attempts: number;
        captures: number;
        maxNonIdleSec: number;
        nudges: number;
      }>;
    }
  > = {
    normal: {
      seeds: AI_SEEDS.length,
      minAttempts: Infinity,
      meanAttempts: 0,
      minCaptures: Infinity,
      maxCaptures: 0,
      meanCaptures: 0,
      maxNonIdleSec: 0,
      totalNudgeAttempts: 0,
      exceptions: 0,
      perSeed: [],
    },
    pro: {
      seeds: AI_SEEDS.length,
      minAttempts: Infinity,
      meanAttempts: 0,
      minCaptures: Infinity,
      maxCaptures: 0,
      meanCaptures: 0,
      maxNonIdleSec: 0,
      totalNudgeAttempts: 0,
      exceptions: 0,
      perSeed: [],
    },
  };

  const dt = 1 / 60;
  const totalSteps = 90 * 60;

  for (const diff of ['normal', 'pro'] as const) {
    const bucket = summaryByDiff[diff];
    let sumAttempts = 0;
    let sumCaptures = 0;

    for (const seed of AI_SEEDS) {
      try {
        ai.resetForMatch(seed, diff);
        ai.setActive(true);
        const world = ai.getWorld();
        let nonIdleRunSec = 0;
        let maxNonIdleRunSec = 0;

        for (let s = 0; s < totalSteps; s++) {
          ai.step(dt, s * dt, true);
          const ph = world.getPhase();
          if (ph !== 'IDLE') {
            nonIdleRunSec += dt;
            if (nonIdleRunSec > maxNonIdleRunSec) {
              maxNonIdleRunSec = nonIdleRunSec;
            }
          } else {
            nonIdleRunSec = 0;
          }
        }

        const snap = world.getSnapshot();
        const attempts = snap.dropAttemptCount;
        const captures = snap.totalCaptureCount;
        const nudges = ai.getNudgeAttemptCount();

        sumAttempts += attempts;
        sumCaptures += captures;
        if (attempts < bucket.minAttempts) bucket.minAttempts = attempts;
        if (captures < bucket.minCaptures) bucket.minCaptures = captures;
        if (captures > bucket.maxCaptures) bucket.maxCaptures = captures;
        if (maxNonIdleRunSec > bucket.maxNonIdleSec) {
          bucket.maxNonIdleSec = maxNonIdleRunSec;
        }
        bucket.totalNudgeAttempts += nudges;
        bucket.perSeed.push({
          seed,
          attempts,
          captures,
          maxNonIdleSec: Number(maxNonIdleRunSec.toFixed(2)),
          nudges,
        });
      } catch {
        bucket.exceptions++;
      }
    }

    bucket.meanAttempts = Number((sumAttempts / AI_SEEDS.length).toFixed(2));
    bucket.meanCaptures = Number((sumCaptures / AI_SEEDS.length).toFixed(2));
    bucket.maxNonIdleSec = Number(bucket.maxNonIdleSec.toFixed(2));
  }

  const normalOk =
    summaryByDiff.normal.exceptions === 0 &&
    summaryByDiff.normal.minAttempts >= 10 &&
    summaryByDiff.normal.meanCaptures >= 1.0 &&
    summaryByDiff.normal.meanCaptures <= 6.0 &&
    summaryByDiff.normal.maxNonIdleSec <= 8.0;

  const proOk =
    summaryByDiff.pro.exceptions === 0 &&
    summaryByDiff.pro.minAttempts >= 10 &&
    summaryByDiff.pro.meanCaptures >= 2.0 &&
    summaryByDiff.pro.meanCaptures <= 9.0 &&
    summaryByDiff.pro.meanCaptures > summaryByDiff.normal.meanCaptures &&
    summaryByDiff.pro.maxNonIdleSec <= 8.0;

  return {
    pass: normalOk && proOk,
    normal: {
      minAttempts: summaryByDiff.normal.minAttempts,
      meanAttempts: summaryByDiff.normal.meanAttempts,
      minCaptures: summaryByDiff.normal.minCaptures,
      maxCaptures: summaryByDiff.normal.maxCaptures,
      meanCaptures: summaryByDiff.normal.meanCaptures,
      maxNonIdleSec: summaryByDiff.normal.maxNonIdleSec,
      exceptions: summaryByDiff.normal.exceptions,
    },
    pro: {
      minAttempts: summaryByDiff.pro.minAttempts,
      meanAttempts: summaryByDiff.pro.meanAttempts,
      minCaptures: summaryByDiff.pro.minCaptures,
      maxCaptures: summaryByDiff.pro.maxCaptures,
      meanCaptures: summaryByDiff.pro.meanCaptures,
      maxNonIdleSec: summaryByDiff.pro.maxNonIdleSec,
      totalNudgeAttempts: summaryByDiff.pro.totalNudgeAttempts,
      exceptions: summaryByDiff.pro.exceptions,
    },
  };
}

async function runP4H02() {
  console.log('Running P4-H02 (10-capture staggered ceiling airdrop restock)...');
  const world = new ClawPhysicsWorld();
  await world.init(20261208);
  world.setAutoRestockEnabled(false);
  world.setClawPosition(0, -18);

  const initialTotal = world.getRecordsReadonly().length;
  const targets = world
    .getRecordsReadonly()
    .filter((r) => r.speciesId !== 'nebula_unicorn')
    .slice(0, 10);

  // Drop 10 plushies cleanly (COM-centered) into the chute shaft so they are legitimately captured & disabled
  for (let i = 0; i < targets.length; i++) {
    const rec = targets[i];
    const pNow = rec.body.translation();
    const cNow = rec.body.worldCom();
    rec.body.setEnabled(true);
    rec.body.setTranslation(
      {
        x: CHUTE_CENTER_X - (cNow.x - pNow.x),
        y: CABINET_FLOOR_Y + 5.6 - (cNow.y - pNow.y),
        z: CHUTE_CENTER_Z - (cNow.z - pNow.z),
      },
      true
    );
    rec.body.setLinvel({ x: 0, y: -8.0, z: 0 }, true);
    rec.body.setAngvel({ x: 0.3, y: 0.2, z: 0.2 }, true);
    rec.body.wakeUp();
    for (let s = 0; s < 120; s++) {
      world.stepSingleFixedSubstep();
    }
  }

  const uncapturedBeforeRestock = world.getUncapturedCount();
  const restockedCount = world.restockCapturedPlushies(777888, {
    staggered: true,
    staggerSec: 0.16,
  });

  // Step until all queued airdrops release, then measure settling time (<= 2.5 s)
  let releaseDurationSec = 0;
  while (world.getPendingAirdropCount() > 0 && releaseDurationSec < 5.0) {
    world.stepSingleFixedSubstep();
    releaseDurationSec += FIXED_DT;
  }

  let settleAfterLastDropSec = 0;
  let allSettled = false;
  while (settleAfterLastDropSec < 3.5) {
    world.stepSingleFixedSubstep();
    settleAfterLastDropSec += FIXED_DT;
    const snap = world.getSnapshot();
    if (snap.sleepingCount === initialTotal && snap.activePlushCount === initialTotal) {
      allSettled = true;
      break;
    }
  }

  const metrics = world.getPileMetrics();
  const pass =
    uncapturedBeforeRestock === initialTotal - 10 &&
    restockedCount === 10 &&
    metrics.activeCount === initialTotal &&
    allSettled &&
    settleAfterLastDropSec <= 2.5 &&
    metrics.chuteExclusionViolations === 0 &&
    metrics.maxPenetrationCm <= 0.12;

  return {
    pass,
    initialTotal,
    uncapturedBeforeRestock,
    restockedCount,
    releaseDurationSec: Number(releaseDurationSec.toFixed(3)),
    settleAfterLastDropSec: Number(settleAfterLastDropSec.toFixed(3)),
    allSettled,
    finalActiveCount: metrics.activeCount,
    finalSleepingCount: metrics.sleepingCount,
    chuteExclusionViolations: metrics.chuteExclusionViolations,
    maxPenetrationCm: Number(metrics.maxPenetrationCm.toFixed(4)),
  };
}

async function runP4H03() {
  console.log('Running P4-H03 (Authoritative layout sync + quantized packet <= 6 KB + interpolator snap)...');
  const worldA = new ClawPhysicsWorld();
  await worldA.init(20261208);
  const layoutA = worldA.getLayout();

  const worldB = new ClawPhysicsWorld();
  await worldB.init(99991);
  worldB.applyLayout(layoutA);

  const hashA = worldA.getLayoutHash();
  const hashB = worldB.getLayoutHash();

  const snapA = worldA.getSnapshot();
  const roster = buildPlushRosterFromLayout(layoutA);
  const qSnap = encodeQuantizedSnapshot(snapA);
  const wirePayload = JSON.stringify({
    type: 'RIVAL_STATE_TICK',
    qSnap,
    statusLine: '抓起【蜂蜜小熊】送往洞口！',
    attempts: 6,
  });
  const packetBytes = Buffer.byteLength(wirePayload, 'utf8');
  const decoded = decodeQuantizedSnapshot(qSnap, roster);

  let maxPosErrCm = 0;
  let maxQuatErr = 0;
  for (let i = 0; i < snapA.plushStates.length; i++) {
    const a = snapA.plushStates[i];
    const b = decoded.plushStates[i];
    const posErr = Math.max(
      Math.abs(a.pos.x - b.pos.x),
      Math.abs(a.pos.y - b.pos.y),
      Math.abs(a.pos.z - b.pos.z)
    );
    if (posErr > maxPosErrCm) maxPosErrCm = posErr;

    // Account for q and -q representing the identical 3D rotation
    const dot =
      a.quat.x * b.quat.x +
      a.quat.y * b.quat.y +
      a.quat.z * b.quat.z +
      a.quat.w * b.quat.w;
    const s = dot < 0 ? -1 : 1;
    const qErr = Math.max(
      Math.abs(a.quat.x - b.quat.x * s),
      Math.abs(a.quat.y - b.quat.y * s),
      Math.abs(a.quat.z - b.quat.z * s),
      Math.abs(a.quat.w - b.quat.w * s)
    );
    if (qErr > maxQuatErr) maxQuatErr = qErr;
  }

  // Test SnapshotInterpolator: > 8 cm unheld jump snaps immediately; small delta lerps smoothly
  const interp = new SnapshotInterpolator();
  interp.pushTarget(decoded);
  const nextSnap = structuredClone(decoded);
  nextSnap.plushStates[0].pos.y += 14.0; // ceiling airdrop teleport > 8 cm
  nextSnap.plushStates[0].held = false;
  nextSnap.plushStates[1].pos.x += 0.8; // small continuous motion
  interp.pushTarget(nextSnap);
  const sampled = interp.sample(1 / 60)!;

  const teleportSnapErr = Math.abs(
    sampled.plushStates[0].pos.y - nextSnap.plushStates[0].pos.y
  );
  const smoothLerpDelta = Math.abs(
    sampled.plushStates[1].pos.x - decoded.plushStates[1].pos.x
  );
  const interpolatorOk =
    teleportSnapErr < 0.001 && smoothLerpDelta > 0.1 && smoothLerpDelta < 0.7;

  const pass =
    hashA === hashB &&
    hashA.length === 8 &&
    packetBytes <= 6144 &&
    maxPosErrCm <= 0.01 &&
    maxQuatErr <= 1e-3 &&
    interpolatorOk;

  return {
    pass,
    hashA,
    hashB,
    plushCount: snapA.plushStates.length,
    packetBytes,
    maxAllowedBytes: 6144,
    maxPosErrCm: Number(maxPosErrCm.toFixed(5)),
    maxQuatErr: Number(maxQuatErr.toFixed(6)),
    teleportSnapErr: Number(teleportSnapErr.toFixed(5)),
    smoothLerpDelta: Number(smoothLerpDelta.toFixed(4)),
  };
}

async function runP4H04() {
  console.log('Running P4-H04 (Room hub catalogHash mismatch rejection + layout relay)...');
  const server = http.createServer();
  attachRaceRoomHub(server);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const wsUrl = `ws://127.0.0.1:${port}/ws-room`;

  let wsP1: WebSocket | null = null;
  let wsBad: WebSocket | null = null;
  let wsGood: WebSocket | null = null;

  try {
    wsP1 = await openWs(wsUrl);
    const p1CreatedPromise = waitForWsMessage(
      wsP1,
      (m) => m.type === 'ROOM_STATE' && typeof m.roomCode === 'string'
    );
    wsP1.send(
      JSON.stringify({
        type: 'CREATE_ROOM',
        clientId: 'p1-host',
        nickname: 'HostP1',
        durationSec: 30,
        laserGuide: true,
        catalogHash: CATALOG_HASH,
      })
    );
    const createdMsg = await p1CreatedPromise;
    const roomCode = String(createdMsg.roomCode);

    // 1) Mismatched catalogHash MUST be rejected with ROOM_ERROR / CATALOG_MISMATCH
    wsBad = await openWs(wsUrl);
    const badRespPromise = waitForWsMessage(
      wsBad,
      (m) => m.type === 'ROOM_ERROR' || m.type === 'ROOM_STATE'
    );
    wsBad.send(
      JSON.stringify({
        type: 'JOIN_ROOM',
        clientId: 'p2-bad',
        roomCode,
        nickname: 'OldClient',
        catalogHash: 'deadbeef',
      })
    );
    const badResp = await badRespPromise;
    const mismatchRejected =
      badResp.type === 'ROOM_ERROR' && badResp.code === 'CATALOG_MISMATCH';

    // 2) Matching catalogHash succeeds & receives host's authoritative layout on START_MATCH
    wsGood = await openWs(wsUrl);
    const goodJoinPromise = waitForWsMessage(
      wsGood,
      (m) => m.type === 'ROOM_STATE' && m.mySlot === 'p2'
    );
    wsGood.send(
      JSON.stringify({
        type: 'JOIN_ROOM',
        clientId: 'p2-good',
        roomCode,
        nickname: 'GuestP2',
        catalogHash: CATALOG_HASH,
      })
    );
    await goodJoinPromise;

    const world = new ClawPhysicsWorld();
    await world.init(4242);
    const hostLayout = world.getLayout();

    const p1StartPromise = waitForWsMessage(wsP1, (m) => m.type === 'MATCH_START');
    const p2StartPromise = waitForWsMessage(wsGood, (m) => m.type === 'MATCH_START');
    wsP1.send(
      JSON.stringify({
        type: 'START_MATCH',
        seed: 4242,
        catalogHash: CATALOG_HASH,
        layout: hostLayout,
      })
    );
    const [p1Start, p2Start] = await Promise.all([p1StartPromise, p2StartPromise]);
    const p1Hash = (p1Start.layout as { layoutHash?: string } | null)?.layoutHash ?? '';
    const p2Hash = (p2Start.layout as { layoutHash?: string } | null)?.layoutHash ?? '';

    const layoutRelayedIdentically =
      p1Hash === hostLayout.layoutHash && p2Hash === hostLayout.layoutHash;

    return {
      pass: mismatchRejected && layoutRelayedIdentically,
      roomCode,
      mismatchRejected,
      mismatchCode: badResp.code ?? null,
      hostLayoutHash: hostLayout.layoutHash,
      p1ReceivedHash: p1Hash,
      p2ReceivedHash: p2Hash,
    };
  } finally {
    wsP1?.close();
    wsBad?.close();
    wsGood?.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const t0 = performance.now();

  const p4h03 = await runP4H03();
  const p4h04 = await runP4H04();
  const p4h02 = await runP4H02();
  const p4h01 = await runP4H01();

  const report = {
    elapsedSec: Number(((performance.now() - t0) / 1000).toFixed(1)),
    'P4-H01': p4h01,
    'P4-H02': p4h02,
    'P4-H03': p4h03,
    'P4-H04': p4h04,
  };

  fs.writeFileSync(
    path.join(OUT_DIR, 'headless-report.json'),
    JSON.stringify(report, null, 2)
  );

  console.log('\n=== P4 HEADLESS CASE RESULTS ===');
  let allPass = true;
  for (const [id, res] of Object.entries({
    'P4-H01': p4h01,
    'P4-H02': p4h02,
    'P4-H03': p4h03,
    'P4-H04': p4h04,
  })) {
    console.log(`${res.pass ? 'PASS' : 'FAIL'} ${id}: ${JSON.stringify(res)}`);
    if (!res.pass) allPass = false;
  }

  if (!allPass) {
    process.exit(1);
  }
  console.log('\n✅ ALL PHASE 4 HEADLESS PHYSICS & SYNC TESTS PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
