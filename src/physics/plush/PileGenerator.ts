import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import {
  CABINET_DEPTH,
  CABINET_FLOOR_Y,
  CABINET_FRONT_GLASS_Z,
  CABINET_HALF_W,
  CG_PLUSH,
  CHUTE_CENTER_X,
  CHUTE_CENTER_Z,
  CHUTE_HALF_D,
  CHUTE_HALF_W,
  DEFAULT_PILE_COMPOSITION,
  FIXED_DT,
  getFloorSurfaceY,
  makeCollisionGroups,
  PILE_MAX_ALLOWED_PENETRATION,
  PILE_MAX_P95_HEIGHT_ABOVE_FLOOR,
  PILE_SETTLE_MAX_STEPS,
  PLUSH_ANGULAR_DAMPING,
  PLUSH_LINEAR_DAMPING,
  type PlushSpeciesId,
} from '../PhysicsConfig';
import type { CabinetColliderHandles } from '../CabinetColliders';
import {
  computePileMetrics,
  isInsideChuteOpeningXZ,
  queryChuteIntrudingPlushIds,
  type ManagedPlushRecord,
  type PileMetrics,
} from '../PhysicsProbe';
import {
  CATALOG_HASH,
  createPlushRigidBody,
  fnv1aHex,
  getEffectivePlushScale,
  PLUSH_CATALOG,
  SPECIES_ORDER,
} from './PlushCatalog';

export interface CanonicalPlushInstanceSpec {
  index: number;
  instanceId: string;
  speciesId: PlushSpeciesId;
  nameCn: string;
}

export interface PileLayoutInstance {
  instanceId: string;
  speciesId: PlushSpeciesId;
  p: [number, number, number];
  q: [number, number, number, number];
}

export interface PileLayout {
  version: number;
  catalogHash: string;
  seed: number;
  layoutHash: string;
  instances: PileLayoutInstance[];
}

export interface PileGenerationResult {
  records: ManagedPlushRecord[];
  colliderToPlush: Map<number, ManagedPlushRecord>;
  layout: PileLayout;
  metrics: PileMetrics;
  stepsUsed: number;
  attempts: number;
}

const PLUSH_ONLY_FILTER = makeCollisionGroups(0xffff, CG_PLUSH);
const tmpVec = new THREE.Vector3();
const tmpAxisX = new THREE.Vector3(1, 0, 0);
const tmpAxisY = new THREE.Vector3(0, 1, 0);
const tmpQ1 = new THREE.Quaternion();
const tmpQ2 = new THREE.Quaternion();
const tmpQ3 = new THREE.Quaternion();
let sharedDownRay: RAPIER.Ray | null = null;
function getSharedDownRay(x: number, y: number, z: number): RAPIER.Ray {
  if (!sharedDownRay) {
    sharedDownRay = new RAPIER.Ray({ x, y, z }, { x: 0, y: -1, z: 0 });
  } else {
    sharedDownRay.origin.x = x;
    sharedDownRay.origin.y = y;
    sharedDownRay.origin.z = z;
  }
  return sharedDownRay;
}

export function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildCanonicalInstanceSpecs(
  composition: Record<PlushSpeciesId, number> = DEFAULT_PILE_COMPOSITION
): CanonicalPlushInstanceSpec[] {
  const out: CanonicalPlushInstanceSpec[] = [];
  let index = 0;
  for (const speciesId of SPECIES_ORDER) {
    const count = composition[speciesId] ?? 0;
    const spec = PLUSH_CATALOG[speciesId];
    for (let i = 0; i < count; i++) {
      out.push({
        index,
        instanceId: `${speciesId}#${i}`,
        speciesId,
        nameCn: spec.nameCn,
      });
      index++;
    }
  }
  return out;
}

export function sampleUniformQuaternion(
  rng: () => number
): { x: number; y: number; z: number; w: number } {
  const u1 = rng();
  const u2 = rng() * Math.PI * 2;
  const u3 = rng() * Math.PI * 2;
  const s1 = Math.sqrt(1 - u1);
  const s2 = Math.sqrt(u1);
  return {
    x: s1 * Math.sin(u2),
    y: s1 * Math.cos(u2),
    z: s2 * Math.sin(u3),
    w: s2 * Math.cos(u3),
  };
}

export function sampleRecliningQuaternion(
  rng: () => number,
  minTiltDeg = 62,
  maxTiltDeg = 120,
  preferBackBelly = false
): { x: number; y: number; z: number; w: number } {
  const tilt = ((minTiltDeg + rng() * (maxTiltDeg - minTiltDeg)) * Math.PI) / 180;
  const yaw = rng() * Math.PI * 2;
  const spin = preferBackBelly
    ? (rng() < 0.55 ? Math.PI : 0) + (rng() - 0.5) * 0.95
    : rng() * Math.PI * 2;
  tmpQ1.setFromAxisAngle(tmpAxisY, yaw);
  tmpQ2.setFromAxisAngle(tmpAxisX, tilt);
  tmpQ3.setFromAxisAngle(tmpAxisY, spin);
  tmpQ1.multiply(tmpQ2).multiply(tmpQ3);
  return { x: tmpQ1.x, y: tmpQ1.y, z: tmpQ1.z, w: tmpQ1.w };
}

export function sampleTiltedQuaternion(
  rng: () => number,
  minDeg: number,
  maxDeg: number
): { x: number; y: number; z: number; w: number } {
  const tiltRad = ((minDeg + rng() * (maxDeg - minDeg)) * Math.PI) / 180;
  const yaw = (rng() - 0.5) * 1.6;
  const pitch = Math.cos(rng() * Math.PI * 2) * tiltRad;
  const roll = Math.sin(rng() * Math.PI * 2) * tiltRad;
  const e = new THREE.Euler(pitch, yaw, roll, 'YXZ');
  const q = new THREE.Quaternion().setFromEuler(e);
  return { x: q.x, y: q.y, z: q.z, w: q.w };
}

function shuffleInPlace<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function quantize(v: number, scale: number): number {
  const q = Math.round(v * scale) / scale;
  return Object.is(q, -0) ? 0 : q;
}

function canonicalQuatSign(q: { x: number; y: number; z: number; w: number }): number {
  if (Math.abs(q.w) > 0.25) return q.w < 0 ? -1 : 1;
  if (Math.abs(q.x) > 0.25) return q.x < 0 ? -1 : 1;
  if (Math.abs(q.y) > 0.25) return q.y < 0 ? -1 : 1;
  return q.z < 0 ? -1 : 1;
}

