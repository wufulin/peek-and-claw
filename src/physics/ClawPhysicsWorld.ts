import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';

export type ClawPhase =
  | 'IDLE'
  | 'LOWERING'
  | 'GRABBING'
  | 'LIFTING'
  | 'RETURNING'
  | 'RELEASING'
  | 'SCORING';

export interface PlushPhysicsSpec {
  id: string;
  nameCn: string;
  initialPos: [number, number, number];
  initialRotY: number;
  scale: number;
  /** Effective horizontal grasp radius (cm) */
  bodyRadius: number;
  /** Height from plush bottom (origin y=0) to center of mass / grasp waist */
  waistHeight: number;
  /** Height from plush bottom to top of head crown (excludes tall ears) */
  crownHeight: number;
  /** Total plush height including ears/flames (cm) */
  totalHeight: number;
  /** Mass multiplier (higher = needs tighter alignment to hold) */
  mass: number;
  /** Prong closing angle (rad) that rests tangentially on this plush's outer contour */
  hugProngAngle: number;
  /** Whether this plush levitates gently until first interacted with (Mew) */
  isFloating?: boolean;
}

export interface PlushBodyState {
  id: string;
  nameCn: string;
  pos: { x: number; y: number; z: number };
  quat: { x: number; y: number; z: number; w: number };
  speed: number;
  captured: boolean;
  held: boolean;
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
  floorClearanceCm: number;
  minFloorClearanceObservedCm: number;
  /** Per-prong articulation angles (rad) for [-30°, +90°, +210°] prongs */
  prongAngle: number;
  prongAngles: [number, number, number];
  swayX: number;
  swayZ: number;
  heldPlushId: string | null;
  lastGrabQuality: 'none' | 'solid' | 'unstable' | 'miss';
  capturedIds: string[];
  totalCaptureCount: number;
  dropAttemptCount: number;
  lastCapturedId: string | null;
  lastCapturedNameCn: string | null;
  escapedPlushCount: number;
  plushStates: PlushBodyState[];
}

export interface ClawPhysicsCallbacks {
  onPhaseChange?: (phase: ClawPhase, capturedCount: number) => void;
  onCapture?: (id: string, nameCn: string, totalCaptured: number) => void;
  onSlip?: (id: string, nameCn: string) => void;
}

// Cabinet geometry constants matching PokemonThemeCabinet.ts down to 0.01 cm
export const CABINET_FLOOR_Y = -11.0;
export const CABINET_PODIUM_Y = -9.0;
export const CABINET_PODIUM_FRONT_Z = -24.4;
export const CABINET_HALF_W = 13.5;
export const CABINET_DEPTH = 38.0;

// Chute drop opening (front-left)
export const CHUTE_CENTER_X = -10.05;
export const CHUTE_DROP_X = -10.4; // Slight left bias so wide plush tails (Pikachu) clear right acrylic wall
export const CHUTE_CENTER_Z = -4.25;
export const CHUTE_HALF_W = 3.0; // x in [-13.05, -7.05]
export const CHUTE_HALF_D = 3.3; // z in [-7.55, -0.95]
export const CHUTE_WALL_HEIGHT = 2.65;
export const CHUTE_SHAFT_DEPTH = 8.2;

// Mew pedestal & Rowlet riser
const MEW_PED_X = 0.0;
const MEW_PED_Z = -29.5;
const MEW_PED_RADIUS = 3.35;
const MEW_PED_TOP_Y = -7.52;

const ROWLET_RISER_X = -9.2;
const ROWLET_RISER_Z = -18.4;
const ROWLET_RISER_RADIUS = 2.2;
const ROWLET_RISER_TOP_Y = -9.05;

// Claw vertical geometry constants matching roomier 3.95cm curved prongs
const WINCH_ANCHOR_Y = 8.75;
const HUB_REST_OFFSET = 3.35; // hubWorldY at rest = 5.40
const PRONG_HINGE_DROP = 0.76;
const PRONG_ARM_LEN = 3.95;
const PRONG_TIP_PAD = 0.18;
const PRONG_MAX_REACH_BELOW_HUB =
  PRONG_HINGE_DROP + PRONG_ARM_LEN + PRONG_TIP_PAD; // 4.89 cm
const SAFETY_FLOOR_MARGIN = 0.42;

const PRONG_OPEN_ANGLE = 0.62; // Dramatic wide flare (~35.5° -> ~6.44cm tip spread!)
const PRONG_IDLE_ANGLE = 0.12;
const PRONG_EMPTY_CLOSE_ANGLE = -0.1; // Cleanly leaves ~0.9cm gap between empty pads
const PRONG_AZIMUTHS: [number, number, number] = [
  -Math.PI / 6, // Front-right (-30°)
  Math.PI / 2, // Back (+90° -> -Z)
  (7 * Math.PI) / 6, // Front-left (+210°)
];

const FIXED_DT = 1 / 60;
const GRAVITY_Y = -260.0;

let rapierInitPromise: Promise<void> | null = null;
async function ensureRapierReady(): Promise<void> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init();
  }
  await rapierInitPromise;
}

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface InternalPlushBody {
  spec: PlushPhysicsSpec;
  body: RAPIER.RigidBody;
  captured: boolean;
  levitating: boolean;
}

/**
 * Rapier3D WASM physics world + 8-state arcade claw machine (Video QA Round 2).
 */
export class ClawPhysicsWorld {
  private world!: RAPIER.World;
  private readonly specs: PlushPhysicsSpec[];
  private readonly callbacks: ClawPhysicsCallbacks;
  private readonly plushMap = new Map<string, InternalPlushBody>();

