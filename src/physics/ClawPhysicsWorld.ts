import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import {
  buildCabinetStaticColliders,
  type CabinetColliderHandles,
} from './CabinetColliders';
import {
  CABINET_DEPTH,
  CABINET_FLOOR_Y,
  CABINET_FRONT_GLASS_Z,
  CABINET_HALF_W,
  CG_PLUSH,
  CHUTE_CAPTURE_Y_OFFSET,
  CHUTE_CENTER_X,
  CHUTE_CENTER_Z,
  CHUTE_DROP_X,
  CHUTE_HALF_D,
  CHUTE_HALF_W,
  CHUTE_SHAFT_DEPTH,
  CHUTE_WALL_HEIGHT,
  CLAW_BOUNDS,
  CONTACT_NATURAL_FREQUENCY,
  DEFAULT_GRIP_PRESET,
  DEFAULT_PILE_COMPOSITION,
  DEFAULT_PILE_SEED,
  FIXED_DT,
  getFloorSurfaceY,
  GRAVITY_Y,
  HUB_REST_OFFSET,
  makeCollisionGroups,
  MAX_SUBSTEPS_PER_FRAME,
  NORMALIZED_ALLOWED_LINEAR_ERROR,
  NORMALIZED_PREDICTION_DISTANCE,
  PHYSICS_LENGTH_UNIT,
  PLUSH_ANGULAR_DAMPING,
  PLUSH_LINEAR_DAMPING,
  PRONG_ARM_LEN,
  PRONG_AZIMUTHS,
  PRONG_CLOSE_TARGET_ANGLE,
  PRONG_HINGE_DROP,
  PRONG_HINGE_RADIUS,
  PRONG_IDLE_ANGLE,
  PRONG_MAX_REACH_BELOW_HUB,
  PRONG_OPEN_ANGLE,
  PRONG_TIP_PAD,
  SAFETY_FLOOR_MARGIN,
  SLOPE_END_Z,
  SLOPE_HEIGHT,
  SLOPE_START_Z,
  SOLVER_ITERATIONS,
  WINCH_ANCHOR_Y,
  type GripPresetId,
  type PokemonSpeciesId,
} from './PhysicsConfig';
import {
  computePileMetrics,
  isInsideChuteOpeningXZ,
  measureMewVisibility,
  queryExposedPlushies,
  raycastSurfaceAt,
  type ExposedPlushCandidate,
  type ManagedPlushRecord,
  type PileMetrics,
} from './PhysicsProbe';
import {
  applyPileLayoutToRecords,
  buildCanonicalInstanceSpecs,
  clearPlushBodiesFromWorld,
  computeRotatedAabbExtents,
  createSeededRng,
  generateSettledPile,
  sampleRecliningQuaternion,
  serializePileLayout,
  type CanonicalPlushInstanceSpec,
  type PileLayout,
} from './plush/PileGenerator';
import {
  createPlushRigidBody,
  getEffectivePlushScale,
  PLUSH_CATALOG,
} from './plush/PlushCatalog';

export {
  CABINET_DEPTH,
  CABINET_FLOOR_Y,
  CABINET_HALF_W,
  CHUTE_CENTER_X,
  CHUTE_CENTER_Z,
  CHUTE_DROP_X,
  CHUTE_HALF_D,
  CHUTE_HALF_W,
  CHUTE_SHAFT_DEPTH,
  CHUTE_WALL_HEIGHT,
  getFloorSurfaceY,
  SLOPE_END_Z,
  SLOPE_HEIGHT,
  SLOPE_START_Z,
  type GripPresetId,
  type PokemonSpeciesId,
};

export type ClawPhase =
  | 'IDLE'
  | 'LOWERING'
  | 'GRABBING'
  | 'LIFTING'
  | 'RETURNING'
  | 'RELEASING'
  | 'SCORING';

export interface PlushBodyState {
  index: number;
  instanceId: string;
  speciesId: PokemonSpeciesId;
  /** Species ID alias preserved for HUD / Pokédex / Race consumers */
  id: PokemonSpeciesId;
  nameCn: string;
  pos: { x: number; y: number; z: number };
  quat: { x: number; y: number; z: number; w: number };
  speed: number;
  captured: boolean;
  held: boolean;
  sleeping: boolean;
  liftHeight: number;
  surfaceY: number;
}

export interface ClawSimulationSnapshot {
  phase: ClawPhase;
  clawX: number;
  clawZ: number;
  cableDrop: number;
  hubWorldY: number;
  lowestTipY: number;
  surfaceYBelowClaw: number;
  clawFootprintSurfaceY: number;
  surfaceNormalBelowClaw: { x: number; y: number; z: number };
  floorClearanceCm: number;
  minFloorClearanceObservedCm: number;
  prongAngle: number;
  prongAngles: [number, number, number];
  swayX: number;
  swayZ: number;
  /** Primary held species ID (null if empty) */
  heldPlushId: PokemonSpeciesId | null;
  heldSpeciesId: PokemonSpeciesId | null;
  heldInstanceIds: string[];
  lastGrabQuality: 'none' | 'solid' | 'unstable' | 'miss';
  gripMargin: number;
  gripPreset: GripPresetId;
  /** Unique captured species IDs (for Pokédex) */
  capturedIds: PokemonSpeciesId[];
  capturedSpeciesIds: PokemonSpeciesId[];
  totalCaptureCount: number;
  dropAttemptCount: number;
  lastCapturedId: PokemonSpeciesId | null;
  lastCapturedInstanceId: string | null;
  lastCapturedNameCn: string | null;
  escapedPlushCount: number;
  sleepingCount: number;
  activePlushCount: number;
  pouringActive: boolean;
  pileSeed: number;
  layoutHash: string;
  plushStates: PlushBodyState[];
}

export interface ClawPhysicsCallbacks {
  onPhaseChange?: (phase: ClawPhase, capturedCount: number) => void;
  onCapture?: (
    speciesId: PokemonSpeciesId,
    nameCn: string,
    totalCaptured: number,
    instanceId?: string
  ) => void;
  onSlip?: (
    speciesId: PokemonSpeciesId,
    nameCn: string,
    instanceId?: string
  ) => void;
}

interface PendingPourDrop {
  releaseTimeSec: number;
  spec: CanonicalPlushInstanceSpec;
  targetX: number;
  targetZ: number;
  isMew: boolean;
  quat: { x: number; y: number; z: number; w: number };
}

let rapierInitPromise: Promise<void> | null = null;
async function ensureRapierReady(): Promise<void> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init();
  }
  await rapierInitPromise;
}

/**
 * Rapier3D 120Hz Physics World for Peek & Claw (Phase 1 Multi-Instance Physical Plush Pile).
 *
 * Phase 1 upgrades:
 * - True lengthUnit=10, 120Hz fixed substep, 10 solver iterations, 60 multi-instance plush pile
 * - Compound multi-shape rigid bodies per species (zero Mew floating pedestal / Rowlet riser)
 * - Gentle rear floor ramp + enlarged 8.4x8.4cm chute with 4.0cm acrylic guard & 10cm shaft
 * - Deterministic seed-based pile pre-settling + live animated pouring on R reset
 * - Raycasted pile-top targeting and transitional no-clip drop stop (replaced by full physical
 *   dynamic-prong ClawRig + GripAssist in Phase 2)
 */
