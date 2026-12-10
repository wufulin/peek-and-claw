import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import RAPIER from '@dimforge/rapier3d-compat';
import { ClawPhysicsWorld } from '../../src/physics/ClawPhysicsWorld';
import { buildCabinetStaticColliders } from '../../src/physics/CabinetColliders';
import {
  BASE_CLAW_MOTOR_MAX_TORQUE,
  ClawRig,
  PRONG_MAX_CLOSED_TIP_REACH,
} from '../../src/physics/claw/ClawRig';
import {
  CABINET_FLOOR_Y,
  CLAW_BOUNDS,
  CONTACT_NATURAL_FREQUENCY,
  FIXED_DT,
  getFloorSurfaceY,
  GRAVITY_Y,
  HUB_REST_Y,
  NORMALIZED_ALLOWED_LINEAR_ERROR,
  NORMALIZED_PREDICTION_DISTANCE,
  PHYSICS_LENGTH_UNIT,
  PILE_TEST_SEEDS,
  PRONG_AZIMUTHS,
  PRONG_CLOSE_TARGET_ANGLE,
  PRONG_MAX_LIMIT_ANGLE,
  PRONG_MIN_LIMIT_ANGLE,
  PRONG_OPEN_ANGLE,
  SAFETY_FLOOR_MARGIN,
  SOLVER_ITERATIONS,
} from '../../src/physics/PhysicsConfig';
import {
  isInsideChuteOpeningXZ,
  raycastSurfaceAt,
} from '../../src/physics/PhysicsProbe';
import { createSeededRng } from '../../src/physics/plush/PileGenerator';
import { createPlushRigidBody } from '../../src/physics/plush/PlushCatalog';
import { runGrabBench } from './grab-bench';

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

function quatAngleDeg(
  a: { x: number; y: number; z: number; w: number },
  b: { x: number; y: number; z: number; w: number }
): number {
  const dot = Math.min(
    1,
    Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w)
  );
  return (2 * Math.acos(dot) * 180) / Math.PI;
}

function createBareWorld(): RAPIER.World {
  const w = new RAPIER.World({ x: 0, y: GRAVITY_Y, z: 0 });
  w.lengthUnit = PHYSICS_LENGTH_UNIT;
  w.timestep = FIXED_DT;
  w.numSolverIterations = SOLVER_ITERATIONS;
  w.integrationParameters.contact_natural_frequency = CONTACT_NATURAL_FREQUENCY;
  w.integrationParameters.normalizedAllowedLinearError =
    NORMALIZED_ALLOWED_LINEAR_ERROR;
  w.integrationParameters.normalizedPredictionDistance =
    NORMALIZED_PREDICTION_DISTANCE;
  return w;
}

/**
 * P2-H01: 200 empty open/close cycles + 50 drops to bare floor.
 * Verifies 0 NaN, joint angles stay strictly inside [-0.15, 0.70] ± 0.02 rad,
 * and prong tip penetration <= 0.12 cm.
 */