  private ready = false;
  private accumulator = 0;

  // Claw kinematics & 8-state machine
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

  // Active grab / carry state
  private heldPlushId: string | null = null;
  private heldOffset = new THREE.Vector3(0, -4.5, 0);
  private grabQuality: 'none' | 'solid' | 'unstable' | 'miss' = 'none';
  private slipHeightDropTrigger: number | null = null;
  private unstableLiftTime = 0;

  // Telemetry & scoring
  private capturedIds: string[] = [];
  private totalCaptureCount = 0;
  private dropAttemptCount = 0;
  private lastCapturedId: string | null = null;
  private lastCapturedNameCn: string | null = null;
  private minFloorClearanceObservedCm = 99;
  private scoringWaitTimer = 0;

  private readonly bounds = {
    minX: -10.2,
    maxX: 10.2,
    minZ: -31.0,
    maxZ: -4.25,
  };

  constructor(specs: PlushPhysicsSpec[], callbacks: ClawPhysicsCallbacks = {}) {
    this.specs = specs;
    this.callbacks = callbacks;
  }

  async init(): Promise<void> {
    if (this.ready) return;
    await ensureRapierReady();
    this.buildWorld();
    this.ready = true;
  }

  isReady(): boolean {
    return this.ready;
  }

  private buildWorld(): void {
    this.world = new RAPIER.World({ x: 0, y: GRAVITY_Y, z: 0 });
    this.buildStaticCabinetColliders();
    this.spawnAllPlushBodies();
  }

  private addStaticBox(
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
    friction = 0.85,
    restitution = 0.06
  ): void {
    const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
      .setTranslation(cx, cy, cz)
      .setFriction(friction)
      .setRestitution(restitution);
    this.world.createCollider(desc);
  }

  private addStaticCylinder(
    cx: number,
    cy: number,
    cz: number,
    halfHeight: number,
    radius: number,
    friction = 0.85
  ): void {
    const desc = RAPIER.ColliderDesc.cylinder(halfHeight, radius)
      .setTranslation(cx, cy, cz)
      .setFriction(friction)
      .setRestitution(0.05);
    this.world.createCollider(desc);
  }

