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
  heldPlushId: PokemonSpeciesId | null;
  heldSpeciesId: PokemonSpeciesId | null;
  heldInstanceIds: string[];
  lastGrabQuality: 'none' | 'solid' | 'unstable' | 'miss';
  gripMargin: number;
  gripPreset: GripPresetId;
  activeAnchorCount: number;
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

const tmpHubEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const tmpHubQuat = new THREE.Quaternion();
const tmpHubOffset = new THREE.Vector3();

/**
 * Rapier3D 120Hz True Physical Claw Machine Simulation (Phase 2).
 *
 * - KinematicPositionBased Pokeball hub + 3 dynamic revolute-jointed torque-limited curved prongs
 * - Breakable tangential static-friction GripAssist (strictly impulse-based, zero velocity overrides)
 * - Contact-force lowering stop, ramp lifting, arcade top-relax returning, and real pendulum sway coupling
 * - 60 multi-instance compound-collider plushie pile with deterministic seed settling & live pouring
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
  private pourMewVerified = false;
  private pourMewSecondCheck = false;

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

    this.generateSettledForSeed(seed);
    // Warm up query pipeline & sync initial prong angles
    this.world.step(this.eventQueue);
    this.drainContactEventsForAudio();
    this.prongAngles = this.clawRig.readProngAngles();
  }

  private generateSettledForSeed(seed: number): void {
    this.clearPourState();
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
      seed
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
    this.pourMewVerified = false;
    this.pourMewSecondCheck = false;
    if (this.ready && this.clawRig) {
      this.clawRig.setPlushCollisionEnabled(true);
    }
  }

  /**
   * Starts a live animated physical pour from ceiling height (used on interactive R reset).
   */
  private beginAnimatedPour(seed: number): void {
    this.clearPourState();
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
      (s) => s.speciesId === 'snorlax' || s.speciesId === 'gengar'
    );
    const common = allSpecs.filter(
      (s) =>
        s.speciesId !== 'snorlax' &&
        s.speciesId !== 'gengar' &&
        s.speciesId !== 'mew'
    );
    const mew = allSpecs.find((s) => s.speciesId === 'mew');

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

    // Wave 1 (t=0..0.42s): 28 well-spaced base-layer plushies covering the floor evenly (avoiding chute!)
    const baseCols = [-10.4, -5.2, 0.0, 5.2, 10.4];
    const baseRows = [-34.6, -28.6, -22.6, -16.6, -10.6, -4.6];
    const baseSlots: Array<{ x: number; z: number }> = [];
    for (const z of baseRows) {
      for (const x of baseCols) {
        if (isInsideChuteOpeningXZ(x, z, 3.6)) continue;
        if (x > 9.0 && z > -5.5) continue;
        baseSlots.push({ x, z });
      }
    }
    shuffle(baseSlots);
    const frontSlots = baseSlots.filter((s) => s.z >= -20);
    const otherSlots = baseSlots.filter((s) => s.z < -20);

    const tier1Specs = [...heavy, ...common.slice(0, Math.min(24, baseSlots.length - heavy.length))];
    const tier2Specs = common.slice(tier1Specs.length - heavy.length);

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

    // Wave 2-5 (t=0.44..1.16s): Dynamic valley-guided upper mound pouring
    tier2Specs.forEach((spec, idx) => {
      queue.push({
        releaseTimeSec: 0.44 + Math.floor(idx / 6) * 0.15 + rng() * 0.04,
        spec,
        targetX: Number.NaN,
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
    this.pourMewSecondCheck = false;
  }

  private pickLivePourValley(
    seedIdx: number,
    isMew: boolean,
    excludeBody?: RAPIER.RigidBody
  ): { x: number; z: number } {
    if (isMew) {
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
        for (let gz = -29.0; gz <= -22.6; gz += 1.2) {
          const hit = raycastSurfaceAt(this.world, gx, gz, true, excludeBody);
          const absH = hit.y - CABINET_FLOOR_Y;
          let clearEyes = 0;
          for (const headOffsetY of [1.1, 1.85]) {
            const targetY = hit.y + headOffsetY;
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
          const capPen = absH > 6.2 ? (absH - 6.2) * 5.0 : 0;
          const sc =
            clearEyes * 12.0 +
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

    const xs = [-10.5, -6.8, -3.0, 0.8, 4.6, 8.4, 10.6];
    const zs = [-34.0, -29.2, -24.2, -19.2, -14.2, -9.2, -4.4];
    let bestX = 2.0;
    let bestZ = -18.0;
    let bestScore = Infinity;

    const mewRecForValley = this.records.find((r) => r.speciesId === 'mew');
    const mewPosForValley = mewRecForValley
      ? mewRecForValley.body.worldCom()
      : null;

    for (const gx of xs) {
      for (const gz of zs) {
        if (isInsideChuteOpeningXZ(gx, gz, 4.2)) continue;
        if (gx > 9.0 && gz > -5.5) continue;
        // Avoid dropping relocated non-Mew plushies directly on top of Mew
        if (
          mewPosForValley &&
          Math.hypot(gx - mewPosForValley.x, gz - mewPosForValley.z) < 4.5
        ) {
          continue;
        }
        const hit = raycastSurfaceAt(this.world, gx, gz, true, excludeBody);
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

    // Safeguard at t=1.92s: trim any rare live-pour spire (> 10.2cm top above floor) or chute intrusion
    // into a lower valley, then verify Mew is visibly perched on the rear-center crest
    if (!this.pourMewVerified && this.pourElapsedSec >= 1.92) {
      this.pourMewVerified = true;

      const tallSpires = this.records
        .filter((r) => r.speciesId !== 'mew')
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
        const topHit = raycastSurfaceAt(
          this.world,
          valley.x,
          valley.z,
          true,
          rec.body
        );
        const dropY = Math.min(-0.6 - ext.maxY, topHit.y + 0.35 - ext.minY);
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
          mewVis.occlusionRatio > 0.45
        ) {
          const spot = this.pickLivePourValley(
            this.currentSeed + 97,
            true,
            mewRec.body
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
          const ext = computeRotatedAabbExtents('mew', qObj);
          const topHit = raycastSurfaceAt(
            this.world,
            spot.x,
            spot.z,
            true,
            mewRec.body
          );
          const dropY = Math.min(-0.1 - ext.maxY, topHit.y + 0.25 - ext.minY);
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
          mewRec.body.setLinearDamping(4.2);
          mewRec.body.setAngularDamping(9.5);
          mewRec.body.wakeUp();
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

    // Second pass at t=2.36s after damping settles the mound: trim any residual spire > 10.7 cm
    // and ensure Mew sits cleanly visible below the 11.4 cm height ceiling before spawn lid lifts
    if (!this.pourMewSecondCheck && this.pourElapsedSec >= 2.36) {
      this.pourMewSecondCheck = true;
      const residualSpires = this.records
        .filter((r) => r.speciesId !== 'mew')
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
        .filter((item) => item.inChuteExcl || item.topH > 10.7)
        .sort(
          (a, b) =>
            Number(b.inChuteExcl) - Number(a.inChuteExcl) || b.topH - a.topH
        )
        .slice(0, 4);
      for (let i = 0; i < residualSpires.length; i++) {
        const rec = residualSpires[i].rec;
        const valley = this.pickLivePourValley(
          this.currentSeed + 419 + i * 29,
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
        const dropY = Math.min(-0.6 - ext.maxY, topHit.y + 0.25 - ext.minY);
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

      const mewRec = this.records.find((r) => r.speciesId === 'mew');
      if (mewRec) {
        const mewPos = mewRec.body.translation();
        const mewQ = mewRec.body.rotation();
        const mewExt = computeRotatedAabbExtents('mew', {
          x: mewQ.x,
          y: mewQ.y,
          z: mewQ.z,
          w: mewQ.w,
        });
        const mewTopH = mewPos.y + mewExt.maxY - CABINET_FLOOR_Y;
        const mewVis = measureMewVisibility(
          this.world,
          this.records,
          this.colliderToPlush
        );
        if (
          !mewVis.found ||
          mewVis.posZ > -22.2 ||
          mewVis.unblockedRays < 6 ||
          mewVis.occlusionRatio > 0.45 ||
          mewTopH > 11.1
        ) {
          const spot = this.pickLivePourValley(
            this.currentSeed + 313,
            true,
            mewRec.body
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
          const ext = computeRotatedAabbExtents('mew', qObj);
          const topHit = raycastSurfaceAt(
            this.world,
            spot.x,
            spot.z,
            true,
            mewRec.body
          );
          const dropY = Math.min(-0.15 - ext.maxY, topHit.y + 0.25 - ext.minY);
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
          mewRec.body.setLinearDamping(5.0);
          mewRec.body.setAngularDamping(10.0);
          mewRec.body.wakeUp();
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

  /**
   * Initiates a fully physical drop: opens prongs via revolute motors, lowers hub with
   * castShape pre-slowdown, and stops purely on real contact support force or floor safety margin.
   */
  public triggerDrop(): boolean {
    if (!this.ready || this.phase !== 'IDLE' || this.pouringActive) return false;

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
    this.world.step(this.eventQueue);
    this.drainContactEventsForAudio();
    this.prongAngles = this.clawRig.readProngAngles();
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

  /**
   * Re-drops captured plushies from high altitude into the pit (avoiding chute) for long play/race.
   */
  public restockCapturedPlushies(seed: number): number {
    if (!this.ready) return 0;
    const rng = createSeededRng(seed);
    let restocked = 0;
    for (const rec of this.records) {
      if (!rec.captured || this.heldInstanceIds.includes(rec.instanceId)) continue;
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

    // 1) Update live animated pouring if active
    if (this.pouringActive) {
      this.stepLivePour(dt);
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
    this.eventQueue.drainContactForceEvents((ev) => {
      if (!cb) return;
      const h1 = ev.collider1();
      const h2 = ev.collider2();
      if (this.clawRig.isClawCollider(h1) || this.clawRig.isClawCollider(h2)) {
        return;
      }
      const p1 = this.colliderToPlush.get(h1);
      const p2 = this.colliderToPlush.get(h2);
      if (!p1 && !p2) return;
      const impulseMag = ev.totalForceMagnitude() * FIXED_DT;
      if (impulseMag < 1.2) return;
      if (p1 && p2) {
        cb('plush-plush', impulseMag);
      } else {
        cb('plush-cabinet', impulseMag);
      }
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
        // Smooth chrome outer slide during descent + real arcade descent collar stop (0.48 rad):
        // prongs glide softly inward into crevices around the target waist without ever over-splaying
        // to 0.70 rad behind neighboring plushies.
        this.clawRig.setTipFriction(0.08, true);
        this.clawRig.setOuterLimit(0.55);
        const opening = this.phaseTimer < 0.22;
        this.motorTargetAngle = opening ? 0.42 : 0.4;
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
        const hasOverloadCrushStop =
          this.lastStepContacts.upwardPlushForce > CLAW_EQUIV_WEIGHT * 18.0;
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

        // castShape pre-slowdown within 1.5 cm of surface (12.2 -> 6.0 cm/s)
        const distToSurface = this.clawRig.predictLoweringDistance(2.0);
        const lowerSpeed = distToSurface <= 1.5 ? 6.0 : 12.2;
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
        // Keep target closed so small plushies (Mew, Pikachu) are never dropped through an open hole;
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
            this.motorTargetAngle = PRONG_OPEN_ANGLE;
            this.motorHoldRatio = 1.1;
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
        this.motorTargetAngle = PRONG_OPEN_ANGLE;
        this.motorHoldRatio = 1.1;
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
      const inSensor =
        insideXZ && com.y < CABINET_FLOOR_Y + CHUTE_CAPTURE_Y_OFFSET;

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
   * Computes exact world position & orientation of the Pokeball hub matching
   * PokemonThemeCabinet.ts's pendulum transform hierarchy to sub-millimeter precision.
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
        held: heldSet.has(rec.instanceId),
        sleeping,
        liftHeight,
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