async function testClawMechanismStability() {
  await RAPIER.init();
  const world = createBareWorld();
  buildCabinetStaticColliders(world);
  const rig = new ClawRig(world, { x: 2.0, y: HUB_REST_Y, z: -18.0 });
  const emptyMap = new Map();

  let nanCount = 0;
  let maxLimitViolationRad = 0;
  let maxPenCm = 0;

  const checkRigInvariants = () => {
    const angles = rig.readProngAngles();
    const hp = rig.hubBody.translation();
    if (!Number.isFinite(hp.x) || !Number.isFinite(hp.y) || !Number.isFinite(hp.z)) {
      nanCount++;
    }
    for (let i = 0; i < 3; i++) {
      const a = angles[i];
      if (!Number.isFinite(a)) {
        nanCount++;
        continue;
      }
      if (a < PRONG_MIN_LIMIT_ANGLE) {
        maxLimitViolationRad = Math.max(
          maxLimitViolationRad,
          PRONG_MIN_LIMIT_ANGLE - a
        );
      }
      if (a > PRONG_MAX_LIMIT_ANGLE) {
        maxLimitViolationRad = Math.max(
          maxLimitViolationRad,
          a - PRONG_MAX_LIMIT_ANGLE
        );
      }
    }
    const c = rig.collectStepContacts(emptyMap, FIXED_DT);
    if (c.maxProngPenetrationCm > maxPenCm) {
      maxPenCm = c.maxProngPenetrationCm;
    }
  };

  // Part A: 200 open/close cycles in mid-air
  for (let cycle = 0; cycle < 200; cycle++) {
    const target = cycle % 2 === 0 ? PRONG_OPEN_ANGLE : PRONG_CLOSE_TARGET_ANGLE;
    rig.setMotorTargets([target, target, target], BASE_CLAW_MOTOR_MAX_TORQUE);
    for (let s = 0; s < 14; s++) {
      rig.setNextHubPose(
        { x: 2.0, y: HUB_REST_Y, z: -18.0 },
        { x: 0, y: 0, z: 0, w: 1 }
      );
      world.step();
      checkRigInvariants();
    }
  }

  // Part B: 50 drops to bare cabinet floor (avoiding chute)
  const rng = createSeededRng(20260201);
  let minFloorClearance = 99;
  for (let d = 0; d < 50; d++) {
    let x = -3.0 + rng() * 11.0;
    let z = -29.0 + rng() * 19.0;
    if (isInsideChuteOpeningXZ(x, z, 4.8)) {
      x = 4.0;
      z = -18.0;
    }
    let hubY = HUB_REST_Y;
    rig.resetPose({ x, y: hubY, z }, { x: 0, y: 0, z: 0, w: 1 }, PRONG_OPEN_ANGLE);

    // Lower until closed-reach floor safety margin, then close cleanly with zero floor penetration
    const floorY = getFloorSurfaceY(z);
    const minSafeHubY =
      floorY + SAFETY_FLOOR_MARGIN + PRONG_MAX_CLOSED_TIP_REACH;
    rig.setMotorTargets(
      [PRONG_OPEN_ANGLE, PRONG_OPEN_ANGLE, PRONG_OPEN_ANGLE],
      BASE_CLAW_MOTOR_MAX_TORQUE * 0.7
    );
    for (let s = 0; s < 160; s++) {
      if (hubY <= minSafeHubY + 0.04) break;
      hubY -= Math.min(10.0 * FIXED_DT, hubY - minSafeHubY);
      rig.setNextHubPose({ x, y: hubY, z }, { x: 0, y: 0, z: 0, w: 1 });
      world.step();
      checkRigInvariants();
      const clr = rig.getLowestProngTipY() - floorY;
      if (clr < minFloorClearance) minFloorClearance = clr;
    }

    // Close prongs near floor
    rig.setMotorTargets(
      [PRONG_CLOSE_TARGET_ANGLE, PRONG_CLOSE_TARGET_ANGLE, PRONG_CLOSE_TARGET_ANGLE],
      BASE_CLAW_MOTOR_MAX_TORQUE
    );
    for (let s = 0; s < 30; s++) {
      rig.setNextHubPose({ x, y: hubY, z }, { x: 0, y: 0, z: 0, w: 1 });
      world.step();
      checkRigInvariants();
    }
  }

  world.free();

  return {
    pass:
      nanCount === 0 &&
      maxLimitViolationRad <= 0.02 &&
      maxPenCm <= 0.12,
    openCloseCycles: 200,
    floorDrops: 50,
    nanCount,
    maxLimitViolationRad: Number(maxLimitViolationRad.toFixed(4)),
    maxProngPenetrationCm: Number(maxPenCm.toFixed(4)),
    minFloorClearanceCm: Number(minFloorClearance.toFixed(3)),
  };
}

/**
 * P2-H02: Random 50 drop positions over settled plushie piles.
 * Verifies plushie directly beneath hub is depressed <= 0.4 cm during LOWERING,
 * and stop hub height vs first contact hub height <= 0.5 cm.
 */
