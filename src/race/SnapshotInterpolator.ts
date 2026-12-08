import * as THREE from 'three';
import type { ClawSimulationSnapshot } from '../physics/ClawPhysicsWorld';

const tmpQuatCur = new THREE.Quaternion();
const tmpQuatDst = new THREE.Quaternion();

/**
 * Smoothly damps incoming 20Hz online rival snapshots into locked 60/120 FPS
 * visual frames (Vector3 lerp + Quaternion slerp) so the Right Neighbor Bay
 * and 3D Rival Monitor never stutter over network jitter.
 */
export class SnapshotInterpolator {
  private current: ClawSimulationSnapshot | null = null;
  private target: ClawSimulationSnapshot | null = null;

  public reset(): void {
    this.current = null;
    this.target = null;
  }

  public pushTarget(incoming: ClawSimulationSnapshot): void {
    if (!this.current) {
      this.current = structuredClone(incoming);
      this.target = structuredClone(incoming);
      return;
    }
    this.target = incoming;
  }

  public sample(dtSec: number): ClawSimulationSnapshot | null {
    if (!this.current || !this.target) return null;

    const alpha = Math.min(1, 1 - Math.exp(-dtSec * 18));
    const c = this.current;
    const t = this.target;

    c.phase = t.phase;
    c.clawX += (t.clawX - c.clawX) * alpha;
    c.clawZ += (t.clawZ - c.clawZ) * alpha;
    c.cableDrop += (t.cableDrop - c.cableDrop) * alpha;
    c.hubWorldY += (t.hubWorldY - c.hubWorldY) * alpha;
    c.lowestTipY += (t.lowestTipY - c.lowestTipY) * alpha;
    c.surfaceYBelowClaw += (t.surfaceYBelowClaw - c.surfaceYBelowClaw) * alpha;
    if (c.surfaceNormalBelowClaw && t.surfaceNormalBelowClaw) {
      c.surfaceNormalBelowClaw.x +=
        (t.surfaceNormalBelowClaw.x - c.surfaceNormalBelowClaw.x) * alpha;
      c.surfaceNormalBelowClaw.y +=
        (t.surfaceNormalBelowClaw.y - c.surfaceNormalBelowClaw.y) * alpha;
      c.surfaceNormalBelowClaw.z +=
        (t.surfaceNormalBelowClaw.z - c.surfaceNormalBelowClaw.z) * alpha;
    }
    c.swayX += (t.swayX - c.swayX) * alpha;
    c.swayZ += (t.swayZ - c.swayZ) * alpha;
    c.prongAngle += (t.prongAngle - c.prongAngle) * alpha;
    for (let i = 0; i < 3; i++) {
      c.prongAngles[i] += (t.prongAngles[i] - c.prongAngles[i]) * alpha;
    }

    c.heldPlushId = t.heldPlushId;
    c.heldSpeciesId = t.heldSpeciesId;
    c.heldInstanceIds = t.heldInstanceIds;
    c.lastGrabQuality = t.lastGrabQuality;
    c.gripMargin = t.gripMargin;
    c.gripPreset = t.gripPreset;
    c.capturedIds = t.capturedIds;
    c.capturedSpeciesIds = t.capturedSpeciesIds;
    c.totalCaptureCount = t.totalCaptureCount;
    c.dropAttemptCount = t.dropAttemptCount;
    c.lastCapturedId = t.lastCapturedId;
    c.lastCapturedInstanceId = t.lastCapturedInstanceId;
    c.lastCapturedNameCn = t.lastCapturedNameCn;
    c.sleepingCount = t.sleepingCount;
    c.activePlushCount = t.activePlushCount;
    c.pouringActive = t.pouringActive;
    c.pileSeed = t.pileSeed;
    c.layoutHash = t.layoutHash;

    // Rebuild list if plush instance roster changed (e.g., new pile layout)
    if (c.plushStates.length !== t.plushStates.length) {
      c.plushStates = structuredClone(t.plushStates);
      return c;
    }

    const targetMap = new Map(t.plushStates.map((p) => [p.instanceId, p]));
    for (const cp of c.plushStates) {
      const tp = targetMap.get(cp.instanceId);
      if (!tp) continue;
      // Snap immediately on restock teleport (> 8 cm jump while unheld)
      const jump = Math.hypot(
        tp.pos.x - cp.pos.x,
        tp.pos.y - cp.pos.y,
        tp.pos.z - cp.pos.z
      );
      if (jump > 8.0 && !tp.held) {
        cp.pos.x = tp.pos.x;
        cp.pos.y = tp.pos.y;
        cp.pos.z = tp.pos.z;
        cp.quat = { ...tp.quat };
      } else {
        cp.pos.x += (tp.pos.x - cp.pos.x) * alpha;
        cp.pos.y += (tp.pos.y - cp.pos.y) * alpha;
        cp.pos.z += (tp.pos.z - cp.pos.z) * alpha;
        tmpQuatCur.set(cp.quat.x, cp.quat.y, cp.quat.z, cp.quat.w);
        tmpQuatDst.set(tp.quat.x, tp.quat.y, tp.quat.z, tp.quat.w);
        tmpQuatCur.slerp(tmpQuatDst, alpha);
        cp.quat.x = tmpQuatCur.x;
        cp.quat.y = tmpQuatCur.y;
        cp.quat.z = tmpQuatCur.z;
        cp.quat.w = tmpQuatCur.w;
      }
      cp.speed = tp.speed;
      cp.captured = tp.captured;
      cp.held = tp.held;
      cp.sleeping = tp.sleeping;
      cp.liftHeight += (tp.liftHeight - cp.liftHeight) * alpha;
      cp.surfaceY = tp.surfaceY;
    }

    return c;
  }
}