export class ClawPhysicsWorld {
  private world!: RAPIER.World;
  private cabinet!: CabinetColliderHandles;
  private readonly callbacks: ClawPhysicsCallbacks;

  private records: ManagedPlushRecord[] = [];
  private readonly recordByInstanceId = new Map<string, ManagedPlushRecord>();
  private readonly colliderToPlush = new Map<number, ManagedPlushRecord>();

  private currentSeed = DEFAULT_PILE_SEED;
  private currentLayout: PileLayout | null = null;
  private gripPreset: GripPresetId = DEFAULT_GRIP_PRESET;

  private ready = false;
  private accumulator = 0;
  private simTimeSec = 0;

  // Live animated pour state (used on interactive R reset)
  private pouringActive = false;
  private pourElapsedSec = 0;
  private pourQueue: PendingPourDrop[] = [];
  private pourSpawnLid: RAPIER.Collider | null = null;
  private pourDampBoostApplied = false;
  private pourMewVerified = false;

  // Claw kinematics & state machine
  private phase: ClawPhase = 'IDLE';
  private phaseTimer = 0;

  private clawX = 0.0;
  private clawZ = -18.0;
  private prevClawX = 0.0;
  private prevClawZ = -18.0;
  private prevGantryVx = 0.0;
  private prevGantryVz = 0.0;

  private cableDrop = 0.0;
  private targetCableDrop = 0.0;
  private prongAngles: [number, number, number] = [
    PRONG_IDLE_ANGLE,
    PRONG_IDLE_ANGLE,
    PRONG_IDLE_ANGLE,
  ];
  private targetProngAngles: [number, number, number] = [
    PRONG_IDLE_ANGLE,
    PRONG_IDLE_ANGLE,
    PRONG_IDLE_ANGLE,
  ];

  // 2-axis spring pendulum sway coupled to gantry acceleration
  private swayX = 0;
  private swayZ = 0;
  private swayVelX = 0;
  private swayVelZ = 0;

  // Phase 1 transitional hold state (replaced by real ClawRig + GripAssist in Phase 2)
  private heldInstanceId: string | null = null;
  private heldOffset = new THREE.Vector3(0, -4.5, 0);
  private grabQuality: 'none' | 'solid' | 'unstable' | 'miss' = 'none';
  private gripMargin = 0;
  private slipHeightDropTrigger: number | null = null;
  private unstableLiftTime = 0;

  // Telemetry & scoring
  private capturedSpeciesIds: PokemonSpeciesId[] = [];
  private totalCaptureCount = 0;
  private dropAttemptCount = 0;
  private lastCapturedId: PokemonSpeciesId | null = null;
  private lastCapturedInstanceId: string | null = null;
  private lastCapturedNameCn: string | null = null;
  private minFloorClearanceObservedCm = 99;
  private scoringWaitTimer = 0;

  private readonly bounds = { ...CLAW_BOUNDS };

  constructor(callbacks: ClawPhysicsCallbacks = {}) {
    this.callbacks = callbacks;
  }

  public async init(seed = DEFAULT_PILE_SEED): Promise<void> {
    if (this.ready) return;
    await ensureRapierReady();
    this.currentSeed = seed;
    this.buildWorld(seed);
    this.ready = true;
  }

  public isReady(): boolean {
    return this.ready;
  }

  private buildWorld(seed: number): void {
    this.world = new RAPIER.World({ x: 0, y: GRAVITY_Y, z: 0 });
    this.world.lengthUnit = PHYSICS_LENGTH_UNIT;
    this.world.timestep = FIXED_DT;
    this.world.numSolverIterations = SOLVER_ITERATIONS;
    this.world.integrationParameters.contact_natural_frequency =
      CONTACT_NATURAL_FREQUENCY;
    this.world.integrationParameters.normalizedAllowedLinearError =
      NORMALIZED_ALLOWED_LINEAR_ERROR;
    this.world.integrationParameters.normalizedPredictionDistance =
      NORMALIZED_PREDICTION_DISTANCE;

    this.cabinet = buildCabinetStaticColliders(this.world);
    this.generateSettledForSeed(seed);
  }

  private generateSettledForSeed(seed: number): void {
    this.clearPourState();
    clearPlushBodiesFromWorld(this.world, this.records);
    this.records = [];
    this.recordByInstanceId.clear();
    this.colliderToPlush.clear();

    const gen = generateSettledPile(
      this.world,
      this.cabinet,
      DEFAULT_PILE_COMPOSITION,
      seed
    );
    this.currentSeed = seed;
    this.records = gen.records;
    this.currentLayout = gen.layout;
    for (const rec of this.records) {
      this.recordByInstanceId.set(rec.instanceId, rec);
      for (const col of rec.colliders) {
        this.colliderToPlush.set(col.handle, rec);
      }
    }
  }

  private clearPourState(): void {
    this.pouringActive = false;
    this.pourElapsedSec = 0;
    this.pourQueue = [];
    this.pourDampBoostApplied = false;
    if (this.pourSpawnLid) {
      this.cabinet.removeSpawnLid(this.pourSpawnLid);
      this.pourSpawnLid = null;
    }
  }

