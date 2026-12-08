import RAPIER from '@dimforge/rapier3d-compat';
import {
  CABINET_DEPTH,
  CABINET_FLOOR_Y,
  CABINET_FRONT_GLASS_Z,
  CABINET_HALF_W,
  CG_HUB,
  CG_PRONG,
  CG_STATIC,
  CHUTE_CAPTURE_Y_OFFSET,
  CHUTE_CENTER_X,
  CHUTE_CENTER_Z,
  CHUTE_HALF_D,
  CHUTE_HALF_W,
  CHUTE_SHAFT_DEPTH,
  CHUTE_WALL_HEIGHT,
  DECOR_BALL_POS,
  DECOR_BALL_RADIUS,
  DISPLAY_RAIL_YS,
  DISPLAY_RAIL_Z,
  GROUPS_SHAFT_SENSOR,
  GROUPS_SPAWN_LID,
  GROUPS_STATIC,
  makeCollisionGroups,
  SLOPE_END_Z,
  SLOPE_HEIGHT,
  SLOPE_START_Z,
} from './PhysicsConfig';

export type StaticSurfaceKind =
  | 'floor'
  | 'ramp'
  | 'wall'
  | 'acrylic'
  | 'shaft'
  | 'rail'
  | 'decor';

export interface CabinetColliderHandles {
  shaftSensor: RAPIER.Collider;
  colliderKinds: Map<number, StaticSurfaceKind>;
  addSpawnLid: () => RAPIER.Collider;
  removeSpawnLid: (lid: RAPIER.Collider | null) => void;
}

/**
 * Builds all static cabinet colliders for the pile pit, gentle rear ramp,
 * enlarged 8.4x8.4 Prize Chute + acrylic guard walls, shaft capture sensor,
 * rear decorative display rails, and containment walls.
 */
