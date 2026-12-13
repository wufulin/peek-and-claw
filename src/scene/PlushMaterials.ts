import * as THREE from 'three';
import { subscribeLocale, t } from '../i18n';

export type PlushFabricKind = 'velboa' | 'sherpa' | 'knit' | 'plaid' | 'satin';

interface FabricTextureBundle {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

const fabricCache = new Map<PlushFabricKind, FabricTextureBundle>();
let cachedContactShadow: THREE.CanvasTexture | null = null;
let cachedTushTagTex: THREE.CanvasTexture | null = null;

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

/**
 * Converts a seamless grayscale heightfield into a tangent-space RGB Normal Map
 * using wrap-around Sobel derivatives so plush fibers & knit ribs catch light realistically.
 */
function heightfieldToNormalCanvas(
  height: Float32Array,
  size: number,
  strength: number
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const at = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = at(x - 1, y - 1);
      const t = at(x, y - 1);
      const tr = at(x + 1, y - 1);
      const l = at(x - 1, y);
      const r = at(x + 1, y);
      const bl = at(x - 1, y + 1);
      const b = at(x, y + 1);
      const br = at(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round((-dx * invLen * 0.5 + 0.5) * 255)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round((-dy * invLen * 0.5 + 0.5) * 255)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round((dz * invLen * 0.5 + 0.5) * 255)));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Generates high-resolution (512x512) seamless procedural plush/fabric PBR maps:
 * - map (subtle micro-fiber tonal variation so dyed cloth never looks like flat plastic)
 * - normalMap (real tangent-space fiber tufts, lamb-wool curls, knit ribs, or woven twill)
 * - roughnessMap (matte fleece and knits, a softer gloss for satin)
 */
export function getPlushFabricTextures(kind: PlushFabricKind): FabricTextureBundle {
  const existing = fabricCache.get(kind);
  if (existing) return existing;

  const size = 512;
  const height = new Float32Array(size * size);
  height.fill(0.5);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const rand = makeRng(
    kind === 'velboa'
      ? 104729
      : kind === 'sherpa'
        ? 224737
        : kind === 'knit'
          ? 350377
          : kind === 'plaid'
            ? 479909
            : 611953
  );

  // Start with warm high-value matte base (multiplied cleanly by material.color)
  aCtx.fillStyle = '#f4f2ef';
  aCtx.fillRect(0, 0, size, size);

  if (kind === 'velboa') {
    // Realistic short-pile minky/velboa plush fleece: thousands of directional soft micro-fibers + gentle stuffing mottling
    for (let i = 0; i < 420; i++) {
      const cx = rand() * size;
      const cy = rand() * size;
      const rad = 14 + rand() * 32;
      const delta = (rand() - 0.5) * 0.14;
      const g = aCtx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      const tone = delta > 0 ? 'rgba(255,254,250,0.08)' : 'rgba(130,118,108,0.08)';
      g.addColorStop(0, tone);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      aCtx.fillStyle = g;
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          if (cx + ox + rad < 0 || cx + ox - rad > size || cy + oy + rad < 0 || cy + oy - rad > size) continue;
          aCtx.beginPath();
          aCtx.arc(cx + ox, cy + oy, rad, 0, Math.PI * 2);
          aCtx.fill();
        }
      }
    }