async function testLoweringStopAccuracy(world: ClawPhysicsWorld) {
  const rng = createSeededRng(20260202);
  const layouts = [];
  for (let i = 0; i < 4; i++) {
    world.resetWithSeed(PILE_TEST_SEEDS[i]);
    layouts.push(world.getLayout());
  }

  let worstDepressionCm = 0;
  let worstStopDeltaCm = 0;
  let checked = 0;

  for (let trial = 0; trial < 50; trial++) {
    const layout = layouts[trial % layouts.length];
    world.applyLayout(layout);

    // Pick a random pile position (avoiding chute) where a plushie sits below the hub
    let tx = 0;
    let tz = -18;
    for (let attempt = 0; attempt < 20; attempt++) {
      const rx = -8.5 + rng() * 17.0;
      const rz = -30.0 + rng() * 23.0;
      if (rx < -2.6 && rz > -11.2) continue;
      tx = rx;
      tz = rz;
      break;
    }

    world.setClawPosition(tx, tz);
    // Find plushie closest directly beneath (tx, tz)
    let underRec = null;
    let bestTopY = -Infinity;
    for (const rec of world.getRecordsReadonly()) {
      const com = rec.body.worldCom();
      if (Math.hypot(com.x - tx, com.z - tz) <= 1.8 && com.y > bestTopY) {
        bestTopY = com.y;
        underRec = rec;
      }
    }
    const initUnderY = underRec ? underRec.body.worldCom().y : null;

    world.triggerDrop();
    let minUnderY = initUnderY ?? 0;

    for (let s = 0; s < 350; s++) {
      world.stepSingleFixedSubstep();
      if (underRec && initUnderY !== null) {
        const yNow = underRec.body.worldCom().y;
        if (yNow < minUnderY) minUnderY = yNow;
      }
      if (world.getPhase() === 'GRABBING') {
        const tel = world.getGrabTelemetry();
        if (
          tel.loweringFirstContactHubY !== null &&
          tel.loweringStopHubY !== null
        ) {
          const delta = Math.abs(
            tel.loweringStopHubY - tel.loweringFirstContactHubY
          );
          if (delta > worstStopDeltaCm) worstStopDeltaCm = delta;
        }
        break;
      }
    }

    if (initUnderY !== null) {
      const dep = Math.max(0, initUnderY - minUnderY);
      if (dep > worstDepressionCm) worstDepressionCm = dep;
      checked++;
    }
  }

  return {
    pass: worstDepressionCm <= 0.4 && worstStopDeltaCm <= 0.5,
    trials: 50,
    plushUnderHubChecked: checked,
    worstDepressionCm: Number(worstDepressionCm.toFixed(4)),
    worstStopDeltaCm: Number(worstStopDeltaCm.toFixed(4)),
  };
}

/**
 * P2-H05: Single-prong nudge scenario (20 trials).
 * Places a single upright/reclining plushie on the cabinet floor and positions the claw
 * so ONLY Prong 0 sweeps into its flank -> verifies >= 50% move >= 1.5 cm or rotate >= 25 deg.
 */
