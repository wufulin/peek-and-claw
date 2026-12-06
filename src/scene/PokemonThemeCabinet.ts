import * as THREE from 'three';
import {
  CABINET_FLOOR_Y,
  CABINET_PODIUM_Y,
  CHUTE_CENTER_X,
  CHUTE_CENTER_Z,
  CHUTE_HALF_D,
  CHUTE_HALF_W,
  CHUTE_SHAFT_DEPTH,
  CHUTE_WALL_HEIGHT,
  type ClawSimulationSnapshot,
  type PlushPhysicsSpec,
} from '../physics/ClawPhysicsWorld';
import {
  createArcadeFloorTexture,
  createChuteBadgeTexture,
  createContactShadowMesh,
  createContrastEnhancedBackdrop,
  createFallbackSkyTexture,
} from './PlushMaterials';
import {
  POKEMON_CAST,
  createPokemonPlushie,
  type PokemonPlushInstance,
} from './PokemonPlushies';

export interface CabinetController {
  readonly root: THREE.Group;
  readonly jitterAnchor: THREE.Vector3;
  setGridVisible: (visible: boolean) => void;
  updateGantry: (inputX: number, inputZ: number, dtSec: number) => void;
  updateAnimation?: (dtSec: number, elapsedSec: number) => void;
}

/**
 * Authoritative placement & physical dimensions for all 9 Pokémon Legends plushies.
 * Shared between PokemonThemeCabinet visuals and ClawPhysicsWorld Rapier3D bodies.
 */
export const MAIN_PLUSH_SPECS: PlushPhysicsSpec[] = [
  // Front tier (z = -9.2 to -11.5)
  {
    id: 'pikachu',
    nameCn: '皮卡丘',
    initialPos: [1.85, CABINET_FLOOR_Y, -9.2],
    initialRotY: -0.18,
    scale: 1.06,
    bodyRadius: 1.52,
    waistHeight: 1.65,
    crownHeight: 4.35,
    totalHeight: 4.85,
    mass: 1.0,
    hugProngAngle: 0.16,
  },
  {
    id: 'piplup',
    nameCn: '波加曼',
    initialPos: [9.1, CABINET_FLOOR_Y, -10.8],
    initialRotY: -0.34,
    scale: 0.96,
    bodyRadius: 1.42,
    waistHeight: 1.55,
    crownHeight: 4.25,
    totalHeight: 4.35,
    mass: 0.95,
    hugProngAngle: 0.14,
  },
  {
    id: 'cyndaquil',
    nameCn: '火球鼠',
    initialPos: [-3.5, CABINET_FLOOR_Y, -11.5],
    initialRotY: 0.46,
    scale: 0.96,
    bodyRadius: 1.42,
    waistHeight: 1.55,
    crownHeight: 4.05,
    totalHeight: 4.5,
    mass: 0.95,
    hugProngAngle: 0.15,
  },
  // Mid tier (z = -18.4 to -18.8)
  {
    id: 'rowlet',
    nameCn: '木木枭',
    initialPos: [-9.2, CABINET_FLOOR_Y + 1.95, -18.4],
    initialRotY: 0.28,
    scale: 0.96,
    bodyRadius: 1.68,
    waistHeight: 1.75,
    crownHeight: 3.55,
    totalHeight: 3.65,
    mass: 1.05,
    hugProngAngle: 0.21,
  },
  {
    id: 'eevee',
    nameCn: '伊布',
    initialPos: [-1.5, CABINET_FLOOR_Y, -18.8],
    initialRotY: 0.16,
    scale: 1.02,
    bodyRadius: 1.48,
    waistHeight: 1.62,
    crownHeight: 4.35,
    totalHeight: 5.0,
    mass: 1.0,
    hugProngAngle: 0.16,
  },
  {
    id: 'oshawott',
    nameCn: '水水獭',
    initialPos: [6.45, CABINET_FLOOR_Y, -18.5],
    initialRotY: -0.22,
    scale: 0.98,
    bodyRadius: 1.44,
    waistHeight: 1.55,
    crownHeight: 4.25,
    totalHeight: 4.4,
    mass: 0.96,
    hugProngAngle: 0.14,
  },
  // Rear elevated podium tier (z = -29.2 to -30.2)
  {
    id: 'gengar',
    nameCn: '耿鬼',
    initialPos: [-7.4, CABINET_PODIUM_Y, -29.2],
    initialRotY: 0.22,
    scale: 1.05,
    bodyRadius: 1.95,
    waistHeight: 1.95,
    crownHeight: 4.05,
    totalHeight: 4.55,
    mass: 1.25,
    hugProngAngle: 0.28,
  },
  {
    id: 'mew',
    nameCn: '梦幻',
    initialPos: [0.0, CABINET_PODIUM_Y + 1.48 + 0.36, -29.5],
    initialRotY: 0.0,
    scale: 1.0,
    bodyRadius: 1.28,
    waistHeight: 1.75,
    crownHeight: 4.32,
    totalHeight: 4.65,
    mass: 0.82,
    hugProngAngle: 0.1,
    isFloating: true,
  },
  {
    id: 'snorlax',
    nameCn: '卡比兽',
    initialPos: [7.4, CABINET_PODIUM_Y, -30.2],
    initialRotY: -0.22,
    scale: 1.02,
    bodyRadius: 2.15,
    waistHeight: 2.1,
    crownHeight: 5.05,
    totalHeight: 5.25,
    mass: 1.55,
    hugProngAngle: 0.34,
  },
];