    // 14,000 fine combed fleece hairs stamped seamlessly into both heightfield & micro-albedo
    for (let i = 0; i < 14000; i++) {
      const x0 = rand() * size;
      const y0 = rand() * size;
      const angle = (rand() - 0.5) * 0.95 + Math.sin(y0 * 0.025) * 0.35 + Math.PI * 0.5;
      const len = 7 + rand() * 10;
      const bright = rand() > 0.45;
      const shade = bright ? 248 + Math.floor(rand() * 7) : 162 + Math.floor(rand() * 44);
      aCtx.strokeStyle = `rgba(${shade},${shade - 2},${shade - 5},0.54)`;
      aCtx.lineWidth = 1.15;
      const x1 = x0 + Math.cos(angle) * len;
      const y1 = y0 + Math.sin(angle) * len;
      aCtx.beginPath();
      aCtx.moveTo(x0, y0);
      aCtx.lineTo(x1, y1);
      aCtx.stroke();

      // Sample at pixel intervals so fine tufts keep a continuous nap.
      const hDelta = (rand() - 0.46) * 0.23;
      const steps = Math.ceil(len);
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const px = Math.floor(x0 + (x1 - x0) * t);
        const py = Math.floor(y0 + (y1 - y0) * t);
        const wx = ((px % size) + size) % size;
        const wy = ((py % size) + size) % size;
        const env = Math.sin(t * Math.PI);
        height[wy * size + wx] = Math.max(0, Math.min(1, height[wy * size + wx] + hDelta * env));
      }
    }

    // Ultra-matte roughness (0.90..1.00) so velboa NEVER looks like glossy plastic!
    rCtx.fillStyle = 'rgb(242,242,242)';
    rCtx.fillRect(0, 0, size, size);
    for (let i = 0; i < 6500; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const v = 228 + Math.floor(rand() * 27);
      rCtx.fillStyle = `rgb(${v},${v},${v})`;
      rCtx.fillRect(x, y, 2, 4);
    }
  } else if (kind === 'sherpa') {
    // Cozy curly lamb-wool sherpa fleece (soft plush nubs & wool tufts)
    for (let i = 0; i < 3800; i++) {
      const cx = rand() * size;
      const cy = rand() * size;
      const r = 4.5 + rand() * 7.5;
      const v = 216 + Math.floor(rand() * 38);
      aCtx.fillStyle = `rgba(${v},${v - 2},${v - 5},0.46)`;
      aCtx.beginPath();
      aCtx.arc(cx, cy, r, 0, Math.PI * 2);
      aCtx.fill();

      // Subtle dark shadow crescent around each wool curl
      aCtx.strokeStyle = 'rgba(135,124,114,0.22)';
      aCtx.lineWidth = 1.3;
      aCtx.beginPath();
      aCtx.arc(cx, cy, r * 0.92, 0.2, Math.PI * 1.15);
      aCtx.stroke();

      const bump = 0.24 + rand() * 0.26;
      const ir = Math.ceil(r);
      for (let dy = -ir; dy <= ir; dy++) {
        for (let dx = -ir; dx <= ir; dx++) {
          const d2 = (dx * dx + dy * dy) / (r * r);
          if (d2 >= 1) continue;
          const wx = (((Math.floor(cx) + dx) % size) + size) % size;
          const wy = (((Math.floor(cy) + dy) % size) + size) % size;
          const dome = Math.sqrt(1 - d2) * bump;
          height[wy * size + wx] = Math.min(1, height[wy * size + wx] * 0.72 + (0.4 + dome) * 0.28);
        }
      }
    }

    rCtx.fillStyle = 'rgb(248,248,248)';
    rCtx.fillRect(0, 0, size, size);
    for (let i = 0; i < 3000; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const v = 236 + Math.floor(rand() * 19);
      rCtx.fillStyle = `rgb(${v},${v},${v})`;
      rCtx.beginPath();
      rCtx.arc(x, y, 4 + rand() * 4, 0, Math.PI * 2);
      rCtx.fill();
    }
  } else if (kind === 'knit') {
    // Authentic V-ribbed knitted wool scarf / sweater fabric
    // Keep the loops legible on the narrow circumference of a scarf.
    const cols = 40;
    const rows = 10;
    const cw = size / cols;
    const ch = size / rows;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x % cw) / cw; // 0..1 within rib column
        const v = (y % ch) / ch; // 0..1 within stitch row
        const vShape = Math.abs(u - 0.5) * 2.0; // 0 at center, 1 at edge
        const stitchY = (v + vShape * 0.45) % 1.0;
        const rib = Math.sin(u * Math.PI);
        const loop = Math.sin(stitchY * Math.PI);
        const yarn = 0.18 + rib * 0.34 + loop * 0.42;
        height[y * size + x] = Math.max(0, Math.min(1, yarn));
      }
    }
    const img = aCtx.createImageData(size, size);
    for (let i = 0; i < size * size; i++) {
      const hVal = height[i];
      const shade = Math.round(182 + hVal * 80 + (rand() - 0.5) * 8);
      const clamped = Math.max(175, Math.min(255, shade));
      img.data[i * 4] = clamped;
      img.data[i * 4 + 1] = Math.max(172, clamped - 2);
      img.data[i * 4 + 2] = Math.max(168, clamped - 4);
      img.data[i * 4 + 3] = 255;
    }
    aCtx.putImageData(img, 0, 0);

    rCtx.fillStyle = 'rgb(240,240,240)';
    rCtx.fillRect(0, 0, size, size);
  } else if (kind === 'plaid') {
    // Woven cotton twill with soft cream & charcoal gingham plaid stripes (tints cleanly with material.color!)
    aCtx.fillStyle = '#eceae6';
    aCtx.fillRect(0, 0, size, size);
    const band = 64;
    for (let p = 0; p < size; p += band) {
      aCtx.fillStyle = 'rgba(255,255,255,0.42)';
      aCtx.fillRect(p, 0, 18, size);
      aCtx.fillRect(0, p, size, 18);
      aCtx.fillStyle = 'rgba(70,76,92,0.22)';
      aCtx.fillRect(p + 28, 0, 14, size);
      aCtx.fillRect(0, p + 28, size, 14);
      aCtx.fillStyle = 'rgba(255,244,218,0.5)';
      aCtx.fillRect(p + 48, 0, 4, size);
      aCtx.fillRect(0, p + 48, size, 4);
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const twill = Math.sin((x + y) * 0.78) * 0.14 + Math.sin((x - y) * 0.78) * 0.08;
        height[y * size + x] = 0.5 + twill;
      }
    }
    rCtx.fillStyle = 'rgb(232,232,232)';
    rCtx.fillRect(0, 0, size, size);
  } else {
    // Soft woven satin ribbon (subtle sheen for bunny bowtie / hair ribbons)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        height[y * size + x] = 0.5 + Math.sin(y * 1.4) * 0.08;
      }
    }
    rCtx.fillStyle = 'rgb(174,174,174)';
    rCtx.fillRect(0, 0, size, size);
  }

  const normalStrength =
    kind === 'sherpa'
      ? 2.2
      : kind === 'knit'
        ? 2.6
        : kind === 'velboa'
          ? 1.85
          : kind === 'plaid'
            ? 1.1
            : 0.55;
  const normalCanvas = heightfieldToNormalCanvas(height, size, normalStrength);

  const repeat = kind === 'velboa' ? 1.25 : kind === 'sherpa' ? 1.45 : kind === 'satin' ? 2 : 1;

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeat, repeat);
  map.anisotropy = 8;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(repeat, repeat);
  normalMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repeat, repeat);

  const bundle: FabricTextureBundle = { map, normalMap, roughnessMap };
  fabricCache.set(kind, bundle);
  return bundle;
}

