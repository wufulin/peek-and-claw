import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import {
  CABINET_DEPTH,
  CABINET_HALF_W,
  CHUTE_HALF_D,
  CHUTE_HALF_W,
  DEFAULT_PILE_COMPOSITION,
  GROUPS_PLUSH,
  PLUSH_ANGULAR_DAMPING,
  PLUSH_FRICTION,
  PLUSH_LINEAR_DAMPING,
  PLUSH_RESTITUTION,
  PLUSH_SCALE,
  PLUSH_SOFT_CCD_PREDICTION,
  SLOPE_HEIGHT,
  type PlushSpeciesId,
} from '../PhysicsConfig';

export type PlushColliderPrimitive =
  | {
      kind: 'ball';
      pos: [number, number, number];
      radius: number;
      friction?: number;
    }
  | {
      kind: 'capsule';
      pos: [number, number, number];
      halfHeight: number;
      radius: number;
      rotEuler?: [number, number, number];
      friction?: number;
    }
  | {
      kind: 'cuboid';
      pos: [number, number, number];
      halfExtents: [number, number, number];
      rotEuler?: [number, number, number];
      friction?: number;
    }
  | {
      kind: 'ellipsoid';
      pos: [number, number, number];
      radii: [number, number, number];
      rotEuler?: [number, number, number];
      friction?: number;
    };

export interface PlushSpeciesPhysicsSpec {
  speciesId: PlushSpeciesId;
  nameCn: string;
  rarity: 'common' | 'rare' | 'legendary';
  /** Relative species size multiplier applied on top of global PLUSH_SCALE */
  baseScale: number;
  /** Physical mass in arcade units (grams / 100, e.g. Honey Bear 240g -> 2.4) */
  mass: number;
  /** Unscaled approximate waist height (local +Y) */
  waistHeight: number;
  /** Unscaled approximate head crown height (local +Y) */
  crownHeight: number;
  /** Unscaled effective body radius */
  bodyRadius: number;
  /** Unscaled approximate head center (for visibility raychecks like Nebula Unicorn) */
  headCenter: [number, number, number];
  /** Compound collider primitives in unscaled species local space */
  colliders: PlushColliderPrimitive[];
}

const tmpEuler = new THREE.Euler();
const tmpQuat = new THREE.Quaternion();

const ellipsoidPointsCache = new Map<string, Float32Array>();

/**
 * Generates deterministic unit sphere samples (Fibonacci lattice)
 * scaled into an ellipsoid point cloud for Rapier convexHull creation (cached by dimensions).
 */
export function buildEllipsoidPoints(
  rx: number,
  ry: number,
  rz: number,
  count = 16
): Float32Array {
  const key = `${rx.toFixed(4)}:${ry.toFixed(4)}:${rz.toFixed(4)}:${count}`;
  const cached = ellipsoidPointsCache.get(key);
  if (cached) return cached;
  const pts = new Float32Array(count * 3);
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    pts[i * 3] = Math.cos(theta) * r * rx;
    pts[i * 3 + 1] = y * ry;
    pts[i * 3 + 2] = Math.sin(theta) * r * rz;
  }
  ellipsoidPointsCache.set(key, pts);
  return pts;
}

export function estimatePrimitiveVolume(
  prim: PlushColliderPrimitive,
  scale: number
): number {
  const s3 = scale * scale * scale;
  switch (prim.kind) {
    case 'ball':
      return (4 / 3) * Math.PI * Math.pow(prim.radius, 3) * s3;
    case 'capsule':
      return (
        ((4 / 3) * Math.PI * Math.pow(prim.radius, 3) +
          Math.PI * prim.radius * prim.radius * (2 * prim.halfHeight)) *
        s3
      );
    case 'cuboid':
      return (
        8 *
        prim.halfExtents[0] *
        prim.halfExtents[1] *
        prim.halfExtents[2] *
        s3
      );
    case 'ellipsoid':
      return (
        (4 / 3) *
        Math.PI *
        prim.radii[0] *
        prim.radii[1] *
        prim.radii[2] *
        s3
      );
  }
}

