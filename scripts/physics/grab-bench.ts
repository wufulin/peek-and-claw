import fs from 'node:fs';
import path from 'node:path';
import {
  ClawPhysicsWorld,
  type GripPresetId,
  type PlushSpeciesId,
} from '../../src/physics/ClawPhysicsWorld';
import {
  CABINET_FLOOR_Y,
  CHUTE_CENTER_Z,
  CHUTE_DROP_X,
  CLAW_BOUNDS,
  DEFAULT_GRIP_PRESET,
  FIXED_DT,
  PILE_TEST_SEEDS,
} from '../../src/physics/PhysicsConfig';
import {
  createSeededRng,
  serializePileLayout,
  type PileLayout,
} from '../../src/physics/plush/PileGenerator';

const COMMON_SPECIES = new Set<PlushSpeciesId>([
  'honey_bear',
  'cream_bunny',
  'peach_shiba',
  'berry_cat',
  'seasalt_penguin',
  'yuzu_duck',
]);

export interface GrabTrialOutcome {
  targetInstanceId: string;
  targetSpecies: PlushSpeciesId;
  offsetCm: number;
  exposure: number;
  maxLiftCm: number;
  carriedToRelease: boolean;
  captured: boolean;
  slippedAfter2Cm: boolean;
  targetMovedCm: number;
  targetRotatedDeg: number;
  neighborMovedMaxCm: number;
  maxSpeedNonFreefall: number;
  ceilingBreach: boolean;
  stepsRun: number;
  grabQuality: string;
  peakGripMargin: number;
}