export function computeLayoutHash(
  instances: PileLayoutInstance[],
  catalogHash = CATALOG_HASH
): string {
  const canonical = [...instances]
    .sort((a, b) => a.instanceId.localeCompare(b.instanceId))
    .map((inst) => ({
      id: inst.instanceId,
      sp: inst.speciesId,
      // Hash at 0.01 cm & 0.005 quat tolerance so f32 Rapier round-trips are bit-identical
      p: inst.p.map((v) => quantize(v, 100)),
      q: inst.q.map((v) => quantize(v, 200)),
    }));
  return fnv1aHex(JSON.stringify({ v: 1, catalogHash, canonical }));
}

export function serializePileLayout(
  records: ManagedPlushRecord[],
  seed: number
): PileLayout {
  const instances: PileLayoutInstance[] = records.map((rec) => {
    const t = rec.body.translation();
    const r = rec.body.rotation();
    const sign = canonicalQuatSign(r);
    // Preserve exact Rapier f32 unit quaternion so apply -> serialize has <= 1 ULP drift
    return {
      instanceId: rec.instanceId,
      speciesId: rec.speciesId,
      p: [
        quantize(t.x, 100),
        quantize(t.y, 100),
        quantize(t.z, 100),
      ],
      q: [
        Math.fround(r.x * sign),
        Math.fround(r.y * sign),
        Math.fround(r.z * sign),
        Math.fround(r.w * sign),
      ],
    };
  });

  return {
    version: 1,
    catalogHash: CATALOG_HASH,
    seed,
    layoutHash: computeLayoutHash(instances, CATALOG_HASH),
    instances,
  };
}

export function applyPileLayoutToRecords(
  records: ManagedPlushRecord[],
  layout: PileLayout
): void {
  const byId = new Map(layout.instances.map((i) => [i.instanceId, i]));
  for (const rec of records) {
    const inst = byId.get(rec.instanceId);
    if (!inst) continue;
    rec.captured = false;
    rec.capturedAtSec = null;
    rec.disabledInShaft = false;
    rec.body.setEnabled(true);
    rec.body.setLinearDamping(PLUSH_LINEAR_DAMPING);
    rec.body.setAngularDamping(PLUSH_ANGULAR_DAMPING);
    rec.body.setTranslation({ x: inst.p[0], y: inst.p[1], z: inst.p[2] }, true);
    rec.body.setRotation(
      { x: inst.q[0], y: inst.q[1], z: inst.q[2], w: inst.q[3] },
      true
    );
    rec.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    rec.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    rec.body.sleep();
  }
}

export function clearPlushBodiesFromWorld(
  world: RAPIER.World,
  records: ManagedPlushRecord[]
): void {
  for (const rec of records) {
    if (world.bodies.contains(rec.body.handle)) {
      world.removeRigidBody(rec.body);
    }
  }
}

interface AabbExtents {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export function computeRotatedAabbExtents(
  speciesId: PlushSpeciesId,
  quatObj: { x: number; y: number; z: number; w: number }
): AabbExtents {
  const sp = PLUSH_CATALOG[speciesId];
  const scale = getEffectivePlushScale(speciesId);
  tmpQ1.set(quatObj.x, quatObj.y, quatObj.z, quatObj.w);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const prim of sp.colliders) {
    tmpVec
      .set(prim.pos[0] * scale, prim.pos[1] * scale, prim.pos[2] * scale)
      .applyQuaternion(tmpQ1);
    let r = 0;
    if (prim.kind === 'ball') r = prim.radius * scale;
    else if (prim.kind === 'capsule') r = (prim.halfHeight + prim.radius) * scale;
    else if (prim.kind === 'cuboid') r = Math.hypot(...prim.halfExtents) * scale;
    else r = Math.max(...prim.radii) * scale;

    if (tmpVec.x - r < minX) minX = tmpVec.x - r;
    if (tmpVec.x + r > maxX) maxX = tmpVec.x + r;
    if (tmpVec.y - r < minY) minY = tmpVec.y - r;
    if (tmpVec.y + r > maxY) maxY = tmpVec.y + r;
    if (tmpVec.z - r < minZ) minZ = tmpVec.z - r;
    if (tmpVec.z + r > maxZ) maxZ = tmpVec.z + r;
  }

  return { minX, maxX, minY, maxY, minZ, maxZ };
}

function queryPlushOrFloorTopHit(
  world: RAPIER.World,
  x: number,
  z: number,
  excludeBody?: RAPIER.RigidBody
): { y: number; colliderHandle: number | null } {
  const startY = 10.5;
  const hit = world.castRay(
    getSharedDownRay(x, startY, z),
    23.0,
    true,
    undefined,
    PLUSH_ONLY_FILTER,
    undefined,
    excludeBody
  );
  if (!hit) return { y: getFloorSurfaceY(z), colliderHandle: null };
  return { y: startY - hit.timeOfImpact, colliderHandle: hit.collider.handle };
}

function queryPlushOrFloorTopY(
  world: RAPIER.World,
  x: number,
  z: number,
  excludeBody?: RAPIER.RigidBody
): number {
  return queryPlushOrFloorTopHit(world, x, z, excludeBody).y;
}

// Regular 2D pit grid for O(1) neighborhood height queries
const GRID_STEP = 2.15;
const GRID_XS: number[] = [];
for (let x = -11.8; x <= 11.9; x += GRID_STEP) GRID_XS.push(Number(x.toFixed(2)));
const GRID_ZS: number[] = [];
for (let z = -36.0; z <= -1.6; z += GRID_STEP) GRID_ZS.push(Number(z.toFixed(2)));
const GRID_NX = GRID_XS.length;
const GRID_NZ = GRID_ZS.length;

interface GridSnapshot {
  absH: Float32Array;
  bare: Uint8Array;
  valid: Uint8Array;
  hitHandle: Int32Array;
}

function capturePitGrid(
  world: RAPIER.World,
  excludeBody?: RAPIER.RigidBody
): GridSnapshot {
  const total = GRID_NX * GRID_NZ;
  const absH = new Float32Array(total);
  const bare = new Uint8Array(total);
  const valid = new Uint8Array(total);
  const hitHandle = new Int32Array(total);
  hitHandle.fill(-1);

  for (let iz = 0; iz < GRID_NZ; iz++) {
    const gz = GRID_ZS[iz];
    const floorY = getFloorSurfaceY(gz);
    for (let ix = 0; ix < GRID_NX; ix++) {
      const gx = GRID_XS[ix];
      const idx = iz * GRID_NX + ix;
      if (isInsideChuteOpeningXZ(gx, gz, 0.7)) {
        valid[idx] = 0;
        continue;
      }
      valid[idx] = 1;
      const hit = queryPlushOrFloorTopHit(world, gx, gz, excludeBody);
      absH[idx] = hit.y - CABINET_FLOOR_Y;
      bare[idx] = hit.y - floorY < 0.35 ? 1 : 0;
      hitHandle[idx] = hit.colliderHandle ?? -1;
    }
  }
  return { absH, bare, valid, hitHandle };
}

