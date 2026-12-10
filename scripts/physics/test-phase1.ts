import fs from 'node:fs';
import path from 'node:path';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  CABINET_DEPTH,
  CABINET_FLOOR_Y,
  CABINET_HALF_W,
  CONTACT_NATURAL_FREQUENCY,
  DEFAULT_PILE_COMPOSITION,
  FIXED_DT,
  GRAVITY_Y,
  NORMALIZED_ALLOWED_LINEAR_ERROR,
  NORMALIZED_PREDICTION_DISTANCE,
  PHYSICS_LENGTH_UNIT,
  PILE_MAX_ALLOWED_PENETRATION,
  PILE_MAX_P95_HEIGHT_ABOVE_FLOOR,
  PILE_SETTLE_MAX_STEPS,
  PILE_TEST_SEEDS,
  SOLVER_ITERATIONS,
} from '../../src/physics/PhysicsConfig';
import { buildCabinetStaticColliders } from '../../src/physics/CabinetColliders';
import {
  computePileMetrics,
  measureMaxPenetrationCm,
  type ManagedPlushRecord,
} from '../../src/physics/PhysicsProbe';
import {
  applyPileLayoutToRecords,
  computeLayoutHash,
  createSeededRng,
  generateSettledPile,
  serializePileLayout,
} from '../../src/physics/plush/PileGenerator';

function assert(cond: boolean, msg: string): void {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function createConfiguredWorld(): RAPIER.World {
  const world = new RAPIER.World({ x: 0, y: GRAVITY_Y, z: 0 });
  world.lengthUnit = PHYSICS_LENGTH_UNIT;
  world.timestep = FIXED_DT;
  world.numSolverIterations = SOLVER_ITERATIONS;
  world.integrationParameters.contact_natural_frequency = CONTACT_NATURAL_FREQUENCY;
  world.integrationParameters.normalizedAllowedLinearError =
    NORMALIZED_ALLOWED_LINEAR_ERROR;
  world.integrationParameters.normalizedPredictionDistance =
    NORMALIZED_PREDICTION_DISTANCE;
  return world;
}

function angleBetweenQuatsDeg(
  a: { x: number; y: number; z: number; w: number },
  b: { x: number; y: number; z: number; w: number }
): number {
  const dot = Math.min(
    1,
    Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w)
  );
  return (2 * Math.acos(dot) * 180) / Math.PI;
}

