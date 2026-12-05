import * as THREE from 'three';

export interface WhiteboxCabinetDimensions {
  mainWidth: number;
  height: number;
  depth: number;
}

/**
 * Phase 1 Three-Bay Whitebox Claw Machine Scene.
 *
 * Designed specifically to maximize depth cues and make off-axis glasses-free 3D
 * unmistakable right away:
 * - Front glass bezel strictly aligned to z = 0 (anchor plane)
 * - Main interior spans z in [-38, 0] cm with architectural depth grids
 * - Adjacent left & right bays extend to ±72 cm so extreme head leans never clip to void
 * - Movable Pokéball-themed whitebox gantry & 3-prong claw (WASD / Arrows preview)
 * - 7 layered Pokémon Legends placeholder plushies across front/mid/back Z rows
 */
export class WhiteboxCabinet {
  public readonly root = new THREE.Group();
  public readonly dims: WhiteboxCabinetDimensions = {
    mainWidth: 27,
    height: 22,
    depth: 38,
  };

  /** Reference 3D anchor inside mid-cabinet used to measure real screen-space jitter */
  public readonly jitterAnchor = new THREE.Vector3(0, -4.5, -18);

  private readonly gridGroup = new THREE.Group();
  private readonly gantryCarriage = new THREE.Group();
  private readonly xBridge = new THREE.Group();
  private readonly laserDot: THREE.Mesh;
  private readonly plushies: THREE.Group[] = [];

  private clawPos = { x: 0, z: -18 };
  private clawBounds = { minX: -9.5, maxX: 9.5, minZ: -31, maxZ: -6.5 };

  constructor() {
    this.buildLighting();
    this.buildMainCabinet();
    this.buildAdjacentCabinets();
    this.buildDepthGrids();
    this.laserDot = this.buildGantryAndClaw();
    this.buildPlaceholderPokemonPlushies();
  }

  private buildLighting(): void {
    const hemi = new THREE.HemisphereLight(0xf6fbff, 0xc9d7ea, 1.05);
    this.root.add(hemi);

    // Overhead arcade ceiling light inside main cabinet
    const ceilingLight = new THREE.DirectionalLight(0xffffff, 1.15);
    ceilingLight.position.set(6, 18, 8);
    ceilingLight.castShadow = true;
    ceilingLight.shadow.mapSize.set(1024, 1024);
    ceilingLight.shadow.camera.near = 2;
    ceilingLight.shadow.camera.far = 70;
    ceilingLight.shadow.camera.left = -22;
    ceilingLight.shadow.camera.right = 22;
    ceilingLight.shadow.camera.top = 20;
    ceilingLight.shadow.camera.bottom = -20;
    ceilingLight.shadow.bias = -0.001;
    this.root.add(ceilingLight);

    // Warm bounce fill from front-bottom so plushie silhouettes read cleanly
    const fill = new THREE.PointLight(0xd9ecff, 18, 65, 1.5);
    fill.position.set(-10, 6, -4);
    this.root.add(fill);

    const rimLight = new THREE.PointLight(0xfff1dc, 14, 65, 1.5);
    rimLight.position.set(10, 8, -28);
    this.root.add(rimLight);
  }

