import * as THREE from 'three';

/**
 * Generates a balanced studio HDRI environment map (PMREM) with bright overhead
 * softboxes and deeper cool-blue lower bounce so chrome rails, Pokéball domes,
 * glossy eyes, and acrylic glass show crisp specular highlights and volume.
 */
export function createArcadeEnvironment(
  renderer: THREE.WebGLRenderer
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x9abde6);

  // Studio dome with cooler shadow ambient so specular contrast stands out
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(40, 24, 16),
    new THREE.MeshBasicMaterial({
      color: 0xa6c6ea,
      side: THREE.BackSide,
    })
  );
  envScene.add(dome);

  // Dark floor hemisphere inside envMap so metallic chrome gets realistic dark/light bands
  const envFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 60),
    new THREE.MeshBasicMaterial({ color: 0x3a5275 })
  );
  envFloor.position.set(0, -14, 0);
  envFloor.rotation.x = -Math.PI * 0.5;
  envScene.add(envFloor);

  // Crisp bright overhead softbox strips (gives gleaming chrome highlights)
  const panelMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (const z of [-10, 8]) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(34, 8), panelMat);
    strip.position.set(0, 18, z);
    strip.rotation.x = Math.PI * 0.5;
    envScene.add(strip);
  }

  // Left cool-lavender & right warm-gold side reflections
  const leftPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 12),
    new THREE.MeshBasicMaterial({ color: 0xa5c8ff })
  );
  leftPanel.position.set(-22, 4, 0);
  leftPanel.rotation.y = Math.PI * 0.5;
  envScene.add(leftPanel);

  const rightPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 12),
    new THREE.MeshBasicMaterial({ color: 0xffe0b2 })
  );
  rightPanel.position.set(22, 4, 0);
  rightPanel.rotation.y = -Math.PI * 0.5;
  envScene.add(rightPanel);

  // Front softbox catchlight for eyes & claw dome
  const frontPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 10),
    new THREE.MeshBasicMaterial({ color: 0xf4f9ff })
  );
  frontPanel.position.set(0, 9, 22);
  frontPanel.rotation.y = Math.PI;
  envScene.add(frontPanel);

  const renderTarget = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  return renderTarget.texture;
}

let cachedPlushBump: THREE.CanvasTexture | null = null;
let cachedContactShadow: THREE.CanvasTexture | null = null;

/**
 * Subtle woven cotton-velvet micro-bump texture shared across all Pokémon plushies.
 */
export function getPlushBumpTexture(): THREE.CanvasTexture {
  if (cachedPlushBump) return cachedPlushBump;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  let seed = 421337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  for (let i = 0; i < 5200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = Math.floor(104 + rand() * 52);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 2, 1);
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  for (let i = 0; i < size; i += 8) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  cachedPlushBump = tex;
  return tex;
}

/**
 * Soft baked radial Ambient Occlusion / contact shadow texture placed beneath
 * every plushie and decorative Pokéball to ground them solidly on glossy decks.
 */
export function getContactShadowTexture(): THREE.CanvasTexture {
  if (cachedContactShadow) return cachedContactShadow;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.04,
    size * 0.5,
    size * 0.5,
    size * 0.48
  );
  grad.addColorStop(0, 'rgba(24, 46, 84, 0.56)');
  grad.addColorStop(0.45, 'rgba(28, 54, 96, 0.32)');
  grad.addColorStop(0.78, 'rgba(34, 62, 108, 0.1)');
  grad.addColorStop(1, 'rgba(34, 62, 108, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  cachedContactShadow = tex;
  return tex;
}

/**
 * Helper mesh for grounded contact shadow beneath plushies & props.
 */
export function createContactShadowMesh(
  radiusX: number,
  radiusZ = radiusX,
  opacity = 0.85
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(radiusX * 2, radiusZ * 2),
    new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      opacity,
      depthWrite: false,
    })
  );
  mesh.rotation.x = -Math.PI * 0.5;
  mesh.position.y = 0.03;
  return mesh;
}

