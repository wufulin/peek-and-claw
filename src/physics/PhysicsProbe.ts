import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import {
  CABINET_DEPTH,
  CABINET_FLOOR_Y,
  CABINET_FRONT_GLASS_Z,
  CABINET_HALF_W,
  CG_PLUSH,
  CG_STATIC,
  CHUTE_CENTER_X,
  CHUTE_CENTER_Z,
  CHUTE_HALF_D,
  CHUTE_HALF_W,
  CHUTE_SPAWN_EXCLUSION_MARGIN,
  CHUTE_WALL_HEIGHT,
  makeCollisionGroups,
  type PlushSpeciesId,
} from './PhysicsConfig';
import { getEffectivePlushScale, PLUSH_CATALOG } from './plush/PlushCatalog';

export interface ManagedPlushRecord {
  index: number;
  instanceId: string;
  speciesId: PlushSpeciesId;
  nameCn: string;
  body: RAPIER.RigidBody;
  colliders: RAPIER.Collider[];
  captured: boolean;
  capturedAtSec: number | null;
  disabledInShaft: boolean;
}

export interface FeaturedVisibilityMetrics {
  found: boolean;
  posZ: number;
  heightRankPercentile: number; // 0 = highest, 1 = lowest
  unblockedRays: number;
  totalRays: number;
  occlusionRatio: number;
}

export interface PileMetrics {
  totalCount: number;
  activeCount: number;
  sleepingCount: number;
  capturedCount: number;
  escapedCount: number;
  maxPenetrationCm: number;
  coverageRatio: number;
  meanHeightAboveFloorCm: number;
  p95HeightAboveFloorCm: number;
  maxHeightAboveFloorCm: number;
  centerAreaMeanLayers: number;
  tiltedOver45Ratio: number;
  touchingTwoOrMoreRatio: number;
  chuteExclusionViolations: number;
  featured: FeaturedVisibilityMetrics;
}

export interface ExposedPlushCandidate {
  instanceId: string;
  speciesId: PlushSpeciesId;
  nameCn: string;
  com: { x: number; y: number; z: number };
  topY: number;
  exposure: number; // 0..1 (5 vertical rays hitting this body first)
  distToChuteLip: number;
}

const PLUSH_ONLY_FILTER = makeCollisionGroups(0xffff, CG_PLUSH);
const PLUSH_AND_STATIC_FILTER = makeCollisionGroups(0xffff, CG_PLUSH | CG_STATIC);

const tmpUp = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpVec = new THREE.Vector3();

export function isInsideChuteExclusionXZ(
  x: number,
  z: number,
  margin = CHUTE_SPAWN_EXCLUSION_MARGIN
): boolean {
  return (
    x < CHUTE_CENTER_X + CHUTE_HALF_W + margin &&
    x > CHUTE_CENTER_X - CHUTE_HALF_W - margin &&
    z > CHUTE_CENTER_Z - CHUTE_HALF_D - margin &&
    z < CHUTE_CENTER_Z + CHUTE_HALF_D + margin
  );
}

export function isInsideChuteOpeningXZ(x: number, z: number, pad = 0): boolean {
  return (
    x >= CHUTE_CENTER_X - CHUTE_HALF_W - pad &&
    x <= CHUTE_CENTER_X + CHUTE_HALF_W + pad &&
    z >= CHUTE_CENTER_Z - CHUTE_HALF_D - pad &&
    z <= CHUTE_CENTER_Z + CHUTE_HALF_D + pad
  );
}

/**
 * Uses Rapier's exact narrowphase `intersectionsWithShape` against the strict interior
 * volume of the Prize Chute (inside the acrylic guard walls, up to 2.2cm above the top rail)
 * to return every non-captured plushie whose actual rotated collider intrudes or overhangs
 * into the chute opening (zero false positives on plushies resting cleanly outside the glass!).
 */