  /**
   * Starts a live ~2.4s animated pouring sequence (press R) where plushies cascade
   * visibly into the cabinet in waves and settle naturally before gameplay resumes.
   */
  private beginAnimatedPour(seed: number): void {
    this.clearPourState();
    clearPlushBodiesFromWorld(this.world, this.records);
    this.records = [];
    this.recordByInstanceId.clear();
    this.colliderToPlush.clear();

    this.currentSeed = seed;
    const rng = createSeededRng(seed);
    const canonical = buildCanonicalInstanceSpecs(DEFAULT_PILE_COMPOSITION);
    const heavy = canonical.filter(
      (s) => s.speciesId === 'snorlax' || s.speciesId === 'gengar'
    );
    const common = canonical.filter(
      (s) =>
        s.speciesId !== 'snorlax' &&
        s.speciesId !== 'gengar' &&
        s.speciesId !== 'mew'
    );
    const mew = canonical.find((s) => s.speciesId === 'mew');

    // Shuffle common
    for (let i = common.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = common[i];
      common[i] = common[j];
      common[j] = tmp;
    }

    const baseCols = [-10.8, -5.4, 0.0, 5.4, 10.8];
    const baseRows = [-35.0, -28.6, -22.2, -15.8, -9.6, -3.4];
    const slots: Array<{ x: number; z: number; front: boolean }> = [];
    for (const bz of baseRows) {
      for (const bx of baseCols) {
        if (isInsideChuteOpeningXZ(bx, bz, 1.5)) continue;
        if (bx > 9.4 && bz > -5.0) continue;
        slots.push({ x: bx, z: bz, front: bz >= -23.0 });
      }
    }
    for (let i = slots.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = slots[i];
      slots[i] = slots[j];
      slots[j] = tmp;
    }

    const queue: PendingPourDrop[] = [];
    const frontSlots = slots.filter((s) => s.front);
    const otherSlots = slots.filter((s) => !s.front);

    // Park claw cleanly over the front-left Prize Chute corner during live pour
    // so falling plushies NEVER clip claw prongs or overhead gantry!
    this.clawX = CHUTE_CENTER_X;
    this.clawZ = CHUTE_CENTER_Z;
    this.cableDrop = 0;

    // Wave 0-1 (t=0.0..0.32s): Heavy + Tier 1 blanket
    const tier1Specs = [...heavy, ...common.slice(0, Math.max(0, slots.length - heavy.length))];
    const tier2Specs = common.slice(Math.max(0, slots.length - heavy.length));

    tier1Specs.forEach((spec, idx) => {
      const isHeavy = spec.speciesId === 'snorlax' || spec.speciesId === 'gengar';
      const slot =
        (isHeavy ? frontSlots.pop() : otherSlots.pop() ?? frontSlots.pop()) ?? {
          x: (rng() - 0.5) * 18,
          z: -10 - rng() * 24,
        };
      queue.push({
        releaseTimeSec: Math.floor(idx / 9) * 0.14 + rng() * 0.04,
        spec,
        targetX: slot.x + (rng() - 0.5) * 1.1,
        targetZ: slot.z + (rng() - 0.5) * 1.1,
        isMew: false,
        quat: sampleRecliningQuaternion(rng, 70, 102, false),
      });
    });

    // Wave 2-5 (t=0.44..1.16s): Dynamic valley-guided upper mound pouring (resolved at release time)
    tier2Specs.forEach((spec, idx) => {
      queue.push({
        releaseTimeSec: 0.44 + Math.floor(idx / 6) * 0.15 + rng() * 0.04,
        spec,
        targetX: Number.NaN, // NaN signals valley-guided pick at release time!
        targetZ: Number.NaN,
        isMew: false,
        quat: sampleRecliningQuaternion(rng, 78, 98, true),
      });
    });

    // Final Wave (t=1.46s): Mew lands visibly right-side-up on highest unobstructed rear-center crest
    if (mew) {
      const mewEuler = new THREE.Euler(
        0.48 + rng() * 0.16,
        (rng() - 0.5) * 0.65,
        (rng() - 0.5) * 0.3,
        'YXZ'
      );
      const mewQuat = new THREE.Quaternion().setFromEuler(mewEuler);
      queue.push({
        releaseTimeSec: 1.46,
        spec: mew,
        targetX: Number.NaN,
        targetZ: Number.NaN,
        isMew: true,
        quat: { x: mewQuat.x, y: mewQuat.y, z: mewQuat.z, w: mewQuat.w },
      });
    }

    queue.sort((a, b) => a.releaseTimeSec - b.releaseTimeSec);
    this.pourQueue = queue;
    this.pourSpawnLid = this.cabinet.addSpawnLid();
    this.pouringActive = true;
    this.pourElapsedSec = 0;
    this.pourDampBoostApplied = false;
    this.pourMewVerified = false;
  }

  private pickLivePourValley(
    seedIdx: number,
    isMew: boolean,
    excludeBody?: RAPIER.RigidBody
  ): { x: number; z: number } {
    if (isMew) {
      // Pick highest unobstructed rear-center crest spot using 3-pose viewer sightlines
      let bestX = 0;
      let bestZ = -26.8;
      let bestScore = -Infinity;
      const plushOnlyFilter = makeCollisionGroups(0xffff, CG_PLUSH);
      const viewerPoses: Array<[number, number, number]> = [
        [0, 4.5, 56],
        [-12, 4.5, 56],
        [12, 4.5, 56],
      ];
      for (let gx = -4.5; gx <= 4.5; gx += 1.5) {
        for (let gz = -29.0; gz <= -25.0; gz += 1.2) {
          const hit = raycastSurfaceAt(this.world, gx, gz, true, excludeBody);
          const absH = hit.y - CABINET_FLOOR_Y;
          const targetY = hit.y + 2.3;
          let clearEyes = 0;
          for (const [ex, ey, ez] of viewerPoses) {
            const dx = gx - ex;
            const dy = targetY - ey;
            const dz = gz - ez;
            const dist = Math.hypot(dx, dy, dz);
            const rHit = this.world.castRay(
              new RAPIER.Ray(
                { x: ex, y: ey, z: ez },
                { x: dx / dist, y: dy / dist, z: dz / dist }
              ),
              dist - 1.2,
              true,
              undefined,
              plushOnlyFilter,
              undefined,
              excludeBody
            );
            if (!rHit) clearEyes++;
          }
          const capPen = absH > 4.6 ? (absH - 4.6) * 4.5 : 0;
          const sc =
            clearEyes * 6.0 +
            absH * 1.4 -
            capPen +
            Math.sin(seedIdx * 3.1 + gx) * 0.15;
          if (sc > bestScore) {
            bestScore = sc;
            bestX = gx;
            bestZ = gz;
          }
        }
      }
      return { x: bestX, z: bestZ };
    }

    // Dynamic valley scan avoiding chute guard margin, front-right ball, and Snorlax/Gengar tops
    const xs = [-10.5, -6.8, -3.0, 0.8, 4.6, 8.4, 10.6];
    const zs = [-34.0, -29.2, -24.2, -19.2, -14.2, -9.2, -4.4];
    let bestX = 2.0;
    let bestZ = -18.0;
    let bestScore = Infinity;

    for (const gx of xs) {
      for (const gz of zs) {
        if (isInsideChuteOpeningXZ(gx, gz, 3.8)) continue;
        if (gx > 9.0 && gz > -5.5) continue;
        const hit = raycastSurfaceAt(this.world, gx, gz, true);
        const absH = hit.y - CABINET_FLOOR_Y;
        let heavyPen = 0;
        for (const rec of this.records) {
          if (rec.speciesId === 'snorlax' || rec.speciesId === 'gengar') {
            const hc = rec.body.worldCom();
            if (Math.hypot(gx - hc.x, gz - hc.z) < 3.6) {
              heavyPen = 10.0;
              break;
            }
          }
        }
        const jitter = Math.sin(seedIdx * 12.9898 + gx * 78.233 + gz * 37.719) * 0.55;
        const sc = absH + heavyPen + jitter;
        if (sc < bestScore) {
          bestScore = sc;
          bestX = gx;
          bestZ = gz;
        }
      }
    }
    return { x: bestX, z: bestZ };
  }

