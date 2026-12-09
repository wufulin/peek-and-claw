export type PokemonSpeciesId =
  | 'pikachu'
  | 'eevee'
  | 'rowlet'
  | 'cyndaquil'
  | 'oshawott'
  | 'piplup'
  | 'gengar'
  | 'snorlax'
  | 'mew';

export type GripPresetId = 'casual' | 'arcade' | 'hardcore';

export interface GripPresetConfig {
  id: GripPresetId;
  labelCn: string;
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
export const PLUSH_SCALE = 1.205;
export const CLAW_SCALE = 1.25;

// ==================== PLUSH MATERIAL PROPERTIES ====================
export const PLUSH_FRICTION = 1.05;
export const PLUSH_RESTITUTION = 0.03;
export const PLUSH_LINEAR_DAMPING = 0.12;
export const PLUSH_ANGULAR_DAMPING = 0.8;
export const PLUSH_SOFT_CCD_PREDICTION = 0.3;

// ==================== CABINET GEOMETRY (cm) ====================
export const CABINET_FLOOR_Y = -11.0;
export const CABINET_HALF_W = 13.5; // Total width 27.0 cm
export const CABINET_HEIGHT = 22.0; // y in [-11.0, +11.0]
export const CABINET_DEPTH = 38.0; // z in [-38.0, 0.0]
export const CABINET_FRONT_GLASS_Z = -0.35;

// Gentle rear floor ramp replacing the old 2cm step podium
export const SLOPE_START_Z = -24.0;
export const SLOPE_END_Z = -38.0;
export const SLOPE_HEIGHT = 0.45;

// Enlarged front-left Prize Chute opening (8.4 x 8.4 cm) & 4.0 cm acrylic guard
export const CHUTE_HALF_W = 4.2;
export const CHUTE_HALF_D = 4.2;
export const CHUTE_CENTER_X = -9.0; // x in [-13.2, -4.8]
export const CHUTE_CENTER_Z = -4.75; // z in [-8.95, -0.55]
export const CHUTE_DROP_X = -9.15;
export const CHUTE_WALL_HEIGHT = 4.0;
export const CHUTE_SHAFT_DEPTH = 10.0;
export const CHUTE_CAPTURE_Y_OFFSET = -0.6;
export const CHUTE_SPAWN_EXCLUSION_MARGIN = 1.65;

// Decorative upper rear display rails (inspired by real claw machines, non-grabbable)
// Closely spaced double chest bars (y = 5.50, 6.30) keep all 5 showcase heads/beaks/eyes proudly above
// while clearing rear-row plushie spawn trajectories cleanly!
export const DISPLAY_RAIL_Z = -34.25;
export const DISPLAY_RAIL_YS: [number, number] = [5.5, 6.3];

// Decorative front-right Ultra Ball static prop
export const DECOR_BALL_POS: [number, number, number] = [11.2, CABINET_FLOOR_Y, -3.2];
export const DECOR_BALL_RADIUS = 0.88;

// ==================== CLAW & GANTRY GEOMETRY ====================
export const WINCH_ANCHOR_Y = 8.75;
export const HUB_REST_OFFSET = 2.75; // hubWorldY at rest = +6.00 cm
export const HUB_REST_Y = WINCH_ANCHOR_Y - HUB_REST_OFFSET;
export const HUB_RADIUS = 1.26 * CLAW_SCALE;
export const PRONG_HINGE_RADIUS = 0.7 * CLAW_SCALE;
export const PRONG_HINGE_DROP = 0.76 * CLAW_SCALE;
export const PRONG_ARM_LEN = 3.95 * CLAW_SCALE;
export const PRONG_TIP_PAD = 0.18 * CLAW_SCALE;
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
  maxZ: -4.75,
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
export const DEFAULT_PILE_COMPOSITION: Record<PokemonSpeciesId, number> = {
  pikachu: 10,
  eevee: 8,
  rowlet: 11,
  cyndaquil: 8,
  oshawott: 9,
  piplup: 9,
  gengar: 2,
  snorlax: 2,
  mew: 1,
}; // 60 plushies @ 1.202x uniform 2-layer pile with unburied heavy halo: fast settle, >=86% cov, ~5.5-5.85 meanH, P95 <= 8.4cm

export const TOTAL_PILE_COUNT = Object.values(DEFAULT_PILE_COMPOSITION).reduce(
  (sum, n) => sum + n,
  0
);

export const PILE_SETTLE_MAX_STEPS = 900;
export const PILE_MAX_P95_HEIGHT_ABOVE_FLOOR = 8.5; // y <= -2.5
export const PILE_MAX_ALLOWED_PENETRATION = 0.12;
export const DEFAULT_PILE_SEED = 654321;
export const PILE_TEST_SEEDS = [
  11, 4242, 790521, 20261208, 31337, 99991, 123457, 654321,
] as const;

// ==================== GRIP FEEL PRESETS (CALIBRATED IN PHASE 2) ====================
export const DEFAULT_GRIP_PRESET: GripPresetId = 'arcade';

export const GRIP_PRESETS: Record<GripPresetId, GripPresetConfig> = {
  casual: {
    id: 'casual',
    labelCn: '休闲畅抓',
    motorMaxForceScale: 1.85,
    muAssist: 18.0,
    liftHoldRatio: 0.94,
    topHoldRatio: 0.82,
    tipFriction: 1.45,
  },
  arcade: {
    id: 'arcade',
    labelCn: '真实街机',
    motorMaxForceScale: 1.28,
    muAssist: 12.2,
    liftHoldRatio: 0.74,
    topHoldRatio: 0.085,
    tipFriction: 0.53,
  },
  hardcore: {
    id: 'hardcore',
    labelCn: '硬核拟真',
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