async function testSingleProngNudge() {
  await RAPIER.init();
  const rng = createSeededRng(20260205);
  const speciesPool = [
    'honey_bear',
    'cream_bunny',
    'peach_shiba',
    'berry_cat',
    'seasalt_penguin',
    'yuzu_duck',
  ] as const;
  let nudgedCount = 0;
  const trials = 20;

  for (let i = 0; i < trials; i++) {
    const world = createBareWorld();
    buildCabinetStaticColliders(world);
    const sp = speciesPool[i % speciesPool.length];
    const px = 2.0;
    const pz = -18.0;
    const { body } = createPlushRigidBody(world, sp, [px, CABINET_FLOOR_Y + 0.15, pz], {
      x: 0,
      y: Math.sin(rng() * Math.PI),
      z: 0,
      w: Math.cos(rng() * Math.PI),
    });
    for (let s = 0; s < 50; s++) world.step();

    const startCom = { ...body.worldCom() };
    const startQ = { ...body.rotation() };

    // Position claw offset opposite Prong 0's azimuth (-30 deg) scaled for CLAW_SCALE=0.94
    const az0 = PRONG_AZIMUTHS[0];
    const ux = Math.cos(az0);
    const uz = -Math.sin(az0);
    const offset = 1.75 + rng() * 0.45;
    const clawX = startCom.x - ux * offset;
    const clawZ = startCom.z - uz * offset;

    let hubY = CABINET_FLOOR_Y + 5.8;
    const rig = new ClawRig(
      world,
      { x: clawX, y: hubY, z: clawZ },
      { x: 0, y: 0, z: 0, w: 1 },
      PRONG_OPEN_ANGLE
    );

    // Lower gently so Prong 0 descends beside plushie's side
    rig.setTipFriction(0.08, true);
    rig.setMotorTargets([0.52, 0.52, 0.52], BASE_CLAW_MOTOR_MAX_TORQUE * 0.35);
    for (let s = 0; s < 50; s++) {
      const tipY = rig.getLowestProngTipY();
      if (tipY <= CABINET_FLOOR_Y + 0.4) break;
      hubY -= 6.0 * FIXED_DT;
      rig.setNextHubPose({ x: clawX, y: hubY, z: clawZ }, { x: 0, y: 0, z: 0, w: 1 });
      world.step();
    }

    // Close prongs via motor: Prong 0 sweeps inward and hooks/nudges the plushie!
    rig.setTipFriction(1.25, false);
    rig.setMotorTargets(
      [PRONG_CLOSE_TARGET_ANGLE, PRONG_CLOSE_TARGET_ANGLE, PRONG_CLOSE_TARGET_ANGLE],
      BASE_CLAW_MOTOR_MAX_TORQUE
    );
    for (let s = 0; s < 85; s++) {
      rig.setNextHubPose({ x: clawX, y: hubY, z: clawZ }, { x: 0, y: 0, z: 0, w: 1 });
      world.step();
    }
    // Lift away & let plushie finish tumbling
    for (let s = 0; s < 90; s++) {
      hubY += 10.0 * FIXED_DT;
      rig.setNextHubPose({ x: clawX, y: hubY, z: clawZ }, { x: 0, y: 0, z: 0, w: 1 });
      world.step();
    }

    const endCom = body.worldCom();
    const endQ = body.rotation();
    const disp = Math.hypot(endCom.x - startCom.x, endCom.z - startCom.z);
    const rotDeg = quatAngleDeg(startQ, endQ);
    if (disp >= 1.5 || rotDeg >= 25.0) {
      nudgedCount++;
    }
    world.free();
  }

  return {
    pass: nudgedCount / trials >= 0.5,
    trials,
    nudgedCount,
    nudgeRate: Number((nudgedCount / trials).toFixed(4)),
  };
}

