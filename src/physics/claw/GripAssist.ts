import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import {
  GRAVITY_Y,
  PLUSH_SCALE,
  type GripPresetConfig,
} from '../PhysicsConfig';
import type { ManagedPlushRecord } from '../PhysicsProbe';
import { PLUSH_CATALOG } from '../plush/PlushCatalog';
import {
  BASE_CLAW_MOTOR_MAX_TORQUE,
  PRONG_TIP_LEVER_ARM_CM,
  type ClawRig,
  type ProngPlushContact,
} from './ClawRig';

interface AnchorEntry {
  key: string;
  prongIndex: number;
  instanceId: string;
  record: ManagedPlushRecord;
  contactSteps: number;
  lostSteps: number;
  anchorActive: boolean;
  localProngAnchor: THREE.Vector3;
  localPlushAnchor: THREE.Vector3;
  lastNormalOnPlush: THREE.Vector3;
  smoothedNormalForce: number;
  isTipRegion: boolean;
}

export interface GripTelemetry {
  /** Active plush instanceIds currently held/engaged by the claw (>= 2 prongs or active grip) */
  heldInstanceIds: string[];
  /** Primary gripped plushie (highest vertical grip margin) */
  primaryHeldInstanceId: string | null;
  /** Dimensionless vertical support ratio: sum(vertical capacity) / (m*(g+|a|)) */
  gripMargin: number;
  /** Derived grab quality telemetry from physical gripMargin */
  grabQuality: 'none' | 'solid' | 'unstable' | 'miss';
  /** Number of active tangential friction anchors */
  activeAnchorCount: number;
  /** Total mass of plushies currently supported by the claw (for pendulum load coupling) */
  supportedLoadMass: number;
  /** Distinct prong count touching the primary target */
  primaryProngCount: number;
}

const ASSIST_SPRING_K = 1250.0;
const ASSIST_DAMPER_C = 16.0;
const MAX_SINGLE_STEP_IMPULSE = 4.8;

const tmpQ = new THREE.Quaternion();
const tmpQInv = new THREE.Quaternion();
const tmpP = new THREE.Vector3();
const tmpWp = new THREE.Vector3();
const tmpWb = new THREE.Vector3();
const tmpD = new THREE.Vector3();
const tmpDTan = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const tmpVp = new THREE.Vector3();
const tmpVb = new THREE.Vector3();
const tmpVRel = new THREE.Vector3();
const tmpVRelTan = new THREE.Vector3();
const tmpF = new THREE.Vector3();
const tmpR = new THREE.Vector3();

function worldToLocalPoint(
  body: RAPIER.RigidBody,
  worldPt: { x: number; y: number; z: number },
  out: THREE.Vector3
): THREE.Vector3 {
  const t = body.translation();
  const r = body.rotation();
  tmpQInv.set(r.x, r.y, r.z, r.w).invert();
  out.set(worldPt.x - t.x, worldPt.y - t.y, worldPt.z - t.z).applyQuaternion(tmpQInv);
  return out;
}

function localToWorldPoint(
  body: RAPIER.RigidBody,
  localPt: THREE.Vector3,
  out: THREE.Vector3
): THREE.Vector3 {
  const t = body.translation();
  const r = body.rotation();
  tmpQ.set(r.x, r.y, r.z, r.w);
  out.copy(localPt).applyQuaternion(tmpQ);
  out.x += t.x;
  out.y += t.y;
  out.z += t.z;
  return out;
}

function velocityAtWorldPoint(
  body: RAPIER.RigidBody,
  worldPt: THREE.Vector3,
  out: THREE.Vector3
): THREE.Vector3 {
  const v = body.linvel();
  const w = body.angvel();
  const com = body.worldCom();
  tmpR.set(worldPt.x - com.x, worldPt.y - com.y, worldPt.z - com.z);
  // v + w x r
  out.set(
    v.x + (w.y * tmpR.z - w.z * tmpR.y),
    v.y + (w.z * tmpR.x - w.x * tmpR.z),
    v.z + (w.x * tmpR.y - w.y * tmpR.x)
  );
  return out;
}

