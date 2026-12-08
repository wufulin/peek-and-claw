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
  type PokemonSpeciesId,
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
  speciesId: PokemonSpeciesId;
  nameCn: string;
  rarity: 'common' | 'rare' | 'legendary';
  /** Relative species size multiplier applied on top of global PLUSH_SCALE */
  baseScale: number;
  /** Physical mass in arcade units (grams / 100, e.g. Pikachu 240g -> 2.4) */
  mass: number;
  /** Unscaled approximate waist height (local +Y) */
  waistHeight: number;
  /** Unscaled approximate head crown height (local +Y) */
  crownHeight: number;
  /** Unscaled effective body radius */
  bodyRadius: number;
  /** Unscaled approximate head center (for visibility raychecks like Mew) */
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

export const PLUSH_CATALOG: Record<PokemonSpeciesId, PlushSpeciesPhysicsSpec> = {
  pikachu: {
    speciesId: 'pikachu',
    nameCn: '皮卡丘',
    rarity: 'common',
    baseScale: 1.04,
    mass: 2.4,
    waistHeight: 1.6,
    crownHeight: 4.35,
    bodyRadius: 1.5,
    headCenter: [0, 3.04, 0.14],
    colliders: [
      { kind: 'ellipsoid', pos: [0, 1.46, 0.0], radii: [1.5, 1.52, 1.4] },
      { kind: 'ellipsoid', pos: [0, 3.02, 0.16], radii: [1.43, 1.31, 1.35] },
      {
        kind: 'capsule',
        pos: [-1.18, 4.74, 0.1],
        halfHeight: 0.76,
        radius: 0.34,
        rotEuler: [0.08, 0, 0.48],
      },
      {
        kind: 'capsule',
        pos: [1.18, 4.74, 0.1],
        halfHeight: 0.76,
        radius: 0.34,
        rotEuler: [0.08, 0, -0.48],
      },
      {
        kind: 'capsule',
        pos: [1.14, 2.28, -1.56],
        halfHeight: 0.96,
        radius: 0.38,
        rotEuler: [0, 0.44, -0.34],
      },
      { kind: 'ball', pos: [-1.16, 1.78, 0.7], radius: 0.36 },
      { kind: 'ball', pos: [1.16, 1.78, 0.7], radius: 0.36 },
      { kind: 'ball', pos: [-0.82, 0.38, 0.96], radius: 0.48 },
      { kind: 'ball', pos: [0.82, 0.38, 0.96], radius: 0.48 },
    ],
  },
  eevee: {
    speciesId: 'eevee',
    nameCn: '伊布',
    rarity: 'common',
    baseScale: 1.02,
    mass: 2.6,
    waistHeight: 1.6,
    crownHeight: 4.38,
    bodyRadius: 1.46,
    headCenter: [0, 3.16, 0.22],
    colliders: [
      { kind: 'ellipsoid', pos: [0, 1.38, -0.04], radii: [1.32, 1.34, 1.42] },
      { kind: 'ball', pos: [0, 2.16, 0.24], radius: 1.26 },
      { kind: 'ellipsoid', pos: [0, 3.18, 0.22], radii: [1.34, 1.24, 1.26] },
      {
        kind: 'capsule',
        pos: [-1.26, 4.86, 0.14],
        halfHeight: 0.84,
        radius: 0.48,
        rotEuler: [0, 0.16, 0.48],
      },
      {
        kind: 'capsule',
        pos: [1.26, 4.86, 0.14],
        halfHeight: 0.84,
        radius: 0.48,
        rotEuler: [0, -0.16, -0.48],
      },
      {
        kind: 'capsule',
        pos: [1.62, 2.18, -0.96],
        halfHeight: 0.82,
        radius: 0.68,
        rotEuler: [-0.18, 0.24, -0.58],
      },
      { kind: 'ball', pos: [-0.78, 0.45, 0.94], radius: 0.36 },
      { kind: 'ball', pos: [0.78, 0.45, 0.94], radius: 0.36 },
    ],
  },
  rowlet: {
    speciesId: 'rowlet',
    nameCn: '木木枭',
    rarity: 'common',
    baseScale: 1.02,
    mass: 2.8,
    waistHeight: 1.82,
    crownHeight: 3.6,
    bodyRadius: 1.76,
    headCenter: [0, 2.38, 0.4],
    colliders: [
      { kind: 'ellipsoid', pos: [0, 1.84, 0.08], radii: [1.86, 1.79, 1.84] },
      {
        kind: 'capsule',
        pos: [0, 2.22, 1.18],
        halfHeight: 0.56,
        radius: 0.66,
        rotEuler: [0, 0, Math.PI * 0.5],
      },
      { kind: 'ball', pos: [0, 1.56, 1.48], radius: 0.44 },
      {
        kind: 'capsule',
        pos: [-1.66, 1.78, -0.05],
        halfHeight: 0.44,
        radius: 0.5,
        rotEuler: [0, 0, 0.18],
      },
      {
        kind: 'capsule',
        pos: [1.66, 1.78, -0.05],
        halfHeight: 0.44,
        radius: 0.5,
        rotEuler: [0, 0, -0.18],
      },
      { kind: 'ball', pos: [-0.62, 0.32, 0.62], radius: 0.36 },
      { kind: 'ball', pos: [0.62, 0.32, 0.62], radius: 0.36 },
    ],
  },
  cyndaquil: {
    speciesId: 'cyndaquil',
    nameCn: '火球鼠',
    rarity: 'common',
    baseScale: 1.0,
    mass: 2.35,
    waistHeight: 1.56,
    crownHeight: 4.1,
    bodyRadius: 1.44,
    headCenter: [0, 2.94, 0.35],
    colliders: [
      { kind: 'ellipsoid', pos: [0, 1.48, -0.08], radii: [1.38, 1.44, 1.48] },
      { kind: 'ball', pos: [0, 2.96, 0.24], radius: 1.16 },
      {
        kind: 'capsule',
        pos: [0, 2.94, 1.66],
        halfHeight: 0.52,
        radius: 0.48,
        rotEuler: [Math.PI * 0.5 - 0.14, 0, 0],
      },
      { kind: 'ball', pos: [-0.88, 3.63, -1.15], radius: 0.87 },
      { kind: 'ball', pos: [0.88, 3.63, -1.15], radius: 0.87 },
      { kind: 'ball', pos: [0, 4.26, -1.17], radius: 0.94 },
      { kind: 'ball', pos: [-1.14, 1.72, 0.72], radius: 0.34 },
      { kind: 'ball', pos: [1.14, 1.72, 0.72], radius: 0.34 },
      { kind: 'ball', pos: [-0.78, 0.38, 0.88], radius: 0.42 },
      { kind: 'ball', pos: [0.78, 0.38, 0.88], radius: 0.42 },
    ],
  },
  oshawott: {
    speciesId: 'oshawott',
    nameCn: '水水獭',
    rarity: 'common',
    baseScale: 1.02,
    mass: 2.45,
    waistHeight: 1.52,
    crownHeight: 4.35,
    bodyRadius: 1.42,
    headCenter: [0, 3.08, 0.12],
    colliders: [
      { kind: 'ellipsoid', pos: [0, 1.42, 0.04], radii: [1.38, 1.42, 1.4] },
      { kind: 'ellipsoid', pos: [0, 3.08, 0.12], radii: [1.44, 1.3, 1.34] },
      { kind: 'ball', pos: [-1.12, 3.82, 0.06], radius: 0.44 },
      { kind: 'ball', pos: [1.12, 3.82, 0.06], radius: 0.44 },
      { kind: 'ball', pos: [-1.2, 1.78, 0.65], radius: 0.34 },
      { kind: 'ball', pos: [1.2, 1.78, 0.65], radius: 0.34 },
      {
        kind: 'cuboid',
        pos: [0, 0.65, -1.42],
        halfExtents: [0.36, 0.2, 0.72],
        rotEuler: [0.2, 0, 0],
      },
      { kind: 'ball', pos: [-0.76, 0.38, 0.88], radius: 0.44 },
      { kind: 'ball', pos: [0.76, 0.38, 0.88], radius: 0.44 },
    ],
  },
  piplup: {
    speciesId: 'piplup',
    nameCn: '波加曼',
    rarity: 'common',
    baseScale: 1.02,
    mass: 2.4,
    waistHeight: 1.52,
    crownHeight: 4.4,
    bodyRadius: 1.42,
    headCenter: [0, 3.16, 0.12],
    colliders: [
      { kind: 'ellipsoid', pos: [0, 1.44, 0.02], radii: [1.38, 1.42, 1.36] },
      { kind: 'ball', pos: [0, 3.16, 0.12], radius: 1.32 },
      { kind: 'ball', pos: [0, 2.9, 1.54], radius: 0.36 },
      {
        kind: 'capsule',
        pos: [-1.36, 1.56, 0.36],
        halfHeight: 0.46,
        radius: 0.38,
        rotEuler: [0, 0.38, 0.28],
      },
      {
        kind: 'capsule',
        pos: [1.36, 1.56, 0.36],
        halfHeight: 0.46,
        radius: 0.38,
        rotEuler: [0, -0.38, -0.28],
      },
      { kind: 'ball', pos: [-0.72, 0.36, 0.86], radius: 0.44 },
      { kind: 'ball', pos: [0.72, 0.36, 0.86], radius: 0.44 },
    ],
  },
  gengar: {
    speciesId: 'gengar',
    nameCn: '耿鬼',
    rarity: 'rare',
    baseScale: 0.94,
    mass: 3.6,
    waistHeight: 1.98,
    crownHeight: 4.15,
    bodyRadius: 1.98,
    headCenter: [0, 2.55, 0.25],
    colliders: [
      { kind: 'ellipsoid', pos: [0, 2.02, 0.02], radii: [2.1, 1.92, 1.9] },
      { kind: 'ball', pos: [0, 3.96, -0.04], radius: 0.48 },
      {
        kind: 'capsule',
        pos: [0, 3.04, -1.4],
        halfHeight: 0.72,
        radius: 0.44,
        rotEuler: [-0.55, 0, 0],
      },
      {
        kind: 'capsule',
        pos: [-1.46, 3.74, 0.05],
        halfHeight: 0.56,
        radius: 0.44,
        rotEuler: [0, 0, 0.45],
      },
      {
        kind: 'capsule',
        pos: [1.46, 3.74, 0.05],
        halfHeight: 0.56,
        radius: 0.44,
        rotEuler: [0, 0, -0.45],
      },
      {
        kind: 'capsule',
        pos: [-1.88, 1.96, 0.78],
        halfHeight: 0.42,
        radius: 0.38,
        rotEuler: [-0.82, 0, -0.42],
      },
      {
        kind: 'capsule',
        pos: [1.88, 1.96, 0.78],
        halfHeight: 0.42,
        radius: 0.38,
        rotEuler: [-0.82, 0, 0.42],
      },
      { kind: 'ball', pos: [-0.98, 0.52, 0.85], radius: 0.56 },
      { kind: 'ball', pos: [0.98, 0.52, 0.85], radius: 0.56 },
    ],
  },
  snorlax: {
    speciesId: 'snorlax',
    nameCn: '卡比兽',
    rarity: 'rare',
    baseScale: 0.86,
    mass: 5.2,
    waistHeight: 2.08,
    crownHeight: 5.1,
    bodyRadius: 2.18,
    headCenter: [0, 3.82, 0.14],
    colliders: [
      { kind: 'ellipsoid', pos: [0, 2.02, 0], radii: [2.38, 2.04, 2.08] },
      { kind: 'ellipsoid', pos: [0, 3.82, 0.14], radii: [1.56, 1.34, 1.36] },
      { kind: 'ball', pos: [-1.05, 4.92, 0.08], radius: 0.44 },
      { kind: 'ball', pos: [1.05, 4.92, 0.08], radius: 0.44 },
      {
        kind: 'capsule',
        pos: [-2.15, 2.55, 0.65],
        halfHeight: 0.54,
        radius: 0.55,
        rotEuler: [-0.5, 0, -0.55],
      },
      {
        kind: 'capsule',
        pos: [2.15, 2.55, 0.65],
        halfHeight: 0.54,
        radius: 0.55,
        rotEuler: [-0.5, 0, 0.55],
      },
      { kind: 'ball', pos: [-1.38, 0.82, 1.72], radius: 0.82 },
      { kind: 'ball', pos: [1.38, 0.82, 1.72], radius: 0.82 },
    ],
  },
  mew: {
    speciesId: 'mew',
    nameCn: '梦幻',
    rarity: 'legendary',
    baseScale: 1.0,
    mass: 1.8,
    waistHeight: 1.78,
    crownHeight: 4.35,
    bodyRadius: 1.24,
    headCenter: [0, 3.24, 0.16],
    colliders: [
      { kind: 'ellipsoid', pos: [0, 1.76, 0.02], radii: [1.06, 1.3, 1.02] },
      { kind: 'ellipsoid', pos: [0, 3.22, 0.2], radii: [1.3, 1.16, 1.2] },
      { kind: 'ball', pos: [-0.84, 4.18, 0.08], radius: 0.42 },
      { kind: 'ball', pos: [0.84, 4.18, 0.08], radius: 0.42 },
      {
        kind: 'capsule',
        pos: [-0.92, 0.82, 0.66],
        halfHeight: 0.6,
        radius: 0.5,
        rotEuler: [0.35, -0.32, 0.25],
      },
      {
        kind: 'capsule',
        pos: [0.92, 0.82, 0.66],
        halfHeight: 0.6,
        radius: 0.5,
        rotEuler: [0.35, 0.32, -0.25],
      },
      {
        kind: 'capsule',
        pos: [0.95, 1.48, -1.38],
        halfHeight: 0.68,
        radius: 0.24,
        rotEuler: [-0.65, 0.35, -0.82],
      },
      {
        kind: 'capsule',
        pos: [1.85, 2.85, -1.2],
        halfHeight: 0.8,
        radius: 0.24,
        rotEuler: [0.22, 0.15, -0.35],
      },
      {
        kind: 'capsule',
        pos: [1.62, 4.28, -0.38],
        halfHeight: 0.68,
        radius: 0.24,
        rotEuler: [0.65, 0.12, 0.25],
      },
      { kind: 'ball', pos: [2.14, 4.95, 0.34], radius: 0.44 },
    ],
  },
};

export const SPECIES_ORDER: PokemonSpeciesId[] = [
  'pikachu',
  'eevee',
  'rowlet',
  'cyndaquil',
  'oshawott',
  'piplup',
  'gengar',
  'snorlax',
  'mew',
];

export function getEffectivePlushScale(speciesId: PokemonSpeciesId): number {
  return PLUSH_CATALOG[speciesId].baseScale * PLUSH_SCALE;
}

/**
 * Returns the volume-weighted local center of the compound collider in scaled world units.
 * Used when spawning plushies at a desired COM position with arbitrary 3D orientation so
 * extremities never intersect walls or floor on creation.
 */
export function getScaledLocalCenter(
  speciesId: PokemonSpeciesId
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

const speciesColliderDescCache = new Map<PokemonSpeciesId, RAPIER.ColliderDesc[]>();

function getOrBuildSpeciesColliderDescs(
  speciesId: PokemonSpeciesId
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
        24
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
  speciesId: PokemonSpeciesId,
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

/**
 * Deterministic FNV-1a 32-bit hash helper (used for catalogHash and layoutHash).
 */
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
    v: 1,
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