export const PLUSH_CATALOG: Record<PlushSpeciesId, PlushSpeciesPhysicsSpec> = {
  honey_bear: {
    speciesId: 'honey_bear',
    nameCn: '蜂蜜小熊',
    rarity: 'common',
    baseScale: 1.02,
    mass: 2.4,
    waistHeight: 1.5,
    crownHeight: 4.18,
    bodyRadius: 1.42,
    headCenter: [0, 2.94, 0.08],
    colliders: [
      { kind: 'ellipsoid', pos: [0, 1.38, 0.0], radii: [1.46, 1.42, 1.36] },
      { kind: 'ellipsoid', pos: [0, 2.94, 0.12], radii: [1.36, 1.24, 1.3] },
      { kind: 'ball', pos: [0, 2.74, 1.1], radius: 0.52 },
      { kind: 'ball', pos: [-0.96, 3.88, -0.02], radius: 0.44 },
      { kind: 'ball', pos: [0.96, 3.88, -0.02], radius: 0.44 },
      { kind: 'ball', pos: [-1.18, 1.64, 0.62], radius: 0.42 },
      { kind: 'ball', pos: [1.18, 1.64, 0.62], radius: 0.42 },
      { kind: 'ball', pos: [-0.78, 0.44, 0.94], radius: 0.48 },
      { kind: 'ball', pos: [0.78, 0.44, 0.94], radius: 0.48 },
      { kind: 'ball', pos: [0, 0.78, -1.3], radius: 0.3 },
    ],
  },
  cream_bunny: {
    speciesId: 'cream_bunny',
    nameCn: '奶油垂耳兔',
    rarity: 'common',
    baseScale: 1.02,
    mass: 2.3,
    waistHeight: 1.48,
    crownHeight: 4.1,
    bodyRadius: 1.4,
    headCenter: [0, 2.9, 0.1],
    colliders: [
      { kind: 'ellipsoid', pos: [0, 1.36, 0.0], radii: [1.4, 1.38, 1.34] },
      { kind: 'ellipsoid', pos: [0, 2.9, 0.1], radii: [1.28, 1.2, 1.22] },
      {
        kind: 'capsule',
        pos: [-1.24, 2.58, 0.04],
        halfHeight: 0.58,
        radius: 0.36,
        rotEuler: [0.14, -0.16, -0.24],
      },
      {
        kind: 'capsule',
        pos: [1.24, 2.58, 0.04],
        halfHeight: 0.58,
        radius: 0.36,
        rotEuler: [0.14, 0.16, 0.24],
      },
      { kind: 'ball', pos: [-1.1, 1.62, 0.62], radius: 0.36 },
      { kind: 'ball', pos: [1.1, 1.62, 0.62], radius: 0.36 },
      { kind: 'ball', pos: [-0.72, 0.4, 0.94], radius: 0.46 },
      { kind: 'ball', pos: [0.72, 0.4, 0.94], radius: 0.46 },
      { kind: 'ball', pos: [0, 0.84, -1.34], radius: 0.44 },
    ],
  },
  peach_shiba: {
    speciesId: 'peach_shiba',
    nameCn: '蜜桃柴犬',
    rarity: 'common',
    baseScale: 1.0,
    mass: 2.5,
    waistHeight: 1.5,
    crownHeight: 4.3,
    bodyRadius: 1.4,
    headCenter: [0, 2.94, 0.12],
    colliders: [
      { kind: 'ellipsoid', pos: [0, 1.36, -0.02], radii: [1.38, 1.38, 1.36] },
      { kind: 'ellipsoid', pos: [0, 2.94, 0.14], radii: [1.36, 1.22, 1.28] },
      { kind: 'ball', pos: [0, 2.74, 1.16], radius: 0.52 },
      {
        kind: 'capsule',
        pos: [-0.88, 3.92, 0.08],
        halfHeight: 0.26,
        radius: 0.34,
        rotEuler: [0.08, 0, 0.34],
      },
      {
        kind: 'capsule',
        pos: [0.88, 3.92, 0.08],
        halfHeight: 0.26,
        radius: 0.34,
        rotEuler: [0.08, 0, -0.34],
      },
      { kind: 'ball', pos: [-1.1, 1.62, 0.62], radius: 0.36 },
      { kind: 'ball', pos: [1.1, 1.62, 0.62], radius: 0.36 },
      { kind: 'ball', pos: [-0.76, 0.4, 0.94], radius: 0.46 },
      { kind: 'ball', pos: [0.76, 0.4, 0.94], radius: 0.46 },
      { kind: 'ball', pos: [0, 1.3, -1.4], radius: 0.52 },
    ],
  },
  berry_cat: {
    speciesId: 'berry_cat',
    nameCn: '草莓三花猫',
    rarity: 'common',
    baseScale: 1.0,
    mass: 2.2,
    waistHeight: 1.46,
    crownHeight: 4.26,
    bodyRadius: 1.36,
    headCenter: [0, 2.9, 0.1],
    colliders: [
      { kind: 'ellipsoid', pos: [0, 1.34, 0.0], radii: [1.34, 1.34, 1.28] },
      { kind: 'ellipsoid', pos: [0, 2.9, 0.1], radii: [1.32, 1.2, 1.22] },
      {
        kind: 'capsule',
        pos: [-0.86, 3.88, 0.08],
        halfHeight: 0.24,
        radius: 0.32,
        rotEuler: [0.06, 0, 0.3],
      },
      {
        kind: 'capsule',
        pos: [0.86, 3.88, 0.08],
        halfHeight: 0.24,
        radius: 0.32,
        rotEuler: [0.06, 0, -0.3],
      },
      { kind: 'ball', pos: [-1.06, 1.58, 0.6], radius: 0.34 },
      { kind: 'ball', pos: [1.06, 1.58, 0.6], radius: 0.34 },
      { kind: 'ball', pos: [-0.72, 0.4, 0.9], radius: 0.44 },
      { kind: 'ball', pos: [0.72, 0.4, 0.9], radius: 0.44 },
      {
        kind: 'capsule',
        pos: [0.94, 1.62, -1.2],
        halfHeight: 0.64,
        radius: 0.3,
        rotEuler: [0.38, 0.28, -0.32],
      },
      { kind: 'ball', pos: [0.64, 0.92, -1.42], radius: 0.3 },
    ],
  },
  seasalt_penguin: {
    speciesId: 'seasalt_penguin',
    nameCn: '海盐企鹅',
    rarity: 'common',
    baseScale: 1.0,
    mass: 2.35,
    waistHeight: 1.66,
    crownHeight: 4.1,
    bodyRadius: 1.5,
    headCenter: [0, 2.98, 0.06],
    colliders: [
      { kind: 'ellipsoid', pos: [0, 1.72, 0.0], radii: [1.54, 1.74, 1.44] },
      { kind: 'ellipsoid', pos: [0, 2.98, 0.06], radii: [1.22, 1.12, 1.14] },
      { kind: 'ball', pos: [0, 2.86, 1.22], radius: 0.34 },
      {
        kind: 'capsule',
        pos: [-1.42, 1.66, 0.14],
        halfHeight: 0.36,
        radius: 0.3,
        rotEuler: [0.08, -0.18, -0.34],
      },
      {
        kind: 'capsule',
        pos: [1.42, 1.66, 0.14],
        halfHeight: 0.36,
        radius: 0.3,
        rotEuler: [0.08, 0.18, 0.34],
      },
      { kind: 'ball', pos: [-0.68, 0.3, 0.82], radius: 0.44 },
      { kind: 'ball', pos: [0.68, 0.3, 0.82], radius: 0.44 },
      { kind: 'ball', pos: [0, 0.64, -1.38], radius: 0.32 },
    ],
  },
  yuzu_duck: {
    speciesId: 'yuzu_duck',
    nameCn: '柚子小鸭',
    rarity: 'common',
    baseScale: 1.0,
    mass: 2.15,
    waistHeight: 1.5,
    crownHeight: 4.24,
    bodyRadius: 1.48,
    headCenter: [0, 2.82, 0.1],
    colliders: [
      { kind: 'ellipsoid', pos: [0, 1.36, -0.04], radii: [1.54, 1.42, 1.52] },
      { kind: 'ellipsoid', pos: [0, 2.82, 0.1], radii: [1.26, 1.16, 1.2] },
      { kind: 'ball', pos: [0.06, 3.96, 0.1], radius: 0.32 },
      { kind: 'ball', pos: [0, 2.74, 1.32], radius: 0.46 },
      { kind: 'ball', pos: [-1.42, 1.48, 0.04], radius: 0.44 },
      { kind: 'ball', pos: [1.42, 1.48, 0.04], radius: 0.44 },
      { kind: 'ball', pos: [-0.72, 0.28, 0.88], radius: 0.46 },
      { kind: 'ball', pos: [0.72, 0.28, 0.88], radius: 0.46 },
      { kind: 'ball', pos: [0, 0.96, -1.52], radius: 0.36 },
    ],
  },
  blueberry_redpanda: {
    speciesId: 'blueberry_redpanda',
    nameCn: '蓝莓小熊猫',
    rarity: 'rare',
    baseScale: 1.04,
    mass: 3.35,
    waistHeight: 1.66,
    crownHeight: 4.5,
    bodyRadius: 1.62,
    headCenter: [0, 3.08, 0.12],
    colliders: [
      { kind: 'ellipsoid', pos: [0, 1.48, 0.0], radii: [1.54, 1.5, 1.44] },
      { kind: 'ellipsoid', pos: [0, 3.08, 0.12], radii: [1.5, 1.28, 1.34] },
      { kind: 'ball', pos: [0, 2.86, 1.16], radius: 0.54 },
      { kind: 'ball', pos: [-1.04, 4.02, 0.04], radius: 0.48 },
      { kind: 'ball', pos: [1.04, 4.02, 0.04], radius: 0.48 },
      { kind: 'ball', pos: [-1.28, 1.76, 0.68], radius: 0.42 },
      { kind: 'ball', pos: [1.28, 1.76, 0.68], radius: 0.42 },
      { kind: 'ball', pos: [-0.86, 0.44, 1.04], radius: 0.52 },
      { kind: 'ball', pos: [0.86, 0.44, 1.04], radius: 0.52 },
      {
        kind: 'capsule',
        pos: [1.14, 1.26, -1.4],
        halfHeight: 0.88,
        radius: 0.46,
        rotEuler: [0.35, -0.42, -1.02],
      },
    ],
  },
  caramel_capybara: {
    speciesId: 'caramel_capybara',
    nameCn: '焦糖水豚',
    rarity: 'rare',
    baseScale: 1.08,
    mass: 3.9,
    waistHeight: 1.82,
    crownHeight: 4.92,
    bodyRadius: 1.94,
    headCenter: [0, 3.16, 0.36],
    colliders: [
      { kind: 'ellipsoid', pos: [0, 1.66, -0.06], radii: [2.04, 1.8, 1.98] },
      { kind: 'ellipsoid', pos: [0, 3.16, 0.36], radii: [1.42, 1.18, 1.5] },
      { kind: 'ellipsoid', pos: [0, 3.02, 1.44], radii: [0.88, 0.68, 0.72] },
      { kind: 'ball', pos: [0, 4.44, 0.38], radius: 0.5 },
      { kind: 'ball', pos: [-1.56, 1.76, 0.88], radius: 0.46 },
      { kind: 'ball', pos: [1.56, 1.76, 0.88], radius: 0.46 },
      { kind: 'ball', pos: [-1.08, 0.5, 1.24], radius: 0.58 },
      { kind: 'ball', pos: [1.08, 0.5, 1.24], radius: 0.58 },
    ],
  },
  nebula_unicorn: {
    speciesId: 'nebula_unicorn',
    nameCn: '星云独角兽',
    rarity: 'legendary',
    baseScale: 1.02,
    mass: 3.95,
    waistHeight: 1.52,
    crownHeight: 4.65,
    bodyRadius: 1.36,
    headCenter: [0, 2.94, 0.14],
    colliders: [
      { kind: 'ellipsoid', pos: [0, 1.38, 0.0], radii: [1.32, 1.38, 1.28] },
      { kind: 'ellipsoid', pos: [0, 2.94, 0.14], radii: [1.24, 1.16, 1.24] },
      { kind: 'ball', pos: [0, 2.74, 1.12], radius: 0.52 },
      {
        kind: 'capsule',
        pos: [0, 4.18, 0.56],
        halfHeight: 0.32,
        radius: 0.2,
        rotEuler: [0.28, 0, 0],
      },
      { kind: 'ball', pos: [-0.84, 3.92, 0.08], radius: 0.36 },
      { kind: 'ball', pos: [0.84, 3.92, 0.08], radius: 0.36 },
      {
        kind: 'capsule',
        pos: [0.04, 3.04, -0.88],
        halfHeight: 0.72,
        radius: 0.4,
        rotEuler: [0.18, 0, 0],
      },
      { kind: 'ball', pos: [-1.18, 1.92, -0.58], radius: 0.4 },
      { kind: 'ball', pos: [1.18, 1.92, -0.58], radius: 0.4 },
      { kind: 'ball', pos: [-1.04, 1.64, 0.58], radius: 0.34 },
      { kind: 'ball', pos: [1.04, 1.64, 0.58], radius: 0.34 },
      { kind: 'ball', pos: [-0.72, 0.4, 0.92], radius: 0.46 },
      { kind: 'ball', pos: [0.72, 0.4, 0.92], radius: 0.46 },
      {
        kind: 'capsule',
        pos: [0.64, 1.36, -1.32],
        halfHeight: 0.64,
        radius: 0.38,
        rotEuler: [-0.24, 0.4, -0.66],
      },
    ],
  },
};