  private stepLivePour(dt: number): void {
    if (!this.pouringActive) return;
    this.pourElapsedSec += dt;

    // Release scheduled plushies from cleanly below the overhead gantry & claw hub
    while (
      this.pourQueue.length > 0 &&
      this.pourQueue[0].releaseTimeSec <= this.pourElapsedSec
    ) {
      const item = this.pourQueue.shift()!;
      const resolvedTarget = Number.isNaN(item.targetX)
        ? this.pickLivePourValley(item.spec.index + this.currentSeed, item.isMew)
        : { x: item.targetX, z: item.targetZ };

      const ext = computeRotatedAabbExtents(item.spec.speciesId, item.quat);
      const minOX = -CABINET_HALF_W + 0.35 - ext.minX;
      const maxOX = CABINET_HALF_W - 0.35 - ext.maxX;
      const minOZ = -CABINET_DEPTH + 0.35 - ext.minZ;
      const maxOZ = CABINET_FRONT_GLASS_Z - 0.35 - ext.maxZ;

      const ox = Math.max(
        minOX,
        Math.min(maxOX, resolvedTarget.x - (ext.minX + ext.maxX) * 0.5)
      );
      const oz = Math.max(
        minOZ,
        Math.min(maxOZ, resolvedTarget.z - (ext.minZ + ext.maxZ) * 0.5)
      );
      const topHit = raycastSurfaceAt(
        this.world,
        resolvedTarget.x,
        resolvedTarget.z,
        true
      );
      // Keep top of every spawned plushie strictly <= +5.0cm (well below gantry rails at +9.4cm)
      const desiredBotY = Math.max(topHit.y + 1.8, -3.2);
      const maxAllowedOriginY = 5.0 - ext.maxY;
      const dropY = Math.min(maxAllowedOriginY, desiredBotY - ext.minY);

      const { body, colliders } = createPlushRigidBody(
        this.world,
        item.spec.speciesId,
        [ox, dropY, oz],
        item.quat
      );
      body.setAngvel(
        {
          x: item.isMew ? 0.08 : Math.sin(item.spec.index * 2.1) * 0.7,
          y: item.isMew ? 0.08 : Math.cos(item.spec.index * 3.7) * 0.7,
          z: item.isMew ? 0.08 : Math.sin(item.spec.index * 5.3) * 0.7,
        },
        true
      );

      const rec: ManagedPlushRecord = {
        index: item.spec.index,
        instanceId: item.spec.instanceId,
        speciesId: item.spec.speciesId,
        nameCn: item.spec.nameCn,
        body,
        colliders,
        captured: false,
        capturedAtSec: null,
        disabledInShaft: false,
      };
      this.records.push(rec);
      this.recordByInstanceId.set(rec.instanceId, rec);
      for (const c of colliders) {
        this.colliderToPlush.set(c.handle, rec);
      }
    }

    // Safeguard at t=1.92s: trim any rare live-pour spire (> 6.8cm COM above floor) into
    // a lower valley, then verify Mew is visibly perched on the rear-center crest!
    if (!this.pourMewVerified && this.pourElapsedSec >= 1.92) {
      this.pourMewVerified = true;

      const tallSpires = this.records
        .filter((r) => r.speciesId !== 'mew')
        .map((r) => ({ rec: r, h: r.body.worldCom().y - CABINET_FLOOR_Y }))
        .filter((item) => item.h > 6.75)
        .sort((a, b) => b.h - a.h)
        .slice(0, 3);
      for (let i = 0; i < tallSpires.length; i++) {
        const rec = tallSpires[i].rec;
        const valley = this.pickLivePourValley(
          this.currentSeed + 211 + i * 37,
          false,
          rec.body
        );
        const q = rec.body.rotation();
        const qObj = { x: q.x, y: q.y, z: q.z, w: q.w };
        const ext = computeRotatedAabbExtents(rec.speciesId, qObj);
        const topHit = raycastSurfaceAt(
          this.world,
          valley.x,
          valley.z,
          true,
          rec.body
        );
        const dropY = Math.min(4.6 - ext.maxY, topHit.y + 0.55 - ext.minY);
        rec.body.setTranslation(
          {
            x: Math.max(
              -CABINET_HALF_W + 0.4 - ext.minX,
              Math.min(
                CABINET_HALF_W - 0.4 - ext.maxX,
                valley.x - (ext.minX + ext.maxX) * 0.5
              )
            ),
            y: dropY,
            z: Math.max(
              -CABINET_DEPTH + 0.4 - ext.minZ,
              Math.min(
                CABINET_FRONT_GLASS_Z - 0.4 - ext.maxZ,
                valley.z - (ext.minZ + ext.maxZ) * 0.5
              )
            ),
          },
          true
        );
        rec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        rec.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        rec.body.wakeUp();
      }

      const mewRec = this.records.find((r) => r.speciesId === 'mew');
      if (mewRec) {
        const mewVis = measureMewVisibility(
          this.world,
          this.records,
          this.colliderToPlush
        );
        if (
          !mewVis.found ||
          mewVis.posZ > -22.2 ||
          mewVis.unblockedRays < 6 ||
          mewVis.occlusionRatio > 0.55
        ) {
          const spot = this.pickLivePourValley(
            this.currentSeed + 97,
            true,
            mewRec.body
          );
          const upright = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(0.45, 0.0, 0.0, 'YXZ')
          );
          const qObj = {
            x: upright.x,
            y: upright.y,
            z: upright.z,
            w: upright.w,
          };
          const ext = computeRotatedAabbExtents('mew', qObj);
          const topHit = raycastSurfaceAt(
            this.world,
            spot.x,
            spot.z,
            true,
            mewRec.body
          );
          const dropY = Math.min(4.8 - ext.maxY, topHit.y + 0.55 - ext.minY);
          mewRec.body.setTranslation(
            {
              x: spot.x - (ext.minX + ext.maxX) * 0.5,
              y: dropY,
              z: spot.z - (ext.minZ + ext.maxZ) * 0.5,
            },
            true
          );
          mewRec.body.setRotation(qObj, true);
          mewRec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          mewRec.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
          mewRec.body.wakeUp();
        }
      }
    }

    // Gentle damping assist at t=2.05s so live pour converges cleanly BEFORE spawn chimney lifts
    if (!this.pourDampBoostApplied && this.pourElapsedSec >= 2.05) {
      this.pourDampBoostApplied = true;
      for (const rec of this.records) {
        rec.body.setLinearDamping(4.2);
        rec.body.setAngularDamping(9.5);
      }
    }

    // Keep chute spawn chimney active until cascade has settled (t >= 2.55s) so zero plushies slump onto rail!
    if (this.pourSpawnLid && this.pourElapsedSec >= 2.55) {
      this.cabinet.removeSpawnLid(this.pourSpawnLid);
      this.pourSpawnLid = null;
    }

    // Smoothly return claw from chute park back toward center once cascade settles (t >= 2.25s)
    if (this.pourElapsedSec >= 2.25) {
      const alpha = Math.min(1, dt * 5.0);
      this.clawX += (0 - this.clawX) * alpha;
      this.clawZ += (-18.0 - this.clawZ) * alpha;
    }

    const allDropped = this.pourQueue.length === 0;
    const allSleeping =
      allDropped &&
      this.pourElapsedSec >= 2.6 &&
      this.records.length > 0 &&
      this.records.every((r) => r.body.isSleeping());