/**
 * Tactile cotton-velvet plush PBR material with lush rim sheen and micro-fiber weave.
 */
export function createPlushMaterial(
  hex: number,
  options: {
    sheenTint?: number;
    roughness?: number;
    bumpScale?: number;
    emissive?: number;
    emissiveIntensity?: number;
  } = {}
): THREE.MeshPhysicalMaterial {
  const baseColor = new THREE.Color(hex);
  const sheenColor =
    options.sheenTint !== undefined
      ? new THREE.Color(options.sheenTint)
      : baseColor.clone().lerp(new THREE.Color(0xffffff), 0.58);
  const fabricTex = getPlushBumpTexture();

  return new THREE.MeshPhysicalMaterial({
    color: baseColor,
    roughness: options.roughness ?? 0.9,
    roughnessMap: fabricTex,
    metalness: 0.0,
    sheen: 1.0,
    sheenRoughness: 0.5,
    sheenColor,
    bumpMap: fabricTex,
    bumpScale: options.bumpScale ?? 0.072,
    emissive:
      options.emissive !== undefined
        ? new THREE.Color(options.emissive)
        : new THREE.Color(0x000000),
    emissiveIntensity: options.emissiveIntensity ?? 0,
  });
}

/**
 * Glossy dark arcade-plush eye with crisp dual anime specular catchlights.
 */
export function createAnimeEye(radius = 0.22, irisHex?: number): THREE.Group {
  const g = new THREE.Group();

  const pupilMat = new THREE.MeshPhysicalMaterial({
    color: irisHex ?? 0x151a26,
    roughness: 0.06,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });
  const base = new THREE.Mesh(new THREE.SphereGeometry(radius, 18, 14), pupilMat);
  base.scale.set(0.95, 1.08, 0.55);
  g.add(base);

  if (irisHex !== undefined) {
    const darkPupil = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 0.58, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0x101622 })
    );
    darkPupil.scale.set(0.9, 1.05, 0.55);
    darkPupil.position.set(0, 0.02 * radius, radius * 0.26);
    g.add(darkPupil);
  }

  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const bigGlint = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 0.35, 10, 8),
    glintMat
  );
  bigGlint.scale.set(1, 1, 0.45);
  bigGlint.position.set(-radius * 0.27, radius * 0.3, radius * 0.49);
  g.add(bigGlint);

  const smallGlint = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 0.16, 8, 8),
    glintMat
  );
  smallGlint.scale.set(1, 1, 0.45);
  smallGlint.position.set(radius * 0.25, -radius * 0.28, radius * 0.47);
  g.add(smallGlint);

  return g;
}

/**
 * Crisp glossy pastel-tiled arcade floor texture with vibrant readable Pokéball deck crest.
 */