export const SPECIES_ORDER: PlushSpeciesId[] = [
  'honey_bear',
  'cream_bunny',
  'peach_shiba',
  'berry_cat',
  'seasalt_penguin',
  'yuzu_duck',
  'blueberry_redpanda',
  'caramel_capybara',
  'nebula_unicorn',
];

export function getEffectivePlushScale(speciesId: PlushSpeciesId): number {
  return PLUSH_CATALOG[speciesId].baseScale * PLUSH_SCALE;
}

export function getScaledLocalCenter(
  speciesId: PlushSpeciesId
): [number, number, number] {
  const spec = PLUSH_CATALOG[speciesId];
  const scale = getEffectivePlushScale(speciesId);
  let wx = 0;
  let wy = 0;
  let wz = 0;
  let totalV = 0;
  for (const prim of spec.colliders) {
    const v = estimatePrimitiveVolume(prim, scale);
    wx += prim.pos[0] * scale * v;
    wy += prim.pos[1] * scale * v;
    wz += prim.pos[2] * scale * v;
    totalV += v;
  }
  if (totalV <= 0) return [0, 2.0 * scale, 0];
  return [wx / totalV, wy / totalV, wz / totalV];
}

const speciesColliderDescCache = new Map<PlushSpeciesId, RAPIER.ColliderDesc[]>();

