export type PlushSpeciesId =
  | 'honey_bear'
  | 'cream_bunny'
  | 'peach_shiba'
  | 'berry_cat'
  | 'seasalt_penguin'
  | 'yuzu_duck'
  | 'blueberry_redpanda'
  | 'caramel_capybara'
  | 'nebula_unicorn';

export type GripPresetId = 'casual' | 'arcade' | 'hardcore';

export interface GripPresetConfig {
  id: GripPresetId;
  labelCn: string;
  labelEn: string;
  /** Relative multiplier on prong closing motor max torque */
  motorMaxForceScale: number;
  /** Static-friction pinch assist coefficient (multiplies contact normal force) */
  muAssist: number;
  /** Hold ratio during LIFTING phase (ramps from 1.0 to liftHoldRatio) */
  liftHoldRatio: number;
  /** Hold ratio at top / during RETURNING phase (classic arcade top-relax) */
  topHoldRatio: number;
  /** Rubber grip pad friction coefficient */
  tipFriction: number;
}

// ==================== RAPIER PHYSICS SCALE & SOLVER BASELINE ====================
export const PHYSICS_LENGTH_UNIT = 10; // 10 world units (cm) per Rapier simulation meter
export const FIXED_DT = 1 / 120; // 120Hz physics substep
export const MAX_SUBSTEPS_PER_FRAME = 6;
export const GRAVITY_Y = -320.0; // cm/s^2 (scaled arcade gravity)
export const SOLVER_ITERATIONS = 10;
export const CONTACT_NATURAL_FREQUENCY = 30.0;
export const NORMALIZED_ALLOWED_LINEAR_ERROR = 0.0015; // 0.015 cm at lengthUnit=10
export const NORMALIZED_PREDICTION_DISTANCE = 0.004; // 0.04 cm at lengthUnit=10

// ==================== GLOBAL ENTITY SCALES ====================
// Realistic palm-sized arcade plushies (17-32% smaller linearly / 42-69% smaller volume than v1)
// paired with a sleek, compact brushed-stainless Japanese UFO Catcher claw (~22% shorter prongs &
// ~37% narrower cylindrical hub than the previous oversized claw).
export const PLUSH_SCALE = 1.1;
export const CLAW_SCALE = 1.03;

// ==================== PLUSH MATERIAL PROPERTIES ====================
export const PLUSH_FRICTION = 1.0;
export const PLUSH_RESTITUTION = 0.03;
export const PLUSH_LINEAR_DAMPING = 0.12;
export const PLUSH_ANGULAR_DAMPING = 0.62;
export const PLUSH_SOFT_CCD_PREDICTION = 0.3;

// ==================== CABINET GEOMETRY (cm) ====================
export const CABINET_FLOOR_Y = -11.0;
export const CABINET_HALF_W = 13.5; // Total width 27.0 cm
export const CABINET_HEIGHT = 22.0; // y in [-11.0, +11.0]
export const CABINET_DEPTH = 38.0; // z in [-38.0, 0.0]
export const CABINET_FRONT_GLASS_Z = -0.35;

// Gentle rear floor ramp supporting natural multi-layer plush mountain stacking
export const SLOPE_START_Z = -24.0;
export const SLOPE_END_Z = -38.0;
export const SLOPE_HEIGHT = 0.45;

// Proportionally scaled front-left Prize Chute opening (7.8 x 7.8 cm) & 3.6 cm acrylic guard
export const CHUTE_HALF_W = 3.9;
export const CHUTE_HALF_D = 3.9;
export const CHUTE_CENTER_X = -9.3; // x in [-13.2, -5.4]
export const CHUTE_CENTER_Z = -4.55; // z in [-8.45, -0.65]
export const CHUTE_DROP_X = -9.4;
export const CHUTE_WALL_HEIGHT = 3.6;
export const CHUTE_SHAFT_DEPTH = 10.0;
export const CHUTE_CAPTURE_Y_OFFSET = -0.6;
export const CHUTE_SPAWN_EXCLUSION_MARGIN = 1.5;

// Decorative upper rear display rails (non-grabbable boutique showcase shelf above claw reach)
export const DISPLAY_RAIL_Z = -34.25;
export const DISPLAY_RAIL_YS: [number, number] = [5.5, 6.3];

// ==================== CLAW & GANTRY GEOMETRY ====================
export const WINCH_ANCHOR_Y = 8.75;
export const HUB_REST_OFFSET = 2.65; // hubWorldY at rest = +6.10 cm
export const HUB_REST_Y = WINCH_ANCHOR_Y - HUB_REST_OFFSET;
export const HUB_RADIUS = 0.86 * CLAW_SCALE;
export const PRONG_HINGE_RADIUS = 0.68 * CLAW_SCALE;
export const PRONG_HINGE_DROP = 0.74 * CLAW_SCALE;
export const PRONG_ARM_LEN = 3.95 * CLAW_SCALE;
export const PRONG_TIP_PAD = 0.16 * CLAW_SCALE;
export const PRONG_MAX_REACH_BELOW_HUB =
  PRONG_HINGE_DROP + PRONG_ARM_LEN + PRONG_TIP_PAD;
export const SAFETY_FLOOR_MARGIN = 0.25;