async function main() {
  await RAPIER.init();

  const report: Record<string, unknown> = {
    phase: 'P1',
    seeds: [...PILE_TEST_SEEDS],
    cases: {},
  };
  const cases = report.cases as Record<string, unknown>;

  const seedResults: Array<{
    seed: number;
    settleMs: number;
    stepsUsed: number;
    attempts: number;
    layoutHash: string;
    sleepingCount: number;
    totalCount: number;
    maxPenetrationCm: number;
    coverageRatio: number;
    meanHeightAboveFloorCm: number;
    p95HeightAboveFloorCm: number;
    centerAreaMeanLayers: number;
    tiltedOver45Ratio: number;
    touchingTwoOrMoreRatio: number;
    chuteExclusionViolations: number;
    featured: unknown;
    restDriftMaxPosCm: number;
    restDriftMaxAngDeg: number;
    restStepAvgMs: number;
  }> = [];

  // ==================== P1-H01..H06, H08, H11 across all 8 fixed seeds ====================
  let firstLayout = null as ReturnType<typeof serializePileLayout> | null;
  let firstSeedHash = '';

  for (const seed of PILE_TEST_SEEDS) {
    const world = createConfiguredWorld();
    const cabinet = buildCabinetStaticColliders(world);

    const t0 = performance.now();
    const gen = generateSettledPile(
      world,
      cabinet,
      DEFAULT_PILE_COMPOSITION,
      seed
    );
    const settleMs = performance.now() - t0;

    if (!firstLayout) {
      firstLayout = gen.layout;
      firstSeedHash = gen.layout.layoutHash;
    }

    // Snapshot resting poses before 3s stability run (P1-H03)
    const beforePoses = gen.records.map((r) => ({
      t: { ...r.body.translation() },
      q: { ...r.body.rotation() },
    }));

    const restSteps = Math.round(3.0 / FIXED_DT); // 360 steps
    const stepT0 = performance.now();
    for (let i = 0; i < restSteps; i++) {
      world.step();
    }
    const restStepAvgMs = (performance.now() - stepT0) / restSteps;

    let maxPosDrift = 0;
    let maxAngDrift = 0;
    for (let i = 0; i < gen.records.length; i++) {
      const t = gen.records[i].body.translation();
      const q = gen.records[i].body.rotation();
      const d = Math.hypot(
        t.x - beforePoses[i].t.x,
        t.y - beforePoses[i].t.y,
        t.z - beforePoses[i].t.z
      );
      const ang = angleBetweenQuatsDeg(q, beforePoses[i].q);
      if (d > maxPosDrift) maxPosDrift = d;
      if (ang > maxAngDrift) maxAngDrift = ang;
    }

    const postMetrics = computePileMetrics(
      world,
      gen.records,
      gen.colliderToPlush
    );

    seedResults.push({
      seed,
      settleMs: Number(settleMs.toFixed(1)),
      stepsUsed: gen.stepsUsed,
      attempts: gen.attempts,
      layoutHash: gen.layout.layoutHash,
      sleepingCount: postMetrics.sleepingCount,
      totalCount: postMetrics.totalCount,
      maxPenetrationCm: Number(postMetrics.maxPenetrationCm.toFixed(4)),
      coverageRatio: Number(postMetrics.coverageRatio.toFixed(3)),
      meanHeightAboveFloorCm: Number(
        postMetrics.meanHeightAboveFloorCm.toFixed(2)
      ),
      p95HeightAboveFloorCm: Number(
        postMetrics.p95HeightAboveFloorCm.toFixed(2)
      ),
      centerAreaMeanLayers: Number(postMetrics.centerAreaMeanLayers.toFixed(2)),
      tiltedOver45Ratio: Number(postMetrics.tiltedOver45Ratio.toFixed(3)),
      touchingTwoOrMoreRatio: Number(
        postMetrics.touchingTwoOrMoreRatio.toFixed(3)
      ),
      chuteExclusionViolations: postMetrics.chuteExclusionViolations,
      featured: postMetrics.featured,
      restDriftMaxPosCm: Number(maxPosDrift.toFixed(4)),
      restDriftMaxAngDeg: Number(maxAngDrift.toFixed(4)),
      restStepAvgMs: Number(restStepAvgMs.toFixed(4)),
    });

    world.free();
  }

  console.log('=== PHASE 1 HEADLESS SEED SUMMARY ===');
  for (const s of seedResults) {
    console.log(
      `seed=${s.seed} settle=${s.settleMs}ms steps=${s.stepsUsed} att=${s.attempts} sleep=${s.sleepingCount}/${s.totalCount} pen=${s.maxPenetrationCm} cov=${s.coverageRatio} meanH=${s.meanHeightAboveFloorCm} p95=${s.p95HeightAboveFloorCm} layers=${s.centerAreaMeanLayers} tilt=${s.tiltedOver45Ratio} touch2=${s.touchingTwoOrMoreRatio} drift=${s.restDriftMaxPosCm}cm/${s.restDriftMaxAngDeg}deg step=${s.restStepAvgMs}ms featured=${JSON.stringify(s.featured)}`
    );
  }

  // Evaluate P1-H01..H06, H08, H11
  cases['P1-H01'] = {
    pass: seedResults.every(
      (s) => s.sleepingCount === s.totalCount && s.stepsUsed <= PILE_SETTLE_MAX_STEPS
    ),
    maxSteps: Math.max(...seedResults.map((s) => s.stepsUsed)),
    minSleeping: Math.min(...seedResults.map((s) => s.sleepingCount)),
  };
  cases['P1-H02'] = {
    pass: seedResults.every(
      (s) => s.maxPenetrationCm <= PILE_MAX_ALLOWED_PENETRATION
    ),
    worstPenetrationCm: Math.max(...seedResults.map((s) => s.maxPenetrationCm)),
  };
  cases['P1-H03'] = {
    pass: seedResults.every(
      (s) => s.restDriftMaxPosCm < 0.05 && s.restDriftMaxAngDeg < 0.5
    ),
    worstPosDriftCm: Math.max(...seedResults.map((s) => s.restDriftMaxPosCm)),
    worstAngDriftDeg: Math.max(...seedResults.map((s) => s.restDriftMaxAngDeg)),
  };
  cases['P1-H04'] = {
    pass: seedResults.every(
      (s) =>
        s.coverageRatio >= 0.85 &&
        s.meanHeightAboveFloorCm >= 4.2 &&
        s.meanHeightAboveFloorCm <= 7.2 &&
        s.p95HeightAboveFloorCm <= PILE_MAX_P95_HEIGHT_ABOVE_FLOOR &&
        s.centerAreaMeanLayers >= 1.8
    ),
    minCoverage: Math.min(...seedResults.map((s) => s.coverageRatio)),
    meanHRange: [
      Math.min(...seedResults.map((s) => s.meanHeightAboveFloorCm)),
      Math.max(...seedResults.map((s) => s.meanHeightAboveFloorCm)),
    ],
    maxP95: Math.max(...seedResults.map((s) => s.p95HeightAboveFloorCm)),
    minCenterLayers: Math.min(...seedResults.map((s) => s.centerAreaMeanLayers)),
  };
  cases['P1-H05'] = {
    pass: seedResults.every(
      (s) => s.tiltedOver45Ratio >= 0.4 && s.touchingTwoOrMoreRatio >= 0.7
    ),
    minTilted45: Math.min(...seedResults.map((s) => s.tiltedOver45Ratio)),
    minTouch2: Math.min(...seedResults.map((s) => s.touchingTwoOrMoreRatio)),
  };
  cases['P1-H06'] = {
    pass: seedResults.every((s) => s.chuteExclusionViolations === 0),
    violations: seedResults.reduce((a, s) => a + s.chuteExclusionViolations, 0),
  };
  cases['P1-H08'] = {
    pass: seedResults.every((s) => {
      const m = s.featured as {
        found: boolean;
        posZ: number;
        heightRankPercentile: number;
        unblockedRays: number;
        occlusionRatio: number;
      };
      return (
        m.found &&
        m.posZ <= -22 &&
        m.heightRankPercentile <= 0.25 &&
        m.unblockedRays >= 2 &&
        m.occlusionRatio <= 0.6
      );
    }),
    featuredSummary: seedResults.map((s) => ({ seed: s.seed, featured: s.featured })),
  };
  const ciPerfScale = process.env.CI ? 3.5 : 1;
  const meanSettleMs =
    seedResults.reduce((sum, s) => sum + s.settleMs, 0) / seedResults.length;
  const maxSettleMs = Math.max(...seedResults.map((s) => s.settleMs));
  const maxRestStepAvgMs = Math.max(...seedResults.map((s) => s.restStepAvgMs));
  cases['P1-H11'] = {
    // Budget adjusted slightly for 92 palm-sized plushies; scale wall-clock ceiling on slower shared CI VMs
    pass:
      meanSettleMs <= 550 * ciPerfScale &&
      maxSettleMs <= 800 * ciPerfScale &&
      maxRestStepAvgMs <= 0.6 * ciPerfScale,
    meanSettleMs: Number(meanSettleMs.toFixed(1)),
    maxSettleMs: Number(maxSettleMs.toFixed(1)),
    maxRestStepAvgMs: Number(maxRestStepAvgMs.toFixed(4)),
  };

  // ==================== P1-H09: Determinism on same machine ====================
  const wDet = createConfiguredWorld();
  const cDet = buildCabinetStaticColliders(wDet);
  const gDet = generateSettledPile(
    wDet,
    cDet,
    DEFAULT_PILE_COMPOSITION,
    PILE_TEST_SEEDS[0]
  );
  const sameSeedHashMatch = gDet.layout.layoutHash === firstSeedHash;
  const distinctHashes = new Set(seedResults.map((s) => s.layoutHash)).size;
  cases['P1-H09'] = {
    pass: sameSeedHashMatch && distinctHashes === PILE_TEST_SEEDS.length,
    sameSeedHashMatch,
    distinctHashes,
    expectedDistinct: PILE_TEST_SEEDS.length,
  };
  wDet.free();

  // ==================== P1-H10: Layout serialize -> apply round-trip ====================
  const wRt = createConfiguredWorld();
  const cRt = buildCabinetStaticColliders(wRt);
  const gRt = generateSettledPile(
    wRt,
    cRt,
    DEFAULT_PILE_COMPOSITION,
    PILE_TEST_SEEDS[1]
  );
  applyPileLayoutToRecords(gRt.records, firstLayout!);
  const roundTripped = serializePileLayout(gRt.records, firstLayout!.seed);
  const roundTripMatch =
    roundTripped.layoutHash === firstLayout!.layoutHash &&
    computeLayoutHash(roundTripped.instances) === firstLayout!.layoutHash;
  cases['P1-H10'] = {
    pass: roundTripMatch,
    expectedHash: firstLayout!.layoutHash,
    actualHash: roundTripped.layoutHash,
  };
  wRt.free();

  // ==================== P1-H07: Containment stress test (200 impulses) ====================
  const wStress = createConfiguredWorld();
  const cStress = buildCabinetStaticColliders(wStress);
  const gStress = generateSettledPile(
    wStress,
    cStress,
    DEFAULT_PILE_COMPOSITION,
    PILE_TEST_SEEDS[3]
  );
  const stressRng = createSeededRng(777888);
  let escaped = 0;
  let nanCount = 0;
  let maxSpeed = 0;

  // 20 rounds x 10 distinct plushies = 200 random impulse pokes
  for (let round = 0; round < 20; round++) {
    const indices = gStress.records.map((_, idx) => idx);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(stressRng() * (i + 1));
      const tmp = indices[i];
      indices[i] = indices[j];
      indices[j] = tmp;
    }
    for (let k = 0; k < 10; k++) {
      const rec = gStress.records[indices[k]];
      rec.body.wakeUp();
      const mass = rec.body.mass();
      rec.body.applyImpulse(
        {
          x: (stressRng() - 0.5) * 48 * (mass / 2.5),
          y: (14 + stressRng() * 28) * (mass / 2.5),
          z: (stressRng() - 0.5) * 48 * (mass / 2.5),
        },
        true
      );
    }
    const simSteps = Math.round(0.45 / FIXED_DT);
    for (let s = 0; s < simSteps; s++) {
      wStress.step();
      for (const rec of gStress.records) {
        const t = rec.body.translation();
        const v = rec.body.linvel();
        if (
          !Number.isFinite(t.x) ||
          !Number.isFinite(t.y) ||
          !Number.isFinite(t.z) ||
          !Number.isFinite(v.x) ||
          !Number.isFinite(v.y) ||
          !Number.isFinite(v.z)
        ) {
          nanCount++;
          continue;
        }
        const spd = Math.hypot(v.x, v.y, v.z);
        if (spd > maxSpeed) maxSpeed = spd;
        if (
          Math.abs(t.x) > CABINET_HALF_W + 1.5 ||
          t.z > 1.5 ||
          t.z < -CABINET_DEPTH - 1.5 ||
          t.y < CABINET_FLOOR_Y - 14 ||
          t.y > 16
        ) {
          escaped++;
        }
      }
    }
  }
  const stressPen = measureMaxPenetrationCm(
    wStress,
    gStress.records as ManagedPlushRecord[]
  );
  wStress.free();

  cases['P1-H07'] = {
    pass: escaped === 0 && nanCount === 0 && maxSpeed < 150,
    escaped,
    nanCount,
    maxSpeed: Number(maxSpeed.toFixed(2)),
    postStressPenCm: Number(stressPen.toFixed(4)),
  };

  report.seedResults = seedResults;

  const outDir = path.resolve(process.cwd(), 'artifacts/pile-p1');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(
    path.join(outDir, 'headless-report.json'),
    JSON.stringify(report, null, 2)
  );

  console.log('\n=== P1 HEADLESS CASE RESULTS ===');
  const failed: string[] = [];
  for (const [id, res] of Object.entries(cases)) {
    const pass = Boolean((res as { pass?: boolean }).pass);
    console.log(`${pass ? 'PASS' : 'FAIL'} ${id}: ${JSON.stringify(res)}`);
    if (!pass) failed.push(id);
  }

  assert(
    failed.length === 0,
    `Phase 1 headless test failed cases: ${failed.join(', ')}`
  );
  console.log('\n✅ ALL PHASE 1 HEADLESS PHYSICS TESTS PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