export interface GroupSummary {
  trials: number;
  liftCount: number;
  liftRate: number;
  captureRate: number;
  slipAfter2CmCount: number;
  slipAfter2CmRate: number;
  pushed1CmRate: number;
  disturbedPileRate: number;
  meanMaxLiftCm: number;
  maxNonFreefallSpeed: number;
  ceilingBreaches: number;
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

function clampToClawBounds(x: number, z: number): [number, number] {
  return [
    Math.max(CLAW_BOUNDS.minX + 0.3, Math.min(CLAW_BOUNDS.maxX - 0.3, x)),
    Math.max(CLAW_BOUNDS.minZ + 0.3, Math.min(CLAW_BOUNDS.maxZ - 0.3, z)),
  ];
}

function isReachableByClaw(x: number, z: number, pad = 1.1): boolean {
  // Exclude acrylic Prize Chute guard footprint where descending open prongs collide with the rigid wall
  if (x < -2.6 && z > -11.2) return false;
  return (
    x >= CLAW_BOUNDS.minX + pad &&
    x <= CLAW_BOUNDS.maxX - pad &&
    z >= CLAW_BOUNDS.minZ + pad &&
    z <= CLAW_BOUNDS.maxZ - pad
  );
}

/**
 * Runs a single full physical grab cycle from IDLE -> LOWERING -> GRABBING -> LIFTING -> RETURNING -> RELEASING/IDLE
 * and records exact emergent physical telemetry without any velocity overrides.
 */
export function runSingleGrabTrial(
  world: ClawPhysicsWorld,
  layout: PileLayout,
  targetInstanceId: string,
  aimX: number,
  aimZ: number,
  offsetCm: number,
  exposure: number,
  preset: GripPresetId,
  stepTimesOut?: number[]
): GrabTrialOutcome {
  world.setGripPreset(preset);
  world.applyLayout(layout);

  const [cx, cz] = clampToClawBounds(aimX, aimZ);
  world.setClawPosition(cx, cz);

  const initialPos = new Map<
    string,
    { x: number; y: number; z: number; q: { x: number; y: number; z: number; w: number } }
  >();
  let targetSpecies: PlushSpeciesId = 'honey_bear';
  let startTargetY = CABINET_FLOOR_Y;

  for (const rec of world.getRecordsReadonly()) {
    const com = rec.body.worldCom();
    const q = rec.body.rotation();
    initialPos.set(rec.instanceId, {
      x: com.x,
      y: com.y,
      z: com.z,
      q: { x: q.x, y: q.y, z: q.z, w: q.w },
    });
    if (rec.instanceId === targetInstanceId) {
      targetSpecies = rec.speciesId;
      startTargetY = com.y;
    }
  }

  world.triggerDrop();

  let maxLiftCm = 0;
  let carriedToRelease = false;
  let captured = false;
  let peakGripMargin = 0;
  let grabQuality = 'none';
  let maxSpeedNonFreefall = 0;
  let ceilingBreach = false;
  let reachedReleasing = false;
  let stepsRun = 0;

  const MAX_STEPS = Math.round(9.5 / FIXED_DT); // up to 9.5s sim time
  for (let s = 0; s < MAX_STEPS; s++) {
    const t0 = performance.now();
    world.stepSingleFixedSubstep();
    const dtMs = performance.now() - t0;
    if (stepTimesOut) stepTimesOut.push(dtMs);
    stepsRun++;

    const phase = world.getPhase();
    const tel = world.getGrabTelemetry();
    if (tel.gripMargin > peakGripMargin) peakGripMargin = tel.gripMargin;
    if (tel.lastGrabQuality !== 'none') grabQuality = tel.lastGrabQuality;

    const inControlledGrab =
      phase === 'LOWERING' || phase === 'GRABBING' || phase === 'LIFTING' || phase === 'RETURNING';

    for (const rec of world.getRecordsReadonly()) {
      if (rec.disabledInShaft) continue;
      const com = rec.body.worldCom();
      const v = rec.body.linvel();
      const spd = Math.hypot(v.x, v.y, v.z);
      if (com.y > 10.0) ceilingBreach = true;
      // Exclude downward freefall (vy < -25) when checking explosion velocity cap
      if (inControlledGrab && v.y > -25.0 && spd > maxSpeedNonFreefall) {
        maxSpeedNonFreefall = spd;
      }

      if (rec.instanceId === targetInstanceId) {
        const lift = com.y - startTargetY;
        if (lift > maxLiftCm) maxLiftCm = lift;
        if (rec.captured) captured = true;
      }
    }

    if (phase === 'RELEASING' && !reachedReleasing) {
      reachedReleasing = true;
      const targetRec = world
        .getRecordsReadonly()
        .find((r) => r.instanceId === targetInstanceId);
      if (targetRec) {
        const com = targetRec.body.worldCom();
        const distChute = Math.hypot(com.x - CHUTE_DROP_X, com.z - CHUTE_CENTER_Z);
        // True physical check at the exact moment of RELEASING: plushie actually arrived
        // suspended above the Prize Chute (not dropped mid-air during RETURNING!)
        if (
          distChute < 5.0 &&
          com.y > CABINET_FLOOR_Y + 6.5
        ) {
          carriedToRelease = true;
        }
      }
    }

    // Stop once cycle returns to IDLE (or 0.6s into SCORING)
    if (s > 30 && (phase === 'IDLE' || phase === 'SCORING')) {
      break;
    }
  }

  // Let any falling plushies settle briefly (0.35s) to measure final displacement accurately
  for (let s = 0; s < 42; s++) {
    world.stepSingleFixedSubstep();
  }

  let targetMovedCm = 0;
  let targetRotatedDeg = 0;
  let neighborMovedMaxCm = 0;

  for (const rec of world.getRecordsReadonly()) {
    const init = initialPos.get(rec.instanceId);
    if (!init) continue;
    const com = rec.body.worldCom();
    const d = Math.hypot(com.x - init.x, com.y - init.y, com.z - init.z);
    if (rec.instanceId === targetInstanceId) {
      if (rec.captured) captured = true;
      targetMovedCm = d;
      targetRotatedDeg = quatAngleDeg(rec.body.rotation(), init.q);
    } else if (d > neighborMovedMaxCm) {
      neighborMovedMaxCm = d;
    }
  }

  const liftedSuccess = carriedToRelease || captured;
  const slippedAfter2Cm = !liftedSuccess && maxLiftCm >= 2.0;

  return {
    targetInstanceId,
    targetSpecies,
    offsetCm,
    exposure,
    maxLiftCm: Number(maxLiftCm.toFixed(2)),
    carriedToRelease: liftedSuccess,
    captured,
    slippedAfter2Cm,
    targetMovedCm: Number(targetMovedCm.toFixed(2)),
    targetRotatedDeg: Number(targetRotatedDeg.toFixed(1)),
    neighborMovedMaxCm: Number(neighborMovedMaxCm.toFixed(2)),
    maxSpeedNonFreefall: Number(maxSpeedNonFreefall.toFixed(2)),
    ceilingBreach,
    stepsRun,
    grabQuality,
    peakGripMargin: Number(peakGripMargin.toFixed(2)),
  };
}

function summarize(outcomes: GrabTrialOutcome[]): GroupSummary {
  const n = Math.max(1, outcomes.length);
  const liftCount = outcomes.filter((o) => o.carriedToRelease).length;
  const capCount = outcomes.filter((o) => o.captured).length;
  const slipCount = outcomes.filter((o) => o.slippedAfter2Cm).length;
  // Spec P2-H03 ("推倒/位移 >= 1 cm"): count either COM displacement >= 1.0 cm or knockover >= 25 deg
  const pushCount = outcomes.filter(
    (o) => o.targetMovedCm >= 1.0 || o.targetRotatedDeg >= 25.0
  ).length;
  const disturbCount = outcomes.filter((o) => o.neighborMovedMaxCm >= 0.8).length;
  const meanMaxLiftCm =
    outcomes.reduce((s, o) => s + o.maxLiftCm, 0) / n;
  const maxNonFreefallSpeed = Math.max(
    0,
    ...outcomes.map((o) => o.maxSpeedNonFreefall)
  );
  const ceilingBreaches = outcomes.filter((o) => o.ceilingBreach).length;
  return {
    trials: outcomes.length,
    liftCount,
    liftRate: Number((liftCount / n).toFixed(4)),
    captureRate: Number((capCount / n).toFixed(4)),
    slipAfter2CmCount: slipCount,
    slipAfter2CmRate: Number((slipCount / n).toFixed(4)),
    pushed1CmRate: Number((pushCount / n).toFixed(4)),
    disturbedPileRate: Number((disturbCount / n).toFixed(4)),
    meanMaxLiftCm: Number(meanMaxLiftCm.toFixed(2)),
    maxNonFreefallSpeed: Number(maxNonFreefallSpeed.toFixed(2)),
    ceilingBreaches,
  };
}

/**
 * Generates an exposed top-of-pile layout for a specific species (e.g. Red Panda or Capybara
 * when all instances in a settled pile happened to be under Layer 2), settled naturally via physics.
 */
function buildExposedSpeciesVariantLayout(
  world: ClawPhysicsWorld,
  baseLayout: PileLayout,
  speciesId: PlushSpeciesId,
  rng: () => number
): { layout: PileLayout; instanceId: string; com: { x: number; y: number; z: number }; exposure: number } | null {
  world.applyLayout(baseLayout);
  const exposed = world
    .getExposedPlushies(90)
    .filter(
      (c) =>
        c.speciesId === speciesId &&
        c.exposure >= 0.6 &&
        isReachableByClaw(c.com.x, c.com.z, 1.3)
    );
  if (exposed.length > 0) {
    const pick = exposed[Math.floor(rng() * exposed.length)];
    return {
      layout: baseLayout,
      instanceId: pick.instanceId,
      com: pick.com,
      exposure: pick.exposure,
    };
  }

  // Fallback: place one instance of speciesId on an open crest spot of the settled pile and settle naturally
  const instIdx = baseLayout.instances.findIndex((i) => i.speciesId === speciesId);
  if (instIdx < 0) return null;
  const cloned: PileLayout = {
    ...baseLayout,
    instances: baseLayout.instances.map((i) => ({
      ...i,
      p: [...i.p] as [number, number, number],
      q: [...i.q] as [number, number, number, number],
    })),
  };
  let dropX = -3.0 + rng() * 9.0;
  const dropZ = -24.0 + rng() * 12.0;
  // Ensure dropped variant never overlaps the idle claw at (0, -18) during applyLayout's initial step
  if (Math.hypot(dropX, dropZ + 18.0) < 4.5) {
    dropX = dropX >= 0 ? 5.2 : -3.8;
  }
  cloned.instances[instIdx].p = [dropX, 1.5, dropZ];
  world.applyLayout(cloned);
  world.setClawPosition(-9.15, -4.75);
  const rec = world.getRecordsReadonly()[instIdx];
  rec.body.wakeUp();
  for (let s = 0; s < 210; s++) {
    world.stepSingleFixedSubstep();
  }
  const settledLayout = serializePileLayout(
    [...world.getRecordsReadonly()],
    baseLayout.seed
  );
  const com = rec.body.worldCom();
  const expNow =
    world.getExposedPlushies(90).find((c) => c.instanceId === rec.instanceId)
      ?.exposure ?? 0.8;
  return {
    layout: settledLayout,
    instanceId: rec.instanceId,
    com: { x: com.x, y: com.y, z: com.z },
    exposure: expNow,
  };
}

export async function runGrabBench(opts: {
  trialsPerGroup?: number;
  preset?: GripPresetId;
  writeReport?: boolean;
} = {}) {
  const trialsPerGroup = opts.trialsPerGroup ?? 60;
  const preset = opts.preset ?? DEFAULT_GRIP_PRESET;
  const rng = createSeededRng(20260410);

  const world = new ClawPhysicsWorld();
  await world.init(PILE_TEST_SEEDS[0]);

  // Pre-settle 16 diverse pile seeds (8 official + 8 extra randomized)
  const seeds = [
    ...PILE_TEST_SEEDS,
    10007, 20011, 30013, 40009, 50021, 60017, 70001, 80021,
  ];
  const layouts: PileLayout[] = [];
  const exposedByLayout: Array<ReturnType<ClawPhysicsWorld['getExposedPlushies']>> = [];

  for (const seed of seeds) {
    world.resetWithSeed(seed);
    layouts.push(world.getLayout());
    exposedByLayout.push(world.getExposedPlushies(90));
  }

  const stepTimesMs: number[] = [];

  const runCommonGroup = (
    minOff: number,
    maxOff: number,
    count: number,
    usePreset: GripPresetId
  ): GrabTrialOutcome[] => {
    const out: GrabTrialOutcome[] = [];
    for (let i = 0; i < count; i++) {
      const li = i % layouts.length;
      const cands = exposedByLayout[li].filter(
        (c) =>
          COMMON_SPECIES.has(c.speciesId) &&
          c.exposure >= 1.0 &&
          isReachableByClaw(c.com.x, c.com.z, 1.8)
      );
      const fallback =
        cands.length > 0
          ? cands
          : exposedByLayout[li].filter(
              (c) =>
                COMMON_SPECIES.has(c.speciesId) &&
                c.exposure >= 0.8 &&
                isReachableByClaw(c.com.x, c.com.z, 1.8)
            );
      // Select strictly from the top-most ("最外露") exposed common plushies on the mound crest
      const topMost = fallback.slice(0, Math.max(3, Math.min(5, Math.ceil(fallback.length * 0.35))));
      const pick = topMost[Math.floor(rng() * topMost.length)] ?? exposedByLayout[li][0];
      const off = minOff + rng() * (maxOff - minOff);
      const ang = rng() * Math.PI * 2;
      out.push(
        runSingleGrabTrial(
          world,
          layouts[li],
          pick.instanceId,
          pick.com.x + Math.cos(ang) * off,
          pick.com.z + Math.sin(ang) * off,
          off,
          pick.exposure,
          usePreset,
          stepTimesMs
        )
      );
    }
    return out;
  };

  const runSpeciesCenteredGroup = (
    speciesId: PlushSpeciesId,
    count: number,
    usePreset: GripPresetId
  ): GrabTrialOutcome[] => {
    const out: GrabTrialOutcome[] = [];
    for (let i = 0; i < count; i++) {
      const li = i % layouts.length;
      const variant = buildExposedSpeciesVariantLayout(
        world,
        layouts[li],
        speciesId,
        rng
      );
      if (!variant) continue;
      const off = rng() * 0.38;
      const ang = rng() * Math.PI * 2;
      out.push(
        runSingleGrabTrial(
          world,
          variant.layout,
          variant.instanceId,
          variant.com.x + Math.cos(ang) * off,
          variant.com.z + Math.sin(ang) * off,
          off,
          variant.exposure,
          usePreset,
          stepTimesMs
        )
      );
    }
    return out;
  };

  const runBuriedGroup = (count: number, usePreset: GripPresetId): GrabTrialOutcome[] => {
    const out: GrabTrialOutcome[] = [];
    let iter = 0;
    while (out.length < count && iter < count * 4) {
      const li = iter % layouts.length;
      iter++;
      const cands = exposedByLayout[li].filter(
        (c) =>
          c.exposure < 0.4 &&
          c.speciesId !== 'nebula_unicorn' &&
          isReachableByClaw(c.com.x, c.com.z, 1.5)
      );
      if (cands.length === 0) continue;
      const pick = cands[Math.floor(rng() * cands.length)];
      const off = rng() * 0.4;
      const ang = rng() * Math.PI * 2;
      out.push(
        runSingleGrabTrial(
          world,
          layouts[li],
          pick.instanceId,
          pick.com.x + Math.cos(ang) * off,
          pick.com.z + Math.sin(ang) * off,
          off,
          pick.exposure,
          usePreset,
          stepTimesMs
        )
      );
    }
    return out;
  };

  // Offset bands scaled proportionally to Fluffyland palm-sized plushie & compact metallic claw geometry:
  // centered (0..0.28 R), mid-offset (0.30..0.74 R), far-offset single-prong graze zone (0.81..1.12 R).
  const commonCentered = runCommonGroup(0.0, 0.44, trialsPerGroup, preset);
  const commonMidOffset = runCommonGroup(0.46, 1.15, trialsPerGroup, preset);
  const commonFarOffset = runCommonGroup(1.36, 1.7, trialsPerGroup, preset);
  const redpandaCentered = runSpeciesCenteredGroup('blueberry_redpanda', trialsPerGroup, preset);
  const capybaraCentered = runSpeciesCenteredGroup('caramel_capybara', trialsPerGroup, preset);
  const unicornCentered = runSpeciesCenteredGroup('nebula_unicorn', trialsPerGroup, preset);
  const buriedGroup = runBuriedGroup(trialsPerGroup, preset);

  // Preset ordering benchmark (P2-H09) on identical matched scenarios
  const presetCount = Math.min(30, trialsPerGroup);
  const matchedScenarios: Array<{
    layout: PileLayout;
    instanceId: string;
    aimX: number;
    aimZ: number;
    off: number;
    exposure: number;
  }> = [];
  for (let i = 0; i < presetCount; i++) {
    const li = i % layouts.length;
    const cands = exposedByLayout[li].filter(
      (c) =>
        (COMMON_SPECIES.has(c.speciesId) ||
          c.speciesId === 'blueberry_redpanda' ||
          c.speciesId === 'nebula_unicorn') &&
        c.exposure >= 0.7 &&
        isReachableByClaw(c.com.x, c.com.z, 1.5)
    );
    const pick = cands[Math.floor(rng() * cands.length)] ?? exposedByLayout[li][0];
    const off = 0.16 + rng() * 0.72;
    const ang = rng() * Math.PI * 2;
    matchedScenarios.push({
      layout: layouts[li],
      instanceId: pick.instanceId,
      aimX: pick.com.x + Math.cos(ang) * off,
      aimZ: pick.com.z + Math.sin(ang) * off,
      off,
      exposure: pick.exposure,
    });
  }
  const presetLiftRates: Record<GripPresetId, number> = {
    casual: 0,
    arcade: 0,
    hardcore: 0,
  };
  for (const p of ['casual', 'arcade', 'hardcore'] as GripPresetId[]) {
    const res = matchedScenarios.map((sc) =>
      runSingleGrabTrial(
        world,
        sc.layout,
        sc.instanceId,
        sc.aimX,
        sc.aimZ,
        sc.off,
        sc.exposure,
        p
      )
    );
    presetLiftRates[p] = summarize(res).liftRate;
  }

  stepTimesMs.sort((a, b) => a - b);
  const meanStepMs =
    stepTimesMs.reduce((s, v) => s + v, 0) / Math.max(1, stepTimesMs.length);
  const p99StepMs =
    stepTimesMs[Math.min(stepTimesMs.length - 1, Math.floor(stepTimesMs.length * 0.99))] ?? 0;

  const summary = {
    preset,
    trialsPerGroup,
    groups: {
      commonCentered: summarize(commonCentered),
      commonMidOffset: summarize(commonMidOffset),
      commonFarOffset: summarize(commonFarOffset),
      redpandaCentered: summarize(redpandaCentered),
      capybaraCentered: summarize(capybaraCentered),
      unicornCentered: summarize(unicornCentered),
      buried: summarize(buriedGroup),
    },
    presetOrdering: {
      scenarios: presetCount,
      liftRates: presetLiftRates,
      orderedCorrectly:
        presetLiftRates.casual > presetLiftRates.arcade &&
        presetLiftRates.arcade > presetLiftRates.hardcore,
    },
    stepPerf: {
      samples: stepTimesMs.length,
      meanMs: Number(meanStepMs.toFixed(4)),
      p99Ms: Number(p99StepMs.toFixed(4)),
    },
  };

  if (opts.writeReport !== false) {
    const outDir = path.resolve('artifacts/pile-p2');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, 'bench.json'),
      JSON.stringify(summary, null, 2)
    );
  }

  return summary;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const trialsArg = process.argv.find((a) => a.startsWith('--trials='));
  const trialsPerGroup = trialsArg ? Number(trialsArg.split('=')[1]) : 60;
  runGrabBench({ trialsPerGroup })
    .then((res) => {
      console.log('=== PHASE 2 MONTE CARLO GRAB BENCH ===');
      console.log(JSON.stringify(res, null, 2));
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