  private buildStaticCabinetColliders(): void {
    const floorThickness = 0.8;
    const floorCenterY = CABINET_FLOOR_Y - floorThickness * 0.5;

    // 1) Main floor slabs leaving a real open shaft at the front-left Prize Chute
    const rightMinX = CHUTE_CENTER_X + CHUTE_HALF_W; // -7.05
    const rightMaxX = CABINET_HALF_W; // +13.5
    this.addStaticBox(
      (rightMinX + rightMaxX) * 0.5,
      floorCenterY,
      -CABINET_DEPTH * 0.5,
      (rightMaxX - rightMinX) * 0.5,
      floorThickness * 0.5,
      CABINET_DEPTH * 0.5
    );

    const chuteBackZ = CHUTE_CENTER_Z - CHUTE_HALF_D; // -7.55
    this.addStaticBox(
      (-CABINET_HALF_W + rightMinX) * 0.5,
      floorCenterY,
      (-CABINET_DEPTH + chuteBackZ) * 0.5,
      (rightMinX - -CABINET_HALF_W) * 0.5,
      floorThickness * 0.5,
      (chuteBackZ - -CABINET_DEPTH) * 0.5
    );

    const chuteFrontZ = CHUTE_CENTER_Z + CHUTE_HALF_D; // -0.95
    this.addStaticBox(
      (-CABINET_HALF_W + rightMinX) * 0.5,
      floorCenterY,
      (chuteFrontZ + 0) * 0.5,
      (rightMinX - -CABINET_HALF_W) * 0.5,
      floorThickness * 0.5,
      Math.abs(chuteFrontZ) * 0.5
    );

    // 2) Deep recessed chute drop shaft (8.2 cm deep) so captured plushies fall cleanly out of sight
    const shaftMidY = CABINET_FLOOR_Y - CHUTE_SHAFT_DEPTH * 0.5;
    // Right shaft wall
    this.addStaticBox(
      rightMinX + 0.2,
      shaftMidY,
      CHUTE_CENTER_Z,
      0.2,
      CHUTE_SHAFT_DEPTH * 0.5,
      CHUTE_HALF_D + 0.2,
      0.2
    );
    // Back shaft wall
    this.addStaticBox(
      CHUTE_CENTER_X,
      shaftMidY,
      chuteBackZ - 0.2,
      CHUTE_HALF_W + 0.2,
      CHUTE_SHAFT_DEPTH * 0.5,
      0.2,
      0.2
    );
    // Front shaft wall
    this.addStaticBox(
      CHUTE_CENTER_X,
      shaftMidY,
      chuteFrontZ + 0.2,
      CHUTE_HALF_W + 0.2,
      CHUTE_SHAFT_DEPTH * 0.5,
      0.2,
      0.2
    );
    // Catch bottom inside chute shaft
    this.addStaticBox(
      CHUTE_CENTER_X,
      CABINET_FLOOR_Y - CHUTE_SHAFT_DEPTH,
      CHUTE_CENTER_Z,
      CHUTE_HALF_W + 0.4,
      0.4,
      CHUTE_HALF_D + 0.4,
      0.7
    );

    // 3) Acrylic chute guard walls (right, back, and front) matching visual acrylic box
    this.addStaticBox(
      rightMinX,
      CABINET_FLOOR_Y + CHUTE_WALL_HEIGHT * 0.5,
      CHUTE_CENTER_Z,
      0.14,
      CHUTE_WALL_HEIGHT * 0.5,
      CHUTE_HALF_D,
      0.25
    );
    this.addStaticBox(
      CHUTE_CENTER_X,
      CABINET_FLOOR_Y + CHUTE_WALL_HEIGHT * 0.5,
      chuteBackZ,
      CHUTE_HALF_W,
      CHUTE_WALL_HEIGHT * 0.5,
      0.14,
      0.25
    );
    this.addStaticBox(
      CHUTE_CENTER_X,
      CABINET_FLOOR_Y + CHUTE_WALL_HEIGHT * 0.5,
      chuteFrontZ,
      CHUTE_HALF_W,
      CHUTE_WALL_HEIGHT * 0.5,
      0.14,
      0.25
    );

    // 4) Rear Display Podium (y in [-11, -9], z in [-38, -24.4])
    const podiumH = CABINET_PODIUM_Y - CABINET_FLOOR_Y;
    const podiumD = CABINET_DEPTH + CABINET_PODIUM_FRONT_Z;
    this.addStaticBox(
      0,
      CABINET_FLOOR_Y + podiumH * 0.5,
      -CABINET_DEPTH + podiumD * 0.5,
      CABINET_HALF_W - 0.25,
      podiumH * 0.5,
      podiumD * 0.5
    );

    // 5) Mew's two-step Legends Pedestal
    const pedH = MEW_PED_TOP_Y - CABINET_PODIUM_Y;
    this.addStaticCylinder(
      MEW_PED_X,
      CABINET_PODIUM_Y + pedH * 0.5,
      MEW_PED_Z,
      pedH * 0.5,
      3.15
    );

    // 6) Rowlet's acrylic display riser
    const riserH = ROWLET_RISER_TOP_Y - CABINET_FLOOR_Y;
    this.addStaticCylinder(
      ROWLET_RISER_X,
      CABINET_FLOOR_Y + riserH * 0.5,
      ROWLET_RISER_Z,
      riserH * 0.5,
      2.12
    );

    // 7) Cabinet interior glass/back containment walls + ceiling
    const wallThick = 0.6;
    const wallHalfH = 15.0;
    this.addStaticBox(
      -CABINET_HALF_W - wallThick * 0.5,
      -3.0,
      -CABINET_DEPTH * 0.5,
      wallThick * 0.5,
      wallHalfH,
      CABINET_DEPTH * 0.5 + 1.0,
      0.35
    );
    this.addStaticBox(
      CABINET_HALF_W + wallThick * 0.5,
      -3.0,
      -CABINET_DEPTH * 0.5,
      wallThick * 0.5,
      wallHalfH,
      CABINET_DEPTH * 0.5 + 1.0,
      0.35
    );
    this.addStaticBox(
      0,
      -3.0,
      -CABINET_DEPTH - wallThick * 0.5,
      CABINET_HALF_W + 1.0,
      wallHalfH,
      wallThick * 0.5,
      0.35
    );
    this.addStaticBox(
      0,
      -3.0,
      -0.35 + wallThick * 0.5,
      CABINET_HALF_W + 1.0,
      wallHalfH,
      wallThick * 0.5,
      0.35
    );
    this.addStaticBox(
      0,
      11.5,
      -CABINET_DEPTH * 0.5,
      CABINET_HALF_W + 1.0,
      0.5,
      CABINET_DEPTH * 0.5 + 1.0,
      0.35
    );
  }

  private spawnAllPlushBodies(): void {
    this.plushMap.clear();
    for (const spec of this.specs) {
      const body = this.createPlushBody(spec);
      this.plushMap.set(spec.id, {
        spec,
        body,
        captured: false,
        levitating: Boolean(spec.isFloating),
      });
    }
  }

  private createPlushBody(spec: PlushPhysicsSpec): RAPIER.RigidBody {
    const rbDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spec.initialPos[0], spec.initialPos[1], spec.initialPos[2])
      .setLinearDamping(1.4)
      .setAngularDamping(2.6)
      .setCcdEnabled(true);

    if (spec.isFloating) {
      rbDesc.setGravityScale(0.0);
    }

    const body = this.world.createRigidBody(rbDesc);

