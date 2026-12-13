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
  DISPLAY_RAIL_YS,
  DISPLAY_RAIL_Z,
  HUB_REST_OFFSET,
  type PlushSpeciesId,
} from '../physics/PhysicsConfig';
import {
  createArcadeFloorTexture,
  createChuteBadgeTexture,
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

/**
 * Generates a realistic 3D helical spiral coiled power cord geometry of unit height (y in [0, -1])
 * so scaling Y dynamically stretches and compresses the coil like a real Japanese UFO Catcher!
 */
function createSpiralCoilGeometry(
  turns = 11,
  coilRadius = 0.24,
  tubeRadius = 0.055,
  xOffset = 0.28
): THREE.TubeGeometry {
  const pts: THREE.Vector3[] = [];
  const totalSteps = turns * 12;
  for (let i = 0; i <= totalSteps; i++) {
    const t = i / totalSteps;
    const angle = t * turns * Math.PI * 2;
    // Taper gently into the top winch & bottom housing entries
    const env = Math.sin(Math.min(1, Math.min(t * 7, (1 - t) * 7)) * Math.PI * 0.5);
    const r = coilRadius * (0.35 + 0.65 * env);
    const cx = xOffset * env + Math.cos(angle) * r;
    const cy = -t;
    const cz = Math.sin(angle) * r;
    pts.push(new THREE.Vector3(cx, cy, cz));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, totalSteps * 2, tubeRadius, 7, false);
}

/**
 * Builds a sleek, realistic brushed stainless-steel + matte anodized cylindrical UFO Catcher hub
 * (100% original mechanical design, compact silhouette).
 */
function populateMechanicalClawHub(
  hub: THREE.Group,
  chromeMat: THREE.Material,
  housingMat: THREE.Material,
  accentMat: THREE.Material,
  darkSteelMat: THREE.Material,
  ledHex: number
): void {
  // Compact matte anodized cylindrical upper body
  const mainBarrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.84, 0.88, 1.08, 28),
    housingMat
  );
  mainBarrel.position.y = 0.14;
  mainBarrel.castShadow = true;

  // Chamfered brushed stainless top dome cap
  const topCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.56, 0.84, 0.28, 28),
    chromeMat
  );
  topCap.position.y = 0.82;

  // Top cable strain-relief bushing
  const bushing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.34, 0.26, 18),
    darkSteelMat
  );
  bushing.position.y = 1.06;

  // Brushed metallic accent waist band
  const accentBand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.9, 0.9, 0.2, 28),
    accentMat
  );
  accentBand.position.y = 0.04;

  // Machined lower steel hinge knuckle housing
  const lowerBell = new THREE.Mesh(
    new THREE.CylinderGeometry(0.86, 0.64, 0.44, 24),
    chromeMat
  );
  lowerBell.position.y = -0.6;

  // Recessed dark actuator piston core under the knuckle
  const pistonCore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.28, 0.26, 16),
    darkSteelMat
  );
  pistonCore.position.y = -0.88;

  // Subtle soft LED ring indicator on the barrel
  const ledRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.89, 0.035, 8, 28),
    new THREE.MeshBasicMaterial({ color: ledHex })
  );
  ledRing.rotation.x = Math.PI * 0.5;
  ledRing.position.y = -0.22;

  // 6 tiny stainless socket bolts on upper flange for industrial realism
  for (let b = 0; b < 6; b++) {
    const a = (b * Math.PI) / 3;
    const bolt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.08, 8),
      darkSteelMat
    );
    bolt.position.set(Math.cos(a) * 0.68, 0.72, Math.sin(a) * 0.68);
    hub.add(bolt);
  }

  hub.add(mainBarrel, topCap, bushing, accentBand, lowerBell, pistonCore, ledRing);
}

/**
 * Fluffyland (绒绒屋) Original Three-Bay Arcade Cabinet with Live 120Hz Rapier3D Multi-Instance Plush Pile.
 *
 * Visual & physical highlights:
 * - 100% original IP boutique aesthetic (warm cream, pastel terracotta, brushed chrome, watercolor cloud murals)
 * - Compact realistic brushed-stainless Japanese UFO Catcher claw with dynamic black spiral coiled power cord
 * - Zero bottom target reticle ring and zero vertical laser line (authentic naked-eye 3D depth aiming!)
 * - Real floor cutout leading into a 10 cm recessed Prize Chute drop shaft & transparent acrylic guards
 * - High-performance instanced rendering (PlushInstancePool) for ~82 realistic PBR fabric plushies
 * - Uniformly scaled Live Rival Arena in the Right Neighbor Bay for AI / Online PvP
 */