    if (allDropped && (allSleeping || this.pourElapsedSec >= 2.95)) {
      this.records.sort((a, b) => a.index - b.index);
      for (const rec of this.records) {
        rec.body.setLinearDamping(PLUSH_LINEAR_DAMPING);
        rec.body.setAngularDamping(PLUSH_ANGULAR_DAMPING);
      }
      if (this.pourSpawnLid) {
        this.cabinet.removeSpawnLid(this.pourSpawnLid);
        this.pourSpawnLid = null;
      }
      this.clawX = 0;
      this.clawZ = -18.0;
      this.currentLayout = serializePileLayout(this.records, this.currentSeed);
      this.pouringActive = false;
    }
  }

  public getPhase(): ClawPhase {
    return this.phase;
  }

  public getGripPreset(): GripPresetId {
    return this.gripPreset;
  }

  public setGripPreset(preset: GripPresetId): void {
    this.gripPreset = preset;
  }

  private setPhase(next: ClawPhase): void {
    if (this.phase === next) return;
    this.phase = next;
    this.phaseTimer = 0;
    this.callbacks.onPhaseChange?.(next, this.totalCaptureCount);
  }

  private setUniformProngTarget(angle: number): void {
    this.targetProngAngles[0] = angle;
    this.targetProngAngles[1] = angle;
    this.targetProngAngles[2] = angle;
  }

  private computePerProngTargets(
    offsetX: number,
    offsetZ: number,
    bodyRadius: number,
    minHugAngle: number
  ): [number, number, number] {
    const targets: [number, number, number] = [
      minHugAngle,
      minHugAngle,
      minHugAngle,
    ];
    for (let i = 0; i < 3; i++) {
      const az = PRONG_AZIMUTHS[i];
      const ux = Math.cos(az);
      const uz = -Math.sin(az);
      const proj = offsetX * ux + offsetZ * uz;
      const reqRadial = Math.max(0.8, proj + bodyRadius + 0.34);
      const sinNeeded = (reqRadial - PRONG_HINGE_RADIUS) / PRONG_ARM_LEN;
      const angle = Math.asin(Math.max(-0.22, Math.min(0.86, sinNeeded)));
      targets[i] = Math.max(minHugAngle, Math.min(PRONG_OPEN_ANGLE, angle));
    }
    return targets;
  }

  public moveGantry(inputX: number, inputZ: number, dtSec: number): void {
    if (this.phase !== 'IDLE') return;
    const speed = 15.5;
    this.clawX = Math.max(
      this.bounds.minX,
      Math.min(this.bounds.maxX, this.clawX + inputX * speed * dtSec)
    );
    this.clawZ = Math.max(
      this.bounds.minZ,
      Math.min(this.bounds.maxZ, this.clawZ + inputZ * speed * dtSec)
    );
  }

  public setClawPosition(x: number, z: number): void {
    if (this.phase !== 'IDLE') return;
    this.clawX = Math.max(this.bounds.minX, Math.min(this.bounds.maxX, x));
    this.clawZ = Math.max(this.bounds.minZ, Math.min(this.bounds.maxZ, z));
  }

  /**
   * Probes the center and all 3 prong-azimuth perimeter rays under (x, z) so the
   * transitional Phase 1 claw drop stops cleanly on the top plushie surface without
   * slicing any prong into adjacent plushies (spec P1-B05 <= 0.3 cm error).
   */
  private queryClawFootprintSurfaceY(x: number, z: number): number {
    let highestY = raycastSurfaceAt(this.world, x, z, true).y;
    for (const az of PRONG_AZIMUTHS) {
      const cx = Math.cos(az);
      const cz = Math.sin(az);
      for (const r of [1.45, 2.55]) {
        const px = Math.max(-CABINET_HALF_W + 0.35, Math.min(CABINET_HALF_W - 0.35, x + cx * r));
        const pz = Math.max(-CABINET_DEPTH + 0.35, Math.min(CABINET_FRONT_GLASS_Z - 0.35, z + cz * r));
        const h = raycastSurfaceAt(this.world, px, pz, true);
        if (h.y > highestY) highestY = h.y;
      }
    }
    return highestY;
  }

  /**
   * Phase 1 transitional drop: raycasts the full 3-prong footprint over the live physical plush pile
   * so all 3 prong tips stop cleanly at the top contact surface with <= 0.3 cm error (zero clipping).
   */
  public triggerDrop(): boolean {
    if (!this.ready || this.phase !== 'IDLE' || this.pouringActive) return false;

    const footprintSurfaceY = this.queryClawFootprintSurfaceY(
      this.clawX,
      this.clawZ
    );
    const floorY = getFloorSurfaceY(this.clawZ);
    const desiredTipY = Math.max(
      floorY + SAFETY_FLOOR_MARGIN,
      footprintSurfaceY + 0.04
    );

    const hubRestY = WINCH_ANCHOR_Y - HUB_REST_OFFSET;
    const minHubY = desiredTipY + PRONG_MAX_REACH_BELOW_HUB;
    const maxSafeDrop = Math.max(0.0, hubRestY - minHubY);

    this.targetCableDrop = Math.max(0.0, Math.min(13.5, maxSafeDrop));
    this.dropAttemptCount++;
    this.grabQuality = 'none';
    this.gripMargin = 0;
    this.heldInstanceId = null;
    this.slipHeightDropTrigger = null;
    this.setUniformProngTarget(PRONG_OPEN_ANGLE);
    this.setPhase('LOWERING');
    return true;
  }

  public resetAllPlushies(opts: { animatePour?: boolean; seed?: number } = {}): void {
    if (!this.ready) return;
    this.heldInstanceId = null;
    this.slipHeightDropTrigger = null;
    this.grabQuality = 'none';
    this.gripMargin = 0;
    this.capturedSpeciesIds = [];
    this.totalCaptureCount = 0;
    this.lastCapturedId = null;
    this.lastCapturedInstanceId = null;
    this.lastCapturedNameCn = null;
    this.minFloorClearanceObservedCm = 99;
    this.cableDrop = 0;
    this.targetCableDrop = 0;
    this.clawX = 0;
    this.clawZ = -18;
    this.swayX = 0;
    this.swayZ = 0;
    this.swayVelX = 0;
    this.swayVelZ = 0;
    this.prongAngles = [PRONG_IDLE_ANGLE, PRONG_IDLE_ANGLE, PRONG_IDLE_ANGLE];
    this.setUniformProngTarget(PRONG_IDLE_ANGLE);
    this.setPhase('IDLE');

    const nextSeed = opts.seed ?? ((this.currentSeed + 104729) >>> 0);
    if (opts.animatePour) {
      this.beginAnimatedPour(nextSeed);
    } else {
      this.generateSettledForSeed(nextSeed);
    }
  }

  public resetWithSeed(seed: number): void {
    this.resetAllPlushies({ animatePour: false, seed });
  }

  /**
   * Applies an authoritative PileLayout received from host / match setup without re-simulating.
   */
  public applyLayout(layout: PileLayout): void {
    if (!this.ready) return;
    this.clearPourState();
    this.heldInstanceId = null;
    this.slipHeightDropTrigger = null;
    this.grabQuality = 'none';
    this.gripMargin = 0;
    this.capturedSpeciesIds = [];
    this.totalCaptureCount = 0;
    this.lastCapturedId = null;
    this.lastCapturedInstanceId = null;
    this.lastCapturedNameCn = null;
    this.cableDrop = 0;
    this.targetCableDrop = 0;
    this.clawX = 0;
    this.clawZ = -18;
    this.setPhase('IDLE');

    // Ensure matching canonical bodies exist
    if (this.records.length !== layout.instances.length) {
      clearPlushBodiesFromWorld(this.world, this.records);
      this.records = [];
      this.recordByInstanceId.clear();
      this.colliderToPlush.clear();

      for (let i = 0; i < layout.instances.length; i++) {
        const inst = layout.instances[i];
        const spec = PLUSH_CATALOG[inst.speciesId];
        const { body, colliders } = createPlushRigidBody(
          this.world,
          inst.speciesId,
          inst.p,
          { x: inst.q[0], y: inst.q[1], z: inst.q[2], w: inst.q[3] }
        );
        const rec: ManagedPlushRecord = {
          index: i,
          instanceId: inst.instanceId,
          speciesId: inst.speciesId,
          nameCn: spec.nameCn,
          body,
          colliders,
          captured: false,
          capturedAtSec: null,
          disabledInShaft: false,
        };
        this.records.push(rec);
        this.recordByInstanceId.set(rec.instanceId, rec);
        for (const c of colliders) {
          this.colliderToPlush.set(c.handle, rec);
        }
      }
    }

    applyPileLayoutToRecords(this.records, layout);
    this.currentSeed = layout.seed;
    this.currentLayout = serializePileLayout(this.records, layout.seed);
  }

  public getLayout(): PileLayout {
    if (!this.currentLayout) {
      this.currentLayout = serializePileLayout(this.records, this.currentSeed);
    }
    return this.currentLayout;
  }

  public getLayoutHash(): string {
    return this.getLayout().layoutHash;
  }

  public getPileMetrics(): PileMetrics {
    return computePileMetrics(this.world, this.records, this.colliderToPlush);
  }

  public getExposedPlushies(limit = 10): ExposedPlushCandidate[] {
    return queryExposedPlushies(
      this.world,
      this.records,
      this.colliderToPlush
    ).slice(0, limit);
  }

  public getDebugRenderBuffers(): {
    vertices: Float32Array;
    colors: Float32Array;
  } | null {
    if (!this.ready) return null;
    const buffers = this.world.debugRender();
    return { vertices: buffers.vertices, colors: buffers.colors };
  }

  public getUncapturedCount(): number {
    let count = 0;
    for (const rec of this.records) {
      if (!rec.captured) count++;
    }
    return count;
  }

  /**
   * Re-drops captured plushies from high altitude into the pit (avoiding chute) for long play/race.
   */
  public restockCapturedPlushies(seed: number): number {
    if (!this.ready) return 0;
    const rng = createSeededRng(seed);
    let restocked = 0;
    for (const rec of this.records) {
      if (!rec.captured || this.heldInstanceId === rec.instanceId) continue;
      let tx = (rng() - 0.5) * 20.0;
      let tz = -33.0 + rng() * 26.0;
      for (let t = 0; t < 8; t++) {
        if (!isInsideChuteOpeningXZ(tx, tz, 3.6)) break;
        tx = (rng() - 0.5) * 20.0;
        tz = -33.0 + rng() * 26.0;
      }
      const q = sampleRecliningQuaternion(rng, 72, 108, true);
      rec.captured = false;
      rec.capturedAtSec = null;
      rec.disabledInShaft = false;
      rec.body.setEnabled(true);
      rec.body.setLinearDamping(PLUSH_LINEAR_DAMPING);
      rec.body.setAngularDamping(PLUSH_ANGULAR_DAMPING);
      rec.body.setTranslation({ x: tx, y: 2.5 + (restocked % 4) * 1.4, z: tz }, true);
      rec.body.setRotation(q, true);
      rec.body.setLinvel({ x: 0, y: -4.0, z: 0 }, true);
      rec.body.setAngvel(
        { x: (rng() - 0.5) * 1.5, y: (rng() - 0.5) * 1.5, z: (rng() - 0.5) * 1.5 },
        true
      );
      rec.body.wakeUp();
      restocked++;
    }
    return restocked;
  }

  public step(dtSec: number, _elapsedSec: number): void {
    if (!this.ready) return;
    const clampedDt = Math.min(Math.max(dtSec, 0), 0.05);
    this.accumulator += clampedDt;

    let substeps = 0;
    while (this.accumulator >= FIXED_DT && substeps < MAX_SUBSTEPS_PER_FRAME) {
      this.stepFixed(FIXED_DT);
      this.accumulator -= FIXED_DT;
      substeps++;
    }
  }

  private stepFixed(dt: number): void {
    this.simTimeSec += dt;
    this.phaseTimer += dt;

    // 1) Update live animated pouring if active
    if (this.pouringActive) {
      this.stepLivePour(dt);
    }

    // 2) Update state machine
    this.updateStateMachine(dt);

    // 3) Gantry acceleration -> damped 2-axis pendulum sway
    const vx = (this.clawX - this.prevClawX) / dt;
    const vz = (this.clawZ - this.prevClawZ) / dt;
    const ax = (vx - this.prevGantryVx) / dt;
    const az = (vz - this.prevGantryVz) / dt;
    this.prevClawX = this.clawX;
    this.prevClawZ = this.clawZ;
    this.prevGantryVx = vx;
    this.prevGantryVz = vz;

    const kSpring = 26.0;
    const cDamp = 4.6;
    const swayAccelZ = -kSpring * this.swayZ - cDamp * this.swayVelZ - ax * 0.0085;
    const swayAccelX = -kSpring * this.swayX - cDamp * this.swayVelX + az * 0.0085;
    this.swayVelZ += swayAccelZ * dt;
    this.swayVelX += swayAccelX * dt;
    this.swayZ = Math.max(-0.22, Math.min(0.22, this.swayZ + this.swayVelZ * dt));
    this.swayX = Math.max(-0.22, Math.min(0.22, this.swayX + this.swayVelX * dt));

    // 4) Smooth per-prong articulation
    const prongLerp = 1 - Math.exp(-dt * 12.5);
    for (let i = 0; i < 3; i++) {
      this.prongAngles[i] +=
        (this.targetProngAngles[i] - this.prongAngles[i]) * prongLerp;
    }

    // 5) Phase 1 transitional hold spring (active only once LIFTING/RETURNING so GRABBING rests cleanly on pile)
    if (
      this.heldInstanceId &&
      (this.phase === 'LIFTING' || this.phase === 'RETURNING')
    ) {
      const held = this.recordByInstanceId.get(this.heldInstanceId);
      if (held && !held.captured) {
        const hubPos = this.getHubWorldPosition();
        const isUnstable = this.grabQuality === 'unstable';
        if (isUnstable && this.phase === 'LIFTING') {
          this.unstableLiftTime += dt;
        }
        const slipSagY =
          isUnstable && this.phase === 'LIFTING'
            ? -Math.min(0.9, this.unstableLiftTime * 2.2)
            : 0;
        const targetX = hubPos.x + this.heldOffset.x;
        const targetY = hubPos.y + this.heldOffset.y + slipSagY;
        const targetZ = hubPos.z + this.heldOffset.z;

        const cur = held.body.translation();
        const vel = held.body.linvel();
        const kp = 28.0;
        const kd = 0.84;
        const nvx = vel.x * kd + (targetX - cur.x) * kp * dt * 18;
        const nvy = vel.y * kd + (targetY - cur.y) * kp * dt * 18;
        const nvz = vel.z * kd + (targetZ - cur.z) * kp * dt * 18;

        held.body.setLinvel(
          {
            x: Math.max(-45, Math.min(45, nvx)),
            y: Math.max(-45, Math.min(45, nvy)),
            z: Math.max(-45, Math.min(45, nvz)),
          },
          true
        );

        const angVel = held.body.angvel();
        held.body.setAngvel(
          {
            x: angVel.x * 0.9,
            y: angVel.y * 0.92,
            z: angVel.z * 0.9,
          },
          true
        );
      }
    }

    // 6) Step Rapier3D physics world at 120Hz
    this.world.step();

    // 7) Check Prize Chute shaft sensor & disable bodies settled in shaft after 0.8s
    this.checkChuteCaptureSensor();

    // 8) Track floor clearance invariant
    const hubPos = this.getHubWorldPosition();
    const lowestTipY = this.computeLowestProngTipY(hubPos.y);
    const floorY = getFloorSurfaceY(this.clawZ);
    const clearance = lowestTipY - floorY;
    if (clearance < this.minFloorClearanceObservedCm) {
      this.minFloorClearanceObservedCm = clearance;
    }
  }

  private updateStateMachine(dt: number): void {
    switch (this.phase) {
      case 'IDLE':
        this.setUniformProngTarget(PRONG_IDLE_ANGLE);
        break;

      case 'LOWERING': {
        const lowerSpeed = 12.6;
        this.setUniformProngTarget(PRONG_OPEN_ANGLE);
        if (this.phaseTimer < 0.2) break;

        this.cableDrop = Math.min(
          this.targetCableDrop,
          this.cableDrop + lowerSpeed * dt
        );

        if (this.cableDrop >= this.targetCableDrop - 0.02) {
          this.cableDrop = this.targetCableDrop;
          this.evaluateTransitionalGrab();
          this.setPhase('GRABBING');
        }
        break;
      }

      case 'GRABBING': {
        if (this.phaseTimer >= 0.48) {
          this.setPhase('LIFTING');
        }
        break;
      }

      case 'LIFTING': {
        const liftSpeed = 11.4;
        this.cableDrop = Math.max(0, this.cableDrop - liftSpeed * dt);

        if (
          this.heldInstanceId &&
          this.slipHeightDropTrigger !== null &&
          this.cableDrop <= this.slipHeightDropTrigger
        ) {
          const slipped = this.recordByInstanceId.get(this.heldInstanceId);
          this.releaseHeldPlush(true);
          this.setUniformProngTarget(PRONG_IDLE_ANGLE + 0.08);
          if (slipped) {
            this.callbacks.onSlip?.(
              slipped.speciesId,
              slipped.nameCn,
              slipped.instanceId
            );
          }
        }

        if (this.cableDrop <= 0.02) {
          this.cableDrop = 0;
          if (this.heldInstanceId) {
            this.setPhase('RETURNING');
          } else {
            this.setUniformProngTarget(PRONG_IDLE_ANGLE);
            if (this.phaseTimer >= 0.22) {
              this.setPhase('IDLE');
            }
          }
        }
        break;
      }

      case 'RETURNING': {
        const returnSpeed = 15.2;
        const dx = CHUTE_DROP_X - this.clawX;
        const dz = CHUTE_CENTER_Z - this.clawZ;
        const dist = Math.hypot(dx, dz);

        if (dist <= 0.12) {
          this.clawX = CHUTE_DROP_X;
          this.clawZ = CHUTE_CENTER_Z;
          if (this.phaseTimer >= 0.2) {
            this.setUniformProngTarget(PRONG_OPEN_ANGLE);
            this.releaseHeldPlush(false);
            this.scoringWaitTimer = 0;
            this.setPhase('RELEASING');
          }
        } else {
          const step = Math.min(dist, returnSpeed * dt);
          this.clawX += (dx / dist) * step;
          this.clawZ += (dz / dist) * step;
          this.phaseTimer = 0;
        }
        break;
      }

      case 'RELEASING': {
        this.scoringWaitTimer += dt;
        if (this.scoringWaitTimer >= 1.5) {
          this.setUniformProngTarget(PRONG_IDLE_ANGLE);
          this.setPhase('IDLE');
        }
        break;
      }

      case 'SCORING': {
        this.setUniformProngTarget(PRONG_IDLE_ANGLE);
        if (this.phaseTimer >= 0.95) {
          this.setPhase('IDLE');
        }
        break;
      }
    }
  }

  /**
   * Phase 1 transitional grab targeting the highest/closest exposed plushie under the claw.
   * Removed and replaced with pure physical ClawRig + GripAssist in Phase 2.
   */
  private evaluateTransitionalGrab(): void {
    const hubPos = this.getHubWorldPosition();
    const gripCenterY = hubPos.y - PRONG_MAX_REACH_BELOW_HUB - 0.6;

    let bestRec: ManagedPlushRecord | null = null;
    let bestScore = Infinity;
    let bestRadial = Infinity;

    for (const rec of this.records) {
      if (rec.captured || rec.disabledInShaft) continue;
      const com = rec.body.worldCom();
      const spec = PLUSH_CATALOG[rec.speciesId];
      const effScale = getEffectivePlushScale(rec.speciesId);
      const effRadius = spec.bodyRadius * effScale;

      const radialDist = Math.hypot(com.x - hubPos.x, com.z - hubPos.z);
      const vertDist = Math.abs(com.y - gripCenterY);
      if (radialDist < effRadius + 1.4 && vertDist < 5.2) {
        // Favor higher/more-exposed plushies directly beneath the claw axis
        const score = radialDist - com.y * 0.22;
        if (score < bestScore) {
          bestScore = score;
          bestRadial = radialDist;
          bestRec = rec;
        }
      }
    }

    if (!bestRec) {
      this.heldInstanceId = null;
      this.grabQuality = 'miss';
      this.gripMargin = 0;
      this.setUniformProngTarget(PRONG_CLOSE_TARGET_ANGLE);
      return;
    }

    const spec = PLUSH_CATALOG[bestRec.speciesId];
    const effScale = getEffectivePlushScale(bestRec.speciesId);
    const effRadius = spec.bodyRadius * effScale;
    const massNorm = spec.mass / 2.4;
    const solidRadius = Math.max(1.05, 1.65 - (massNorm - 1.0) * 0.28);
    const unstableRadius = solidRadius + 1.15;

    bestRec.body.wakeUp();
    const t = bestRec.body.translation();
    const com = bestRec.body.worldCom();

    if (bestRadial <= solidRadius) {
      this.heldInstanceId = bestRec.instanceId;
      this.grabQuality = 'solid';
      this.gripMargin = Math.max(0.35, 1 - bestRadial / solidRadius);
      this.slipHeightDropTrigger = null;
      const offX = (t.x - hubPos.x) * 0.28;
      const offZ = (t.z - hubPos.z) * 0.28;
      const comToOriginY = t.y - com.y;
      this.heldOffset.set(
        offX,
        Math.min(-3.8, Math.max(-6.4, comToOriginY - 4.4)),
        offZ
      );
      this.targetProngAngles = this.computePerProngTargets(
        offX,
        offZ,
        effRadius * 0.85,
        0.16
      );
    } else if (bestRadial <= unstableRadius) {
      this.heldInstanceId = bestRec.instanceId;
      this.grabQuality = 'unstable';
      this.gripMargin = 0.2;
      this.unstableLiftTime = 0;
      this.slipHeightDropTrigger = Math.max(1.5, this.cableDrop - 4.8);
      const offX = (t.x - hubPos.x) * 0.45;
      const offZ = (t.z - hubPos.z) * 0.45;
      this.heldOffset.set(offX, t.y - hubPos.y, offZ);
      this.targetProngAngles = this.computePerProngTargets(
        offX,
        offZ,
        effRadius * 0.95,
        0.22
      );
    } else {
      this.heldInstanceId = null;
      this.grabQuality = 'miss';
      this.gripMargin = 0;
      this.setUniformProngTarget(PRONG_CLOSE_TARGET_ANGLE);
      const nx = (com.x - hubPos.x) / Math.max(0.1, bestRadial);
      const nz = (com.z - hubPos.z) / Math.max(0.1, bestRadial);
      bestRec.body.applyImpulse({ x: nx * 18.0, y: 4.5, z: nz * 18.0 }, true);
    }
  }

  private releaseHeldPlush(fromSlip: boolean): void {
    if (!this.heldInstanceId) return;
    const held = this.recordByInstanceId.get(this.heldInstanceId);
    this.heldInstanceId = null;
    this.slipHeightDropTrigger = null;
    this.gripMargin = 0;
    if (!held) return;

    held.body.wakeUp();
    if (fromSlip) {
      held.body.applyImpulse({ x: 3.2, y: -2.0, z: 1.4 }, true);
    }
  }

  /**
   * Pose-invariant Prize Chute capture check: scores any plushie whose COM drops
   * below CABINET_FLOOR_Y - 0.6 inside the chute shaft, then disables its body after 0.8s.
   */
  private checkChuteCaptureSensor(): void {
    if (this.pouringActive) return;

    for (const rec of this.records) {
      if (rec.disabledInShaft) continue;
      if (rec.captured) {
        if (
          rec.capturedAtSec !== null &&
          this.simTimeSec - rec.capturedAtSec >= 0.8
        ) {
          rec.disabledInShaft = true;
          rec.body.setEnabled(false);
        }
        continue;
      }

      const com = rec.body.worldCom();
      const insideXZ = isInsideChuteOpeningXZ(com.x, com.z, 0.35);
      const inSensor =
        insideXZ && com.y < CABINET_FLOOR_Y + CHUTE_CAPTURE_Y_OFFSET;

      if (inSensor) {
        rec.captured = true;
        rec.capturedAtSec = this.simTimeSec;
        this.totalCaptureCount++;
        if (!this.capturedSpeciesIds.includes(rec.speciesId)) {
          this.capturedSpeciesIds.push(rec.speciesId);
        }
        this.lastCapturedId = rec.speciesId;
        this.lastCapturedInstanceId = rec.instanceId;
        this.lastCapturedNameCn = rec.nameCn;
        this.callbacks.onCapture?.(
          rec.speciesId,
          rec.nameCn,
          this.totalCaptureCount,
          rec.instanceId
        );
        if (this.phase === 'RELEASING' || this.phase === 'RETURNING') {
          this.setPhase('SCORING');
        }
      }
    }
  }

  private getHubWorldPosition(): { x: number; y: number; z: number } {
    const armTotal = HUB_REST_OFFSET + this.cableDrop;
    return {
      x: this.clawX + Math.sin(this.swayZ) * armTotal * 0.65,
      y: WINCH_ANCHOR_Y - HUB_REST_OFFSET - this.cableDrop,
      z: this.clawZ - Math.sin(this.swayX) * armTotal * 0.65,
    };
  }

  private computeLowestProngTipY(hubWorldY: number): number {
    let lowest = Infinity;
    for (let i = 0; i < 3; i++) {
      const verticalArm = PRONG_ARM_LEN * Math.cos(this.prongAngles[i]);
      const y = hubWorldY - PRONG_HINGE_DROP - verticalArm - PRONG_TIP_PAD;
      if (y < lowest) lowest = y;
    }
    return lowest;
  }

  public getSnapshot(): ClawSimulationSnapshot {
    const hubPos = this.getHubWorldPosition();
    const lowestTipY = this.computeLowestProngTipY(hubPos.y);
    const surfaceHit = raycastSurfaceAt(
      this.world,
      this.clawX,
      this.clawZ,
      true
    );
    const footprintSurfaceY = this.queryClawFootprintSurfaceY(
      this.clawX,
      this.clawZ
    );

    let escapedPlushCount = 0;
    let sleepingCount = 0;
    let activePlushCount = 0;
    const plushStates: PlushBodyState[] = [];

    for (const rec of this.records) {
      const p = rec.body.translation();
      const q = rec.body.rotation();
      const v = rec.body.linvel();
      const speed = rec.disabledInShaft ? 0 : Math.hypot(v.x, v.y, v.z);
      const sleeping = rec.disabledInShaft ? true : rec.body.isSleeping();
      const surfY = getFloorSurfaceY(p.z);
      const liftHeight = Math.max(0, p.y - surfY);

      if (!rec.captured) {
        activePlushCount++;
        if (sleeping) sleepingCount++;
        const com = rec.body.worldCom();
        const outOfBounds =
          Math.abs(com.x) > CABINET_HALF_W + 1.5 ||
          com.z > 1.5 ||
          com.z < -CABINET_DEPTH - 1.5 ||
          com.y < -25 ||
          com.y > 16;
        if (outOfBounds) escapedPlushCount++;
      }

      plushStates.push({
        index: rec.index,
        instanceId: rec.instanceId,
        speciesId: rec.speciesId,
        id: rec.speciesId,
        nameCn: rec.nameCn,
        pos: { x: p.x, y: p.y, z: p.z },
        quat: { x: q.x, y: q.y, z: q.z, w: q.w },
        speed,
        captured: rec.captured,
        held: this.heldInstanceId === rec.instanceId,
        sleeping,
        liftHeight,
        surfaceY: surfY,
      });
    }

    const heldRec = this.heldInstanceId
      ? this.recordByInstanceId.get(this.heldInstanceId) ?? null
      : null;

    return {
      phase: this.phase,
      clawX: this.clawX,
      clawZ: this.clawZ,
      cableDrop: this.cableDrop,
      hubWorldY: hubPos.y,
      lowestTipY,
      surfaceYBelowClaw: surfaceHit.y,
      clawFootprintSurfaceY: footprintSurfaceY,
      surfaceNormalBelowClaw: surfaceHit.normal,
      floorClearanceCm: lowestTipY - getFloorSurfaceY(this.clawZ),
      minFloorClearanceObservedCm: this.minFloorClearanceObservedCm,
      prongAngle:
        (this.prongAngles[0] + this.prongAngles[1] + this.prongAngles[2]) / 3,
      prongAngles: [
        this.prongAngles[0],
        this.prongAngles[1],
        this.prongAngles[2],
      ],
      swayX: this.swayX,
      swayZ: this.swayZ,
      heldPlushId: heldRec ? heldRec.speciesId : null,
      heldSpeciesId: heldRec ? heldRec.speciesId : null,
      heldInstanceIds: heldRec ? [heldRec.instanceId] : [],
      lastGrabQuality: this.grabQuality,
      gripMargin: this.gripMargin,
      gripPreset: this.gripPreset,
      capturedIds: [...this.capturedSpeciesIds],
      capturedSpeciesIds: [...this.capturedSpeciesIds],
      totalCaptureCount: this.totalCaptureCount,
      dropAttemptCount: this.dropAttemptCount,
      lastCapturedId: this.lastCapturedId,
      lastCapturedInstanceId: this.lastCapturedInstanceId,
      lastCapturedNameCn: this.lastCapturedNameCn,
      escapedPlushCount,
      sleepingCount,
      activePlushCount,
      pouringActive: this.pouringActive,
      pileSeed: this.currentSeed,
      layoutHash: this.currentLayout?.layoutHash ?? '',
      plushStates,
    };
  }
}
