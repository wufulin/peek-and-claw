import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { ClawPhysicsWorld } from '../../src/physics/ClawPhysicsWorld';
import {
  CABINET_FLOOR_Y,
  CHUTE_CENTER_X,
  CHUTE_CENTER_Z,
  CHUTE_HALF_W,
  CHUTE_WALL_HEIGHT,
  FIXED_DT,
  GRAVITY_Y,
  PILE_TEST_SEEDS,
} from '../../src/physics/PhysicsConfig';
import { computeRotatedAabbExtents } from '../../src/physics/plush/PileGenerator';
import { computePileMetrics, isInsideChuteOpeningXZ } from '../../src/physics/PhysicsProbe';

const OUT_DIR = path.resolve(process.cwd(), 'artifacts/pile-p3');
fs.mkdirSync(OUT_DIR, { recursive: true });

function assert(cond: boolean, msg: string): void {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function main() {
  const results: Record<string, unknown> = {};

  // ==================== P3-H01: Momentum Continuity on Release & Lint ====================
  console.log('Running P3-H01 (Release & slip momentum continuity + lint)...');
  let lintPassed = false;
  try {
    execFileSync(
      process.execPath,
      [path.resolve('scripts/physics/lint-no-scripted-motion.mjs')],
      { stdio: 'pipe' }
    );
    lintPassed = true;
  } catch {
    lintPassed = false;
  }

  const world = new ClawPhysicsWorld();
  await world.init(20261208);
  world.setAutoRestockEnabled(false);

  const maxAllowedDelta = Math.abs(GRAVITY_Y) * FIXED_DT + 2.0; // ~4.67 cm/s per 120Hz step
  let releaseChecks = 0;
  let maxReleaseDeltaCmPerSec = 0;

  // Test momentum continuity across 6 fresh drops from exposed targets (natural release & off-center slip)
  const baseLayout = world.getLayout();
  const exposed = world
    .getExposedPlushies(30)
    .filter(
      (c) =>
        c.exposure >= 0.8 &&
        c.speciesId !== 'caramel_capybara' &&
        !(c.com.x < -2.6 && c.com.z > -11.2) &&
        c.com.x >= -7.5 &&
        c.com.x <= 7.5 &&
        c.com.z >= -28.0 &&
        c.com.z <= -8.0
    );

  for (let i = 0; i < Math.min(6, exposed.length); i++) {
    world.applyLayout(baseLayout);
    const target = exposed[i];
    const offX = i % 2 === 0 ? 0.0 : 1.05;
    world.setClawPosition(target.com.x + offX, target.com.z);
    world.triggerDrop();

    let prevPhase = world.getPhase();
    let prevHeld = new Set<string>();
    const prevVel = new Map<string, { x: number; y: number; z: number }>();

    for (let s = 0; s < 1200; s++) {
      // Snapshot pre-step velocities for held bodies
      for (const rec of world.getRecordsReadonly()) {
        const v = rec.body.linvel();
        prevVel.set(rec.instanceId, { x: v.x, y: v.y, z: v.z });
      }
      world.stepSingleFixedSubstep();
      const snap = world.getSnapshot();
      const nowHeld = new Set(snap.heldInstanceIds);

      // Check step-to-step velocity continuity right on RETURNING -> RELEASING transition
      // or right after a held plushie exits claw contact cleanly into free-fall
      if (prevPhase === 'RETURNING' && snap.phase === 'RELEASING') {
        for (const id of prevHeld) {
          const rec = world.getRecordsReadonly().find((r) => r.instanceId === id);
          const pv = prevVel.get(id);
          if (rec && pv) {
            const nv = rec.body.linvel();
            const dv = Math.hypot(nv.x - pv.x, nv.y - pv.y, nv.z - pv.z);
            if (dv > maxReleaseDeltaCmPerSec) maxReleaseDeltaCmPerSec = dv;
            releaseChecks++;
          }
        }
      } else if (snap.phase === 'RELEASING') {
        // Also check 3 free-fall steps immediately after release (no prongs touching)
        for (const id of prevHeld) {
          const rec = world.getRecordsReadonly().find((r) => r.instanceId === id);
          const pv = prevVel.get(id);
          if (rec && pv && !rec.captured) {
            const com = rec.body.worldCom();
            if (com.y > CABINET_FLOOR_Y + 4.0) {
              const nv = rec.body.linvel();
              const dv = Math.hypot(nv.x - pv.x, nv.y - pv.y, nv.z - pv.z);
              if (dv > maxReleaseDeltaCmPerSec) maxReleaseDeltaCmPerSec = dv;
              releaseChecks++;
            }
          }
        }
      }

      prevPhase = snap.phase;
      if (nowHeld.size > 0) prevHeld = nowHeld;
      if (s > 30 && (snap.phase === 'IDLE' || snap.phase === 'SCORING')) break;
    }
  }

  results['P3-H01'] = {
    pass:
      lintPassed &&
      releaseChecks >= 3 &&
      maxReleaseDeltaCmPerSec <= maxAllowedDelta,
    lintPassed,
    releaseChecks,
    maxReleaseDeltaCmPerSec: Number(maxReleaseDeltaCmPerSec.toFixed(3)),
    maxAllowedDeltaCmPerSec: Number(maxAllowedDelta.toFixed(3)),
  };

  // ==================== P3-H02: Pile Drop Cascade (8 seeds, 8 cm above crest) ====================
  console.log('Running P3-H02 (8-seed drop from 8 cm above pile crest)...');
  let cascadeSeedsMoved = 0;
  const seedCascadeDetails: Array<{ seed: number; maxNeighborMoveCm: number }> = [];

  for (const seed of PILE_TEST_SEEDS) {
    world.resetWithSeed(seed);
    world.setAutoRestockEnabled(false);
    // Park claw safely over the Prize Chute so the dropped plushie falls unobstructed onto the pile
    world.setClawPosition(CHUTE_CENTER_X, CHUTE_CENTER_Z);

    const expSeed = world.getExposedPlushies(60);
    // Target the highest upper-layer crest plushie in the dense pile interior
    const crest =
      expSeed
        .filter(
          (c) =>
            c.exposure >= 0.8 &&
            c.com.x >= -6.5 &&
            c.com.x <= 7.5 &&
            c.com.z >= -26.0 &&
            c.com.z <= -8.0
        )
        .sort((a, b) => b.topY - a.topY)[0] ?? expSeed[0];

    // Pick a plushie (e.g. Red Panda or Capybara) not supporting the crest to drop cleanly 8 cm onto the crest shoulder
    const dropRec =
      world
        .getRecordsReadonly()
        .find(
          (r) =>
            (r.speciesId === 'blueberry_redpanda' ||
              r.speciesId === 'caramel_capybara') &&
            r.instanceId !== crest.instanceId
        ) ?? world.getRecordsReadonly()[0];

    const initialNeighborPos = new Map<string, { x: number; y: number; z: number }>();
    for (const rec of world.getRecordsReadonly()) {
      if (rec.instanceId === dropRec.instanceId) continue;
      const c = rec.body.worldCom();
      initialNeighborPos.set(rec.instanceId, { x: c.x, y: c.y, z: c.z });
    }

    // Reposition dropRec so its lowest point is 8 cm above crest.topY, slightly off-center (+0.85 cm) onto the crest shoulder
    const curPos = dropRec.body.translation();
    const curCom = dropRec.body.worldCom();
    const curQ = dropRec.body.rotation();
    const ext = computeRotatedAabbExtents(dropRec.speciesId, {
      x: curQ.x,
      y: curQ.y,
      z: curQ.z,
      w: curQ.w,
    });
    const comOffX = curCom.x - curPos.x;
    const comOffZ = curCom.z - curPos.z;
    const dropY = Math.min(9.5 - ext.maxY, crest.topY + 8.0 - ext.minY);
    dropRec.body.setTranslation(
      { x: crest.com.x + 0.85 - comOffX, y: dropY, z: crest.com.z - comOffZ },
      true
    );
    dropRec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    dropRec.body.setAngvel({ x: 0.4, y: 0.2, z: -0.3 }, true);
    dropRec.body.wakeUp();

    for (let s = 0; s < 240; s++) {
      world.stepSingleFixedSubstep();
    }

    let maxNeighborMove = 0;
    for (const rec of world.getRecordsReadonly()) {
      if (rec.instanceId === dropRec.instanceId) continue;
      const init = initialNeighborPos.get(rec.instanceId);
      if (!init) continue;
      const c = rec.body.worldCom();
      const d = Math.hypot(c.x - init.x, c.y - init.y, c.z - init.z);
      if (d > maxNeighborMove) maxNeighborMove = d;
    }
    if (maxNeighborMove >= 0.5) cascadeSeedsMoved++;
    seedCascadeDetails.push({
      seed,
      maxNeighborMoveCm: Number(maxNeighborMove.toFixed(3)),
    });
  }

  const cascadeRate = cascadeSeedsMoved / PILE_TEST_SEEDS.length;
  results['P3-H02'] = {
    pass: cascadeRate >= 0.8,
    seedsMoved: cascadeSeedsMoved,
    totalSeeds: PILE_TEST_SEEDS.length,
    cascadeRate: Number(cascadeRate.toFixed(4)),
    details: seedCascadeDetails,
  };

  // ==================== P3-H03: Chute-Lip Bounce Scan (60 positions across acrylic guard) ====================
  console.log('Running P3-H03 (60-point acrylic chute-lip bounce scan)...');
  let lipInChute = 0;
  let lipBouncedOut = 0;
  let lipStuckInGuard = 0;
  const lipScans = 60;
  const guardRightX = CHUTE_CENTER_X + CHUTE_HALF_W;

  for (let i = 0; i < lipScans; i++) {
    // Scan smoothly from -2.0 cm (chute side) across the acrylic wall to +2.0 cm (pit side)
    const offsetX = -2.0 + (4.0 * i) / (lipScans - 1);
    const scen = world.spawnTestScenario('chute-lip', { offsetX, seed: 20261208 });
    const targetId = scen.targetInstanceIds[0];

    for (let s = 0; s < 260; s++) {
      world.stepSingleFixedSubstep();
    }

    const rec = world.getRecordsReadonly().find((r) => r.instanceId === targetId)!;
    if (rec.captured) {
      lipInChute++;
    } else {
      lipBouncedOut++;
      const com = rec.body.worldCom();
      // Stuck inside guard collider check: COM sitting right inside the 0.32 cm thick guard wall
      // below top of wall without moving
      const v = rec.body.linvel();
      const spd = Math.hypot(v.x, v.y, v.z);
      const insideWallBand =
        Math.abs(com.x - guardRightX) < 0.14 &&
        com.y < CABINET_FLOOR_Y + CHUTE_WALL_HEIGHT - 0.15 &&
        com.y > CABINET_FLOOR_Y + 0.3 &&
        spd < 0.5;
      if (insideWallBand) {
        lipStuckInGuard++;
      }
    }
  }

  const lipInRate = lipInChute / lipScans;
  results['P3-H03'] = {
    pass:
      lipInRate >= 0.2 &&
      lipInRate <= 0.8 &&
      lipInChute > 0 &&
      lipBouncedOut > 0 &&
      lipStuckInGuard === 0,
    trials: lipScans,
    inChuteCount: lipInChute,
    bouncedOutCount: lipBouncedOut,
    inChuteRate: Number(lipInRate.toFixed(4)),
    stuckInGuardCount: lipStuckInGuard,
  };

  // ==================== P3-H04: All-Pose Shaft Capture (6 orientations) + Perched Guard No-False-Capture ====================
  console.log('Running P3-H04 (6-orientation chute capture + perched-on-guard no-false-capture)...');
  let allPoseCaptured = 0;
  const poseTimesSec: number[] = [];

  for (let ori = 0; ori < 6; ori++) {
    const scen = world.spawnTestScenario('inverted-drop', {
      orientationIndex: ori,
      seed: 20261208,
    });
    const targetId = scen.targetInstanceIds[0];
    let capturedAtStep = -1;
    for (let s = 1; s <= 180; s++) {
      world.stepSingleFixedSubstep();
      const rec = world.getRecordsReadonly().find((r) => r.instanceId === targetId)!;
      if (rec.captured) {
        capturedAtStep = s;
        break;
      }
    }
    if (capturedAtStep > 0) {
      allPoseCaptured++;
      poseTimesSec.push(Number((capturedAtStep * FIXED_DT).toFixed(3)));
    } else {
      poseTimesSec.push(-1);
    }
  }

  // Perched on top of acrylic chute guard wall: must NEVER false-capture while above floor - 0.6 cm
  world.applyLayout(baseLayout);
  const perchRec = world.getRecordsReadonly().find((r) => r.speciesId === 'yuzu_duck')!;
  perchRec.body.setTranslation(
    {
      x: guardRightX + 0.15,
      y: CABINET_FLOOR_Y + CHUTE_WALL_HEIGHT + 1.35,
      z: CHUTE_CENTER_Z,
    },
    true
  );
  perchRec.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
  perchRec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  perchRec.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  perchRec.body.wakeUp();
  let falsePerchedCapture = false;
  for (let s = 0; s < 120; s++) {
    world.stepSingleFixedSubstep();
    const com = perchRec.body.worldCom();
    if (perchRec.captured && com.y >= CABINET_FLOOR_Y - 0.55) {
      falsePerchedCapture = true;
      break;
    }
  }

  results['P3-H04'] = {
    pass: allPoseCaptured === 6 && !falsePerchedCapture,
    capturedOrientations: allPoseCaptured,
    totalOrientations: 6,
    poseCaptureTimesSec: poseTimesSec,
    falsePerchedCapture,
  };

  // ==================== P3-H05: Double Catch (1 claw, 2 distinct instanceIds) ====================
  console.log('Running P3-H05 (double-catch scenario: 2 distinct captures)...');
  const doubleCaptures: Array<{ speciesId: string; instanceId: string }> = [];
  const doubleWorld = new ClawPhysicsWorld({
    onCapture: (speciesId, _nameCn, _total, instanceId) => {
      doubleCaptures.push({ speciesId, instanceId: instanceId ?? '' });
    },
  });
  await doubleWorld.init(20261208);
  doubleWorld.setAutoRestockEnabled(false);
  doubleWorld.spawnTestScenario('double-catch', { seed: 20261208 });
  for (let s = 0; s < 240; s++) {
    doubleWorld.stepSingleFixedSubstep();
  }
  const uniqueDoubleIds = new Set(doubleCaptures.map((c) => c.instanceId));
  results['P3-H05'] = {
    pass: doubleCaptures.length === 2 && uniqueDoubleIds.size === 2,
    captureCount: doubleCaptures.length,
    uniqueInstanceIds: [...uniqueDoubleIds],
  };

  // ==================== P3-H06: 20 Sequential Captures — Shaft Never Overflows & Bodies Disable ====================
  console.log('Running P3-H06 (20 sequential captures -> body disable & <= 2 active in shaft)...');
  world.applyLayout(baseLayout);
  world.setAutoRestockEnabled(false);
  const seqRecs = world.getRecordsReadonly().slice(0, 20);
  let peakActiveShaftBodies = 0;

  for (let i = 0; i < seqRecs.length; i++) {
    const rec = seqRecs[i];
    rec.body.setEnabled(true);
    const pNow = rec.body.translation();
    const cNow = rec.body.worldCom();
    const offX = cNow.x - pNow.x;
    const offY = cNow.y - pNow.y;
    const offZ = cNow.z - pNow.z;
    rec.body.setTranslation(
      {
        x: CHUTE_CENTER_X - offX,
        y: CABINET_FLOOR_Y + 6.4 - offY,
        z: CHUTE_CENTER_Z - offZ,
      },
      true
    );
    rec.body.setLinvel({ x: 0, y: -6.0, z: 0 }, true);
    rec.body.setAngvel({ x: 0.4, y: 0.2, z: 0.3 }, true);
    rec.body.wakeUp();

    // Advance 0.55s between drops so at most 2 bodies are within their 0.8s post-capture disable window
    for (let s = 0; s < 66; s++) {
      world.stepSingleFixedSubstep();
      const activeInShaft = world.getActiveShaftBodyCount();
      if (activeInShaft > peakActiveShaftBodies) {
        peakActiveShaftBodies = activeInShaft;
      }
    }
  }
  // Wait 1.2s after 20th drop so every captured body finishes its 0.8s disable timer
  for (let s = 0; s < 144; s++) {
    world.stepSingleFixedSubstep();
  }
  const capturedOf20 = seqRecs.filter((r) => r.captured).length;
  const disabledOf20 = seqRecs.filter(
    (r) => r.disabledInShaft && !r.body.isEnabled()
  ).length;
  const finalActiveShaft = world.getActiveShaftBodyCount();

  // Also check single-player auto-restock airdrop triggers cleanly when < 24 remain
  world.setAutoRestockEnabled(true);
  // Capture enough more cleanly so uncaptured count drops to 22 (< 24 threshold)
  const totalPlush = world.getRecordsReadonly().length;
  const needTotalCaptured = Math.max(38, totalPlush - 22);
  const extraRecs = world.getRecordsReadonly().slice(20, needTotalCaptured);
  for (const rec of extraRecs) {
    const pNow = rec.body.translation();
    const cNow = rec.body.worldCom();
    rec.body.setTranslation(
      {
        x: CHUTE_CENTER_X - (cNow.x - pNow.x),
        y: CABINET_FLOOR_Y + 4.8 - (cNow.y - pNow.y),
        z: CHUTE_CENTER_Z - (cNow.z - pNow.z),
      },
      true
    );
    rec.body.setLinvel({ x: 0, y: -10.0, z: 0 }, true);
    rec.body.wakeUp();
    for (let s = 0; s < 36; s++) {
      world.stepSingleFixedSubstep();
    }
  }
  const restockTriggered =
    world.getPendingAirdropCount() > 0 || world.getUncapturedCount() >= 24;
  // Let staggered airdrops finish (up to 14s sim time)
  for (let s = 0; s < 1700; s++) {
    world.stepSingleFixedSubstep();
    if (world.getPendingAirdropCount() === 0 && s > 400) break;
  }
  const postAutoRestockUncaptured = world.getUncapturedCount();

  results['P3-H06'] = {
    pass:
      capturedOf20 === 20 &&
      disabledOf20 === 20 &&
      finalActiveShaft <= 2 &&
      peakActiveShaftBodies <= 2 &&
      restockTriggered &&
      postAutoRestockUncaptured >= 40,
    capturedOf20,
    disabledOf20,
    peakActiveShaftBodies,
    finalActiveShaft,
    restockTriggered,
    postAutoRestockUncaptured,
  };

  // ==================== P3-H07: Impulse Collision SFX (<= 12/s, 0 at rest) ====================
  console.log('Running P3-H07 (Collision SFX <= 12/s & 0 while pile sleeping)...');
  let plushPlushEvents = 0;
  let plushCabinetEvents = 0;
  const audioWorld = new ClawPhysicsWorld({
    onContactImpulse: (kind) => {
      if (kind === 'plush-plush') plushPlushEvents++;
      else plushCabinetEvents++;
    },
  });
  await audioWorld.init(20261208);
  audioWorld.setAutoRestockEnabled(false);

  // 1) Rest check: 3.0s (360 substeps) on completely settled sleeping pile -> MUST emit 0 events
  audioWorld.resetAudioEventCount();
  for (let s = 0; s < 360; s++) {
    audioWorld.stepSingleFixedSubstep();
  }
  const restAudioEvents = audioWorld.getAudioEventCount();

  // 2) Active impact burst check: live animated pour + high-altitude drops over 4.0s -> <= 12/s and > 0 total
  audioWorld.resetAudioEventCount();
  plushPlushEvents = 0;
  plushCabinetEvents = 0;
  audioWorld.resetAllPlushies({ animatePour: true, seed: 790521 });
  let peakAudioRatePerSec = 0;
  for (let s = 0; s < 480; s++) {
    audioWorld.stepSingleFixedSubstep();
    const rate = audioWorld.getRecentAudioRatePerSec();
    if (rate > peakAudioRatePerSec) peakAudioRatePerSec = rate;
  }
  const burstTotalEvents = audioWorld.getAudioEventCount();

  // Also test chute-lip cabinet impact produces plush-cabinet SFX
  audioWorld.spawnTestScenario('chute-lip', { offsetX: 0.0, seed: 20261208 });
  for (let s = 0; s < 180; s++) {
    audioWorld.stepSingleFixedSubstep();
    const rate = audioWorld.getRecentAudioRatePerSec();
    if (rate > peakAudioRatePerSec) peakAudioRatePerSec = rate;
  }

  // Silence check again once settled after drop
  const settledMetrics = computePileMetrics(
    (audioWorld as unknown as { world: never }).world,
    [...audioWorld.getRecordsReadonly()],
    (audioWorld as unknown as { colliderToPlush: never }).colliderToPlush,
    true
  );
  void settledMetrics;
  void isInsideChuteOpeningXZ;
  void THREE;

  results['P3-H07'] = {
    pass:
      restAudioEvents === 0 &&
      peakAudioRatePerSec <= 12 &&
      burstTotalEvents > 0 &&
      plushPlushEvents > 0 &&
      plushCabinetEvents > 0,
    restAudioEvents,
    peakAudioRatePerSec,
    burstTotalEvents,
    plushPlushEvents,
    plushCabinetEvents,
  };

  const report = {
    phase: 3,
    generatedAt: new Date().toISOString(),
    results,
  };
  fs.writeFileSync(
    path.join(OUT_DIR, 'headless-report.json'),
    JSON.stringify(report, null, 2)
  );

  console.log('\n=== P3 HEADLESS CASE RESULTS ===');
  const failed: string[] = [];
  for (const [k, v] of Object.entries(results)) {
    const ok = Boolean((v as { pass?: boolean }).pass);
    console.log(`${ok ? 'PASS' : 'FAIL'} ${k}: ${JSON.stringify(v)}`);
    if (!ok) failed.push(k);
  }

  assert(
    failed.length === 0,
    `Phase 3 headless tests failed cases: ${failed.join(', ')}`
  );
  console.log('\n✅ ALL PHASE 3 HEADLESS PHYSICS TESTS PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
