import type {
  ClawPhase,
  ClawSimulationSnapshot,
  PlushBodyState,
} from '../physics/ClawPhysicsWorld';
import {
  getFloorSurfaceY,
  type PokemonSpeciesId,
} from '../physics/PhysicsConfig';
import type { PileLayout } from '../physics/plush/PileGenerator';
import { PLUSH_CATALOG } from '../physics/plush/PlushCatalog';

export interface PlushRosterEntry {
  index: number;
  instanceId: string;
  speciesId: PokemonSpeciesId;
  nameCn: string;
}

const PHASE_TO_CODE: Record<ClawPhase, number> = {
  IDLE: 0,
  LOWERING: 1,
  GRABBING: 2,
  LIFTING: 3,
  RETURNING: 4,
  RELEASING: 5,
  SCORING: 6,
};

const CODE_TO_PHASE: ClawPhase[] = [
  'IDLE',
  'LOWERING',
  'GRABBING',
  'LIFTING',
  'RETURNING',
  'RELEASING',
  'SCORING',
];

const POS_SCALE = 100; // 0.01 cm resolution (max quantization error <= 0.005 cm)
const QUAT_SCALE = 2000; // 5e-4 step (max quantization error <= 0.0004 << 1e-3)
const ANGLE_SCALE = 10000; // 1e-4 rad
const NORMAL_SCALE = 1000;

export const FLAG_CAPTURED = 1;
export const FLAG_HELD = 2;
export const FLAG_SLEEPING = 4;
export const FLAG_VISIBLE = 8;
export const FLAG_DISABLED_IN_SHAFT = 16;

/**
 * Compact quantized rival state packet (~2.4 KB for 60 plushies, strictly <= 6 KB budget at 20Hz).
 * Plushie transforms are packed strictly by integer index (8 ints per plushie: px,py,pz,qx,qy,qz,qw,flags).
 */
export interface QuantizedRivalSnapshot {
  /** Phase code 0..6 */
  ph: number;
  /** Claw kinematics: [clawX, clawZ, cableDrop, hubY, tipY, surfY, nx, ny, nz, swayX, swayZ, pa0, pa1, pa2] */
  c: number[];
  /** Match/pile counters: [totalCaptureCount, dropAttemptCount, sleepingCount, activePlushCount, pouring, pileSeed] */
  m: number[];
  /** Layout hash */
  h: string;
  /** Held plush integer indices */
  hi: number[];
  /** Flat quantized plush array (8 ints per plushie, ordered by integer index 0..N-1) */
  p: number[];
}

export function buildPlushRosterFromLayout(layout: PileLayout): PlushRosterEntry[] {
  return layout.instances.map((inst, index) => ({
    index,
    instanceId: inst.instanceId,
    speciesId: inst.speciesId,
    nameCn: PLUSH_CATALOG[inst.speciesId]?.nameCn ?? inst.speciesId,
  }));
}

export function buildPlushRosterFromSnapshot(
  snap: ClawSimulationSnapshot
): PlushRosterEntry[] {
  return [...snap.plushStates]
    .sort((a, b) => a.index - b.index)
    .map((p) => ({
      index: p.index,
      instanceId: p.instanceId,
      speciesId: p.speciesId,
      nameCn: p.nameCn,
    }));
}