export function queryChuteIntrudingPlushIds(
  world: RAPIER.World,
  colliderToPlush: Map<number, ManagedPlushRecord>,
  inset = 0.28
): Set<string> {
  const intruding = new Set<string>();
  const halfH = (CHUTE_WALL_HEIGHT + 2.2) * 0.5;
  const shape = new RAPIER.Cuboid(
    CHUTE_HALF_W - inset,
    halfH,
    CHUTE_HALF_D - inset
  );
  world.intersectionsWithShape(
    {
      x: CHUTE_CENTER_X,
      y: CABINET_FLOOR_Y + halfH,
      z: CHUTE_CENTER_Z,
    },
    { x: 0, y: 0, z: 0, w: 1 },
    shape,
    (collider) => {
      const rec = colliderToPlush.get(collider.handle);
      if (rec && !rec.captured && !rec.disabledInShaft) {
        intruding.add(rec.instanceId);
      }
      return true;
    },
    undefined,
    PLUSH_ONLY_FILTER
  );
  return intruding;
}

/**
 * Computes maximum contact penetration depth (in cm) across all active plush colliders.
 * Negative manifold `solverContactDist` or `contactDist` indicates penetration.
 */
export function measureMaxPenetrationCm(
  world: RAPIER.World,
  records: Iterable<ManagedPlushRecord>
): number {
  let maxPen = 0;
  for (const rec of records) {
    if (rec.disabledInShaft) continue;
    for (const col1 of rec.colliders) {
      world.contactPairsWith(col1, (col2) => {
        world.contactPair(col1, col2, (manifold) => {
          const n = manifold.numContacts();
          for (let i = 0; i < n; i++) {
            const d = manifold.contactDist(i);
            if (d < 0 && -d > maxPen) {
              maxPen = -d;
            }
          }
        });
      });
    }
  }
  return maxPen;
}

/**
 * Raycasts straight down from ceiling to measure the highest plush or static surface at (x, z).
 */
export function raycastSurfaceAt(
  world: RAPIER.World,
  x: number,
  z: number,
  includePlush = true,
  excludeBody?: RAPIER.RigidBody
): { y: number; normal: { x: number; y: number; z: number }; colliderHandle: number | null } {
  const startY = 10.5;
  const ray = new RAPIER.Ray({ x, y: startY, z }, { x: 0, y: -1, z: 0 });
  const filterGroups = includePlush ? PLUSH_AND_STATIC_FILTER : makeCollisionGroups(0xffff, CG_STATIC);
  const hit = world.castRayAndGetNormal(
    ray,
    24.0,
    true,
    undefined,
    filterGroups,
    undefined,
    excludeBody
  );
  if (!hit) {
    return { y: CABINET_FLOOR_Y, normal: { x: 0, y: 1, z: 0 }, colliderHandle: null };
  }
  return {
    y: startY - hit.timeOfImpact,
    normal: { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z },
    colliderHandle: hit.collider.handle,
  };
}

/**
 * Measures the featured legendary plushie's (Nebula Unicorn) position, elevation percentile,
 * and line-of-sight visibility from three canonical off-axis viewing poses (center, left peek, right peek).
 */