export function createArcadeFloorTexture(
  palette: {
    baseA: string;
    baseB: string;
    tileTint: string;
    gridLine: string;
    ringColor: string;
    goldColor: string;
  } = {
    baseA: '#dcebff',
    baseB: '#eef6ff',
    tileTint: 'rgba(72, 134, 218, 0.14)',
    gridLine: 'rgba(66, 122, 204, 0.28)',
    ringColor: 'rgba(48, 112, 204, 0.36)',
    goldColor: 'rgba(222, 168, 48, 0.58)',
  }
): THREE.CanvasTexture {
  const w = 1024;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, palette.baseA);
  grad.addColorStop(0.55, palette.baseB);
  grad.addColorStop(1, palette.baseA);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const cells = 8;
  const cellW = w / cells;
  const cellH = h / cells;
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      if ((r + c) % 2 === 0) {
        ctx.fillStyle = palette.tileTint;
        ctx.fillRect(c * cellW, r * cellH, cellW, cellH);
      }
    }
  }

  ctx.strokeStyle = palette.gridLine;
  ctx.lineWidth = 2.5;
  for (let i = 1; i < cells; i++) {
    ctx.beginPath();
    ctx.moveTo(i * cellW, 0);
    ctx.lineTo(i * cellW, h);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, i * cellH);
    ctx.lineTo(w, i * cellH);
    ctx.stroke();
  }

  // Crisp readable center Pokéball celestial compass deck emblem
  const cx = w * 0.54;
  const cy = h * 0.55;
  ctx.save();
  ctx.translate(cx, cy);

  ctx.strokeStyle = palette.ringColor;
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(0, 0, 215, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = palette.goldColor;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, 240, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = palette.ringColor;
  ctx.fillRect(-212, -16, 424, 32);

  ctx.fillStyle = palette.baseB;
  ctx.beginPath();
  ctx.arc(0, 0, 60, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = palette.ringColor;
  ctx.lineWidth = 14;
  ctx.stroke();

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Enhances a loaded backdrop mural image with richer sky-to-horizon contrast so
 * pale foreground plushies (especially Mew, Oshawott, Rowlet) pop sharply in 3D.
 */
export function createContrastEnhancedBackdrop(
  img: HTMLImageElement,
  tintHex: string,
  tintStrength: number,
  bottomLiftGradient: [string, string]
): THREE.CanvasTexture {
  const w = 1024;
  const h = 768;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.filter = 'contrast(1.14) saturate(1.22) brightness(0.92)';
  ctx.drawImage(img, 0, 0, w, h);
  ctx.filter = 'none';

  // Soft atmospheric color wash to prevent glaring pure-white areas behind Mew
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, bottomLiftGradient[0]);
  grad.addColorStop(0.58, tintHex);
  grad.addColorStop(1, bottomLiftGradient[1]);
  ctx.globalAlpha = tintStrength;
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 1.0;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Crisp Japanese arcade decal for the front-left transparent acrylic prize chute.
 */
export function createChuteBadgeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 176;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 512, 176);

  const grad = ctx.createLinearGradient(0, 12, 512, 164);
  grad.addColorStop(0, '#2154a6');
  grad.addColorStop(1, '#3b82df');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(10, 12, 492, 152, 22);
  ctx.fill();

  ctx.strokeStyle = '#ffd76a';
  ctx.lineWidth = 6;
  ctx.stroke();

  // Pokéball mini emblem on left
  ctx.save();
  ctx.translate(78, 88);
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.arc(0, 0, 34, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, 34, 0, Math.PI);
  ctx.fill();
  ctx.fillStyle = '#192438';
  ctx.fillRect(-34, -5, 68, 10);
  ctx.beginPath();
  ctx.arc(0, 0, 12, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#192438';
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#ffffff';
  ctx.font =
    'bold 44px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText('PRIZE DROP', 136, 82);

  ctx.fillStyle = '#ffe58f';
  ctx.font =
    '600 26px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText('捕获口 · GET!', 138, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Minimalist translucent Japanese arcade window corner emblem decal pinned at z = 0
 * to give the brain an unmistakable physical glass plane anchor.
 */
export function createGlassCornerDecalTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 140;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 140);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(8, 12, 496, 116, 18);
  ctx.fill();
  ctx.stroke();

  // Mini Pokéball glyph
  ctx.save();
  ctx.translate(64, 70);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-26, 0);
  ctx.lineTo(-9, 0);
  ctx.moveTo(9, 0);
  ctx.lineTo(26, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 9, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.font = 'bold 34px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('UNIT 01 · LEGENDS', 112, 66);

  ctx.fillStyle = 'rgba(255, 232, 158, 0.92)';
  ctx.font = '600 22px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('POKÉMON CENTER ARCADE', 114, 102);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Fallback procedural pastel sky backdrop used instantaneously before JPG loads.
 */
export function createFallbackSkyTexture(
  topHex: string,
  midHex: string,
  botHex: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 384);
  grad.addColorStop(0, topHex);
  grad.addColorStop(0.55, midHex);
  grad.addColorStop(1, botHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 384);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
