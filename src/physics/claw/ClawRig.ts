import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import {
  CLAW_SCALE,
  CG_PLUSH,
  CG_STATIC,
  GROUPS_HUB,
  GROUPS_PRONG,
  HUB_RADIUS,
  makeCollisionGroups,
  PRONG_AZIMUTHS,
  PRONG_HINGE_DROP,
  PRONG_HINGE_RADIUS,
  PRONG_IDLE_ANGLE,
  PRONG_MAX_LIMIT_ANGLE,
  PRONG_MIN_LIMIT_ANGLE,
} from '../PhysicsConfig';
import type { ManagedPlushRecord } from '../PhysicsProbe';

export interface ProngPlushContact {
  prongIndex: number;
  instanceId: string;
  record: ManagedPlushRecord;
  /** World-space contact point (force-weighted if multiple solver points) */
  worldPoint: { x: number; y: number; z: number };
  /** Unit normal pointing FROM prong INTO plushie */
  normalOnPlush: { x: number; y: number; z: number };
  /** Total normal contact force magnitude (mass * cm/s^2) in this substep */
  normalForce: number;
  /** Deepest penetration (positive cm) in this pair */
  maxPenetrationCm: number;
  /** True if contact involves the high-friction rubber tip pad or lower segment */
  isTipRegion: boolean;
}

export interface ClawStepContacts {
  hubTouchingAny: boolean;
  hubTouchingPlush: boolean;
  /** True if upper hinge shoulder (segment 0) contacts a plushie/obstacle from below */
  upperNeckUpwardHit: boolean;
  /** Upward normal support force acting on hub + all 3 prongs */
  upwardSupportForce: number;
  /** Upward support force coming strictly from static cabinet colliders (floor, walls, acrylic guard) */
  upwardStaticForce: number;
  /** Upward support force coming strictly from plushie bodies */
  upwardPlushForce: number;
  /** Number of distinct prongs experiencing significant upward support force (> 120) */
  prongsWithUpwardSupport: number;
  /** Horizontal reaction force exerted ON the claw (injected into pendulum sway) */
  horizontalReactionX: number;
  horizontalReactionZ: number;
  /** Maximum contact penetration observed on any prong collider */
  maxProngPenetrationCm: number;
  /** Aggregated per-(prongIndex, instanceId) contacts */
  prongPlushContacts: ProngPlushContact[];
  /** Unique plush instanceIds currently touched by >= 1 prong */
  contactingPlushIds: Set<string>;
}

// Unscaled visual Catmull-Rom curve points from FluffylandCabinet.ts (x outward, y downward)
const UNSCALED_CURVE_PTS: ReadonlyArray<[number, number]> = [
  [0.0, -0.02],
  [1.12, -1.05],
  [1.35, -2.08],
  [0.82, -3.22],
  [0.22, -3.92],
];
const UNSCALED_TIP_CENTER: [number, number] = [0.16, -3.95];
const UNSCALED_TIP_ROT_Z = -0.82;
const UNSCALED_TIP_RADIUS = 0.16;
const UNSCALED_TIP_HALF_H = 0.17;
const UNSCALED_ARM_TUBE_RADIUS = 0.105;

/** Prong dynamic body mass (~0.25 of a 2.4-unit common plushie) */
export const PRONG_BODY_MASS = 0.56;
/** Equivalent claw assembly weight for contact-force lowering stop threshold */
export const CLAW_EQUIV_WEIGHT = 3.0 * 320.0; // 960 force units
/** Effective lever arm from hinge pivot to lower rubber tip pad (cm), scaled with CLAW_SCALE */
export const PRONG_TIP_LEVER_ARM_CM = 3.32 * CLAW_SCALE;

/** Base maximum motor torque at motorMaxForceScale = 1.0, holdRatio = 1.0 (cm-scale units) */
export const BASE_CLAW_MOTOR_MAX_TORQUE = 1720.0;
export const CLAW_MOTOR_STIFFNESS = 4200.0;
export const CLAW_MOTOR_DAMPING = 380.0;
/** Full vertical distance from hub center to bottom of rubber tip pad at theta = 0 (max reach) */
export const PRONG_MAX_CLOSED_TIP_REACH = 4.92 * CLAW_SCALE;

const SURFACE_CAST_FILTER = makeCollisionGroups(0xffff, CG_PLUSH | CG_STATIC);
const UP_Y = new THREE.Vector3(0, 1, 0);
const tmpV1 = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpDir = new THREE.Vector3();
const tmpQ1 = new THREE.Quaternion();
const tmpQ2 = new THREE.Quaternion();
const tmpQRel = new THREE.Quaternion();

function rotateAroundY(x: number, y: number, z: number, az: number): [number, number, number] {
  const c = Math.cos(az);
  const s = Math.sin(az);
  return [x * c + z * s, y, -x * s + z * c];
}