/**
 * Generates a realistic warm-neutral Japanese arcade showroom HDRI environment (PMREM)
 * so brushed stainless claw prongs gleam naturally while plush fabrics stay warm and soft.
 */
export function createArcadeEnvironment(
  renderer: THREE.WebGLRenderer
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0xcad9ec);

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(40, 24, 16),
    new THREE.MeshBasicMaterial({
      color: 0xd6e1ee,
      side: THREE.BackSide,
    })
  );
  envScene.add(dome);

  // Deeper warm slate lower hemisphere so stainless chrome prongs have rich real-world dark/bright contrast bands
  const envFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 60),
    new THREE.MeshBasicMaterial({ color: 0x3b4454 })
  );
  envFloor.position.set(0, -14, 0);
  envFloor.rotation.x = -Math.PI * 0.5;
  envScene.add(envFloor);

  // Warm-white showroom overhead LED softbox strips
  const panelMat = new THREE.MeshBasicMaterial({ color: 0xfffaf0 });
  for (const z of [-10, 8]) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(34, 8), panelMat);
    strip.position.set(0, 18, z);
    strip.rotation.x = Math.PI * 0.5;
    envScene.add(strip);
  }

  const leftPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 12),
    new THREE.MeshBasicMaterial({ color: 0xe6e0ff })
  );
  leftPanel.position.set(-22, 4, 0);
  leftPanel.rotation.y = Math.PI * 0.5;
  envScene.add(leftPanel);

  const rightPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 12),
    new THREE.MeshBasicMaterial({ color: 0xffe9cf })
  );
  rightPanel.position.set(22, 4, 0);
  rightPanel.rotation.y = -Math.PI * 0.5;
  envScene.add(rightPanel);

  // Soft mall glass front bounce light for realistic safety-bead eye catchlights
  const frontPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 10),
    new THREE.MeshBasicMaterial({ color: 0xfffaf4 })
  );
  frontPanel.position.set(0, 9, 22);
  frontPanel.rotation.y = Math.PI;
  envScene.add(frontPanel);

  const renderTarget = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return renderTarget.texture;
}