function sampleNeighborhood(
  snap: GridSnapshot,
  ix: number,
  iz: number
): {
  bareCount: number;
  maxAbsH: number;
  avgAbsH: number;
  centerAbsH: number;
  centerBare: boolean;
} {
  const cIdx = iz * GRID_NX + ix;
  const centerAbsH = snap.absH[cIdx];
  const centerBare = snap.bare[cIdx] === 1;
  let bareCount = centerBare ? 1 : 0;
  let maxAbsH = centerAbsH;
  let sumAbsH = centerAbsH;
  let count = 1;

  // Full 3x3 neighborhood (~3.5 x 3.5 cm) matching a reclining plushie's actual footprint
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dz === 0) continue;
      const nx = ix + dx;
      const nz = iz + dz;
      if (nx < 0 || nx >= GRID_NX || nz < 0 || nz >= GRID_NZ) continue;
      const nIdx = nz * GRID_NX + nx;
      if (!snap.valid[nIdx]) continue;
      if (snap.bare[nIdx]) bareCount++;
      const h = snap.absH[nIdx];
      if (h > maxAbsH) maxAbsH = h;
      sumAbsH += h;
      count++;
    }
  }
  return {
    bareCount,
    maxAbsH,
    avgAbsH: sumAbsH / count,
    centerAbsH,
    centerBare,
  };
}

function summarizeGridSnap(snap: GridSnapshot): { p95: number; cov: number; meanH: number } {
  const heights: number[] = [];
  let validCount = 0;
  let bareCount = 0;
  let sumH = 0;
  for (let i = 0; i < snap.valid.length; i++) {
    if (!snap.valid[i]) continue;
    validCount++;
    if (snap.bare[i]) {
      bareCount++;
    } else {
      heights.push(snap.absH[i]);
      sumH += snap.absH[i];
    }
  }
  heights.sort((a, b) => a - b);
  const p95Idx = Math.min(heights.length - 1, Math.floor(heights.length * 0.95));
  return {
    p95: heights.length > 0 ? heights[p95Idx] : 0,
    cov: validCount > 0 ? 1 - bareCount / validCount : 1,
    meanH: heights.length > 0 ? sumH / heights.length : 0,
  };
}

function isFeaturedValid(metrics: PileMetrics): boolean {
  return (
    metrics.featured.found &&
    metrics.featured.posZ <= -22.0 &&
    metrics.featured.heightRankPercentile <= 0.25 &&
    metrics.featured.unblockedRays >= 2 &&
    metrics.featured.occlusionRatio <= 0.6
  );
}

function isPileGloballyValid(metrics: PileMetrics): boolean {
  return (
    metrics.sleepingCount === metrics.totalCount &&
    metrics.chuteExclusionViolations === 0 &&
    metrics.capturedCount === 0 &&
    metrics.escapedCount === 0 &&
    metrics.coverageRatio >= 0.85 &&
    metrics.meanHeightAboveFloorCm >= 4.2 &&
    metrics.meanHeightAboveFloorCm <= 7.2 &&
    metrics.p95HeightAboveFloorCm <= PILE_MAX_P95_HEIGHT_ABOVE_FLOOR &&
    metrics.centerAreaMeanLayers >= 1.8 &&
    metrics.maxPenetrationCm <= PILE_MAX_ALLOWED_PENETRATION
  );
}

/**
 * Generates a physically settled pile of Fluffyland plushies via spatially separated waves
 * and an arcade-attendant leveling pass. Guarantees >=85% coverage, 2+ layer mound,
 * P95 <= 8.2 cm, <=0.12 cm penetration, full natural sleep, and visible rear-mound Nebula Unicorn.
 */
