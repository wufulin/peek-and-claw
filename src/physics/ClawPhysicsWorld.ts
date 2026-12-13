import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import {
  buildCabinetStaticColliders,
  type CabinetColliderHandles,
} from './CabinetColliders';
import {
  BASE_CLAW_MOTOR_MAX_TORQUE,
  CLAW_EQUIV_WEIGHT,
  CLAW_MOTOR_DAMPING,
  CLAW_MOTOR_STIFFNESS,
  ClawRig,
  PRONG_MAX_CLOSED_TIP_REACH,
  type ClawStepContacts,
} from './claw/ClawRig';
import { GripAssist, type GripTelemetry } from './claw/GripAssist';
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
  CHUTE_SPAWN_EXCLUSION_MARGIN,
  CHUTE_WALL_HEIGHT,
  CLAW_BOUNDS,
  CONTACT_NATURAL_FREQUENCY,
  DEFAULT_GRIP_PRESET,
  DEFAULT_PILE_COMPOSITION,
  DEFAULT_PILE_SEED,
  FIXED_DT,
  getFloorSurfaceY,
  GRAVITY_Y,
  GRIP_PRESETS,
  HUB_REST_OFFSET,
  makeCollisionGroups,
  MAX_SUBSTEPS_PER_FRAME,
  NORMALIZED_ALLOWED_LINEAR_ERROR,
  NORMALIZED_PREDICTION_DISTANCE,
  PHYSICS_LENGTH_UNIT,
  PLUSH_ANGULAR_DAMPING,
  PLUSH_LINEAR_DAMPING,
  PRONG_AZIMUTHS,
  PRONG_CLOSE_TARGET_ANGLE,
  PRONG_IDLE_ANGLE,
  PRONG_MAX_LIMIT_ANGLE,
  PRONG_OPEN_ANGLE,
  SAFETY_FLOOR_MARGIN,
  SLOPE_END_Z,
  SLOPE_HEIGHT,
  SLOPE_START_Z,
  SOLVER_ITERATIONS,
  WINCH_ANCHOR_Y,
  type GripPresetId,
  type PlushSpeciesId,
} from './PhysicsConfig';
import {
  computePileMetrics,
  isInsideChuteOpeningXZ,
  measureFeaturedVisibility,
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
  CHUTE_SPAWN_EXCLUSION_MARGIN,
  CHUTE_WALL_HEIGHT,
  getFloorSurfaceY,
  SLOPE_END_Z,
  SLOPE_HEIGHT,
  SLOPE_START_Z,
  type GripPresetId,
  type PlushSpeciesId,
};

export type ClawPhase =
  | 'IDLE'
  | 'LOWERING'
  | 'GRABBING'
  | 'LIFTING'
  | 'RETURNING'
  | 'RELEASING'
  | 'SCORING';

export type TestScenarioName =
  | 'chute-lip'
  | 'double-catch'
  | 'inverted-drop'
  | 'slip-over-pile';

export interface TestScenarioResult {
  scenario: TestScenarioName;
  targetInstanceIds: string[];
  aimX: number;
  aimZ: number;
}

export interface PlushBodyState {
  index: number;
  instanceId: string;
  speciesId: PlushSpeciesId;
  /** Species ID alias preserved for HUD / Collection / Race consumers */
  id: PlushSpeciesId;
  nameCn: string;
  pos: { x: number; y: number; z: number };
  quat: { x: number; y: number; z: number; w: number };
  speed: number;
  captured: boolean;
  disabledInShaft: boolean;
  visible: boolean;
  held: boolean;
  sleeping: boolean;
  liftHeight: number;
  lowestHeightAboveFloorCm: number;
  surfaceY: number;
}

export interface ClawGrabTelemetry {
  phase: ClawPhase;
  gripPreset: GripPresetId;
  gripMargin: number;
  lastGrabQuality: 'none' | 'solid' | 'unstable' | 'miss';
  heldInstanceIds: string[];
  activeAnchorCount: number;
  prongAngles: [number, number, number];
  prongAngularVelocities: [number, number, number];
  motorMaxTorque: number;
  upwardSupportForce: number;
  horizontalReactionX: number;
  horizontalReactionZ: number;
  swayX: number;
  swayZ: number;
  maxProngPenetrationCm: number;
  loweringFirstContactHubY: number | null;
  loweringStopHubY: number | null;
  lastSubstepMs: number;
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
  heldPlushId: PlushSpeciesId | null;
  heldSpeciesId: PlushSpeciesId | null;
  heldInstanceIds: string[];
  lastGrabQuality: 'none' | 'solid' | 'unstable' | 'miss';
  gripMargin: number;
  gripPreset: GripPresetId;
  activeAnchorCount: number;
  /** Unique captured species IDs (for Collection drawer) */
  capturedIds: PlushSpeciesId[];
  capturedSpeciesIds: PlushSpeciesId[];
  totalCaptureCount: number;
  dropAttemptCount: number;
  lastCapturedId: PlushSpeciesId | null;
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
    speciesId: PlushSpeciesId,
    nameCn: string,
    totalCaptured: number,
    instanceId?: string
  ) => void;
  onSlip?: (
    speciesId: PlushSpeciesId,
    nameCn: string,
    instanceId?: string
  ) => void;
  onContactImpulse?: (
    kind: 'plush-plush' | 'plush-cabinet',
    impulseMag: number
  ) => void;
}

interface PendingPourDrop {
  releaseTimeSec: number;
  spec: CanonicalPlushInstanceSpec;
  targetX: number;
  targetZ: number;
  isFeatured: boolean;
  quat: { x: number; y: number; z: number; w: number };
}

let rapierInitPromise: Promise<void> | null = null;
async function ensureRapierReady(): Promise<void> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init();
  }
  await rapierInitPromise;
}

const tmpHubEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const tmpHubQuat = new THREE.Quaternion();
const tmpHubOffset = new THREE.Vector3();

/**
 * Rapier3D 120Hz True Physical Claw Machine Simulation.
 *
 * - KinematicPositionBased mechanical cylindrical hub + 3 dynamic revolute-jointed torque-limited curved prongs
 * - Breakable tangential static-friction GripAssist (strictly impulse-based, zero velocity overrides)
 * - Contact-force lowering stop, ramp lifting, arcade top-relax returning, and real pendulum sway coupling
 * - 82 multi-instance compound-collider Fluffyland plushie pile with deterministic seed settling & live pouring
 */
export class ClawPhysicsWorld {
  private world!: RAPIER.World;
  private eventQueue!: RAPIER.EventQueue;
  private cabinet!: CabinetColliderHandles;
  private clawRig!: ClawRig;
  private readonly gripAssist = new GripAssist();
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
  private pourFeaturedVerified = false;
  private pourFeaturedSecondCheck = false;
  private pourFinalCheck = false;

  // Staggered ceiling airdrop restock (solo auto-restock < 24 & race restock)
  private autoRestockEnabled = true;
  private autoRestockThreshold = 24;
  private autoRestockWave = 1;
  private airdropQueue: Array<{
    releaseAtSec: number;
    rec: ManagedPlushRecord;
    x: number;
    z: number;
    quat: { x: number; y: number; z: number; w: number };
    angvel: { x: number; y: number; z: number };
  }> = [];

  // Rate-limited impulse collision SFX telemetry (<= 12/s, 0 when pile sleeping)
  private totalAudioEventCount = 0;
  private audioEventTimestampsSec: number[] = [];
  private readonly audioPairLastEmitSec = new Map<string, number>();

  // Claw kinematics & real physical state machine
  private phase: ClawPhase = 'IDLE';
  private phaseTimer = 0;

  private clawX = 0.0;
  private clawZ = -18.0;
  private prevClawX = 0.0;
  private prevClawZ = -18.0;
  private prevGantryVx = 0.0;
  private prevGantryVz = 0.0;
  private gantryDrivenInIdle = false;
  private returnVx = 0.0;
  private returnVz = 0.0;
  private returnHoldTimer = 0.0;

  private cableDrop = 0.0;
  private prevCableDropVel = 0.0;
  private grabStartCableDrop = 0.0;
  private liftStartCableDrop = 0.0;
  private loweringSupportSteps = 0;
  private loweringCrushSteps = 0;
  private loweringFirstContactHubY: number | null = null;
  private loweringStopHubY: number | null = null;
  private grabStillSteps = 0;
  private topIdleSettleTimer = 0;

  private prongAngles: [number, number, number] = [
    PRONG_IDLE_ANGLE,
    PRONG_IDLE_ANGLE,
    PRONG_IDLE_ANGLE,
  ];
  private prongAngularVelocities: [number, number, number] = [0, 0, 0];
  private motorTargetAngle = PRONG_IDLE_ANGLE;
  private motorHoldRatio = 1.0;
  private motorStiffness = 2800.0;
  private motorDamping = 220.0;

  // 2-axis spring pendulum sway coupled to gantry acceleration, contact reactions & load mass
  private swayX = 0;
  private swayZ = 0;
  private swayVelX = 0;
  private swayVelZ = 0;
  private filteredReactionX = 0;
  private filteredReactionZ = 0;

  // Physical grip telemetry & observational slip tracking (zero scripted grip!)
  private heldInstanceIds: string[] = [];
  private primaryHeldInstanceId: string | null = null;
  private grabQuality: 'none' | 'solid' | 'unstable' | 'miss' = 'none';
  private gripMargin = 0;
  private activeAnchorCount = 0;
  private supportedLoadMass = 0;
  private liftedTrackedIds = new Set<string>();
  private slipLostTimers = new Map<string, number>();

  private lastStepContacts: ClawStepContacts = {
    hubTouchingAny: false,
    hubTouchingPlush: false,
    upperNeckUpwardHit: false,
    upwardSupportForce: 0,
    upwardStaticForce: 0,
    upwardPlushForce: 0,
    prongsWithUpwardSupport: 0,
    horizontalReactionX: 0,
    horizontalReactionZ: 0,
    maxProngPenetrationCm: 0,
    prongPlushContacts: [],
    contactingPlushIds: new Set<string>(),
  };
  private maxObservedProngPenetrationCm = 0;
  private lastSubstepMs = 0;

  // Telemetry & scoring
  private capturedSpeciesIds: PlushSpeciesId[] = [];
  private totalCaptureCount = 0;
  private dropAttemptCount = 0;
  private lastCapturedId: PlushSpeciesId | null = null;
  private lastCapturedInstanceId: string | null = null;
  private lastCapturedNameCn: string | null = null;
  private minFloorClearanceObservedCm = 99;
  private scoringWaitTimer = 0;

  private readonly bounds = { ...CLAW_BOUNDS };

  constructor(callbacks: ClawPhysicsCallbacks = {}) {
    this.callbacks = callbacks;
  }

  public async init(seed = DEFAULT_PILE_SEED, frontRow?: readonly PlushSpeciesId[]): Promise<void> {
    if (this.ready) return;
    await ensureRapierReady();
    this.currentSeed = seed;
    this.buildWorld(seed, frontRow);
    this.ready = true;
  }

  public isReady(): boolean {
    return this.ready;
  }

  private buildWorld(seed: number, frontRow?: readonly PlushSpeciesId[]): void {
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
    this.eventQueue = new RAPIER.EventQueue(true);

    this.cabinet = buildCabinetStaticColliders(this.world);

    const initPose = this.computeHubWorldPose();
    const preset = GRIP_PRESETS[this.gripPreset];
    this.clawRig = new ClawRig(
      this.world,
      initPose.pos,
      initPose.quat,
      PRONG_IDLE_ANGLE,
      preset.tipFriction
    );

    this.generateSettledForSeed(seed, frontRow);
    // Warm up query pipeline & sync initial prong angles
    this.world.step(this.eventQueue);
    this.drainContactEventsForAudio();
    this.prongAngles = this.clawRig.readProngAngles();
  }