/**
 * Soft radial Ambient Occlusion / contact shadow disc placed beneath floor-resting plushies.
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
  grad.addColorStop(0, 'rgba(42, 38, 48, 0.48)');
  grad.addColorStop(0.45, 'rgba(48, 44, 56, 0.26)');
  grad.addColorStop(0.78, 'rgba(54, 50, 62, 0.08)');
  grad.addColorStop(1, 'rgba(54, 50, 62, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  cachedContactShadow = tex;
  return tex;
}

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
 * Realistic tactile plush & textile PBR material (velboa, sherpa, knit, plaid, satin).
 * Properly matte with velvet rim fuzz sheen and normal-mapped fibers — zero plastic shine!
 */
export function createPlushMaterial(
  hex: number,
  options: {
    fabric?: PlushFabricKind;
    sheenTint?: number;
    roughness?: number;
    normalScale?: number;
    emissive?: number;
    emissiveIntensity?: number;
  } = {}
): THREE.MeshPhysicalMaterial {
  const fabric: PlushFabricKind = options.fabric ?? 'velboa';
  const baseColor = new THREE.Color(hex);
  const sheenColor =
    options.sheenTint !== undefined
      ? new THREE.Color(options.sheenTint)
      : baseColor.clone().lerp(new THREE.Color(0xfffaf2), 0.54);
  const bundle = getPlushFabricTextures(fabric);

  const nScale =
    options.normalScale ??
    (fabric === 'sherpa'
      ? 0.92
      : fabric === 'knit'
        ? 0.85
        : fabric === 'velboa'
          ? 0.88
          : fabric === 'plaid'
            ? 0.45
            : 0.25);

  const material = new THREE.MeshPhysicalMaterial({
    color: baseColor,
    map: bundle.map,
    normalMap: bundle.normalMap,
    normalScale: new THREE.Vector2(nScale, nScale),
    roughness: options.roughness ?? (fabric === 'satin' ? 0.58 : 1.0),
    roughnessMap: bundle.roughnessMap,
    metalness: 0.0,
    sheen: fabric === 'satin' ? 0.65 : 1.0,
    sheenRoughness: fabric === 'sherpa' ? 0.78 : fabric === 'satin' ? 0.35 : 0.68,
    sheenColor,
    envMapIntensity: fabric === 'satin' ? 0.64 : 0.24,
    emissive:
      options.emissive !== undefined
        ? new THREE.Color(options.emissive)
        : new THREE.Color(0x000000),
    emissiveIntensity: options.emissiveIntensity ?? 0,
  });

  if (fabric === 'sherpa' || fabric === 'velboa') {
    // Backlit fibres at grazing angles, broken up by the same combed nap as the
    // surface. Use view-space normals so instancing and head tracking both work.
    material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `float grazing = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
         outgoingLight += grazing * grazing * (0.065 + 0.22 * diffuseColor.rgb) * vec3(1., .89, .8);
         #include <opaque_fragment>`
      );
    };
  }
  return material;
}

/**
 * Realistic woven satin cloth tush-tag texture (like the little white sewn label on real plush toys!).
 */
export function getTushTagTexture(): THREE.CanvasTexture {
  if (cachedTushTagTex) return cachedTushTagTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#faf7f2';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#e2dbd0';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 120, 120);
  ctx.fillStyle = '#998e82';
  ctx.font = 'bold 18px -apple-system, sans-serif';
  ctx.fillText('FLUFFY', 24, 48);
  ctx.fillStyle = '#b4aaa0';
  ctx.fillRect(22, 64, 84, 5);
  ctx.fillRect(22, 80, 68, 5);
  ctx.fillRect(22, 96, 54, 5);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedTushTagTex = tex;
  return tex;
}

/**
 * Realistic glossy black/espresso glass safety-bead plush eye with subtle embroidered socket
 * and natural studio reflection (far more realistic than oversized flat anime stickers!).
 */
export function createBeadEye(radius = 0.165, beadHex = 0x161212): THREE.Group {
  const g = new THREE.Group();
  radius *= 1.2;

  // Subtle recessed dark-thread socket rim around the glass bead
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x3b312d,
    roughness: 0.94,
    metalness: 0.0,
  });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.92, radius * 0.14, 8, 16), rimMat);
  rim.position.z = -radius * 0.04;
  g.add(rim);

  // Domed polished resin/glass safety-bead eye
  const beadMat = new THREE.MeshPhysicalMaterial({
    color: beadHex,
    roughness: 0.14,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.09,
    envMapIntensity: 0.55,
  });
  // Warm bounce at the base of the dark resin, opposite the white catchlight.
  beadMat.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `outgoingLight += vec3(.062, .021, .009) * smoothstep(.08, .76, -normal.y);
       #include <opaque_fragment>`
    );
  };
  const bead = new THREE.Mesh(new THREE.SphereGeometry(radius, 18, 14), beadMat);
  bead.scale.set(0.96, 1.04, 0.68);
  g.add(bead);

  // Delicate natural pin-point softbox catchlight
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xfffdf8, toneMapped: false });
  const glint = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.288, 8, 6), glintMat);
  glint.scale.set(1.0, 1.12, 0.45);
  glint.position.set(-radius * 0.28, radius * 0.28, radius * 0.6);
  const bounce = glint.clone();
  bounce.scale.multiplyScalar(0.48);
  bounce.position.set(radius * 0.32, -radius * 0.32, radius * 0.62);
  g.add(glint, bounce);

  return g;
}