export class FluffylandCabinet implements CabinetController {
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
  private readonly coilMesh!: THREE.Mesh;
  private readonly collarMesh!: THREE.Mesh;
  private readonly clawHub = new THREE.Group();
  private readonly prongPivots: THREE.Group[] = [];
  private readonly mainPlushPool = new PlushInstancePool({
    maxPerSpecies: 24,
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
  private rivalCoilMesh!: THREE.Mesh;
  private rivalCollarMesh!: THREE.Mesh;
  private readonly rivalClawHub = new THREE.Group();
  private readonly rivalProngPivots: THREE.Group[] = [];
  private readonly rivalPlushPool = new PlushInstancePool({
    maxPerSpecies: 24,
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
    const gantryParts = this.buildMechanicalGantryAndClaw();
    this.cordMesh = gantryParts.cord;
    this.coilMesh = gantryParts.coil;
    this.collarMesh = gantryParts.collar;
    this.sparkles = this.buildFluffylandPlushies();
    // Batch all static opaque main-cabinet structural meshes by material
    mergeStaticGroupMeshes(this.staticCabinetGroup);
  }

  private loadBackdropMaterial(
    assetUrl: string,
    fallbackColors: [string, string, string],
    tintHex: string,
    tintStrength: number,
    bottomLift: [string, string],
    emissiveIntensity = 0.28
  ): THREE.MeshStandardMaterial {
    const fallbackTex = createFallbackSkyTexture(...fallbackColors);
    const mat = new THREE.MeshStandardMaterial({
      map: fallbackTex,
      emissiveMap: fallbackTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity,
      roughness: 0.92,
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
    // Warm-neutral Japanese boutique showroom illumination so velboa/sherpa/knit textures pop softly!
    const hemi = new THREE.HemisphereLight(0xfff0ef, 0xb284ac, 0.48);
    this.root.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1db, 2.05);
    keyLight.position.set(-9.5, 19, 7);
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
    keyLight.shadow.radius = 2.4;
    this.root.add(keyLight);
    this.root.add(keyLight.target);

    const leftFill = new THREE.PointLight(0xffa9bc, 24, 46, 1.5);
    leftFill.position.set(-11, 5.5, -5);
    this.root.add(leftFill);

    const rightFill = new THREE.PointLight(0x9adfff, 30, 46, 1.5);
    rightFill.position.set(11, 5.5, -5);
    this.root.add(rightFill);

    const rearRim = new THREE.PointLight(0xffce9a, 45, 34, 1.6);
    rearRim.position.set(0, 2.6, -23);
    const rim = new THREE.DirectionalLight(0xffd5dc, 1.35);
    rim.position.set(4, 6, -8);
    this.root.add(rearRim, rim);
  }

  /**
   * Builds the pastel terrazzo arcade deck with a real physical & visual rectangular cutout
   * at the front-left Prize Chute so captured plushies drop cleanly into the recessed shaft.
   */
  private buildHoistCutoutFloor(w: number, d: number, floorY: number): void {
    const halfW = w * 0.5;
    const shape = new THREE.Shape();
    shape.moveTo(-halfW, 0);
    shape.lineTo(halfW, 0);
    shape.lineTo(halfW, d);
    shape.lineTo(-halfW, d);
    shape.closePath();

    const holeMinX = CHUTE_CENTER_X - CHUTE_HALF_W;
    const holeMaxX = CHUTE_CENTER_X + CHUTE_HALF_W;
    const holeMinY = -(CHUTE_CENTER_Z + CHUTE_HALF_D);
    const holeMaxY = -(CHUTE_CENTER_Z - CHUTE_HALF_D);

    const hole = new THREE.Path();
    hole.moveTo(holeMinX, holeMinY);
    hole.lineTo(holeMaxX, holeMinY);
    hole.lineTo(holeMaxX, holeMaxY);
    hole.lineTo(holeMinX, holeMaxY);
    hole.closePath();
    shape.holes.push(hole);

    const geo = new THREE.ShapeGeometry(shape, 4);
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
      roughness: 0.24,
      metalness: 0.04,
      clearcoat: 0.68,
      clearcoatRoughness: 0.16,
    });

    const floorMesh = new THREE.Mesh(geo, floorMat);
    floorMesh.rotation.x = -Math.PI * 0.5;
    floorMesh.position.set(0, floorY, 0);
    floorMesh.receiveShadow = true;
    this.root.add(floorMesh);

    const shaftDepth = CHUTE_SHAFT_DEPTH;
    const shaftMat = new THREE.MeshStandardMaterial({
      color: 0x101724,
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

    // Warm coral-peach glowing perimeter trim lining the open chute drop lip
    const rimMat = new THREE.MeshBasicMaterial({ color: 0xf49a7e });
    const rimThickness = 0.13;
    const rimEdges: Array<[number, number, number, number]> = [
      [CHUTE_CENTER_X, CHUTE_CENTER_Z - CHUTE_HALF_D, CHUTE_HALF_W * 2, rimThickness],
      [CHUTE_CENTER_X, CHUTE_CENTER_Z + CHUTE_HALF_D, CHUTE_HALF_W * 2, rimThickness],
      [CHUTE_CENTER_X - CHUTE_HALF_W, CHUTE_CENTER_Z, rimThickness, CHUTE_HALF_D * 2],
      [CHUTE_CENTER_X + CHUTE_HALF_W, CHUTE_CENTER_Z, rimThickness, CHUTE_HALF_D * 2],
    ];
    for (const [rx, rz, rw, rd] of rimEdges) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.11, rd), rimMat);
      strip.position.set(rx, floorY - 0.04, rz);
      this.staticCabinetGroup.add(strip);
    }
  }

  private buildMainCabinet(): void {
    const { mainWidth: w, height: h, depth: d } = this.dims;
    const halfW = w * 0.5;
    const halfH = h * 0.5;

    // 1) Pastel terrazzo arcade deck with real Prize Chute drop shaft cutout
    this.buildHoistCutoutFloor(w, d, -halfH);

    // 2) Boutique warm-coral / sky-slate trim + gentle rear ramp
    const trimAccentMat = new THREE.MeshPhysicalMaterial({
      color: 0xff537b,
      roughness: 0.28,
      metalness: 0.14,
      clearcoat: 0.72,
      clearcoatRoughness: 0.18,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xe6c373,
      roughness: 0.26,
      metalness: 0.82,
    });

    this.staticCabinetGroup.add(this.createRearRampMesh(w - 0.1, -halfH));

    // Upper rear decorative display rails + 5 original Fluffyland showcase plushies
    this.buildUpperRearDisplayRails(w);

    // 3) Original watercolor-pastel morning clouds backboard mural
    const backMat = this.loadBackdropMaterial(
      '/assets/backdrop-main.jpg',
      ['#bfe0f2', '#f4dfd8', '#fbf4e7'],
      'rgba(255, 248, 240, 0.22)',
      0.14,
      ['rgba(176, 212, 238, 0.14)', 'rgba(252, 242, 232, 0.22)'],
      0.16
    );
    backMat.color.setHex(0x9dd3ff);
    // Small enamel stars hang between the backboard and display rail. Their
    // parallax stays behind the playable gantry, clear of the drop path.
    const star = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = Math.PI * (0.5 + i / 5);
      const r = i % 2 ? 0.42 : 0.76;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) star.moveTo(x, y);
      else star.lineTo(x, y);
    }
    star.closePath();
    const starGeo = new THREE.ExtrudeGeometry(star, {
      depth: 0.13, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 3,
    });
    const amber = new THREE.MeshStandardMaterial({
      color: 0xffd660, emissive: 0xfc9918, emissiveIntensity: 0.4, roughness: 0.35,
    });
    for (const side of [-1, 1]) {
      for (const [x, y, size] of [[11.6, 1.8, 1], [7.4, 0.3, 0.64], [4.6, 2, 0.43]]) {
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 5 - y, 6), brassMat);
        cord.position.set(side * x, (5 + y) / 2, -37.15);
        const pendant = new THREE.Mesh(starGeo, amber);
        pendant.scale.setScalar(size);
        pendant.position.set(side * x, y, -37.15);
        pendant.rotation.z = side * size * 0.28;
        this.staticCabinetGroup.add(cord, pendant);
      }
    }
    const backPlane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), backMat);
    backPlane.position.set(0, 0, -d + 0.05);
    this.root.add(backPlane);

    // Ceiling & warm-white LED softbox panels
    const ceilingMat = new THREE.MeshStandardMaterial({
      color: 0xffb5c0,
      emissive: 0x7c373f,
      roughness: 0.65,
      metalness: 0.06,
    });
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(w, 0.8, d), ceilingMat);
    ceiling.position.set(0, halfH + 0.4, -d * 0.5);
    this.staticCabinetGroup.add(ceiling);

    const ledMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc, toneMapped: false });
    const housingMat = new THREE.MeshStandardMaterial({
      color: 0xdad4cc,
      roughness: 0.42,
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
      color: 0xebf3fa,
      roughness: 0.1,
      metalness: 0.04,
      transparent: true,
      opacity: 0.1,
      clearcoat: 1.0,
    });
    const bezelCreamMat = new THREE.MeshPhysicalMaterial({
      color: 0xfbf7f2,
      roughness: 0.24,
      metalness: 0.05,
      clearcoat: 0.68,
    });
    const trimRailMat = new THREE.MeshStandardMaterial({
      color: 0xc9cdd4,
      roughness: 0.28,
      metalness: 0.72,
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
        bezelCreamMat
      );
      pillar.position.set(sign * (halfW + 0.42), 0, -0.35);
      this.staticCabinetGroup.add(pillar);

      const coralTrim = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, h + 0.6, 1.44),
        trimAccentMat
      );
      coralTrim.position.set(sign * (halfW - 0.06), 0, -0.35);
      this.staticCabinetGroup.add(coralTrim);

      const goldTrim = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, h + 0.4, 1.48),
        brassMat
      );
      goldTrim.position.set(sign * (halfW + 0.2), 0, -0.35);
      this.staticCabinetGroup.add(goldTrim);

      const rearCol = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, h, 0.95),
        bezelCreamMat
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
      trimAccentMat
    );
    topBar.position.set(0, halfH + 0.18, -0.35);
    this.staticCabinetGroup.add(topBar);

    const topGoldTrim = new THREE.Mesh(
      new THREE.BoxGeometry(w + 1.8, 0.14, 1.44),
      brassMat
    );
    topGoldTrim.position.set(0, halfH - 0.34, -0.35);
    this.staticCabinetGroup.add(topGoldTrim);

    const bottomBar = new THREE.Mesh(
      new THREE.BoxGeometry(w + 2.5, 1.05, 1.38),
      bezelCreamMat
    );
    bottomBar.position.set(0, -halfH - 0.18, -0.35);
    this.staticCabinetGroup.add(bottomBar);

    const bottomAccentTrim = new THREE.Mesh(
      new THREE.BoxGeometry(w + 1.8, 0.18, 1.44),
      trimAccentMat
    );
    bottomAccentTrim.position.set(0, -halfH + 0.28, -0.35);
    this.staticCabinetGroup.add(bottomAccentTrim);

    // 5) Framed crystal acrylic Prize Chute enclosure surrounding the real drop opening
    this.buildPrizeChute(halfH, brassMat, trimAccentMat, bezelCreamMat);
  }

  private createRearRampMesh(width: number, floorY: number): THREE.Mesh {
    const hw = width * 0.5;
    const z0 = SLOPE_START_Z;
    const z1 = SLOPE_END_Z;
    const y0 = floorY + 0.015;
    const y1 = floorY + SLOPE_HEIGHT;

    const positions = new Float32Array([
      -hw, y0, z0,
      hw, y0, z0,
      hw, y1, z1,
      -hw, y0, z0,
      hw, y1, z1,
      -hw, y1, z1,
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
      color: 0xf6f3ef,
      roughness: 0.26,
      metalness: 0.03,
      clearcoat: 0.6,
      clearcoatRoughness: 0.18,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    return mesh;
  }

  /**
   * Upper rear double tension bars with 5 original Fluffyland plushies tucked cleanly
   * along the back showcase rail (purely visual above claw reach, matching real claw machines).
   */
  private buildUpperRearDisplayRails(w: number): void {
    const railGroup = new THREE.Group();
    const span = w - 1.2;

    const rodMat = new THREE.MeshPhysicalMaterial({
      color: 0xfaf8f5,
      roughness: 0.24,
      metalness: 0.1,
      clearcoat: 0.72,
    });
    const capMat = new THREE.MeshPhysicalMaterial({
      color: 0xff537b,
      roughness: 0.36,
      clearcoat: 0.55,
    });

    for (const ry of DISPLAY_RAIL_YS) {
      const rod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.15, span, 14),
        rodMat
      );
      rod.rotation.z = Math.PI * 0.5;
      rod.position.set(0, ry, DISPLAY_RAIL_Z);
      railGroup.add(rod);

      for (const sign of [-1, 1]) {
        const cap = new THREE.Mesh(
          new THREE.CylinderGeometry(0.28, 0.32, 0.38, 14),
          capMat
        );
        cap.rotation.z = Math.PI * 0.5;
        cap.position.set(sign * (span * 0.5 + 0.05), ry, DISPLAY_RAIL_Z);
        railGroup.add(cap);
      }
    }

    const railPlushies: Array<{
      id: PlushSpeciesId;
      x: number;
      z: number;
      yOff: number;
      rotY: number;
      tiltX: number;
      tiltZ: number;
      scale: number;
    }> = [
      { id: 'honey_bear', x: -8.6, z: -36.02, yOff: -0.64, rotY: 0.1, tiltX: 0.0, tiltZ: -0.02, scale: 0.74 },
      { id: 'cream_bunny', x: -4.3, z: -35.96, yOff: -0.64, rotY: 0.05, tiltX: 0.0, tiltZ: 0.02, scale: 0.74 },
      { id: 'peach_shiba', x: 0.0, z: -36.06, yOff: -0.64, rotY: 0.0, tiltX: 0.0, tiltZ: -0.02, scale: 0.73 },
      { id: 'seasalt_penguin', x: 4.3, z: -36.04, yOff: -0.64, rotY: -0.05, tiltX: 0.0, tiltZ: 0.02, scale: 0.73 },
      { id: 'yuzu_duck', x: 8.6, z: -36.12, yOff: -0.62, rotY: -0.1, tiltX: 0.0, tiltZ: -0.02, scale: 0.72 },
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

  private buildPrizeChute(
    halfH: number,
    goldMat: THREE.Material,
    accentMat: THREE.Material,
    whiteMat: THREE.Material
  ): void {
    const chuteW = CHUTE_HALF_W * 2;
    const chuteH = CHUTE_WALL_HEIGHT;
    const chuteD = CHUTE_HALF_D * 2;
    const chuteX = CHUTE_CENTER_X;
    const chuteZ = CHUTE_CENTER_Z;

    const acrylicMat = new THREE.MeshPhysicalMaterial({
      color: 0xeaf4fc,
      roughness: 0.08,
      metalness: 0.04,
      transparent: true,
      opacity: 0.3,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      depthWrite: false,
    });

    const rightWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, chuteH, chuteD),
      acrylicMat
    );
    rightWall.position.set(chuteX + CHUTE_HALF_W, -halfH + chuteH * 0.5, chuteZ);
    rightWall.renderOrder = 6;
    this.root.add(rightWall);

    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW, chuteH, 0.2),
      acrylicMat
    );
    backWall.position.set(chuteX, -halfH + chuteH * 0.5, chuteZ - CHUTE_HALF_D);
    backWall.renderOrder = 5;
    this.root.add(backWall);

    const frontWall = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW, chuteH, 0.18),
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
        new THREE.CylinderGeometry(0.14, 0.16, chuteH + 0.1, 12),
        whiteMat
      );
      post.position.set(px, -halfH + chuteH * 0.5 + 0.05, pz);
      this.staticCabinetGroup.add(post);

      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10), goldMat);
      cap.position.set(px, -halfH + chuteH + 0.12, pz);
      this.staticCabinetGroup.add(cap);
    }

    const chuteLight = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW, 0.075, 0.23),
      new THREE.MeshBasicMaterial({ color: 0xffedac, toneMapped: false })
    );
    chuteLight.position.set(chuteX, -halfH + chuteH - 0.1, chuteZ + CHUTE_HALF_D);
    this.staticCabinetGroup.add(chuteLight);

    const rightBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.3, 0.24, chuteD + 0.18),
      whiteMat
    );
    rightBase.position.set(chuteX + CHUTE_HALF_W, -halfH + 0.12, chuteZ);
    const backBase = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW + 0.18, 0.24, 0.3),
      whiteMat
    );
    backBase.position.set(chuteX, -halfH + 0.12, chuteZ - CHUTE_HALF_D);
    const frontBase = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW + 0.18, 0.24, 0.3),
      whiteMat
    );
    frontBase.position.set(chuteX, -halfH + 0.12, chuteZ + CHUTE_HALF_D);
    this.staticCabinetGroup.add(rightBase, backBase, frontBase);

    const rightLip = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.16, chuteD),
      accentMat
    );
    rightLip.position.set(chuteX + CHUTE_HALF_W, -halfH + chuteH + 0.05, chuteZ);
    const backLip = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW, 0.16, 0.2),
      accentMat
    );
    backLip.position.set(chuteX, -halfH + chuteH + 0.05, chuteZ - CHUTE_HALF_D);
    const frontLip = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW, 0.16, 0.2),
      accentMat
    );
    frontLip.position.set(chuteX, -halfH + chuteH + 0.05, chuteZ + CHUTE_HALF_D);
    this.staticCabinetGroup.add(rightLip, backLip, frontLip);

    const badgeTex = createChuteBadgeTexture();
    const badge = new THREE.Mesh(
      new THREE.PlaneGeometry(4.2, 1.3),
      new THREE.MeshBasicMaterial({
        map: badgeTex,
        transparent: true,
        depthWrite: true,
      })
    );
    badge.position.set(
      chuteX,
      -halfH + CHUTE_WALL_HEIGHT - 1.08,
      chuteZ + CHUTE_HALF_D + 0.12
    );
    badge.renderOrder = 10;
    this.root.add(badge);
  }

  private buildAdjacentCabinets(): void {
    const { mainWidth: w, height: h, depth: d } = this.dims;
    const sideBayW = 24;
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xe6c373,
      roughness: 0.28,
      metalness: 0.78,
    });

    const configs = [
      {
        sign: -1,
        backdropUrl: '/assets/backdrop-left.jpg',
        fallback: ['#a79be0', '#cbbef2', '#eadff9'] as [string, string, string],
        tint: 'rgba(136, 118, 206, 0.16)',
        bottomLift: ['rgba(128, 112, 198, 0.14)', 'rgba(210, 196, 240, 0.2)'] as [
          string,
          string,
        ],
        frameHex: 0x7d70b8,
        clawAccentHex: 0x9b8cd6,
        floorPalette: {
          baseA: '#e7e2f5',
          baseB: '#f3f0fa',
          tileTint: 'rgba(134, 118, 196, 0.11)',
          gridLine: 'rgba(132, 116, 188, 0.22)',
          ringColor: 'rgba(134, 118, 196, 0.24)',
          goldColor: 'rgba(220, 184, 108, 0.44)',
        },
        plushIds: ['blueberry_redpanda', 'nebula_unicorn', 'berry_cat'] as PlushSpeciesId[],
      },
      {
        sign: 1,
        backdropUrl: '/assets/backdrop-right.jpg',
        fallback: ['#f6cfa8', '#fce7c4', '#d4eee3'] as [string, string, string],
        tint: 'rgba(244, 212, 184, 0.16)',
        bottomLift: ['rgba(242, 196, 148, 0.14)', 'rgba(202, 236, 224, 0.2)'] as [
          string,
          string,
        ],
        frameHex: 0xd98c66,
        clawAccentHex: 0xe39672,
        floorPalette: {
          baseA: '#f8ece0',
          baseB: '#fdf7f0',
          tileTint: 'rgba(218, 152, 102, 0.11)',
          gridLine: 'rgba(204, 150, 108, 0.22)',
          ringColor: 'rgba(214, 142, 92, 0.24)',
          goldColor: 'rgba(226, 184, 96, 0.46)',
        },
        plushIds: ['honey_bear', 'cream_bunny', 'yuzu_duck'] as PlushSpeciesId[],
      },
    ];

    for (const cfg of configs) {
      const bay = new THREE.Group();
      const centerX = cfg.sign * (w * 0.5 + sideBayW * 0.5 + 1.0);
      bay.position.set(centerX, 0, 0);

      const floorTex = createArcadeFloorTexture(cfg.floorPalette);
      const floorMat = new THREE.MeshPhysicalMaterial({
        map: floorTex,
        roughness: 0.3,
        metalness: 0.04,
        clearcoat: 0.55,
      });
      const wallNeutralMat = new THREE.MeshStandardMaterial({
        color: cfg.sign === -1 ? 0xe5e0f0 : 0xf2e9df,
        roughness: 0.72,
      });
      const frameMat = new THREE.MeshPhysicalMaterial({
        color: cfg.frameHex,
        roughness: 0.28,
        metalness: 0.16,
        clearcoat: 0.7,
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
        0.18,
        cfg.bottomLift,
        0.26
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
        new THREE.MeshBasicMaterial({ color: 0xfffdf6 })
      );
      sisterLed.position.set(0, h * 0.5 - 0.08, -14);
      bay.add(sisterLed);

      const railChrome = new THREE.MeshStandardMaterial({
        color: 0xe3e8ef,
        roughness: 0.16,
        metalness: 0.9,
      });
      const sisterRail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.2, 0.2, sideBayW + 0.6, 14),
        railChrome
      );
      sisterRail.rotation.z = Math.PI * 0.5;
      sisterRail.position.set(0, h * 0.5 - 1.3, -15.0);
      showcaseContainer.add(sisterRail);

      for (const endSign of [-1, 1]) {
        const endMount = new THREE.Mesh(
          new THREE.BoxGeometry(0.52, 1.05, 0.78),
          frameMat
        );
        endMount.position.set(
          endSign * (sideBayW * 0.5 - 0.15),
          h * 0.5 - 0.95,
          -15.0
        );
        showcaseContainer.add(endMount);
      }

      const sisterClaw = this.createArticulatedMiniClaw(
        cfg.clawAccentHex,
        cfg.frameHex
      );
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
        mini.scale.setScalar(0.74);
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
   * Builds a uniformly-scaled (0.844x) live Rival Arena inside the Right Neighbor Bay
   * with a matching warm peach-champagne brushed metallic coiled-cord claw (zero reticle/laser!).
   */
  private buildRivalLiveArena(bay: THREE.Group, sideBayW: number): void {
    const { mainWidth: w, height: h, depth: d } = this.dims;
    const sx = FluffylandCabinet.RIVAL_X_SCALE;
    const floorY = -h * 0.5;
    const railY = h * 0.5 - 1.15;

    this.rivalArenaScaledGroup.scale.setScalar(sx);
    this.rivalArenaScaledGroup.position.set(0, floorY * (1 - sx), -0.4);
    this.rivalLiveGroup.add(this.rivalArenaScaledGroup);

    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xebeef3,
      roughness: 0.14,
      metalness: 0.93,
      envMapIntensity: 1.35,
    });
    const peachAnodizedMat = new THREE.MeshPhysicalMaterial({
      color: 0xe38f6b,
      roughness: 0.28,
      metalness: 0.35,
      clearcoat: 0.65,
    });
    const creamHousingMat = new THREE.MeshPhysicalMaterial({
      color: 0xfbf5ee,
      roughness: 0.26,
      metalness: 0.12,
      clearcoat: 0.6,
    });
    const darkSteelMat = new THREE.MeshStandardMaterial({
      color: 0x353b45,
      roughness: 0.38,
      metalness: 0.78,
    });
    const coilRubberMat = new THREE.MeshStandardMaterial({
      color: 0x1a1d24,
      roughness: 0.58,
      metalness: 0.08,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xe8c474,
      roughness: 0.24,
      metalness: 0.84,
    });
    const acrylicMat = new THREE.MeshPhysicalMaterial({
      color: 0xfff5ec,
      roughness: 0.08,
      transparent: true,
      opacity: 0.32,
      clearcoat: 0.9,
      depthWrite: false,
    });

    const chuteX = CHUTE_CENTER_X;
    const chuteW = CHUTE_HALF_W * 2;
    const chuteD = CHUTE_HALF_D * 2;
    const pitOpening = new THREE.Mesh(
      new THREE.PlaneGeometry(chuteW - 0.2, chuteD - 0.2),
      new THREE.MeshBasicMaterial({ color: 0x161c28 })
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
      peachAnodizedMat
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

    const rivalStaticRailGroup = new THREE.Group();
    for (const rSign of [-1, 1]) {
      const zRail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.2, 0.2, d - 2.0, 12),
        chromeMat
      );
      zRail.rotation.x = Math.PI * 0.5;
      zRail.position.set(rSign * (w * 0.5 - 1.25), railY, -d * 0.5);
      rivalStaticRailGroup.add(zRail);

      for (const zBracket of [-1.2, -d + 1.2]) {
        const ceilingLocalY = (h * 0.5 - floorY * (1 - sx)) / sx;
        const hangerH = Math.max(1.2, ceilingLocalY - railY + 0.15);
        const bracket = new THREE.Mesh(
          new THREE.BoxGeometry(0.44, hangerH, 0.5),
          peachAnodizedMat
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
      new THREE.CylinderGeometry(0.22, 0.22, w - 2.1, 14),
      chromeMat
    );
    bridgeBar.rotation.z = Math.PI * 0.5;
    this.rivalXBridge.add(bridgeBar);
    this.rivalXBridge.position.set(0, railY - 0.45, -18.0);

    const carriageBox = new THREE.Mesh(
      new THREE.BoxGeometry(2.7, 0.9, 2.0),
      creamHousingMat
    );
    const carriageStripe = new THREE.Mesh(
      new THREE.BoxGeometry(2.74, 0.2, 2.04),
      peachAnodizedMat
    );
    carriageStripe.position.y = -0.2;
    this.rivalCarriage.add(carriageBox, carriageStripe);
    this.rivalPendulum.position.set(0, -0.58, 0);

    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.065, 1.0, 10),
      chromeMat
    );
    const coil = new THREE.Mesh(
      createSpiralCoilGeometry(9, 0.21, 0.048, 0.24),
      coilRubberMat
    );
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.26, 0.32, 16),
      brassMat
    );
    this.rivalCordMesh = cord;
    this.rivalCoilMesh = coil;
    this.rivalCollarMesh = collar;
    this.rivalPendulum.add(cord, coil, collar);

    // Compact Rival Mechanical Cylinder Hub scaled to CLAW_SCALE
    this.rivalClawHub.scale.setScalar(CLAW_SCALE);
    this.rivalClawHub.position.y = -HUB_REST_OFFSET;
    populateMechanicalClawHub(
      this.rivalClawHub,
      chromeMat,
      creamHousingMat,
      peachAnodizedMat,
      darkSteelMat,
      0xffe3b8
    );

    const tipMat = new THREE.MeshStandardMaterial({
      color: 0x4b5563,
      roughness: 0.72,
      metalness: 0.08,
    });
    for (let i = 0; i < 3; i++) {
      const angle = (i * Math.PI * 2) / 3 - Math.PI / 6;
      const armMount = new THREE.Group();
      armMount.rotation.y = angle;

      const pivot = new THREE.Group();
      pivot.position.set(0.68, -0.74, 0);

      const prongCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.0, -0.02, 0),
        new THREE.Vector3(1.12, -1.05, 0),
        new THREE.Vector3(1.35, -2.08, 0),
        new THREE.Vector3(0.82, -3.22, 0),
        new THREE.Vector3(0.22, -3.92, 0),
      ]);
      const prongMesh = new THREE.Mesh(
        new THREE.TubeGeometry(prongCurve, 18, 0.105, 8, false),
        chromeMat
      );
      const tip = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.155, 0.34, 6, 10),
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

    // Full instanced plush pile inside the Rival Arena
    this.rivalArenaScaledGroup.add(this.rivalPlushPool.root);

    this.rivalLiveGroup.visible = false;
    void bay;
    void sideBayW;
  }

  private createArticulatedMiniClaw(
    accentHex: number,
    tipHex: number
  ): THREE.Group {
    const g = new THREE.Group();
    const chrome = new THREE.MeshStandardMaterial({
      color: 0xe6ebf2,
      roughness: 0.16,
      metalness: 0.92,
    });
    const housingMat = new THREE.MeshStandardMaterial({
      color: 0xf6f3ee,
      roughness: 0.3,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: accentHex,
      roughness: 0.34,
      metalness: 0.32,
    });
    const darkSteel = new THREE.MeshStandardMaterial({
      color: 0x2c323b,
      roughness: 0.48,
      metalness: 0.62,
    });

    const carriage = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.78, 1.55),
      housingMat
    );
    g.add(carriage);

    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 1.75, 8),
      chrome
    );
    cord.position.y = -1.0;
    g.add(cord);

    const miniCoil = new THREE.Mesh(
      createSpiralCoilGeometry(7, 0.16, 0.04, 0.18),
      darkSteel
    );
    miniCoil.scale.y = 1.7;
    miniCoil.position.y = -0.15;
    g.add(miniCoil);

    const hub = new THREE.Group();
    hub.position.y = -2.35;
    hub.scale.setScalar(0.72);
    populateMechanicalClawHub(hub, chrome, housingMat, accentMat, darkSteel, 0xfff3d4);

    const tipMat = new THREE.MeshStandardMaterial({
      color: tipHex,
      roughness: 0.68,
    });
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3 + Math.PI / 6;
      const arm = new THREE.Group();
      arm.rotation.y = a;

      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.55, -0.58, 0),
        new THREE.Vector3(1.16, -1.55, 0),
        new THREE.Vector3(0.62, -2.85, 0),
      ]);
      const prong = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 14, 0.095, 8, false),
        chrome
      );
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), tipMat);
      tip.position.set(0.6, -2.88, 0);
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
      color: 0x6c88ad,
      transparent: true,
      opacity: 0.26,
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

  /**
   * Builds the sleek, compact Japanese UFO Catcher mechanical gantry, dynamic black coiled cord,
   * brushed stainless-steel cylinder claw hub, and 3 slim curved chrome prongs with matte grip tips.
   * Deliberately renders NO bottom aiming reticle ring and NO vertical laser line!
   */
  private buildMechanicalGantryAndClaw(): {
    cord: THREE.Mesh;
    coil: THREE.Mesh;
    collar: THREE.Mesh;
  } {
    const { mainWidth: w, height: h, depth: d } = this.dims;
    const railY = h * 0.5 - 1.15;

    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xeef2f7,
      roughness: 0.14,
      metalness: 0.94,
      envMapIntensity: 1.4,
    });
    const anodizedSlateMat = new THREE.MeshPhysicalMaterial({
      color: 0xcb415f,
      roughness: 0.28,
      metalness: 0.42,
      clearcoat: 0.6,
    });
    const housingWhiteMat = new THREE.MeshPhysicalMaterial({
      color: 0xf7f5f2,
      roughness: 0.26,
      metalness: 0.14,
      clearcoat: 0.58,
    });
    const darkSteelMat = new THREE.MeshStandardMaterial({
      color: 0x333944,
      roughness: 0.36,
      metalness: 0.78,
    });
    const coilRubberMat = new THREE.MeshStandardMaterial({
      color: 0x191c22,
      roughness: 0.56,
      metalness: 0.08,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xe6c373,
      roughness: 0.24,
      metalness: 0.84,
    });

    for (const sign of [-1, 1]) {
      const zRail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.24, d, 18),
        chromeMat
      );
      zRail.rotation.x = Math.PI * 0.5;
      zRail.position.set(sign * (w * 0.5 - 1.25), railY, -d * 0.5);
      this.staticCabinetGroup.add(zRail);

      for (const zBracket of [-0.6, -d + 0.35]) {
        const bracket = new THREE.Mesh(
          new THREE.BoxGeometry(0.72, 1.32, 0.68),
          anodizedSlateMat
        );
        bracket.position.set(sign * (w * 0.5 - 1.25), railY + 0.45, zBracket);
        this.staticCabinetGroup.add(bracket);
      }
    }

    const bridgeBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, w - 2.1, 18),
      chromeMat
    );
    bridgeBar.rotation.z = Math.PI * 0.5;
    this.xBridge.add(bridgeBar);

    for (const sign of [-1, 1]) {
      const truck = new THREE.Mesh(
        new THREE.BoxGeometry(0.86, 0.82, 1.65),
        anodizedSlateMat
      );
      truck.position.set(sign * (w * 0.5 - 1.25), 0.16, 0);
      this.xBridge.add(truck);
    }

    this.xBridge.position.set(0, railY - 0.45, this.clawPos.z);
    this.root.add(this.xBridge);

    // Sleek compact arcade gantry carriage
    const carriageMain = new THREE.Mesh(
      new THREE.BoxGeometry(2.85, 1.0, 2.05),
      housingWhiteMat
    );
    const carriageCap = new THREE.Mesh(
      new THREE.BoxGeometry(2.98, 0.24, 2.18),
      anodizedSlateMat
    );
    carriageCap.position.y = 0.44;
    const carriageBrassAccent = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.12, 2.12),
      brassMat
    );
    carriageBrassAccent.position.y = -0.14;
    const winchDrum = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.32, 0.48, 16),
      chromeMat
    );
    winchDrum.position.y = -0.62;
    this.gantryCarriage.add(
      carriageMain,
      carriageCap,
      carriageBrassAccent,
      winchDrum
    );

    // Pendulum pivot right under winch drum (world y = +8.75)
    this.clawPendulum.position.set(0, -0.65, 0);

    // Thin taut stainless winch wire + authentic black spiral coiled power cord!
    const initCableLen = Math.max(0.25, HUB_REST_OFFSET - 0.96);
    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 1.0, 10),
      chromeMat
    );
    cord.scale.y = initCableLen;
    cord.position.y = -initCableLen * 0.5;
    this.clawPendulum.add(cord);

    const coil = new THREE.Mesh(
      createSpiralCoilGeometry(11, 0.24, 0.056, 0.26),
      coilRubberMat
    );
    coil.scale.y = initCableLen;
    coil.castShadow = true;
    this.clawPendulum.add(coil);

    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.34, 0.28, 0.32, 18),
      darkSteelMat
    );
    collar.position.y = -initCableLen;
    this.clawPendulum.add(collar);

    // Sleek compact cylindrical mechanical UFO Catcher hub scaled to CLAW_SCALE
    this.clawHub.scale.setScalar(CLAW_SCALE);
    this.clawHub.position.y = -HUB_REST_OFFSET;
    populateMechanicalClawHub(
      this.clawHub,
      chromeMat,
      housingWhiteMat,
      anodizedSlateMat,
      darkSteelMat,
      0xfff0c8
    );

    // 3 articulated curved stainless-steel prongs with matte ribbed silicone grip tips
    const gripTipMat = new THREE.MeshStandardMaterial({
      color: 0x455061,
      roughness: 0.74,
      metalness: 0.06,
    });
    for (let i = 0; i < 3; i++) {
      const angle = (i * Math.PI * 2) / 3 - Math.PI / 6;
      const armMount = new THREE.Group();
      armMount.rotation.y = angle;

      // Machined pivot knuckle + pin
      const hinge = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, 0.28, 14),
        darkSteelMat
      );
      hinge.rotation.x = Math.PI * 0.5;
      hinge.position.set(0.68, -0.74, 0);
      armMount.add(hinge);

      const pivot = new THREE.Group();
      pivot.position.set(0.68, -0.74, 0);

      // Exact curve points matching ClawRig.ts so visual prongs match physics colliders 1:1
      const prongCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.0, -0.02, 0),
        new THREE.Vector3(1.12, -1.05, 0),
        new THREE.Vector3(1.35, -2.08, 0),
        new THREE.Vector3(0.82, -3.22, 0),
        new THREE.Vector3(0.22, -3.92, 0),
      ]);
      const prongMesh = new THREE.Mesh(
        new THREE.TubeGeometry(prongCurve, 24, 0.105, 10, false),
        chromeMat
      );
      prongMesh.castShadow = true;

      // Subtle machined stainless collar ring at elbow bend
      const elbowCollar = new THREE.Mesh(
        new THREE.SphereGeometry(0.165, 12, 10),
        darkSteelMat
      );
      elbowCollar.position.set(1.34, -1.96, 0);

      // Realistic matte dark-slate silicone grip sleeve on prong tip
      const tip = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.16, 0.34, 8, 12),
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

    return { cord, coil, collar };
  }

  private buildFluffylandPlushies(): THREE.Group {
    this.root.add(this.mainPlushPool.root);

    // Subtle warm starlight sparkles hovering behind Nebula Unicorn atop the rear pile crest
    const sparkleGroup = new THREE.Group();
    sparkleGroup.position.set(0, CABINET_FLOOR_Y + 6.5, -28.0);
    sparkleGroup.visible = false;
    const starMat = new THREE.MeshBasicMaterial({ color: 0xffe994 });
    const haloPositions: Array<[number, number, number, number]> = [
      [-1.95, 0.45, -0.3, 0.16],
      [-1.45, 1.55, -0.4, 0.13],
      [-0.62, 2.05, -0.45, 0.15],
      [0.72, 2.08, -0.45, 0.13],
      [1.75, 1.45, -0.4, 0.16],
      [2.05, 0.4, -0.3, 0.12],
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
   * Synchronizes every 3D visual element (gantry, steel wire + coiled power cord,
   * 3 articulated stainless prongs, and all instanced Fluffyland plushies) from Rapier3D physics.
   */
  public syncFromPhysics(
    snap: ClawSimulationSnapshot,
    elapsedSec: number
  ): void {
    this.clawPos.x = snap.clawX;
    this.clawPos.z = snap.clawZ;
    this.xBridge.position.z = snap.clawZ;
    this.gantryCarriage.position.x = snap.clawX;
    this.clawPendulum.rotation.x = snap.swayX;
    this.clawPendulum.rotation.z = snap.swayZ;

    // Continuous taut steel cable + dynamically stretching black spiral coiled cord
    const cableLen = Math.max(0.25, HUB_REST_OFFSET - 0.96 + snap.cableDrop);
    this.cordMesh.scale.y = cableLen;
    this.cordMesh.position.y = -cableLen * 0.5;
    this.coilMesh.scale.y = cableLen;
    this.collarMesh.position.y = -cableLen;
    this.clawHub.position.y = -HUB_REST_OFFSET - snap.cableDrop;

    for (let i = 0; i < this.prongPivots.length; i++) {
      this.prongPivots[i].rotation.z = snap.prongAngles[i] ?? snap.prongAngle;
    }

    this.mainPlushPool.syncFromStates(snap.plushStates, {
      showShadows: true,
      hideCapturedDeep: true,
    });

    // Track Nebula Unicorn's live physical position on the plush mound for subtle legendary sparkles
    const unicornState = snap.plushStates.find(
      (p) => p.speciesId === 'nebula_unicorn' && !p.captured
    );
    if (unicornState) {
      this.sparkles.visible = true;
      this.sparkles.position.set(
        unicornState.pos.x,
        unicornState.pos.y + 2.0,
        unicornState.pos.z - 0.6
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

  /**
   * Aiming reticle & vertical laser guide are permanently disabled for authentic naked-eye 3D depth aiming.
   */
  public setLaserGuideEnabled(_enabled: boolean): void {
    // Intentionally no-op: no bottom aiming ring or vertical laser beam exists
  }

  public isLaserGuideEnabled(): boolean {
    return false;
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
    guideLineVisible: boolean;
    pos: { x: number; y: number; z: number };
    normal: { x: number; y: number; z: number };
  } {
    return {
      visible: false,
      guideLineVisible: false,
      pos: { x: this.clawPos.x, y: CABINET_FLOOR_Y, z: this.clawPos.z },
      normal: { x: 0, y: 1, z: 0 },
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
    const worstClawRearZ = this.clawBounds.minZ - 2.1;
    const railFrontZ = DISPLAY_RAIL_Z + 0.16;
    return {
      visible: Boolean(this.displayRailGroup && this.displayRailGroup.visible),
      showcaseCount: this.displayRailShowcaseCount,
      railZ: DISPLAY_RAIL_Z,
      railYs: [...DISPLAY_RAIL_YS] as [number, number],
      minClawZClearanceCm: Number((worstClawRearZ - railFrontZ).toFixed(3)),
    };
  }

  public syncRivalBay(
    snap: ClawSimulationSnapshot | null,
    _elapsedSec: number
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

    const cableLen = Math.max(0.25, HUB_REST_OFFSET - 0.96 + snap.cableDrop);
    this.rivalCordMesh.scale.y = cableLen;
    this.rivalCordMesh.position.y = -cableLen * 0.5;
    this.rivalCoilMesh.scale.y = cableLen;
    this.rivalCollarMesh.position.y = -cableLen;
    this.rivalClawHub.position.y = -HUB_REST_OFFSET - snap.cableDrop;

    for (let i = 0; i < this.rivalProngPivots.length; i++) {
      this.rivalProngPivots[i].rotation.z = snap.prongAngles[i] ?? snap.prongAngle;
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