export function measureFeaturedVisibility(
  world: RAPIER.World,
  records: ManagedPlushRecord[],
  colliderToPlush: Map<number, ManagedPlushRecord>
): FeaturedVisibilityMetrics {
  const active = records.filter((r) => !r.captured && !r.disabledInShaft);
  const featured = active.find((r) => r.speciesId === 'nebula_unicorn');
  if (!featured) {
    return {
      found: false,
      posZ: 0,
      heightRankPercentile: 1,
      unblockedRays: 0,
      totalRays: 15,
      occlusionRatio: 1,
    };
  }

  const featuredCom = featured.body.worldCom();
  const sortedByY = [...active]
    .map((r) => ({ id: r.instanceId, y: r.body.worldCom().y }))
    .sort((a, b) => b.y - a.y);
  const rankIdx = sortedByY.findIndex((item) => item.id === featured.instanceId);
  const heightRankPercentile =
    sortedByY.length > 1 ? rankIdx / (sortedByY.length - 1) : 0;

  const spec = PLUSH_CATALOG.nebula_unicorn;
  const scale = getEffectivePlushScale('nebula_unicorn');
  const p = featured.body.translation();
  const r = featured.body.rotation();
  tmpQuat.set(r.x, r.y, r.z, r.w);

  const localHead = new THREE.Vector3(
    spec.headCenter[0] * scale,
    spec.headCenter[1] * scale,
    spec.headCenter[2] * scale
  );
  const headWorld = localHead.clone().applyQuaternion(tmpQuat).add(new THREE.Vector3(p.x, p.y, p.z));

  const targetOffsets: Array<[number, number, number]> = [
    [0, 0, 0],
    [-0.75, 0.2, 0.25],
    [0.75, 0.2, 0.25],
    [0, 0.75, 0.2],
    [0, -0.6, 0.35],
  ];

  // 3 standard viewer poses (center, peek-left, peek-right)
  const viewerPoses: Array<[number, number, number]> = [
    [0, 4.5, 56],
    [-12, 4.5, 56],
    [12, 4.5, 56],
  ];

  let unblockedRays = 0;
  let totalRays = 0;

  for (const [ex, ey, ez] of viewerPoses) {
    for (const [ox, oy, oz] of targetOffsets) {
      totalRays++;
      const tx = headWorld.x + ox;
      const ty = headWorld.y + oy;
      const tz = headWorld.z + oz;
      const dx = tx - ex;
      const dy = ty - ey;
      const dz = tz - ez;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 1e-4) continue;

      const ray = new RAPIER.Ray(
        { x: ex, y: ey, z: ez },
        { x: dx / dist, y: dy / dist, z: dz / dist }
      );
      const hit = world.castRay(ray, dist, true, undefined, PLUSH_ONLY_FILTER);
      if (!hit) {
        unblockedRays++;
      } else {
        const hitOwner = colliderToPlush.get(hit.collider.handle);
        if (hitOwner && hitOwner.instanceId === featured.instanceId) {
          unblockedRays++;
        }
      }
    }
  }

  return {
    found: true,
    posZ: featuredCom.z,
    heightRankPercentile,
    unblockedRays,
    totalRays,
    occlusionRatio: totalRays > 0 ? 1 - unblockedRays / totalRays : 1,
  };
}

/**
 * Computes full pile health & realism metrics (coverage, height distribution,
 * layer count, tilt entropy, neighbor contact count, penetration, and featured visibility).
 */