export function encodeQuantizedSnapshot(
  snap: ClawSimulationSnapshot
): QuantizedRivalSnapshot {
  const n = snap.plushStates.length;
  const p = new Array<number>(n * 8);
  const heldIndices: number[] = [];

  // Ensure canonical index ordering without mutating input snapshot
  let sorted = true;
  for (let i = 0; i < n; i++) {
    if (snap.plushStates[i].index !== i) {
      sorted = false;
      break;
    }
  }
  const ordered = sorted
    ? snap.plushStates
    : [...snap.plushStates].sort((a, b) => a.index - b.index);

  for (let i = 0; i < n; i++) {
    const st = ordered[i];
    const base = i * 8;
    p[base] = Math.round(st.pos.x * POS_SCALE);
    p[base + 1] = Math.round(st.pos.y * POS_SCALE);
    p[base + 2] = Math.round(st.pos.z * POS_SCALE);

    // Canonicalize quaternion hemisphere (qw >= 0) for smoother interpolation
    const sign = st.quat.w < 0 ? -1 : 1;
    p[base + 3] = Math.round(st.quat.x * sign * QUAT_SCALE);
    p[base + 4] = Math.round(st.quat.y * sign * QUAT_SCALE);
    p[base + 5] = Math.round(st.quat.z * sign * QUAT_SCALE);
    p[base + 6] = Math.round(st.quat.w * sign * QUAT_SCALE);

    let flags = 0;
    if (st.captured) flags |= FLAG_CAPTURED;
    if (st.held) {
      flags |= FLAG_HELD;
      heldIndices.push(st.index);
    }
    if (st.sleeping) flags |= FLAG_SLEEPING;
    if (st.visible) flags |= FLAG_VISIBLE;
    if (st.disabledInShaft) flags |= FLAG_DISABLED_IN_SHAFT;
    p[base + 7] = flags;
  }

  const sn = snap.surfaceNormalBelowClaw ?? { x: 0, y: 1, z: 0 };
  return {
    ph: PHASE_TO_CODE[snap.phase] ?? 0,
    c: [
      Math.round(snap.clawX * POS_SCALE),
      Math.round(snap.clawZ * POS_SCALE),
      Math.round(snap.cableDrop * POS_SCALE),
      Math.round(snap.hubWorldY * POS_SCALE),
      Math.round(snap.lowestTipY * POS_SCALE),
      Math.round(snap.surfaceYBelowClaw * POS_SCALE),
      Math.round(sn.x * NORMAL_SCALE),
      Math.round(sn.y * NORMAL_SCALE),
      Math.round(sn.z * NORMAL_SCALE),
      Math.round(snap.swayX * ANGLE_SCALE),
      Math.round(snap.swayZ * ANGLE_SCALE),
      Math.round((snap.prongAngles[0] ?? snap.prongAngle) * ANGLE_SCALE),
      Math.round((snap.prongAngles[1] ?? snap.prongAngle) * ANGLE_SCALE),
      Math.round((snap.prongAngles[2] ?? snap.prongAngle) * ANGLE_SCALE),
    ],
    m: [
      snap.totalCaptureCount,
      snap.dropAttemptCount,
      snap.sleepingCount,
      snap.activePlushCount,
      snap.pouringActive ? 1 : 0,
      snap.pileSeed,
    ],
    h: snap.layoutHash,
    hi: heldIndices,
    p,
  };
}

