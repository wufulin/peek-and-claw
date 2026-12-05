import * as THREE from 'three';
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
 * Phase 2 — Pokémon Legends Three-Bay Arcade Cabinet (Dream Loop Round 2 Polished).
 *
 * - Rich balanced arcade lighting + grounded contact shadows (zero floating plushies)
 * - Contrast-enhanced celestial sky mural so pale plushies (Mew/Oshawott/Rowlet) pop sharply
 * - Sculpted curved chrome 3-prong Pokéball claw + gleaming gantry rails (no stray brackets)
 * - Framed low-profile crystal acrylic prize chute with zero occlusion of Rowlet/Cyndaquil
 * - Full-featured left (Master Ball / Twilight) & right (Great Ball / Golden Plains) sister bays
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
  private readonly targetReticle: THREE.Group;
  private readonly plushies: PokemonPlushInstance[] = [];
  private readonly sparkles: THREE.Group;

  private clawPos = { x: 0, z: -18 };
  private clawBounds = { minX: -9.5, maxX: 9.5, minZ: -31, maxZ: -6.5 };
  private swayAngle = { x: 0, z: 0 };
  private swayVel = { x: 0, z: 0 };

  constructor() {
    this.buildLighting();
    this.buildMainCabinet();
    this.buildAdjacentCabinets();
    this.buildOptionalDepthGrid();
    this.targetReticle = this.buildPokeballGantryAndClaw();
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
    // Balanced cool-sky / slate-blue bounce hemisphere light for crisp 3D shading volume
    const hemi = new THREE.HemisphereLight(0xf6faff, 0x8eaad0, 0.68);
    this.root.add(hemi);

    // Primary overhead studio key light casting clear, grounded plush shadows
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

    // Gentle cool-left & warm-right arcade bounce fill (lifts shadows without washing out contrast)
    const leftFill = new THREE.PointLight(0xbce2ff, 11, 48, 1.5);
    leftFill.position.set(-11, 5.5, -5);
    this.root.add(leftFill);

    const rightFill = new THREE.PointLight(0xffe7c7, 10, 48, 1.5);
    rightFill.position.set(11, 5.5, -5);
    this.root.add(rightFill);

    // Warm golden rim spotlight behind Mew's Legends pedestal
    const legendsRim = new THREE.PointLight(0xffdf85, 11, 22, 1.6);
    legendsRim.position.set(0, -2.8, -28.2);
    this.root.add(legendsRim);
  }

  private buildMainCabinet(): void {
    const { mainWidth: w, height: h, depth: d } = this.dims;
    const halfW = w * 0.5;
    const halfH = h * 0.5;

    // 1) Glossy pastel tiled arcade deck floor with gleaming clearcoat & readable Pokéball emblem
    const floorTex = createArcadeFloorTexture();
    const floorMat = new THREE.MeshPhysicalMaterial({
      map: floorTex,
      roughness: 0.16,
      metalness: 0.05,
      clearcoat: 0.96,
      clearcoatRoughness: 0.1,
    });
    const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.8, d), floorMat);
    floor.position.set(0, -halfH - 0.4, -d * 0.5);
    floor.receiveShadow = true;
    this.root.add(floor);

    // 2) Two-tier display podium at rear with royal cobalt skirting, gold molding & ice-blue LED underglow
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

    // Front riser cobalt fascia strip so the step depth reads unmistakably!
    const podiumFrontStrip = new THREE.Mesh(
      new THREE.BoxGeometry(w - 0.45, 0.65, 0.14),
      cobaltMat
    );
    podiumFrontStrip.position.set(0, -halfH + podiumH * 0.5, -d + podiumD + 0.04);
    this.root.add(podiumFrontStrip);

    // Champagne-gold front bevel lip
    const podiumGoldLip = new THREE.Mesh(
      new THREE.BoxGeometry(w - 0.4, 0.2, 0.26),
      goldMat
    );
    podiumGoldLip.position.set(0, -halfH + podiumH - 0.08, -d + podiumD + 0.06);
    this.root.add(podiumGoldLip);

    // Subtle soft contact shadow on the main floor along the podium base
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

    // Glowing ice-blue LED accent strip along podium base
    const podiumLed = new THREE.Mesh(
      new THREE.BoxGeometry(w - 0.8, 0.16, 0.14),
      new THREE.MeshBasicMaterial({ color: 0x72d6ff })
    );
    podiumLed.position.set(0, -halfH + 0.14, -d + podiumD + 0.08);
    this.root.add(podiumLed);

    // Elevated two-step royal-blue velvet + champagne-gold Legends Pedestal for Mew
    // (clearly visible above Eevee & Pikachu's ears from dead-center view!)
    const pedGroup = new THREE.Group();
    pedGroup.position.set(0, -halfH + podiumH, -29.5);

    const pedShadow = createContactShadowMesh(3.8, 3.8, 0.78);
    pedGroup.add(pedShadow);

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

    // Authentic decorative Poké Ball, Great Ball, and correctly colored Ultra Ball!
    this.addPokeBall(-11.4, -halfH + podiumH, -34.0, 'poke');
    this.addPokeBall(11.4, -halfH + podiumH, -34.0, 'great');
    this.addPokeBall(11.1, -halfH, -5.6, 'ultra');

    // 3) Backlit celestial Pokémon Legends backboard mural with richer sky blue behind pink Mew!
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

    // Ceiling with recessed LED softbox light strips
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

    // 4) Clear tinted acrylic side partition walls with visible chrome/white frame dividers & glowing LED tubes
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

      // Floor & ceiling aluminum glass channel tracks (strong converging depth perspective lines!)
      for (const yTrack of [-halfH + 0.16, halfH - 0.16]) {
        const track = new THREE.Mesh(
          new THREE.BoxGeometry(0.32, 0.3, d),
          trimRailMat
        );
        track.position.set(sign * (halfW - 0.12), yTrack, -d * 0.5);
        this.root.add(track);
      }

      // Mid-depth slim glass mullion rib for extra depth rhythm
      const midRib = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, h, 0.22),
        trimRailMat
      );
      midRib.position.set(sign * (halfW - 0.05), 0, -d * 0.52);
      this.root.add(midRib);

      // Front main arcade pillar pinned at z = 0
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

      // Rear structural column
      const rearCol = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, h, 0.95),
        bezelWhiteMat
      );
      rearCol.position.set(sign * (halfW - 0.25), 0, -d + 0.45);
      this.root.add(rearCol);

      // Warm-white inner LED diffuser tubes along front & rear inner corners
      for (const zLed of [-1.25, -d + 1.0]) {
        const ledTube = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, 0.14, h - 1.0, 10),
          ledMat
        );
        ledTube.position.set(sign * (halfW - 0.38), 0, zLed);
        this.root.add(ledTube);
      }
    }

    // Top & bottom front cabinet bezel pinned at z = 0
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

    // 5) Sleek low-profile framed crystal acrylic prize chute (zero floating bar / zero Rowlet clipping!)
    this.buildPrizeChute(halfW, halfH, goldMat, cobaltMat, bezelWhiteMat);
  }

  /**
   * Builds authentic glossy Poké Ball, Great Ball, or Ultra Ball with accurate Pokémon canon colors!
   */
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

    // Great Ball iconic twin red side crests on top dome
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

    // Ultra Ball iconic bold yellow "H" arch stripes on glossy jet-black top dome!
    if (kind === 'ultra') {
      const ultraYellowMat = new THREE.MeshPhysicalMaterial({
        color: 0xffd028,
        roughness: 0.18,
        clearcoat: 0.9,
      });
      // Left & right yellow arch stripes hugging top black dome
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
      // Crossbar joining the two yellow arches across the crown (completes the iconic "H"!)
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
    halfW: number,
    halfH: number,
    goldMat: THREE.Material,
    cobaltMat: THREE.Material,
    whiteMat: THREE.Material
  ): void {
    const chuteW = 6.0;
    const chuteH = 2.65; // Sleek low-profile UFO Catcher acrylic enclosure (cleanly below Rowlet & riser!)
    const chuteD = 6.6;
    const chuteX = -halfW + chuteW * 0.5 + 0.45;
    const chuteZ = -chuteD * 0.5 - 0.95;

    const acrylicMat = new THREE.MeshPhysicalMaterial({
      color: 0xbfe3ff,
      roughness: 0.08,
      metalness: 0.05,
      transparent: true,
      opacity: 0.38,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });

    const rightWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, chuteH, chuteD),
      acrylicMat
    );
    rightWall.position.set(chuteX + chuteW * 0.5, -halfH + chuteH * 0.5, chuteZ);
    this.root.add(rightWall);

    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW, chuteH, 0.22),
      acrylicMat
    );
    backWall.position.set(chuteX, -halfH + chuteH * 0.5, chuteZ - chuteD * 0.5);
    this.root.add(backWall);

    const postPositions: Array<[number, number]> = [
      [chuteX + chuteW * 0.5, chuteZ + chuteD * 0.5],
      [chuteX + chuteW * 0.5, chuteZ - chuteD * 0.5],
      [chuteX - chuteW * 0.5, chuteZ - chuteD * 0.5],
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
    rightBase.position.set(chuteX + chuteW * 0.5, -halfH + 0.13, chuteZ);
    const backBase = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW + 0.2, 0.26, 0.32),
      whiteMat
    );
    backBase.position.set(chuteX, -halfH + 0.13, chuteZ - chuteD * 0.5);
    this.root.add(rightBase, backBase);

    const rightLip = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.18, chuteD),
      cobaltMat
    );
    rightLip.position.set(chuteX + chuteW * 0.5, -halfH + chuteH + 0.05, chuteZ);
    const backLip = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW, 0.18, 0.22),
      cobaltMat
    );
    backLip.position.set(chuteX, -halfH + chuteH + 0.05, chuteZ - chuteD * 0.5);
    this.root.add(rightLip, backLip);

    const pit = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW - 0.45, 0.16, chuteD - 0.45),
      new THREE.MeshStandardMaterial({ color: 0x132036, roughness: 0.9 })
    );
    pit.position.set(chuteX, -halfH + 0.05, chuteZ);
    this.root.add(pit);

    const pitRim = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW - 0.28, 0.08, chuteD - 0.28),
      new THREE.MeshBasicMaterial({ color: 0x4db5ff })
    );
    pitRim.position.set(chuteX, -halfH + 0.01, chuteZ);
    this.root.add(pitRim);

    // Mount crisp PRIZE DROP badge cleanly on the inner back acrylic wall of the chute
    // so it stays 100% readable & unclipped above the bottom HUD bar across all peek angles!
    const badgeTex = createChuteBadgeTexture();
    const badge = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 1.52),
      new THREE.MeshBasicMaterial({
        map: badgeTex,
        transparent: true,
      })
    );
    badge.position.set(chuteX, -halfH + 1.55, chuteZ - chuteD * 0.5 + 0.15);
    this.root.add(badge);
  }

  /**
   * Cohesive, richly detailed left (Mystic Twilight / Master Ball) & right (Golden Plains / Great Ball)
   * sister arcade bays with real floors, display podiums, chrome rails, articulated claws & grounded plushies!
   */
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
        bottomLift: ['rgba(94, 70, 186, 0.22)', 'rgba(156, 124, 224, 0.38)'] as [string, string],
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
        bottomLift: ['rgba(228, 134, 72, 0.2)', 'rgba(140, 206, 168, 0.34)'] as [string, string],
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

      // Matching rear display podium inside sister bay so plushies sit on tiered stage!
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

      // Contrast-balanced sister backlit mural (slightly dimmer than hero main bay)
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

      // Overhead LED bar + chrome gantry rail + articulated Pokéball-style sister claw!
      const sisterLed = new THREE.Mesh(
        new THREE.BoxGeometry(sideBayW - 4, 0.12, 1.1),
        new THREE.MeshBasicMaterial({ color: 0xfbfdff })
      );
      sisterLed.position.set(0, h * 0.5 - 0.08, -14);
      bay.add(sisterLed);

      // Full-span chrome gantry rail anchored cleanly into BOTH inner & outer bay walls (zero floating ends!)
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
      bay.add(sisterRail);

      for (const endSign of [-1, 1]) {
        const endMount = new THREE.Mesh(
          new THREE.BoxGeometry(0.55, 1.1, 0.8),
          frameMat
        );
        endMount.position.set(endSign * (sideBayW * 0.5 - 0.15), h * 0.5 - 0.95, -15.0);
        bay.add(endMount);
      }

      const sisterClaw = this.createArticulatedMiniClaw(cfg.clawTopHex, cfg.frameHex);
      sisterClaw.position.set(-cfg.sign * 5.2, h * 0.5 - 1.3, -15.0);
      bay.add(sisterClaw);

      // Diagonally staggered sister plushies so front & mid rows NEVER stack head-on-head!
      const placements: Array<[number, number, number]> = [
        [-cfg.sign * 5.2, -h * 0.5, -11.2],
        [-cfg.sign * 2.1, -h * 0.5, -20.4],
        [-cfg.sign * 8.6, -h * 0.5 + podiumH, -29.2],
      ];
      cfg.plushIds.forEach((id, idx) => {
        const mini = createPokemonPlushie(id);
        mini.scale.setScalar(0.84);
        const [px, py, pz] = placements[idx];
        mini.position.set(px, py, pz);
        mini.rotation.y = -cfg.sign * (0.3 + idx * 0.1);
        bay.add(mini);
      });

      this.root.add(bay);
    }
  }

  /**
   * Sister bay articulated curved 3-prong Pokéball claw (eliminates simple sphere+sticks look).
   */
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

  private buildPokeballGantryAndClaw(): THREE.Group {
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

    // Twin gleaming chrome Z-rails anchored flush from front header beam to rear wall (zero floating cut-offs!)
    for (const sign of [-1, 1]) {
      const zRail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.26, 0.26, d, 18),
        chromeMat
      );
      zRail.rotation.x = Math.PI * 0.5;
      zRail.position.set(sign * (w * 0.5 - 1.25), railY, -d * 0.5);
      this.root.add(zRail);

      // Solid rear & front wall/ceiling mounting brackets seated flush against surfaces
      for (const zBracket of [-0.6, -d + 0.35]) {
        const bracket = new THREE.Mesh(
          new THREE.BoxGeometry(0.76, 1.35, 0.72),
          cobaltMat
        );
        bracket.position.set(sign * (w * 0.5 - 1.25), railY + 0.45, zBracket);
        this.root.add(bracket);
      }
    }

    // Gleaming chrome X-bridge with cobalt slider trucks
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

    // Sculpted white-and-cobalt carriage housing with visible top pulley wheel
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

    // Pendulum pivot under carriage
    this.clawPendulum.position.set(0, -0.65, 0);

    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.085, 2.25, 10),
      chromeMat
    );
    cord.position.y = -1.12;
    this.clawPendulum.add(cord);

    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.48, 0.36, 0.44, 18),
      goldMat
    );
    collar.position.y = -2.25;
    this.clawPendulum.add(collar);

    // Glossy Pokéball Claw Dome
    const hub = new THREE.Group();
    hub.position.y = -3.35;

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

    hub.add(topDome, botDome, equator, btnRing, btnCore);

    // 3 sculpted CURVED Japanese UFO Catcher chrome prongs + blue silicone grip tips!
    const gripTipMat = new THREE.MeshPhysicalMaterial({
      color: 0x266bd9,
      roughness: 0.45,
      clearcoat: 0.4,
    });
    for (let i = 0; i < 3; i++) {
      const angle = (i * Math.PI * 2) / 3 + Math.PI / 6;
      const arm = new THREE.Group();
      arm.rotation.y = angle;

      const hinge = new THREE.Mesh(
        new THREE.CylinderGeometry(0.23, 0.23, 0.34, 14),
        goldMat
      );
      hinge.rotation.x = Math.PI * 0.5;
      hinge.position.set(0.7, -0.76, 0);

      // Smooth outward-bowing then inward-hooking Japanese UFO Catcher arc
      const prongCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.7, -0.78, 0),
        new THREE.Vector3(1.58, -1.65, 0),
        new THREE.Vector3(1.74, -2.55, 0),
        new THREE.Vector3(1.24, -3.55, 0),
        new THREE.Vector3(0.76, -4.15, 0),
      ]);
      const prongMesh = new THREE.Mesh(
        new THREE.TubeGeometry(prongCurve, 22, 0.135, 10, false),
        chromeMat
      );
      prongMesh.castShadow = true;

      // Subtle elbow pivot collar ring
      const elbowCollar = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 12, 10),
        cobaltMat
      );
      elbowCollar.position.set(1.72, -2.42, 0);

      // Curved silicone grip shoe at claw tip
      const tip = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.18, 0.36, 8, 12),
        gripTipMat
      );
      tip.position.set(0.7, -4.18, 0);
      tip.rotation.z = -0.82;

      arm.add(hinge, prongMesh, elbowCollar, tip);
      hub.add(arm);
    }

    this.clawPendulum.add(hub);
    this.gantryCarriage.add(this.clawPendulum);
    this.gantryCarriage.position.set(this.clawPos.x, 0, 0);
    this.xBridge.add(this.gantryCarriage);

    // Subtle glowing positioning reticle + soft drop shadow projected onto floor directly below claw
    const reticle = new THREE.Group();
    const clawFloorShadow = createContactShadowMesh(1.4, 1.4, 0.38);
    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.88, 1.18, 36),
      new THREE.MeshBasicMaterial({
        color: 0x2c78eb,
        transparent: true,
        opacity: 0.65,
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
        opacity: 0.85,
        side: THREE.DoubleSide,
      })
    );
    innerRing.rotation.x = -Math.PI * 0.5;
    innerRing.position.y = 0.05;

    reticle.add(clawFloorShadow, outerRing, innerRing);
    reticle.position.set(this.clawPos.x, -h * 0.5 + 0.03, this.clawPos.z);
    this.root.add(reticle);
    return reticle;
  }

  /**
   * Arranges all 9 sculpted Pokémon Legends plushies across 3 crisp Z-depth tiers.
   * Rowlet sits on a sleek pastel acrylic mini-riser behind/clear of the lowered prize chute,
   * eliminating all chute-bar occlusion from every peek angle!
   */
  private buildPokemonPlushies(): THREE.Group {
    const floorY = -this.dims.height * 0.5;
    const podiumY = floorY + 2.0;
    const pedestalTopY = podiumY + 1.48;

    // Sleek circular acrylic display riser for Rowlet (lifted cleanly clear of the low 2.65cm chute rim!)
    const rowletRiserH = 1.95;
    const rowletPos: [number, number, number] = [-9.2, floorY + rowletRiserH, -18.4];
    const riserGroup = new THREE.Group();
    riserGroup.position.set(rowletPos[0], floorY, rowletPos[2]);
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

    const placements: Array<{
      id: string;
      pos: [number, number, number];
      scale: number;
      rotY: number;
      isFloating?: boolean;
    }> = [
      // Front tier (z = -9.2 to -11.5) — strong foreground parallax heroes
      { id: 'pikachu', pos: [1.85, floorY, -9.2], scale: 1.06, rotY: -0.18 },
      { id: 'piplup', pos: [9.1, floorY, -10.8], scale: 0.96, rotY: -0.34 },
      { id: 'cyndaquil', pos: [-3.5, floorY, -11.5], scale: 0.96, rotY: 0.46 },

      // Mid tier (z = -18.4 to -18.8) — Oshawott shifted slightly right so Pikachu's tail never blocks its shell!
      { id: 'rowlet', pos: rowletPos, scale: 0.96, rotY: 0.28 },
      { id: 'eevee', pos: [-1.5, floorY, -18.8], scale: 1.02, rotY: 0.16 },
      { id: 'oshawott', pos: [6.45, floorY, -18.5], scale: 0.98, rotY: -0.22 },

      // Rear elevated podium tier (z = -29.2 to -30.2)
      { id: 'gengar', pos: [-7.4, podiumY, -29.2], scale: 1.05, rotY: 0.22 },
      {
        id: 'mew',
        pos: [0.0, pedestalTopY + 0.36, -29.5],
        scale: 1.0,
        rotY: 0.0,
        isFloating: true,
      },
      { id: 'snorlax', pos: [7.4, podiumY, -30.2], scale: 1.02, rotY: -0.22 },
    ];

    for (const p of placements) {
      const meta = POKEMON_CAST.find((m) => m.id === p.id) ?? POKEMON_CAST[0];
      const group = createPokemonPlushie(p.id);
      group.name = `plush-${p.id}`;
      group.scale.setScalar(p.scale);
      group.position.set(p.pos[0], p.pos[1], p.pos[2]);
      group.rotation.y = p.rotY;
      this.root.add(group);
      this.plushies.push({
        group,
        meta,
        baseY: p.pos[1],
        isFloating: p.isFloating,
      });
    }

    // Golden 4-point Legends sparkles arranged cleanly along a REAR-HALO arc behind & flanking Mew
    // (never crosses in front of Mew's face from any left/right/up peek angle!)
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

  setGridVisible(visible: boolean): void {
    this.gridGroup.visible = visible;
  }

  updateGantry(inputX: number, inputZ: number, dtSec: number): void {
    const speed = 13.5;
    const prevX = this.clawPos.x;
    const prevZ = this.clawPos.z;

    this.clawPos.x = Math.min(
      this.clawBounds.maxX,
      Math.max(this.clawBounds.minX, this.clawPos.x + inputX * speed * dtSec)
    );
    this.clawPos.z = Math.min(
      this.clawBounds.maxZ,
      Math.max(this.clawBounds.minZ, this.clawPos.z + inputZ * speed * dtSec)
    );

    const movedX = (this.clawPos.x - prevX) / Math.max(dtSec, 1 / 120);
    const movedZ = (this.clawPos.z - prevZ) / Math.max(dtSec, 1 / 120);

    this.swayVel.z += movedX * 0.055 * dtSec;
    this.swayVel.x -= movedZ * 0.055 * dtSec;

    this.xBridge.position.z = this.clawPos.z;
    this.gantryCarriage.position.x = this.clawPos.x;

    const onPodium = this.clawPos.z < -this.dims.depth + 13.8;
    this.targetReticle.position.set(
      this.clawPos.x,
      -this.dims.height * 0.5 + (onPodium ? 2.03 : 0.03),
      this.clawPos.z
    );
  }

  updateAnimation(dtSec: number, elapsedSec: number): void {
    const k = 18.0;
    const damp = 4.2;
    this.swayVel.x += (-k * this.swayAngle.x - damp * this.swayVel.x) * dtSec;
    this.swayVel.z += (-k * this.swayAngle.z - damp * this.swayVel.z) * dtSec;
    this.swayAngle.x = Math.max(
      -0.25,
      Math.min(0.25, this.swayAngle.x + this.swayVel.x * dtSec)
    );
    this.swayAngle.z = Math.max(
      -0.25,
      Math.min(0.25, this.swayAngle.z + this.swayVel.z * dtSec)
    );
    this.clawPendulum.rotation.x = this.swayAngle.x;
    this.clawPendulum.rotation.z = this.swayAngle.z;

    for (const p of this.plushies) {
      if (p.isFloating) {
        p.group.position.y = p.baseY + Math.sin(elapsedSec * 2.1) * 0.22;
        p.group.rotation.y = Math.sin(elapsedSec * 0.9) * 0.1;
      }
    }
    // Gentle vertical twinkle on rear halo sparkles (stays strictly behind Mew!)
    this.sparkles.children.forEach((star, idx) => {
      const s = 0.85 + Math.sin(elapsedSec * 3.0 + idx * 1.1) * 0.22;
      star.scale.set(0.68 * s, 1.4 * s, 0.68 * s);
      star.rotation.y = elapsedSec * 1.4 + idx;
    });

    const pulse = 1 + Math.sin(elapsedSec * 3.8) * 0.06;
    this.targetReticle.scale.set(pulse, 1, pulse);
  }
}