  private generateSettledForSeed(seed: number, frontRow?: readonly PlushSpeciesId[]): void {
    this.clearPourState();
    this.airdropQueue = [];
    this.gripAssist.clearAll();
    clearPlushBodiesFromWorld(this.world, this.records);
    this.records = [];
    this.recordByInstanceId.clear();
    this.colliderToPlush.clear();

    // Park claw assembly well above the cabinet ceiling during pre-settling so falling
    // plushies can NEVER snag or balance on the stationary claw during pile generation!
    this.clawRig.resetPose(
      { x: 0, y: 28.0, z: -18.0 },
      { x: 0, y: 0, z: 0, w: 1 },
      PRONG_IDLE_ANGLE
    );

    const gen = generateSettledPile(
      this.world,
      this.cabinet,
      DEFAULT_PILE_COMPOSITION,
      seed,
      frontRow
    );
    this.records = gen.records;
    this.currentSeed = seed;
    this.currentLayout = gen.layout;

    for (const rec of this.records) {
      this.recordByInstanceId.set(rec.instanceId, rec);
      for (const col of rec.colliders) {
        this.colliderToPlush.set(col.handle, rec);
      }
    }

    const pose = this.computeHubWorldPose();
    this.clawRig.resetPose(pose.pos, pose.quat, PRONG_IDLE_ANGLE);
    this.prongAngles = this.clawRig.readProngAngles();
  }

  private clearPourState(): void {
    if (this.pourSpawnLid) {
      this.cabinet.removeSpawnLid(this.pourSpawnLid);
      this.pourSpawnLid = null;
    }
    this.pouringActive = false;
    this.pourElapsedSec = 0;
    this.pourQueue = [];
    this.pourDampBoostApplied = false;
    this.pourFeaturedVerified = false;
    this.pourFeaturedSecondCheck = false;
    this.pourFinalCheck = false;
    if (this.ready && this.clawRig) {
      this.clawRig.setPlushCollisionEnabled(true);
    }
  }

  /**
   * Starts a live animated physical pour from ceiling height (used on interactive R reset).
   */
  private beginAnimatedPour(seed: number): void {
    this.clearPourState();
    this.airdropQueue = [];
    this.gripAssist.clearAll();
    clearPlushBodiesFromWorld(this.world, this.records);
    this.records = [];
    this.recordByInstanceId.clear();
    this.colliderToPlush.clear();

    this.currentSeed = seed;
    this.currentLayout = null;
    // Park claw cleanly over the front-left chute corner during pouring so falling plushies never clip the claw!
    this.clawX = CHUTE_DROP_X;
    this.clawZ = CHUTE_CENTER_Z;
    this.prevClawX = this.clawX;
    this.prevClawZ = this.clawZ;
    this.cableDrop = 0;
    this.swayX = 0;
    this.swayZ = 0;
    this.swayVelX = 0;
    this.swayVelZ = 0;
    this.filteredReactionX = 0;
    this.filteredReactionZ = 0;
    const parkPose = this.computeHubWorldPose();
    this.clawRig.resetPose(parkPose.pos, parkPose.quat, PRONG_IDLE_ANGLE);
    this.clawRig.setPlushCollisionEnabled(false);

    const rng = createSeededRng(seed);
    const allSpecs = buildCanonicalInstanceSpecs(DEFAULT_PILE_COMPOSITION);
    const heavy = allSpecs.filter(
      (s) =>
        s.speciesId === 'caramel_capybara' ||
        s.speciesId === 'blueberry_redpanda'
    );
    const common = allSpecs.filter(
      (s) =>
        s.speciesId !== 'caramel_capybara' &&
        s.speciesId !== 'blueberry_redpanda' &&
        s.speciesId !== 'nebula_unicorn'
    );
    const featured = allSpecs.find((s) => s.speciesId === 'nebula_unicorn');

    const shuffle = <T>(arr: T[]): T[] => {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
      }
      return arr;
    };
    shuffle(heavy);
    shuffle(common);

    const queue: PendingPourDrop[] = [];

    // Wave 1 (t=0..0.42s): well-spaced base-layer plushies covering the floor evenly (avoiding chute!)
    const baseCols = [-10.8, -6.5, -2.2, 2.1, 6.4, 10.7];
    const baseRows = [-34.8, -29.4, -24.0, -18.6, -13.2, -7.8, -3.2];
    const baseSlots: Array<{ x: number; z: number }> = [];
    for (const z of baseRows) {
      for (const x of baseCols) {
        if (isInsideChuteOpeningXZ(x, z, 3.2)) continue;
        baseSlots.push({ x, z });
      }
    }
    shuffle(baseSlots);
    const frontSlots = baseSlots.filter((s) => s.z >= -20);
    const otherSlots = baseSlots.filter((s) => s.z < -20);

    const tier1Specs = [
      ...heavy,
      ...common.slice(0, Math.min(30, Math.max(0, baseSlots.length - heavy.length))),
    ];
    const tier2Specs = common.slice(tier1Specs.length - heavy.length);

    tier1Specs.forEach((spec, idx) => {
      const isHeavy =
        spec.speciesId === 'caramel_capybara' ||
        spec.speciesId === 'blueberry_redpanda';
      const slot =
        (isHeavy ? frontSlots.pop() : otherSlots.pop() ?? frontSlots.pop()) ?? {
          x: (rng() - 0.5) * 18,
          z: -10 - rng() * 24,
        };
      queue.push({
        releaseTimeSec: Math.floor(idx / 11) * 0.13 + rng() * 0.04,
        spec,
        targetX: slot.x + (rng() - 0.5) * 1.0,
        targetZ: slot.z + (rng() - 0.5) * 1.0,
        isFeatured: false,
        quat: sampleRecliningQuaternion(rng, 70, 102, false),
      });
    });

    // Wave 2-5 (t=0.44..1.20s): Dynamic valley-guided upper mound pouring
    tier2Specs.forEach((spec, idx) => {
      queue.push({
        releaseTimeSec: 0.44 + Math.floor(idx / 8) * 0.13 + rng() * 0.04,
        spec,
        targetX: Number.NaN,
        targetZ: Number.NaN,
        isFeatured: false,
        quat: sampleRecliningQuaternion(rng, 78, 98, true),
      });
    });

    // Final Wave (t=1.46s): Nebula Unicorn lands visibly on highest unobstructed rear-center crest
    if (featured) {
      const featEuler = new THREE.Euler(
        0.48 + rng() * 0.16,
        (rng() - 0.5) * 0.65,
        (rng() - 0.5) * 0.3,
        'YXZ'
      );
      const featQuat = new THREE.Quaternion().setFromEuler(featEuler);
      queue.push({
        releaseTimeSec: 1.46,
        spec: featured,
        targetX: Number.NaN,
        targetZ: Number.NaN,
        isFeatured: true,
        quat: { x: featQuat.x, y: featQuat.y, z: featQuat.z, w: featQuat.w },
      });
    }