/**
 * Original Fluffyland cozy pastel terrazzo / diamond-tile arcade deck texture.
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
    baseA: '#eef3f8',
    baseB: '#f9fbfe',
    tileTint: 'rgba(130, 165, 206, 0.09)',
    gridLine: 'rgba(148, 174, 206, 0.24)',
    ringColor: 'rgba(118, 158, 212, 0.28)',
    goldColor: 'rgba(222, 180, 96, 0.52)',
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
  ctx.lineWidth = 2.0;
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

  // Subtle decorative terrazzo pastel speckles
  const rand = makeRng(88421);
  const speckColors = [
    'rgba(232, 186, 172, 0.25)',
    'rgba(168, 198, 232, 0.26)',
    'rgba(238, 214, 156, 0.26)',
    'rgba(174, 216, 196, 0.24)',
  ];
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = speckColors[i % speckColors.length];
    ctx.beginPath();
    ctx.arc(rand() * w, rand() * h, 2 + rand() * 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Original Fluffyland soft scalloped medallion & cute plush paw emblem
  const cx = w * 0.54;
  const cy = h * 0.55;
  ctx.save();
  ctx.translate(cx, cy);

  ctx.strokeStyle = palette.goldColor;
  ctx.lineWidth = 4;
  ctx.setLineDash([14, 10]);
  ctx.beginPath();
  ctx.arc(0, 0, 215, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = palette.ringColor;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(0, 0, 188, 0, Math.PI * 2);
  ctx.stroke();

  // Original cute plush paw pad motif in center
  ctx.fillStyle = palette.ringColor;
  ctx.beginPath();
  ctx.ellipse(0, 26, 48, 38, 0, 0, Math.PI * 2);
  ctx.fill();
  const toes: Array<[number, number, number]> = [
    [-46, -24, -0.35],
    [-16, -42, -0.1],
    [16, -42, 0.1],
    [46, -24, 0.35],
  ];
  for (const [tx, ty, rot] of toes) {
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.ellipse(0, 0, 16, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Enhances a loaded backdrop mural image with gentle showcase contrast so foreground plushies pop clearly.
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

  ctx.filter = 'contrast(1.06) saturate(1.10) brightness(0.96)';
  ctx.drawImage(img, 0, 0, w, h);
  ctx.filter = 'none';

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
 * Original Fluffyland Japanese arcade decal for the transparent acrylic prize chute.
 */
export function createChuteBadgeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 176;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 512, 176);

  const grad = ctx.createLinearGradient(0, 12, 512, 164);
  grad.addColorStop(0, '#e3646c');
  grad.addColorStop(1, '#f08a6c');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(10, 12, 492, 152, 24);
  ctx.fill();

  ctx.strokeStyle = '#fff3cf';
  ctx.lineWidth = 6;
  ctx.stroke();

  // Original cute cream plush-paw badge emblem on left
  ctx.save();
  ctx.translate(76, 88);
  ctx.fillStyle = '#fff9ee';
  ctx.beginPath();
  ctx.arc(0, 0, 36, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e3646c';
  ctx.beginPath();
  ctx.ellipse(0, 8, 15, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  for (const [tx, ty] of [
    [-14, -9],
    [-5, -16],
    [5, -16],
    [14, -9],
  ]) {
    ctx.beginPath();
    ctx.arc(tx, ty, 5.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const drawLabel = () => {
    ctx.fillStyle = grad;
    ctx.fillRect(124, 28, 356, 118);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.fillText(t('chuteLabel'), 132, 82, 344);
    ctx.fillStyle = '#fff5cf';
    ctx.font = '600 26px system-ui, sans-serif';
    ctx.fillText(t('chuteHint'), 134, 128, 342);
    tex.needsUpdate = true;
  };
  drawLabel();
  const unsubscribe = subscribeLocale(drawLabel);
  tex.addEventListener('dispose', unsubscribe);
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