export const PRONG_OPEN_ANGLE = 0.64;
export const PRONG_IDLE_ANGLE = 0.14;
export const PRONG_CLOSE_TARGET_ANGLE = -0.09;
export const PRONG_MIN_LIMIT_ANGLE = -0.15;
export const PRONG_MAX_LIMIT_ANGLE = 0.7;

export const PRONG_AZIMUTHS: [number, number, number] = [
  -Math.PI / 6, // Front-right (-30 deg)
  Math.PI / 2, // Back (+90 deg -> -Z)
  (7 * Math.PI) / 6, // Front-left (+210 deg)
];

export const CLAW_BOUNDS = {
  minX: -9.8,
  maxX: 9.8,
  minZ: -31.5,
  maxZ: -4.55,
};

// ==================== COLLISION GROUPS (16-bit membership | 16-bit filter) ====================
export const CG_STATIC = 1 << 0;
export const CG_PLUSH = 1 << 1;
export const CG_PRONG = 1 << 2;
export const CG_HUB = 1 << 3;
export const CG_SPAWN_LID = 1 << 4;
export const CG_SHAFT_SENSOR = 1 << 5;

export function makeCollisionGroups(membership: number, filter: number): number {
  return ((membership & 0xffff) << 16) | (filter & 0xffff);
}

export const GROUPS_STATIC = makeCollisionGroups(
  CG_STATIC,
  CG_PLUSH | CG_PRONG | CG_HUB
);
export const GROUPS_PLUSH = makeCollisionGroups(
  CG_PLUSH,
  CG_STATIC | CG_PLUSH | CG_PRONG | CG_HUB | CG_SPAWN_LID | CG_SHAFT_SENSOR
);
export const GROUPS_PRONG = makeCollisionGroups(CG_PRONG, CG_STATIC | CG_PLUSH);
export const GROUPS_HUB = makeCollisionGroups(CG_HUB, CG_STATIC | CG_PLUSH);
export const GROUPS_SPAWN_LID = makeCollisionGroups(CG_SPAWN_LID, CG_PLUSH);
export const GROUPS_SHAFT_SENSOR = makeCollisionGroups(CG_SHAFT_SENSOR, CG_PLUSH);

// ==================== PILE COMPOSITION & GENERATION ====================
export const DEFAULT_PILE_COMPOSITION: Record<PlushSpeciesId, number> = {
  honey_bear: 15,
  cream_bunny: 14,
  peach_shiba: 14,
  berry_cat: 14,
  seasalt_penguin: 14,
  yuzu_duck: 13,
  blueberry_redpanda: 4,
  caramel_capybara: 3,
  nebula_unicorn: 1,
}; // 92 palm-sized Fluffyland plushies @ 1.10x scale: dense realistic ~2.6-layer plush mountain!

export const TOTAL_PILE_COUNT = Object.values(DEFAULT_PILE_COMPOSITION).reduce(
  (sum, n) => sum + n,
  0
);

export const PILE_SETTLE_MAX_STEPS = 950;
export const PILE_MAX_P95_HEIGHT_ABOVE_FLOOR = 8.2;
export const PILE_MAX_ALLOWED_PENETRATION = 0.12;
export const DEFAULT_PILE_SEED = 654321;

// Only the single-player opening is dressed. Races and restocks keep the
// original seeded scatter so existing clients still agree on the initial pile.
export const OPENING_DISPLAY = {
  seed: 35,
  frontRow: ['cream_bunny', 'honey_bear', 'seasalt_penguin', 'berry_cat', 'peach_shiba'],
} as const;
export const PILE_TEST_SEEDS = [
  11, 4242, 790521, 20261208, 31337, 99991, 123457, 654321,
] as const;

// ==================== GRIP FEEL PRESETS ====================
export const DEFAULT_GRIP_PRESET: GripPresetId = 'arcade';

export const GRIP_PRESETS: Record<GripPresetId, GripPresetConfig> = {
  casual: {
    id: 'casual',
    labelCn: '休闲畅抓',
    labelEn: 'Casual (Generous)',
    motorMaxForceScale: 2.15,
    muAssist: 24.0,
    liftHoldRatio: 0.96,
    topHoldRatio: 0.88,
    tipFriction: 1.55,
  },
  arcade: {
    id: 'arcade',
    labelCn: '真实街机',
    labelEn: 'Authentic Arcade',
    motorMaxForceScale: 1.54,
    muAssist: 12.0,
    liftHoldRatio: 0.5,
    topHoldRatio: 0.048,
    tipFriction: 0.65,
  },
  hardcore: {
    id: 'hardcore',
    labelCn: '硬核拟真',
    labelEn: 'Hardcore Realism',
    motorMaxForceScale: 1.0,
    muAssist: 0.2,
    liftHoldRatio: 0.42,
    topHoldRatio: 0.06,
    tipFriction: 0.4,
  },
};

export function getFloorSurfaceY(z: number): number {
  if (z >= SLOPE_START_Z) return CABINET_FLOOR_Y;
  const t = Math.min(
    1,
    Math.max(0, (SLOPE_START_Z - z) / (SLOPE_START_Z - SLOPE_END_Z))
  );
  return CABINET_FLOOR_Y + t * SLOPE_HEIGHT;
}