    queue.sort((a, b) => a.releaseTimeSec - b.releaseTimeSec);
    this.pourQueue = queue;
    this.pourSpawnLid = this.cabinet.addSpawnLid();
    this.pouringActive = true;
    this.pourElapsedSec = 0;
    this.pourDampBoostApplied = false;
    this.pourFeaturedVerified = false;
    this.pourFeaturedSecondCheck = false;
    this.pourFinalCheck = false;
  }

  private pickLivePourValley(
    seedIdx: number,
    isFeatured: boolean,
    excludeBody?: RAPIER.RigidBody,
    usedValleys: Array<{ x: number; z: number }> = []
  ): { x: number; z: number } {
    if (isFeatured) {
      let bestX = 0;
      let bestZ = -26.8;
      let bestScore = -Infinity;
      const plushOnlyFilter = makeCollisionGroups(0xffff, CG_PLUSH);
      const viewerPoses: Array<[number, number, number]> = [
        [0, 4.5, 56],
        [-12, 4.5, 56],
        [12, 4.5, 56],
      ];
      for (let gx = -7.5; gx <= 7.5; gx += 1.5) {
        for (let gz = -29.6; gz <= -24.2; gz += 1.2) {
          let maxSupportY = raycastSurfaceAt(this.world, gx, gz, true, excludeBody).y;
          for (const [ox, oz] of [
            [0.85, 0],
            [-0.85, 0],
            [0, 0.85],
            [0, -0.85],
          ]) {
            const hy = raycastSurfaceAt(
              this.world,
              Math.max(-CABINET_HALF_W + 0.5, Math.min(CABINET_HALF_W - 0.5, gx + ox)),
              Math.max(-CABINET_DEPTH + 0.5, Math.min(CABINET_FRONT_GLASS_Z - 0.5, gz + oz)),
              true,
              excludeBody
            ).y;
            if (hy > maxSupportY) maxSupportY = hy;
          }
          const absH = maxSupportY - CABINET_FLOOR_Y;
          let clearEyes = 0;
          for (const headOffsetY of [1.1, 1.85]) {
            const targetY = maxSupportY + headOffsetY;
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
                dist - 0.15,
                true,
                undefined,
                plushOnlyFilter,
                undefined,
                excludeBody
              );
              if (!rHit) clearEyes++;
            }
          }
          // Hard-penalize footprints > 5.35 cm so Nebula Unicorn's crown stays strictly <= 10.6 cm (< 11.4 cm ceiling)
          const capPen = absH > 5.35 ? 260.0 + (absH - 5.35) * 120.0 : 0;
          const sc =
            clearEyes * 16.0 +
            absH * 2.2 -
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

    const xs = [-10.8, -8.4, -6.0, -3.6, -1.2, 1.2, 3.6, 6.0, 8.4, 10.6];
    const zs = [-34.6, -31.0, -27.4, -23.8, -20.2, -16.6, -13.0, -9.4, -5.8];
    let bestX = 2.0;
    let bestZ = -18.0;
    let bestScore = Infinity;

    const featuredRecForValley = this.records.find(
      (r) => r.speciesId === 'nebula_unicorn'
    );
    const featuredPosForValley = featuredRecForValley
      ? featuredRecForValley.body.worldCom()
      : null;

    for (const gx of xs) {
      for (const gz of zs) {
        if (isInsideChuteOpeningXZ(gx, gz, 4.0)) continue;
        // Avoid stacking two relocated spires on top of each other in the same pass
        if (
          usedValleys.some((uv) => Math.hypot(gx - uv.x, gz - uv.z) < 3.8)
        ) {
          continue;
        }
        // Avoid dropping relocated plushies directly on top of or in front of Nebula Unicorn's sightline
        if (
          featuredPosForValley &&
          (Math.hypot(gx - featuredPosForValley.x, gz - featuredPosForValley.z) < 4.2 ||
            (Math.abs(gx - featuredPosForValley.x) < 3.2 && gz > featuredPosForValley.z))
        ) {
          continue;
        }
        let maxY = raycastSurfaceAt(this.world, gx, gz, true, excludeBody).y;
        for (const [ox, oz] of [
          [0.9, 0],
          [-0.9, 0],
          [0, 0.9],
          [0, -0.9],
        ]) {
          const hy = raycastSurfaceAt(
            this.world,
            Math.max(-CABINET_HALF_W + 0.5, Math.min(CABINET_HALF_W - 0.5, gx + ox)),
            Math.max(-CABINET_DEPTH + 0.5, Math.min(CABINET_FRONT_GLASS_Z - 0.5, gz + oz)),
            true,
            excludeBody
          ).y;
          if (hy > maxY) maxY = hy;
        }
        const absH = maxY - CABINET_FLOOR_Y;
        let heavyPen = 0;
        for (const rec of this.records) {
          if (
            rec.speciesId === 'caramel_capybara' ||
            rec.speciesId === 'blueberry_redpanda'
          ) {
            const hc = rec.body.worldCom();
            if (Math.hypot(gx - hc.x, gz - hc.z) < 3.1) {
              heavyPen = 10.0;
              break;
            }
          }
        }
        const jitter = Math.sin(seedIdx * 12.9898 + gx * 78.233 + gz * 37.719) * 0.35;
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

    while (
      this.pourQueue.length > 0 &&
      this.pourQueue[0].releaseTimeSec <= this.pourElapsedSec
    ) {
      const item = this.pourQueue.shift()!;
      const resolvedTarget = Number.isNaN(item.targetX)
        ? this.pickLivePourValley(item.spec.index + this.currentSeed, item.isFeatured)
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
          x: item.isFeatured ? 0.08 : Math.sin(item.spec.index * 2.1) * 0.7,
          y: item.isFeatured ? 0.08 : Math.cos(item.spec.index * 3.7) * 0.7,
          z: item.isFeatured ? 0.08 : Math.sin(item.spec.index * 5.3) * 0.7,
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

    // Safeguard at t=1.92s: trim any rare live-pour spire or chute intrusion
    // into a lower valley, then verify Nebula Unicorn is visibly perched on the rear-center crest
    if (!this.pourFeaturedVerified && this.pourElapsedSec >= 1.92) {
      this.pourFeaturedVerified = true;

      const tallSpires = this.records
        .filter((r) => r.speciesId !== 'nebula_unicorn')
        .map((r) => {
          const pos = r.body.translation();
          const com = r.body.worldCom();
          const q = r.body.rotation();
          const ext = computeRotatedAabbExtents(r.speciesId, {
            x: q.x,
            y: q.y,
            z: q.z,
            w: q.w,
          });
          return {
            rec: r,
            topH: pos.y + ext.maxY - CABINET_FLOOR_Y,
            h: com.y - CABINET_FLOOR_Y,
            inChuteExcl: isInsideChuteOpeningXZ(
              com.x,
              com.z,
              CHUTE_SPAWN_EXCLUSION_MARGIN + 0.35
            ),
          };
        })
        .filter((item) => item.inChuteExcl || item.topH > 10.2 || item.h > 6.4)
        .sort(
          (a, b) =>
            Number(b.inChuteExcl) - Number(a.inChuteExcl) || b.topH - a.topH
        )
        .slice(0, 5);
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
        let topY = raycastSurfaceAt(
          this.world,
          valley.x,
          valley.z,
          true,
          rec.body
        ).y;
        for (const [ox, oz] of [
          [0.9, 0],
          [-0.9, 0],
          [0, 0.9],
          [0, -0.9],
        ]) {
          const hy = raycastSurfaceAt(
            this.world,
            Math.max(-CABINET_HALF_W + 0.5, Math.min(CABINET_HALF_W - 0.5, valley.x + ox)),
            Math.max(-CABINET_DEPTH + 0.5, Math.min(CABINET_FRONT_GLASS_Z - 0.5, valley.z + oz)),
            true,
            rec.body
          ).y;
          if (hy > topY) topY = hy;
        }
        const dropY = topY + 0.18 - ext.minY;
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
        this.world.propagateModifiedBodyPositionsToColliders();
      }

      const featuredRec = this.records.find(
        (r) => r.speciesId === 'nebula_unicorn'
      );
      if (featuredRec) {
        const featVis = measureFeaturedVisibility(
          this.world,
          this.records,
          this.colliderToPlush
        );
        if (
          !featVis.found ||
          featVis.posZ > -22.2 ||
          featVis.unblockedRays < 6 ||
          featVis.occlusionRatio > 0.45
        ) {
          const spot = this.pickLivePourValley(
            this.currentSeed + 97,
            true,
            featuredRec.body
          );
          const upright = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(-0.32, 0.0, 0.0, 'YXZ')
          );
          const qObj = {
            x: upright.x,
            y: upright.y,
            z: upright.z,
            w: upright.w,
          };
          const ext = computeRotatedAabbExtents('nebula_unicorn', qObj);
          const topHit = raycastSurfaceAt(
            this.world,
            spot.x,
            spot.z,
            true,
            featuredRec.body
          );
          const dropY = topHit.y + 0.18 - ext.minY;
          featuredRec.body.setTranslation(
            {
              x: spot.x - (ext.minX + ext.maxX) * 0.5,
              y: dropY,
              z: spot.z - (ext.minZ + ext.maxZ) * 0.5,
            },
            true
          );
          featuredRec.body.setRotation(qObj, true);
          featuredRec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          featuredRec.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
          featuredRec.body.setLinearDamping(4.2);
          featuredRec.body.setAngularDamping(9.5);
          featuredRec.body.wakeUp();
          this.world.propagateModifiedBodyPositionsToColliders();
        }
      }
    }

    if (!this.pourDampBoostApplied && this.pourElapsedSec >= 2.05) {
      this.pourDampBoostApplied = true;
      for (const rec of this.records) {
        rec.body.setLinearDamping(4.2);
        rec.body.setAngularDamping(9.5);
      }
    }

    // Second pass at t=2.36s after damping settles the mound: trim residual spires
    // and ensure Nebula Unicorn sits cleanly visible below the height ceiling before spawn lid lifts
    if (!this.pourFeaturedSecondCheck && this.pourElapsedSec >= 2.36) {
      this.pourFeaturedSecondCheck = true;
      const residualSpires = this.records
        .filter((r) => r.speciesId !== 'nebula_unicorn')
        .map((r) => {
          const pos = r.body.translation();
          const com = r.body.worldCom();
          const q = r.body.rotation();
          const ext = computeRotatedAabbExtents(r.speciesId, {
            x: q.x,
            y: q.y,
            z: q.z,
            w: q.w,
          });
          return {
            rec: r,
            topH: pos.y + ext.maxY - CABINET_FLOOR_Y,
            inChuteExcl: isInsideChuteOpeningXZ(
              com.x,
              com.z,
              CHUTE_SPAWN_EXCLUSION_MARGIN + 0.25
            ),
          };
        })
        .filter((item) => item.inChuteExcl || item.topH > 9.7)
        .sort(
          (a, b) =>
            Number(b.inChuteExcl) - Number(a.inChuteExcl) || b.topH - a.topH
        )
        .slice(0, 10);
      const flatRng = createSeededRng((this.currentSeed + 9173) >>> 0);
      const usedValleys236: Array<{ x: number; z: number }> = [];
      for (let i = 0; i < residualSpires.length; i++) {
        const rec = residualSpires[i].rec;
        const valley = this.pickLivePourValley(
          this.currentSeed + 419 + i * 29,
          false,
          rec.body,
          usedValleys236
        );
        usedValleys236.push(valley);
        const qObj = sampleRecliningQuaternion(flatRng, 80, 100, true);
        const ext = computeRotatedAabbExtents(rec.speciesId, qObj);
        let topY = raycastSurfaceAt(
          this.world,
          valley.x,
          valley.z,
          true,
          rec.body
        ).y;
        for (const [ox, oz] of [
          [0.9, 0],
          [-0.9, 0],
          [0, 0.9],
          [0, -0.9],
        ]) {
          const hy = raycastSurfaceAt(
            this.world,
            Math.max(-CABINET_HALF_W + 0.5, Math.min(CABINET_HALF_W - 0.5, valley.x + ox)),
            Math.max(-CABINET_DEPTH + 0.5, Math.min(CABINET_FRONT_GLASS_Z - 0.5, valley.z + oz)),
            true,
            rec.body
          ).y;
          if (hy > topY) topY = hy;
        }
        const dropY = topY + 0.16 - ext.minY;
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
        rec.body.setRotation(qObj, true);
        rec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        rec.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        rec.body.setLinearDamping(6.0);
        rec.body.setAngularDamping(10.0);
        rec.body.wakeUp();
        this.world.propagateModifiedBodyPositionsToColliders();
      }

      const featuredRec = this.records.find(
        (r) => r.speciesId === 'nebula_unicorn'
      );
      if (featuredRec) {
        const featPos = featuredRec.body.translation();
        const featQ = featuredRec.body.rotation();
        const featExt = computeRotatedAabbExtents('nebula_unicorn', {
          x: featQ.x,
          y: featQ.y,
          z: featQ.z,
          w: featQ.w,
        });
        const featTopH = featPos.y + featExt.maxY - CABINET_FLOOR_Y;
        const featVis = measureFeaturedVisibility(
          this.world,
          this.records,
          this.colliderToPlush
        );
        if (
          !featVis.found ||
          featVis.posZ > -23.0 ||
          featVis.unblockedRays < 9 ||
          featVis.occlusionRatio > 0.35 ||
          featTopH > 10.6
        ) {
          const spot = this.pickLivePourValley(
            this.currentSeed + 313,
            true,
            featuredRec.body
          );
          const upright = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(-0.32, 0.0, 0.0, 'YXZ')
          );
          const qObj = {
            x: upright.x,
            y: upright.y,
            z: upright.z,
            w: upright.w,
          };
          const ext = computeRotatedAabbExtents('nebula_unicorn', qObj);
          const topHit = raycastSurfaceAt(
            this.world,
            spot.x,
            spot.z,
            true,
            featuredRec.body
          );
          const dropY = topHit.y + 0.18 - ext.minY;
          featuredRec.body.setTranslation(
            {
              x: spot.x - (ext.minX + ext.maxX) * 0.5,
              y: dropY,
              z: spot.z - (ext.minZ + ext.maxZ) * 0.5,
            },
            true
          );
          featuredRec.body.setRotation(qObj, true);
          featuredRec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          featuredRec.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
          featuredRec.body.setLinearDamping(5.0);
          featuredRec.body.setAngularDamping(10.0);
          featuredRec.body.wakeUp();
          this.world.propagateModifiedBodyPositionsToColliders();
        }
      }
    }

    if (!this.pourFinalCheck && this.pourElapsedSec >= 2.62) {
      this.pourFinalCheck = true;
      const lateRng = createSeededRng((this.currentSeed + 14921) >>> 0);
      const usedValleysFinal: Array<{ x: number; z: number }> = [];
      const lateSpires = this.records
        .filter((r) => r.speciesId !== 'nebula_unicorn')
        .map((r) => {
          const pos = r.body.translation();
          const com = r.body.worldCom();
          const q = r.body.rotation();
          const ext = computeRotatedAabbExtents(r.speciesId, {
            x: q.x,
            y: q.y,
            z: q.z,
            w: q.w,
          });
          return {
            rec: r,
            topH: pos.y + ext.maxY - CABINET_FLOOR_Y,
            inChuteExcl: isInsideChuteOpeningXZ(
              com.x,
              com.z,
              CHUTE_SPAWN_EXCLUSION_MARGIN + 0.25
            ),
          };
        })
        .filter((item) => item.inChuteExcl || item.topH > 10.2)
        .sort((a, b) => b.topH - a.topH)
        .slice(0, 8);
      for (let i = 0; i < lateSpires.length; i++) {
        const rec = lateSpires[i].rec;
        const valley = this.pickLivePourValley(
          this.currentSeed + 613 + i * 31,
          false,
          rec.body,
          usedValleysFinal
        );
        usedValleysFinal.push(valley);
        const qObj = sampleRecliningQuaternion(lateRng, 82, 98, true);
        const ext = computeRotatedAabbExtents(rec.speciesId, qObj);
        const topY = raycastSurfaceAt(this.world, valley.x, valley.z, true, rec.body).y;
        rec.body.setTranslation(
          {
            x: Math.max(
              -CABINET_HALF_W + 0.4 - ext.minX,
              Math.min(
                CABINET_HALF_W - 0.4 - ext.maxX,
                valley.x - (ext.minX + ext.maxX) * 0.5
              )
            ),
            y: topY + 0.14 - ext.minY,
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
        rec.body.setRotation(qObj, true);
        rec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        rec.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        rec.body.setLinearDamping(8.0);
        rec.body.setAngularDamping(12.0);
        rec.body.wakeUp();
        this.world.propagateModifiedBodyPositionsToColliders();
      }

      const featuredRec = this.records.find(
        (r) => r.speciesId === 'nebula_unicorn'
      );
      if (featuredRec) {
        const featPos = featuredRec.body.translation();
        const featQ = featuredRec.body.rotation();
        const featExt = computeRotatedAabbExtents('nebula_unicorn', {
          x: featQ.x,
          y: featQ.y,
          z: featQ.z,
          w: featQ.w,
        });
        const featTopH = featPos.y + featExt.maxY - CABINET_FLOOR_Y;
        const featVis = measureFeaturedVisibility(
          this.world,
          this.records,
          this.colliderToPlush
        );
        if (
          !featVis.found ||
          featVis.posZ > -23.0 ||
          featVis.unblockedRays < 8 ||
          featVis.occlusionRatio > 0.4 ||
          featTopH > 11.0
        ) {
          const spot = this.pickLivePourValley(
            this.currentSeed + 521,
            true,
            featuredRec.body
          );
          const upright = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(-0.42, 0.0, 0.0, 'YXZ')
          );
          const qObj = {
            x: upright.x,
            y: upright.y,
            z: upright.z,
            w: upright.w,
          };
          const ext = computeRotatedAabbExtents('nebula_unicorn', qObj);
          let topY = raycastSurfaceAt(
            this.world,
            spot.x,
            spot.z,
            true,
            featuredRec.body
          ).y;
          for (const [ox, oz] of [
            [0.75, 0],
            [-0.75, 0],
            [0, 0.75],
            [0, -0.75],
          ]) {
            const hy = raycastSurfaceAt(
              this.world,
              Math.max(-CABINET_HALF_W + 0.5, Math.min(CABINET_HALF_W - 0.5, spot.x + ox)),
              Math.max(-CABINET_DEPTH + 0.5, Math.min(CABINET_FRONT_GLASS_Z - 0.5, spot.z + oz)),
              true,
              featuredRec.body
            ).y;
            if (hy > topY) topY = hy;
          }
          featuredRec.body.setTranslation(
            {
              x: spot.x - (ext.minX + ext.maxX) * 0.5,
              y: topY + 0.12 - ext.minY,
              z: spot.z - (ext.minZ + ext.maxZ) * 0.5,
            },
            true
          );
          featuredRec.body.setRotation(qObj, true);
          featuredRec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          featuredRec.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
          featuredRec.body.setLinearDamping(8.0);
          featuredRec.body.setAngularDamping(12.0);
          featuredRec.body.wakeUp();
          this.world.propagateModifiedBodyPositionsToColliders();
        }
      }
    }

    if (this.pourSpawnLid && this.pourElapsedSec >= 2.55) {
      this.cabinet.removeSpawnLid(this.pourSpawnLid);
      this.pourSpawnLid = null;
    }

    if (this.pourElapsedSec >= 2.25) {
      const alpha = Math.min(1, dt * 5.0);
      this.clawX += (0 - this.clawX) * alpha;
      this.clawZ += (-18.0 - this.clawZ) * alpha;
    }

    const allDropped = this.pourQueue.length === 0;
    const allSleeping =
      allDropped &&
      this.pourFinalCheck &&
      this.pourElapsedSec >= 2.82 &&
      this.records.length > 0 &&
      this.records.every((r) => r.body.isSleeping());

    if (allDropped && (allSleeping || this.pourElapsedSec >= 3.05)) {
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
      this.prevClawX = 0;
      this.prevClawZ = -18.0;
      this.currentLayout = serializePileLayout(this.records, this.currentSeed);
      this.pouringActive = false;
      this.clawRig.setPlushCollisionEnabled(true);
    }
  }

  public getPhase(): ClawPhase {
    return this.phase;
  }

  public getClawXZ(): { x: number; z: number } {
    return { x: this.clawX, z: this.clawZ };
  }

  public getGripPreset(): GripPresetId {
    return this.gripPreset;
  }

  public setGripPreset(preset: GripPresetId): void {
    this.gripPreset = preset;
    if (this.ready && this.clawRig) {
      this.clawRig.setTipFriction(GRIP_PRESETS[preset].tipFriction);
    }
  }

  private setPhase(next: ClawPhase): void {
    if (this.phase === next) return;
    this.phase = next;
    this.phaseTimer = 0;
    this.callbacks.onPhaseChange?.(next, this.totalCaptureCount);
  }

  public moveGantry(inputX: number, inputZ: number, dtSec: number): void {
    if (this.phase !== 'IDLE') return;
    if (Math.abs(inputX) > 1e-4 || Math.abs(inputZ) > 1e-4) {
      this.gantryDrivenInIdle = true;
    }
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
    const nx = Math.max(this.bounds.minX, Math.min(this.bounds.maxX, x));
    const nz = Math.max(this.bounds.minZ, Math.min(this.bounds.maxZ, z));
    const jump = Math.hypot(nx - this.clawX, nz - this.clawZ);
    this.clawX = nx;
    this.clawZ = nz;
    // Prevent huge artificial kinematic teleport impulse if a test/AI jumps the claw instantaneously
    if (jump > 0.25 && this.ready && this.clawRig) {
      this.prevClawX = nx;
      this.prevClawZ = nz;
      this.prevGantryVx = 0;
      this.prevGantryVz = 0;
      this.swayX = 0;
      this.swayZ = 0;
      this.swayVelX = 0;
      this.swayVelZ = 0;
      const pose = this.computeHubWorldPose();
      this.clawRig.resetPose(pose.pos, pose.quat, PRONG_IDLE_ANGLE);
      this.world.propagateModifiedBodyPositionsToColliders();
    }
  }

  /**
   * Probes center + 3 prong azimuth rays under (x, z) for HUD reticle / telemetry.
   */
  private queryClawFootprintSurfaceY(x: number, z: number): number {
    let highestY = raycastSurfaceAt(this.world, x, z, true).y;
    for (const az of PRONG_AZIMUTHS) {
      const cx = Math.cos(az);
      const cz = -Math.sin(az);
      for (const r of [1.45, 2.55]) {
        const px = Math.max(
          -CABINET_HALF_W + 0.35,
          Math.min(CABINET_HALF_W - 0.35, x + cx * r)
        );
        const pz = Math.max(
          -CABINET_DEPTH + 0.35,
          Math.min(CABINET_FRONT_GLASS_Z - 0.35, z + cz * r)
        );
        const h = raycastSurfaceAt(this.world, px, pz, true);
        if (h.y > highestY) highestY = h.y;
      }
    }
    return highestY;
  }

  public canDrop(): boolean {
    return this.ready && this.phase === 'IDLE' && !this.pouringActive;
  }

  /**
   * Initiates a fully physical drop: opens prongs via revolute motors, lowers hub with
   * castShape pre-slowdown, and stops purely on real contact support force or floor safety margin.
   */
  public triggerDrop(): boolean {
    if (!this.canDrop()) return false;

    this.dropAttemptCount++;
    this.gantryDrivenInIdle = false;
    this.grabQuality = 'none';
    this.gripMargin = 0;
    this.heldInstanceIds = [];
    this.primaryHeldInstanceId = null;
    this.liftedTrackedIds.clear();
    this.slipLostTimers.clear();
    this.gripAssist.clearAll();
    this.loweringSupportSteps = 0;
    this.loweringCrushSteps = 0;
    this.loweringFirstContactHubY = null;
    this.loweringStopHubY = null;
    this.grabStillSteps = 0;
    this.topIdleSettleTimer = 0;
    this.returnVx = 0;
    this.returnVz = 0;
    this.returnHoldTimer = 0;
    this.motorTargetAngle = PRONG_OPEN_ANGLE;
    this.motorHoldRatio = 0.85;
    this.setPhase('LOWERING');
    return true;
  }

  public resetAllPlushies(opts: { animatePour?: boolean; seed?: number } = {}): void {
    if (!this.ready) return;
    this.gripAssist.clearAll();
    this.heldInstanceIds = [];
    this.primaryHeldInstanceId = null;
    this.liftedTrackedIds.clear();
    this.slipLostTimers.clear();
    this.grabQuality = 'none';
    this.gripMargin = 0;
    this.activeAnchorCount = 0;
    this.supportedLoadMass = 0;
    this.capturedSpeciesIds = [];
    this.totalCaptureCount = 0;
    this.dropAttemptCount = 0;
    this.lastCapturedId = null;
    this.lastCapturedInstanceId = null;
    this.lastCapturedNameCn = null;
    this.minFloorClearanceObservedCm = 99;
    this.maxObservedProngPenetrationCm = 0;
    this.cableDrop = 0;
    this.prevCableDropVel = 0;
    this.clawX = 0;
    this.clawZ = -18;
    this.prevClawX = 0;
    this.prevClawZ = -18;
    this.prevGantryVx = 0;
    this.prevGantryVz = 0;
    this.swayX = 0;
    this.swayZ = 0;
    this.swayVelX = 0;
    this.swayVelZ = 0;
    this.filteredReactionX = 0;
    this.filteredReactionZ = 0;
    this.motorTargetAngle = PRONG_IDLE_ANGLE;
    this.motorHoldRatio = 0.7;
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
    this.airdropQueue = [];
    this.gripAssist.clearAll();
    this.heldInstanceIds = [];
    this.primaryHeldInstanceId = null;
    this.liftedTrackedIds.clear();
    this.slipLostTimers.clear();
    this.grabQuality = 'none';
    this.gripMargin = 0;
    this.activeAnchorCount = 0;
    this.supportedLoadMass = 0;
    this.capturedSpeciesIds = [];
    this.totalCaptureCount = 0;
    this.dropAttemptCount = 0;
    this.lastCapturedId = null;
    this.lastCapturedInstanceId = null;
    this.lastCapturedNameCn = null;
    this.cableDrop = 0;
    this.prevCableDropVel = 0;
    this.clawX = 0;
    this.clawZ = -18;
    this.prevClawX = 0;
    this.prevClawZ = -18;
    this.prevGantryVx = 0;
    this.prevGantryVz = 0;
    this.gantryDrivenInIdle = false;
    this.returnVx = 0;
    this.returnVz = 0;
    this.returnHoldTimer = 0;
    this.swayX = 0;
    this.swayZ = 0;
    this.swayVelX = 0;
    this.swayVelZ = 0;
    this.filteredReactionX = 0;
    this.filteredReactionZ = 0;
    this.lastStepContacts = {
      hubTouchingAny: false,
      hubTouchingPlush: false,
      upperNeckUpwardHit: false,
      upwardSupportForce: 0,
      upwardStaticForce: 0,
      upwardPlushForce: 0,
      prongsWithUpwardSupport: 0,
      horizontalReactionX: 0,
      horizontalReactionZ: 0,
      maxProngPenetrationCm: 0,
      prongPlushContacts: [],
      contactingPlushIds: new Set<string>(),
    };
    this.motorTargetAngle = PRONG_IDLE_ANGLE;
    this.motorHoldRatio = 0.7;
    this.motorStiffness = 2200.0;
    this.motorDamping = 200.0;
    this.prongAngularVelocities = [0, 0, 0];
    this.accumulator = 0;
    this.loweringSupportSteps = 0;
    this.loweringCrushSteps = 0;
    this.grabStillSteps = 0;
    this.setPhase('IDLE');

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
    const pose = this.computeHubWorldPose();
    this.clawRig.resetPose(pose.pos, pose.quat, PRONG_IDLE_ANGLE);
    this.world.propagateModifiedBodyPositionsToColliders();
    // Serialize the exact applied layout BEFORE the 1-step broadphase/contact warm-up
    // so both peers share the identical authoritative layoutHash while keeping Rapier contacts hot.
    this.currentLayout = serializePileLayout(this.records, layout.seed);
    this.world.step(this.eventQueue);
    this.drainContactEventsForAudio();
    this.prongAngles = this.clawRig.readProngAngles();
    this.currentSeed = layout.seed;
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

  public getGrabTelemetry(): ClawGrabTelemetry {
    return {
      phase: this.phase,
      gripPreset: this.gripPreset,
      gripMargin: Number(this.gripMargin.toFixed(3)),
      lastGrabQuality: this.grabQuality,
      heldInstanceIds: [...this.heldInstanceIds],
      activeAnchorCount: this.activeAnchorCount,
      prongAngles: [
        Number(this.prongAngles[0].toFixed(4)),
        Number(this.prongAngles[1].toFixed(4)),
        Number(this.prongAngles[2].toFixed(4)),
      ],
      prongAngularVelocities: [
        Number(this.prongAngularVelocities[0].toFixed(3)),
        Number(this.prongAngularVelocities[1].toFixed(3)),
        Number(this.prongAngularVelocities[2].toFixed(3)),
      ],
      motorMaxTorque: Number(this.clawRig.getLastMotorMaxTorque().toFixed(1)),
      upwardSupportForce: Number(
        this.lastStepContacts.upwardSupportForce.toFixed(1)
      ),
      horizontalReactionX: Number(
        this.lastStepContacts.horizontalReactionX.toFixed(1)
      ),
      horizontalReactionZ: Number(
        this.lastStepContacts.horizontalReactionZ.toFixed(1)
      ),
      swayX: Number(this.swayX.toFixed(4)),
      swayZ: Number(this.swayZ.toFixed(4)),
      maxProngPenetrationCm: Number(
        this.maxObservedProngPenetrationCm.toFixed(4)
      ),
      loweringFirstContactHubY: this.loweringFirstContactHubY,
      loweringStopHubY: this.loweringStopHubY,
      lastSubstepMs: Number(this.lastSubstepMs.toFixed(3)),
    };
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

  public getRecordsReadonly(): readonly ManagedPlushRecord[] {
    return this.records;
  }

  public setAutoRestockEnabled(enabled: boolean): void {
    this.autoRestockEnabled = enabled;
  }

  public isAutoRestockEnabled(): boolean {
    return this.autoRestockEnabled;
  }

  public getAudioEventCount(): number {
    return this.totalAudioEventCount;
  }

  public resetAudioEventCount(): void {
    this.totalAudioEventCount = 0;
    this.audioEventTimestampsSec = [];
    this.audioPairLastEmitSec.clear();
  }

  public getRecentAudioRatePerSec(): number {
    const cutoff = this.simTimeSec - 1.0;
    while (
      this.audioEventTimestampsSec.length > 0 &&
      this.audioEventTimestampsSec[0] < cutoff
    ) {
      this.audioEventTimestampsSec.shift();
    }
    return this.audioEventTimestampsSec.length;
  }

  public getActiveShaftBodyCount(): number {
    let count = 0;
    for (const rec of this.records) {
      if (rec.disabledInShaft || !rec.body.isEnabled()) continue;
      const com = rec.body.worldCom();
      if (isInsideChuteOpeningXZ(com.x, com.z, 0.35) && com.y < CABINET_FLOOR_Y) {
        count++;
      }
    }
    return count;
  }

  public getPendingAirdropCount(): number {
    return this.airdropQueue.length;
  }

  /**
   * Re-drops captured plushies from ceiling height into the pit (strictly avoiding the chute opening).
   * When staggered=true (default), drops are spaced 0.25s apart for natural ceiling airdrops.
   */
  public restockCapturedPlushies(
    seed: number,
    opts: { staggered?: boolean; staggerSec?: number } = {}
  ): number {
    if (!this.ready) return 0;
    const staggered = opts.staggered ?? true;
    const staggerSec = opts.staggerSec ?? 0.25;
    const rng = createSeededRng(seed);
    const queuedIds = new Set(this.airdropQueue.map((q) => q.rec.instanceId));
    let restocked = 0;

    for (const rec of this.records) {
      if (
        !rec.captured ||
        this.heldInstanceIds.includes(rec.instanceId) ||
        queuedIds.has(rec.instanceId)
      ) {
        continue;
      }
      let tx = (rng() - 0.5) * 19.0;
      let tz = -33.0 + rng() * 25.0;
      for (let t = 0; t < 16; t++) {
        if (!isInsideChuteOpeningXZ(tx, tz, 4.4)) break;
        tx = (rng() - 0.5) * 19.0;
        tz = -33.0 + rng() * 25.0;
      }
      if (isInsideChuteOpeningXZ(tx, tz, 4.4)) {
        tx = 3.5 + rng() * 6.5;
        tz = -24.0 + rng() * 14.0;
      }
      const q = sampleRecliningQuaternion(rng, 72, 108, true);
      const angvel = {
        x: (rng() - 0.5) * 1.5,
        y: (rng() - 0.5) * 1.5,
        z: (rng() - 0.5) * 1.5,
      };

      if (staggered) {
        this.airdropQueue.push({
          releaseAtSec: this.simTimeSec + restocked * staggerSec,
          rec,
          x: tx,
          z: tz,
          quat: q,
          angvel,
        });
      } else {
        rec.captured = false;
        rec.capturedAtSec = null;
        rec.disabledInShaft = false;
        rec.body.setEnabled(true);
        rec.body.setLinearDamping(PLUSH_LINEAR_DAMPING);
        rec.body.setAngularDamping(PLUSH_ANGULAR_DAMPING);
        rec.body.setTranslation(
          { x: tx, y: 2.8 + (restocked % 4) * 1.3, z: tz },
          true
        );
        rec.body.setRotation(q, true);
        rec.body.setLinvel({ x: 0, y: -4.0, z: 0 }, true);
        rec.body.setAngvel(angvel, true);
        rec.body.wakeUp();
      }
      restocked++;
    }
    return restocked;
  }

  private stepAirdropQueue(): void {
    while (
      this.airdropQueue.length > 0 &&
      this.airdropQueue[0].releaseAtSec <= this.simTimeSec
    ) {
      const item = this.airdropQueue.shift()!;
      const rec = item.rec;
      const ext = computeRotatedAabbExtents(rec.speciesId, item.quat);
      const dropY = Math.min(4.8 - ext.maxY, 3.2 - ext.minY);
      rec.captured = false;
      rec.capturedAtSec = null;
      rec.disabledInShaft = false;
      rec.body.setEnabled(true);
      rec.body.setLinearDamping(PLUSH_LINEAR_DAMPING);
      rec.body.setAngularDamping(PLUSH_ANGULAR_DAMPING);
      rec.body.setTranslation(
        {
          x: Math.max(
            -CABINET_HALF_W + 0.5 - ext.minX,
            Math.min(
              CABINET_HALF_W - 0.5 - ext.maxX,
              item.x - (ext.minX + ext.maxX) * 0.5
            )
          ),
          y: dropY,
          z: Math.max(
            -CABINET_DEPTH + 0.5 - ext.minZ,
            Math.min(
              CABINET_FRONT_GLASS_Z - 0.5 - ext.maxZ,
              item.z - (ext.minZ + ext.maxZ) * 0.5
            )
          ),
        },
        true
      );
      rec.body.setRotation(item.quat, true);
      rec.body.setLinvel({ x: 0, y: -5.0, z: 0 }, true);
      rec.body.setAngvel(item.angvel, true);
      rec.body.wakeUp();
    }
  }

  /**
   * Built-in deterministic physical verification scenarios (Phase 3):
   * - 'chute-lip': drops a plushie directly onto the 4.0 cm acrylic chute guard lip
   * - 'double-catch': opens claw over the chute releasing two plushies for a 1-claw double capture
   * - 'inverted-drop': drops an inverted (or custom-oriented) plushie straight into the shaft
   * - 'slip-over-pile': aims off-center over an exposed foreground crest plushie to scatter the pile
   */
  public spawnTestScenario(
    name: TestScenarioName,
    opts: { offsetX?: number; orientationIndex?: number; seed?: number } = {}
  ): TestScenarioResult {
    if (!this.ready) {
      return { scenario: name, targetInstanceIds: [], aimX: 0, aimZ: -18 };
    }
    this.airdropQueue = [];
    const baseSeed = opts.seed ?? 20261208;
    if (this.currentSeed !== baseSeed || !this.currentLayout) {
      this.resetWithSeed(baseSeed);
    } else {
      this.applyLayout(this.currentLayout);
    }

    const pickRec = (species: PlushSpeciesId, exclude?: Set<string>) =>
      this.records.find(
        (r) =>
          r.speciesId === species &&
          !r.captured &&
          (!exclude || !exclude.has(r.instanceId))
      ) ?? this.records.find((r) => !exclude || !exclude.has(r.instanceId))!;

    if (name === 'chute-lip') {
      const target = pickRec('honey_bear');
      const lipX = CHUTE_CENTER_X + CHUTE_HALF_W + (opts.offsetX ?? 0.05);
      const lipZ = CHUTE_CENTER_Z;
      // Clear a clean strip right outside the right acrylic chute guard wall so lip-bounce physics
      // is tested purely against the 4.0 cm acrylic guard lip (not a tall plush slope right beside it)
      let shifted = 0;
      for (const rec of this.records) {
        if (rec.instanceId === target.instanceId) continue;
        const c = rec.body.worldCom();
        if (c.x < -1.2 && c.z > -9.4) {
          const sx = 6.5 + (shifted % 3) * 2.2;
          const sz = -31.0 - Math.floor(shifted / 3) * 2.2;
          rec.body.setTranslation({ x: sx, y: -6.0, z: sz }, true);
          rec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          rec.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
          rec.body.sleep();
          shifted++;
        }
      }
      const q = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(0.18, 0.4, 0.12, 'YXZ')
      );
      const qObj = { x: q.x, y: q.y, z: q.z, w: q.w };
      const ext = computeRotatedAabbExtents(target.speciesId, qObj);
      // Lowest point sits 2.6 cm cleanly above the 4.0 cm acrylic chute guard lip
      const dropY = CABINET_FLOOR_Y + CHUTE_WALL_HEIGHT + 2.6 - ext.minY;
      // Park claw cleanly aside so falling plushie interacts purely with the acrylic chute guard lip
      this.setClawPosition(0.0, -18.0);
      target.captured = false;
      target.capturedAtSec = null;
      target.disabledInShaft = false;
      target.body.setEnabled(true);
      target.body.setTranslation(
        {
          x: lipX - (ext.minX + ext.maxX) * 0.5,
          y: dropY,
          z: lipZ - (ext.minZ + ext.maxZ) * 0.5,
        },
        true
      );
      target.body.setRotation(qObj, true);
      target.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      target.body.setAngvel({ x: 0.4, y: 0.2, z: -0.3 }, true);
      target.body.wakeUp();
      this.world.propagateModifiedBodyPositionsToColliders();
      return {
        scenario: name,
        targetInstanceIds: [target.instanceId],
        aimX: lipX,
        aimZ: lipZ,
      };
    }

    if (name === 'double-catch') {
      const used = new Set<string>();
      const first = pickRec('seasalt_penguin', used);
      used.add(first.instanceId);
      const second = pickRec('yuzu_duck', used);
      const q1 = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(0.25, 0.5, 0.2, 'YXZ')
      );
      const q2 = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(-0.35, -0.4, 0.3, 'YXZ')
      );
      // Park claw open over the Prize Chute and release two clustered plushies from claw height
      this.setClawPosition(CHUTE_DROP_X, CHUTE_CENTER_Z);
      this.scoringWaitTimer = 0;
      this.setPhase('RELEASING');

      first.captured = false;
      first.capturedAtSec = null;
      first.disabledInShaft = false;
      first.body.setEnabled(true);
      first.body.setTranslation(
        { x: CHUTE_CENTER_X - 1.15, y: CABINET_FLOOR_Y + 6.4, z: CHUTE_CENTER_Z - 0.65 },
        true
      );
      first.body.setRotation({ x: q1.x, y: q1.y, z: q1.z, w: q1.w }, true);
      first.body.setLinvel({ x: 1.5, y: -2.0, z: 0.5 }, true);
      first.body.setAngvel({ x: 1.2, y: 0.6, z: -0.8 }, true);
      first.body.wakeUp();

      second.captured = false;
      second.capturedAtSec = null;
      second.disabledInShaft = false;
      second.body.setEnabled(true);
      second.body.setTranslation(
        { x: CHUTE_CENTER_X + 1.15, y: CABINET_FLOOR_Y + 7.6, z: CHUTE_CENTER_Z + 0.6 },
        true
      );
      second.body.setRotation({ x: q2.x, y: q2.y, z: q2.z, w: q2.w }, true);
      second.body.setLinvel({ x: -1.8, y: -1.5, z: -0.6 }, true);
      second.body.setAngvel({ x: -0.9, y: 1.1, z: 1.3 }, true);
      second.body.wakeUp();

      this.world.propagateModifiedBodyPositionsToColliders();
      return {
        scenario: name,
        targetInstanceIds: [first.instanceId, second.instanceId],
        aimX: CHUTE_DROP_X,
        aimZ: CHUTE_CENTER_Z,
      };
    }

    if (name === 'inverted-drop') {
      const target = pickRec('honey_bear');
      const orientations: Array<[number, number, number]> = [
        [0, 0, 0], // upright
        [Math.PI, 0, 0], // inverted (head-down 180 deg)
        [Math.PI * 0.5, 0, 0], // face-down
        [-Math.PI * 0.5, 0, 0], // face-up
        [0, 0, Math.PI * 0.5], // left-side
        [0, 0, -Math.PI * 0.5], // right-side
      ];
      const idx = opts.orientationIndex ?? 1;
      const [rx, ry, rz] = orientations[idx % orientations.length];
      const q = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(rx, ry, rz, 'YXZ')
      );
      const qObj = { x: q.x, y: q.y, z: q.z, w: q.w };
      const ext = computeRotatedAabbExtents(target.speciesId, qObj);
      this.setClawPosition(CHUTE_DROP_X, CHUTE_CENTER_Z);
      this.scoringWaitTimer = 0;
      this.setPhase('RELEASING');

      target.captured = false;
      target.capturedAtSec = null;
      target.disabledInShaft = false;
      target.body.setEnabled(true);
      target.body.setTranslation(
        {
          x: CHUTE_CENTER_X - (ext.minX + ext.maxX) * 0.5,
          y: CABINET_FLOOR_Y + 6.4 - ext.minY,
          z: CHUTE_CENTER_Z - (ext.minZ + ext.maxZ) * 0.5,
        },
        true
      );
      target.body.setRotation(qObj, true);
      target.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      target.body.setAngvel({ x: 0.5, y: 0.3, z: 0.4 }, true);
      target.body.wakeUp();
      this.world.propagateModifiedBodyPositionsToColliders();
      return {
        scenario: name,
        targetInstanceIds: [target.instanceId],
        aimX: CHUTE_CENTER_X,
        aimZ: CHUTE_CENTER_Z,
      };
    }

    // 'slip-over-pile': find a high foreground exposed plushie & position claw off-center to trigger genuine mid-air slip & pile scatter
    const exposed = this.getExposedPlushies(30);
    const candidate =
      exposed
        .filter(
          (c) =>
            c.exposure >= 0.8 &&
            c.speciesId !== 'caramel_capybara' &&
            c.speciesId !== 'blueberry_redpanda' &&
            !(c.com.x < -2.6 && c.com.z > -11.2) &&
            c.com.x >= -6.5 &&
            c.com.x <= 6.5 &&
            c.com.z >= -19.0 &&
            c.com.z <= -6.5
        )
        .sort((a, b) => b.topY - a.topY)[0] ?? exposed[0];
    const aimX = Math.max(
      this.bounds.minX,
      Math.min(this.bounds.maxX, (candidate?.com.x ?? 0) + (opts.offsetX ?? 1.35))
    );
    const aimZ = Math.max(
      this.bounds.minZ,
      Math.min(this.bounds.maxZ, candidate?.com.z ?? -15.0)
    );
    this.setClawPosition(aimX, aimZ);
    return {
      scenario: name,
      targetInstanceIds: candidate ? [candidate.instanceId] : [],
      aimX,
      aimZ,
    };
  }

  /**
   * Advances physics strictly by 1 fixed substep (exposed for deterministic headless benchmarks).
   */
  public stepSingleFixedSubstep(): void {
    if (!this.ready) return;
    this.stepFixed(FIXED_DT);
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
    const t0 = performance.now();
    this.simTimeSec += dt;
    this.phaseTimer += dt;

    // 1) Update live animated pouring & staggered ceiling airdrop restocking
    if (this.pouringActive) {
      this.stepLivePour(dt);
    }
    if (this.airdropQueue.length > 0) {
      this.stepAirdropQueue();
    } else if (
      this.autoRestockEnabled &&
      this.phase === 'IDLE' &&
      !this.pouringActive &&
      this.records.length >= this.autoRestockThreshold &&
      this.getUncapturedCount() < this.autoRestockThreshold
    ) {
      this.autoRestockWave++;
      this.restockCapturedPlushies(
        this.currentSeed + this.autoRestockWave * 997,
        { staggered: true, staggerSec: 0.25 }
      );
    }

    // 2) Update physical state machine using contacts from previous substep
    const prevCableDrop = this.cableDrop;
    this.updateStateMachine(dt);
    const cableDropVel = (this.cableDrop - prevCableDrop) / dt;
    const hubVerticalAccel = -(cableDropVel - this.prevCableDropVel) / dt;
    this.prevCableDropVel = cableDropVel;

    // 3) Gantry acceleration + contact horizontal reaction + load inertia -> 2-axis pendulum sway
    // In IDLE, low-pass filter finite-difference gantry velocity across 120Hz substeps so 60Hz render-frame
    // moveGantry steps don't alias into canceling +a/-a spikes on alternating substeps.
    const rawVx = (this.clawX - this.prevClawX) / dt;
    const rawVz = (this.clawZ - this.prevClawZ) / dt;
    let ax: number;
    let az: number;
    if (this.phase === 'IDLE') {
      const smoothVx = this.prevGantryVx * 0.68 + rawVx * 0.32;
      const smoothVz = this.prevGantryVz * 0.68 + rawVz * 0.32;
      ax = Math.max(-420, Math.min(420, (smoothVx - this.prevGantryVx) / dt));
      az = Math.max(-420, Math.min(420, (smoothVz - this.prevGantryVz) / dt));
      this.prevGantryVx = smoothVx;
      this.prevGantryVz = smoothVz;
    } else {
      ax = Math.max(-180, Math.min(180, (rawVx - this.prevGantryVx) / dt));
      az = Math.max(-180, Math.min(180, (rawVz - this.prevGantryVz) / dt));
      this.prevGantryVx = rawVx;
      this.prevGantryVz = rawVz;
    }
    this.prevClawX = this.clawX;
    this.prevClawZ = this.clawZ;

    const loadInertiaRatio = 1 + this.supportedLoadMass / 5.5;
    const kSpring = 26.0 / loadInertiaRatio;
    // Free-hanging steel cable under active gantry driving in IDLE oscillates naturally
    // like a real arcade UFO catcher (zeta ~ 0.23, ~8-11 deg swing on abrupt stop);
    // once descending/gripping/loaded, cable tension & pile contact restore calibrated damping.
    const freeIdleSwing = this.phase === 'IDLE' && this.gantryDrivenInIdle;
    const baseDamp = freeIdleSwing ? 2.35 : 5.6;
    const cDamp = baseDamp / Math.sqrt(loadInertiaRatio);
    // Gentle reaction during LOWERING (prevents lateral slam into neighbors),
    // full Newtonian pendulum deflection during GRABBING / LIFTING / RETURNING.
    const baseReaction = this.phase === 'LOWERING' ? 0.0006 : 0.0044;
    const reactionScale = baseReaction / loadInertiaRatio;
    const rxClamped = Math.max(
      -1200,
      Math.min(1200, this.lastStepContacts.horizontalReactionX)
    );
    const rzClamped = Math.max(
      -1200,
      Math.min(1200, this.lastStepContacts.horizontalReactionZ)
    );
    this.filteredReactionX = this.filteredReactionX * 0.72 + rxClamped * 0.28;
    this.filteredReactionZ = this.filteredReactionZ * 0.72 + rzClamped * 0.28;

    const gantryAccelGain = freeIdleSwing
      ? 0.095
      : this.phase === 'IDLE'
        ? 0.022
        : 0.0085;
    // +swayZ swings hub toward +X; +swayX swings hub toward -Z
    const swayAccelZ =
      -kSpring * this.swayZ -
      cDamp * this.swayVelZ -
      ax * gantryAccelGain +
      this.filteredReactionX * reactionScale;
    const swayAccelX =
      -kSpring * this.swayX -
      cDamp * this.swayVelX +
      az * gantryAccelGain -
      this.filteredReactionZ * reactionScale;

    const maxSwayVel = freeIdleSwing ? 2.6 : 1.6;
    this.swayVelZ = Math.max(
      -maxSwayVel,
      Math.min(maxSwayVel, this.swayVelZ + swayAccelZ * dt)
    );
    this.swayVelX = Math.max(
      -maxSwayVel,
      Math.min(maxSwayVel, this.swayVelX + swayAccelX * dt)
    );
    this.swayZ = Math.max(-0.24, Math.min(0.24, this.swayZ + this.swayVelZ * dt));
    this.swayX = Math.max(-0.24, Math.min(0.24, this.swayX + this.swayVelX * dt));

    // 4) Drive kinematic hub & revolute prong motors
    const hubPose = this.computeHubWorldPose();
    this.clawRig.setNextHubPose(hubPose.pos, hubPose.quat);

    const preset = GRIP_PRESETS[this.gripPreset];
    const motorTorque =
      BASE_CLAW_MOTOR_MAX_TORQUE *
      preset.motorMaxForceScale *
      this.motorHoldRatio;
    this.clawRig.setMotorTargets(
      [this.motorTargetAngle, this.motorTargetAngle, this.motorTargetAngle],
      motorTorque,
      this.motorStiffness,
      this.motorDamping
    );

    // 5) Apply breakable tangential static-friction GripAssist (strictly bounded impulses!)
    const assistEnabled =
      this.phase === 'GRABBING' ||
      this.phase === 'LIFTING' ||
      this.phase === 'RETURNING';
    const gripTelemetry: GripTelemetry = this.gripAssist.step(
      this.clawRig,
      this.lastStepContacts.prongPlushContacts,
      preset,
      assistEnabled,
      hubVerticalAccel,
      dt
    );

    this.heldInstanceIds = gripTelemetry.heldInstanceIds;
    this.primaryHeldInstanceId = gripTelemetry.primaryHeldInstanceId;
    this.activeAnchorCount = gripTelemetry.activeAnchorCount;
    this.supportedLoadMass = gripTelemetry.supportedLoadMass;
    if (assistEnabled) {
      this.gripMargin = gripTelemetry.gripMargin;
      if (this.phase === 'GRABBING') {
        if (gripTelemetry.grabQuality !== 'none') {
          if (
            gripTelemetry.grabQuality === 'solid' ||
            (gripTelemetry.grabQuality === 'unstable' &&
              this.grabQuality !== 'solid') ||
            this.grabQuality === 'none'
          ) {
            this.grabQuality = gripTelemetry.grabQuality;
          }
        }
      } else {
        // Keep grabQuality strictly consistent with live grip anchors & margin during LIFTING/RETURNING
        if (this.heldInstanceIds.length === 0 && this.activeAnchorCount === 0) {
          this.grabQuality = 'miss';
        } else if (gripTelemetry.grabQuality !== 'none') {
          this.grabQuality = gripTelemetry.grabQuality;
        }
      }
    } else if (this.phase === 'RELEASING' || this.phase === 'IDLE') {
      this.gripMargin = 0;
    }

    // 6) Step Rapier3D physics world at 120Hz (pure physical resolution — ZERO velocity hacks!)
    this.world.step(this.eventQueue);
    this.drainContactEventsForAudio();

    // 7) Read actual physical prong angles, velocities & contact manifolds
    this.prongAngles = this.clawRig.readProngAngles();
    this.prongAngularVelocities = this.clawRig.readProngAngularVelocities();
    this.lastStepContacts = this.clawRig.collectStepContacts(
      this.colliderToPlush,
      dt
    );
    if (
      this.lastStepContacts.maxProngPenetrationCm >
      this.maxObservedProngPenetrationCm
    ) {
      this.maxObservedProngPenetrationCm =
        this.lastStepContacts.maxProngPenetrationCm;
    }

    // 8) Observational physical slip detection during LIFTING / RETURNING
    if (this.phase === 'LIFTING' || this.phase === 'RETURNING') {
      this.checkObservationalSlips(dt);
    }

    // 9) Check Prize Chute shaft sensor & disable bodies settled in shaft after 0.8s
    this.checkChuteCaptureSensor();

    // 10) Track floor clearance invariant from actual physical prong tips
    const lowestTipY = this.clawRig.getLowestProngTipY();
    const floorY = getFloorSurfaceY(this.clawZ);
    const clearance = lowestTipY - floorY;
    if (clearance < this.minFloorClearanceObservedCm) {
      this.minFloorClearanceObservedCm = clearance;
    }

    this.lastSubstepMs = performance.now() - t0;
  }

  private drainContactEventsForAudio(): void {
    const cb = this.callbacks.onContactImpulse;
    this.eventQueue.drainCollisionEvents(() => {
      // Drained each step to keep Rapier event queue empty
    });

    // Prune timestamps older than 1.0s from sliding rate-limit window (strictly <= 12 events/sec)
    const cutoff = this.simTimeSec - 1.0;
    while (
      this.audioEventTimestampsSec.length > 0 &&
      this.audioEventTimestampsSec[0] < cutoff
    ) {
      this.audioEventTimestampsSec.shift();
    }

    this.eventQueue.drainContactForceEvents((ev) => {
      if (this.audioEventTimestampsSec.length >= 12) return;
      const h1 = ev.collider1();
      const h2 = ev.collider2();
      if (this.clawRig.isClawCollider(h1) || this.clawRig.isClawCollider(h2)) {
        return;
      }
      const p1 = this.colliderToPlush.get(h1);
      const p2 = this.colliderToPlush.get(h2);
      if (!p1 && !p2) return;

      // Require at least one awake, actively moving plushie so a resting/sleeping pile emits 0 events!
      let impactSpeed = 0;
      if (p1 && p2) {
        if (p1.body.isSleeping() && p2.body.isSleeping()) return;
        const v1 = p1.body.linvel();
        const v2 = p2.body.linvel();
        impactSpeed = Math.hypot(v1.x - v2.x, v1.y - v2.y, v1.z - v2.z);
      } else {
        const p = (p1 ?? p2)!;
        if (p.body.isSleeping()) return;
        const v = p.body.linvel();
        impactSpeed = Math.hypot(v.x, v.y, v.z);
      }
      if (impactSpeed < 4.5) return;

      const impulseMag = ev.totalForceMagnitude() * FIXED_DT;
      if (impulseMag < 1.8) return;

      const pairKey =
        p1 && p2
          ? p1.index < p2.index
            ? `${p1.index}:${p2.index}`
            : `${p2.index}:${p1.index}`
          : `${(p1 ?? p2)!.index}:cab`;
      const prevEmit = this.audioPairLastEmitSec.get(pairKey) ?? -999;
      if (this.simTimeSec - prevEmit < 0.14) return;

      this.audioPairLastEmitSec.set(pairKey, this.simTimeSec);
      this.audioEventTimestampsSec.push(this.simTimeSec);
      this.totalAudioEventCount++;
      const kind = p1 && p2 ? 'plush-plush' : 'plush-cabinet';
      cb?.(kind, impulseMag);
    });
  }

  private checkObservationalSlips(dt: number): void {
    for (const id of [...this.liftedTrackedIds]) {
      const rec = this.recordByInstanceId.get(id);
      if (!rec || rec.captured) {
        this.liftedTrackedIds.delete(id);
        this.slipLostTimers.delete(id);
        continue;
      }
      const stillInContact =
        this.lastStepContacts.contactingPlushIds.has(id) ||
        this.heldInstanceIds.includes(id);
      if (stillInContact) {
        this.slipLostTimers.set(id, 0);
      } else {
        const lost = (this.slipLostTimers.get(id) ?? 0) + dt;
        this.slipLostTimers.set(id, lost);
        const vy = rec.body.linvel().y;
        if (lost > 0.1 && vy < -5.0) {
          this.liftedTrackedIds.delete(id);
          this.slipLostTimers.delete(id);
          this.callbacks.onSlip?.(rec.speciesId, rec.nameCn, rec.instanceId);
        }
      }
    }
  }

  private updateStateMachine(dt: number): void {
    const preset = GRIP_PRESETS[this.gripPreset];

    switch (this.phase) {
      case 'IDLE':
        this.clawRig.setOuterLimit(PRONG_MAX_LIMIT_ANGLE);
        this.motorTargetAngle = PRONG_IDLE_ANGLE;
        this.motorHoldRatio = 0.7;
        this.motorStiffness = 2200.0;
        this.motorDamping = 200.0;
        break;

      case 'LOWERING': {
        // Smooth chrome outer slide during descent + real arcade descent collar stop (0.58 rad):
        // compact metallic prongs open cleanly around the plushie waist without over-splaying
        // behind distant neighbors.
        this.clawRig.setTipFriction(0.08, true);
        this.clawRig.setOuterLimit(0.56);
        const opening = this.phaseTimer < 0.22;
        this.motorTargetAngle = opening ? 0.43 : 0.41;
        this.motorHoldRatio = opening ? 0.92 : 0.22;
        this.motorStiffness = opening ? 3200.0 : 560.0;
        this.motorDamping = opening ? 190.0 : 110.0;
        if (opening) break;

        const lowestTipY = this.clawRig.getLowestProngTipY();
        const floorY = getFloorSurfaceY(this.clawZ);
        const hubPos = this.clawRig.hubBody.translation();
        // Protect full closed vertical reach so closing prongs near the floor NEVER penetrate the floor
        const minSafeHubY =
          floorY + SAFETY_FLOOR_MARGIN + PRONG_MAX_CLOSED_TIP_REACH;

        const hasHubContact =
          this.lastStepContacts.hubTouchingAny ||
          this.lastStepContacts.upperNeckUpwardHit;
        const hasRigidStaticStop =
          this.lastStepContacts.upwardStaticForce > CLAW_EQUIV_WEIGHT * 0.4;
        const hasAllProngsBlocked =
          this.lastStepContacts.prongsWithUpwardSupport >= 3 &&
          this.lastStepContacts.upwardPlushForce > CLAW_EQUIV_WEIGHT * 1.15;
        const minProngAngle = Math.min(
          this.prongAngles[0],
          this.prongAngles[1],
          this.prongAngles[2]
        );
        const maxProngAngle = Math.max(
          this.prongAngles[0],
          this.prongAngles[1],
          this.prongAngles[2]
        );
        const hasInwardPinchStop =
          minProngAngle < 0.26 &&
          maxProngAngle - minProngAngle > 0.28 &&
          this.lastStepContacts.upwardPlushForce > CLAW_EQUIV_WEIGHT * 1.8;
        const hasAllProngsSplayedStop =
          minProngAngle >= 0.49 &&
          this.lastStepContacts.upwardPlushForce > CLAW_EQUIV_WEIGHT * 1.0;
        if (
          maxProngAngle >= 0.545 &&
          this.lastStepContacts.upwardPlushForce > CLAW_EQUIV_WEIGHT * 4.5
        ) {
          this.loweringCrushSteps++;
        } else {
          this.loweringCrushSteps = 0;
        }
        const hasSustainedPinCrushStop = this.loweringCrushSteps >= 9;
        const hasOverloadCrushStop =
          this.lastStepContacts.upwardPlushForce > CLAW_EQUIV_WEIGHT * 15.0;
        const hasSupportContact =
          hasRigidStaticStop || hasAllProngsBlocked || hasOverloadCrushStop;

        if (hasSupportContact) {
          if (this.loweringSupportSteps === 0) {
            this.loweringFirstContactHubY = hubPos.y;
          }
          this.loweringSupportSteps++;
        } else {
          this.loweringSupportSteps = 0;
          if (!hasHubContact) {
            this.loweringFirstContactHubY = null;
          }
        }
        if (hasHubContact && this.loweringFirstContactHubY === null) {
          this.loweringFirstContactHubY = hubPos.y;
        }

        const hitFloorMargin =
          hubPos.y <= minSafeHubY + 0.04 ||
          lowestTipY <= floorY + SAFETY_FLOOR_MARGIN + 0.03;
        const hitSupportStop =
          hasHubContact ||
          hasInwardPinchStop ||
          hasAllProngsSplayedStop ||
          hasSustainedPinCrushStop ||
          hasRigidStaticStop ||
          this.loweringSupportSteps >= 3 ||
          hitFloorMargin;

        if (hitSupportStop || this.cableDrop >= 14.2) {
          this.loweringStopHubY = hubPos.y;
          if (this.loweringFirstContactHubY === null) {
            this.loweringFirstContactHubY = hubPos.y;
          }
          this.grabStartCableDrop = this.cableDrop;
          this.grabStillSteps = 0;
          this.clawRig.setTipFriction(preset.tipFriction);
          this.motorTargetAngle = PRONG_CLOSE_TARGET_ANGLE;
          this.motorHoldRatio = 1.0;
          this.motorStiffness = CLAW_MOTOR_STIFFNESS;
          this.motorDamping = CLAW_MOTOR_DAMPING;
          this.setPhase('GRABBING');
          break;
        }

        // castShape pre-slowdown within 1.5 cm of surface (12.2 -> 5.2 cm/s)
        const distToSurface = this.clawRig.predictLoweringDistance(2.0);
        const lowerSpeed = distToSurface <= 1.5 ? 5.2 : 12.2;
        const maxAllowedStep = Math.max(
          0,
          Math.min(
            hubPos.y - minSafeHubY,
            lowestTipY - (floorY + SAFETY_FLOOR_MARGIN)
          )
        );
        this.cableDrop = Math.min(
          14.2,
          this.cableDrop + Math.min(lowerSpeed * dt, maxAllowedStep)
        );
        break;
      }

      case 'GRABBING': {
        this.clawRig.setOuterLimit(PRONG_MAX_LIMIT_ANGLE);
        this.clawRig.setTipFriction(preset.tipFriction);
        this.motorTargetAngle = PRONG_CLOSE_TARGET_ANGLE;
        this.motorHoldRatio = 1.0;
        this.motorStiffness = CLAW_MOTOR_STIFFNESS;
        this.motorDamping = CLAW_MOTOR_DAMPING;

        // Gentle optional settle (<= 0.3 cm) if claw isn't bottomed out on hub or floor
        const hubPosNow = this.clawRig.hubBody.translation();
        const floorY = getFloorSurfaceY(this.clawZ);
        const minSafeHubY =
          floorY + SAFETY_FLOOR_MARGIN + PRONG_MAX_CLOSED_TIP_REACH;
        if (
          !this.lastStepContacts.hubTouchingAny &&
          this.lastStepContacts.upwardSupportForce < CLAW_EQUIV_WEIGHT * 0.2 &&
          this.cableDrop - this.grabStartCableDrop < 0.28 &&
          hubPosNow.y > minSafeHubY + 0.15
        ) {
          this.cableDrop = Math.min(
            this.grabStartCableDrop + 0.28,
            this.cableDrop + 1.8 * dt
          );
        }

        const maxProngOmega = Math.max(
          Math.abs(this.prongAngularVelocities[0]),
          Math.abs(this.prongAngularVelocities[1]),
          Math.abs(this.prongAngularVelocities[2])
        );
        if (this.phaseTimer >= 0.48 && maxProngOmega < 0.2) {
          this.grabStillSteps++;
        } else {
          this.grabStillSteps = 0;
        }

        if (this.grabStillSteps >= 6 || this.phaseTimer >= 0.85) {
          if (this.grabQuality === 'none') {
            this.grabQuality =
              this.gripMargin >= 1.25
                ? 'solid'
                : this.gripMargin >= 0.9
                  ? 'unstable'
                  : 'miss';
          }
          this.liftedTrackedIds.clear();
          this.slipLostTimers.clear();
          for (const id of this.heldInstanceIds) {
            this.liftedTrackedIds.add(id);
          }
          for (const id of this.lastStepContacts.contactingPlushIds) {
            this.liftedTrackedIds.add(id);
          }
          this.liftStartCableDrop = Math.max(0.5, this.cableDrop);
          this.topIdleSettleTimer = 0;
          this.setPhase('LIFTING');
        }
        break;
      }

      case 'LIFTING': {
        // 0.25 s smooth ramp to 11 cm/s (start & top-stop inertia induce genuine sway & test grip!)
        const ramp = Math.min(1, this.phaseTimer / 0.25);
        const liftSpeed = 11.0 * ramp;
        this.cableDrop = Math.max(0, this.cableDrop - liftSpeed * dt);

        // Real UFO catcher solenoid + return spring: as holdRatio eases from 1.0 -> liftHoldRatio,
        // equilibrium angle shifts gently outward against the passive opening spring
        const liftProgress = Math.max(
          0,
          Math.min(1, 1 - this.cableDrop / Math.max(0.5, this.liftStartCableDrop))
        );
        this.motorHoldRatio =
          1.0 + (preset.liftHoldRatio - 1.0) * liftProgress;
        // Keep target closed so small plushies (Nebula Unicorn, Honey Bear) are never dropped through an open hole;
        // grip release comes purely from torque-limited solenoid yielding under weight/eccentricity!
        this.motorTargetAngle =
          PRONG_CLOSE_TARGET_ANGLE + (1.0 - this.motorHoldRatio) * 0.05;
        this.motorStiffness =
          3200.0 * (0.45 + 0.55 * this.motorHoldRatio);
        this.motorDamping = 440.0;

        if (this.cableDrop <= 0.02) {
          this.cableDrop = 0;
          const carryingAnything =
            this.heldInstanceIds.length > 0 ||
            this.lastStepContacts.contactingPlushIds.size > 0;
          if (carryingAnything) {
            this.returnVx = 0;
            this.returnVz = 0;
            this.returnHoldTimer = 0;
            this.setPhase('RETURNING');
          } else {
            this.motorTargetAngle = PRONG_IDLE_ANGLE;
            this.motorHoldRatio = 0.7;
            this.topIdleSettleTimer += dt;
            if (this.topIdleSettleTimer >= 0.16) {
              this.setPhase('IDLE');
            }
          }
        }
        break;
      }

      case 'RETURNING': {
        // Classic arcade "top-relax": solenoid drops from liftHoldRatio -> topHoldRatio
        // allowing the passive return spring to ease grip equilibrium slightly outward
        const topBlend = Math.min(1, this.phaseTimer / 0.1);
        this.motorHoldRatio =
          preset.liftHoldRatio +
          (preset.topHoldRatio - preset.liftHoldRatio) * topBlend;
        this.motorTargetAngle =
          PRONG_CLOSE_TARGET_ANGLE + (1.0 - this.motorHoldRatio) * 0.05;
        this.motorStiffness =
          3000.0 * (0.38 + 0.62 * this.motorHoldRatio);
        this.motorDamping = 420.0;

        const dx = CHUTE_DROP_X - this.clawX;
        const dz = CHUTE_CENTER_Z - this.clawZ;
        const dist = Math.hypot(dx, dz);

        const maxReturnSpeed = 14.8;
        const maxReturnAccel = 34.0;
        const speedNow = Math.hypot(this.returnVx, this.returnVz);

        if (dist <= 0.14 && speedNow <= 1.2) {
          this.clawX = CHUTE_DROP_X;
          this.clawZ = CHUTE_CENTER_Z;
          this.returnVx = 0;
          this.returnVz = 0;
          this.returnHoldTimer += dt;
          if (this.returnHoldTimer >= 0.22) {
            this.gripAssist.clearAll();
            this.clawRig.setTipFriction(0.06, true);
            this.motorTargetAngle = PRONG_OPEN_ANGLE;
            this.motorHoldRatio = 0.75;
            this.motorStiffness = 1400.0;
            this.motorDamping = 260.0;
            this.scoringWaitTimer = 0;
            this.setPhase('RELEASING');
          }
        } else {
          // Acceleration-limited arrival velocity profile
          const stoppingSpeed = Math.sqrt(2 * maxReturnAccel * Math.max(0, dist));
          const targetSpeed = Math.min(maxReturnSpeed, stoppingSpeed);
          const dirX = dist > 1e-4 ? dx / dist : 0;
          const dirZ = dist > 1e-4 ? dz / dist : 0;
          const desVx = dirX * targetSpeed;
          const desVz = dirZ * targetSpeed;
          const dvx = desVx - this.returnVx;
          const dvz = desVz - this.returnVz;
          const dvMag = Math.hypot(dvx, dvz);
          const maxDv = maxReturnAccel * dt;
          if (dvMag > maxDv && dvMag > 1e-5) {
            this.returnVx += (dvx / dvMag) * maxDv;
            this.returnVz += (dvz / dvMag) * maxDv;
          } else {
            this.returnVx = desVx;
            this.returnVz = desVz;
          }
          this.clawX += this.returnVx * dt;
          this.clawZ += this.returnVz * dt;
          this.returnHoldTimer = 0;
        }
        break;
      }

      case 'RELEASING': {
        this.clawRig.setOuterLimit(PRONG_MAX_LIMIT_ANGLE);
        this.clawRig.setTipFriction(0.06, true);
        this.motorTargetAngle = PRONG_OPEN_ANGLE;
        this.motorHoldRatio = 0.75;
        this.motorStiffness = 1400.0;
        this.motorDamping = 260.0;
        this.scoringWaitTimer += dt;
        if (this.scoringWaitTimer >= 1.45) {
          this.motorTargetAngle = PRONG_IDLE_ANGLE;
          this.motorHoldRatio = 0.7;
          this.setPhase('IDLE');
        }
        break;
      }

      case 'SCORING': {
        this.motorTargetAngle = PRONG_IDLE_ANGLE;
        this.motorHoldRatio = 0.7;
        if (this.phaseTimer >= 0.95) {
          this.setPhase('IDLE');
        }
        break;
      }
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
      const belowLip = com.y < CABINET_FLOOR_Y + CHUTE_CAPTURE_Y_OFFSET;
      const touchesShaftSensor =
        insideXZ &&
        belowLip &&
        rec.colliders.some((c) =>
          this.world.intersectionPair(c, this.cabinet.shaftSensor)
        );
      const inSensor = touchesShaftSensor;

      if (inSensor) {
        rec.captured = true;
        rec.capturedAtSec = this.simTimeSec;
        this.liftedTrackedIds.delete(rec.instanceId);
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

  /**
   * Computes exact world position & orientation of the mechanical cylindrical hub matching
   * FluffylandCabinet.ts's pendulum transform hierarchy to sub-millimeter precision.
   */
  private computeHubWorldPose(): {
    pos: { x: number; y: number; z: number };
    quat: { x: number; y: number; z: number; w: number };
  } {
    const armTotal = HUB_REST_OFFSET + this.cableDrop;
    tmpHubEuler.set(this.swayX, 0, this.swayZ, 'XYZ');
    tmpHubQuat.setFromEuler(tmpHubEuler);
    tmpHubOffset.set(0, -armTotal, 0).applyQuaternion(tmpHubQuat);
    return {
      pos: {
        x: this.clawX + tmpHubOffset.x,
        y: WINCH_ANCHOR_Y + tmpHubOffset.y,
        z: this.clawZ + tmpHubOffset.z,
      },
      quat: {
        x: tmpHubQuat.x,
        y: tmpHubQuat.y,
        z: tmpHubQuat.z,
        w: tmpHubQuat.w,
      },
    };
  }

  public getSnapshot(): ClawSimulationSnapshot {
    const hubPos = this.clawRig.hubBody.translation();
    const lowestTipY = this.clawRig.getLowestProngTipY();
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

    const heldSet = new Set(this.heldInstanceIds);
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
      const extForSnap = computeRotatedAabbExtents(rec.speciesId, {
        x: q.x,
        y: q.y,
        z: q.z,
        w: q.w,
      });
      const lowestHeightAboveFloorCm = p.y + extForSnap.minY - surfY;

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
        disabledInShaft: rec.disabledInShaft,
        visible: !rec.disabledInShaft,
        held: heldSet.has(rec.instanceId),
        sleeping,
        liftHeight,
        lowestHeightAboveFloorCm,
        surfaceY: surfY,
      });
    }

    const primaryHeldRec = this.primaryHeldInstanceId
      ? this.recordByInstanceId.get(this.primaryHeldInstanceId) ?? null
      : null;
    const heldSpecies = primaryHeldRec ? primaryHeldRec.speciesId : null;
    const avgProng =
      (this.prongAngles[0] + this.prongAngles[1] + this.prongAngles[2]) / 3;
    const floorY = getFloorSurfaceY(this.clawZ);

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
      floorClearanceCm: lowestTipY - floorY,
      minFloorClearanceObservedCm: this.minFloorClearanceObservedCm,
      prongAngle: avgProng,
      prongAngles: [
        this.prongAngles[0],
        this.prongAngles[1],
        this.prongAngles[2],
      ],
      swayX: this.swayX,
      swayZ: this.swayZ,
      heldPlushId: heldSpecies,
      heldSpeciesId: heldSpecies,
      heldInstanceIds: [...this.heldInstanceIds],
      lastGrabQuality: this.grabQuality,
      gripMargin: this.gripMargin,
      gripPreset: this.gripPreset,
      activeAnchorCount: this.activeAnchorCount,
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
