import * as THREE from 'three';
import { POKEMON_CAST, createPokemonPlushie } from '../scene/PokemonPlushies';

// Precomputed LUT converting 8-bit linear WebGLRenderTarget bytes -> natural sRGB bytes
// Balanced exposure (0.94) preserves warm tan/cream contrast on Rowlet & Oshawott without washout!
const LINEAR_TO_SRGB_LUT = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  const lin = (i / 255) * 0.94;
  const mapped = (lin * (2.51 * lin + 0.03)) / (lin * (2.43 * lin + 0.59) + 0.14);
  const clamped = Math.max(0, Math.min(1, mapped));
  const srgb =
    clamped <= 0.0031308
      ? clamped * 12.92
      : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  LINEAR_TO_SRGB_LUT[i] = Math.round(Math.max(0, Math.min(1, srgb)) * 255);
}

/**
 * Renders crisp studio-lit 3D portrait PNG data URLs for all 9 sculpted Pokémon plushies
 * using a single offscreen WebGLRenderTarget on the existing renderer (zero extra WebGL contexts!).
 * Uses 2x SSAA (384x384 -> 192x192) with samples: 0 to avoid WebGL2 MSAA readback quirks
 * and applies ACES Filmic + linear-to-sRGB encoding so portraits match the main cabinet vibrancy.
 */
export function renderPokemonPortraits(
  renderer: THREE.WebGLRenderer,
  environment: THREE.Texture | null
): Map<string, string> {
  const portraits = new Map<string, string>();
  const ssSize = 384;
  const outSize = 192;

  const rt = new THREE.WebGLRenderTarget(ssSize, ssSize, {
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    samples: 0,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const studioScene = new THREE.Scene();
  studioScene.environment = environment;
  studioScene.environmentIntensity = 0.52;

  const hemi = new THREE.HemisphereLight(0xfffcf5, 0x9bb6d8, 0.82);
  const key = new THREE.DirectionalLight(0xfff7ea, 1.18);
  key.position.set(4.5, 8.5, 9.0);
  const fill = new THREE.DirectionalLight(0xdcebff, 0.42);
  fill.position.set(-6, 3, 7);
  const rim = new THREE.DirectionalLight(0xc2e2ff, 0.52);
  rim.position.set(-4, 5, -6);
  studioScene.add(hemi, key, fill, rim);

  const cam = new THREE.PerspectiveCamera(30, 1, 0.5, 40);

  const pixelBuffer = new Uint8Array(ssSize * ssSize * 4);
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = ssSize;
  srcCanvas.height = ssSize;
  const srcCtx = srcCanvas.getContext('2d')!;
  const imgData = srcCtx.createImageData(ssSize, ssSize);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outSize;
  outCanvas.height = outSize;
  const outCtx = outCanvas.getContext('2d')!;
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';

  const prevTarget = renderer.getRenderTarget();
  const prevClearAlpha = renderer.getClearAlpha();
  const prevClearColor = new THREE.Color();
  renderer.getClearColor(prevClearColor);

  for (const meta of POKEMON_CAST) {
    const plush = createPokemonPlushie(meta.id);
    // Remove ground contact shadow disc from portrait cutout
    const shadow = plush.getObjectByName('contact-shadow');
    if (shadow) plush.remove(shadow);

    // Flattering subtle 3/4 portrait pose per character
    if (meta.id === 'cyndaquil') {
      plush.rotation.y = 0.52;
    } else if (meta.id === 'mew') {
      plush.rotation.y = -0.24;
    } else {
      plush.rotation.y = -0.18;
    }
    studioScene.add(plush);
    plush.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(plush);
    const center = new THREE.Vector3();
    const boxSize = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(boxSize);

    const maxDim = Math.max(boxSize.x, boxSize.y, boxSize.z);
    const dist =
      (maxDim * 0.54) / Math.tan((cam.fov * Math.PI) / 360) + maxDim * 0.44;

    cam.position.set(center.x, center.y + boxSize.y * 0.14, center.z + dist);
    cam.lookAt(center.x, center.y - boxSize.y * 0.02, center.z);
    cam.updateProjectionMatrix();

    // Explicitly re-bind and clear target on every iteration
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    renderer.render(studioScene, cam);
    renderer.readRenderTargetPixels(rt, 0, 0, ssSize, ssSize, pixelBuffer);

    // Flip Y (WebGL bottom-up -> Canvas top-down) and convert linear RGB -> ACES sRGB
    const dst = imgData.data;
    for (let row = 0; row < ssSize; row++) {
      const srcRowOffset = (ssSize - 1 - row) * ssSize * 4;
      const dstRowOffset = row * ssSize * 4;
      for (let col = 0; col < ssSize; col++) {
        const sIdx = srcRowOffset + col * 4;
        const dIdx = dstRowOffset + col * 4;
        const a = pixelBuffer[sIdx + 3];
        if (a === 0) {
          dst[dIdx] = 0;
          dst[dIdx + 1] = 0;
          dst[dIdx + 2] = 0;
          dst[dIdx + 3] = 0;
        } else {
          dst[dIdx] = LINEAR_TO_SRGB_LUT[pixelBuffer[sIdx]];
          dst[dIdx + 1] = LINEAR_TO_SRGB_LUT[pixelBuffer[sIdx + 1]];
          dst[dIdx + 2] = LINEAR_TO_SRGB_LUT[pixelBuffer[sIdx + 2]];
          dst[dIdx + 3] = a;
        }
      }
    }

    srcCtx.putImageData(imgData, 0, 0);
    outCtx.clearRect(0, 0, outSize, outSize);
    outCtx.drawImage(srcCanvas, 0, 0, outSize, outSize);
    portraits.set(meta.id, outCanvas.toDataURL('image/png'));

    studioScene.remove(plush);
  }

  // Restore main renderer state cleanly
  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevClearColor, prevClearAlpha);
  rt.dispose();

  return portraits;
}