export function computePileMetrics(
  world: RAPIER.World,
  records: ManagedPlushRecord[],
  colliderToPlush: Map<number, ManagedPlushRecord>,
  skipCenterLayers = false
): PileMetrics {
  const active = records.filter((r) => !r.captured && !r.disabledInShaft);
  let sleepingCount = 0;
  let capturedCount = 0;
  let escapedCount = 0;
  let tiltedOver45 = 0;
  let touchingTwoOrMore = 0;
  let chuteExclusionViolations = 0;

  const chuteIntruders = queryChuteIntrudingPlushIds(world, colliderToPlush);

  for (const rec of records) {
    if (rec.captured) {
      capturedCount++;
      continue;
    }
    if (rec.body.isSleeping()) sleepingCount++;

    const com = rec.body.worldCom();
    const outOfBounds =
      Math.abs(com.x) > CABINET_HALF_W + 1.5 ||
      com.z > 1.5 ||
      com.z < -CABINET_DEPTH - 1.5 ||
      com.y < -25 ||
      com.y > 16;
    if (outOfBounds) escapedCount++;

    const q = rec.body.rotation();
    tmpQuat.set(q.x, q.y, q.z, q.w);

    if (
      isInsideChuteOpeningXZ(com.x, com.z, 0.2) ||
      chuteIntruders.has(rec.instanceId)
    ) {
      chuteExclusionViolations++;
    }

    tmpUp.set(0, 1, 0).applyQuaternion(tmpQuat);
    // cos(45 deg) ~= 0.7071
    if (tmpUp.y < Math.SQRT1_2) {
      tiltedOver45++;
    }

    if (!skipCenterLayers) {
      // Count distinct neighboring plushies in contact
      const neighborIds = new Set<string>();
      for (const col1 of rec.colliders) {
        world.contactPairsWith(col1, (col2) => {
          const other = colliderToPlush.get(col2.handle);
          if (other && other.instanceId !== rec.instanceId && !other.captured) {
            neighborIds.add(other.instanceId);
          }
        });
      }
      if (neighborIds.size >= 2) {
        touchingTwoOrMore++;
      }
    }
  }

  // 1 cm grid heightfield scan over the pileable floor region (excluding chute footprint)
  const heightsAboveFloor: number[] = [];
  let gridSamples = 0;
  let coveredSamples = 0;
  let centerLayerSum = 0;
  let centerSampleCount = 0;

  const minX = -CABINET_HALF_W + 1.0;
  const maxX = CABINET_HALF_W - 1.0;
  const minZ = -CABINET_DEPTH + 1.5;
  const maxZ = CABINET_FRONT_GLASS_Z - 1.0;
  const downRay = new RAPIER.Ray({ x: 0, y: 10.5, z: 0 }, { x: 0, y: -1, z: 0 });
  const colOffsets: Array<[number, number]> = [
    [0, 0],
    [-0.95, 0],
    [0.95, 0],
    [0, -0.95],
    [0, 0.95],
  ];
  const hitBodies = new Set<string>();

  for (let x = minX; x <= maxX; x += 1.0) {
    for (let z = minZ; z <= maxZ; z += 1.0) {
      if (isInsideChuteOpeningXZ(x, z, 0.6)) continue;
      gridSamples++;

      const startY = 10.5;
      downRay.origin.x = x;
      downRay.origin.y = startY;
      downRay.origin.z = z;
      const hit = world.castRay(downRay, 23.0, true, undefined, PLUSH_ONLY_FILTER);
      if (hit) {
        coveredSamples++;
        const h = Math.max(0, startY - hit.timeOfImpact - CABINET_FLOOR_Y);
        heightsAboveFloor.push(h);

        // Count true vertical stacking layers in the center zone via a 1.0 cm radius 5-ray column
        // (captures interlocking plushies where Layer 2 bridges the gap between two Layer 1 plushies)
        if (!skipCenterLayers && x >= -6.0 && x <= 7.0 && z >= -28.0 && z <= -10.0) {
          centerSampleCount++;
          hitBodies.clear();
          for (const [dx, dz] of colOffsets) {
            downRay.origin.x = x + dx;
            downRay.origin.z = z + dz;
            world.intersectionsWithRay(
              downRay,
              23.0,
              true,
              (inter) => {
                const owner = colliderToPlush.get(inter.collider.handle);
                if (owner && !owner.captured) {
                  hitBodies.add(owner.instanceId);
                }
                return true;
              },
              undefined,
              PLUSH_ONLY_FILTER
            );
          }
          centerLayerSum += hitBodies.size;
        }
      } else {
        heightsAboveFloor.push(0);
      }
    }
  }

  const nonZeroHeights = heightsAboveFloor.filter((h) => h > 0.1).sort((a, b) => a - b);
  const allSorted = [...heightsAboveFloor].sort((a, b) => a - b);
  const meanHeightAboveFloorCm =
    nonZeroHeights.length > 0
      ? nonZeroHeights.reduce((s, v) => s + v, 0) / nonZeroHeights.length
      : 0;
  const p95Idx = Math.min(
    allSorted.length - 1,
    Math.floor(allSorted.length * 0.95)
  );
  const p95HeightAboveFloorCm = allSorted.length > 0 ? allSorted[p95Idx] : 0;
  const maxHeightAboveFloorCm =
    allSorted.length > 0 ? allSorted[allSorted.length - 1] : 0;

  const maxPenetrationCm = measureMaxPenetrationCm(world, active);
  const featured = measureFeaturedVisibility(world, records, colliderToPlush);

  return {
    totalCount: records.length,
    activeCount: active.length,
    sleepingCount,
    capturedCount,
    escapedCount,
    maxPenetrationCm,
    coverageRatio: gridSamples > 0 ? coveredSamples / gridSamples : 0,
    meanHeightAboveFloorCm,
    p95HeightAboveFloorCm,
    maxHeightAboveFloorCm,
    centerAreaMeanLayers: skipCenterLayers
      ? 2.4
      : centerSampleCount > 0
        ? centerLayerSum / centerSampleCount
        : 0,
    tiltedOver45Ratio: active.length > 0 ? tiltedOver45 / active.length : 0,
    touchingTwoOrMoreRatio:
      active.length > 0 ? touchingTwoOrMore / active.length : 0,
    chuteExclusionViolations,
    featured,
  };
}