interface ManagedPlushVisual {
  instance: PokemonPlushInstance;
  dynamicShadow: THREE.Mesh;
  baseShadowOpacity: number;
  baseShadowScale: THREE.Vector3;
}

/**
 * Phase 2 + Phase 3 — Pokémon Legends Three-Bay Arcade Cabinet with Live Rapier3D Sync.
 *
 * Visual features upgraded for Phase 3 real physics:
 * - Main glossy floor constructed with an actual rectangular cutout at the Prize Chute
 *   leading into a dark recessed drop shaft (captured plushies genuinely plunge down the hole!)
 * - Dynamic steel suspension cable that pays out cleanly from the winch drum to the Pokéball dome
 * - 3 independently articulated curved chrome claw prongs hinged at real pivots
 * - Subtle vertical laser drop guide beam during IDLE for crisp head-peek Z alignment
 * - Dynamic floor-projected contact shadows under every plushie that fade smoothly when lifted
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
  private readonly managedPlushies = new Map<string, ManagedPlushVisual>();
  private readonly sparkles: THREE.Group;

  // Phase 5A: Right Neighbor Bay upgraded to full Live Rival Arena during PvP / AI Races
  private static readonly RIVAL_X_SCALE = 22.8 / 27.0;
  private readonly rightStaticShowcaseGroup = new THREE.Group();
  private readonly rivalLiveGroup = new THREE.Group();
  private readonly rivalXBridge = new THREE.Group();
  private readonly rivalCarriage = new THREE.Group();
  private readonly rivalPendulum = new THREE.Group();
  private rivalCordMesh!: THREE.Mesh;
  private rivalCollarMesh!: THREE.Mesh;
  private readonly rivalClawHub = new THREE.Group();
  private readonly rivalProngPivots: THREE.Group[] = [];
  private rivalReticle!: THREE.Group;
  private rivalGuideLine!: THREE.Mesh;
  private readonly rivalManagedPlushies = new Map<string, ManagedPlushVisual>();

  private clawPos = { x: 0, z: -18 };
  private clawBounds = { minX: -10.2, maxX: 10.2, minZ: -31.0, maxZ: -4.25 };

  constructor() {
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
    const hemi = new THREE.HemisphereLight(0xf6faff, 0x8eaad0, 0.68);
    this.root.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfffaf0, 1.52);
    keyLight.position.set(7.5, 22, 13);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 75;
    keyLight.shadow.camera.left = -22;
    keyLight.shadow.camera.right = 22;
    keyLight.shadow.camera.top = 20;
    keyLight.shadow.camera.bottom = -20;
    keyLight.shadow.bias = -0.0006;
    keyLight.shadow.radius = 2.5;
    this.root.add(keyLight);

    const leftFill = new THREE.PointLight(0xbce2ff, 11, 48, 1.5);
    leftFill.position.set(-11, 5.5, -5);
    this.root.add(leftFill);

    const rightFill = new THREE.PointLight(0xffe7c7, 10, 48, 1.5);
    rightFill.position.set(11, 5.5, -5);
    this.root.add(rightFill);

    const legendsRim = new THREE.PointLight(0xffdf85, 11, 22, 1.6);
    legendsRim.position.set(0, -2.8, -28.2);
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
      this.root.add(strip);
    }
  }

  private buildMainCabinet(): void {
    const { mainWidth: w, height: h, depth: d } = this.dims;
    const halfW = w * 0.5;
    const halfH = h * 0.5;

    // 1) Glossy pastel tiled arcade deck with real Prize Chute drop shaft cutout
    this.buildHoistCutoutFloor(w, d, -halfH);

    // 2) Two-tier display podium at rear
    const podiumH = 2.0;
    const podiumD = 13.6;
    const podiumZ = -d + podiumD * 0.5;

    const podiumTopMat = new THREE.MeshPhysicalMaterial({
      color: 0xf0f6ff,
      roughness: 0.24,
      metalness: 0.05,
      clearcoat: 0.72,
      clearcoatRoughness: 0.18,
    });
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

    const podium = new THREE.Mesh(
      new THREE.BoxGeometry(w - 0.5, podiumH, podiumD),
      podiumTopMat
    );
    podium.position.set(0, -halfH + podiumH * 0.5, podiumZ);
    podium.receiveShadow = true;
    podium.castShadow = true;
    this.root.add(podium);

    const podiumFrontStrip = new THREE.Mesh(
      new THREE.BoxGeometry(w - 0.45, 0.65, 0.14),
      cobaltMat
    );
    podiumFrontStrip.position.set(0, -halfH + podiumH * 0.5, -d + podiumD + 0.04);
    this.root.add(podiumFrontStrip);

    const podiumGoldLip = new THREE.Mesh(
      new THREE.BoxGeometry(w - 0.4, 0.2, 0.26),
      goldMat
    );
    podiumGoldLip.position.set(0, -halfH + podiumH - 0.08, -d + podiumD + 0.06);
    this.root.add(podiumGoldLip);

    const podiumShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(w - 0.6, 1.4),
      new THREE.MeshBasicMaterial({
        color: 0x1d3b66,
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
      })
    );
    podiumShadow.rotation.x = -Math.PI * 0.5;
    podiumShadow.position.set(0, -halfH + 0.02, -d + podiumD + 0.72);
    this.root.add(podiumShadow);

    const podiumLed = new THREE.Mesh(
      new THREE.BoxGeometry(w - 0.8, 0.16, 0.14),
      new THREE.MeshBasicMaterial({ color: 0x72d6ff })
    );
    podiumLed.position.set(0, -halfH + 0.14, -d + podiumD + 0.08);
    this.root.add(podiumLed);

    // Elevated two-step royal-blue velvet + champagne-gold Legends Pedestal for Mew
    const pedGroup = new THREE.Group();
    pedGroup.position.set(0, -halfH + podiumH, -29.5);
    pedGroup.add(createContactShadowMesh(3.8, 3.8, 0.78));

    const pedLower = new THREE.Mesh(
      new THREE.CylinderGeometry(3.35, 3.65, 0.62, 36),
      cobaltMat
    );
    pedLower.position.y = 0.31;
    pedLower.receiveShadow = true;
    pedLower.castShadow = true;

    const pedMidGold = new THREE.Mesh(
      new THREE.TorusGeometry(3.36, 0.1, 12, 44),
      goldMat
    );
    pedMidGold.rotation.x = Math.PI * 0.5;
    pedMidGold.position.y = 0.62;

    const pedUpper = new THREE.Mesh(
      new THREE.CylinderGeometry(2.92, 3.12, 0.78, 36),
      cobaltMat
    );
    pedUpper.position.y = 1.01;
    pedUpper.receiveShadow = true;
    pedUpper.castShadow = true;

    const pedGoldRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.96, 0.14, 14, 44),
      goldMat
    );
    pedGoldRing.rotation.x = Math.PI * 0.5;
    pedGoldRing.position.y = 1.4;

    const pedVelvetTop = new THREE.Mesh(
      new THREE.CylinderGeometry(2.74, 2.74, 0.12, 36),
      new THREE.MeshPhysicalMaterial({
        color: 0x1b4591,
        roughness: 0.76,
        sheen: 0.95,
        sheenColor: new THREE.Color(0x7cb0ff),
      })
    );
    pedVelvetTop.position.y = 1.42;

    const pedInnerGlow = new THREE.Mesh(
      new THREE.RingGeometry(2.1, 2.45, 36),
      new THREE.MeshBasicMaterial({
        color: 0xffe48a,
        side: THREE.DoubleSide,
      })
    );
    pedInnerGlow.rotation.x = -Math.PI * 0.5;
    pedInnerGlow.position.y = 1.5;

    pedGroup.add(
      pedLower,
      pedMidGold,
      pedUpper,
      pedGoldRing,
      pedVelvetTop,
      pedInnerGlow
    );
    this.root.add(pedGroup);

    // Decorative Poké Ball, Great Ball, Ultra Ball
    this.addPokeBall(-11.4, -halfH + podiumH, -34.0, 'poke');
    this.addPokeBall(11.4, -halfH + podiumH, -34.0, 'great');
    this.addPokeBall(11.1, -halfH, -5.6, 'ultra');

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
    this.root.add(ceiling);

    const ledMat = new THREE.MeshBasicMaterial({ color: 0xfffef8 });
    for (const zOff of [-7.5, -19.5, -31.5]) {
      const housing = new THREE.Mesh(
        new THREE.BoxGeometry(w - 4.0, 0.24, 1.55),
        new THREE.MeshStandardMaterial({ color: 0xc2d5ec, roughness: 0.4 })
      );
      housing.position.set(0, halfH - 0.08, zOff);
      const diffuser = new THREE.Mesh(
        new THREE.BoxGeometry(w - 4.4, 0.14, 1.2),
        ledMat
      );
      diffuser.position.set(0, halfH - 0.16, zOff);
      this.root.add(housing, diffuser);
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
        this.root.add(track);
      }

      const midRib = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, h, 0.22),
        trimRailMat
      );
      midRib.position.set(sign * (halfW - 0.05), 0, -d * 0.52);
      this.root.add(midRib);

      const pillar = new THREE.Mesh(
        new THREE.BoxGeometry(1.25, h + 1.4, 1.35),
        bezelWhiteMat
      );
      pillar.position.set(sign * (halfW + 0.42), 0, -0.35);
      this.root.add(pillar);

      const cobaltTrim = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, h + 0.6, 1.44),
        cobaltMat
      );
      cobaltTrim.position.set(sign * (halfW - 0.06), 0, -0.35);
      this.root.add(cobaltTrim);

      const goldTrim = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, h + 0.4, 1.48),
        goldMat
      );
      goldTrim.position.set(sign * (halfW + 0.2), 0, -0.35);
      this.root.add(goldTrim);

      const rearCol = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, h, 0.95),
        bezelWhiteMat
      );
      rearCol.position.set(sign * (halfW - 0.25), 0, -d + 0.45);
      this.root.add(rearCol);

      for (const zLed of [-1.25, -d + 1.0]) {
        const ledTube = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, 0.14, h - 1.0, 10),
          ledMat
        );
        ledTube.position.set(sign * (halfW - 0.38), 0, zLed);
        this.root.add(ledTube);
      }
    }

    const topBar = new THREE.Mesh(
      new THREE.BoxGeometry(w + 2.5, 1.15, 1.38),
      cobaltMat
    );
    topBar.position.set(0, halfH + 0.18, -0.35);
    this.root.add(topBar);

    const topGoldTrim = new THREE.Mesh(
      new THREE.BoxGeometry(w + 1.8, 0.14, 1.44),
      goldMat
    );
    topGoldTrim.position.set(0, halfH - 0.34, -0.35);
    this.root.add(topGoldTrim);

    const bottomBar = new THREE.Mesh(
      new THREE.BoxGeometry(w + 2.5, 1.05, 1.38),
      bezelWhiteMat
    );
    bottomBar.position.set(0, -halfH - 0.18, -0.35);
    this.root.add(bottomBar);

    const bottomBlueTrim = new THREE.Mesh(
      new THREE.BoxGeometry(w + 1.8, 0.18, 1.44),
      cobaltMat
    );
    bottomBlueTrim.position.set(0, -halfH + 0.28, -0.35);
    this.root.add(bottomBlueTrim);

    // 5) Framed crystal acrylic Prize Chute enclosure surrounding the real drop opening
    this.buildPrizeChute(halfH, goldMat, cobaltMat, bezelWhiteMat);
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
      this.root.add(post);

      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), goldMat);
      cap.position.set(px, -halfH + chuteH + 0.12, pz);
      this.root.add(cap);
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
    this.root.add(rightBase, backBase, frontBase);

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
    this.root.add(rightLip, backLip, frontLip);

    // Mount crisp opaque PRIZE DROP sign in the upper band of the FRONT acrylic guard glass
    // (flush below the cobalt rim, 100% clear above bottom HUD bar & keeping falling plushies BEHIND the glass!)
    const badgeTex = createChuteBadgeTexture();
    const badge = new THREE.Mesh(
      new THREE.PlaneGeometry(3.45, 1.08),
      new THREE.MeshBasicMaterial({
        map: badgeTex,
        transparent: true,
        depthWrite: true,
      })
    );
    badge.position.set(chuteX, -halfH + 2.1, chuteZ + CHUTE_HALF_D + 0.13);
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
        plushIds: ['gengar', 'mew', 'rowlet'],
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
        plushIds: ['pikachu', 'eevee', 'cyndaquil'],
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

      const podiumH = 1.9;
      const podiumD = 13.0;
      const sisterPodium = new THREE.Mesh(
        new THREE.BoxGeometry(sideBayW - 0.6, podiumH, podiumD),
        wallNeutralMat
      );
      sisterPodium.position.set(0, -h * 0.5 + podiumH * 0.5, -d + podiumD * 0.5);
      sisterPodium.receiveShadow = true;
      bay.add(sisterPodium);

      const sisterLip = new THREE.Mesh(
        new THREE.BoxGeometry(sideBayW - 0.5, 0.18, 0.22),
        goldMat
      );
      sisterLip.position.set(0, -h * 0.5 + podiumH - 0.08, -d + podiumD + 0.06);
      bay.add(sisterLip);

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

      const showcaseContainer =
        cfg.sign === 1 ? this.rightStaticShowcaseGroup : bay;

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
        const mini = createPokemonPlushie(id);
        mini.scale.setScalar(0.84);
        const [px, py, pz] = placements[idx];
        mini.position.set(px, py, pz);
        mini.rotation.y = -cfg.sign * (0.3 + idx * 0.1);
        showcaseContainer.add(mini);
      });

      if (cfg.sign === 1) {
        bay.add(this.rightStaticShowcaseGroup);
        this.buildRivalLiveArena(bay, sideBayW);
        bay.add(this.rivalLiveGroup);
      }

      this.root.add(bay);
    }
  }

  /**
   * Builds a complete 9-plush + articulated 3-prong Great-Ball claw arena inside the
   * Right Neighbor Bay (x = +26.5), hidden in single-player and live-synced in Race Mode!
   */
  private buildRivalLiveArena(bay: THREE.Group, sideBayW: number): void {
    const { height: h, depth: d } = this.dims;
    const sx = PokemonThemeCabinet.RIVAL_X_SCALE;
    const floorY = -h * 0.5;
    const podiumY = floorY + 1.9;
    const railY = h * 0.5 - 1.15;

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
      transmission: 0.58,
      transparent: true,
      opacity: 0.55,
      clearcoat: 0.9,
    });

    // 1) Front-left Rival Acrylic Prize Chute & dark drop pit visual
    const chuteX = CHUTE_CENTER_X * sx;
    const chuteW = CHUTE_HALF_W * 2 * sx;
    const chuteD = CHUTE_HALF_D * 2;
    const pitOpening = new THREE.Mesh(
      new THREE.PlaneGeometry(chuteW - 0.2, chuteD - 0.2),
      new THREE.MeshBasicMaterial({ color: 0x162030 })
    );
    pitOpening.rotation.x = -Math.PI * 0.5;
    pitOpening.position.set(chuteX, floorY + 0.02, CHUTE_CENTER_Z);
    this.rivalLiveGroup.add(pitOpening);

    const chuteRightWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, CHUTE_WALL_HEIGHT, chuteD),
      acrylicMat
    );
    chuteRightWall.position.set(
      chuteX + chuteW * 0.5,
      floorY + CHUTE_WALL_HEIGHT * 0.5,
      CHUTE_CENTER_Z
    );
    const chuteBackWall = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW, CHUTE_WALL_HEIGHT, 0.16),
      acrylicMat
    );
    chuteBackWall.position.set(
      chuteX,
      floorY + CHUTE_WALL_HEIGHT * 0.5,
      CHUTE_CENTER_Z - chuteD * 0.5
    );
    const chuteFrontWall = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW, CHUTE_WALL_HEIGHT, 0.16),
      acrylicMat
    );
    chuteFrontWall.position.set(
      chuteX,
      floorY + CHUTE_WALL_HEIGHT * 0.5,
      CHUTE_CENTER_Z + chuteD * 0.5
    );
    const chuteRimTop = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW + 0.14, 0.16, 0.2),
      greatBlueMat
    );
    chuteRimTop.position.set(
      chuteX,
      floorY + CHUTE_WALL_HEIGHT,
      CHUTE_CENTER_Z + chuteD * 0.5
    );
    this.rivalLiveGroup.add(
      chuteRightWall,
      chuteBackWall,
      chuteFrontWall,
      chuteRimTop
    );

    // 2) Rival Mew Pedestal & Rowlet Riser
    const pedGroup = new THREE.Group();
    pedGroup.position.set(0, podiumY, -29.5);
    const pedLower = new THREE.Mesh(
      new THREE.CylinderGeometry(2.9 * sx, 3.1 * sx, 0.85, 24),
      greatBlueMat
    );
    pedLower.position.y = 0.425;
    const pedUpper = new THREE.Mesh(
      new THREE.CylinderGeometry(2.25 * sx, 2.4 * sx, 0.65, 24),
      goldMat
    );
    pedUpper.position.y = 1.15;
    pedGroup.add(pedLower, pedUpper);
    this.rivalLiveGroup.add(pedGroup);

    const riser = new THREE.Mesh(
      new THREE.CylinderGeometry(1.95 * sx, 2.1 * sx, 1.95, 22),
      acrylicMat
    );
    riser.position.set(-9.2 * sx, floorY + 0.975, -18.4);
    this.rivalLiveGroup.add(riser);

    // 3) Dual Z-Rails + Moving X-Bridge + Blue Great-Ball 3-Prong Claw
    for (const rSign of [-1, 1]) {
      const zRail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, d - 2.0, 12),
        chromeMat
      );
      zRail.rotation.x = Math.PI * 0.5;
      zRail.position.set(rSign * (sideBayW * 0.5 - 0.85), railY, -d * 0.5);
      this.rivalLiveGroup.add(zRail);
    }

    const bridgeSpan = sideBayW - 0.8;
    const bridgeBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.2, bridgeSpan, 14),
      chromeMat
    );
    bridgeBar.rotation.z = Math.PI * 0.5;
    this.rivalXBridge.add(bridgeBar);
    this.rivalXBridge.position.set(0, railY, -18.0);

    const carriageBox = new THREE.Mesh(
      new THREE.BoxGeometry(2.5, 0.85, 2.0),
      new THREE.MeshStandardMaterial({ color: 0xf4f8ff, roughness: 0.25 })
    );
    const carriageStripe = new THREE.Mesh(
      new THREE.BoxGeometry(2.55, 0.2, 2.05),
      greatBlueMat
    );
    carriageStripe.position.y = -0.22;
    this.rivalCarriage.add(carriageBox, carriageStripe);

    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.065, 1.0, 10),
      chromeMat
    );
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.34, 0.32, 16),
      goldMat
    );
    this.rivalCordMesh = cord;
    this.rivalCollarMesh = collar;
    this.rivalPendulum.add(cord, collar);

    // Blue Great-Ball Hub with iconic red crest accents
    const topDome = new THREE.Mesh(
      new THREE.SphereGeometry(1.16, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.48),
      greatBlueMat
    );
    const botDome = new THREE.Mesh(
      new THREE.SphereGeometry(
        1.16,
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
      new THREE.CylinderGeometry(1.18, 1.18, 0.18, 22),
      new THREE.MeshStandardMaterial({ color: 0x1a2230, roughness: 0.35 })
    );
    for (const cSign of [-1, 1]) {
      const crest = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.55, 0.72),
        crimsonAccentMat
      );
      crest.position.set(cSign * 0.62, 0.72, 0.48);
      crest.rotation.z = -cSign * 0.48;
      this.rivalClawHub.add(crest);
    }
    const btnCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.26, 0.2, 18),
      new THREE.MeshBasicMaterial({ color: 0xe6f6ff })
    );
    btnCore.rotation.x = Math.PI * 0.5;
    btnCore.position.z = 1.16;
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
      pivot.position.set(0.65, -0.72, 0);

      const prongCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.0, -0.02, 0),
        new THREE.Vector3(1.04, -0.98, 0),
        new THREE.Vector3(1.24, -1.94, 0),
        new THREE.Vector3(0.76, -3.0, 0),
        new THREE.Vector3(0.2, -3.66, 0),
      ]);
      const prongMesh = new THREE.Mesh(
        new THREE.TubeGeometry(prongCurve, 18, 0.12, 8, false),
        chromeMat
      );
      const tip = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.16, 0.32, 6, 10),
        tipMat
      );
      tip.position.set(0.15, -3.7, 0);
      tip.rotation.z = -0.82;

      pivot.add(prongMesh, tip);
      armMount.add(pivot);
      this.rivalClawHub.add(armMount);
      this.rivalProngPivots.push(pivot);
    }

    this.rivalPendulum.add(this.rivalClawHub);
    this.rivalCarriage.add(this.rivalPendulum);
    this.rivalXBridge.add(this.rivalCarriage);
    this.rivalLiveGroup.add(this.rivalXBridge);

    // Rival floor reticle & vertical alignment beam
    this.rivalGuideLine = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.038, 1.0, 8),
      new THREE.MeshBasicMaterial({
        color: 0x3b9dff,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      })
    );
    this.rivalLiveGroup.add(this.rivalGuideLine);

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
    this.rivalLiveGroup.add(this.rivalReticle);

    // 4) All 9 Pokémon plushie instances inside the Right Rival Bay!
    for (const spec of MAIN_PLUSH_SPECS) {
      const meta = POKEMON_CAST.find((m) => m.id === spec.id) ?? POKEMON_CAST[0];
      const group = createPokemonPlushie(spec.id);
      const rScale = spec.scale * 0.9;
      group.scale.setScalar(rScale);
      group.position.set(
        spec.initialPos[0] * sx,
        spec.initialPos[1],
        spec.initialPos[2]
      );
      group.rotation.y = spec.initialRotY;

      const embeddedShadow = group.getObjectByName('contact-shadow') as
        | THREE.Mesh
        | undefined;
      let dynamicShadow: THREE.Mesh;
      let baseOpacity = 0.8;
      if (embeddedShadow) {
        group.remove(embeddedShadow);
        dynamicShadow = embeddedShadow;
        dynamicShadow.scale.setScalar(rScale);
        baseOpacity = (dynamicShadow.material as THREE.MeshBasicMaterial).opacity;
      } else {
        dynamicShadow = createContactShadowMesh(
          spec.bodyRadius * 0.95,
          spec.bodyRadius * 0.95,
          0.6
        );
        baseOpacity = 0.6;
      }
      dynamicShadow.position.set(
        spec.initialPos[0] * sx,
        spec.initialPos[1] + 0.03,
        spec.initialPos[2]
      );
      this.rivalLiveGroup.add(dynamicShadow, group);

      this.rivalManagedPlushies.set(spec.id, {
        instance: {
          group,
          meta,
          baseY: spec.initialPos[1],
          isFloating: spec.isFloating,
        },
        dynamicShadow,
        baseShadowOpacity: baseOpacity,
        baseShadowScale: dynamicShadow.scale.clone(),
      });
    }

    this.rivalLiveGroup.visible = false;
    void bay;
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
      this.root.add(zRail);

      for (const zBracket of [-0.6, -d + 0.35]) {
        const bracket = new THREE.Mesh(
          new THREE.BoxGeometry(0.76, 1.35, 0.72),
          cobaltMat
        );
        bracket.position.set(sign * (w * 0.5 - 1.25), railY + 0.45, zBracket);
        this.root.add(bracket);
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
    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.085, 1.0, 10),
      chromeMat
    );
    cord.scale.y = 2.25;
    cord.position.y = -1.125;
    this.clawPendulum.add(cord);

    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.48, 0.36, 0.44, 18),
      goldMat
    );
    collar.position.y = -2.25;
    this.clawPendulum.add(collar);

    // Glossy Pokéball Claw Hub
    this.clawHub.position.y = -3.35;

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

    // Glowing floor target reticle directly beneath claw
    const reticle = new THREE.Group();
    const clawFloorShadow = createContactShadowMesh(1.4, 1.4, 0.38);
    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.88, 1.18, 36),
      new THREE.MeshBasicMaterial({
        color: 0x2c78eb,
        transparent: true,
        opacity: 0.68,
        side: THREE.DoubleSide,
      })
    );
    outerRing.rotation.x = -Math.PI * 0.5;
    outerRing.position.y = 0.04;

    const innerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.4, 24),
      new THREE.MeshBasicMaterial({
        color: 0xf4be3c,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
      })
    );
    innerRing.rotation.x = -Math.PI * 0.5;
    innerRing.position.y = 0.05;

    reticle.add(clawFloorShadow, outerRing, innerRing);
    this.laserRings.push(outerRing, innerRing);
    reticle.position.set(this.clawPos.x, -h * 0.5 + 0.03, this.clawPos.z);
    this.root.add(reticle);

    return { cord, collar, guideLine, reticle };
  }

  private buildPokemonPlushies(): THREE.Group {
    const floorY = -this.dims.height * 0.5;
    const podiumY = floorY + 2.0;
    const pedestalTopY = podiumY + 1.48;

    // Rowlet's crystal circular acrylic display riser
    const rowletRiserH = 1.95;
    const riserGroup = new THREE.Group();
    riserGroup.position.set(-9.2, floorY, -18.4);
    riserGroup.add(createContactShadowMesh(2.35, 2.35, 0.65));
    const riserCyl = new THREE.Mesh(
      new THREE.CylinderGeometry(2.05, 2.25, rowletRiserH, 28),
      new THREE.MeshPhysicalMaterial({
        color: 0xeaf4ff,
        roughness: 0.16,
        clearcoat: 0.9,
        transparent: true,
        opacity: 0.85,
      })
    );
    riserCyl.position.y = rowletRiserH * 0.5;
    riserCyl.castShadow = true;
    riserCyl.receiveShadow = true;
    const riserRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.06, 0.08, 10, 32),
      new THREE.MeshStandardMaterial({
        color: 0xecc155,
        roughness: 0.24,
        metalness: 0.8,
      })
    );
    riserRing.rotation.x = Math.PI * 0.5;
    riserRing.position.y = rowletRiserH;
    riserGroup.add(riserCyl, riserRing);
    this.root.add(riserGroup);

    for (const spec of MAIN_PLUSH_SPECS) {
      const meta = POKEMON_CAST.find((m) => m.id === spec.id) ?? POKEMON_CAST[0];
      const group = createPokemonPlushie(spec.id);
      group.name = `plush-${spec.id}`;
      group.scale.setScalar(spec.scale);
      group.position.set(
        spec.initialPos[0],
        spec.initialPos[1],
        spec.initialPos[2]
      );
      group.rotation.y = spec.initialRotY;

      // Detach static base shadow into a dynamic floor-projected shadow disc so lifted plushies never carry floating dark discs!
      const embeddedShadow = group.getObjectByName('contact-shadow') as
        | THREE.Mesh
        | undefined;
      let dynamicShadow: THREE.Mesh;
      let baseOpacity = 0.85;
      if (embeddedShadow) {
        group.remove(embeddedShadow);
        dynamicShadow = embeddedShadow;
        dynamicShadow.scale.setScalar(spec.scale);
        const mat = dynamicShadow.material as THREE.MeshBasicMaterial;
        baseOpacity = mat.opacity;
      } else {
        dynamicShadow = createContactShadowMesh(
          spec.bodyRadius * 1.1,
          spec.bodyRadius * 1.1,
          0.65
        );
        baseOpacity = 0.65;
      }
      dynamicShadow.position.set(
        spec.initialPos[0],
        spec.initialPos[1] + 0.03,
        spec.initialPos[2]
      );
      this.root.add(dynamicShadow);
      this.root.add(group);

      this.managedPlushies.set(spec.id, {
        instance: {
          group,
          meta,
          baseY: spec.initialPos[1],
          isFloating: spec.isFloating,
        },
        dynamicShadow,
        baseShadowOpacity: baseOpacity,
        baseShadowScale: dynamicShadow.scale.clone(),
      });
    }

    // Golden rear halo sparkles behind Mew's pedestal
    const sparkleGroup = new THREE.Group();
    sparkleGroup.position.set(0, pedestalTopY + 2.5, -30.8);
    const starMat = new THREE.MeshBasicMaterial({ color: 0xffe066 });
    const haloPositions: Array<[number, number, number, number]> = [
      [-2.85, 0.8, -0.3, 0.22],
      [-2.2, 2.35, -0.4, 0.17],
      [-0.9, 3.05, -0.5, 0.2],
      [1.05, 3.1, -0.5, 0.18],
      [2.6, 2.15, -0.4, 0.22],
      [3.0, 0.55, -0.3, 0.17],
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
   * alignment guide, all 9 plushies & dynamic floor shadows) from live Rapier3D physics.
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
    const cableLen = 2.25 + snap.cableDrop;
    this.cordMesh.scale.y = cableLen;
    this.cordMesh.position.y = -cableLen * 0.5;
    this.collarMesh.position.y = -cableLen;
    this.clawHub.position.y = -3.35 - snap.cableDrop;

    // 3) Articulated 3 curved prongs rotating independently on their hinge pivots
    for (let i = 0; i < this.prongPivots.length; i++) {
      this.prongPivots[i].rotation.z = snap.prongAngles[i] ?? snap.prongAngle;
    }

    // 4) Floor target reticle & subtle vertical drop laser guide during IDLE
    const surfY = snap.surfaceYBelowClaw;
    this.targetReticle.position.set(snap.clawX, surfY + 0.03, snap.clawZ);
    const pulse = 1 + Math.sin(elapsedSec * 3.8) * 0.06;
    this.targetReticle.scale.set(pulse, 1, pulse);
    this.targetReticle.visible = snap.phase === 'IDLE' || snap.phase === 'LOWERING';
    for (const ring of this.laserRings) {
      ring.visible = this.laserGuideEnabled;
    }

    const showGuide = snap.phase === 'IDLE' && this.laserGuideEnabled;
    this.dropGuideLine.visible = showGuide;
    if (showGuide) {
      const topY = snap.lowestTipY;
      const botY = surfY + 0.08;
      const len = Math.max(0.2, topY - botY);
      this.dropGuideLine.scale.y = len;
      this.dropGuideLine.position.set(snap.clawX, (topY + botY) * 0.5, snap.clawZ);
    }

    // 5) Sync all 9 dynamic Rapier3D Pokémon plushies + floor-projected shadows!
    for (const ps of snap.plushStates) {
      const managed = this.managedPlushies.get(ps.id);
      if (!managed) continue;

      const { instance, dynamicShadow, baseShadowOpacity, baseShadowScale } =
        managed;
      // Hide cleanly once completely below the chute drop shaft floor rim
      const disappearedInShaft = ps.captured && ps.pos.y < CABINET_FLOOR_Y - 5.2;
      instance.group.visible = !disappearedInShaft;

      instance.group.position.set(ps.pos.x, ps.pos.y, ps.pos.z);
      instance.group.quaternion.set(ps.quat.x, ps.quat.y, ps.quat.z, ps.quat.w);

      // Keep grounded shadow pinned to deck/podium directly under plush, smoothly fading as it rises!
      const inChuteHole = ps.surfaceY < CABINET_FLOOR_Y - 1.0;
      dynamicShadow.visible = !ps.captured && !inChuteHole;
      if (dynamicShadow.visible) {
        dynamicShadow.position.set(ps.pos.x, ps.surfaceY + 0.03, ps.pos.z);
        const fade = Math.max(0.14, 1 - ps.liftHeight / 10.5);
        const shrink = Math.max(0.55, 1 - ps.liftHeight / 24.0);
        dynamicShadow.scale
          .copy(baseShadowScale)
          .multiplyScalar(shrink);
        (dynamicShadow.material as THREE.MeshBasicMaterial).opacity =
          baseShadowOpacity * fade;
      }
    }

    // 6) Twinkle golden rear halo sparkles behind Mew
    this.sparkles.children.forEach((star, idx) => {
      const s = 0.85 + Math.sin(elapsedSec * 3.0 + idx * 1.1) * 0.22;
      star.scale.set(0.68 * s, 1.4 * s, 0.68 * s);
      star.rotation.y = elapsedSec * 1.4 + idx;
    });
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

    const sx = PokemonThemeCabinet.RIVAL_X_SCALE;
    const rx = snap.clawX * sx;

    this.rivalXBridge.position.z = snap.clawZ;
    this.rivalCarriage.position.x = rx;
    this.rivalPendulum.rotation.x = snap.swayX;
    this.rivalPendulum.rotation.z = snap.swayZ;

    const cableLen = 2.15 + snap.cableDrop * 0.94;
    this.rivalCordMesh.scale.y = cableLen;
    this.rivalCordMesh.position.y = -cableLen * 0.5;
    this.rivalCollarMesh.position.y = -cableLen;
    this.rivalClawHub.position.y = -3.15 - snap.cableDrop * 0.94;

    for (let i = 0; i < this.rivalProngPivots.length; i++) {
      this.rivalProngPivots[i].rotation.z = snap.prongAngles[i] ?? snap.prongAngle;
    }

    const surfY = snap.surfaceYBelowClaw;
    const rPulse = 1 + Math.sin(elapsedSec * 3.8) * 0.06;
    this.rivalReticle.position.set(rx, surfY + 0.03, snap.clawZ);
    this.rivalReticle.scale.set(rPulse, 1, rPulse);
    this.rivalReticle.visible = snap.phase === 'IDLE' || snap.phase === 'LOWERING';

    const showRivalGuide = snap.phase === 'IDLE';
    this.rivalGuideLine.visible = showRivalGuide;
    if (showRivalGuide) {
      const topY = snap.lowestTipY;
      const botY = surfY + 0.08;
      const len = Math.max(0.2, topY - botY);
      this.rivalGuideLine.scale.y = len;
      this.rivalGuideLine.position.set(rx, (topY + botY) * 0.5, snap.clawZ);
    }

    for (const ps of snap.plushStates) {
      const managed = this.rivalManagedPlushies.get(ps.id);
      if (!managed) continue;
      const { instance, dynamicShadow, baseShadowOpacity, baseShadowScale } =
        managed;

      const disappeared = ps.captured && ps.pos.y < CABINET_FLOOR_Y - 4.5;
      instance.group.visible = !disappeared;
      instance.group.position.set(ps.pos.x * sx, ps.pos.y, ps.pos.z);
      instance.group.quaternion.set(ps.quat.x, ps.quat.y, ps.quat.z, ps.quat.w);

      const inHole = ps.surfaceY < CABINET_FLOOR_Y - 1.0;
      dynamicShadow.visible = !ps.captured && !inHole;
      if (dynamicShadow.visible) {
        dynamicShadow.position.set(ps.pos.x * sx, ps.surfaceY + 0.03, ps.pos.z);
        const fade = Math.max(0.14, 1 - ps.liftHeight / 10.5);
        const shrink = Math.max(0.55, 1 - ps.liftHeight / 24.0);
        dynamicShadow.scale.copy(baseShadowScale).multiplyScalar(shrink);
        (dynamicShadow.material as THREE.MeshBasicMaterial).opacity =
          baseShadowOpacity * fade;
      }
    }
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