async function main() {
  const trialsArg = process.argv.find((a) => a.startsWith('--trials='));
  const trialsPerGroup = trialsArg ? Number(trialsArg.split('=')[1]) : 60;

  const world = new ClawPhysicsWorld();
  await world.init(PILE_TEST_SEEDS[0]);

  console.log('Running P2-H01 (Claw mechanism stability)...');
  const h01 = await testClawMechanismStability();

  console.log('Running P2-H02 (50-position lowering stop accuracy)...');
  const h02 = await testLoweringStopAccuracy(world);

  console.log('Running P2-H05 (Single-prong nudge)...');
  const h05 = await testSingleProngNudge();

  console.log('Running P2-H07 (lint-no-scripted-motion)...');
  let h07Pass = false;
  try {
    execFileSync('node', ['scripts/physics/lint-no-scripted-motion.mjs'], {
      stdio: 'pipe',
    });
    h07Pass = true;
  } catch {
    h07Pass = false;
  }
  const h07 = { pass: h07Pass };

  console.log(
    `Running P2-H03 / H04 / H06 / H08 / H09 (Monte Carlo bench, ${trialsPerGroup} trials/group)...`
  );
  const bench = await runGrabBench({
    trialsPerGroup,
    preset: 'arcade',
    writeReport: true,
  });

  const g = bench.groups;
  const h03 = {
    pass:
      g.commonCentered.liftRate >= 0.65 &&
      g.commonCentered.liftRate <= 0.85 &&
      g.commonMidOffset.liftRate >= 0.25 &&
      g.commonMidOffset.liftRate <= 0.55 &&
      g.commonFarOffset.liftRate <= 0.15 &&
      g.commonFarOffset.pushed1CmRate >= 0.5 &&
      g.redpandaCentered.liftRate >= 0.4 &&
      g.redpandaCentered.liftRate <= 0.6 &&
      g.capybaraCentered.liftRate >= 0.25 &&
      g.capybaraCentered.liftRate <= 0.45 &&
      g.unicornCentered.liftRate >= 0.45 &&
      g.unicornCentered.liftRate <= 0.7 &&
      g.buried.liftRate <= 0.1 &&
      g.buried.disturbedPileRate >= 0.7,
    rates: {
      commonCentered: g.commonCentered.liftRate,
      commonMidOffset: g.commonMidOffset.liftRate,
      commonFarOffsetLift: g.commonFarOffset.liftRate,
      commonFarOffsetPushed1Cm: g.commonFarOffset.pushed1CmRate,
      redpandaCentered: g.redpandaCentered.liftRate,
      capybaraCentered: g.capybaraCentered.liftRate,
      unicornCentered: g.unicornCentered.liftRate,
      buriedLift: g.buried.liftRate,
      buriedDisturbed: g.buried.disturbedPileRate,
    },
  };

  const h04 = {
    pass: g.commonMidOffset.slipAfter2CmRate >= 0.2,
    slipAfter2CmCount: g.commonMidOffset.slipAfter2CmCount,
    trials: g.commonMidOffset.trials,
    slipAfter2CmRate: g.commonMidOffset.slipAfter2CmRate,
  };

  const maxSpeedAcrossAll = Math.max(
    g.commonCentered.maxNonFreefallSpeed,
    g.commonMidOffset.maxNonFreefallSpeed,
    g.commonFarOffset.maxNonFreefallSpeed,
    g.redpandaCentered.maxNonFreefallSpeed,
    g.capybaraCentered.maxNonFreefallSpeed,
    g.unicornCentered.maxNonFreefallSpeed,
    g.buried.maxNonFreefallSpeed
  );
  const totalCeilingBreaches =
    g.commonCentered.ceilingBreaches +
    g.commonMidOffset.ceilingBreaches +
    g.commonFarOffset.ceilingBreaches +
    g.redpandaCentered.ceilingBreaches +
    g.capybaraCentered.ceilingBreaches +
    g.unicornCentered.ceilingBreaches +
    g.buried.ceilingBreaches;

  const h06 = {
    pass: maxSpeedAcrossAll <= 60.0 && totalCeilingBreaches === 0,
    maxNonFreefallSpeedCmPerSec: Number(maxSpeedAcrossAll.toFixed(2)),
    ceilingBreaches: totalCeilingBreaches,
  };

  const ciPerfScale = process.env.CI ? 3.5 : 1;
  const h08 = {
    pass:
      bench.stepPerf.meanMs <= 1.2 * ciPerfScale &&
      bench.stepPerf.p99Ms <= 4.0 * ciPerfScale,
    ...bench.stepPerf,
  };

  const h09 = {
    pass: bench.presetOrdering.orderedCorrectly,
    ...bench.presetOrdering,
  };

  const cases = {
    'P2-H01': h01,
    'P2-H02': h02,
    'P2-H03': h03,
    'P2-H04': h04,
    'P2-H05': h05,
    'P2-H06': h06,
    'P2-H07': h07,
    'P2-H08': h08,
    'P2-H09': h09,
  };

  const outDir = path.resolve('artifacts/pile-p2');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(
    path.join(outDir, 'headless-report.json'),
    JSON.stringify({ phase: 'P2', trialsPerGroup, cases }, null, 2)
  );

  console.log('\n=== P2 HEADLESS CASE RESULTS ===');
  const failed: string[] = [];
  for (const [id, res] of Object.entries(cases)) {
    const ok = (res as { pass: boolean }).pass;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${id}: ${JSON.stringify(res)}`);
    if (!ok) failed.push(id);
  }

  assert(
    failed.length === 0,
    `Phase 2 headless tests failed cases: ${failed.join(', ')}`
  );
  console.log('\n✅ ALL PHASE 2 HEADLESS PHYSICS TESTS PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