function getOrBuildSpeciesColliderDescs(
  speciesId: PlushSpeciesId
): RAPIER.ColliderDesc[] {
  const cached = speciesColliderDescCache.get(speciesId);
  if (cached) return cached;

  const spec = PLUSH_CATALOG[speciesId];
  const scale = getEffectivePlushScale(speciesId);
  const volumes = spec.colliders.map((c) => estimatePrimitiveVolume(c, scale));
  const totalVol = volumes.reduce((s, v) => s + v, 0) || 1;
  const descs: RAPIER.ColliderDesc[] = [];

  for (let i = 0; i < spec.colliders.length; i++) {
    const prim = spec.colliders[i];
    const partMass = Math.max(0.02, (spec.mass * volumes[i]) / totalVol);
    let desc: RAPIER.ColliderDesc | null = null;

    if (prim.kind === 'ball') {
      desc = RAPIER.ColliderDesc.ball(prim.radius * scale);
    } else if (prim.kind === 'capsule') {
      desc = RAPIER.ColliderDesc.capsule(
        prim.halfHeight * scale,
        prim.radius * scale
      );
    } else if (prim.kind === 'cuboid') {
      desc = RAPIER.ColliderDesc.cuboid(
        prim.halfExtents[0] * scale,
        prim.halfExtents[1] * scale,
        prim.halfExtents[2] * scale
      );
    } else if (prim.kind === 'ellipsoid') {
      const pts = buildEllipsoidPoints(
        prim.radii[0] * scale,
        prim.radii[1] * scale,
        prim.radii[2] * scale,
        16
      );
      desc = RAPIER.ColliderDesc.convexHull(pts);
      if (!desc) {
        const avgR = ((prim.radii[0] + prim.radii[1] + prim.radii[2]) / 3) * scale;
        desc = RAPIER.ColliderDesc.ball(avgR);
      }
    }

    if (!desc) continue;

    desc
      .setTranslation(
        prim.pos[0] * scale,
        prim.pos[1] * scale,
        prim.pos[2] * scale
      )
      .setFriction(prim.friction ?? PLUSH_FRICTION)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Average)
      .setRestitution(PLUSH_RESTITUTION)
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setMass(partMass)
      .setCollisionGroups(GROUPS_PLUSH)
      .setActiveEvents(
        RAPIER.ActiveEvents.COLLISION_EVENTS |
          RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS
      )
      .setContactForceEventThreshold(8.0);

    if ('rotEuler' in prim && prim.rotEuler) {
      tmpEuler.set(prim.rotEuler[0], prim.rotEuler[1], prim.rotEuler[2], 'XYZ');
      tmpQuat.setFromEuler(tmpEuler);
      desc.setRotation({
        x: tmpQuat.x,
        y: tmpQuat.y,
        z: tmpQuat.z,
        w: tmpQuat.w,
      });
    }

    descs.push(desc);
  }

  speciesColliderDescCache.set(speciesId, descs);
  return descs;
}