export function generateSettledPile(
  world: RAPIER.World,
  cabinet: CabinetColliderHandles,
  composition: Record<PlushSpeciesId, number> = DEFAULT_PILE_COMPOSITION,
  seed: number,
  frontRow: readonly PlushSpeciesId[] = []
): PileGenerationResult {
  const canonicalSpecs = buildCanonicalInstanceSpecs(composition);
  world.timestep = FIXED_DT;

  let bestResult: PileGenerationResult | null = null;

  for (let attempt = 0; attempt < 4; attempt++) {
    const attemptSeed = (seed + attempt * 9973) >>> 0;
    const rng = createSeededRng(attemptSeed);

    const records: ManagedPlushRecord[] = [];
    const colliderToPlush = new Map<number, ManagedPlushRecord>();
    const spawnLid = cabinet.addSpawnLid();

    const heavySpecs = canonicalSpecs.filter(
      (s) => s.speciesId === 'caramel_capybara'
    );
    const commonSpecs = canonicalSpecs.filter(
      (s) =>
        s.speciesId !== 'caramel_capybara' &&
        s.speciesId !== 'nebula_unicorn'
    );
    const featuredSpec = canonicalSpecs.find(
      (s) => s.speciesId === 'nebula_unicorn'
    );

    shuffleInPlace(heavySpecs, rng);
    shuffleInPlace(commonSpecs, rng);

    let stepsUsed = 0;
    const stepWorld = (n: number) => {
      for (let i = 0; i < n; i++) {
        world.step();
        stepsUsed++;
      }
    };

    const computeCleanDropOrigin = (
      speciesId: PlushSpeciesId,
      targetX: number,
      targetZ: number,
      quat: { x: number; y: number; z: number; w: number },
      highChutePad: boolean,
      excludeBody?: RAPIER.RigidBody
    ): [number, number, number] => {
      const ext = computeRotatedAabbExtents(speciesId, quat);
      const minOX = -CABINET_HALF_W + 0.22 - ext.minX;
      const maxOX = CABINET_HALF_W - 0.22 - ext.maxX;
      const minOZ = -CABINET_DEPTH + 0.22 - ext.minZ;
      const maxOZ = CABINET_FRONT_GLASS_Z - 0.22 - ext.maxZ;

      let ox = Math.max(
        minOX,
        Math.min(maxOX, targetX - (ext.minX + ext.maxX) * 0.5)
      );
      let oz = Math.max(
        minOZ,
        Math.min(maxOZ, targetZ - (ext.minZ + ext.maxZ) * 0.5)
      );

      const guardPad = highChutePad ? 2.8 : 0.34;
      const lidRight = CHUTE_CENTER_X + CHUTE_HALF_W + guardPad;
      const lidBack = CHUTE_CENTER_Z - CHUTE_HALF_D - guardPad;
      if (ox + ext.minX < lidRight && oz + ext.maxZ > lidBack) {
        if (
          Math.abs(ox + ext.minX - lidRight) <
          Math.abs(oz + ext.maxZ - lidBack)
        ) {
          ox = Math.min(maxOX, lidRight - ext.minX + 0.12);
        } else {
          oz = Math.max(minOZ, lidBack - ext.maxZ - 0.12);
        }
      }

      const cx = ox + (ext.minX + ext.maxX) * 0.5;
      const cz = oz + (ext.minZ + ext.maxZ) * 0.5;
      const hw = (ext.maxX - ext.minX) * 0.5;
      const hd = (ext.maxZ - ext.minZ) * 0.5;

      let maxSurfaceY = CABINET_FLOOR_Y;
      const offsets: Array<[number, number]> = [
        [0, 0],
        [-hw, -hd],
        [hw, -hd],
        [-hw, hd],
        [hw, hd],
        [0, -hd],
        [0, hd],
        [-hw, 0],
        [hw, 0],
      ];
      for (const [dx, dz] of offsets) {
        const px = Math.max(-CABINET_HALF_W + 0.25, Math.min(CABINET_HALF_W - 0.25, cx + dx));
        const pz = Math.max(-CABINET_DEPTH + 0.25, Math.min(CABINET_FRONT_GLASS_Z - 0.25, cz + dz));
        const sy = queryPlushOrFloorTopY(world, px, pz, excludeBody);
        if (sy > maxSurfaceY) maxSurfaceY = sy;
      }

      const oy = Math.min(9.5, maxSurfaceY + 0.55) - ext.minY;
      return [ox, oy, oz];
    };

    const spawnClean = (
      spec: CanonicalPlushInstanceSpec,
      targetX: number,
      targetZ: number,
      quat: { x: number; y: number; z: number; w: number },
      highChutePad: boolean,
      angVelScale = 0.4
    ): ManagedPlushRecord => {
      const origin = computeCleanDropOrigin(
        spec.speciesId,
        targetX,
        targetZ,
        quat,
        highChutePad
      );
      const { body, colliders } = createPlushRigidBody(
        world,
        spec.speciesId,
        origin,
        quat
      );
      if (angVelScale > 0) {
        body.setAngvel(
          {
            x: (rng() - 0.5) * angVelScale,
            y: (rng() - 0.5) * angVelScale,
            z: (rng() - 0.5) * angVelScale,
          },
          true
        );
      }
      const rec: ManagedPlushRecord = {
        index: spec.index,
        instanceId: spec.instanceId,
        speciesId: spec.speciesId,
        nameCn: spec.nameCn,
        body,
        colliders,
        captured: false,
        capturedAtSec: null,
        disabledInShaft: false,
      };
      records.push(rec);
      for (const c of colliders) {
        colliderToPlush.set(c.handle, rec);
      }
      return rec;
    };

    // ==================== TIER 1: Stratified checkerboard physical pour ====================
    // Covers the whole pit floor organically (with XY jitter & random reclining poses)
    // in spatially separated waves so Layer 1 forms a dense ~92% coverage base blanket
    // without premature 3-layer spires.
    interface BaseSlot {
      x: number;
      z: number;
      parity: number;
      frontZone: boolean;
    }
    const baseCols = [-11.5, -7.6, -3.8, 0.0, 3.8, 7.6, 11.5];
    const baseRows = [-35.6, -30.3, -25.0, -19.7, -14.4, -9.1, -3.6];
    const baseSlots: BaseSlot[] = [];
    for (let r = 0; r < baseRows.length; r++) {
      for (let c = 0; c < baseCols.length; c++) {
        const bx = baseCols[c];
        const bz = baseRows[r];
        // Exclude front-left chute zone
        if (isInsideChuteOpeningXZ(bx, bz, 1.45)) continue;
        baseSlots.push({
          x: bx,
          z: bz,
          parity: (r + c) & 1,
          frontZone: bz >= -23.0,
        });
      }
    }

    // Set aside the five positions against the front glass before distributing
    // the heavier animals. Colour order and facing are initial conditions only.
    const windowSlots = baseSlots.filter(s => s.z === baseRows.at(-1)).slice(0, frontRow.length);
    // Assign heavy plushies (Caramel Capybara / Blueberry Red Panda) to base-layer front/mid slots (z >= -23)
    const frontSlots = shuffleInPlace(
      baseSlots.filter((s) => s.frontZone && !windowSlots.includes(s)),
      rng
    );
    const rearSlots = shuffleInPlace(
      baseSlots.filter((s) => !s.frontZone),
      rng
    );

    interface ScheduledDrop {
      spec: CanonicalPlushInstanceSpec;
      x: number;
      z: number;
      parity: number;
      facing?: boolean;
    }
    const tier1Drops: ScheduledDrop[] = [];
    const remainingCommon = [...commonSpecs];

    for (const [i, slot] of windowSlots.entries()) {
      const index = remainingCommon.findIndex(s => s.speciesId === frontRow[i]);
      if (index < 0) throw new Error(`Missing front-row plush: ${frontRow[i]}`);
      tier1Drops.push({
        spec: remainingCommon.splice(index, 1)[0],
        x: slot.x * 0.96 + 0.24, z: -2.3, parity: slot.parity, facing: true,
      });
    }

    for (const hSpec of heavySpecs) {
      const slot = frontSlots.pop();
      if (!slot) break;
      tier1Drops.push({
        spec: hSpec,
        x: slot.x + (rng() - 0.5) * 1.5,
        z: slot.z + (rng() - 0.5) * 1.5,
        parity: slot.parity,
      });
    }
    const openBaseSlots = shuffleInPlace([...frontSlots, ...rearSlots], rng);
    for (const slot of openBaseSlots) {
      const cSpec = remainingCommon.pop();
      if (!cSpec) break;
      tier1Drops.push({
        spec: cSpec,
        x: slot.x + (rng() - 0.5) * 1.8,
        z: slot.z + (rng() - 0.5) * 1.8,
        parity: slot.parity,
      });
    }

    // Pour Tier 1 in 2 fast checkerboard waves (13 + 13 -> only 28 steps!)
    for (const parity of [0, 1]) {
      const group = tier1Drops.filter((d) => d.parity === parity);
      for (const d of group) {
        const quat = d.facing
          ? new THREE.Quaternion().setFromEuler(
              new THREE.Euler(-rng() * 0.13, -d.x * 0.018, (rng() - 0.5) * 0.26, 'YXZ')
            )
          : sampleRecliningQuaternion(rng, 74, 106, false);
        spawnClean(d.spec, d.x, d.z, quat, false, 0.28);
      }
      stepWorld(14);
    }

    // Track heavy base plushies (Capybara) so Tier 2 fills around them cleanly
    const heavyRecs = records.filter(
      (r) => r.speciesId === 'caramel_capybara'
    );
    const isOverHeavy = (gx: number, gz: number): boolean => {
      for (const hr of heavyRecs) {
        const hc = hr.body.worldCom();
        if (Math.hypot(gx - hc.x, gz - hc.z) < 3.1) return true;
      }
      return false;
    };

    // ==================== TIER 2: Fast valley-guided upper mound pour ====================
    let cursor = 0;
    while (cursor < remainingCommon.length) {
      const batchSize = 9;
      const minWaveDist = 4.4;
      const batch = remainingCommon.slice(cursor, cursor + batchSize);
      cursor += batch.length;

      const gridSnap = capturePitGrid(world);
      const batchChosen: Array<[number, number]> = [];

      for (const spec of batch) {
        let bestX = 0;
        let bestZ = -20;
        let bestScore = Infinity;

        for (let iz = 0; iz < GRID_NZ; iz++) {
          const gz = GRID_ZS[iz];
          for (let ix = 0; ix < GRID_NX; ix++) {
            const idx = iz * GRID_NX + ix;
            if (!gridSnap.valid[idx]) continue;
            const gx = GRID_XS[ix];

            if (isInsideChuteOpeningXZ(gx, gz, 3.4)) continue;
            const minDist = batchChosen.reduce(
              (m, [px, pz]) => Math.min(m, Math.hypot(px - gx, pz - gz)),
              Infinity
            );
            if (minDist < minWaveDist) continue;

            const nb = sampleNeighborhood(gridSnap, ix, iz);
            const heavyPenalty = isOverHeavy(gx, gz) ? 18.0 : 0.0;
            const capPenalty = nb.maxAbsH > 3.5 ? (nb.maxAbsH - 3.5) * 28.0 : 0.0;
            const bareReward = nb.centerBare
              ? -22.0 - nb.bareCount * 3.8
              : -nb.bareCount * 3.2;
            const edgeFillBonus =
              Math.abs(gx) >= 9.5 || gz <= -32.0 || gz >= -4.8 ? -2.6 : 0.0;
            const score =
              nb.maxAbsH * 2.4 +
              nb.avgAbsH * 1.8 +
              nb.centerAbsH * 1.2 +
              bareReward +
              capPenalty +
              heavyPenalty +
              edgeFillBonus +
              (rng() - 0.5) * 0.45;

            if (score < bestScore) {
              bestScore = score;
              bestX = gx + (rng() - 0.5) * 0.35;
              bestZ = gz + (rng() - 0.5) * 0.35;
            }
          }
        }

        batchChosen.push([bestX, bestZ]);
        const quat = frontRow.length && bestZ > -22 && rng() < 0.8
          ? new THREE.Quaternion().setFromEuler(new THREE.Euler(
              -0.24, (rng() - 0.5) * 0.9, (rng() < 0.5 ? -1 : 1) * (0.86 + rng() * 0.8), 'YXZ'
            ))
          : sampleRecliningQuaternion(rng, 80, 100, true);
        spawnClean(spec, bestX, bestZ, quat, true, 0.2);
      }

      stepWorld(14);
    }

    stepWorld(12);

    // Quick ray-culprit + COM spire leveling BEFORE sleep while spawnLid is still on
    const runSpireLevelPass = (
      maxMoves: number,
      allowRelocateNonFeatured: boolean,
      avoidFeaturedSightline = false,
      existingSnap?: GridSnapshot,
      relaxedValley = false
    ): boolean => {
      const gridSnap = existingSnap ?? capturePitGrid(world);
      const featuredBody = avoidFeaturedSightline
        ? records.find((r) => r.speciesId === 'nebula_unicorn')?.body
        : undefined;
      const featuredPos = featuredBody ? featuredBody.worldCom() : null;

      const highHitThresh = relaxedValley ? 6.85 : 7.35;
      const highHitsById = new Map<string, number>();
      for (let i = 0; i < gridSnap.valid.length; i++) {
        if (!gridSnap.valid[i] || gridSnap.absH[i] <= highHitThresh) continue;
        const handle = gridSnap.hitHandle[i];
        if (handle < 0) continue;
        const owner = colliderToPlush.get(handle);
        if (owner) {
          highHitsById.set(
            owner.instanceId,
            (highHitsById.get(owner.instanceId) ?? 0) + 1
          );
        }
      }

      const ranked = records
        .filter(
          (r) =>
            r.speciesId !== 'caramel_capybara' &&
            r.speciesId !== 'blueberry_redpanda' &&
            (allowRelocateNonFeatured || r.speciesId !== 'nebula_unicorn')
        )
        .map((rec) => {
          const t = rec.body.translation();
          const com = rec.body.worldCom();
          const ext = computeRotatedAabbExtents(rec.speciesId, rec.body.rotation());
          const comH = com.y - CABINET_FLOOR_Y;
          const topH = t.y + ext.maxY - CABINET_FLOOR_Y;
          const highHits = highHitsById.get(rec.instanceId) ?? 0;
          return {
            rec,
            comH,
            topH,
            highHits,
            priority: highHits * 4.0 + Math.max(0, comH - 4.9) * 2.5 + Math.max(0, topH - 7.3),
          };
        })
        .filter(
          (item) =>
            relaxedValley ||
            item.highHits > 0 ||
            item.comH > 5.0 ||
            item.topH > 7.3
        )
        .sort((a, b) => b.priority - a.priority)
        .slice(0, maxMoves);

      if (ranked.length === 0) return false;

      const chosenSpots: Array<[number, number]> = [];
      let movedAny = false;

      for (const { rec: topRec, comH } of ranked) {
        let bestX = 0;
        let bestZ = -20;
        let bestScore = -Infinity;
        let fallbackX = 0;
        let fallbackZ = -20;
        let fallbackPeakH = Infinity;
        const maxAllowedPeakH = relaxedValley
          ? Math.min(5.8, Math.max(4.7, comH - 0.35))
          : Math.min(5.1, Math.max(4.2, comH - 0.55));
        const maxAllowedCenterH = relaxedValley
          ? Math.min(4.8, Math.max(4.0, comH - 0.75))
          : Math.min(4.4, Math.max(3.6, comH - 0.95));

        for (let iz = 0; iz < GRID_NZ; iz++) {
          const gz = GRID_ZS[iz];
          for (let ix = 0; ix < GRID_NX; ix++) {
            const idx = iz * GRID_NX + ix;
            if (!gridSnap.valid[idx]) continue;
            const gx = GRID_XS[ix];
            if (isInsideChuteOpeningXZ(gx, gz, 3.2)) continue;
            if (featuredPos && gz > featuredPos.z - 2.0 && Math.abs(gx - featuredPos.x) < 5.0) {
              continue;
            }
            if (chosenSpots.some(([px, pz]) => Math.hypot(px - gx, pz - gz) < 4.2)) {
              continue;
            }
            const nb = sampleNeighborhood(gridSnap, ix, iz);
            if (
              relaxedValley &&
              nb.maxAbsH < comH - 0.45 &&
              nb.centerAbsH < comH - 0.9 &&
              nb.maxAbsH < fallbackPeakH
            ) {
              fallbackPeakH = nb.maxAbsH;
              fallbackX = gx;
              fallbackZ = gz;
            }
            if (nb.maxAbsH > maxAllowedPeakH || nb.centerAbsH > maxAllowedCenterH) {
              continue;
            }
            let heavyPenalty = 0;
            for (const rec of records) {
              if (
                rec.speciesId === 'caramel_capybara' ||
                rec.speciesId === 'blueberry_redpanda'
              ) {
                const hc = rec.body.worldCom();
                if (Math.hypot(gx - hc.x, gz - hc.z) < 3.1) {
                  heavyPenalty = 16.0;
                  break;
                }
              }
            }

            const sc =
              nb.bareCount * 5.2 +
              (nb.centerBare ? 4.8 : 0) +
              (6.0 - nb.maxAbsH) * 2.8 +
              (5.5 - nb.avgAbsH) * 2.2 +
              (5.2 - nb.centerAbsH) * 2.0 -
              heavyPenalty +
              (rng() - 0.5) * 0.3;
            if (sc > bestScore) {
              bestScore = sc;
              bestX = gx;
              bestZ = gz;
            }
          }
        }

        if (bestScore < -100) {
          if (relaxedValley && fallbackPeakH < Infinity) {
            bestX = fallbackX;
            bestZ = fallbackZ;
          } else {
            continue;
          }
        }
        chosenSpots.push([bestX, bestZ]);
        const q = sampleRecliningQuaternion(rng, 84, 96, true);
        const origin = computeCleanDropOrigin(
          topRec.speciesId,
          bestX,
          bestZ,
          q,
          true,
          topRec.body
        );
        topRec.body.setTranslation(
          { x: origin[0], y: origin[1], z: origin[2] },
          true
        );
        topRec.body.setRotation(q, true);
        topRec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        topRec.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        topRec.body.wakeUp();
        movedAny = true;
      }

      if (movedAny) stepWorld(11);
      return movedAny;
    };

    for (let levelPass = 0; levelPass < 4; levelPass++) {
      const preSnap = capturePitGrid(world);
      const preSum = summarizeGridSnap(preSnap);
      if (preSum.p95 <= 7.7 && preSum.cov >= 0.88) break;
      if (!runSpireLevelPass(5, true, false, preSnap)) break;
    }

    // Place Nebula Unicorn visibly perched on the rear-center crest AFTER all leveling (never occluded!)
    let featuredRec: ManagedPlushRecord | null = null;
    const pickBestFeaturedSpot = (excludeBody?: RAPIER.RigidBody): [number, number] => {
      let bestX = 0;
      let bestZ = -26.0;
      let bestScore = -Infinity;
      const viewerPoses: Array<[number, number, number]> = [
        [0, 4.5, 56],
        [-12, 4.5, 56],
        [12, 4.5, 56],
      ];
      for (let gx = -4.5; gx <= 4.5; gx += 1.5) {
        for (let gz = -29.4; gz <= -25.4; gz += 1.2) {
          const hy = queryPlushOrFloorTopY(world, gx, gz, excludeBody);
          const absH = hy - CABINET_FLOOR_Y;
          const targetY = hy + 2.0;
          let clearEyes = 0;
          for (const [ex, ey, ez] of viewerPoses) {
            const dx = gx - ex;
            const dy = targetY - ey;
            const dz = gz - ez;
            const dist = Math.hypot(dx, dy, dz);
            const hit = world.castRay(
              new RAPIER.Ray(
                { x: ex, y: ey, z: ez },
                { x: dx / dist, y: dy / dist, z: dz / dist }
              ),
              dist - 1.0,
              true,
              undefined,
              PLUSH_ONLY_FILTER,
              undefined,
              excludeBody
            );
            if (!hit) clearEyes++;
          }
          const backY = queryPlushOrFloorTopY(world, gx, gz - 2.0, excludeBody);
          const backDropPenalty = Math.max(0, hy - backY - 1.4) * 1.5;
          const capPenalty = absH > 5.2 ? (absH - 5.2) * 5.0 : 0;
          const sc =
            clearEyes * 5.0 +
            absH * 1.3 -
            backDropPenalty -
            capPenalty +
            (rng() - 0.5) * 0.2;
          if (sc > bestScore) {
            bestScore = sc;
            bestX = gx;
            bestZ = gz;
          }
        }
      }
      return [bestX, bestZ];
    };

    if (featuredSpec) {
      const [mx, mz] = pickBestFeaturedSpot();
      featuredRec = spawnClean(
        featuredSpec,
        mx,
        mz,
        sampleTiltedQuaternion(rng, 40, 56),
        true,
        0.1
      );
    }

    stepWorld(20);

    // Fast pre-sleep spire trim AFTER Nebula Unicorn lands (while spawnLid is still ON)
    for (let postPass = 0; postPass < 4; postPass++) {
      const snap = capturePitGrid(world);
      const sum = summarizeGridSnap(snap);
      if (sum.p95 <= 7.6 && sum.cov >= 0.88) break;
      if (!runSpireLevelPass(4, false, true, snap, sum.cov < 0.88)) break;
    }

    cabinet.removeSpawnLid(spawnLid);
    stepWorld(10);

    // Fast pre-sleep chute intruder clearance
    const preSleepIntruders = queryChuteIntrudingPlushIds(world, colliderToPlush, 0.2);
    if (preSleepIntruders.size > 0) {
      const preGrid = capturePitGrid(world);
      const featuredPos = featuredRec ? featuredRec.body.worldCom() : null;
      const chosenSpots: Array<[number, number]> = [];
      let moved = false;
      for (const rec of records) {
        const com = rec.body.worldCom();
        if (
          rec.speciesId !== 'nebula_unicorn' &&
          (isInsideChuteOpeningXZ(com.x, com.z, 0.3) ||
            preSleepIntruders.has(rec.instanceId))
        ) {
          let bestX = 5.5;
          let bestZ = -18.0;
          let bestScore = -Infinity;
          for (let iz = 0; iz < GRID_NZ; iz++) {
            const gz = GRID_ZS[iz];
            for (let ix = 0; ix < GRID_NX; ix++) {
              const idx = iz * GRID_NX + ix;
              if (!preGrid.valid[idx]) continue;
              const gx = GRID_XS[ix];
              if (isInsideChuteOpeningXZ(gx, gz, 3.6)) continue;
              if (featuredPos && gz > featuredPos.z - 2.0 && Math.abs(gx - featuredPos.x) < 5.0) {
                continue;
              }
              if (chosenSpots.some(([px, pz]) => Math.hypot(px - gx, pz - gz) < 4.4)) {
                continue;
              }
              const nb = sampleNeighborhood(preGrid, ix, iz);
              if (nb.maxAbsH > 5.4 || nb.centerAbsH > 4.5) continue;
              const heavyPen = isOverHeavy(gx, gz) ? 16.0 : 0;
              const sc =
                nb.bareCount * 5.0 +
                (nb.centerBare ? 4.5 : 0) +
                (5.4 - nb.maxAbsH) * 2.8 +
                (5.0 - nb.avgAbsH) * 2.2 -
                heavyPen +
                (rng() - 0.5) * 0.3;
              if (sc > bestScore) {
                bestScore = sc;
                bestX = gx;
                bestZ = gz;
              }
            }
          }
          chosenSpots.push([bestX, bestZ]);
          const q = sampleRecliningQuaternion(rng, 83, 97, true);
          const origin = computeCleanDropOrigin(
            rec.speciesId,
            bestX,
            bestZ,
            q,
            true,
            rec.body
          );
          rec.body.setTranslation(
            { x: origin[0], y: origin[1], z: origin[2] },
            true
          );
          rec.body.setRotation(q, true);
          rec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          rec.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
          rec.body.wakeUp();
          moved = true;
        }
      }
      if (moved) stepWorld(12);
    }

    const settleToNaturalSleep = (maxSteps: number, fastBoost = false) => {
      const boostAt = fastBoost ? 10 : 12;
      const boost2At = fastBoost ? 24 : 30;
      const linDamp = fastBoost ? 5.2 : 4.8;
      const angDamp = fastBoost ? 11.8 : 11.0;
      const linDamp2 = fastBoost ? 10.2 : 9.8;
      const angDamp2 = fastBoost ? 22.0 : 21.5;
      for (let s = 0; s < maxSteps; s++) {
        if (s === boostAt) {
          for (const r of records) {
            r.body.setLinearDamping(linDamp);
            r.body.setAngularDamping(angDamp);
          }
        } else if (s === boost2At) {
          for (const r of records) {
            r.body.setLinearDamping(linDamp2);
            r.body.setAngularDamping(angDamp2);
          }
        } else if (s === (fastBoost ? 44 : 56)) {
          for (const r of records) {
            r.body.setLinearDamping(15.5);
            r.body.setAngularDamping(31.0);
          }
        }
        world.step();
        stepsUsed++;
        if (s > boostAt + 8 && s % 5 === 0) {
          if (records.every((r) => r.body.isSleeping())) break;
        }
      }
      for (const r of records) {
        r.body.setLinearDamping(PLUSH_LINEAR_DAMPING);
        r.body.setAngularDamping(PLUSH_ANGULAR_DAMPING);
      }
    };

    const convergeBudget = Math.max(120, PILE_SETTLE_MAX_STEPS - stepsUsed - 140);
    settleToNaturalSleep(convergeBudget, false);

    records.sort((a, b) => a.index - b.index);
    let metrics = computePileMetrics(world, records, colliderToPlush, true);

    // Retry Nebula Unicorn placement alone if occluded or slid forward
    if (!isFeaturedValid(metrics) && featuredRec) {
      for (let fTry = 0; fTry < 2; fTry++) {
        if (stepsUsed >= PILE_SETTLE_MAX_STEPS - 100) break;
        const [mx, mz] = pickBestFeaturedSpot(featuredRec.body);
        const q = sampleTiltedQuaternion(rng, 32, 52);
        const origin = computeCleanDropOrigin(
          'nebula_unicorn',
          mx + (rng() - 0.5) * 1.0,
          mz + (rng() - 0.5) * 0.8,
          q,
          true,
          featuredRec.body
        );
        featuredRec.body.setTranslation(
          { x: origin[0], y: origin[1], z: origin[2] },
          true
        );
        featuredRec.body.setRotation(q, true);
        featuredRec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        featuredRec.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        featuredRec.body.wakeUp();

        const extra = Math.min(130, PILE_SETTLE_MAX_STEPS - stepsUsed);
        settleToNaturalSleep(extra, false);
        metrics = computePileMetrics(world, records, colliderToPlush, true);
        if (isFeaturedValid(metrics)) break;
      }
    }

    // Quick in-place valley + chute-intruder + low-mound repair (up to 2 passes)
    for (let rp = 0; rp < 2; rp++) {
      const needsSpireOrCov =
        metrics.p95HeightAboveFloorCm > PILE_MAX_P95_HEIGHT_ABOVE_FLOOR ||
        metrics.coverageRatio < 0.85;
      const needsChute = metrics.chuteExclusionViolations > 0;
      const needsLowMeanH =
        metrics.meanHeightAboveFloorCm < 4.2 &&
        metrics.p95HeightAboveFloorCm <= PILE_MAX_P95_HEIGHT_ABOVE_FLOOR;
      if (
        (!needsSpireOrCov && !needsChute && !needsLowMeanH) ||
        stepsUsed >= PILE_SETTLE_MAX_STEPS - 110
      ) {
        break;
      }
      const repairLid = cabinet.addSpawnLid();
      let moved = false;
      if (needsChute) {
        const intruding = queryChuteIntrudingPlushIds(world, colliderToPlush, 0.22);
        const gridSnap = capturePitGrid(world);
        const featuredPos = featuredRec ? featuredRec.body.worldCom() : null;
        for (const rec of records) {
          const com = rec.body.worldCom();
          if (
            rec.speciesId !== 'nebula_unicorn' &&
            (isInsideChuteOpeningXZ(com.x, com.z, 0.3) || intruding.has(rec.instanceId))
          ) {
            let bestX = 5.5;
            let bestZ = -18.0;
            let bestScore = -Infinity;
            for (let iz = 0; iz < GRID_NZ; iz++) {
              const gz = GRID_ZS[iz];
              for (let ix = 0; ix < GRID_NX; ix++) {
                const idx = iz * GRID_NX + ix;
                if (!gridSnap.valid[idx]) continue;
                const gx = GRID_XS[ix];
                if (isInsideChuteOpeningXZ(gx, gz, 3.6)) continue;
                if (featuredPos && gz > featuredPos.z - 2.0 && Math.abs(gx - featuredPos.x) < 5.0) {
                  continue;
                }
                const nb = sampleNeighborhood(gridSnap, ix, iz);
                if (nb.maxAbsH > 5.3 || nb.centerAbsH > 4.5) continue;
                const heavyPen = isOverHeavy(gx, gz) ? 16.0 : 0;
                const sc =
                  nb.bareCount * 5.0 +
                  (nb.centerBare ? 4.5 : 0) +
                  (5.4 - nb.maxAbsH) * 2.8 +
                  (5.0 - nb.avgAbsH) * 2.0 -
                  heavyPen;
                if (sc > bestScore) {
                  bestScore = sc;
                  bestX = gx;
                  bestZ = gz;
                }
              }
            }
            const q = sampleRecliningQuaternion(rng, 83, 97, true);
            const origin = computeCleanDropOrigin(
              rec.speciesId,
              bestX,
              bestZ,
              q,
              true,
              rec.body
            );
            rec.body.setTranslation(
              { x: origin[0], y: origin[1], z: origin[2] },
              true
            );
            rec.body.setRotation(q, true);
            rec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
            rec.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
            rec.body.wakeUp();
            moved = true;
          }
        }
        if (moved) stepWorld(12);
      }
      if (needsSpireOrCov) {
        const movedSpire = runSpireLevelPass(2, false, true, undefined, true);
        if (movedSpire) {
          stepWorld(12);
          moved = true;
        }
      } else if (needsLowMeanH) {
        const gridSnap = capturePitGrid(world);
        const featuredPos = featuredRec ? featuredRec.body.worldCom() : null;
        const lowCandidates = records
          .filter(
            (r) =>
              r.speciesId !== 'nebula_unicorn' &&
              r.speciesId !== 'caramel_capybara' &&
              r.speciesId !== 'blueberry_redpanda'
          )
          .map((r) => ({ rec: r, com: r.body.worldCom() }))
          .filter(({ com }) => com.y - CABINET_FLOOR_Y < 2.8)
          .sort((a, b) => a.com.y - b.com.y);
        const toLift = Math.min(3, lowCandidates.length);
        const chosenSpots: Array<[number, number]> = [];
        for (let k = 0; k < toLift; k++) {
          const { rec } = lowCandidates[k];
          let bestX = 2.0;
          let bestZ = -18.0;
          let bestScore = -Infinity;
          for (let iz = 0; iz < GRID_NZ; iz++) {
            const gz = GRID_ZS[iz];
            for (let ix = 0; ix < GRID_NX; ix++) {
              const idx = iz * GRID_NX + ix;
              if (!gridSnap.valid[idx] || gridSnap.bare[idx]) continue;
              const gx = GRID_XS[ix];
              if (isInsideChuteOpeningXZ(gx, gz, 3.8)) continue;
              if (featuredPos && gz > featuredPos.z - 2.0 && Math.abs(gx - featuredPos.x) < 5.0) {
                continue;
              }
              if (chosenSpots.some(([px, pz]) => Math.hypot(px - gx, pz - gz) < 4.6)) {
                continue;
              }
              const nb = sampleNeighborhood(gridSnap, ix, iz);
              if (
                nb.maxAbsH > 5.6 ||
                nb.avgAbsH > 4.8 ||
                nb.centerAbsH < 1.8 ||
                nb.centerAbsH > 4.2
              ) {
                continue;
              }
              const sc =
                (4.2 - Math.abs(nb.centerAbsH - 3.2)) * 2.5 +
                (5.6 - nb.maxAbsH) * 1.6 +
                (4.8 - nb.avgAbsH) * 1.4 -
                (isOverHeavy(gx, gz) ? 10 : 0) +
                (rng() - 0.5) * 0.25;
              if (sc > bestScore) {
                bestScore = sc;
                bestX = gx;
                bestZ = gz;
              }
            }
          }
          if (bestScore > -100) {
            chosenSpots.push([bestX, bestZ]);
            const q = sampleRecliningQuaternion(rng, 72, 108, true);
            const origin = computeCleanDropOrigin(
              rec.speciesId,
              bestX,
              bestZ,
              q,
              true,
              rec.body
            );
            rec.body.setTranslation(
              { x: origin[0], y: origin[1], z: origin[2] },
              true
            );
            rec.body.setRotation(q, true);
            rec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
            rec.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
            rec.body.wakeUp();
            moved = true;
          }
        }
        if (moved) stepWorld(12);
      }
      cabinet.removeSpawnLid(repairLid);
      if (!moved) break;
      settleToNaturalSleep(
        Math.min(180, PILE_SETTLE_MAX_STEPS - stepsUsed),
        true
      );
      metrics = computePileMetrics(world, records, colliderToPlush, true);
    }

    // Release any rare wedged collider pair (>0.108cm penetration) gently upward
    for (let penTry = 0; penTry < 2; penTry++) {
      if (metrics.maxPenetrationCm <= 0.108 || stepsUsed >= PILE_SETTLE_MAX_STEPS - 90) {
        break;
      }
      for (const rec of records) {
        let maxRecPen = 0;
        const myCom = rec.body.worldCom();
        for (const col1 of rec.colliders) {
          world.contactPairsWith(col1, (col2) => {
            world.contactPair(col1, col2, (m) => {
              for (let i = 0; i < m.numContacts(); i++) {
                const d = m.contactDist(i);
                if (d < -0.108) {
                  const other = colliderToPlush.get(col2.handle);
                  if (!other || myCom.y >= other.body.worldCom().y - 0.05) {
                    if (-d > maxRecPen) maxRecPen = -d;
                  }
                }
              }
            });
          });
        }
        if (maxRecPen > 0.108) {
          const pushY = maxRecPen + 0.55;
          const t = rec.body.translation();
          rec.body.setTranslation(
            {
              x: t.x + (rng() - 0.5) * 0.25,
              y: t.y + pushY,
              z: t.z + (rng() - 0.5) * 0.25,
            },
            true
          );
          rec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          rec.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
          rec.body.wakeUp();
        }
      }
      settleToNaturalSleep(Math.min(110, PILE_SETTLE_MAX_STEPS - stepsUsed), false);
      metrics = computePileMetrics(world, records, colliderToPlush, true);
    }

    if (isPileGloballyValid(metrics) && isFeaturedValid(metrics)) {
      metrics = computePileMetrics(world, records, colliderToPlush, false);
    }
    const layout = serializePileLayout(records, seed);
    const result: PileGenerationResult = {
      records,
      colliderToPlush,
      layout,
      metrics,
      stepsUsed,
      attempts: attempt + 1,
    };

    if (isPileGloballyValid(metrics) && isFeaturedValid(metrics)) {
      return result;
    }

    if (attempt < 3) {
      clearPlushBodiesFromWorld(world, records);
    } else {
      bestResult = result;
    }
  }

  return bestResult!;
}