/**
 * Physical 3-prong UFO catcher mechanism:
 * - KinematicPositionBased mechanical cylindrical hub (infinite-inertia anchor driven by gantry + pendulum)
 * - 3 dynamic curved articulated prongs (4 capsule segments + high-friction silicone tip pad)
 * - 3 RevoluteImpulseJoints with angle limits [-0.15, +0.70] rad and ForceBased torque-limited motors
 */
export class ClawRig {
  private readonly world: RAPIER.World;
  public readonly hubBody: RAPIER.RigidBody;
  public readonly hubCollider: RAPIER.Collider;
  public readonly prongBodies: [RAPIER.RigidBody, RAPIER.RigidBody, RAPIER.RigidBody];
  public readonly prongJoints: [
    RAPIER.RevoluteImpulseJoint,
    RAPIER.RevoluteImpulseJoint,
    RAPIER.RevoluteImpulseJoint,
  ];
  public readonly prongColliders: [RAPIER.Collider[], RAPIER.Collider[], RAPIER.Collider[]];
  public readonly tipColliders: [RAPIER.Collider, RAPIER.Collider, RAPIER.Collider];

  private readonly prongColliderToIndex = new Map<number, number>();
  private readonly tipRegionHandles = new Set<number>();
  private readonly upperNeckHandles = new Set<number>();
  private readonly hingeAnchorsLocal: [
    { x: number; y: number; z: number },
    { x: number; y: number; z: number },
    { x: number; y: number; z: number },
  ];
  private readonly hingeAxesLocal: [
    { x: number; y: number; z: number },
    { x: number; y: number; z: number },
    { x: number; y: number; z: number },
  ];
  private readonly tipLocalPositions: [THREE.Vector3, THREE.Vector3, THREE.Vector3];

  private readonly hubCastBall: RAPIER.Ball;
  private readonly tipCastBall: RAPIER.Ball;

  private lastMotorMaxTorque = BASE_CLAW_MOTOR_MAX_TORQUE;
  private lastProngContactForce: [number, number, number] = [0, 0, 0];
  private prongClutchCooldown: [number, number, number] = [0, 0, 0];
  private tipFriction = 1.3;

  constructor(
    world: RAPIER.World,
    initialHubPos: { x: number; y: number; z: number },
    initialHubQuat: { x: number; y: number; z: number; w: number } = {
      x: 0,
      y: 0,
      z: 0,
      w: 1,
    },
    initialProngAngle = PRONG_IDLE_ANGLE,
    tipFriction = 1.3
  ) {
    this.world = world;
    this.tipFriction = tipFriction;

    // 1) Kinematic Mechanical Cylinder Hub
    const hubDesc = RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(initialHubPos.x, initialHubPos.y, initialHubPos.z)
      .setRotation(initialHubQuat);
    this.hubBody = world.createRigidBody(hubDesc);

    // Hub collider matches the compact brushed-steel barrel (y=+0.18, r=0.86*HUB_RADIUS)
    // paired with upperNeckUpwardHit stopping so plushies are never depressed >0.4cm
    // while curved prongs cleanly embrace common plushies, Red Panda, and Capybara at their equator.
    const hubColRadius = HUB_RADIUS * 1.0;
    const hubColDesc = RAPIER.ColliderDesc.ball(hubColRadius)
      .setTranslation(0, 0.05, 0)
      .setFriction(0.45)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Average)
      .setRestitution(0.02)
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setCollisionGroups(GROUPS_HUB)
      .setActiveEvents(
        RAPIER.ActiveEvents.COLLISION_EVENTS |
          RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS
      )
      .setContactForceEventThreshold(0.05);
    this.hubCollider = world.createCollider(hubColDesc, this.hubBody);

    this.hubCastBall = new RAPIER.Ball(hubColRadius * 0.98);
    this.tipCastBall = new RAPIER.Ball(UNSCALED_TIP_RADIUS * CLAW_SCALE * 1.05);

    const bodies: RAPIER.RigidBody[] = [];
    const joints: RAPIER.RevoluteImpulseJoint[] = [];
    const collidersByProng: RAPIER.Collider[][] = [];
    const tips: RAPIER.Collider[] = [];
    const anchors: Array<{ x: number; y: number; z: number }> = [];
    const axes: Array<{ x: number; y: number; z: number }> = [];
    const tipLocals: THREE.Vector3[] = [];

    const qHub = new THREE.Quaternion(
      initialHubQuat.x,
      initialHubQuat.y,
      initialHubQuat.z,
      initialHubQuat.w
    );