    const q = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      spec.initialRotY
    );
    body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);

    const baseHalfH = 0.65 * spec.scale;
    const baseR = Math.max(0.75, spec.bodyRadius * 0.78);
    this.world.createCollider(
      RAPIER.ColliderDesc.cylinder(baseHalfH, baseR)
        .setTranslation(0, baseHalfH, 0)
        .setFriction(0.9)
        .setRestitution(0.06)
        .setDensity(spec.mass * 0.45),
      body
    );

    const torsoR = spec.bodyRadius * 0.88;
    this.world.createCollider(
      RAPIER.ColliderDesc.ball(torsoR)
        .setTranslation(0, spec.waistHeight, 0)
        .setFriction(0.85)
        .setRestitution(0.07)
        .setDensity(spec.mass * 0.35),
      body
    );

    const headR = spec.bodyRadius * 0.72;
    const headY = Math.max(
      spec.waistHeight + torsoR * 0.72,
      spec.crownHeight - headR
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.ball(headR)
        .setTranslation(0, headY, 0.08 * spec.scale)
        .setFriction(0.75)
        .setRestitution(0.06)
        .setDensity(spec.mass * 0.22),
      body
    );

    return body;
  }

  public getSurfaceHeightAt(x: number, z: number): number {
    if (
      x > CHUTE_CENTER_X - CHUTE_HALF_W + 0.15 &&
      x < CHUTE_CENTER_X + CHUTE_HALF_W - 0.15 &&
      z > CHUTE_CENTER_Z - CHUTE_HALF_D + 0.15 &&
      z < CHUTE_CENTER_Z + CHUTE_HALF_D - 0.15
    ) {
      return CABINET_FLOOR_Y + CHUTE_WALL_HEIGHT;
    }

    if (Math.hypot(x - MEW_PED_X, z - MEW_PED_Z) <= MEW_PED_RADIUS) {
      return MEW_PED_TOP_Y;
    }

    if (
      Math.hypot(x - ROWLET_RISER_X, z - ROWLET_RISER_Z) <= ROWLET_RISER_RADIUS
    ) {
      return ROWLET_RISER_TOP_Y;
    }

    if (z <= CABINET_PODIUM_FRONT_Z + 0.25) {
      return CABINET_PODIUM_Y;
    }

    return CABINET_FLOOR_Y;
  }

  private getPlushShadowSurfaceY(x: number, z: number): number {
    if (
      x > CHUTE_CENTER_X - CHUTE_HALF_W &&
      x < CHUTE_CENTER_X + CHUTE_HALF_W &&
      z > CHUTE_CENTER_Z - CHUTE_HALF_D &&
      z < CHUTE_CENTER_Z + CHUTE_HALF_D
    ) {
      return CABINET_FLOOR_Y - CHUTE_SHAFT_DEPTH;
    }
    return this.getSurfaceHeightAt(x, z);
  }

  private setPhase(next: ClawPhase): void {
    if (this.phase === next) return;
    this.phase = next;
    this.phaseTimer = 0;
    this.callbacks.onPhaseChange?.(next, this.capturedIds.length);
  }

  public moveGantry(inputX: number, inputZ: number, dtSec: number): void {
    if (this.phase !== 'IDLE') return;
    const speed = 13.5;

    this.clawX = Math.min(
      this.bounds.maxX,
      Math.max(this.bounds.minX, this.clawX + inputX * speed * dtSec)
    );
    this.clawZ = Math.min(
      this.bounds.maxZ,
      Math.max(this.bounds.minZ, this.clawZ + inputZ * speed * dtSec)
    );
  }

  public setClawPosition(x: number, z: number): void {
    if (this.phase !== 'IDLE') return;
    this.clawX = Math.min(this.bounds.maxX, Math.max(this.bounds.minX, x));
    this.clawZ = Math.min(this.bounds.maxZ, Math.max(this.bounds.minZ, z));
  }

  private setUniformProngTarget(angle: number): void {
    this.targetProngAngles = [angle, angle, angle];
  }

  /**
   * Computes individual tangential close angles for all 3 prongs against a plushie's
   * live XZ offset and radius so NO prong ever stabs through an off-center plushie's head/body!
   */
  private computePerProngTargets(
    dx: number,
    dz: number,
    effectiveRadius: number,
    minFloorAngle: number
  ): [number, number, number] {
    const out: [number, number, number] = [minFloorAngle, minFloorAngle, minFloorAngle];
    for (let i = 0; i < 3; i++) {
      const a = PRONG_AZIMUTHS[i];
      // Rotating local (+1, 0, 0) around +Y by angle a yields world (+cos(a), 0, -sin(a))
      const ux = Math.cos(a);
      const uz = -Math.sin(a);
      const proj = dx * ux + dz * uz;
      const perp = Math.abs(-dx * uz + dz * ux);

      // Compute outer silhouette distance along prong i's ray (+0.28cm clearance margin for chrome shaft & pad)
      let surfaceDist: number;
      if (perp < effectiveRadius) {
        const chord = Math.sqrt(
          Math.max(0, effectiveRadius * effectiveRadius - perp * perp)
        );
        surfaceDist = proj + chord + 0.28;
      } else {
        surfaceDist = Math.max(0.55, proj + effectiveRadius * 0.45);
      }

      const sinReq = (surfaceDist - 0.92) / PRONG_ARM_LEN;
      const clampedSin = Math.max(-0.5, Math.min(0.85, sinReq));
      const angle = Math.asin(clampedSin);
      out[i] = Math.max(
        minFloorAngle,
        Math.min(PRONG_OPEN_ANGLE, angle)
      );
    }
    return out;
  }

  public triggerDrop(): boolean {
    if (!this.ready || this.phase !== 'IDLE') return false;

    const surfaceY = this.getSurfaceHeightAt(this.clawX, this.clawZ);
    const minSafeHubY =
      surfaceY + PRONG_MAX_REACH_BELOW_HUB + SAFETY_FLOOR_MARGIN;

    // Position the Pokéball dome cleanly ABOVE the plushie's head crown (+0.16cm clearance above skull!)
    let targetHubY = minSafeHubY;
    for (const entry of this.plushMap.values()) {
      if (entry.captured) continue;
      const p = entry.body.translation();
      const horizDist = Math.hypot(p.x - this.clawX, p.z - this.clawZ);
      if (horizDist < entry.spec.bodyRadius + 1.55) {
        const idealHubY = p.y + entry.spec.crownHeight + 1.44;
        targetHubY = Math.max(targetHubY, idealHubY);
      }
    }

    const restHubY = WINCH_ANCHOR_Y - HUB_REST_OFFSET; // +5.40
    this.targetCableDrop = Math.max(0.5, restHubY - targetHubY);
    this.setUniformProngTarget(PRONG_OPEN_ANGLE);
    this.heldPlushId = null;
    this.grabQuality = 'none';
    this.slipHeightDropTrigger = null;
    this.unstableLiftTime = 0;
    this.dropAttemptCount++;

    this.setPhase('LOWERING');
    return true;
  }

  public resetAllPlushies(): void {
    if (!this.ready) return;
    this.heldPlushId = null;
    this.grabQuality = 'none';
    this.slipHeightDropTrigger = null;
    this.unstableLiftTime = 0;
    this.capturedIds = [];
    this.totalCaptureCount = 0;
    this.dropAttemptCount = 0;
    this.lastCapturedId = null;
    this.lastCapturedNameCn = null;
    this.minFloorClearanceObservedCm = 99;

    this.clawX = 0;
    this.clawZ = -18;
    this.prevClawX = 0;
    this.prevClawZ = -18;
    this.prevGantryVx = 0;
    this.prevGantryVz = 0;
    this.cableDrop = 0;
    this.targetCableDrop = 0;
    this.prongAngles = [PRONG_IDLE_ANGLE, PRONG_IDLE_ANGLE, PRONG_IDLE_ANGLE];
    this.setUniformProngTarget(PRONG_IDLE_ANGLE);
    this.swayX = 0;
    this.swayZ = 0;
    this.swayVelX = 0;
    this.swayVelZ = 0;
    this.setPhase('IDLE');

    for (const entry of this.plushMap.values()) {
      const { spec, body } = entry;
      entry.captured = false;
      entry.levitating = Boolean(spec.isFloating);
      body.setGravityScale(spec.isFloating ? 0.0 : 1.0, true);
      body.setTranslation(
        { x: spec.initialPos[0], y: spec.initialPos[1], z: spec.initialPos[2] },
        true
      );
      const q = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        spec.initialRotY
      );
      body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      body.wakeUp();
    }
  }

  /**
   * Resets the cabinet using a shared deterministic matchSeed so both racers face
   * 100% identical plushie micro-placements and orientations.
   */
  public resetWithSeed(seed: number): void {
    this.resetAllPlushies();
    if (!this.ready) return;
    const rng = createSeededRng(seed);

    for (const entry of this.plushMap.values()) {
      const { spec, body } = entry;
      const pinnedOnMount = spec.id === 'mew' || spec.id === 'rowlet';
      const dx = pinnedOnMount ? 0 : (rng() - 0.5) * 0.72;
      const dz = pinnedOnMount ? 0 : (rng() - 0.5) * 0.72;
      const dRot = (rng() - 0.5) * 0.42;

      body.setTranslation(
        {
          x: spec.initialPos[0] + dx,
          y: spec.initialPos[1],
          z: spec.initialPos[2] + dz,
        },
        true
      );
      const q = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        spec.initialRotY + dRot
      );
      body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      body.wakeUp();
    }
  }

  /**
   * Respawns captured plushies back onto empty initial slots during timed races
   * so neither player's cabinet ever runs dry.
   */
  public restockCapturedPlushies(seed = 1): number {
    if (!this.ready) return 0;
    const rng = createSeededRng(seed);
    let restocked = 0;

    for (const entry of this.plushMap.values()) {
      if (!entry.captured || this.heldPlushId === entry.spec.id) continue;
      const { spec, body } = entry;
      const pinnedOnMount = spec.id === 'mew' || spec.id === 'rowlet';
      const dx = pinnedOnMount ? 0 : (rng() - 0.5) * 0.56;
      const dz = pinnedOnMount ? 0 : (rng() - 0.5) * 0.56;
      const dRot = (rng() - 0.5) * 0.36;

      entry.captured = false;
      entry.levitating = Boolean(spec.isFloating);
      body.setGravityScale(spec.isFloating ? 0.0 : 1.0, true);
      body.setTranslation(
        {
          x: spec.initialPos[0] + dx,
          y: spec.initialPos[1] + 0.08,
          z: spec.initialPos[2] + dz,
        },
        true
      );
      const q = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        spec.initialRotY + dRot
      );
      body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      body.wakeUp();
      restocked++;
    }
    return restocked;
  }

  public getUncapturedCount(): number {
    let count = 0;
    for (const entry of this.plushMap.values()) {
      if (!entry.captured) count++;
    }
    return count;
  }

  public step(dtSec: number, elapsedSec: number): void {
    if (!this.ready) return;

    const clampedDt = Math.min(0.05, Math.max(0.001, dtSec));
    this.accumulator += clampedDt;
    let substeps = 0;

    while (this.accumulator >= FIXED_DT && substeps < 3) {
      this.stepFixed(FIXED_DT, elapsedSec);
      this.accumulator -= FIXED_DT;
      substeps++;
    }
  }

  private stepFixed(dt: number, elapsedSec: number): void {
    this.phaseTimer += dt;

    // 1) Update 8-state machine
    this.updateStateMachine(dt);

    // 2) Compute real gantry horizontal acceleration & inject into 2-axis arcade pendulum sway!
    const gantryVx = (this.clawX - this.prevClawX) / dt;
    const gantryVz = (this.clawZ - this.prevClawZ) / dt;
    const accelX = (gantryVx - this.prevGantryVx) / dt;
    const accelZ = (gantryVz - this.prevGantryVz) / dt;
    this.prevClawX = this.clawX;
    this.prevClawZ = this.clawZ;
    this.prevGantryVx = gantryVx;
    this.prevGantryVz = gantryVz;

    // Juicy lively pendulum sway driven by real horizontal acceleration & cruising drag (~5-8° peak)
    const swayImpulseGain = 0.0044;
    const cruiseDragGain = 0.0068;
    this.swayVelZ +=
      (-accelX * swayImpulseGain + gantryVx * cruiseDragGain) * dt * 60 * 0.022;
    this.swayVelX +=
      (accelZ * swayImpulseGain - gantryVz * cruiseDragGain) * dt * 60 * 0.022;

    const k = 13.0;
    const damp = 1.9;
    this.swayVelX += (-k * this.swayX - damp * this.swayVelX) * dt;
    this.swayVelZ += (-k * this.swayZ - damp * this.swayVelZ) * dt;
    this.swayX = Math.max(-0.16, Math.min(0.16, this.swayX + this.swayVelX * dt));
    this.swayZ = Math.max(-0.16, Math.min(0.16, this.swayZ + this.swayVelZ * dt));

    // 3) Smooth independent per-prong articulation
    const prongSpeed = this.phase === 'GRABBING' ? 2.8 : 4.2;
    for (let i = 0; i < 3; i++) {
      const diffP = this.targetProngAngles[i] - this.prongAngles[i];
      this.prongAngles[i] +=
        Math.sign(diffP) * Math.min(Math.abs(diffP), prongSpeed * dt);
    }

    // 4) Gentle proximity deflection during LOWERING so claw never phases ghost-like through side plushies
    if (this.phase === 'LOWERING' && this.cableDrop > 2.5) {
      const hubPos = this.getHubWorldPosition();
      const tipY = this.computeLowestProngTipY(hubPos.y);
      for (const entry of this.plushMap.values()) {
        if (entry.captured) continue;
        const p = entry.body.translation();
        const dist = Math.hypot(p.x - hubPos.x, p.z - hubPos.z);
        const outerEdge = entry.spec.bodyRadius + 1.9;
        // Only gently deflect plushies grazed on the far rim (outside direct grab column)
        if (
          dist > entry.spec.bodyRadius + 1.0 &&
          dist < outerEdge &&
          tipY < p.y + entry.spec.crownHeight
        ) {
          entry.levitating = false;
          entry.body.setGravityScale(1.0, true);
          const nx = (p.x - hubPos.x) / Math.max(0.1, dist);
          const nz = (p.z - hubPos.z) / Math.max(0.1, dist);
          entry.body.applyImpulse({ x: nx * 1.4, y: 0, z: nz * 1.4 }, true);
        }
      }
    }

    // 5) Maintain gentle mythical hover for undisturbed Mew
    for (const entry of this.plushMap.values()) {
      if (
        entry.levitating &&
        !entry.captured &&
        this.heldPlushId !== entry.spec.id
      ) {
        const hoverY =
          entry.spec.initialPos[1] + Math.sin(elapsedSec * 2.1) * 0.22;
        entry.body.setTranslation(
          {
            x: entry.spec.initialPos[0],
            y: hoverY,
            z: entry.spec.initialPos[2],
          },
          true
        );
        const q = new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(0, 1, 0),
          Math.sin(elapsedSec * 0.9) * 0.12
        );
        entry.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
        entry.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        entry.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      }
    }

    // 6) Damped physical carry spring + lively dangle tilt when holding a plushie
    if (this.heldPlushId) {
      const held = this.plushMap.get(this.heldPlushId);
      if (held && !held.captured) {
        const hubPos = this.getHubWorldPosition();
        const isUnstable = this.grabQuality === 'unstable';
        if (isUnstable && this.phase === 'LIFTING') {
          this.unstableLiftTime += dt;
        }

        const targetX = hubPos.x + this.heldOffset.x;
        // During unstable slip ascent, gently let the plushie slide ~0.85cm lower toward the prong tips
        // so tall ears (Eevee) always keep clean sky clearance below the Pokéball dome!
        const slipSagY =
          isUnstable && this.phase === 'LIFTING'
            ? -Math.min(0.9, this.unstableLiftTime * 2.2)
            : 0;
        const targetY = hubPos.y + this.heldOffset.y + slipSagY;
        const targetZ = hubPos.z + this.heldOffset.z;

        // Continuously keep per-prong clearance outside the carried plushie's live silhouette!
        if (isUnstable) {
          this.targetProngAngles = this.computePerProngTargets(
            this.heldOffset.x,
            this.heldOffset.z,
            held.spec.bodyRadius + 0.35,
            held.spec.hugProngAngle
          );
        }

        const cur = held.body.translation();
        const vel = held.body.linvel();

        const kp = 28.0;
        const kd = 0.72;
        const vx = vel.x * kd + (targetX - cur.x) * kp * dt * 16;
        const vy = vel.y * kd + (targetY - cur.y) * kp * dt * 16;
        const vz = vel.z * kd + (targetZ - cur.z) * kp * dt * 16;

        held.body.setLinvel(
          {
            x: Math.max(-45, Math.min(45, vx)),
            y: Math.max(-45, Math.min(45, vy)),
            z: Math.max(-45, Math.min(45, vz)),
          },
          true
        );

        // Authentic dangle tilt: lively swing during solid carry, crooked outward wobble during unstable slip!
        const rot = held.body.rotation();
        const q = new THREE.Quaternion(rot.x, rot.y, rot.z, rot.w);
        const euler = new THREE.Euler().setFromQuaternion(q, 'YXZ');
        const tiltDir = this.heldOffset.x <= 0 ? 1 : -1; // Tilt top AWAY from dome axis!
        const wobbleZ = isUnstable
          ? tiltDir * (0.24 + Math.sin(this.unstableLiftTime * 13.0) * 0.08)
          : this.swayZ * 1.25;
        const wobbleX = isUnstable
          ? Math.cos(this.unstableLiftTime * 10.0) * 0.08
          : this.swayX * 1.25;

        const angVel = held.body.angvel();
        held.body.setAngvel(
          {
            x: angVel.x * 0.78 + (wobbleX - euler.x) * 7.0,
            y: angVel.y * 0.9,
            z: angVel.z * 0.78 + (wobbleZ - euler.z) * 7.0,
          },
          true
        );
      }
    }

    // 7) Step Rapier3D physics world
    this.world.step();

    // 8) Check deep Prize Chute drop sensor
    this.checkChuteCaptureSensor();

    // 9) Track floor clearance invariant across every physics step
    const hubPos = this.getHubWorldPosition();
    const lowestTipY = this.computeLowestProngTipY(hubPos.y);
    const surfaceY = this.getSurfaceHeightAt(this.clawX, this.clawZ);
    const clearance = lowestTipY - surfaceY;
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
        const lowerSpeed = 12.2;
        this.setUniformProngTarget(PRONG_OPEN_ANGLE);
        if (this.phaseTimer < 0.22) break;

        this.cableDrop = Math.min(
          this.targetCableDrop,
          this.cableDrop + lowerSpeed * dt
        );

        if (this.cableDrop >= this.targetCableDrop - 0.02) {
          this.cableDrop = this.targetCableDrop;
          this.evaluateAndBeginGrab();
          this.setPhase('GRABBING');
        }
        break;
      }

      case 'GRABBING': {
        if (this.phaseTimer >= 0.5) {
          this.setPhase('LIFTING');
        }
        break;
      }

      case 'LIFTING': {
        const liftSpeed = 11.0;
        this.cableDrop = Math.max(0, this.cableDrop - liftSpeed * dt);

        if (
          this.heldPlushId &&
          this.slipHeightDropTrigger !== null &&
          this.cableDrop <= this.slipHeightDropTrigger
        ) {
          const slipped = this.plushMap.get(this.heldPlushId);
          this.releaseHeldPlush(true);
          this.setUniformProngTarget(PRONG_IDLE_ANGLE + 0.08);
          if (slipped) {
            this.callbacks.onSlip?.(slipped.spec.id, slipped.spec.nameCn);
          }
        }

        if (this.cableDrop <= 0.02) {
          this.cableDrop = 0;
          if (this.heldPlushId) {
            this.setPhase('RETURNING');
          } else {
            this.setUniformProngTarget(PRONG_IDLE_ANGLE);
            if (this.phaseTimer >= 0.25) {
              this.setPhase('IDLE');
            }
          }
        }
        break;
      }

      case 'RETURNING': {
        const returnSpeed = 14.8;
        const dx = CHUTE_DROP_X - this.clawX;
        const dz = CHUTE_CENTER_Z - this.clawZ;
        const dist = Math.hypot(dx, dz);

        if (dist <= 0.12) {
          this.clawX = CHUTE_DROP_X;
          this.clawZ = CHUTE_CENTER_Z;
          if (this.phaseTimer >= 0.22) {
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
        if (this.scoringWaitTimer >= 1.55) {
          this.setUniformProngTarget(PRONG_IDLE_ANGLE);
          this.setPhase('IDLE');
        }
        break;
      }

      case 'SCORING': {
        this.setUniformProngTarget(PRONG_IDLE_ANGLE);
        if (this.phaseTimer >= 1.0) {
          this.setPhase('IDLE');
        }
        break;
      }
    }
  }

  private evaluateAndBeginGrab(): void {
    const hubPos = this.getHubWorldPosition();
    const gripCenterY = hubPos.y - 3.0;

    let bestEntry: InternalPlushBody | null = null;
    let bestScore = Infinity;

    for (const entry of this.plushMap.values()) {
      if (entry.captured) continue;
      const p = entry.body.translation();
      const waistY = p.y + entry.spec.waistHeight;
      const radialDist = Math.hypot(p.x - hubPos.x, p.z - hubPos.z);
      const vertDist = Math.abs(waistY - gripCenterY);

      if (radialDist < entry.spec.bodyRadius + 1.25 && vertDist < 3.9) {
        if (radialDist < bestScore) {
          bestScore = radialDist;
          bestEntry = entry;
        }
      }
    }

    if (!bestEntry) {
      this.heldPlushId = null;
      this.grabQuality = 'miss';
      this.setUniformProngTarget(PRONG_EMPTY_CLOSE_ANGLE);
      return;
    }

    const spec = bestEntry.spec;
    const solidRadius = Math.max(0.92, 1.38 - (spec.mass - 1.0) * 0.24);
    const unstableRadius = solidRadius + 1.05;

    bestEntry.levitating = false;
    bestEntry.body.setGravityScale(1.0, true);
    bestEntry.body.wakeUp();

    const p = bestEntry.body.translation();

    if (bestScore <= solidRadius) {
      this.heldPlushId = spec.id;
      this.grabQuality = 'solid';
      this.slipHeightDropTrigger = null;
      const offX = (p.x - hubPos.x) * 0.25;
      const offZ = (p.z - hubPos.z) * 0.25;
      this.heldOffset.set(offX, p.y - hubPos.y, offZ);
      this.targetProngAngles = this.computePerProngTargets(
        offX,
        offZ,
        spec.bodyRadius,
        spec.hugProngAngle
      );
    } else if (bestScore <= unstableRadius) {
      // Off-center grab: per-prong asymmetric clearance keeps EVERY prong outside plush head/ears!
      this.heldPlushId = spec.id;
      this.grabQuality = 'unstable';
      this.unstableLiftTime = 0;
      this.slipHeightDropTrigger = Math.max(1.8, this.cableDrop - 5.6);
      const offX = (p.x - hubPos.x) * 0.44;
      const offZ = (p.z - hubPos.z) * 0.44;
      this.heldOffset.set(offX, p.y - hubPos.y, offZ);
      this.targetProngAngles = this.computePerProngTargets(
        offX,
        offZ,
        spec.bodyRadius + 0.35,
        spec.hugProngAngle
      );
    } else {
      this.heldPlushId = null;
      this.grabQuality = 'miss';
      this.setUniformProngTarget(PRONG_EMPTY_CLOSE_ANGLE);
      const nx = (p.x - hubPos.x) / Math.max(0.1, bestScore);
      const nz = (p.z - hubPos.z) / Math.max(0.1, bestScore);
      bestEntry.body.applyImpulse({ x: nx * 6.0, y: 1.8, z: nz * 6.0 }, true);
    }
  }

  private releaseHeldPlush(fromSlip: boolean): void {
    if (!this.heldPlushId) return;
    const held = this.plushMap.get(this.heldPlushId);
    this.heldPlushId = null;
    this.slipHeightDropTrigger = null;
    if (!held) return;

    held.body.setGravityScale(1.0, true);
    held.body.wakeUp();
    if (fromSlip) {
      // Lively crooked tumble back onto the arcade deck
      held.body.setLinvel({ x: 2.2, y: -4.0, z: 0.8 }, true);
      held.body.setAngvel({ x: 2.4, y: 1.1, z: -2.2 }, true);
    } else {
      // Centered vertical release cleanly inside the 6.0 x 6.6 Prize Drop chute shaft
      held.body.setLinvel({ x: 0, y: -8.0, z: 0 }, true);
      held.body.setAngvel({ x: 0.35, y: 0.4, z: -0.25 }, true);
    }
  }

  /**
   * Deep chute capture sensor: only scores once the plushie has genuinely fallen
   * below the floor lip into the dark recessed drop shaft (head well below chute rim!).
   */
  private checkChuteCaptureSensor(): void {
    for (const entry of this.plushMap.values()) {
      if (entry.captured) continue;
      const p = entry.body.translation();
      const insideChuteXZ =
        p.x >= CHUTE_CENTER_X - CHUTE_HALF_W - 0.35 &&
        p.x <= CHUTE_CENTER_X + CHUTE_HALF_W + 0.35 &&
        p.z >= CHUTE_CENTER_Z - CHUTE_HALF_D - 0.35 &&
        p.z <= CHUTE_CENTER_Z + CHUTE_HALF_D + 0.35;

      // Require plush upper torso/crown to be cleanly below the chute floor opening!
      const plushMidHeadY = p.y + entry.spec.crownHeight * 0.65;
      if (insideChuteXZ && plushMidHeadY < CABINET_FLOOR_Y - 0.25) {
        entry.captured = true;
        this.totalCaptureCount++;
        if (!this.capturedIds.includes(entry.spec.id)) {
          this.capturedIds.push(entry.spec.id);
        }
        this.lastCapturedId = entry.spec.id;
        this.lastCapturedNameCn = entry.spec.nameCn;
        this.callbacks.onCapture?.(
          entry.spec.id,
          entry.spec.nameCn,
          this.totalCaptureCount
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
    const surfaceY = this.getSurfaceHeightAt(this.clawX, this.clawZ);

    let escapedPlushCount = 0;
    const plushStates: PlushBodyState[] = [];

    for (const entry of this.plushMap.values()) {
      const p = entry.body.translation();
      const q = entry.body.rotation();
      const v = entry.body.linvel();
      const speed = Math.hypot(v.x, v.y, v.z);
      const surfY = this.getPlushShadowSurfaceY(p.x, p.z);
      const liftHeight = Math.max(0, p.y - surfY);

      const outOfBounds =
        Math.abs(p.x) > CABINET_HALF_W + 1.5 ||
        p.z > 1.5 ||
        p.z < -CABINET_DEPTH - 1.5 ||
        p.y < -25 ||
        p.y > 14;
      if (outOfBounds) escapedPlushCount++;

      plushStates.push({
        id: entry.spec.id,
        nameCn: entry.spec.nameCn,
        pos: { x: p.x, y: p.y, z: p.z },
        quat: { x: q.x, y: q.y, z: q.z, w: q.w },
        speed,
        captured: entry.captured,
        held: this.heldPlushId === entry.spec.id,
        liftHeight,
        surfaceY: surfY,
      });
    }

    return {
      phase: this.phase,
      clawX: this.clawX,
      clawZ: this.clawZ,
      cableDrop: this.cableDrop,
      hubWorldY: hubPos.y,
      lowestTipY,
      surfaceYBelowClaw: surfaceY,
      floorClearanceCm: lowestTipY - surfaceY,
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
      heldPlushId: this.heldPlushId,
      lastGrabQuality: this.grabQuality,
      capturedIds: [...this.capturedIds],
      totalCaptureCount: this.totalCaptureCount,
      dropAttemptCount: this.dropAttemptCount,
      lastCapturedId: this.lastCapturedId,
      lastCapturedNameCn: this.lastCapturedNameCn,
      escapedPlushCount,
      plushStates,
    };
  }
}