/**
 * Physically-bounded tangential static-friction anchor model (§5.7).
 * Models plush fabric compression / mechanical indentation at prong tips while strictly
 * respecting Coulomb force caps (F_cap = mu_assist * N_i) and kinetic slip yielding.
 * Never overrides rigid body velocities or positions; applies equal & opposite impulses only.
 */
export class GripAssist {
  private readonly anchors = new Map<string, AnchorEntry>();

  public clearAll(): void {
    this.anchors.clear();
  }

  public getActiveAnchorCount(): number {
    let count = 0;
    for (const a of this.anchors.values()) {
      if (a.anchorActive) count++;
    }
    return count;
  }

  /**
   * Updates tangential static-friction anchors for all current (prong, plush) contact pairs,
   * applies bounded equal-and-opposite impulses, and returns live grip telemetry.
   */
  public step(
    rig: ClawRig,
    contacts: ProngPlushContact[],
    preset: GripPresetConfig,
    enabled: boolean,
    hubVerticalAccel: number,
    dt: number
  ): GripTelemetry {
    if (!enabled) {
      this.anchors.clear();
      return {
        heldInstanceIds: [],
        primaryHeldInstanceId: null,
        gripMargin: 0,
        grabQuality: 'none',
        activeAnchorCount: 0,
        supportedLoadMass: 0,
        primaryProngCount: 0,
      };
    }

    const seenKeys = new Set<string>();
    // Cap smoothedNormalForce at the claw's structural grab normal-force ceiling (prevents impact spikes
    // from inflating fCap, while preserving real self-wedging normal force during top-relax RETURNING!).
    const maxTipNormal =
      (BASE_CLAW_MOTOR_MAX_TORQUE * preset.motorMaxForceScale) /
      PRONG_TIP_LEVER_ARM_CM;

    // 1) Update / establish per-(prong, plush) persistent contact anchor records
    for (const c of contacts) {
      if (c.record.captured || c.record.disabledInShaft) continue;
      const key = `${c.prongIndex}:${c.instanceId}`;
      seenKeys.add(key);

      let entry = this.anchors.get(key);
      if (!entry) {
        entry = {
          key,
          prongIndex: c.prongIndex,
          instanceId: c.instanceId,
          record: c.record,
          contactSteps: 1,
          lostSteps: 0,
          anchorActive: false,
          localProngAnchor: new THREE.Vector3(),
          localPlushAnchor: new THREE.Vector3(),
          lastNormalOnPlush: new THREE.Vector3(
            c.normalOnPlush.x,
            c.normalOnPlush.y,
            c.normalOnPlush.z
          ),
          smoothedNormalForce: Math.min(c.normalForce, maxTipNormal),
          isTipRegion: c.isTipRegion,
        };
        this.anchors.set(key, entry);
      } else {
        entry.contactSteps++;
        entry.lostSteps = 0;
        entry.lastNormalOnPlush.set(
          c.normalOnPlush.x,
          c.normalOnPlush.y,
          c.normalOnPlush.z
        );
        entry.isTipRegion = entry.isTipRegion || c.isTipRegion;
        const clampedN = Math.min(c.normalForce, maxTipNormal);
        entry.smoothedNormalForce =
          entry.smoothedNormalForce * 0.65 + clampedN * 0.35;
      }

      // Establish anchor once contact has persisted for >= 2 substeps
      if (!entry.anchorActive && entry.contactSteps >= 2) {
        const prongBody = rig.prongBodies[c.prongIndex];
        worldToLocalPoint(prongBody, c.worldPoint, entry.localProngAnchor);
        worldToLocalPoint(c.record.body, c.worldPoint, entry.localPlushAnchor);
        entry.anchorActive = true;
      }
    }

    // 2) Decay / delete anchors whose contact broke for > 3 consecutive substeps (~25 ms grace against solver chatter)
    for (const [key, entry] of this.anchors) {
      if (entry.record.captured || entry.record.disabledInShaft) {
        this.anchors.delete(key);
        continue;
      }
      if (!seenKeys.has(key)) {
        entry.lostSteps++;
        entry.smoothedNormalForce *= 0.72;
        if (entry.lostSteps > 3) {
          this.anchors.delete(key);
        }
      }
    }

    // 2.5) Compute per-plushie physical 3-prong force-closure & rotation-invariant 3D grasp-to-COM
    // moment arm (|| centroid(plushAnchor_i) - worldCom ||) using persistent contact anchors.
    // - Centered 3-prong torso wrap => anchors surround COM => dGrasp ~ 0.3–0.65 cm (stable!)
    // - Off-center head/hip/ear/foot grip => anchors cluster on one extremity => dGrasp ~ 1.1–2.4 cm
    //   even when the plushie dangles vertically beneath the claw during RETURNING!
    const prongStatsByPlush = new Map<
      string,
      {
        record: ManagedPlushRecord;
        prongs: Set<number>;
        sumNx: number;
        sumNz: number;
        sumAx: number;
        sumAy: number;
        sumAz: number;
        anchorCount: number;
        count: number;
      }
    >();
    for (const entry of this.anchors.values()) {
      let st = prongStatsByPlush.get(entry.instanceId);
      if (!st) {
        st = {
          record: entry.record,
          prongs: new Set<number>(),
          sumNx: 0,
          sumNz: 0,
          sumAx: 0,
          sumAy: 0,
          sumAz: 0,
          anchorCount: 0,
          count: 0,
        };
        prongStatsByPlush.set(entry.instanceId, st);
      }
      st.prongs.add(entry.prongIndex);
      const hLen = Math.hypot(entry.lastNormalOnPlush.x, entry.lastNormalOnPlush.z);
      if (hLen > 0.05) {
        st.sumNx += entry.lastNormalOnPlush.x / hLen;
        st.sumNz += entry.lastNormalOnPlush.z / hLen;
      }
      if (entry.anchorActive) {
        localToWorldPoint(entry.record.body, entry.localPlushAnchor, tmpWb);
        st.sumAx += tmpWb.x;
        st.sumAy += tmpWb.y;
        st.sumAz += tmpWb.z;
        st.anchorCount++;
      }
      st.count++;
    }

    const hp = rig.hubBody.translation();
    const hq = rig.hubBody.rotation();
    tmpQ.set(hq.x, hq.y, hq.z, hq.w);
    // Unit downward symmetry axis of the tilted claw pendulum in world space
    const axisDown = tmpVp.set(0, -1, 0).applyQuaternion(tmpQ);
    const t0 = rig.getProngTipWorldPosition(0);
    const t1 = rig.getProngTipWorldPosition(1);
    const t2 = rig.getProngTipWorldPosition(2);
    const gripCenterX = (t0.x + t1.x + t2.x) / 3;
    const gripCenterY = (t0.y + t1.y + t2.y) / 3;
    const gripCenterZ = (t0.z + t1.z + t2.z) / 3;

    const pinchEfficiencyByPlush = new Map<string, number>();
    for (const [id, st] of prongStatsByPlush) {
      const nProngs = st.prongs.size;
      const closure =
        st.count > 0
          ? Math.max(0, 1 - Math.hypot(st.sumNx, st.sumNz) / st.count)
          : 0;
      const com = st.record.body.worldCom();
      const spec = PLUSH_CATALOG[st.record.speciesId];
      // True 3D perpendicular distance from the claw's tilted symmetry axis to the plushie COM
      // (cannot be fooled when an off-center plushie deflects one prong outward!)
      const relX = com.x - hp.x;
      const relY = com.y - hp.y;
      const relZ = com.z - hp.z;
      const proj = relX * axisDown.x + relY * axisDown.y + relZ * axisDown.z;
      const perpX = relX - axisDown.x * proj;
      const perpY = relY - axisDown.y * proj;
      const perpZ = relZ - axisDown.z * proj;
      const dxzHubAxis = Math.hypot(perpX, perpY, perpZ);

      const refRadius = Math.max(
        0.58,
        Math.min(0.68, spec.bodyRadius * PLUSH_SCALE * 0.415)
      );
      const ax = st.anchorCount > 0 ? st.sumAx / st.anchorCount : gripCenterX;
      const ay = st.anchorCount > 0 ? st.sumAy / st.anchorCount : gripCenterY;
      const az = st.anchorCount > 0 ? st.sumAz / st.anchorCount : gripCenterZ;
      const dxzAnchor = Math.hypot(ax - com.x, az - com.z);
      const dxz = Math.max(dxzAnchor, dxzHubAxis);
      const aboveCom = Math.max(0, ay - com.y - 0.45);
      const dGrasp = Math.hypot(dxz, aboveCom);
      const r = dGrasp / refRadius;
      const r2 = r * r;
      const r4 = r2 * r2;
      const eccFactor = 1 / (1 + r4 * r4);

      // Force-closure static indentation works for 3-prong wraps AND opposing 2-prong waist pinches.
      // Note: two prongs on a 120-deg claw have geometric max closure = 1 - ||u0+u1||/2 = 0.50,
      // so scale 2-prong closure to [0, 0.85] (while 6th-power dGrasp cone rejects off-center wedges!).
      const prongBase = nProngs >= 3 ? 1.0 : nProngs === 2 ? 0.85 : 0.0;
      const closureWeight =
        nProngs >= 3
          ? 0.25 + 0.75 * closure
          : Math.min(0.85, closure * 1.5);
      pinchEfficiencyByPlush.set(id, prongBase * closureWeight * eccFactor);
    }

    // 3) Compute bounded tangential anchor spring impulses & grip capacity per plushie
    const capacityByPlush = new Map<
      string,
      { record: ManagedPlushRecord; vertCap: number; prongs: Set<number> }
    >();
    let activeAnchorCount = 0;

    for (const entry of this.anchors.values()) {
      if (!entry.anchorActive) continue;
      const prongBody = rig.prongBodies[entry.prongIndex];
      const plushBody = entry.record.body;

      const pinchFactor = pinchEfficiencyByPlush.get(entry.instanceId) ?? 0.08;
      const regionScale = entry.isTipRegion ? 1.0 : 0.35;
      const nEff = Math.min(entry.smoothedNormalForce, maxTipNormal);
      const fCap = preset.muAssist * regionScale * pinchFactor * nEff;

      // Record vertical support capacity for gripMargin telemetry
      let capEntry = capacityByPlush.get(entry.instanceId);
      if (!capEntry) {
        capEntry = {
          record: entry.record,
          vertCap: 0,
          prongs: new Set<number>(),
        };
        capacityByPlush.set(entry.instanceId, capEntry);
      }
      capEntry.prongs.add(entry.prongIndex);
      const ny = entry.lastNormalOnPlush.y;
      const horizNormalFrac = Math.sqrt(Math.max(0, 1 - ny * ny));
      const baseTipMu = entry.isTipRegion ? preset.tipFriction : preset.tipFriction * 0.65;
      const vertFriction =
        (baseTipMu * pinchFactor + preset.muAssist * regionScale * pinchFactor) *
        nEff *
        horizNormalFrac;
      const upwardCradle = Math.max(0, ny) * nEff;
      capEntry.vertCap += vertFriction + upwardCradle;

      if (fCap <= 0.5) continue;
      activeAnchorCount++;

      localToWorldPoint(prongBody, entry.localProngAnchor, tmpWp);
      localToWorldPoint(plushBody, entry.localPlushAnchor, tmpWb);

      // Displacement from plush anchor toward prong anchor, projected onto tangent plane
      tmpD.subVectors(tmpWp, tmpWb);
      tmpN.copy(entry.lastNormalOnPlush);
      const dDotN = tmpD.dot(tmpN);
      tmpDTan.copy(tmpD).addScaledVector(tmpN, -dDotN);

      // Relative tangential velocity (plush - prong)
      velocityAtWorldPoint(prongBody, tmpWp, tmpVp);
      velocityAtWorldPoint(plushBody, tmpWb, tmpVb);
      tmpVRel.subVectors(tmpVb, tmpVp);
      const vDotN = tmpVRel.dot(tmpN);
      tmpVRelTan.copy(tmpVRel).addScaledVector(tmpN, -vDotN);

      // F_raw = k * d_tan - c * v_rel_tan, clamped strictly to Coulomb cap |F| <= F_cap
      tmpF
        .copy(tmpDTan)
        .multiplyScalar(ASSIST_SPRING_K)
        .addScaledVector(tmpVRelTan, -ASSIST_DAMPER_C);

      const fMag = tmpF.length();
      if (fMag > fCap) {
        tmpF.multiplyScalar(fCap / fMag);
      }

      // Static -> kinetic slip yield: slide plush anchor whenever k * |d_tan| > F_cap
      const dTanLen = tmpDTan.length();
      if (ASSIST_SPRING_K * dTanLen > fCap && dTanLen > 1e-4) {
        const yieldScale = fCap / (ASSIST_SPRING_K * dTanLen);
        tmpP.copy(tmpWp).addScaledVector(tmpDTan, -yieldScale);
        worldToLocalPoint(plushBody, tmpP, entry.localPlushAnchor);
      }

      // Apply equal & opposite bounded impulses at world anchor points (Newton's 3rd law:
      // downward load on outward prong tip naturally self-tightens centered curved prongs!)
      let impX = tmpF.x * dt;
      let impY = tmpF.y * dt;
      let impZ = tmpF.z * dt;
      const impMag = Math.hypot(impX, impY, impZ);
      if (impMag > MAX_SINGLE_STEP_IMPULSE) {
        const sc = MAX_SINGLE_STEP_IMPULSE / impMag;
        impX *= sc;
        impY *= sc;
        impZ *= sc;
      }

      if (impMag > 1e-5) {
        plushBody.applyImpulseAtPoint(
          { x: impX, y: impY, z: impZ },
          { x: tmpWb.x, y: tmpWb.y, z: tmpWb.z },
          true
        );
        prongBody.applyImpulseAtPoint(
          { x: -impX, y: -impY, z: -impZ },
          { x: tmpWp.x, y: tmpWp.y, z: tmpWp.z },
          true
        );
      }
    }

    // 4) Derive gripMargin, grabQuality, and heldInstanceIds across all engaged plushies
    const effectiveG = Math.abs(GRAVITY_Y) + Math.abs(hubVerticalAccel);
    const heldInstanceIds: string[] = [];
    let primaryHeldInstanceId: string | null = null;
    let bestMargin = 0;
    let primaryProngCount = 0;
    let supportedLoadMass = 0;

    for (const [instanceId, info] of capacityByPlush) {
      const mass = PLUSH_CATALOG[info.record.speciesId].mass;
      const weightLoad = Math.max(1e-3, mass * effectiveG);
      const margin = info.vertCap / weightLoad;
      const prongCount = info.prongs.size;

      if (prongCount >= 2 || margin >= 0.45) {
        heldInstanceIds.push(instanceId);
        supportedLoadMass += mass;
      }
      if (margin > bestMargin) {
        bestMargin = margin;
        primaryHeldInstanceId = instanceId;
        primaryProngCount = prongCount;
      }
    }

    let grabQuality: 'none' | 'solid' | 'unstable' | 'miss' = 'none';
    if (capacityByPlush.size > 0 || contacts.length > 0) {
      if (bestMargin >= 1.25 && primaryProngCount >= 2) {
        grabQuality = 'solid';
      } else if (bestMargin >= 0.9 && primaryProngCount >= 2) {
        grabQuality = 'unstable';
      } else {
        grabQuality = 'miss';
      }
    }

    return {
      heldInstanceIds,
      primaryHeldInstanceId,
      gripMargin: bestMargin,
      grabQuality,
      activeAnchorCount,
      supportedLoadMass,
      primaryProngCount,
    };
  }
}