    // 2) 3 Dynamic Articulated Curved Prongs mounted via RevoluteImpulseJoint
    for (let i = 0; i < 3; i++) {
      const az = PRONG_AZIMUTHS[i];
      const [ax, ay, azz] = rotateAroundY(
        PRONG_HINGE_RADIUS,
        -PRONG_HINGE_DROP,
        0,
        az
      );
      const anchor1 = { x: ax, y: ay, z: azz };
      const axisLocal = { x: Math.sin(az), y: 0, z: Math.cos(az) };
      anchors.push(anchor1);
      axes.push(axisLocal);

      // Compute exact world position & orientation of prong at initialProngAngle
      tmpV1.set(anchor1.x, anchor1.y, anchor1.z).applyQuaternion(qHub);
      const hingeWorld = {
        x: initialHubPos.x + tmpV1.x,
        y: initialHubPos.y + tmpV1.y,
        z: initialHubPos.z + tmpV1.z,
      };
      tmpDir.set(axisLocal.x, axisLocal.y, axisLocal.z).normalize();
      tmpQ1.setFromAxisAngle(tmpDir, initialProngAngle);
      tmpQ2.copy(qHub).multiply(tmpQ1);

      const prongDesc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(hingeWorld.x, hingeWorld.y, hingeWorld.z)
        .setRotation({ x: tmpQ2.x, y: tmpQ2.y, z: tmpQ2.z, w: tmpQ2.w })
        .setGravityScale(0.0)
        .setLinearDamping(0.0)
        .setAngularDamping(1.2)
        .setCcdEnabled(true)
        .setSoftCcdPrediction(0.25)
        .setCanSleep(false);

      const prongBody = world.createRigidBody(prongDesc);
      prongBody.setAdditionalSolverIterations(4);

      const createdCols: RAPIER.Collider[] = [];
      const segRadius = UNSCALED_ARM_TUBE_RADIUS * CLAW_SCALE;
      const segMass = (PRONG_BODY_MASS * 0.72) / (UNSCALED_CURVE_PTS.length - 1);

      // 4 curved capsule segments tracing the exact 1.25x Catmull-Rom profile
      for (let s = 0; s < UNSCALED_CURVE_PTS.length - 1; s++) {
        const [x0, y0] = UNSCALED_CURVE_PTS[s];
        const [x1, y1] = UNSCALED_CURVE_PTS[s + 1];
        const p0 = rotateAroundY(x0 * CLAW_SCALE, y0 * CLAW_SCALE, 0, az);
        const p1 = rotateAroundY(x1 * CLAW_SCALE, y1 * CLAW_SCALE, 0, az);

        tmpV1.set(p0[0], p0[1], p0[2]);
        tmpV2.set(p1[0], p1[1], p1[2]);
        const midX = (p0[0] + p1[0]) * 0.5;
        const midY = (p0[1] + p1[1]) * 0.5;
        const midZ = (p0[2] + p1[2]) * 0.5;
        tmpDir.subVectors(tmpV2, tmpV1);
        const segLen = tmpDir.length();
        const halfH = Math.max(0.04, segLen * 0.5 - segRadius * 0.2);
        tmpDir.normalize();
        tmpQ1.setFromUnitVectors(UP_Y, tmpDir);

        // Polished stainless-steel curved arms have true slick metal friction (0.14–0.22 via Min);
        // only the blue rubber tip pads provide high gripping friction (prevents off-center arm clinging!).
        const segFriction = s === 3 ? 0.22 : 0.14;
        const colDesc = RAPIER.ColliderDesc.capsule(halfH, segRadius)
          .setTranslation(midX, midY, midZ)
          .setRotation({ x: tmpQ1.x, y: tmpQ1.y, z: tmpQ1.z, w: tmpQ1.w })
          .setMass(segMass)
          .setFriction(segFriction)
          .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
          .setRestitution(0.02)
          .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min)
          .setCollisionGroups(GROUPS_PRONG)
          .setActiveEvents(
            RAPIER.ActiveEvents.COLLISION_EVENTS |
              RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS
          )
          .setContactForceEventThreshold(0.05);

        const col = world.createCollider(colDesc, prongBody);
        createdCols.push(col);
        this.prongColliderToIndex.set(col.handle, i);
        if (s === 0) {
          this.upperNeckHandles.add(col.handle);
        }
        if (s === 3) {
          this.tipRegionHandles.add(col.handle);
        }
      }

      // High-friction silicone grip tip pad matching FluffylandCabinet.ts
      const tipPos = rotateAroundY(
        UNSCALED_TIP_CENTER[0] * CLAW_SCALE,
        UNSCALED_TIP_CENTER[1] * CLAW_SCALE,
        0,
        az
      );
      tipLocals.push(new THREE.Vector3(tipPos[0], tipPos[1], tipPos[2]));