  private buildMainCabinet(): void {
    const { mainWidth: w, height: h, depth: d } = this.dims;
    const halfW = w * 0.5;
    const halfH = h * 0.5;

    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xeaf2fb,
      roughness: 0.72,
      metalness: 0.05,
    });
    const backWallMat = new THREE.MeshStandardMaterial({
      color: 0xdceafb,
      roughness: 0.78,
      metalness: 0.04,
    });
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xf4f7fb,
      roughness: 0.55,
      metalness: 0.06,
    });
    const ceilingMat = new THREE.MeshStandardMaterial({
      color: 0xe3ecf7,
      roughness: 0.8,
      metalness: 0.05,
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x3b6cb7, // Pokémon Legends crisp cobalt blue accent frame
      roughness: 0.35,
      metalness: 0.25,
    });
    const trimWhiteMat = new THREE.MeshStandardMaterial({
      color: 0xfafcff,
      roughness: 0.35,
      metalness: 0.1,
    });

    // Floor (y = -halfH)
    const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.8, d), floorMat);
    floor.position.set(0, -halfH - 0.4, -d * 0.5);
    floor.receiveShadow = true;
    this.root.add(floor);

    // Subtle elevated rear step platform (gives dramatic tiered Z-depth like Peek & Claw)
    const rearStep = new THREE.Mesh(
      new THREE.BoxGeometry(w - 0.4, 1.8, 12),
      new THREE.MeshStandardMaterial({
        color: 0xe5eef8,
        roughness: 0.6,
        metalness: 0.05,
      })
    );
    rearStep.position.set(0, -halfH + 0.9, -d + 6.2);
    rearStep.receiveShadow = true;
    rearStep.castShadow = true;
    this.root.add(rearStep);

    // Ceiling (y = +halfH)
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(w, 0.8, d), ceilingMat);
    ceiling.position.set(0, halfH + 0.4, -d * 0.5);
    this.root.add(ceiling);

    // Back wall (z = -d)
    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, 0.8),
      backWallMat
    );
    backWall.position.set(0, 0, -d - 0.4);
    backWall.receiveShadow = true;
    this.root.add(backWall);

    // Left & right side partition columns + translucent acrylic walls
    const sideAcrylicMat = new THREE.MeshPhysicalMaterial({
      color: 0xe8f3ff,
      roughness: 0.2,
      metalness: 0.05,
      transparent: true,
      opacity: 0.22,
    });
    for (const sign of [-1, 1]) {
      const sidePane = new THREE.Mesh(
        new THREE.PlaneGeometry(d, h),
        sideAcrylicMat
      );
      sidePane.position.set(sign * halfW, 0, -d * 0.5);
      sidePane.rotation.y = sign === -1 ? Math.PI * 0.5 : -Math.PI * 0.5;
      this.root.add(sidePane);

      // Front pillar strictly at z = 0 (critical stereo/parallax anchor!)
      const frontPillar = new THREE.Mesh(
        new THREE.BoxGeometry(1.15, h + 1.2, 1.3),
        frameMat
      );
      frontPillar.position.set(sign * (halfW + 0.35), 0, -0.35);
      this.root.add(frontPillar);

      // Rear pillar at z = -d
      const rearPillar = new THREE.Mesh(
        new THREE.BoxGeometry(1.0, h, 1.0),
        wallMat
      );
      rearPillar.position.set(sign * (halfW - 0.2), 0, -d + 0.4);
      this.root.add(rearPillar);

      // LED light strips along front-inner pillars
      const led = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, h - 1.4, 0.22),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      led.position.set(sign * (halfW - 0.22), 0, -1.1);
      this.root.add(led);
    }

    // Top & bottom front bezel bars strictly pinned at z = 0
    const topBar = new THREE.Mesh(
      new THREE.BoxGeometry(w + 2.2, 1.1, 1.3),
      frameMat
    );
    topBar.position.set(0, halfH + 0.15, -0.35);
    this.root.add(topBar);

    const bottomBar = new THREE.Mesh(
      new THREE.BoxGeometry(w + 2.2, 1.0, 1.3),
      trimWhiteMat
    );
    bottomBar.position.set(0, -halfH - 0.15, -0.35);
    this.root.add(bottomBar);

    // Subtle Pokéball emblem medallion on the back wall (whitebox geometric silhouette)
    const emblemGroup = new THREE.Group();
    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(4.2, 5.2, 40),
      new THREE.MeshBasicMaterial({
        color: 0xc2daf5,
        side: THREE.DoubleSide,
      })
    );
    const midBar = new THREE.Mesh(
      new THREE.PlaneGeometry(10.2, 0.9),
      new THREE.MeshBasicMaterial({ color: 0xc2daf5 })
    );
    const centerDot = new THREE.Mesh(
      new THREE.CircleGeometry(1.5, 28),
      new THREE.MeshBasicMaterial({ color: 0xf4f9ff })
    );
    centerDot.position.z = 0.05;
    emblemGroup.add(outerRing, midBar, centerDot);
    emblemGroup.position.set(0, 1.5, -d + 0.08);
    this.root.add(emblemGroup);

    // Front-left transparent acrylic prize chute (出货口 placeholder)
    const chuteW = 6.2;
    const chuteH = 4.6;
    const chuteD = 7.4;
    const chuteWallMat = new THREE.MeshPhysicalMaterial({
      color: 0xbfe0ff,
      roughness: 0.15,
      metalness: 0.05,
      transparent: true,
      opacity: 0.34,
    });
    const chuteX = -halfW + chuteW * 0.5 + 0.5;
    const chuteZ = -chuteD * 0.5 - 1.0;

    // Right wall & back wall of chute
    const chuteRight = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, chuteH, chuteD),
      chuteWallMat
    );
    chuteRight.position.set(chuteX + chuteW * 0.5, -halfH + chuteH * 0.5, chuteZ);
    this.root.add(chuteRight);

    const chuteBack = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW, chuteH, 0.28),
      chuteWallMat
    );
    chuteBack.position.set(chuteX, -halfH + chuteH * 0.5, chuteZ - chuteD * 0.5);
    this.root.add(chuteBack);

    // Dark chute drop pit rim
    const chuteHole = new THREE.Mesh(
      new THREE.BoxGeometry(chuteW - 0.5, 0.15, chuteD - 0.5),
      new THREE.MeshStandardMaterial({ color: 0x20324a, roughness: 0.9 })
    );
    chuteHole.position.set(chuteX, -halfH + 0.06, chuteZ);
    this.root.add(chuteHole);
  }

  /**
   * Left & right adjacent arcade bays prevent black edges during deep side peeks.
   */
  private buildAdjacentCabinets(): void {
    const { mainWidth: w, height: h, depth: d } = this.dims;
    const sideBayW = 24;
    const neighborWallMat = new THREE.MeshStandardMaterial({
      color: 0xd6e3f3,
      roughness: 0.8,
      metalness: 0.05,
    });
    const neighborFloorMat = new THREE.MeshStandardMaterial({
      color: 0xe4edf7,
      roughness: 0.7,
    });
    const accentFrameMat = new THREE.MeshStandardMaterial({
      color: 0x5c85c6,
      roughness: 0.4,
      metalness: 0.2,
    });

    for (const sign of [-1, 1]) {
      const bay = new THREE.Group();
      const centerX = sign * (w * 0.5 + sideBayW * 0.5 + 0.9);
      bay.position.set(centerX, 0, 0);

      const floor = new THREE.Mesh(
        new THREE.BoxGeometry(sideBayW, 0.8, d),
        neighborFloorMat
      );
      floor.position.set(0, -h * 0.5 - 0.4, -d * 0.5);
      bay.add(floor);

      const ceiling = new THREE.Mesh(
        new THREE.BoxGeometry(sideBayW, 0.8, d),
        neighborWallMat
      );
      ceiling.position.set(0, h * 0.5 + 0.4, -d * 0.5);
      bay.add(ceiling);

      const back = new THREE.Mesh(
        new THREE.BoxGeometry(sideBayW, h, 0.8),
        neighborWallMat
      );
      back.position.set(0, 0, -d - 0.4);
      bay.add(back);

      const outerWall = new THREE.Mesh(
        new THREE.BoxGeometry(0.8, h, d),
        neighborWallMat
      );
      outerWall.position.set(sign * (sideBayW * 0.5), 0, -d * 0.5);
      bay.add(outerWall);

      const topBar = new THREE.Mesh(
        new THREE.BoxGeometry(sideBayW + 1, 1.1, 1.3),
        accentFrameMat
      );
      topBar.position.set(0, h * 0.5 + 0.15, -0.35);
      bay.add(topBar);

      const bottomBar = new THREE.Mesh(
        new THREE.BoxGeometry(sideBayW + 1, 1.0, 1.3),
        neighborFloorMat
      );
      bottomBar.position.set(0, -h * 0.5 - 0.15, -0.35);
      bay.add(bottomBar);

      // Decorative neighbor claw & placeholder silhouettes
      const miniClaw = new THREE.Mesh(
        new THREE.CylinderGeometry(0.7, 1.2, 2.2, 12),
        new THREE.MeshStandardMaterial({ color: 0xc2cfdf, roughness: 0.4 })
      );
      miniClaw.position.set(-sign * 5, h * 0.5 - 3.6, -15);
      bay.add(miniClaw);

      const palette = sign === -1 ? [0x90b7e8, 0xb8a3e8] : [0xf5c17d, 0x9bd7b2];
      for (let i = 0; i < 3; i++) {
        const silhouette = new THREE.Mesh(
          new THREE.SphereGeometry(2.1, 16, 14),
          new THREE.MeshStandardMaterial({
            color: palette[i % palette.length],
            roughness: 0.65,
          })
        );
        silhouette.position.set(
          -sign * (3.5 + i * 3.8),
          -h * 0.5 + 2.0,
          -12 - i * 8
        );
        bay.add(silhouette);
      }

      this.root.add(bay);
    }
  }

  /**
   * High-clarity architectural depth grids on floor, walls, and ceiling.
   * Gives immediate optical feedback for off-axis parallax & depth scaling.
   */
  private buildDepthGrids(): void {
    const { mainWidth: w, height: h, depth: d } = this.dims;
    const halfW = w * 0.5;
    const halfH = h * 0.5;
    const lineMat = new THREE.LineBasicMaterial({
      color: 0x6f96c8,
      transparent: true,
      opacity: 0.36,
    });
    const majorMat = new THREE.LineBasicMaterial({
      color: 0x3b6cb7,
      transparent: true,
      opacity: 0.52,
    });

    const addLine = (
      a: [number, number, number],
      b: [number, number, number],
      major = false
    ) => {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(...a),
        new THREE.Vector3(...b),
      ]);
      this.gridGroup.add(new THREE.Line(geo, major ? majorMat : lineMat));
    };

    const stepZ = 4.75;
    for (let i = 0; i <= 8; i++) {
      const z = -i * stepZ;
      const major = i % 2 === 0;
      // Floor cross-bars
      addLine([-halfW, -halfH + 0.03, z], [halfW, -halfH + 0.03, z], major);
      // Ceiling cross-bars
      addLine([-halfW, halfH - 0.03, z], [halfW, halfH - 0.03, z], major);
      // Left & right vertical depth ribs
      addLine([-halfW + 0.04, -halfH, z], [-halfW + 0.04, halfH, z], major);
      addLine([halfW - 0.04, -halfH, z], [halfW - 0.04, halfH, z], major);
    }

    // Longitudinal lines along Z (floor + ceiling)
    const cols = 6;
    for (let i = 0; i <= cols; i++) {
      const x = -halfW + (w * i) / cols;
      const major = i === 0 || i === cols || i === cols / 2;
      addLine([x, -halfH + 0.03, 0], [x, -halfH + 0.03, -d], major);
      addLine([x, halfH - 0.03, 0], [x, halfH - 0.03, -d], major);
    }

    // Horizontal lines along left/right side walls
    const rows = 4;
    for (let i = 1; i < rows; i++) {
      const y = -halfH + (h * i) / rows;
      addLine([-halfW + 0.04, y, 0], [-halfW + 0.04, y, -d], false);
      addLine([halfW - 0.04, y, 0], [halfW - 0.04, y, -d], false);
    }

    this.root.add(this.gridGroup);
  }

  private buildGantryAndClaw(): THREE.Mesh {
    const { mainWidth: w, height: h, depth: d } = this.dims;
    const railY = h * 0.5 - 1.15;

    const railMat = new THREE.MeshStandardMaterial({
      color: 0x9aaec7,
      roughness: 0.3,
      metalness: 0.7,
    });

    // Two fixed Z-rails along left & right ceiling
    for (const sign of [-1, 1]) {
      const zRail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.24, d - 2, 12),
        railMat
      );
      zRail.rotation.x = Math.PI * 0.5;
      zRail.position.set(sign * (w * 0.5 - 1.4), railY, -d * 0.5);
      this.root.add(zRail);
    }

    // Moving X-bridge (slides along Z)
    const bridgeBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.26, w - 2.4, 12),
      railMat
    );
    bridgeBar.rotation.z = Math.PI * 0.5;
    this.xBridge.add(bridgeBar);
    this.xBridge.position.set(0, railY - 0.45, this.clawPos.z);
    this.root.add(this.xBridge);

    // Moving carriage + Pokéball-themed whitebox claw head (slides along X inside bridge)
    const carriageBox = new THREE.Mesh(
      new THREE.BoxGeometry(2.8, 1.1, 2.2),
      new THREE.MeshStandardMaterial({
        color: 0xf4f7fb,
        roughness: 0.35,
        metalness: 0.2,
      })
    );
    this.gantryCarriage.add(carriageBox);

    // Short suspension cord
    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 2.5, 8),
      new THREE.MeshStandardMaterial({ color: 0x4b5b70, roughness: 0.4 })
    );
    cord.position.y = -1.75;
    this.gantryCarriage.add(cord);

    // Pokéball hub cap (top red, bottom white, dark band)
    const hubGroup = new THREE.Group();
    hubGroup.position.y = -3.35;

    const topDome = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.48),
      new THREE.MeshStandardMaterial({
        color: 0xe64b4b,
        roughness: 0.32,
        metalness: 0.15,
      })
    );
    const botDome = new THREE.Mesh(
      new THREE.SphereGeometry(
        1.15,
        20,
        12,
        0,
        Math.PI * 2,
        Math.PI * 0.52,
        Math.PI * 0.48
      ),
      new THREE.MeshStandardMaterial({
        color: 0xfbfdff,
        roughness: 0.35,
        metalness: 0.1,
      })
    );
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(1.17, 1.17, 0.22, 20),
      new THREE.MeshStandardMaterial({ color: 0x263242, roughness: 0.5 })
    );
    hubGroup.add(topDome, botDome, band);

    // 3 metallic curved prongs
    const prongMat = new THREE.MeshStandardMaterial({
      color: 0xdbe5f2,
      roughness: 0.25,
      metalness: 0.75,
    });
    const tipMat = new THREE.MeshStandardMaterial({
      color: 0x3b6cb7,
      roughness: 0.5,
    });
    for (let i = 0; i < 3; i++) {
      const angle = (i * Math.PI * 2) / 3 + Math.PI / 6;
      const arm = new THREE.Group();
      arm.rotation.y = angle;

      const upper = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.14, 2.0, 8),
        prongMat
      );
      upper.position.set(1.0, -1.2, 0);
      upper.rotation.z = 0.52;
      upper.castShadow = true;

      const lower = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.1, 2.1, 8),
        prongMat
      );
      lower.position.set(1.15, -2.85, 0);
      lower.rotation.z = -0.35;
      lower.castShadow = true;

      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), tipMat);
      tip.position.set(0.75, -3.8, 0);

      arm.add(upper, lower, tip);
      hubGroup.add(arm);
    }

    this.gantryCarriage.add(hubGroup);
    this.gantryCarriage.position.set(this.clawPos.x, 0, 0);
    this.xBridge.add(this.gantryCarriage);

    // Subtle vertical alignment shadow target on the floor directly beneath claw
    const dotGeo = new THREE.RingGeometry(0.45, 0.9, 24);
    const dotMat = new THREE.MeshBasicMaterial({
      color: 0x3b6cb7,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
    });
    const dot = new THREE.Mesh(dotGeo, dotMat);
    dot.rotation.x = -Math.PI * 0.5;
    dot.position.set(this.clawPos.x, -h * 0.5 + 0.08, this.clawPos.z);
    this.root.add(dot);
    return dot;
  }

  /**
   * 7 layered Pokémon Legends geometric whitebox plushies across 3 Z-depth rows.
   * Deliberately overlaps foreground & background silhouettes so head peeking reveals hidden depth!
   */
  private buildPlaceholderPokemonPlushies(): void {
    const floorY = -this.dims.height * 0.5;
    const rearStepY = floorY + 1.8;

    const specs: Array<{
      name: string;
      color: number;
      accent: number;
      pos: [number, number, number];
      scale: number;
      ears: 'long' | 'round' | 'cat' | 'horn' | 'owl';
      rotY: number;
    }> = [
      // Front row (z ≈ -9 ~ -12) — strong foreground parallax anchors
      {
        name: 'Pikachu-WB',
        color: 0xf7d64a,
        accent: 0x2b2d34,
        pos: [2.2, floorY, -9.8],
        scale: 1.05,
        ears: 'long',
        rotY: -0.25,
      },
      {
        name: 'Piplup-WB',
        color: 0x62a8eb,
        accent: 0xf5f9ff,
        pos: [8.4, floorY, -11.5],
        scale: 0.96,
        ears: 'round',
        rotY: -0.45,
      },
      // Mid row (z ≈ -18 ~ -21) — partially occluded behind front row until you peek!
      {
        name: 'Eevee-WB',
        color: 0xc99664,
        accent: 0xf5e8cf,
        pos: [-1.8, floorY, -18.2],
        scale: 1.02,
        ears: 'long',
        rotY: 0.2,
      },
      {
        name: 'Jigglypuff-WB',
        color: 0xf5b3cb,
        accent: 0x5ea8a2,
        pos: [5.4, floorY, -19.8],
        scale: 0.95,
        ears: 'cat',
        rotY: -0.15,
      },
      {
        name: 'Rowlet-WB',
        color: 0xdcc3a1,
        accent: 0x5da96b,
        pos: [-8.6, floorY, -19.5],
        scale: 0.92,
        ears: 'owl',
        rotY: 0.35,
      },
      // Rear elevated step row (z ≈ -29 ~ -32) — deep parallax comparison
      {
        name: 'Gengar-WB',
        color: 0x7b63a8,
        accent: 0xe35353,
        pos: [-4.5, rearStepY, -30.5],
        scale: 1.1,
        ears: 'horn',
        rotY: 0.15,
      },
      {
        name: 'Snorlax-WB',
        color: 0x457d8a,
        accent: 0xf2e8d2,
        pos: [5.2, rearStepY, -31.2],
        scale: 1.32,
        ears: 'cat',
        rotY: -0.18,
      },
    ];

    for (const s of specs) {
      const plush = this.createGeometricPlushie(s.color, s.accent, s.ears);
      plush.name = s.name;
      plush.scale.setScalar(s.scale);
      plush.position.set(s.pos[0], s.pos[1], s.pos[2]);
      plush.rotation.y = s.rotY;
      this.root.add(plush);
      this.plushies.push(plush);
    }
  }

  private createGeometricPlushie(
    bodyHex: number,
    accentHex: number,
    ears: 'long' | 'round' | 'cat' | 'horn' | 'owl'
  ): THREE.Group {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: bodyHex,
      roughness: 0.72,
      metalness: 0.03,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: accentHex,
      roughness: 0.65,
      metalness: 0.03,
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0x1c222d,
      roughness: 0.2,
    });

    // Plump sitting body
    const body = new THREE.Mesh(new THREE.SphereGeometry(1.75, 22, 18), bodyMat);
    body.scale.set(1.0, 0.92, 0.92);
    body.position.y = 1.65;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    // Belly patch (soft warm cream for most species, darker accent kept for ear tips/details)
    const bellyColor =
      ears === 'long' && accentHex === 0x2b2d34 ? 0xfff5d6 : accentHex;
    const belly = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 16, 14),
      new THREE.MeshStandardMaterial({
        color: bellyColor,
        roughness: 0.72,
        metalness: 0.02,
      })
    );
    belly.scale.set(0.95, 0.85, 0.45);
    belly.position.set(0, 1.45, 1.25);
    g.add(belly);

    // Cute rosy cheeks for Pikachu silhouette
    if (ears === 'long' && accentHex === 0x2b2d34) {
      const cheekMat = new THREE.MeshStandardMaterial({
        color: 0xe8564a,
        roughness: 0.6,
      });
      for (const sign of [-1, 1]) {
        const cheek = new THREE.Mesh(
          new THREE.SphereGeometry(0.26, 10, 10),
          cheekMat
        );
        cheek.position.set(sign * 0.86, 3.05, 1.22);
        g.add(cheek);
      }
    }

    // Head
    const head = new THREE.Mesh(new THREE.SphereGeometry(1.42, 22, 18), bodyMat);
    head.position.set(0, 3.35, 0.15);
    head.castShadow = true;
    g.add(head);

    // Eyes
    for (const sign of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 10), eyeMat);
      eye.position.set(sign * 0.5, 3.5, 1.43);
      g.add(eye);
    }

    // Silhouette ears / crest
    if (ears === 'long') {
      for (const sign of [-1, 1]) {
        const ear = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.28, 1.25, 6, 10),
          bodyMat
        );
        ear.position.set(sign * 0.95, 4.9, 0.05);
        ear.rotation.z = -sign * 0.34;
        ear.castShadow = true;
        g.add(ear);

        const tip = new THREE.Mesh(
          new THREE.ConeGeometry(0.27, 0.55, 10),
          accentMat
        );
        tip.position.set(sign * 1.22, 5.65, 0.05);
        tip.rotation.z = -sign * 0.34;
        g.add(tip);
      }
    } else if (ears === 'cat' || ears === 'horn') {
      for (const sign of [-1, 1]) {
        const ear = new THREE.Mesh(
          new THREE.ConeGeometry(0.5, ears === 'horn' ? 1.2 : 0.85, 12),
          bodyMat
        );
        ear.position.set(sign * 0.85, 4.75, 0.1);
        ear.rotation.z = -sign * 0.25;
        ear.castShadow = true;
        g.add(ear);
      }
    } else if (ears === 'owl') {
      // Bowtie leaf accent for Rowlet silhouette
      const bow = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 0.42, 0.35),
        accentMat
      );
      bow.position.set(0, 2.35, 1.55);
      g.add(bow);
    } else {
      // Crest / beak for Piplup silhouette
      const beak = new THREE.Mesh(
        new THREE.ConeGeometry(0.32, 0.6, 10),
        new THREE.MeshStandardMaterial({ color: 0xf4b942, roughness: 0.45 })
      );
      beak.rotation.x = Math.PI * 0.5;
      beak.position.set(0, 3.2, 1.65);
      g.add(beak);
    }

    return g;
  }

  setGridVisible(visible: boolean): void {
    this.gridGroup.visible = visible;
  }

  /**
   * Phase 1 preview gantry movement (WASD / Arrow keys) so players can test
   * peeking sideways to line up the claw over foreground vs background plushies.
   */
  updateGantry(inputX: number, inputZ: number, dtSec: number): void {
    const speed = 13.5; // cm/sec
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

    // Keep alignment ring on floor or rear step depending on Z
    const onRearStep = this.clawPos.z < -this.dims.depth + 12.2;
    this.laserDot.position.set(
      this.clawPos.x,
      -this.dims.height * 0.5 + (onRearStep ? 1.88 : 0.08),
      this.clawPos.z
    );
  }
}
