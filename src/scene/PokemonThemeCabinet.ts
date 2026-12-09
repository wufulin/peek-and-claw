import * as THREE from 'three';
import {
  CABINET_FLOOR_Y,
  CHUTE_CENTER_X,
  CHUTE_CENTER_Z,
  CHUTE_HALF_D,
  CHUTE_HALF_W,
  CHUTE_SHAFT_DEPTH,
  CHUTE_WALL_HEIGHT,
  SLOPE_END_Z,
  SLOPE_HEIGHT,
  SLOPE_START_Z,
  type ClawSimulationSnapshot,
} from '../physics/ClawPhysicsWorld';
import {
  CLAW_BOUNDS,
  CLAW_SCALE,
  DECOR_BALL_POS,
  DISPLAY_RAIL_YS,
  DISPLAY_RAIL_Z,
  HUB_REST_OFFSET,
  type PokemonSpeciesId,
} from '../physics/PhysicsConfig';
import {
  createArcadeFloorTexture,
  createChuteBadgeTexture,
  createContactShadowMesh,
  createContrastEnhancedBackdrop,
  createFallbackSkyTexture,
} from './PlushMaterials';
import {
  createMergedStaticPlushie,
  mergeStaticGroupMeshes,
  PlushInstancePool,
} from './PlushInstancePool';

export interface CabinetController {
  readonly root: THREE.Group;
  readonly jitterAnchor: THREE.Vector3;
  setGridVisible: (visible: boolean) => void;
  updateGantry: (inputX: number, inputZ: number, dtSec: number) => void;
  updateAnimation?: (dtSec: number, elapsedSec: number) => void;
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const tmpNormalVec = new THREE.Vector3();

/**
 * Pokémon Legends Three-Bay Arcade Cabinet with Live 120Hz Rapier3D Multi-Instance Plush Pile.
 *
 * Physical & visual features:
 * - Real floor cutout leading into a 10 cm recessed Prize Chute drop shaft & 4.0 cm acrylic guards
 * - Gentle rear floor ramp (z = -24..-38, +0.45 cm) supporting natural multi-layer plush stacking
 * - Upper rear double tension display rails with 5 static decorative showcase plushies
 * - High-performance instanced rendering (PlushInstancePool) for ~60 dynamic plushies (~52 draw calls)
 * - 1.25x scaled 3-prong Pokéball claw with raycasted surface-normal-aligned aiming reticle
 * - Uniformly scaled Live Rival Arena in the Right Neighbor Bay for AI / Online PvP
 */
export class PokemonThemeCabinet implements CabinetController {
  public readonly root = new THREE.Group();
  public readonly dims = {
    mainWidth: 27,
    height: 22,
    depth: 38,
  };
  public readonly jitterAnchor = new THREE.Vector3(0, -4.5, -18);

  private readonly gridGroup = new THREE.Group();
  private readonly xBridge = new THREE.Group();
  private readonly gantryCarriage = new THREE.Group();
  private readonly clawPendulum = new THREE.Group();
  private readonly cordMesh!: THREE.Mesh;
  private readonly collarMesh!: THREE.Mesh;
  private readonly clawHub = new THREE.Group();
  private readonly prongPivots: THREE.Group[] = [];
  private readonly dropGuideLine!: THREE.Mesh;
  private readonly targetReticle: THREE.Group;
  private readonly laserRings: THREE.Mesh[] = [];
  private laserGuideEnabled = true;
  private readonly mainPlushPool = new PlushInstancePool({
    maxPerSpecies: 20,
    castShadows: true,
  });
  private readonly sparkles: THREE.Group;
  private readonly staticCabinetGroup = new THREE.Group();
  private displayRailGroup: THREE.Group | null = null;
  private displayRailShowcaseCount = 0;

  // Live Rival Arena in Right Neighbor Bay (uniformly scaled by RIVAL_X_SCALE so plushies are never distorted)
  private static readonly RIVAL_X_SCALE = 22.8 / 27.0;
  private readonly rightStaticShowcaseGroup = new THREE.Group();
  private readonly rivalLiveGroup = new THREE.Group();
  private readonly rivalArenaScaledGroup = new THREE.Group();
  private readonly rivalXBridge = new THREE.Group();
  private readonly rivalCarriage = new THREE.Group();
  private readonly rivalPendulum = new THREE.Group();
  private rivalCordMesh!: THREE.Mesh;
  private rivalCollarMesh!: THREE.Mesh;
  private readonly rivalClawHub = new THREE.Group();
  private readonly rivalProngPivots: THREE.Group[] = [];
  private rivalReticle!: THREE.Group;
  private rivalGuideLine!: THREE.Mesh;
  private readonly rivalPlushPool = new PlushInstancePool({
    maxPerSpecies: 20,
    castShadows: false,
  });

  private clawPos = { x: 0, z: -18 };
  private clawBounds = { ...CLAW_BOUNDS };

  constructor() {
    this.root.add(this.staticCabinetGroup);
    this.buildLighting();
    this.buildMainCabinet();
    this.buildAdjacentCabinets();
    this.buildOptionalDepthGrid();
    const gantryParts = this.buildPokeballGantryAndClaw();
    this.cordMesh = gantryParts.cord;
    this.collarMesh = gantryParts.collar;
    this.dropGuideLine = gantryParts.guideLine;
    this.targetReticle = gantryParts.reticle;
    this.sparkles = this.buildPokemonPlushies();
    // Batch all static opaque main-cabinet structural meshes by material (identical visuals, ~65 fewer draw calls)
    mergeStaticGroupMeshes(this.staticCabinetGroup);
  }

  private loadBackdropMaterial(
    assetUrl: string,
    fallbackColors: [string, string, string],
    tintHex: string,
    tintStrength: number,
    bottomLift: [string, string],
    emissiveIntensity = 0.34
  ): THREE.MeshStandardMaterial {
    const fallbackTex = createFallbackSkyTexture(...fallbackColors);
    const mat = new THREE.MeshStandardMaterial({
      map: fallbackTex,
      emissiveMap: fallbackTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity,
      roughness: 0.9,
      metalness: 0.0,
    });

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const enhanced = createContrastEnhancedBackdrop(
        img,
        tintHex,
        tintStrength,
        bottomLift
      );
      mat.map = enhanced;
      mat.emissiveMap = enhanced;
      mat.needsUpdate = true;
    };
    img.src = assetUrl;

    return mat;
  }

  private buildLighting(): void {
    const hemi = new THREE.HemisphereLight(0xf6faff, 0x7b98c4, 0.5);
    this.root.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfffaf0, 1.76);
    keyLight.position.set(8.5, 21, 9);
    keyLight.target.position.set(0, -6.5, -19.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 8;
    keyLight.shadow.camera.far = 54;
    keyLight.shadow.camera.left = -13.8;
    keyLight.shadow.camera.right = 13.8;
    keyLight.shadow.camera.top = 13.5;
    keyLight.shadow.camera.bottom = -14.5;
    keyLight.shadow.bias = -0.00045;
    keyLight.shadow.normalBias = 0.03;
    keyLight.shadow.radius = 2.0;
    this.root.add(keyLight);
    this.root.add(keyLight.target);

    const leftFill = new THREE.PointLight(0xbce2ff, 7.2, 46, 1.5);
    leftFill.position.set(-11, 5.5, -5);
    this.root.add(leftFill);

    const rightFill = new THREE.PointLight(0xffe7c7, 6.8, 46, 1.5);
    rightFill.position.set(11, 5.5, -5);
    this.root.add(rightFill);

    const legendsRim = new THREE.PointLight(0xffdf85, 8.8, 24, 1.6);
    legendsRim.position.set(0, 0.4, -27.5);
    this.root.add(legendsRim);
  }