export function buildCabinetStaticColliders(
  world: RAPIER.World
): CabinetColliderHandles {
  const colliderKinds = new Map<number, StaticSurfaceKind>();

  const addStaticBox = (
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
    kind: StaticSurfaceKind,
    friction = 0.85,
    restitution = 0.05
  ): RAPIER.Collider => {
    const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
      .setTranslation(cx, cy, cz)
      .setFriction(friction)
      .setRestitution(restitution)
      .setCollisionGroups(GROUPS_STATIC);
    const col = world.createCollider(desc);
    colliderKinds.set(col.handle, kind);
    return col;
  };

  const floorThickness = 0.8;
  const floorCenterY = CABINET_FLOOR_Y - floorThickness * 0.5;
  const chuteRightX = CHUTE_CENTER_X + CHUTE_HALF_W; // -4.8
  const chuteBackZ = CHUTE_CENTER_Z - CHUTE_HALF_D; // -8.95
  const chuteFrontZ = CHUTE_CENTER_Z + CHUTE_HALF_D; // -0.55

  // 1) Main floor slabs leaving an exact open 8.4 x 8.4 cm cutout at front-left chute
  addStaticBox(
    (chuteRightX + CABINET_HALF_W) * 0.5,
    floorCenterY,
    -CABINET_DEPTH * 0.5,
    (CABINET_HALF_W - chuteRightX) * 0.5,
    floorThickness * 0.5,
    CABINET_DEPTH * 0.5,
    'floor',
    0.92,
    0.04
  );

  addStaticBox(
    (-CABINET_HALF_W + chuteRightX) * 0.5,
    floorCenterY,
    (-CABINET_DEPTH + chuteBackZ) * 0.5,
    (chuteRightX - -CABINET_HALF_W) * 0.5,
    floorThickness * 0.5,
    (chuteBackZ - -CABINET_DEPTH) * 0.5,
    'floor',
    0.92,
    0.04
  );

  // Small lip strip between chute front edge and z = 0 front bezel
  if (Math.abs(chuteFrontZ) > 0.05) {
    addStaticBox(
      (-CABINET_HALF_W + chuteRightX) * 0.5,
      floorCenterY,
      chuteFrontZ * 0.5,
      (chuteRightX - -CABINET_HALF_W) * 0.5,
      floorThickness * 0.5,
      Math.abs(chuteFrontZ) * 0.5,
      'floor',
      0.92,
      0.04
    );
  }

  // Thin left strip between left cabinet wall (-13.5) and chute left edge (-13.2)
  const chuteLeftX = CHUTE_CENTER_X - CHUTE_HALF_W;
  if (chuteLeftX > -CABINET_HALF_W + 0.05) {
    addStaticBox(
      (-CABINET_HALF_W + chuteLeftX) * 0.5,
      floorCenterY,
      CHUTE_CENTER_Z,
      (chuteLeftX - -CABINET_HALF_W) * 0.5,
      floorThickness * 0.5,
      CHUTE_HALF_D,
      'floor',
      0.92,
      0.04
    );
  }

  // 2) Gentle rear floor ramp (wedge convex hull rising 0 -> SLOPE_HEIGHT from z=-24 to z=-38)
  const rampHalfW = CABINET_HALF_W - 0.05;
  const rampVerts = new Float32Array([
    // Front bottom edge at SLOPE_START_Z
    -rampHalfW, CABINET_FLOOR_Y, SLOPE_START_Z,
    rampHalfW, CABINET_FLOOR_Y, SLOPE_START_Z,
    // Rear bottom edge at SLOPE_END_Z
    -rampHalfW, CABINET_FLOOR_Y, SLOPE_END_Z,
    rampHalfW, CABINET_FLOOR_Y, SLOPE_END_Z,
    // Rear top edge at SLOPE_END_Z
    -rampHalfW, CABINET_FLOOR_Y + SLOPE_HEIGHT, SLOPE_END_Z,
    rampHalfW, CABINET_FLOOR_Y + SLOPE_HEIGHT, SLOPE_END_Z,
  ]);
  const rampDesc = RAPIER.ColliderDesc.convexHull(rampVerts);
  if (rampDesc) {
    rampDesc
      .setFriction(0.95)
      .setRestitution(0.04)
      .setCollisionGroups(GROUPS_STATIC);
    const rampCol = world.createCollider(rampDesc);
    colliderKinds.set(rampCol.handle, 'ramp');
  }

  // 3) Deep recessed Prize Chute shaft (10 cm deep)
  const shaftMidY = CABINET_FLOOR_Y - CHUTE_SHAFT_DEPTH * 0.5;
  addStaticBox(
    chuteRightX + 0.2,
    shaftMidY,
    CHUTE_CENTER_Z,
    0.2,
    CHUTE_SHAFT_DEPTH * 0.5,
    CHUTE_HALF_D + 0.2,
    'shaft',
    0.2,
    0.04
  );
  addStaticBox(
    chuteLeftX - 0.2,
    shaftMidY,
    CHUTE_CENTER_Z,
    0.2,
    CHUTE_SHAFT_DEPTH * 0.5,
    CHUTE_HALF_D + 0.2,
    'shaft',
    0.2,
    0.04
  );
  addStaticBox(
    CHUTE_CENTER_X,
    shaftMidY,
    chuteBackZ - 0.2,
    CHUTE_HALF_W + 0.2,
    CHUTE_SHAFT_DEPTH * 0.5,
    0.2,
    'shaft',
    0.2,
    0.04
  );
  addStaticBox(
    CHUTE_CENTER_X,
    shaftMidY,
    chuteFrontZ + 0.2,
    CHUTE_HALF_W + 0.2,
    CHUTE_SHAFT_DEPTH * 0.5,
    0.2,
    'shaft',
    0.2,
    0.04
  );
  // Catch bottom inside chute shaft
  addStaticBox(
    CHUTE_CENTER_X,
    CABINET_FLOOR_Y - CHUTE_SHAFT_DEPTH,
    CHUTE_CENTER_Z,
    CHUTE_HALF_W + 0.4,
    0.4,
    CHUTE_HALF_D + 0.4,
    'shaft',
    0.7,
    0.04
  );

  // 4) Acrylic chute guard walls (right, back, front) — height covers visual 4.0cm glass + cobalt top rim (-6.86)
  const wallHalfT = 0.2;
  const guardColliderH = CHUTE_WALL_HEIGHT + 0.24;
  addStaticBox(
    chuteRightX,
    CABINET_FLOOR_Y + guardColliderH * 0.5,
    CHUTE_CENTER_Z,
    wallHalfT,
    guardColliderH * 0.5,
    CHUTE_HALF_D + 0.06,
    'acrylic',
    0.32,
    0.08
  );
  addStaticBox(
    CHUTE_CENTER_X,
    CABINET_FLOOR_Y + guardColliderH * 0.5,
    chuteBackZ,
    CHUTE_HALF_W + 0.06,
    guardColliderH * 0.5,
    wallHalfT,
    'acrylic',
    0.32,
    0.08
  );
  addStaticBox(
    CHUTE_CENTER_X,
    CABINET_FLOOR_Y + guardColliderH * 0.5,
    chuteFrontZ,
    CHUTE_HALF_W + 0.06,
    guardColliderH * 0.5,
    wallHalfT,
    'acrylic',
    0.32,
    0.08
  );

  // 5) Shaft capture sensor volume starting below floor lip (CABINET_FLOOR_Y - 0.6)
  const sensorTopY = CABINET_FLOOR_Y + CHUTE_CAPTURE_Y_OFFSET;
  const sensorBotY = CABINET_FLOOR_Y - CHUTE_SHAFT_DEPTH + 0.4;
  const sensorHalfH = (sensorTopY - sensorBotY) * 0.5;
  const shaftSensor = world.createCollider(
    RAPIER.ColliderDesc.cuboid(
      CHUTE_HALF_W - 0.15,
      sensorHalfH,
      CHUTE_HALF_D - 0.15
    )
      .setTranslation(
        CHUTE_CENTER_X,
        (sensorTopY + sensorBotY) * 0.5,
        CHUTE_CENTER_Z
      )
      .setSensor(true)
      .setCollisionGroups(GROUPS_SHAFT_SENSOR)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)
  );

  // 6) Rear decorative upper display rails (static capsules colliding with claw hub/prongs;
  // plushie spawn/pour drops clear the display shelf cleanly without snagging on the tension rods)
  const GROUPS_DISPLAY_RAIL = makeCollisionGroups(CG_STATIC, CG_PRONG | CG_HUB);
  for (const ry of DISPLAY_RAIL_YS) {
    const railCol = world.createCollider(
      RAPIER.ColliderDesc.capsule(CABINET_HALF_W - 0.6, 0.2)
        .setTranslation(0, ry, DISPLAY_RAIL_Z)
        .setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 })
        .setFriction(0.5)
        .setCollisionGroups(GROUPS_DISPLAY_RAIL)
    );
    colliderKinds.set(railCol.handle, 'rail');
  }

  // 7) Decorative front-right Ultra Ball static collider
  const ballCol = world.createCollider(
    RAPIER.ColliderDesc.ball(DECOR_BALL_RADIUS)
      .setTranslation(
        DECOR_BALL_POS[0],
        DECOR_BALL_POS[1] + DECOR_BALL_RADIUS,
        DECOR_BALL_POS[2]
      )
      .setFriction(0.6)
      .setRestitution(0.08)
      .setCollisionGroups(GROUPS_STATIC)
  );
  colliderKinds.set(ballCol.handle, 'decor');

  // 8) Cabinet interior glass/back containment walls + ceiling (thick 6cm slabs prevent tunneling)
  const wallThick = 6.0;
  const wallHalfH = 22.0;
  // Left wall
  addStaticBox(
    -CABINET_HALF_W - wallThick * 0.5,
    0.0,
    -CABINET_DEPTH * 0.5,
    wallThick * 0.5,
    wallHalfH,
    CABINET_DEPTH * 0.5 + wallThick,
    'wall',
    0.35,
    0.04
  );
  // Right wall
  addStaticBox(
    CABINET_HALF_W + wallThick * 0.5,
    0.0,
    -CABINET_DEPTH * 0.5,
    wallThick * 0.5,
    wallHalfH,
    CABINET_DEPTH * 0.5 + wallThick,
    'wall',
    0.35,
    0.04
  );
  // Back wall
  addStaticBox(
    0,
    0.0,
    -CABINET_DEPTH - wallThick * 0.5,
    CABINET_HALF_W + wallThick,
    wallHalfH,
    wallThick * 0.5,
    'wall',
    0.35,
    0.04
  );
  // Front glass
  addStaticBox(
    0,
    0.0,
    CABINET_FRONT_GLASS_Z + wallThick * 0.5,
    CABINET_HALF_W + wallThick,
    wallHalfH,
    wallThick * 0.5,
    'acrylic',
    0.3,
    0.04
  );
  // Ceiling
  addStaticBox(
    0,
    13.5 + wallThick * 0.5,
    -CABINET_DEPTH * 0.5,
    CABINET_HALF_W + wallThick,
    wallThick * 0.5,
    CABINET_DEPTH * 0.5 + wallThick,
    'wall',
    0.35,
    0.04
  );

  // Temporary spawn lid covering the chute during pile generation / pre-settle
  const addSpawnLid = (): RAPIER.Collider => {
    // Invisible vertical chimney recessed cleanly outside the upper chute rim so upper-layer
    // plushies settle completely behind the acrylic guard without overhanging the cobalt top rail
    return world.createCollider(
      RAPIER.ColliderDesc.cuboid(
        CHUTE_HALF_W + 0.48,
        11.0,
        CHUTE_HALF_D + 0.48
      )
        .setTranslation(
          CHUTE_CENTER_X,
          CABINET_FLOOR_Y + CHUTE_WALL_HEIGHT + 0.24 + 11.0,
          CHUTE_CENTER_Z
        )
        .setFriction(0.15)
        .setRestitution(0.05)
        .setCollisionGroups(GROUPS_SPAWN_LID)
    );
  };

  const removeSpawnLid = (lid: RAPIER.Collider | null): void => {
    if (lid) {
      world.removeCollider(lid, true);
    }
  };

  return {
    shaftSensor,
    colliderKinds,
    addSpawnLid,
    removeSpawnLid,
  };
}