      const qAz = new THREE.Quaternion().setFromAxisAngle(UP_Y, az);
      const qTipTilt = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 0, 1),
        UNSCALED_TIP_ROT_Z
      );
      tmpQ1.copy(qAz).multiply(qTipTilt);

      const tipDesc = RAPIER.ColliderDesc.capsule(
        UNSCALED_TIP_HALF_H * CLAW_SCALE,
        UNSCALED_TIP_RADIUS * CLAW_SCALE
      )
        .setTranslation(tipPos[0], tipPos[1], tipPos[2])
        .setRotation({ x: tmpQ1.x, y: tmpQ1.y, z: tmpQ1.z, w: tmpQ1.w })
        .setMass(PRONG_BODY_MASS * 0.28)
        .setFriction(this.tipFriction)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Multiply)
        .setRestitution(0.01)
        .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setCollisionGroups(GROUPS_PRONG)
        .setActiveEvents(
          RAPIER.ActiveEvents.COLLISION_EVENTS |
            RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS
        )
        .setContactForceEventThreshold(0.05);

      const tipCol = world.createCollider(tipDesc, prongBody);
      createdCols.push(tipCol);
      tips.push(tipCol);
      this.prongColliderToIndex.set(tipCol.handle, i);
      this.tipRegionHandles.add(tipCol.handle);

      // Revolute impulse joint with ForceBased torque-limited position motor
      const jData = RAPIER.JointData.revolute(
        anchor1,
        { x: 0, y: 0, z: 0 },
        axisLocal
      );
      const joint = world.createImpulseJoint(
        jData,
        this.hubBody,
        prongBody,
        true
      ) as RAPIER.RevoluteImpulseJoint;
      joint.setLimits(PRONG_MIN_LIMIT_ANGLE, PRONG_MAX_LIMIT_ANGLE);
      joint.configureMotorModel(RAPIER.MotorModel.ForceBased);
      joint.configureMotorPosition(
        initialProngAngle,
        CLAW_MOTOR_STIFFNESS,
        CLAW_MOTOR_DAMPING
      );
      joint.setMotorMaxForce(BASE_CLAW_MOTOR_MAX_TORQUE);

      bodies.push(prongBody);
      joints.push(joint);
      collidersByProng.push(createdCols);
    }

    this.prongBodies = bodies as [RAPIER.RigidBody, RAPIER.RigidBody, RAPIER.RigidBody];
    this.prongJoints = joints as [
      RAPIER.RevoluteImpulseJoint,
      RAPIER.RevoluteImpulseJoint,
      RAPIER.RevoluteImpulseJoint,
    ];
    this.prongColliders = collidersByProng as [
      RAPIER.Collider[],
      RAPIER.Collider[],
      RAPIER.Collider[],
    ];
    this.tipColliders = tips as [RAPIER.Collider, RAPIER.Collider, RAPIER.Collider];
    this.hingeAnchorsLocal = anchors as [
      { x: number; y: number; z: number },
      { x: number; y: number; z: number },
      { x: number; y: number; z: number },
    ];
    this.hingeAxesLocal = axes as [
      { x: number; y: number; z: number },
      { x: number; y: number; z: number },
      { x: number; y: number; z: number },
    ];
    this.tipLocalPositions = tipLocals as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  }

  public isClawCollider(handle: number): boolean {
    return (
      handle === this.hubCollider.handle || this.prongColliderToIndex.has(handle)
    );
  }

  public getProngIndexForCollider(handle: number): number {
    return this.prongColliderToIndex.get(handle) ?? -1;
  }

  public getLastMotorMaxTorque(): number {
    return this.lastMotorMaxTorque;
  }

  /**
   * Maximum inward normal force a prong tip can physically sustain given the active motor torque limit.
   */
  public getMaxMotorTipNormalForce(): number {
    return this.lastMotorMaxTorque / PRONG_TIP_LEVER_ARM_CM;
  }

  public setTipFriction(friction: number, lowSlideMode = false): void {
    this.tipFriction = friction;
    const tipRule = lowSlideMode
      ? RAPIER.CoefficientCombineRule.Min
      : RAPIER.CoefficientCombineRule.Multiply;
    const segRule = RAPIER.CoefficientCombineRule.Min;
    for (let i = 0; i < 3; i++) {
      this.tipColliders[i].setFriction(friction);
      this.tipColliders[i].setFrictionCombineRule(tipRule);
      const cols = this.prongColliders[i];
      for (let s = 0; s < cols.length - 1; s++) {
        const segMu = lowSlideMode ? friction : s === 3 ? 0.22 : 0.14;
        cols[s].setFriction(segMu);
        cols[s].setFrictionCombineRule(segRule);
      }
    }
  }

  /**
   * Toggle physical collisions between the claw assembly (hub + 3 prongs) and plushies.
   * Used exclusively during the animated R-key ceiling pour so falling plushies do not
   * bounce off the parked/returning claw mechanism; always restored to true once pour completes.
   */
  public setPlushCollisionEnabled(enabled: boolean): void {
    const hubGroups = enabled
      ? GROUPS_HUB
      : makeCollisionGroups(GROUPS_HUB >>> 16, (GROUPS_HUB & 0xffff) & ~CG_PLUSH);
    const prongGroups = enabled
      ? GROUPS_PRONG
      : makeCollisionGroups(GROUPS_PRONG >>> 16, (GROUPS_PRONG & 0xffff) & ~CG_PLUSH);
    this.hubCollider.setCollisionGroups(hubGroups);
    for (let i = 0; i < 3; i++) {
      for (const col of this.prongColliders[i]) {
        col.setCollisionGroups(prongGroups);
      }
    }
  }

  /**
   * Advances the kinematic hub cleanly via setNextKinematicTranslation / Rotation
   * so Rapier derives exact linear & angular velocities for contacts and friction.
   */
  public setNextHubPose(
    pos: { x: number; y: number; z: number },
    quat: { x: number; y: number; z: number; w: number }
  ): void {
    this.hubBody.setNextKinematicTranslation(pos);
    this.hubBody.setNextKinematicRotation(quat);
    for (let i = 0; i < 3; i++) {
      this.prongBodies[i].wakeUp();
    }
  }

  /**
   * Hard-resets hub and all 3 prong rigid bodies to an exact pose (ONLY for scene reset / teleport setup).
   */
  public resetPose(
    hubPos: { x: number; y: number; z: number },
    hubQuat: { x: number; y: number; z: number; w: number },
    prongAngle = PRONG_IDLE_ANGLE
  ): void {
    this.hubBody.setTranslation(hubPos, true);
    this.hubBody.setRotation(hubQuat, true);
    this.hubBody.setNextKinematicTranslation(hubPos);
    this.hubBody.setNextKinematicRotation(hubQuat);

    const qHub = tmpQ2.set(hubQuat.x, hubQuat.y, hubQuat.z, hubQuat.w);
    for (let i = 0; i < 3; i++) {
      const a = this.hingeAnchorsLocal[i];
      const ax = this.hingeAxesLocal[i];
      tmpV1.set(a.x, a.y, a.z).applyQuaternion(qHub);
      tmpDir.set(ax.x, ax.y, ax.z).normalize();
      tmpQ1.setFromAxisAngle(tmpDir, prongAngle);
      tmpQRel.copy(qHub).multiply(tmpQ1);

      const pb = this.prongBodies[i];
      pb.setTranslation(
        { x: hubPos.x + tmpV1.x, y: hubPos.y + tmpV1.y, z: hubPos.z + tmpV1.z },
        true
      );
      pb.setRotation(
        { x: tmpQRel.x, y: tmpQRel.y, z: tmpQRel.z, w: tmpQRel.w },
        true
      );
      pb.setLinvel({ x: 0, y: 0, z: 0 }, true);
      pb.setAngvel({ x: 0, y: 0, z: 0 }, true);
      pb.wakeUp();
    }
    this.lastProngContactForce = [0, 0, 0];
    this.prongClutchCooldown = [0, 0, 0];
    this.setOuterLimit(PRONG_MAX_LIMIT_ANGLE);
    this.setMotorTargets(
      [prongAngle, prongAngle, prongAngle],
      BASE_CLAW_MOTOR_MAX_TORQUE
    );
  }

  /**
   * Adjusts the outer mechanical collar stop of the 3 revolute joints (always inside [PRONG_MIN_LIMIT_ANGLE, PRONG_MAX_LIMIT_ANGLE]).
   * Real UFO catchers have a lowered-mode collar stop (~0.48 rad) so descending prongs cannot over-splay behind neighbors.
   */
  public setOuterLimit(maxRad: number): void {
    const clampedMax = Math.max(
      PRONG_MIN_LIMIT_ANGLE + 0.1,
      Math.min(PRONG_MAX_LIMIT_ANGLE, maxRad)
    );
    for (let i = 0; i < 3; i++) {
      this.prongJoints[i].setLimits(PRONG_MIN_LIMIT_ANGLE, clampedMax);
    }
  }

  /**
   * Configures all 3 revolute motors with target angle (rad) and torque limit.
   */
  public setMotorTargets(
    targets: [number, number, number],
    maxTorque: number,
    stiffness = CLAW_MOTOR_STIFFNESS,
    damping = CLAW_MOTOR_DAMPING
  ): void {
    this.lastMotorMaxTorque = Math.max(10, maxTorque);
    const currentAngles = this.readProngAngles();
    for (let i = 0; i < 3; i++) {
      const clamped = Math.max(
        PRONG_MIN_LIMIT_ANGLE,
        Math.min(PRONG_MAX_LIMIT_ANGLE, targets[i])
      );
      // Inner mechanical stop taper: when closing past -0.015 rad (empty/tiny appendage pinch),
      // gently taper motor torque toward 20% so thin ears/tails are never watermelon-seeded while
      // real plushies (angle >= 0.02 rad, including slender Nebula Unicorn) still receive 100% closing force.
      let prongTorque = this.lastMotorMaxTorque;
      let prongStiff = stiffness;
      let prongTarget = clamped;
      if (clamped < currentAngles[i] && currentAngles[i] < -0.015) {
        const t = Math.min(1, (-0.015 - currentAngles[i]) / 0.105);
        prongTorque = this.lastMotorMaxTorque * (1.0 - 0.8 * t);
      }
      // Mechanical overload slip-clutch: if a single prong jams into a concave plushie notch
      // (contact force > 1200), yield torque/stiffness for 2 substeps so it releases cleanly
      // instead of firing the rigid body at explosion speeds.
      if (this.lastProngContactForce[i] > 980 && clamped < currentAngles[i]) {
        this.prongClutchCooldown[i] = 2;
      }
      if (this.prongClutchCooldown[i] > 0 && clamped < currentAngles[i]) {
        this.prongClutchCooldown[i]--;
        prongTorque *= 0.15;
        prongStiff *= 0.15;
        prongTarget = Math.min(PRONG_MAX_LIMIT_ANGLE, currentAngles[i] + 0.08);
      }
      this.prongJoints[i].configureMotorPosition(prongTarget, prongStiff, damping);
      this.prongJoints[i].setMotorMaxForce(Math.max(10, prongTorque));
    }
  }

  /**
   * Reads actual physical revolute joint angles [a0, a1, a2] directly from Rapier rigid bodies.
   */
  public readProngAngles(): [number, number, number] {
    const hr = this.hubBody.rotation();
    tmpQ1.set(hr.x, hr.y, hr.z, hr.w).invert();
    const out: [number, number, number] = [0, 0, 0];

    for (let i = 0; i < 3; i++) {
      const pr = this.prongBodies[i].rotation();
      tmpQ2.set(pr.x, pr.y, pr.z, pr.w);
      tmpQRel.copy(tmpQ1).multiply(tmpQ2);
      if (tmpQRel.w < 0) {
        tmpQRel.x = -tmpQRel.x;
        tmpQRel.y = -tmpQRel.y;
        tmpQRel.z = -tmpQRel.z;
        tmpQRel.w = -tmpQRel.w;
      }
      const ax = this.hingeAxesLocal[i];
      const sinHalf =
        tmpQRel.x * ax.x + tmpQRel.y * ax.y + tmpQRel.z * ax.z;
      out[i] = 2 * Math.atan2(sinHalf, tmpQRel.w);
    }
    return out;
  }

  /**
   * Reads signed angular velocities (rad/s) around each prong's revolute hinge axis.
   */
  public readProngAngularVelocities(): [number, number, number] {
    const hr = this.hubBody.rotation();
    const hw = this.hubBody.angvel();
    tmpQ1.set(hr.x, hr.y, hr.z, hr.w);
    const out: [number, number, number] = [0, 0, 0];

    for (let i = 0; i < 3; i++) {
      const pw = this.prongBodies[i].angvel();
      const ax = this.hingeAxesLocal[i];
      tmpDir.set(ax.x, ax.y, ax.z).applyQuaternion(tmpQ1);
      out[i] =
        (pw.x - hw.x) * tmpDir.x +
        (pw.y - hw.y) * tmpDir.y +
        (pw.z - hw.z) * tmpDir.z;
    }
    return out;
  }

  public getProngTipWorldPosition(prongIndex: number): { x: number; y: number; z: number } {
    const pb = this.prongBodies[prongIndex];
    const p = pb.translation();
    const r = pb.rotation();
    tmpQ1.set(r.x, r.y, r.z, r.w);
    tmpV1.copy(this.tipLocalPositions[prongIndex]).applyQuaternion(tmpQ1);
    return { x: p.x + tmpV1.x, y: p.y + tmpV1.y, z: p.z + tmpV1.z };
  }

  /**
   * Returns exact world Y of the lowest point across all 3 rubber prong tips.
   */
  public getLowestProngTipY(): number {
    const padHalfExtent = (UNSCALED_TIP_RADIUS + UNSCALED_TIP_HALF_H * 0.65) * CLAW_SCALE;
    let lowest = Infinity;
    for (let i = 0; i < 3; i++) {
      const tip = this.getProngTipWorldPosition(i);
      const bottomY = tip.y - padHalfExtent;
      if (bottomY < lowest) lowest = bottomY;
    }
    return lowest;
  }

  /**
   * Sweeps hub ball and 3 prong tip balls straight downward via castShape to detect
   * proximity to plushies or floor within maxDist (used for LOWERING pre-slowdown).
   */
  public predictLoweringDistance(maxDist = 2.0): number {
    let minToi = maxDist;
    const hp = this.hubBody.translation();
    const hr = this.hubBody.rotation();
    const hubHit = this.world.castShape(
      { x: hp.x, y: hp.y + 0.05, z: hp.z },
      hr,
      { x: 0, y: -1, z: 0 },
      this.hubCastBall,
      0.0,
      maxDist,
      true,
      undefined,
      SURFACE_CAST_FILTER,
      this.hubCollider,
      this.hubBody
    );
    if (hubHit && hubHit.time_of_impact < minToi) {
      minToi = hubHit.time_of_impact;
    }

    for (let i = 0; i < 3; i++) {
      const tip = this.getProngTipWorldPosition(i);
      const tipHit = this.world.castShape(
        tip,
        { x: 0, y: 0, z: 0, w: 1 },
        { x: 0, y: -1, z: 0 },
        this.tipCastBall,
        0.0,
        minToi,
        true,
        undefined,
        SURFACE_CAST_FILTER,
        this.tipColliders[i],
        this.prongBodies[i]
      );
      if (tipHit && tipHit.time_of_impact < minToi) {
        minToi = tipHit.time_of_impact;
      }
    }
    return minToi;
  }

  /**
   * Collects exact per-substep contact manifolds and solver impulses for the hub & all 3 prongs.
   */
  public collectStepContacts(
    colliderToPlush: Map<number, ManagedPlushRecord>,
    dt: number
  ): ClawStepContacts {
    let hubTouchingAny = false;
    let hubTouchingPlush = false;
    let upperNeckUpwardHit = false;
    let upwardSupportForce = 0;
    let upwardStaticForce = 0;
    let upwardPlushForce = 0;
    const prongUpForce: [number, number, number] = [0, 0, 0];
    const prongTotalForce: [number, number, number] = [0, 0, 0];
    let horizontalReactionX = 0;
    let horizontalReactionZ = 0;
    let maxProngPenetrationCm = 0;

    const contactingPlushIds = new Set<string>();
    const contactAgg = new Map<
      string,
      {
        prongIndex: number;
        record: ManagedPlushRecord;
        sumForce: number;
        wx: number;
        wy: number;
        wz: number;
        nx: number;
        ny: number;
        nz: number;
        weightSum: number;
        maxPen: number;
        isTipRegion: boolean;
      }
    >();

    const invDt = 1 / Math.max(1e-5, dt);

    // 1) Hub contacts
    this.world.contactPairsWith(this.hubCollider, (otherCol) => {
      if (this.isClawCollider(otherCol.handle)) return;
      const plushRec = colliderToPlush.get(otherCol.handle);
      this.world.contactPair(this.hubCollider, otherCol, (m, flipped) => {
        const nSol = m.numSolverContacts();
        const nGeo = m.numContacts();
        if (nSol === 0 && nGeo === 0) return;

        // Verify actual contact (not broadphase margin only)
        let hasActiveContact = false;
        let totalImpulse = 0;
        for (let k = 0; k < nSol; k++) {
          const imp = m.contactImpulse(k);
          const dist = m.solverContactDist(k);
          if (imp > 0.001 || dist <= 0.04) hasActiveContact = true;
          totalImpulse += imp;
        }
        if (!hasActiveContact) {
          for (let k = 0; k < nGeo; k++) {
            if (m.contactDist(k) <= 0.02) {
              hasActiveContact = true;
              break;
            }
          }
        }
        if (!hasActiveContact) return;

        hubTouchingAny = true;
        if (plushRec) hubTouchingPlush = true;

        const n = m.normal();
        const dirToClaw = flipped ? 1 : -1;
        const nClawX = n.x * dirToClaw;
        const nClawY = n.y * dirToClaw;
        const nClawZ = n.z * dirToClaw;
        const force = totalImpulse * invDt;

        if (nClawY > 0.15) {
          const upF = nClawY * force;
          upwardSupportForce += upF;
          if (plushRec) upwardPlushForce += upF;
          else upwardStaticForce += upF;
        }
        horizontalReactionX += nClawX * force;
        horizontalReactionZ += nClawZ * force;
      });
    });

    // 2) Prong contacts across all 3 prongs
    for (let i = 0; i < 3; i++) {
      for (const prongCol of this.prongColliders[i]) {
        const isTip = this.tipRegionHandles.has(prongCol.handle);
        const isUpperNeck = this.upperNeckHandles.has(prongCol.handle);
        this.world.contactPairsWith(prongCol, (otherCol) => {
          if (this.isClawCollider(otherCol.handle)) return;
          const plushRec = colliderToPlush.get(otherCol.handle);

          this.world.contactPair(prongCol, otherCol, (m, flipped) => {
            const nSol = m.numSolverContacts();
            const nGeo = m.numContacts();
            if (nSol === 0 && nGeo === 0) return;

            let pairPen = 0;
            for (let k = 0; k < nGeo; k++) {
              const d = m.contactDist(k);
              if (d < 0 && -d > pairPen) pairPen = -d;
            }
            if (pairPen > maxProngPenetrationCm) {
              maxProngPenetrationCm = pairPen;
            }

            let totalImpulse = 0;
            let px = 0;
            let py = 0;
            let pz = 0;
            let ptWeightSum = 0;
            let hasCloseContact = pairPen > 0;

            for (let k = 0; k < nSol; k++) {
              const imp = m.contactImpulse(k);
              const dist = m.solverContactDist(k);
              if (imp > 0.001 || dist <= 0.04) hasCloseContact = true;
              const w = Math.max(0.01, imp);
              const pt = m.solverContactPoint(k);
              if (pt) {
                px += pt.x * w;
                py += pt.y * w;
                pz += pt.z * w;
                ptWeightSum += w;
              }
              totalImpulse += imp;
            }

            if (!hasCloseContact) return;

            const n = m.normal();
            const dirToClaw = flipped ? 1 : -1;
            const nClawX = n.x * dirToClaw;
            const nClawY = n.y * dirToClaw;
            const nClawZ = n.z * dirToClaw;
            const force = totalImpulse * invDt;
            prongTotalForce[i] += force;

            if (nClawY > 0.15) {
              const upF = nClawY * force;
              upwardSupportForce += upF;
              prongUpForce[i] += upF;
              if (plushRec) upwardPlushForce += upF;
              else upwardStaticForce += upF;
              if (isUpperNeck && nClawY > 0.32 && force > 120) {
                upperNeckUpwardHit = true;
              }
            }
            horizontalReactionX += nClawX * force;
            horizontalReactionZ += nClawZ * force;

            if (plushRec && !plushRec.captured && !plushRec.disabledInShaft) {
              contactingPlushIds.add(plushRec.instanceId);
              const key = `${i}:${plushRec.instanceId}`;
              const w = Math.max(0.5, force);
              const wptX = ptWeightSum > 0 ? px / ptWeightSum : plushRec.body.worldCom().x;
              const wptY = ptWeightSum > 0 ? py / ptWeightSum : plushRec.body.worldCom().y;
              const wptZ = ptWeightSum > 0 ? pz / ptWeightSum : plushRec.body.worldCom().z;

              // Normal pointing FROM prong INTO plushie = -nClaw
              const nPlushX = -nClawX;
              const nPlushY = -nClawY;
              const nPlushZ = -nClawZ;

              const existing = contactAgg.get(key);
              if (!existing) {
                contactAgg.set(key, {
                  prongIndex: i,
                  record: plushRec,
                  sumForce: force,
                  wx: wptX * w,
                  wy: wptY * w,
                  wz: wptZ * w,
                  nx: nPlushX * w,
                  ny: nPlushY * w,
                  nz: nPlushZ * w,
                  weightSum: w,
                  maxPen: pairPen,
                  isTipRegion: isTip,
                });
              } else {
                existing.sumForce += force;
                existing.wx += wptX * w;
                existing.wy += wptY * w;
                existing.wz += wptZ * w;
                existing.nx += nPlushX * w;
                existing.ny += nPlushY * w;
                existing.nz += nPlushZ * w;
                existing.weightSum += w;
                if (pairPen > existing.maxPen) existing.maxPen = pairPen;
                if (isTip) existing.isTipRegion = true;
              }
            }
          });
        });
      }
    }

    const prongPlushContacts: ProngPlushContact[] = [];
    for (const agg of contactAgg.values()) {
      const invW = 1 / Math.max(1e-5, agg.weightSum);
      const nx = agg.nx * invW;
      const ny = agg.ny * invW;
      const nz = agg.nz * invW;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      prongPlushContacts.push({
        prongIndex: agg.prongIndex,
        instanceId: agg.record.instanceId,
        record: agg.record,
        worldPoint: {
          x: agg.wx * invW,
          y: agg.wy * invW,
          z: agg.wz * invW,
        },
        normalOnPlush: {
          x: nx / nLen,
          y: ny / nLen,
          z: nz / nLen,
        },
        normalForce: agg.sumForce,
        maxPenetrationCm: agg.maxPen,
        isTipRegion: agg.isTipRegion,
      });
    }

    const prongsWithUpwardSupport =
      (prongUpForce[0] > 120 ? 1 : 0) +
      (prongUpForce[1] > 120 ? 1 : 0) +
      (prongUpForce[2] > 120 ? 1 : 0);

    this.lastProngContactForce = prongTotalForce;
    return {
      hubTouchingAny,
      hubTouchingPlush,
      upperNeckUpwardHit,
      upwardSupportForce,
      upwardStaticForce,
      upwardPlushForce,
      prongsWithUpwardSupport,
      horizontalReactionX,
      horizontalReactionZ,
      maxProngPenetrationCm,
      prongPlushContacts,
      contactingPlushIds,
    };
  }
}