export function decodeQuantizedSnapshot(
  qSnap: QuantizedRivalSnapshot,
  roster: readonly PlushRosterEntry[]
): ClawSimulationSnapshot {
  const c = qSnap.c;
  const m = qSnap.m;
  const phase: ClawPhase = CODE_TO_PHASE[qSnap.ph] ?? 'IDLE';

  const pa0 = (c[11] ?? 0) / ANGLE_SCALE;
  const pa1 = (c[12] ?? 0) / ANGLE_SCALE;
  const pa2 = (c[13] ?? 0) / ANGLE_SCALE;
  const avgProng = (pa0 + pa1 + pa2) / 3;

  const nx = (c[6] ?? 0) / NORMAL_SCALE;
  const ny = (c[7] ?? NORMAL_SCALE) / NORMAL_SCALE;
  const nz = (c[8] ?? 0) / NORMAL_SCALE;
  const nLen = Math.hypot(nx, ny, nz) || 1;

  const count = Math.min(roster.length, Math.floor(qSnap.p.length / 8));
  const plushStates: PlushBodyState[] = new Array(count);
  const heldInstanceIds: string[] = [];
  const capturedSpeciesSet = new Set<PokemonSpeciesId>();

  for (let i = 0; i < count; i++) {
    const entry = roster[i];
    const base = i * 8;
    const px = qSnap.p[base] / POS_SCALE;
    const py = qSnap.p[base + 1] / POS_SCALE;
    const pz = qSnap.p[base + 2] / POS_SCALE;

    let qx = qSnap.p[base + 3] / QUAT_SCALE;
    let qy = qSnap.p[base + 4] / QUAT_SCALE;
    let qz = qSnap.p[base + 5] / QUAT_SCALE;
    let qw = qSnap.p[base + 6] / QUAT_SCALE;
    const qLen = Math.hypot(qx, qy, qz, qw);
    if (qLen > 1e-6) {
      qx /= qLen;
      qy /= qLen;
      qz /= qLen;
      qw /= qLen;
    } else {
      qx = 0;
      qy = 0;
      qz = 0;
      qw = 1;
    }

    const flags = qSnap.p[base + 7] | 0;
    const captured = (flags & FLAG_CAPTURED) !== 0;
    const held = (flags & FLAG_HELD) !== 0;
    const sleeping = (flags & FLAG_SLEEPING) !== 0;
    const visible = (flags & FLAG_VISIBLE) !== 0;
    const disabledInShaft = (flags & FLAG_DISABLED_IN_SHAFT) !== 0;

    if (held) heldInstanceIds.push(entry.instanceId);
    if (captured) capturedSpeciesSet.add(entry.speciesId);

    const surfY = getFloorSurfaceY(pz);
    const liftHeight = Math.max(0, py - surfY);

    plushStates[i] = {
      index: entry.index,
      instanceId: entry.instanceId,
      speciesId: entry.speciesId,
      id: entry.speciesId,
      nameCn: entry.nameCn,
      pos: { x: px, y: py, z: pz },
      quat: { x: qx, y: qy, z: qz, w: qw },
      speed: 0,
      captured,
      disabledInShaft,
      visible,
      held,
      sleeping,
      liftHeight,
      lowestHeightAboveFloorCm: liftHeight,
      surfaceY: surfY,
    };
  }

  const primaryHeldIdx = qSnap.hi[0];
  const primaryEntry =
    typeof primaryHeldIdx === 'number' ? roster[primaryHeldIdx] ?? null : null;
  const heldSpecies = primaryEntry ? primaryEntry.speciesId : null;
  const capturedSpeciesIds = [...capturedSpeciesSet];
  const surfaceYBelowClaw = (c[5] ?? -1100) / POS_SCALE;

  return {
    phase,
    clawX: (c[0] ?? 0) / POS_SCALE,
    clawZ: (c[1] ?? -1800) / POS_SCALE,
    cableDrop: (c[2] ?? 0) / POS_SCALE,
    hubWorldY: (c[3] ?? 590) / POS_SCALE,
    lowestTipY: (c[4] ?? 0) / POS_SCALE,
    surfaceYBelowClaw,
    clawFootprintSurfaceY: surfaceYBelowClaw,
    surfaceNormalBelowClaw: { x: nx / nLen, y: ny / nLen, z: nz / nLen },
    floorClearanceCm: 1.0,
    minFloorClearanceObservedCm: 1.0,
    prongAngle: avgProng,
    prongAngles: [pa0, pa1, pa2],
    swayX: (c[9] ?? 0) / ANGLE_SCALE,
    swayZ: (c[10] ?? 0) / ANGLE_SCALE,
    heldPlushId: heldSpecies,
    heldSpeciesId: heldSpecies,
    heldInstanceIds,
    lastGrabQuality: heldSpecies ? 'solid' : 'none',
    gripMargin: heldSpecies ? 1.5 : 0,
    gripPreset: 'arcade',
    activeAnchorCount: heldSpecies ? 3 : 0,
    capturedIds: capturedSpeciesIds,
    capturedSpeciesIds,
    totalCaptureCount: m[0] ?? 0,
    dropAttemptCount: m[1] ?? 0,
    lastCapturedId: null,
    lastCapturedInstanceId: null,
    lastCapturedNameCn: null,
    escapedPlushCount: 0,
    sleepingCount: m[2] ?? 0,
    activePlushCount: m[3] ?? count,
    pouringActive: (m[4] ?? 0) !== 0,
    pileSeed: m[5] ?? 0,
    layoutHash: qSnap.h ?? '',
    plushStates,
  };
}