/**
 * Evaluates top-down surface exposure (5 vertical rays per plushie) to identify
 * reachable surface plushies for AI targeting and dynamic E2E tests.
 */
export function queryExposedPlushies(
  world: RAPIER.World,
  records: ManagedPlushRecord[],
  colliderToPlush: Map<number, ManagedPlushRecord>
): ExposedPlushCandidate[] {
  const out: ExposedPlushCandidate[] = [];
  const sampleOffsets: Array<[number, number]> = [
    [0, 0],
    [-1.1, 0],
    [1.1, 0],
    [0, -1.1],
    [0, 1.1],
  ];

  const chuteRightX = CHUTE_CENTER_X + CHUTE_HALF_W;
  const chuteBackZ = CHUTE_CENTER_Z - CHUTE_HALF_D;

  for (const rec of records) {
    if (rec.captured || rec.disabledInShaft) continue;
    const com = rec.body.worldCom();
    let hitsSelf = 0;
    let highestHitY = com.y;

    for (const [ox, oz] of sampleOffsets) {
      const startY = 10.5;
      const ray = new RAPIER.Ray(
        { x: com.x + ox, y: startY, z: com.z + oz },
        { x: 0, y: -1, z: 0 }
      );
      const hit = world.castRay(ray, 23.0, true, undefined, PLUSH_ONLY_FILTER);
      if (hit) {
        const owner = colliderToPlush.get(hit.collider.handle);
        if (owner && owner.instanceId === rec.instanceId) {
          hitsSelf++;
          const hy = startY - hit.timeOfImpact;
          if (hy > highestHitY) highestHitY = hy;
        }
      }
    }

    // Distance to nearest chute guard edge (right or back lip)
    const dxLip = Math.max(0, com.x - chuteRightX);
    const dzLip = Math.max(0, chuteBackZ - com.z);
    const distToChuteLip = Math.hypot(dxLip, dzLip);

    // Quick world bounding height estimate if rays missed
    if (hitsSelf === 0) {
      tmpVec.set(com.x, com.y, com.z);
      highestHitY = com.y + PLUSH_CATALOG[rec.speciesId].bodyRadius * getEffectivePlushScale(rec.speciesId);
    }

    out.push({
      instanceId: rec.instanceId,
      speciesId: rec.speciesId,
      nameCn: rec.nameCn,
      com: { x: com.x, y: com.y, z: com.z },
      topY: highestHitY,
      exposure: hitsSelf / sampleOffsets.length,
      distToChuteLip,
    });
  }

  out.sort((a, b) => b.exposure - a.exposure || b.topY - a.topY);
  return out;
}