  /**
   * Builds the glossy arcade deck with a real physical & visual rectangular cutout
   * at the front-left Prize Chute so captured plushies drop straight down into the dark shaft!
   */
  private buildHoistCutoutFloor(w: number, d: number, floorY: number): void {
    const halfW = w * 0.5;
    const shape = new THREE.Shape();
    // Shape in 2D (x = worldX, y = -worldZ in [0, d])
    shape.moveTo(-halfW, 0);
    shape.lineTo(halfW, 0);
    shape.lineTo(halfW, d);
    shape.lineTo(-halfW, d);
    shape.closePath();

    // Rectangular cutout matching the exact Rapier3D Prize Chute hole
    const holeMinX = CHUTE_CENTER_X - CHUTE_HALF_W;
    const holeMaxX = CHUTE_CENTER_X + CHUTE_HALF_W;
    const holeMinY = -(CHUTE_CENTER_Z + CHUTE_HALF_D); // 0.95
    const holeMaxY = -(CHUTE_CENTER_Z - CHUTE_HALF_D); // 7.55

    const hole = new THREE.Path();
    hole.moveTo(holeMinX, holeMinY);
    hole.lineTo(holeMaxX, holeMinY);
    hole.lineTo(holeMaxX, holeMaxY);
    hole.lineTo(holeMinX, holeMaxY);
    hole.closePath();
    shape.holes.push(hole);

    const geo = new THREE.ShapeGeometry(shape, 4);
    // Remap planar UVs cleanly to [0, 1] x [0, 1] so the Pokéball floor texture aligns seamlessly
    const posAttr = geo.attributes.position;
    const uvAttr = geo.attributes.uv;
    for (let i = 0; i < posAttr.count; i++) {
      const px = posAttr.getX(i);
      const py = posAttr.getY(i);
      uvAttr.setXY(i, (px + halfW) / w, py / d);
    }
    uvAttr.needsUpdate = true;

    const floorTex = createArcadeFloorTexture();
    const floorMat = new THREE.MeshPhysicalMaterial({
      map: floorTex,
      roughness: 0.16,
      metalness: 0.05,
      clearcoat: 0.96,
      clearcoatRoughness: 0.1,
    });

    const floorMesh = new THREE.Mesh(geo, floorMat);
    floorMesh.rotation.x = -Math.PI * 0.5;
    floorMesh.position.set(0, floorY, 0);
    floorMesh.receiveShadow = true;
    this.root.add(floorMesh);

    // Deep recessed dark prize drop shaft matching CHUTE_SHAFT_DEPTH (8.2 cm)
    const shaftDepth = CHUTE_SHAFT_DEPTH;
    const shaftMat = new THREE.MeshStandardMaterial({
      color: 0x0b1526,
      roughness: 0.94,
      side: THREE.BackSide,
    });
    const shaftBox = new THREE.Mesh(
      new THREE.BoxGeometry(CHUTE_HALF_W * 2, shaftDepth, CHUTE_HALF_D * 2),
      shaftMat
    );
    shaftBox.position.set(
      CHUTE_CENTER_X,
      floorY - shaftDepth * 0.5 - 0.02,
      CHUTE_CENTER_Z
    );
    this.root.add(shaftBox);

    // Crisp glowing cyan perimeter trim lining the open chute drop lip
    const rimMat = new THREE.MeshBasicMaterial({ color: 0x4db5ff });
    const rimThickness = 0.14;
    const rimEdges: Array<[number, number, number, number, number]> = [
      [CHUTE_CENTER_X, CHUTE_CENTER_Z - CHUTE_HALF_D, CHUTE_HALF_W * 2, rimThickness, 0],
      [CHUTE_CENTER_X, CHUTE_CENTER_Z + CHUTE_HALF_D, CHUTE_HALF_W * 2, rimThickness, 0],
      [CHUTE_CENTER_X - CHUTE_HALF_W, CHUTE_CENTER_Z, rimThickness, CHUTE_HALF_D * 2, 0],
      [CHUTE_CENTER_X + CHUTE_HALF_W, CHUTE_CENTER_Z, rimThickness, CHUTE_HALF_D * 2, 0],
    ];
    for (const [rx, rz, rw, rd] of rimEdges) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.12, rd), rimMat);
      strip.position.set(rx, floorY - 0.04, rz);
      this.staticCabinetGroup.add(strip);
    }
  }

  private buildMainCabinet(): void {
    const { mainWidth: w, height: h, depth: d } = this.dims;
    const halfW = w * 0.5;
    const halfH = h * 0.5;

    // 1) Glossy pastel tiled arcade deck with real Prize Chute drop shaft cutout
    this.buildHoistCutoutFloor(w, d, -halfH);

    // 2) Gentle rear floor ramp (replaces flat step podium & Mew pedestal; matches CabinetColliders.ts)
    const cobaltMat = new THREE.MeshPhysicalMaterial({
      color: 0x255bb0,
      roughness: 0.24,
      metalness: 0.25,
      clearcoat: 0.8,
      clearcoatRoughness: 0.16,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xeec155,
      roughness: 0.24,
      metalness: 0.8,
    });

    this.staticCabinetGroup.add(this.createRearRampMesh(w - 0.1, -halfH));

    // Single front-right decorative Ultra Ball matching DECOR_BALL_POS collider
    this.addPokeBall(DECOR_BALL_POS[0], DECOR_BALL_POS[1], DECOR_BALL_POS[2], 'ultra');

    // Upper rear decorative display rails + 5 non-grabbable showcase plushies (matching real claw machines)
    this.buildUpperRearDisplayRails(w);

    // 3) Backlit celestial Pokémon Legends backboard mural
    const backMat = this.loadBackdropMaterial(
      '/assets/backdrop-main.jpg',
      ['#3da8eb', '#84d0ff', '#bcdaf8'],
      'rgba(52, 138, 228, 0.62)',
      0.36,
      ['rgba(30, 114, 220, 0.34)', 'rgba(104, 166, 236, 0.58)'],
      0.32
    );
    const backPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), backMat);
    backPlane.position.set(0, 0, -d + 0.05);
    this.root.add(backPlane);

    // Ceiling & LED softbox panels
    const ceilingMat = new THREE.MeshStandardMaterial({
      color: 0xe0ecf9,
      roughness: 0.62,
      metalness: 0.08,
    });
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(w, 0.8, d), ceilingMat);
    ceiling.position.set(0, halfH + 0.4, -d * 0.5);
    this.staticCabinetGroup.add(ceiling);

    const ledMat = new THREE.MeshBasicMaterial({ color: 0xfffef8 });
    const housingMat = new THREE.MeshStandardMaterial({
      color: 0xc2d5ec,
      roughness: 0.4,
    });
    for (const zOff of [-7.5, -19.5, -31.5]) {
      const housing = new THREE.Mesh(
        new THREE.BoxGeometry(w - 4.0, 0.24, 1.55),
        housingMat
      );
      housing.position.set(0, halfH - 0.08, zOff);
      const diffuser = new THREE.Mesh(
        new THREE.BoxGeometry(w - 4.4, 0.14, 1.2),
        ledMat
      );
      diffuser.position.set(0, halfH - 0.16, zOff);
      this.staticCabinetGroup.add(housing, diffuser);
    }

    // 4) Side acrylic partition walls & z = 0 front bezel
    const sideAcrylicMat = new THREE.MeshPhysicalMaterial({
      color: 0xcfe8ff,
      roughness: 0.1,
      metalness: 0.05,
      transparent: true,
      opacity: 0.24,
      clearcoat: 1.0,
    });
    const bezelWhiteMat = new THREE.MeshPhysicalMaterial({
      color: 0xf7faff,
      roughness: 0.22,
      metalness: 0.08,
      clearcoat: 0.78,
    });
    const trimRailMat = new THREE.MeshStandardMaterial({
      color: 0xb7cde6,
      roughness: 0.3,
      metalness: 0.65,
    });

    for (const sign of [-1, 1]) {
      const sidePane = new THREE.Mesh(
        new THREE.PlaneGeometry(d, h),
        sideAcrylicMat
      );
      sidePane.position.set(sign * halfW, 0, -d * 0.5);
      sidePane.rotation.y = sign === -1 ? Math.PI * 0.5 : -Math.PI * 0.5;
      this.root.add(sidePane);

      for (const yTrack of [-halfH + 0.16, halfH - 0.16]) {
        const track = new THREE.Mesh(
          new THREE.BoxGeometry(0.32, 0.3, d),
          trimRailMat
        );
        track.position.set(sign * (halfW - 0.12), yTrack, -d * 0.5);
        this.staticCabinetGroup.add(track);
      }

      const midRib = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, h, 0.22),
        trimRailMat
      );
      midRib.position.set(sign * (halfW - 0.05), 0, -d * 0.52);
      this.staticCabinetGroup.add(midRib);

      const pillar = new THREE.Mesh(
        new THREE.BoxGeometry(1.25, h + 1.4, 1.35),
        bezelWhiteMat
      );
      pillar.position.set(sign * (halfW + 0.42), 0, -0.35);
      this.staticCabinetGroup.add(pillar);

      const cobaltTrim = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, h + 0.6, 1.44),
        cobaltMat
      );
      cobaltTrim.position.set(sign * (halfW - 0.06), 0, -0.35);
      this.staticCabinetGroup.add(cobaltTrim);

      const goldTrim = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, h + 0.4, 1.48),
        goldMat
      );
      goldTrim.position.set(sign * (halfW + 0.2), 0, -0.35);
      this.staticCabinetGroup.add(goldTrim);

      const rearCol = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, h, 0.95),
        bezelWhiteMat
      );
      rearCol.position.set(sign * (halfW - 0.25), 0, -d + 0.45);
      this.staticCabinetGroup.add(rearCol);

      for (const zLed of [-1.25, -d + 1.0]) {
        const ledTube = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, 0.14, h - 1.0, 10),
          ledMat
        );
        ledTube.position.set(sign * (halfW - 0.38), 0, zLed);
        this.staticCabinetGroup.add(ledTube);
      }
    }

    const topBar = new THREE.Mesh(
      new THREE.BoxGeometry(w + 2.5, 1.15, 1.38),
      cobaltMat
    );
    topBar.position.set(0, halfH + 0.18, -0.35);
    this.staticCabinetGroup.add(topBar);

    const topGoldTrim = new THREE.Mesh(
      new THREE.BoxGeometry(w + 1.8, 0.14, 1.44),
      goldMat
    );
    topGoldTrim.position.set(0, halfH - 0.34, -0.35);
    this.staticCabinetGroup.add(topGoldTrim);

    const bottomBar = new THREE.Mesh(
      new THREE.BoxGeometry(w + 2.5, 1.05, 1.38),
      bezelWhiteMat
    );
    bottomBar.position.set(0, -halfH - 0.18, -0.35);
    this.staticCabinetGroup.add(bottomBar);

    const bottomBlueTrim = new THREE.Mesh(
      new THREE.BoxGeometry(w + 1.8, 0.18, 1.44),
      cobaltMat
    );
    bottomBlueTrim.position.set(0, -halfH + 0.28, -0.35);
    this.staticCabinetGroup.add(bottomBlueTrim);

    // 5) Framed crystal acrylic Prize Chute enclosure surrounding the real drop opening
    this.buildPrizeChute(halfH, goldMat, cobaltMat, bezelWhiteMat);
  }

  /**
   * Creates the subtle sloped rear floor wedge matching CabinetColliders.ts
   * (`z = SLOPE_START_Z..-38`, rising `0 -> SLOPE_HEIGHT`).
   */
  private createRearRampMesh(width: number, floorY: number): THREE.Mesh {
    const hw = width * 0.5;
    const z0 = SLOPE_START_Z;
    const z1 = SLOPE_END_Z;
    const y0 = floorY + 0.015;
    const y1 = floorY + SLOPE_HEIGHT;

    const positions = new Float32Array([
      // Top sloped face (facing +Y and slightly +Z)
      -hw, y0, z0,
      hw, y0, z0,
      hw, y1, z1,
      -hw, y0, z0,
      hw, y1, z1,
      -hw, y1, z1,
      // Rear vertical cap at z1
      -hw, y0, z1,
      hw, y1, z1,
      hw, y0, z1,
      -hw, y0, z1,
      -hw, y1, z1,
      hw, y1, z1,
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xeef5ff,
      roughness: 0.22,
      metalness: 0.04,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    return mesh;
  }

  /**
   * Upper rear double tension bars with 5 static decorative Pokémon plushies tucked
   * across the rear backboard (purely visual showcase above claw reach, inspired by
   * real arcade UFO Catchers).
   */
  private buildUpperRearDisplayRails(w: number): void {
    const railGroup = new THREE.Group();
    const span = w - 1.2;

    const rodMat = new THREE.MeshPhysicalMaterial({
      color: 0xf7fbff,
      roughness: 0.22,
      metalness: 0.12,
      clearcoat: 0.85,
    });
    const capMat = new THREE.MeshPhysicalMaterial({
      color: 0x3b86e6,
      roughness: 0.35,
      clearcoat: 0.6,
    });

    for (const ry of DISPLAY_RAIL_YS) {
      const rod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.16, span, 14),
        rodMat
      );
      rod.rotation.z = Math.PI * 0.5;
      rod.position.set(0, ry, DISPLAY_RAIL_Z);
      railGroup.add(rod);

      for (const sign of [-1, 1]) {
        const cap = new THREE.Mesh(
          new THREE.CylinderGeometry(0.3, 0.34, 0.4, 14),
          capMat
        );
        cap.rotation.z = Math.PI * 0.5;
        cap.position.set(sign * (span * 0.5 + 0.05), ry, DISPLAY_RAIL_Z);
        railGroup.add(cap);
      }
    }

    // All 5 static showcase plushies sit cleanly upright BETWEEN the rear sky backdrop (-37.95)
    // and the two chest-height white tension bars (-34.25, y = 5.5 & 6.3) so all 5 heads/beaks/eyes
    // sit proudly ABOVE the upper bar with >= 2.3 mm clearance from both rods and rear wall!
    const railPlushies: Array<{
      id: PokemonSpeciesId;
      x: number;
      z: number;
      yOff: number;
      rotY: number;
      tiltX: number;
      tiltZ: number;
      scale: number;
    }> = [
      { id: 'pikachu', x: -8.6, z: -36.02, yOff: -0.75, rotY: 0.1, tiltX: 0.0, tiltZ: -0.02, scale: 0.86 },
      { id: 'eevee', x: -4.3, z: -35.92, yOff: -0.75, rotY: 0.05, tiltX: 0.0, tiltZ: 0.02, scale: 0.85 },
      { id: 'piplup', x: 0.0, z: -36.12, yOff: -0.75, rotY: 0.0, tiltX: 0.0, tiltZ: -0.02, scale: 0.85 },
      { id: 'oshawott', x: 4.3, z: -36.0, yOff: -0.75, rotY: -0.05, tiltX: 0.0, tiltZ: 0.02, scale: 0.85 },
      { id: 'rowlet', x: 8.6, z: -36.22, yOff: -0.67, rotY: -0.1, tiltX: 0.0, tiltZ: -0.02, scale: 0.82 },
    ];

    const lowerRailY = DISPLAY_RAIL_YS[0];
    for (const cfg of railPlushies) {
      const decor = createMergedStaticPlushie(cfg.id, {
        castShadow: false,
        receiveShadow: true,
      });
      decor.scale.setScalar(cfg.scale);
      decor.position.set(cfg.x, lowerRailY + cfg.yOff, cfg.z);
      decor.rotation.set(cfg.tiltX, cfg.rotY, cfg.tiltZ);
      railGroup.add(decor);
    }

    mergeStaticGroupMeshes(railGroup);
    this.displayRailGroup = railGroup;
    this.displayRailShowcaseCount = railPlushies.length;
    this.root.add(railGroup);
  }

  private addPokeBall(
    x: number,
    floorY: number,
    z: number,
    kind: 'poke' | 'great' | 'ultra'
  ): void {
    const g = new THREE.Group();
    const r = 0.88;

    const topColor =
      kind === 'poke' ? 0xea3c3c : kind === 'great' ? 0x2673d8 : 0x1d222b;
    const topMat = new THREE.MeshPhysicalMaterial({
      color: topColor,
      roughness: 0.14,
      metalness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    const whiteMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.16,
      clearcoat: 0.92,
      clearcoatRoughness: 0.1,
    });
    const bandMat = new THREE.MeshStandardMaterial({
      color: 0x1b212c,
      roughness: 0.35,
      metalness: 0.3,
    });

    const ball = new THREE.Group();
    ball.position.y = r;

    const top = new THREE.Mesh(
      new THREE.SphereGeometry(r, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.47),
      topMat
    );
    const bot = new THREE.Mesh(
      new THREE.SphereGeometry(
        r,
        22,
        14,
        0,
        Math.PI * 2,
        Math.PI * 0.53,
        Math.PI * 0.47
      ),
      whiteMat
    );
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.99, r * 0.99, 0.18, 22),
      bandMat
    );
    const btnOuter = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, 0.14, 16),
      bandMat
    );
    btnOuter.rotation.x = Math.PI * 0.5;
    btnOuter.position.z = r * 0.94;

    const btnInner = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 0.18, 16),
      whiteMat
    );
    btnInner.rotation.x = Math.PI * 0.5;
    btnInner.position.z = r * 0.96;

    ball.add(top, bot, band, btnOuter, btnInner);

    if (kind === 'great') {
      const redCrestMat = new THREE.MeshPhysicalMaterial({
        color: 0xea3c3c,
        roughness: 0.18,
        clearcoat: 0.9,
      });
      for (const sign of [-1, 1]) {
        const crest = new THREE.Mesh(
          new THREE.BoxGeometry(0.32, 0.55, 0.12),
          redCrestMat
        );
        crest.position.set(sign * 0.56, 0.48, 0.44);
        crest.rotation.set(-0.45, sign * 0.55, -sign * 0.35);
        ball.add(crest);
      }
    }

    if (kind === 'ultra') {
      const ultraYellowMat = new THREE.MeshPhysicalMaterial({
        color: 0xffd028,
        roughness: 0.18,
        clearcoat: 0.9,
      });
      for (const sign of [-1, 1]) {
        const arch = new THREE.Mesh(
          new THREE.TorusGeometry(r * 0.96, 0.085, 8, 20, Math.PI * 0.84),
          ultraYellowMat
        );
        arch.position.set(sign * 0.32, 0.04, 0);
        arch.rotation.y = Math.PI * 0.5;
        arch.rotation.z = 0.08;
        ball.add(arch);
      }
      const cross = new THREE.Mesh(
        new THREE.BoxGeometry(0.68, 0.16, 0.24),
        ultraYellowMat
      );
      cross.position.set(0, r * 0.94, 0);
      ball.add(cross);
    }

    ball.rotation.set(0.14, x < 0 ? 0.48 : -0.52, 0.06);
    ball.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });

    g.add(createContactShadowMesh(1.05, 1.05, 0.82), ball);
    g.position.set(x, floorY, z);
    mergeStaticGroupMeshes(g);
    this.root.add(g);
  }

  private buildPrizeChute(
    halfH: number,
    goldMat: THREE.Material,
    cobaltMat: THREE.Material,
    whiteMat: THREE.Material
  ): void {
    const chuteW = CHUTE_HALF_W * 2;
    const chuteH = CHUTE_WALL_HEIGHT;
    const chuteD = CHUTE_HALF_D * 2;
    const chuteX = CHUTE_CENTER_X;
    const chuteZ = CHUTE_CENTER_Z;

    const acrylicMat = new THREE.MeshPhysicalMaterial({
      color: 0xbfe3ff,
      roughness: 0.08,
      metalness: 0.05,
      transparent: true,
      opacity: 0.34,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      depthWrite: false,
    });

    // Complete 3-sided interior acrylic guard box (right, back, AND front glass panel!)
    // so captured plushies visibly drop INSIDE the transparent acrylic box behind the front glass & sign!
    const rightWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, chuteH, chuteD),
      acrylicMat
    );
    rightWall.position.set(chuteX + CHUTE_HALF_W, -halfH + chuteH * 0.5, chuteZ);
    rightWall.renderOrder = 6;
    this.root.add(rightWall);

    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW, chuteH, 0.22),
      acrylicMat
    );
    backWall.position.set(chuteX, -halfH + chuteH * 0.5, chuteZ - CHUTE_HALF_D);
    backWall.renderOrder = 5;
    this.root.add(backWall);

    const frontWall = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW, chuteH, 0.2),
      acrylicMat
    );
    frontWall.position.set(chuteX, -halfH + chuteH * 0.5, chuteZ + CHUTE_HALF_D);
    frontWall.renderOrder = 8;
    this.root.add(frontWall);

    const postPositions: Array<[number, number]> = [
      [chuteX + CHUTE_HALF_W, chuteZ + CHUTE_HALF_D],
      [chuteX - CHUTE_HALF_W, chuteZ + CHUTE_HALF_D],
      [chuteX + CHUTE_HALF_W, chuteZ - CHUTE_HALF_D],
      [chuteX - CHUTE_HALF_W, chuteZ - CHUTE_HALF_D],
    ];
    for (const [px, pz] of postPositions) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.17, chuteH + 0.1, 12),
        whiteMat
      );
      post.position.set(px, -halfH + chuteH * 0.5 + 0.05, pz);
      this.staticCabinetGroup.add(post);

      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), goldMat);
      cap.position.set(px, -halfH + chuteH + 0.12, pz);
      this.staticCabinetGroup.add(cap);
    }

    const rightBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.26, chuteD + 0.2),
      whiteMat
    );
    rightBase.position.set(chuteX + CHUTE_HALF_W, -halfH + 0.13, chuteZ);
    const backBase = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW + 0.2, 0.26, 0.32),
      whiteMat
    );
    backBase.position.set(chuteX, -halfH + 0.13, chuteZ - CHUTE_HALF_D);
    const frontBase = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW + 0.2, 0.26, 0.32),
      whiteMat
    );
    frontBase.position.set(chuteX, -halfH + 0.13, chuteZ + CHUTE_HALF_D);
    this.staticCabinetGroup.add(rightBase, backBase, frontBase);

    const rightLip = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.18, chuteD),
      cobaltMat
    );
    rightLip.position.set(chuteX + CHUTE_HALF_W, -halfH + chuteH + 0.05, chuteZ);
    const backLip = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW, 0.18, 0.22),
      cobaltMat
    );
    backLip.position.set(chuteX, -halfH + chuteH + 0.05, chuteZ - CHUTE_HALF_D);
    const frontLip = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW, 0.18, 0.22),
      cobaltMat
    );
    frontLip.position.set(chuteX, -halfH + chuteH + 0.05, chuteZ + CHUTE_HALF_D);
    this.staticCabinetGroup.add(rightLip, backLip, frontLip);

    // Mount crisp opaque PRIZE DROP sign in the upper band of the 4.0cm FRONT acrylic guard glass
    // (flush below the cobalt rim, 100% clear above bottom HUD bar & keeping falling plushies BEHIND the glass!)
    const badgeTex = createChuteBadgeTexture();
    const badge = new THREE.Mesh(
      new THREE.PlaneGeometry(3.6, 1.12),
      new THREE.MeshBasicMaterial({
        map: badgeTex,
        transparent: true,
        depthWrite: true,
      })
    );
    badge.position.set(chuteX, -halfH + CHUTE_WALL_HEIGHT - 0.92, chuteZ + CHUTE_HALF_D + 0.13);
    badge.renderOrder = 10;
    this.root.add(badge);
  }

  private buildAdjacentCabinets(): void {
    const { mainWidth: w, height: h, depth: d } = this.dims;
    const sideBayW = 24;
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xe6be5c,
      roughness: 0.28,
      metalness: 0.78,
    });

    const configs = [
      {
        sign: -1,
        backdropUrl: '/assets/backdrop-left.jpg',
        fallback: ['#7f66d8', '#b898f2', '#e4cdfc'] as [string, string, string],
        tint: 'rgba(116, 86, 204, 0.35)',
        bottomLift: ['rgba(94, 70, 186, 0.22)', 'rgba(156, 124, 224, 0.38)'] as [
          string,
          string,
        ],
        frameHex: 0x6248ad,
        clawTopHex: 0x7645b8,
        floorPalette: {
          baseA: '#ded4f5',
          baseB: '#ece6fa',
          tileTint: 'rgba(114, 84, 196, 0.14)',
          gridLine: 'rgba(104, 78, 178, 0.26)',
          ringColor: 'rgba(114, 84, 196, 0.28)',
          goldColor: 'rgba(220, 176, 88, 0.45)',
        },
        plushIds: ['gengar', 'mew', 'rowlet'] as PokemonSpeciesId[],
      },
      {
        sign: 1,
        backdropUrl: '/assets/backdrop-right.jpg',
        fallback: ['#f5b47c', '#fce0a8', '#c2e8d2'] as [string, string, string],
        tint: 'rgba(232, 146, 78, 0.28)',
        bottomLift: ['rgba(228, 134, 72, 0.2)', 'rgba(140, 206, 168, 0.34)'] as [
          string,
          string,
        ],
        frameHex: 0xd9793e,
        clawTopHex: 0x2673d8,
        floorPalette: {
          baseA: '#f7e5cf',
          baseB: '#fdf3e6',
          tileTint: 'rgba(218, 134, 66, 0.13)',
          gridLine: 'rgba(196, 128, 72, 0.25)',
          ringColor: 'rgba(214, 126, 58, 0.26)',
          goldColor: 'rgba(226, 178, 64, 0.5)',
        },
        plushIds: ['pikachu', 'eevee', 'cyndaquil'] as PokemonSpeciesId[],
      },
    ];

    for (const cfg of configs) {
      const bay = new THREE.Group();
      const centerX = cfg.sign * (w * 0.5 + sideBayW * 0.5 + 1.0);
      bay.position.set(centerX, 0, 0);

      const floorTex = createArcadeFloorTexture(cfg.floorPalette);
      const floorMat = new THREE.MeshPhysicalMaterial({
        map: floorTex,
        roughness: 0.28,
        metalness: 0.04,
        clearcoat: 0.65,
      });
      const wallNeutralMat = new THREE.MeshStandardMaterial({
        color: cfg.sign === -1 ? 0xd8d0ec : 0xefe3d4,
        roughness: 0.72,
      });
      const frameMat = new THREE.MeshPhysicalMaterial({
        color: cfg.frameHex,
        roughness: 0.26,
        metalness: 0.22,
        clearcoat: 0.75,
      });

      const floor = new THREE.Mesh(
        new THREE.BoxGeometry(sideBayW, 0.8, d),
        floorMat
      );
      floor.position.set(0, -h * 0.5 - 0.4, -d * 0.5);
      floor.receiveShadow = true;
      bay.add(floor);

      const showcaseContainer =
        cfg.sign === 1 ? this.rightStaticShowcaseGroup : bay;

      const podiumH = 1.9;
      const podiumD = 13.0;
      const sisterPodium = new THREE.Mesh(
        new THREE.BoxGeometry(sideBayW - 0.6, podiumH, podiumD),
        wallNeutralMat
      );
      sisterPodium.position.set(0, -h * 0.5 + podiumH * 0.5, -d + podiumD * 0.5);
      sisterPodium.receiveShadow = true;
      showcaseContainer.add(sisterPodium);

      const sisterLip = new THREE.Mesh(
        new THREE.BoxGeometry(sideBayW - 0.5, 0.18, 0.22),
        goldMat
      );
      sisterLip.position.set(0, -h * 0.5 + podiumH - 0.08, -d + podiumD + 0.06);
      showcaseContainer.add(sisterLip);

      const ceiling = new THREE.Mesh(
        new THREE.BoxGeometry(sideBayW, 0.8, d),
        wallNeutralMat
      );
      ceiling.position.set(0, h * 0.5 + 0.4, -d * 0.5);
      bay.add(ceiling);

      const backMat = this.loadBackdropMaterial(
        cfg.backdropUrl,
        cfg.fallback,
        cfg.tint,
        0.28,
        cfg.bottomLift,
        0.28
      );
      const back = new THREE.Mesh(new THREE.PlaneGeometry(sideBayW, h), backMat);
      back.position.set(0, 0, -d + 0.08);
      bay.add(back);

      const outerWall = new THREE.Mesh(
        new THREE.BoxGeometry(0.8, h, d),
        wallNeutralMat
      );
      outerWall.position.set(cfg.sign * (sideBayW * 0.5), 0, -d * 0.5);
      bay.add(outerWall);

      const topBar = new THREE.Mesh(
        new THREE.BoxGeometry(sideBayW + 1.2, 1.15, 1.38),
        frameMat
      );
      topBar.position.set(0, h * 0.5 + 0.18, -0.35);
      bay.add(topBar);

      const bottomBar = new THREE.Mesh(
        new THREE.BoxGeometry(sideBayW + 1.2, 1.05, 1.38),
        wallNeutralMat
      );
      bottomBar.position.set(0, -h * 0.5 - 0.18, -0.35);
      bay.add(bottomBar);

      const sisterLed = new THREE.Mesh(
        new THREE.BoxGeometry(sideBayW - 4, 0.12, 1.1),
        new THREE.MeshBasicMaterial({ color: 0xfbfdff })
      );
      sisterLed.position.set(0, h * 0.5 - 0.08, -14);
      bay.add(sisterLed);

      const railChrome = new THREE.MeshStandardMaterial({
        color: 0xdde7f4,
        roughness: 0.14,
        metalness: 0.9,
      });
      const sisterRail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.22, sideBayW + 0.6, 14),
        railChrome
      );
      sisterRail.rotation.z = Math.PI * 0.5;
      sisterRail.position.set(0, h * 0.5 - 1.3, -15.0);
      showcaseContainer.add(sisterRail);

      for (const endSign of [-1, 1]) {
        const endMount = new THREE.Mesh(
          new THREE.BoxGeometry(0.55, 1.1, 0.8),
          frameMat
        );
        endMount.position.set(
          endSign * (sideBayW * 0.5 - 0.15),
          h * 0.5 - 0.95,
          -15.0
        );
        showcaseContainer.add(endMount);
      }

      const sisterClaw = this.createArticulatedMiniClaw(cfg.clawTopHex, cfg.frameHex);
      sisterClaw.position.set(-cfg.sign * 5.2, h * 0.5 - 1.3, -15.0);
      showcaseContainer.add(sisterClaw);

      const placements: Array<[number, number, number]> = [
        [-cfg.sign * 4.4, -h * 0.5, -11.2],
        [-cfg.sign * 8.0, -h * 0.5, -20.4],
        [-cfg.sign * 6.0, -h * 0.5 + podiumH, -29.2],
      ];
      cfg.plushIds.forEach((id, idx) => {
        const mini = createMergedStaticPlushie(id, {
          castShadow: false,
          receiveShadow: true,
        });
        mini.scale.setScalar(0.84);
        const [px, py, pz] = placements[idx];
        mini.position.set(px, py, pz);
        mini.rotation.y = -cfg.sign * (0.3 + idx * 0.1);
        showcaseContainer.add(mini);
      });

      if (cfg.sign === 1) {
        mergeStaticGroupMeshes(this.rightStaticShowcaseGroup);
        mergeStaticGroupMeshes(bay);
        bay.add(this.rightStaticShowcaseGroup);
        this.buildRivalLiveArena(bay, sideBayW);
        bay.add(this.rivalLiveGroup);
      } else {
        mergeStaticGroupMeshes(bay);
      }

      this.root.add(bay);
    }
  }

  /**
   * Builds a complete uniformly-scaled (0.844x) full plush-pile + Great-Ball 3-prong claw arena
   * inside the Right Neighbor Bay (x = +26.5), hidden in single-player and live-synced in Race Mode!
   */
  private buildRivalLiveArena(bay: THREE.Group, sideBayW: number): void {
    const { mainWidth: w, height: h, depth: d } = this.dims;
    const sx = PokemonThemeCabinet.RIVAL_X_SCALE;
    const floorY = -h * 0.5;
    const railY = h * 0.5 - 1.15;

    // Uniform scale keeps plushies, chute, and claw 100% undistorted while sitting flush on bay floor!
    this.rivalArenaScaledGroup.scale.setScalar(sx);
    this.rivalArenaScaledGroup.position.set(0, floorY * (1 - sx), -0.4);
    this.rivalLiveGroup.add(this.rivalArenaScaledGroup);

    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xf0f5fc,
      roughness: 0.12,
      metalness: 0.92,
    });
    const greatBlueMat = new THREE.MeshPhysicalMaterial({
      color: 0x246ee5,
      roughness: 0.18,
      metalness: 0.18,
      clearcoat: 0.95,
    });
    const crimsonAccentMat = new THREE.MeshStandardMaterial({
      color: 0xe64040,
      roughness: 0.28,
      metalness: 0.2,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf2c85b,
      roughness: 0.24,
      metalness: 0.85,
    });
    const acrylicMat = new THREE.MeshPhysicalMaterial({
      color: 0xe8f5ff,
      roughness: 0.08,
      transparent: true,
      opacity: 0.36,
      clearcoat: 0.9,
      depthWrite: false,
    });

    // 1) Front-left Rival Acrylic Prize Chute & dark drop pit + subtle rear ramp
    const chuteX = CHUTE_CENTER_X;
    const chuteW = CHUTE_HALF_W * 2;
    const chuteD = CHUTE_HALF_D * 2;
    const pitOpening = new THREE.Mesh(
      new THREE.PlaneGeometry(chuteW - 0.2, chuteD - 0.2),
      new THREE.MeshBasicMaterial({ color: 0x162030 })
    );
    pitOpening.rotation.x = -Math.PI * 0.5;
    pitOpening.position.set(chuteX, floorY + 0.02, CHUTE_CENTER_Z);
    this.rivalArenaScaledGroup.add(pitOpening);

    const chuteRightWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, CHUTE_WALL_HEIGHT, chuteD),
      acrylicMat
    );
    chuteRightWall.position.set(
      chuteX + CHUTE_HALF_W,
      floorY + CHUTE_WALL_HEIGHT * 0.5,
      CHUTE_CENTER_Z
    );
    const chuteBackWall = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW, CHUTE_WALL_HEIGHT, 0.18),
      acrylicMat
    );
    chuteBackWall.position.set(
      chuteX,
      floorY + CHUTE_WALL_HEIGHT * 0.5,
      CHUTE_CENTER_Z - CHUTE_HALF_D
    );
    const chuteFrontWall = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW, CHUTE_WALL_HEIGHT, 0.18),
      acrylicMat
    );
    chuteFrontWall.position.set(
      chuteX,
      floorY + CHUTE_WALL_HEIGHT * 0.5,
      CHUTE_CENTER_Z + CHUTE_HALF_D
    );
    const chuteRimTop = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW + 0.14, 0.16, 0.2),
      greatBlueMat
    );
    chuteRimTop.position.set(
      chuteX,
      floorY + CHUTE_WALL_HEIGHT,
      CHUTE_CENTER_Z + CHUTE_HALF_D
    );
    this.rivalArenaScaledGroup.add(
      chuteRightWall,
      chuteBackWall,
      chuteFrontWall,
      chuteRimTop,
      this.createRearRampMesh(w - 0.2, floorY)
    );

    // 2) Dual Z-Rails + Ceiling Hanger Brackets + Moving X-Bridge + Blue Great-Ball 3-Prong Claw
    const rivalStaticRailGroup = new THREE.Group();
    for (const rSign of [-1, 1]) {
      const zRail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.22, d - 2.0, 12),
        chromeMat
      );
      zRail.rotation.x = Math.PI * 0.5;
      zRail.position.set(rSign * (w * 0.5 - 1.25), railY, -d * 0.5);
      rivalStaticRailGroup.add(zRail);

      for (const zBracket of [-1.2, -d + 1.2]) {
        const ceilingLocalY = (h * 0.5 - floorY * (1 - sx)) / sx;
        const hangerH = Math.max(1.2, ceilingLocalY - railY + 0.15);
        const bracket = new THREE.Mesh(
          new THREE.BoxGeometry(0.46, hangerH, 0.52),
          greatBlueMat
        );
        bracket.position.set(
          rSign * (w * 0.5 - 1.25),
          railY + hangerH * 0.5 - 0.1,
          zBracket
        );
        rivalStaticRailGroup.add(bracket);
      }
    }
    mergeStaticGroupMeshes(rivalStaticRailGroup);
    this.rivalArenaScaledGroup.add(rivalStaticRailGroup);

    const bridgeBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, w - 2.1, 14),
      chromeMat
    );
    bridgeBar.rotation.z = Math.PI * 0.5;
    this.rivalXBridge.add(bridgeBar);
    this.rivalXBridge.position.set(0, railY - 0.45, -18.0);

    const carriageBox = new THREE.Mesh(
      new THREE.BoxGeometry(3.0, 1.0, 2.2),
      new THREE.MeshStandardMaterial({ color: 0xf4f8ff, roughness: 0.25 })
    );
    const carriageStripe = new THREE.Mesh(
      new THREE.BoxGeometry(3.05, 0.22, 2.25),
      greatBlueMat
    );
    carriageStripe.position.y = -0.22;
    this.rivalCarriage.add(carriageBox, carriageStripe);
    this.rivalPendulum.position.set(0, -0.65, 0);

    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 1.0, 10),
      chromeMat
    );
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.34, 0.38, 16),
      goldMat
    );
    this.rivalCordMesh = cord;
    this.rivalCollarMesh = collar;
    this.rivalPendulum.add(cord, collar);

    // Blue Great-Ball Hub scaled to CLAW_SCALE
    this.rivalClawHub.scale.setScalar(CLAW_SCALE);
    this.rivalClawHub.position.y = -HUB_REST_OFFSET;

    const topDome = new THREE.Mesh(
      new THREE.SphereGeometry(1.22, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.48),
      greatBlueMat
    );
    const botDome = new THREE.Mesh(
      new THREE.SphereGeometry(
        1.22,
        22,
        14,
        0,
        Math.PI * 2,
        Math.PI * 0.52,
        Math.PI * 0.48
      ),
      new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.18, clearcoat: 0.9 })
    );
    const equator = new THREE.Mesh(
      new THREE.CylinderGeometry(1.24, 1.24, 0.2, 22),
      new THREE.MeshStandardMaterial({ color: 0x1a2230, roughness: 0.35 })
    );
    for (const cSign of [-1, 1]) {
      const crest = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.55, 0.72),
        crimsonAccentMat
      );
      crest.position.set(cSign * 0.64, 0.74, 0.48);
      crest.rotation.z = -cSign * 0.48;
      this.rivalClawHub.add(crest);
    }
    const btnCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.26, 0.2, 18),
      new THREE.MeshBasicMaterial({ color: 0xe6f6ff })
    );
    btnCore.rotation.x = Math.PI * 0.5;
    btnCore.position.z = 1.22;
    this.rivalClawHub.add(topDome, botDome, equator, btnCore);

    const tipMat = new THREE.MeshPhysicalMaterial({
      color: 0x246ee5,
      roughness: 0.42,
      clearcoat: 0.5,
    });
    for (let i = 0; i < 3; i++) {
      const angle = (i * Math.PI * 2) / 3 - Math.PI / 6;
      const armMount = new THREE.Group();
      armMount.rotation.y = angle;

      const pivot = new THREE.Group();
      pivot.position.set(0.7, -0.76, 0);

      const prongCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.0, -0.02, 0),
        new THREE.Vector3(1.12, -1.05, 0),
        new THREE.Vector3(1.35, -2.08, 0),
        new THREE.Vector3(0.82, -3.22, 0),
        new THREE.Vector3(0.22, -3.92, 0),
      ]);
      const prongMesh = new THREE.Mesh(
        new THREE.TubeGeometry(prongCurve, 18, 0.135, 8, false),
        chromeMat
      );
      const tip = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.18, 0.36, 6, 10),
        tipMat
      );
      tip.position.set(0.16, -3.95, 0);
      tip.rotation.z = -0.82;

      pivot.add(prongMesh, tip);
      armMount.add(pivot);
      this.rivalClawHub.add(armMount);
      this.rivalProngPivots.push(pivot);
    }

    this.rivalPendulum.add(this.rivalClawHub);
    this.rivalCarriage.add(this.rivalPendulum);
    this.rivalXBridge.add(this.rivalCarriage);
    this.rivalArenaScaledGroup.add(this.rivalXBridge);

    // Rival reticle & vertical alignment beam
    this.rivalGuideLine = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 1.0, 8),
      new THREE.MeshBasicMaterial({
        color: 0x3b9dff,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      })
    );
    this.rivalArenaScaledGroup.add(this.rivalGuideLine);

    this.rivalReticle = new THREE.Group();
    const rShadow = createContactShadowMesh(1.25, 1.25, 0.35);
    const rRing = new THREE.Mesh(
      new THREE.RingGeometry(0.78, 1.05, 28),
      new THREE.MeshBasicMaterial({
        color: 0x2b8aff,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      })
    );
    rRing.rotation.x = -Math.PI * 0.5;
    rRing.position.y = 0.04;
    this.rivalReticle.add(rShadow, rRing);
    this.rivalArenaScaledGroup.add(this.rivalReticle);

    // 3) Full instanced 60-plush pile inside the Rival Arena!
    this.rivalArenaScaledGroup.add(this.rivalPlushPool.root);

    this.rivalLiveGroup.visible = false;
    void bay;
    void sideBayW;
  }

  private createArticulatedMiniClaw(
    topDomeHex: number,
    accentHex: number
  ): THREE.Group {
    const g = new THREE.Group();
    const chrome = new THREE.MeshStandardMaterial({
      color: 0xe6eef8,
      roughness: 0.14,
      metalness: 0.9,
    });
    const carriage = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.9, 1.8),
      new THREE.MeshStandardMaterial({ color: 0xf4f7fc, roughness: 0.28 })
    );
    g.add(carriage);

    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.07, 1.9, 8),
      chrome
    );
    cord.position.y = -1.1;
    g.add(cord);

    const hub = new THREE.Group();
    hub.position.y = -2.75;

    const top = new THREE.Mesh(
      new THREE.SphereGeometry(0.95, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.47),
      new THREE.MeshPhysicalMaterial({
        color: topDomeHex,
        roughness: 0.18,
        clearcoat: 0.95,
      })
    );
    const bot = new THREE.Mesh(
      new THREE.SphereGeometry(
        0.95,
        20,
        12,
        0,
        Math.PI * 2,
        Math.PI * 0.53,
        Math.PI * 0.47
      ),
      new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.2, clearcoat: 0.85 })
    );
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.97, 0.97, 0.18, 20),
      new THREE.MeshStandardMaterial({ color: 0x202938, roughness: 0.4 })
    );
    hub.add(top, bot, band);

    const tipMat = new THREE.MeshStandardMaterial({
      color: accentHex,
      roughness: 0.55,
    });
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3 + Math.PI / 6;
      const arm = new THREE.Group();
      arm.rotation.y = a;

      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.55, -0.55, 0),
        new THREE.Vector3(1.18, -1.55, 0),
        new THREE.Vector3(0.62, -2.9, 0),
      ]);
      const prong = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 14, 0.09, 8, false),
        chrome
      );
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), tipMat);
      tip.position.set(0.6, -2.94, 0);
      arm.add(prong, tip);
      hub.add(arm);
    }

    g.add(hub);
    return g;
  }

  private buildOptionalDepthGrid(): void {
    const { mainWidth: w, height: h, depth: d } = this.dims;
    const halfW = w * 0.5;
    const halfH = h * 0.5;
    const lineMat = new THREE.LineBasicMaterial({
      color: 0x3b76cc,
      transparent: true,
      opacity: 0.28,
    });

    const addLine = (
      a: [number, number, number],
      b: [number, number, number]
    ) => {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(...a),
        new THREE.Vector3(...b),
      ]);
      this.gridGroup.add(new THREE.Line(geo, lineMat));
    };

    for (let i = 0; i <= 8; i++) {
      const z = -i * (d / 8);
      addLine([-halfW, -halfH + 0.04, z], [halfW, -halfH + 0.04, z]);
      addLine([-halfW + 0.06, -halfH, z], [-halfW + 0.06, halfH, z]);
      addLine([halfW - 0.06, -halfH, z], [halfW - 0.06, halfH, z]);
    }
    for (let i = 1; i < 6; i++) {
      const x = -halfW + (w * i) / 6;
      addLine([x, -halfH + 0.04, 0], [x, -halfH + 0.04, -d]);
    }

    this.gridGroup.visible = false;
    this.root.add(this.gridGroup);
  }

  private buildPokeballGantryAndClaw(): {
    cord: THREE.Mesh;
    collar: THREE.Mesh;
    guideLine: THREE.Mesh;
    reticle: THREE.Group;
  } {
    const { mainWidth: w, height: h, depth: d } = this.dims;
    const railY = h * 0.5 - 1.15;

    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xf0f5fc,
      roughness: 0.12,
      metalness: 0.92,
    });
    const cobaltMat = new THREE.MeshPhysicalMaterial({
      color: 0x265eb5,
      roughness: 0.22,
      metalness: 0.35,
      clearcoat: 0.85,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf2c85b,
      roughness: 0.2,
      metalness: 0.82,
    });

    for (const sign of [-1, 1]) {
      const zRail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.26, 0.26, d, 18),
        chromeMat
      );
      zRail.rotation.x = Math.PI * 0.5;
      zRail.position.set(sign * (w * 0.5 - 1.25), railY, -d * 0.5);
      this.staticCabinetGroup.add(zRail);

      for (const zBracket of [-0.6, -d + 0.35]) {
        const bracket = new THREE.Mesh(
          new THREE.BoxGeometry(0.76, 1.35, 0.72),
          cobaltMat
        );
        bracket.position.set(sign * (w * 0.5 - 1.25), railY + 0.45, zBracket);
        this.staticCabinetGroup.add(bracket);
      }
    }

    const bridgeBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, w - 2.1, 18),
      chromeMat
    );
    bridgeBar.rotation.z = Math.PI * 0.5;
    this.xBridge.add(bridgeBar);

    for (const sign of [-1, 1]) {
      const truck = new THREE.Mesh(
        new THREE.BoxGeometry(0.92, 0.88, 1.8),
        cobaltMat
      );
      truck.position.set(sign * (w * 0.5 - 1.25), 0.18, 0);
      this.xBridge.add(truck);
    }

    this.xBridge.position.set(0, railY - 0.45, this.clawPos.z);
    this.root.add(this.xBridge);

    const carriageMain = new THREE.Mesh(
      new THREE.BoxGeometry(3.25, 1.15, 2.35),
      new THREE.MeshPhysicalMaterial({
        color: 0xfbfdff,
        roughness: 0.2,
        clearcoat: 0.85,
      })
    );
    const carriageCap = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 0.28, 2.48),
      cobaltMat
    );
    carriageCap.position.y = 0.5;
    const carriageGoldAccent = new THREE.Mesh(
      new THREE.BoxGeometry(2.7, 0.15, 2.46),
      goldMat
    );
    carriageGoldAccent.position.y = -0.14;
    const winchDrum = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.36, 0.55, 16),
      chromeMat
    );
    winchDrum.position.y = -0.68;
    this.gantryCarriage.add(
      carriageMain,
      carriageCap,
      carriageGoldAccent,
      winchDrum
    );

    // Pendulum pivot right under winch drum (world y = +8.75)
    this.clawPendulum.position.set(0, -0.65, 0);

    // Dynamically scaled steel suspension cable (unit height 1.0 scaled to cableLength)
    const initCableLen = Math.max(0.25, HUB_REST_OFFSET - 1.42);
    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.085, 1.0, 10),
      chromeMat
    );
    cord.scale.y = initCableLen;
    cord.position.y = -initCableLen * 0.5;
    this.clawPendulum.add(cord);

    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.48, 0.36, 0.44, 18),
      goldMat
    );
    collar.position.y = -initCableLen;
    this.clawPendulum.add(collar);

    // Glossy Pokéball Claw Hub (scaled to CLAW_SCALE to match physical claw geometry)
    this.clawHub.scale.setScalar(CLAW_SCALE);
    this.clawHub.position.y = -HUB_REST_OFFSET;

    const topDome = new THREE.Mesh(
      new THREE.SphereGeometry(1.26, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.47),
      new THREE.MeshPhysicalMaterial({
        color: 0xea3a3a,
        roughness: 0.14,
        metalness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
      })
    );
    const botDome = new THREE.Mesh(
      new THREE.SphereGeometry(
        1.26,
        28,
        16,
        0,
        Math.PI * 2,
        Math.PI * 0.53,
        Math.PI * 0.47
      ),
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        roughness: 0.16,
        metalness: 0.06,
        clearcoat: 0.92,
      })
    );
    const equator = new THREE.Mesh(
      new THREE.CylinderGeometry(1.28, 1.28, 0.24, 28),
      new THREE.MeshStandardMaterial({
        color: 0x1a2230,
        roughness: 0.32,
        metalness: 0.45,
      })
    );
    const btnRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.4, 0.4, 0.18, 22),
      new THREE.MeshStandardMaterial({ color: 0x1a2230, roughness: 0.3 })
    );
    btnRing.rotation.x = Math.PI * 0.5;
    btnRing.position.z = 1.24;

    const btnCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.25, 0.25, 0.22, 22),
      new THREE.MeshBasicMaterial({ color: 0xdff7ff })
    );
    btnCore.rotation.x = Math.PI * 0.5;
    btnCore.position.z = 1.26;

    this.clawHub.add(topDome, botDome, equator, btnRing, btnCore);

    // 3 articulated curved chrome Japanese UFO Catcher prongs rotated to (-30°, +90°, +210°):
    // 1 back prong at -Z + 2 symmetric front-left/front-right prongs cleanly framing every plushie's face!
    const gripTipMat = new THREE.MeshPhysicalMaterial({
      color: 0x266bd9,
      roughness: 0.45,
      clearcoat: 0.4,
    });
    for (let i = 0; i < 3; i++) {
      const angle = (i * Math.PI * 2) / 3 - Math.PI / 6;
      const armMount = new THREE.Group();
      armMount.rotation.y = angle;

      const hinge = new THREE.Mesh(
        new THREE.CylinderGeometry(0.23, 0.23, 0.34, 14),
        goldMat
      );
      hinge.rotation.x = Math.PI * 0.5;
      hinge.position.set(0.7, -0.76, 0);
      armMount.add(hinge);

      const pivot = new THREE.Group();
      pivot.position.set(0.7, -0.76, 0);

      // Roomier 3.95cm bowed embrace profile (elbow r = 2.05cm, neutral tip r = 0.92cm)
      const prongCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.0, -0.02, 0),
        new THREE.Vector3(1.12, -1.05, 0),
        new THREE.Vector3(1.35, -2.08, 0),
        new THREE.Vector3(0.82, -3.22, 0),
        new THREE.Vector3(0.22, -3.92, 0),
      ]);
      const prongMesh = new THREE.Mesh(
        new THREE.TubeGeometry(prongCurve, 24, 0.135, 10, false),
        chromeMat
      );
      prongMesh.castShadow = true;

      const elbowCollar = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 12, 10),
        cobaltMat
      );
      elbowCollar.position.set(1.34, -1.96, 0);

      const tip = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.18, 0.36, 8, 12),
        gripTipMat
      );
      tip.position.set(0.16, -3.95, 0);
      tip.rotation.z = -0.82;

      pivot.add(prongMesh, elbowCollar, tip);
      armMount.add(pivot);
      this.clawHub.add(armMount);
      this.prongPivots.push(pivot);
    }

    this.clawPendulum.add(this.clawHub);
    this.gantryCarriage.add(this.clawPendulum);
    this.gantryCarriage.position.set(this.clawPos.x, 0, 0);
    this.xBridge.add(this.gantryCarriage);

    // Subtle translucent vertical alignment beam during IDLE so head-peek Z alignment feels magical!
    const guideLine = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 1.0, 8),
      new THREE.MeshBasicMaterial({
        color: 0x4ca2ff,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      })
    );
    this.root.add(guideLine);

    // High-contrast surface-normal-aligned laser aiming reticle directly beneath claw
    // Uses depthTest:false + layered halo/cyan/gold rings so curved plush meshes never slice the laser ring
    const reticle = new THREE.Group();
    const haloRing = new THREE.Mesh(
      new THREE.RingGeometry(0.68, 1.12, 36),
      new THREE.MeshBasicMaterial({
        color: 0x091326,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthTest: false,
        depthWrite: false,
      })
    );
    haloRing.rotation.x = -Math.PI * 0.5;
    haloRing.position.y = 0.004;
    haloRing.renderOrder = 12;

    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.76, 1.02, 36),
      new THREE.MeshBasicMaterial({
        color: 0x2ef2ff,
        transparent: true,
        opacity: 0.96,
        side: THREE.DoubleSide,
        depthTest: false,
        depthWrite: false,
      })
    );
    outerRing.rotation.x = -Math.PI * 0.5;
    outerRing.position.y = 0.008;
    outerRing.renderOrder = 13;

    const innerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.36, 24),
      new THREE.MeshBasicMaterial({
        color: 0xffe14d,
        transparent: true,
        opacity: 0.98,
        side: THREE.DoubleSide,
        depthTest: false,
        depthWrite: false,
      })
    );
    innerRing.rotation.x = -Math.PI * 0.5;
    innerRing.position.y = 0.012;
    innerRing.renderOrder = 14;

    reticle.add(haloRing, outerRing, innerRing);
    this.laserRings.push(haloRing, outerRing, innerRing);
    reticle.position.set(this.clawPos.x, -h * 0.5 + 0.025, this.clawPos.z);
    this.root.add(reticle);

    return { cord, collar, guideLine, reticle };
  }

  private buildPokemonPlushies(): THREE.Group {
    // High-performance instanced plushie pool synced every frame from Rapier3D physics
    this.root.add(this.mainPlushPool.root);

    // Subtle golden sparkles hovering behind Mew on the rear pile crest (no floating pedestal!)
    const sparkleGroup = new THREE.Group();
    sparkleGroup.position.set(0, CABINET_FLOOR_Y + 7.5, -28.0);
    sparkleGroup.visible = false;
    const starMat = new THREE.MeshBasicMaterial({ color: 0xffe066 });
    const haloPositions: Array<[number, number, number, number]> = [
      [-2.35, 0.5, -0.3, 0.2],
      [-1.75, 1.85, -0.4, 0.15],
      [-0.75, 2.4, -0.5, 0.18],
      [0.85, 2.45, -0.5, 0.16],
      [2.1, 1.7, -0.4, 0.2],
      [2.45, 0.45, -0.3, 0.15],
    ];
    for (const [sx, sy, sz, sr] of haloPositions) {
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(sr, 0), starMat);
      star.scale.set(0.68, 1.4, 0.68);
      star.position.set(sx, sy, sz);
      sparkleGroup.add(star);
    }
    this.root.add(sparkleGroup);
    return sparkleGroup;
  }

  /**
   * Synchronizes every 3D visual element (gantry, steel cable, 3 curved prongs,
   * surface-normal-aligned aiming reticle, all ~60 instanced plushies & shadows) from Rapier3D physics.
   */
  public syncFromPhysics(
    snap: ClawSimulationSnapshot,
    elapsedSec: number
  ): void {
    // 1) Gantry X/Z & damped pendulum sway
    this.clawPos.x = snap.clawX;
    this.clawPos.z = snap.clawZ;
    this.xBridge.position.z = snap.clawZ;
    this.gantryCarriage.position.x = snap.clawX;
    this.clawPendulum.rotation.x = snap.swayX;
    this.clawPendulum.rotation.z = snap.swayZ;

    // 2) Continuous taut steel suspension cable & Pokéball hub vertical drop
    const cableLen = Math.max(0.25, HUB_REST_OFFSET - 1.42 + snap.cableDrop);
    this.cordMesh.scale.y = cableLen;
    this.cordMesh.position.y = -cableLen * 0.5;
    this.collarMesh.position.y = -cableLen;
    this.clawHub.position.y = -HUB_REST_OFFSET - snap.cableDrop;

    // 3) Articulated 3 curved prongs rotating independently on their hinge pivots
    for (let i = 0; i < this.prongPivots.length; i++) {
      this.prongPivots[i].rotation.z = snap.prongAngles[i] ?? snap.prongAngle;
    }

    // 4) Raycasted target reticle resting flush along the plush pile surface normal (<= 0.05 cm)!
    const surfY = snap.surfaceYBelowClaw;
    this.targetReticle.position.set(snap.clawX, surfY + 0.025, snap.clawZ);
    if (snap.surfaceNormalBelowClaw) {
      tmpNormalVec.set(
        snap.surfaceNormalBelowClaw.x,
        snap.surfaceNormalBelowClaw.y,
        snap.surfaceNormalBelowClaw.z
      );
      if (tmpNormalVec.lengthSq() > 0.01) {
        tmpNormalVec.normalize();
        this.targetReticle.quaternion.setFromUnitVectors(UP_AXIS, tmpNormalVec);
      } else {
        this.targetReticle.quaternion.identity();
      }
    }
    const pulse = 1 + Math.sin(elapsedSec * 3.8) * 0.06;
    this.targetReticle.scale.set(pulse, 1, pulse);
    this.targetReticle.visible =
      !snap.pouringActive && (snap.phase === 'IDLE' || snap.phase === 'LOWERING');
    for (const ring of this.laserRings) {
      ring.visible = this.laserGuideEnabled && !snap.pouringActive;
    }

    const showGuide =
      !snap.pouringActive && snap.phase === 'IDLE' && this.laserGuideEnabled;
    this.dropGuideLine.visible = showGuide;
    if (showGuide) {
      const topY = snap.lowestTipY;
      const botY = surfY + 0.08;
      const len = Math.max(0.2, topY - botY);
      this.dropGuideLine.scale.y = len;
      this.dropGuideLine.position.set(snap.clawX, (topY + botY) * 0.5, snap.clawZ);
    }

    // 5) Sync all dynamic Rapier3D Pokémon plushies + floor-proximity shadows via InstancedMesh!
    this.mainPlushPool.syncFromStates(snap.plushStates, {
      showShadows: true,
      hideCapturedDeep: true,
    });

    // 6) Track Mew's live physical position on the plush mound for subtle legendary sparkles
    const mewState = snap.plushStates.find(
      (p) => p.speciesId === 'mew' && !p.captured
    );
    if (mewState) {
      this.sparkles.visible = true;
      this.sparkles.position.set(
        mewState.pos.x,
        mewState.pos.y + 2.4,
        mewState.pos.z - 0.7
      );
      this.sparkles.children.forEach((star, idx) => {
        const s = 0.85 + Math.sin(elapsedSec * 3.0 + idx * 1.1) * 0.22;
        star.scale.set(0.68 * s, 1.4 * s, 0.68 * s);
        star.rotation.y = elapsedSec * 1.4 + idx;
      });
    } else {
      this.sparkles.visible = false;
    }
  }

  public setLaserGuideEnabled(enabled: boolean): void {
    this.laserGuideEnabled = enabled;
    for (const ring of this.laserRings) {
      ring.visible = enabled;
    }
    if (!enabled) {
      this.dropGuideLine.visible = false;
    }
  }

  public isLaserGuideEnabled(): boolean {
    return this.laserGuideEnabled;
  }

  public isRivalBayLive(): boolean {
    return this.rivalLiveGroup.visible;
  }

  public getVisualProngAngles(): [number, number, number] {
    return [
      this.prongPivots[0]?.rotation.z ?? 0,
      this.prongPivots[1]?.rotation.z ?? 0,
      this.prongPivots[2]?.rotation.z ?? 0,
    ];
  }

  public getRivalVisualProngAngles(): [number, number, number] {
    return [
      this.rivalProngPivots[0]?.rotation.z ?? 0,
      this.rivalProngPivots[1]?.rotation.z ?? 0,
      this.rivalProngPivots[2]?.rotation.z ?? 0,
    ];
  }

  public getReticleDebugState(): {
    visible: boolean;
    pos: { x: number; y: number; z: number };
    normal: { x: number; y: number; z: number };
  } {
    const n = UP_AXIS.clone().applyQuaternion(this.targetReticle.quaternion);
    return {
      visible: this.targetReticle.visible,
      pos: {
        x: this.targetReticle.position.x,
        y: this.targetReticle.position.y,
        z: this.targetReticle.position.z,
      },
      normal: { x: n.x, y: n.y, z: n.z },
    };
  }

  public getShadowedInstanceIds(): string[] {
    return this.mainPlushPool.getShadowedInstanceIds();
  }

  public getDisplayRailDebugInfo(): {
    visible: boolean;
    showcaseCount: number;
    railZ: number;
    railYs: [number, number];
    minClawZClearanceCm: number;
  } {
    // At worst-case rear gantry boundary (CLAW_BOUNDS.minZ = -31.5) with fully open prongs (radius ~2.45 cm),
    // verify positive Z clearance from DISPLAY_RAIL_Z (-34.25) and front of rod (+0.16 cm radius).
    const worstClawRearZ = this.clawBounds.minZ - 2.45;
    const railFrontZ = DISPLAY_RAIL_Z + 0.16;
    return {
      visible: Boolean(this.displayRailGroup && this.displayRailGroup.visible),
      showcaseCount: this.displayRailShowcaseCount,
      railZ: DISPLAY_RAIL_Z,
      railYs: [...DISPLAY_RAIL_YS] as [number, number],
      minClawZClearanceCm: Number((worstClawRearZ - railFrontZ).toFixed(3)),
    };
  }

  /**
   * Drives the Right Neighbor Bay (x = +26.5) with live snapshots from AI Rival or
   * Online Peer! Passing null restores the static single-player 3-plush showcase.
   */
  public syncRivalBay(
    snap: ClawSimulationSnapshot | null,
    elapsedSec: number
  ): void {
    if (!snap) {
      this.rivalLiveGroup.visible = false;
      this.rightStaticShowcaseGroup.visible = true;
      return;
    }

    this.rightStaticShowcaseGroup.visible = false;
    this.rivalLiveGroup.visible = true;

    this.rivalXBridge.position.z = snap.clawZ;
    this.rivalCarriage.position.x = snap.clawX;
    this.rivalPendulum.rotation.x = snap.swayX;
    this.rivalPendulum.rotation.z = snap.swayZ;

    const cableLen = Math.max(0.25, HUB_REST_OFFSET - 1.42 + snap.cableDrop);
    this.rivalCordMesh.scale.y = cableLen;
    this.rivalCordMesh.position.y = -cableLen * 0.5;
    this.rivalCollarMesh.position.y = -cableLen;
    this.rivalClawHub.position.y = -HUB_REST_OFFSET - snap.cableDrop;

    for (let i = 0; i < this.rivalProngPivots.length; i++) {
      this.rivalProngPivots[i].rotation.z = snap.prongAngles[i] ?? snap.prongAngle;
    }

    const surfY = snap.surfaceYBelowClaw;
    const rPulse = 1 + Math.sin(elapsedSec * 3.8) * 0.06;
    this.rivalReticle.position.set(snap.clawX, surfY + 0.05, snap.clawZ);
    if (snap.surfaceNormalBelowClaw) {
      tmpNormalVec.set(
        snap.surfaceNormalBelowClaw.x,
        snap.surfaceNormalBelowClaw.y,
        snap.surfaceNormalBelowClaw.z
      );
      if (tmpNormalVec.lengthSq() > 0.01) {
        tmpNormalVec.normalize();
        this.rivalReticle.quaternion.setFromUnitVectors(UP_AXIS, tmpNormalVec);
      }
    }
    this.rivalReticle.scale.set(rPulse, 1, rPulse);
    this.rivalReticle.visible = snap.phase === 'IDLE' || snap.phase === 'LOWERING';

    const showRivalGuide = snap.phase === 'IDLE';
    this.rivalGuideLine.visible = showRivalGuide;
    if (showRivalGuide) {
      const topY = snap.lowestTipY;
      const botY = surfY + 0.08;
      const len = Math.max(0.2, topY - botY);
      this.rivalGuideLine.scale.y = len;
      this.rivalGuideLine.position.set(snap.clawX, (topY + botY) * 0.5, snap.clawZ);
    }

    this.rivalPlushPool.syncFromStates(snap.plushStates, {
      showShadows: false,
      hideCapturedDeep: true,
    });
  }

  setGridVisible(visible: boolean): void {
    this.gridGroup.visible = visible;
  }

  updateGantry(inputX: number, inputZ: number, dtSec: number): void {
    // Fallback preview gantry movement when Rapier world is still initializing
    const speed = 13.5;
    this.clawPos.x = Math.min(
      this.clawBounds.maxX,
      Math.max(this.clawBounds.minX, this.clawPos.x + inputX * speed * dtSec)
    );
    this.clawPos.z = Math.min(
      this.clawBounds.maxZ,
      Math.max(this.clawBounds.minZ, this.clawPos.z + inputZ * speed * dtSec)
    );
    this.xBridge.position.z = this.clawPos.z;
    this.gantryCarriage.position.x = this.clawPos.x;
  }

  updateAnimation(_dtSec: number, elapsedSec: number): void {
    this.sparkles.children.forEach((star, idx) => {
      const s = 0.85 + Math.sin(elapsedSec * 3.0 + idx * 1.1) * 0.22;
      star.scale.set(0.68 * s, 1.4 * s, 0.68 * s);
      star.rotation.y = elapsedSec * 1.4 + idx;
    });
  }
}