export function createPlushRigidBody(
  world: RAPIER.World,
  speciesId: PlushSpeciesId,
  pos: [number, number, number],
  quat: { x: number; y: number; z: number; w: number } = { x: 0, y: 0, z: 0, w: 1 }
): { body: RAPIER.RigidBody; colliders: RAPIER.Collider[] } {
  const rbDesc = RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(pos[0], pos[1], pos[2])
    .setRotation(quat)
    .setLinearDamping(PLUSH_LINEAR_DAMPING)
    .setAngularDamping(PLUSH_ANGULAR_DAMPING)
    .setCcdEnabled(true)
    .setSoftCcdPrediction(PLUSH_SOFT_CCD_PREDICTION)
    .setCanSleep(true);

  const body = world.createRigidBody(rbDesc);
  const descs = getOrBuildSpeciesColliderDescs(speciesId);
  const created: RAPIER.Collider[] = new Array(descs.length);
  for (let i = 0; i < descs.length; i++) {
    created[i] = world.createCollider(descs[i], body);
  }

  return { body, colliders: created };
}

export function fnv1aHex(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export const CATALOG_HASH = fnv1aHex(
  JSON.stringify({
    v: 2,
    PLUSH_SCALE,
    CABINET_HALF_W,
    CABINET_DEPTH,
    CHUTE_HALF_W,
    CHUTE_HALF_D,
    SLOPE_HEIGHT,
    DEFAULT_PILE_COMPOSITION,
    PLUSH_CATALOG,
  })
);
