import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { PlushSpeciesId } from '../physics/PhysicsConfig';
import {
  createBeadEye,
  createContactShadowMesh,
  createPlushMaterial,
  getTushTagTexture,
} from './PlushMaterials';

export type PlushRarity = 'common' | 'rare' | 'legendary';

export interface FluffylandPlushMeta {
  id: PlushSpeciesId;
  collectionNo: string;
  nameCn: string;
  nameEn: string;
  plushTitle: string;
  plushTitleEn: string;
  rarity: PlushRarity;
  fabricLabel: string;
  fabricLabelEn: string;
  accentHex: string;
  weightLabel: string;
  weightLabelEn: string;
  voiceLine: string;
  voiceLineEn: string;
}

export interface FluffylandPlushInstance {
  group: THREE.Group;
  meta: FluffylandPlushMeta;
  baseY: number;
}

let cachedTushTagMat: THREE.MeshStandardMaterial | null = null;
let cachedStitchMat: THREE.MeshStandardMaterial | null = null;
let cachedBrassMat: THREE.MeshStandardMaterial | null = null;

function getTushTagMaterial(): THREE.MeshStandardMaterial {
  if (!cachedTushTagMat) {
    cachedTushTagMat = new THREE.MeshStandardMaterial({
      map: getTushTagTexture(),
      roughness: 0.56,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
  }
  return cachedTushTagMat;
}

function getStitchMaterial(): THREE.MeshStandardMaterial {
  if (!cachedStitchMat) {
    cachedStitchMat = new THREE.MeshStandardMaterial({
      color: 0x2c201b,
      roughness: 0.92,
      metalness: 0.0,
    });
  }
  return cachedStitchMat;
}

function getBrassMaterial(): THREE.MeshStandardMaterial {
  if (!cachedBrassMat) {
    cachedBrassMat = new THREE.MeshStandardMaterial({
      color: 0xe3bd64,
      roughness: 0.26,
      metalness: 0.84,
    });
  }
  return cachedBrassMat;
}

function enableShadows(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.name !== 'contact-shadow') {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
}

function addBaseShadow(g: THREE.Group, rx: number, rz = rx, opacity = 0.84): void {
  const shadow = createContactShadowMesh(rx, rz, opacity);
  shadow.name = 'contact-shadow';
  g.add(shadow);
}

/**
 * Applies organic soft-stuffed plush deformation to a base geometry:
 * - gentle lower belly fullness (cotton stuffing settling under gravity)
 * - subtle sewn panel seam tuck along side/center seams
 * - faint organic fiber plumpness so no plushie ever looks like a rigid CAD sphere!
 */
function softenPlushGeometry<T extends THREE.BufferGeometry>(
  geo: T,
  opts: {
    pearBulge?: number;
    seamTuck?: number;
    flattenBottom?: number;
    plumpSeed?: number;
  } = {}
): T {
  const pear = opts.pearBulge ?? 0.06;
  const seam = opts.seamTuck ?? 0.018;
  const flatBot = opts.flattenBottom ?? 0.06;
  const seed = opts.plumpSeed ?? 1.0;

  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  if (!bb) return geo;
  const minY = bb.min.y;
  const maxY = bb.max.y;
  const spanY = Math.max(0.001, maxY - minY);
  const pos = geo.getAttribute('position');
  if (!pos) return geo;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const ny = ((y - minY) / spanY) * 2 - 1; // -1 at bottom, +1 at top

    // Subtle pear-shaped lower cotton fullness
    const radialScale = 1 + pear * (0.35 - ny * 0.65) * (1 - ny * ny * 0.45);
    x *= radialScale;
    z *= radialScale;

    // Gentle flattening right at the sitting base
    if (ny < -0.55 && flatBot > 0) {
      const t = (-0.55 - ny) / 0.45;
      y += t * t * flatBot * spanY;
    }

    // Subtle left/right + center stitched plush panel tuck
    if (seam > 0) {
      const rXZ = Math.hypot(x, z);
      if (rXZ > 0.05) {
        const ang = Math.atan2(x, z);
        const tuck = 1 - seam * Math.pow(Math.abs(Math.cos(ang * 2)), 6);
        x *= tuck;
        z *= tuck;
      }
    }

    // Very subtle low-frequency organic stuffing dimple
    const lump =
      1 +
      0.014 *
        Math.sin(x * 3.1 + seed) *
        Math.cos(y * 2.9 - seed * 0.7) *
        Math.sin(z * 2.7 + seed * 1.3);
    x *= lump;
    y *= lump;
    z *= lump;

    pos.setXYZ(i, x, y, z);
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Adds a realistic gently curved woven satin "FLUFFY" cloth tush-tag sewn to the plushie's lower hip/back.
 */
function addPlushTushTag(
  parent: THREE.Group,
  pos: [number, number, number],
  rot: [number, number, number]
): void {
  const geo = new THREE.PlaneGeometry(0.32, 0.42, 4, 4);
  const p = geo.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const px = p.getX(i);
    const py = p.getY(i);
    // Slight realistic folded fabric curl
    p.setZ(i, Math.sin((px + 0.16) * 5.0) * 0.035 + Math.cos(py * 4.0) * 0.015);
  }
  p.needsUpdate = true;
  geo.computeVertexNormals();

  const tag = new THREE.Mesh(geo, getTushTagMaterial());
  // Offset slightly outward along local back normal so sewn cloth tags never clip curved plush seams
  tag.position.set(pos[0], pos[1], pos[2] - 0.11);
  tag.rotation.set(rot[0], rot[1] + 0.16, rot[2]);
  parent.add(tag);
}

// Trace the curved fabric once, when the species prototype is built. A flat
// smile can disappear into a stuffed muzzle or float above it at the sides.
function sewLine(
  group: THREE.Group,
  fabric: THREE.Mesh[],
  points: [number, number][],
  radius: number
): void {
  const ray = new THREE.Raycaster();
  ray.ray.direction.set(0, 0, -1);
  for (const panel of fabric) panel.updateMatrixWorld();
  const path = points.map(([x, y]) => {
    ray.ray.origin.set(x, y, 5);
    const { point } = ray.intersectObjects(fabric, false)[0];
    point.z += radius * 0.38;
    return point;
  });
  const curve = new THREE.CatmullRomCurve3(path);
  const geo = new THREE.TubeGeometry(curve, points.length * 2, radius, 6);
  group.add(new THREE.Mesh(geo, getStitchMaterial()));
}

function sewSmile(
  group: THREE.Group,
  face: THREE.Mesh,
  y: number,
  width: number,
  stem: number,
  radius = 0.032
): void {
  sewLine(group, [face], [[0, y + stem], [0, y]], radius * 0.82);
  for (const sign of [-1, 1]) {
    const x = sign * width;
    sewLine(group, [face], [[0, y], [x * 0.43, y - 0.08], [x * 0.8, y - 0.075], [x, y]], radius);
  }
}

// Pad dimensions are in the foot's local frame so toes follow each foot's
// angle, including the foreshortening on an upturned paw.
function addPawPrint(foot: THREE.Mesh<THREE.SphereGeometry>, fabric: THREE.Material): void {
  const r = foot.geometry.parameters.radius;
  const pad = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 7), fabric);
  pad.scale.set(0.43, 0.34, 0.16);
  pad.position.set(0, -r * 0.22, r * 0.9);
  foot.add(pad);
  for (const i of [-1, 0, 1]) {
    const toe = new THREE.Mesh(new THREE.SphereGeometry(r, 7, 5), fabric);
    toe.scale.set(0.146, 0.185, 0.12);
    toe.position.set(i * r * 0.35, (i ? 0.26 : 0.4) * r, 0.89 * r);
    toe.rotation.z = -i * 0.38;
    foot.add(toe);
  }
}

// Broad stuffed bases taper to softly rounded tips. The liner follows
// the same panel outline, inset flush with the front of the ear.
function makePointedEar(outer: THREE.Material, inner: THREE.Material): THREE.Group {
  const geo = new THREE.SphereGeometry(1, 12, 9);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const taper = 1 - pos.getY(i) * 0.65;
    pos.setX(i, pos.getX(i) * taper);
    pos.setZ(i, pos.getZ(i) * (0.55 + taper * 0.45));
  }
  geo.computeVertexNormals();
  const ear = new THREE.Group();
  const shell = new THREE.Mesh(geo, outer);
  shell.scale.set(0.35, 0.51, 0.24);
  const lining = new THREE.Mesh(geo, inner);
  lining.scale.set(0.218, 0.316, 0.09);
  lining.position.set(0, 0.02, 0.196);
  ear.add(shell, lining);
  return ear;
}

/**
 * Embroidered dark-brown/pink oval plush nose.
 */
function createEmbroideredNose(
  rx = 0.13,
  ry = 0.095,
  rz = 0.085,
  hex = 0x3a241d
): THREE.Mesh {
  const mat = createPlushMaterial(hex, { fabric: 'satin', roughness: 0.92 });
  const geo = new THREE.SphereGeometry(1, 14, 10);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    pos.setX(i, pos.getX(i) * (1 + 0.37 * pos.getY(i)));
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.scale.set(rx, ry, rz);
  return mesh;
}

/**
 * 1. 蜂蜜小熊 (Honey Bear) — Warm honey-butter velboa teddy bear with caramel inner ears/paw pads,
 * creamy plush muzzle, glossy glass safety-bead eyes, and a crimson V-ribbed knitted wool scarf!
 */
function buildHoneyBear(): THREE.Group {
  const g = new THREE.Group();
  const honey = createPlushMaterial(0xffad4a, {
    fabric: 'velboa',
    sheenTint: 0xfff3d4,
  });
  const cream = createPlushMaterial(0xfbf1dc, {
    fabric: 'velboa',
    sheenTint: 0xffffff,
  });
  const caramel = createPlushMaterial(0xb37442, {
    fabric: 'velboa',
    sheenTint: 0xe6be94,
  });
  const blush = createPlushMaterial(0xef9c94, {
    fabric: 'velboa',
    sheenTint: 0xffd7d2,
  });
  const scarfRed = createPlushMaterial(0xc63f47, {
    fabric: 'knit',
    sheenTint: 0xf4a0a4,
  });

  addBaseShadow(g, 1.65, 1.58, 0.85);

  const body = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.38, 26, 20), {
      pearBulge: 0.09,
      seamTuck: 0.022,
      flattenBottom: 0.08,
      plumpSeed: 1.1,
    }),
    honey
  );
  body.scale.set(1.0, 1, 0.92);
  body.position.set(0, 1.38, 0);
  g.add(body);

  const bellyPatch = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(0.92, 20, 16), { pearBulge: 0.05 }),
    cream
  );
  bellyPatch.scale.set(0.95, 0.98, 0.45);
  bellyPatch.position.set(0, 1.28, 1.02);
  g.add(bellyPatch);

  const head = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.28, 26, 20), {
      pearBulge: 0.05,
      seamTuck: 0.02,
      flattenBottom: 0.02,
      plumpSeed: 2.3,
    }),
    honey
  );
  head.scale.set(1.14, 1.0, 0.98);
  head.position.set(0, 2.94, 0.08);
  g.add(head);

  // Soft plush teddy muzzle
  const muzzle = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(0.56, 18, 14), { pearBulge: 0.04 }),
    cream
  );
  muzzle.scale.set(1.14, 0.82, 0.78);
  muzzle.position.set(0, 2.74, 1.08);
  g.add(muzzle);

  // Round bear ears with warm caramel inner felt
  for (const sign of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.46, 16, 14), honey);
    ear.scale.set(1.1, 1.04, 0.74);
    ear.position.set(sign * 0.96, 3.88, -0.02);
    g.add(ear);

    const inner = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 10), caramel);
    inner.scale.set(1.03, 0.96, 0.5);
    inner.position.set(sign * 1.045, 3.99, 0.23);
    g.add(inner);
  }

  // Glossy glass safety-bead eyes + blush cheeks
  for (const sign of [-1, 1]) {
    const eye = createBeadEye(0.155, 0x161110);
    eye.position.set(sign * 0.57, 3.1, 1.24);
    eye.rotation.y = sign * 0.24;
    g.add(eye);

    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), blush);
    cheek.rotation.y = sign * 0.55;
    cheek.scale.set(1.28, 0.68, 0.35);
    cheek.position.set(sign * 0.86, 2.79, 1.095);
    g.add(cheek);
  }

  const nose = createEmbroideredNose(0.15, 0.11, 0.09, 0x3b2319);
  nose.position.set(0, 2.92, 1.5);
  g.add(nose);

  sewSmile(g, muzzle, 2.72, 0.235, 0.13);

  // Crimson V-ribbed knitted wool scarf wrapping neck + dangling ends
  const scarfRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.015, 0.24, 12, 32),
    scarfRed
  );
  scarfRing.rotation.x = Math.PI * 0.52;
  scarfRing.position.set(0, 2.12, 0.08);
  g.add(scarfRing);

  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.245, 14, 10), scarfRed);
  knot.position.set(0.48, 2.05, 1.2);
  knot.scale.set(1.12, 0.94, 0.86);
  g.add(knot);

  // Contrast-knit bands are attached to the tails in their own local space.
  for (const sign of [-1, 1]) {
    const length = sign > 0 ? 0.65 : 0.45;
    const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.155, length, 4, 12), scarfRed);
    tail.scale.set(1.12, 1, 0.46);
    tail.position.set(0.48 + sign * 0.19, 1.93 - length / 2, sign > 0 ? 1.26 : 1.37);
    tail.rotation.set(-0.32, 0.22, sign * 0.28);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.159, 0.159, 0.085, 12, 1, true), cream);
    band.position.y = -length / 2 + 0.036;
    tail.add(band);
    g.add(tail);
  }

  // Stubby seated arms & feet with caramel paw pads
  for (const sign of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.58, 8, 12), honey);
    arm.position.set(sign * 1.18, 1.64, 0.62);
    arm.rotation.set(-0.55, 0, sign * 0.48);
    g.add(arm);

    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.46, 16, 12), honey);
    foot.scale.set(0.92, 0.72, 1.28);
    foot.position.set(sign * 0.78, 0.42, 0.94);
    foot.rotation.y = sign * 0.22;
    g.add(foot);

    addPawPrint(foot, caramel);
  }

  const tail = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), honey);
  tail.position.set(0, 0.78, -1.32);
  g.add(tail);

  addPlushTushTag(g, [-1.14, 0.76, -0.78], [0.18, -0.82, 0.24]);
  enableShadows(g);
  return g;
}

/**
 * 2. 奶油垂耳兔 (Cream Lop Bunny) — Cozy curly lamb-wool sherpa lop-eared bunny with
 * soft drooping rose-lined ears, sakura-pink satin ribbon bowtie, and round cotton puff tail!
 */
function buildCreamBunny(): THREE.Group {
  const g = new THREE.Group();
  const sherpa = createPlushMaterial(0xfff9f6, {
    fabric: 'sherpa',
    sheenTint: 0xffffff,
  });
  const earPink = createPlushMaterial(0xfa94ac, {
    fabric: 'velboa',
    sheenTint: 0xffe4e9,
  });
  const ribbon = createPlushMaterial(0xed507c, {
    fabric: 'satin',
    sheenTint: 0xffd4df,
  });
  const blush = createPlushMaterial(0xf4a8b4, {
    fabric: 'velboa',
    sheenTint: 0xffe0e6,
  });

  addBaseShadow(g, 1.62, 1.56, 0.84);

  const body = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.34, 26, 20), {
      pearBulge: 0.1,
      seamTuck: 0.02,
      flattenBottom: 0.08,
      plumpSeed: 3.4,
    }),
    sherpa
  );
  body.scale.set(0.98, 1.0, 0.94);
  body.position.set(0, 1.36, 0);
  g.add(body);

  const head = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.22, 26, 20), {
      pearBulge: 0.05,
      seamTuck: 0.018,
      plumpSeed: 4.1,
    }),
    sherpa
  );
  head.scale.set(1.13, 1.02, 1.0);
  head.position.set(0, 2.9, 0.1);
  g.add(head);

  // Soft drooping lop-bunny ears framing cheeks (totally unique silhouette!)
  for (const sign of [-1, 1]) {
    const earGrp = new THREE.Group();
    earGrp.position.set(sign * 1.07, 3.24, 0.13);
    earGrp.rotation.set(-0.16, sign * 0.22, sign < 0 ? -0.19 : 0.1);

    const earOut = new THREE.Mesh(
      softenPlushGeometry(new THREE.CapsuleGeometry(0.36, 1.15, 8, 14), {
        pearBulge: 0.12,
        seamTuck: 0.01,
      }),
      sherpa
    );
    earOut.scale.set(1.13, 1.07, 0.72);
    earOut.position.set(sign * 0.16, -0.68, 0);
    earGrp.add(earOut);

    const earIn = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.22, 0.84, 6, 10),
      earPink
    );
    earIn.scale.set(1.06, 1.08, 0.42);
    earIn.position.set(sign * 0.16, -0.7, 0.24);
    earGrp.add(earIn);
    g.add(earGrp);
  }

  for (const sign of [-1, 1]) {
    const eye = createBeadEye(0.155, 0x201516);
    eye.position.set(sign * 0.54, 3.02, 1.225);
    eye.rotation.y = sign * 0.24;
    g.add(eye);

    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), blush);
    cheek.rotation.y = sign * 0.55;
    cheek.scale.set(1.26, 0.65, 0.35);
    cheek.position.set(sign * 0.8, 2.74, 1.115);
    g.add(cheek);
  }

  // Felt blossom tucked against the left ear.
  const blossom = new THREE.Group();
  blossom.position.set(-0.93, 3.58, 0.72);
  blossom.rotation.set(-0.4, -0.55, 0.23);
  for (let i = 0; i < 5; i++) {
    const angle = i * Math.PI * 2 / 5;
    const petal = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), earPink);
    petal.scale.set(0.92, 1.3, 0.65);
    petal.position.set(-0.147 * Math.sin(angle), 0.147 * Math.cos(angle), 0);
    petal.rotation.z = angle;
    blossom.add(petal);
  }
  const heart = new THREE.Mesh(new THREE.SphereGeometry(0.105, 8, 6), sherpa);
  heart.position.z = 0.056;
  blossom.add(heart);
  g.add(blossom);

  const nose = createEmbroideredNose(0.12, 0.093, 0.075, 0xe57288);
  nose.position.set(0, 2.86, 1.32);
  g.add(nose);

  sewSmile(g, head, 2.74, 0.196, 0.085, 0.029);

  // Sakura-pink satin ribbon bowtie at throat
  const bowCenter = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), ribbon);
  bowCenter.scale.set(1.06, 0.94, 1.05);
  bowCenter.position.set(0, 2.02, 1.145);
  g.add(bowCenter);

  for (const sign of [-1, 1]) {
    // Pinch the satin where it gathers into the centre knot.
    const loop = new THREE.Mesh(new THREE.SphereGeometry(0.33, 16, 12), ribbon);
    const pos = loop.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const u = (1 + sign * pos.getX(i) / 0.33) / 2;
      const fold = Math.exp(-Math.pow(pos.getY(i) / 0.077, 2));
      pos.setZ(i, pos.getZ(i) * (1 - 0.65 * fold * (1 - u)));
      pos.setY(i, pos.getY(i) * (0.27 + 1.15 * u));
    }
    loop.geometry.computeVertexNormals();
    loop.scale.set(1.26, 1, 0.55);
    loop.position.set(sign * 0.36, 2.06, 1.025);
    loop.rotation.set(0.08, sign * 0.3, sign * 0.13);
    g.add(loop);

    const streamer = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.085, 0.36, 6, 8),
      ribbon
    );
    streamer.scale.set(1.4, 1.16, 0.42);
    streamer.position.set(sign * 0.2, 1.72, 1.213);
    streamer.rotation.set(-0.36, 0, sign * 0.46);
    g.add(streamer);
  }

  for (const sign of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.56, 8, 12), sherpa);
    arm.position.set(sign * 1.1, 1.62, 0.62);
    arm.rotation.set(-0.52, 0, sign * 0.46);
    g.add(arm);

    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 12), sherpa);
    foot.scale.set(0.86, 0.68, 1.38);
    foot.position.set(sign * 0.72, 0.38, 0.94);
    foot.rotation.y = sign * 0.2;
    g.add(foot);

    addPawPrint(foot, earPink);
  }

  // Big round fluffy cotton-ball puff tail
  const puffTail = new THREE.Mesh(new THREE.SphereGeometry(0.46, 16, 14), sherpa);
  puffTail.position.set(0, 0.84, -1.36);
  g.add(puffTail);

  addPlushTushTag(g, [1.08, 0.74, -0.78], [0.16, 0.82, -0.22]);
  enableShadows(g);
  return g;
}

/**
 * 3. 蜜桃柴犬 (Peach Shiba) — Toasted peach-apricot velboa Shiba Inu with cream cheeks/eyebrow dots,
 * perky triangular ears, navy-cream woven tartan bandana, and plump curled doughnut tail!
 */
function buildPeachShiba(): THREE.Group {
  const g = new THREE.Group();
  const peach = createPlushMaterial(0xed8840, {
    fabric: 'velboa',
    sheenTint: 0xffdeb8,
  });
  const cream = createPlushMaterial(0xfcf4e4, {
    fabric: 'velboa',
    sheenTint: 0xffffff,
  });
  const bandana = createPlushMaterial(0x316bb7, {
    fabric: 'plaid',
    sheenTint: 0x9ab4e0,
  });
  const earInner = createPlushMaterial(0xf2d7bc, {
    fabric: 'velboa',
    sheenTint: 0xfff3e5,
  });

  addBaseShadow(g, 1.62, 1.58, 0.85);

  const body = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.34, 26, 20), {
      pearBulge: 0.08,
      seamTuck: 0.022,
      flattenBottom: 0.08,
      plumpSeed: 5.2,
    }),
    peach
  );
  body.scale.set(1.02, 1.02, 1.0);
  body.position.set(0, 1.36, -0.02);
  g.add(body);

  const chest = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(0.94, 20, 16), { pearBulge: 0.04 }),
    cream
  );
  chest.scale.set(0.96, 1.02, 0.56);
  chest.position.set(0, 1.36, 0.94);
  g.add(chest);

  const head = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.26, 26, 20), {
      pearBulge: 0.06,
      seamTuck: 0.02,
      plumpSeed: 6.1,
    }),
    peach
  );
  head.scale.set(1.14, 0.99, 0.98);
  head.position.set(0, 2.94, 0.12);
  g.add(head);

  // Cream lower-face cheeks & soft Shiba snout
  for (const sign of [-1, 1]) {
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 14), cream);
    cheek.scale.set(1.05, 0.78, 0.65);
    cheek.position.set(sign * 0.57, 2.66, 0.93);
    cheek.rotation.y = sign * 0.42;
    g.add(cheek);

    // Classic Shiba cream oval eyebrow dots!
    const brow = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), cream);
    brow.scale.set(1.15, 0.75, 0.45);
    brow.position.set(sign * 0.4, 3.44, 1.18);
    brow.rotation.z = -sign * 0.25;
    g.add(brow);
  }

  const snout = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(0.5, 18, 14), { pearBulge: 0.03 }),
    cream
  );
  snout.scale.set(1.02, 0.78, 1.05);
  snout.position.set(0, 2.74, 1.16);
  g.add(snout);

  // Perky plush Shiba triangle ears
  for (const sign of [-1, 1]) {
    const ear = makePointedEar(peach, earInner);
    ear.position.set(sign * 0.98, 3.92, 0.16);
    ear.rotation.set(0.08, sign * 0.17, -sign * 0.34);
    g.add(ear);
  }

  for (const sign of [-1, 1]) {
    const eye = createBeadEye(0.15, 0x161212);
    eye.position.set(sign * 0.55, 3.1, 1.255);
    eye.rotation.y = sign * 0.24;
    g.add(eye);
  }

  const nose = createEmbroideredNose(0.145, 0.105, 0.09, 0x221a18);
  nose.position.set(0, 2.9, 1.62);
  g.add(nose);

  sewSmile(g, snout, 2.73, 0.256, 0.1);

  // Woven navy-cream plaid bandana tied around neck with front triangle kerchief
  const bandanaNeck = new THREE.Mesh(
    new THREE.TorusGeometry(1.08, 0.21, 10, 28),
    bandana
  );
  bandanaNeck.rotation.x = Math.PI * 0.52;
  bandanaNeck.position.set(0, 2.12, 0.08);
  g.add(bandanaNeck);

  const kerchief = new THREE.ConeGeometry(0.68, 0.88, 4);
  kerchief.rotateY(Math.PI * 0.25);
  const bib = new THREE.Mesh(kerchief, bandana);
  bib.scale.set(1.34, 1, 0.23);
  bib.position.set(0, 1.76, 1.376);
  bib.rotation.set(-0.28, 0, Math.PI);
  g.add(bib);

  for (const sign of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.58, 8, 12), peach);
    arm.position.set(sign * 1.1, 1.62, 0.62);
    arm.rotation.set(-0.56, 0, sign * 0.45);
    g.add(arm);

    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.44, 14, 12), cream);
    foot.scale.set(0.88, 0.68, 1.32);
    foot.position.set(sign * 0.76, 0.38, 0.94);
    foot.rotation.y = sign * 0.22;
    g.add(foot);
  }

  // Plump curled Shiba doughnut tail in back
  const tail = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.24, 12, 18, Math.PI * 1.55),
    peach
  );
  tail.position.set(0, 1.24, -1.34);
  tail.rotation.set(0.2, Math.PI * 0.5, -0.35);
  g.add(tail);

  const tailTip = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 10), cream);
  tailTip.position.set(0, 1.62, -1.46);
  g.add(tailTip);

  addPlushTushTag(g, [-1.08, 0.74, -0.82], [0.16, -0.85, 0.24]);
  enableShadows(g);
  return g;
}

/**
 * 4. 草莓三花猫 (Berry Calico Cat) — Milk-cream velboa kitty with warm apricot & cocoa calico patches,
 * strawberry-red satin collar with brushed brass jingle bell, delicate stitched whiskers, and curled tail!
 */
function buildBerryCat(): THREE.Group {
  const g = new THREE.Group();
  const milk = createPlushMaterial(0xfaf3e8, {
    fabric: 'velboa',
    sheenTint: 0xffffff,
  });
  const apricot = createPlushMaterial(0xdf8d56, {
    fabric: 'velboa',
    sheenTint: 0xffd5b5,
  });
  const cocoa = createPlushMaterial(0x6c4c3f, {
    fabric: 'velboa',
    sheenTint: 0xb08f80,
  });
  const earPink = createPlushMaterial(0xf4b2bc, {
    fabric: 'velboa',
    sheenTint: 0xffe2e7,
  });
  const collarRed = createPlushMaterial(0xd84c5b, {
    fabric: 'satin',
    sheenTint: 0xffaab3,
  });

  addBaseShadow(g, 1.58, 1.56, 0.84);

  const body = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.3, 26, 20), {
      pearBulge: 0.09,
      seamTuck: 0.02,
      flattenBottom: 0.08,
      plumpSeed: 7.5,
    }),
    milk
  );
  body.scale.set(1.0, 1.03, 0.96);
  body.position.set(0, 1.34, 0);
  g.add(body);

  // Calico color patches on right hip and back
  const hipPatch = new THREE.Mesh(new THREE.SphereGeometry(0.76, 16, 14), apricot);
  hipPatch.scale.set(0.85, 0.95, 0.75);
  hipPatch.position.set(0.68, 1.18, -0.34);
  g.add(hipPatch);

  const backPatch = new THREE.Mesh(new THREE.SphereGeometry(0.68, 16, 14), cocoa);
  backPatch.scale.set(0.9, 0.85, 0.7);
  backPatch.position.set(-0.58, 1.48, -0.58);
  g.add(backPatch);

  const head = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.24, 26, 20), {
      pearBulge: 0.04,
      seamTuck: 0.018,
      plumpSeed: 8.2,
    }),
    milk
  );
  head.scale.set(1.11, 0.99, 0.98);
  head.position.set(0, 2.9, 0.1);
  g.add(head);

  // Calico forehead/brow patches (apricot on left, cocoa on right)
  const leftSpot = new THREE.Mesh(new THREE.SphereGeometry(0.68, 16, 14), apricot);
  leftSpot.scale.set(0.92, 0.73, 0.73);
  leftSpot.position.set(-0.64, 3.51, 0.64);
  g.add(leftSpot);

  const rightSpot = new THREE.Mesh(new THREE.SphereGeometry(0.56, 16, 14), cocoa);
  rightSpot.scale.set(0.94, 0.75, 0.76);
  rightSpot.position.set(0.7, 3.53, 0.67);
  g.add(rightSpot);

  // Pointed plush cat ears (left apricot, right cocoa!)
  for (const sign of [-1, 1]) {
    const ear = makePointedEar(sign < 0 ? apricot : cocoa, earPink);
    ear.position.set(sign * 1.015, 3.98, 0.24);
    ear.rotation.set(0.04, sign * 0.14, -sign * 0.3);
    g.add(ear);
  }

  for (const sign of [-1, 1]) {
    const eye = createBeadEye(0.155, 0x1a1514);
    eye.position.set(sign * 0.54, 3.03, 1.215);
    eye.rotation.y = sign * 0.22;
    g.add(eye);

    // Delicate stitched cat whiskers
    for (const wIdx of [-1, 1]) {
      sewLine(g, [head], [
        [sign * 0.73, 2.76 + wIdx * 0.06],
        [sign * 0.91, 2.76 + wIdx * 0.105],
        [sign * 1.09, 2.76 + wIdx * 0.15],
      ], 0.021);
    }
  }

  const nose = createEmbroideredNose(0.11, 0.08, 0.075, 0xe88394);
  nose.position.set(0, 2.86, 1.32);
  g.add(nose);

  sewSmile(g, head, 2.73, 0.213, 0.07, 0.029);

  // Strawberry-red collar + brushed brass jingle bell
  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.99, 0.16, 10, 24),
    collarRed
  );
  collar.rotation.x = Math.PI * 0.52;
  collar.position.set(0, 2.08, 0.08);
  g.add(collar);

  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), getBrassMaterial());
  bell.position.set(0, 1.9, 1.25);
  g.add(bell);

  const berry = new THREE.Mesh(new THREE.SphereGeometry(0.245, 14, 10), collarRed);
  berry.position.set(0, 1.63, 1.28);
  berry.scale.set(0.94, 1.12, 0.72);
  g.add(berry);
  for (const sign of [-1, 1]) {
    const seed = new THREE.Mesh(new THREE.SphereGeometry(0.037, 6, 5), milk);
    seed.position.set(sign * 0.09, 1.66, 1.435);
    g.add(seed);
  }

  for (const sign of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.54, 8, 12), milk);
    arm.position.set(sign * 1.06, 1.58, 0.6);
    arm.rotation.set(-0.52, 0, sign * 0.44);
    g.add(arm);

    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.41, 14, 12), milk);
    foot.scale.set(0.88, 0.66, 1.3);
    foot.position.set(sign * 0.72, 0.38, 0.9);
    foot.rotation.y = sign * 0.2;
    g.add(foot);
    addPawPrint(foot, earPink);
  }

  // Soft curving calico cat tail
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, 0.68, -1.16),
    new THREE.Vector3(0.75, 0.96, -1.52),
    new THREE.Vector3(1.18, 1.72, -1.18),
    new THREE.Vector3(1.06, 2.38, -0.78),
  ]);
  const tailMesh = new THREE.Mesh(
    new THREE.TubeGeometry(tailCurve, 16, 0.24, 10, false),
    apricot
  );
  g.add(tailMesh);
  const tailTip = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), cocoa);
  tailTip.position.set(1.06, 2.42, -0.76);
  g.add(tailTip);

  addPlushTushTag(g, [-1.04, 0.72, -0.78], [0.16, -0.82, 0.22]);
  enableShadows(g);
  return g;
}

/**
 * 5. 海盐企鹅 (Seasalt Penguin) — Misty pastel sea-salt blue baby penguin with snowy-cream
 * heart belly, buttercup-amber beak & webbed feet, and a cozy sage-mint knitted neck warmer!
 */
function buildSeasaltPenguin(): THREE.Group {
  const g = new THREE.Group();
  const seaBlue = createPlushMaterial(0x539dd6, {
    fabric: 'velboa',
    sheenTint: 0xd9eefb,
  });
  const cream = createPlushMaterial(0xf9f6ef, {
    fabric: 'velboa',
    sheenTint: 0xffffff,
  });
  const butter = createPlushMaterial(0xf0b454, {
    fabric: 'velboa',
    sheenTint: 0xffe4b3,
  });
  const mintKnit = createPlushMaterial(0x29b999, {
    fabric: 'knit',
    sheenTint: 0xcff0e5,
  });
  const blush = createPlushMaterial(0xf2a5ad, {
    fabric: 'velboa',
    sheenTint: 0xffd8dc,
  });

  addBaseShadow(g, 1.66, 1.6, 0.85);

  // Plump egg-shaped baby penguin body
  const body = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.48, 28, 22), {
      pearBulge: 0.12,
      seamTuck: 0.02,
      flattenBottom: 0.08,
      plumpSeed: 9.1,
    }),
    seaBlue
  );
  body.scale.set(1.02, 1.18, 0.96);
  body.position.set(0, 1.72, 0);
  g.add(body);

  // Cream belly + heart-shaped baby penguin face mask
  const belly = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.18, 22, 18), { pearBulge: 0.08 }),
    cream
  );
  belly.scale.set(0.94, 1.06, 0.52);
  belly.position.set(0, 1.48, 0.92);
  g.add(belly);

  const head = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.16, 24, 18), {
      pearBulge: 0.04,
      seamTuck: 0.016,
      plumpSeed: 10.4,
    }),
    seaBlue
  );
  head.scale.set(1.1, 1, 0.96);
  head.position.set(0, 2.98, 0.06);
  g.add(head);

  for (const sign of [-1, 1]) {
    const faceLobe = new THREE.Mesh(new THREE.SphereGeometry(0.66, 16, 14), cream);
    faceLobe.scale.set(1.04, 1.05, 0.68);
    faceLobe.position.set(sign * 0.36, 2.94, 0.751);
    g.add(faceLobe);
  }

  for (const sign of [-1, 1]) {
    const eye = createBeadEye(0.15, 0x161418);
    eye.position.set(sign * 0.5, 3.05, 1.16);
    eye.rotation.y = sign * 0.22;
    g.add(eye);

    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), blush);
    cheek.scale.set(1.15, 0.75, 0.35);
    cheek.position.set(sign * 0.76, 2.8, 1.1);
    cheek.rotation.y = sign * 0.44;
    g.add(cheek);
  }

  // Soft plump plush penguin beak
  const beak = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), butter);
  beak.scale.set(1.12, 0.51, 1.13);
  beak.position.set(0, 2.88, 1.24);
  const lowerBeak = new THREE.Mesh(new THREE.SphereGeometry(0.262, 14, 8), butter);
  lowerBeak.scale.set(1.04, 0.44, 1.22);
  lowerBeak.position.set(0, 2.731, 1.22);
  g.add(lowerBeak);
  g.add(beak);

  // Cozy sage-mint V-ribbed knitted neck warmer + cream pom-pom
  const muffler = new THREE.Mesh(
    new THREE.TorusGeometry(1.286, 0.219, 10, 32),
    mintKnit
  );
  muffler.rotation.set(Math.PI * 0.514, 0.045, 0);
  muffler.position.set(0, 2.26, 0.045);
  g.add(muffler);

  const pom = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), cream);
  pom.position.set(-0.635, 2.044, 1.39);
  g.add(pom);

  // Small pair of swept feathers on the crown.
  for (const sign of [-1, 1]) {
    const feather = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 7), seaBlue);
    feather.scale.set(0.84, sign > 0 ? 1.44 : 1.83, 0.86);
    feather.position.set(sign * 0.084, 4.093, 0.05);
    feather.rotation.z = -sign * 0.67 + 0.29;
    g.add(feather);
  }

  // Floppy penguin flipper wings
  for (const sign of [-1, 1]) {
    const wing = new THREE.Mesh(
      softenPlushGeometry(new THREE.CapsuleGeometry(0.28, 0.76, 8, 12), {
        pearBulge: 0.08,
      }),
      seaBlue
    );
    wing.scale.set(0.65, 1.0, 1.15);
    wing.position.set(sign * 1.44, 1.66, 0.14);
    wing.rotation.set(0.08, sign * 0.18, sign * 0.34);
    g.add(wing);

    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 12), butter);
    foot.scale.set(1.02, 0.48, 1.38);
    foot.position.set(sign * 0.68, 0.26, 0.82);
    foot.rotation.y = sign * 0.24;
    g.add(foot);
  }

  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.55, 12), seaBlue);
  tail.position.set(0, 0.64, -1.42);
  tail.rotation.x = -Math.PI * 0.44;
  g.add(tail);

  addPlushTushTag(g, [1.14, 0.72, -0.84], [0.16, 0.84, -0.22]);
  enableShadows(g);
  return g;
}

/**
 * 6. 柚子小鸭 (Yuzu Duckling) — Soft pastel yuzu-lemon velboa duckling with coral-tangerine
 * plush bill & webbed feet, little top feather curl, and mint checkered sailor collar!
 */
function buildYuzuDuck(): THREE.Group {
  const g = new THREE.Group();
  const yuzu = createPlushMaterial(0xffda51, {
    fabric: 'velboa',
    sheenTint: 0xfff8d6,
  });
  const billMat = createPlushMaterial(0xec8348, {
    fabric: 'velboa',
    sheenTint: 0xffcaa8,
  });
  const sailor = createPlushMaterial(0x64b396, {
    fabric: 'plaid',
    sheenTint: 0xbfe8d8,
  });
  const tieRed = createPlushMaterial(0xd9565c, {
    fabric: 'satin',
    sheenTint: 0xffb3b6,
  });
  const blush = createPlushMaterial(0xf49d8e, {
    fabric: 'velboa',
    sheenTint: 0xffd5cc,
  });

  addBaseShadow(g, 1.64, 1.58, 0.84);

  const body = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.42, 26, 20), {
      pearBulge: 0.11,
      seamTuck: 0.02,
      flattenBottom: 0.08,
      plumpSeed: 11.3,
    }),
    yuzu
  );
  body.scale.set(1.06, 0.98, 1.06);
  body.position.set(0, 1.36, -0.04);
  g.add(body);

  const head = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.2, 26, 20), {
      pearBulge: 0.04,
      seamTuck: 0.018,
      plumpSeed: 12.1,
    }),
    yuzu
  );
  head.scale.set(1.11, 1.0, 1.0);
  head.position.set(0, 2.82, 0.1);
  g.add(head);

  // Cute plush duckling crown feather tuft
  const tuft1 = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), yuzu);
  tuft1.scale.set(0.75, 1.35, 0.85);
  tuft1.position.set(0, 4.02, 0.14);
  tuft1.rotation.z = -0.28;
  g.add(tuft1);

  const tuft2 = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), yuzu);
  tuft2.scale.set(0.7, 1.25, 0.8);
  tuft2.position.set(0.2, 3.96, 0.04);
  tuft2.rotation.z = -0.58;
  g.add(tuft2);

  for (const sign of [-1, 1]) {
    const eye = createBeadEye(0.15, 0x171412);
    eye.position.set(sign * 0.56, 3.02, 1.17);
    eye.rotation.y = sign * 0.24;
    g.add(eye);

    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), blush);
    cheek.scale.set(1.18, 0.78, 0.35);
    cheek.position.set(sign * 0.85, 2.72, 1.04);
    cheek.rotation.y = sign * 0.59;
    g.add(cheek);
  }

  // Wide soft plush coral-tangerine duck bill
  const upperBill = new THREE.Mesh(new THREE.SphereGeometry(0.46, 18, 12), billMat);
  upperBill.scale.set(1.18, 0.42, 1.0);
  upperBill.position.set(0, 2.81, 1.329);
  g.add(upperBill);

  const lowerBill = new THREE.Mesh(new THREE.SphereGeometry(0.36, 14, 10), billMat);
  lowerBill.scale.set(1.14, 0.37, 1.1);
  lowerBill.position.set(0, 2.602, 1.319);
  g.add(lowerBill);

  // Mint checkered sailor collar + tiny crimson tie
  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(1.205, 0.212, 10, 30),
    sailor
  );
  collar.rotation.x = Math.PI * 0.52;
  collar.position.set(0, 2.04, 0.06);
  g.add(collar);

  const sailorFlap = new THREE.Mesh(new RoundedBoxGeometry(1.32, 0.62, 0.22, 1, 0.1), sailor);
  sailorFlap.position.set(0, 1.84, -1.4);
  sailorFlap.rotation.x = 0.39;
  g.add(sailorFlap);

  const tieKnot = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), tieRed);
  tieKnot.position.set(0, 1.88, 1.39);
  g.add(tieKnot);
  const tieEnd = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.52, 6), tieRed);
  tieEnd.scale.set(1.0, 1.0, 0.45);
  tieEnd.position.set(0, 1.56, 1.49);
  tieEnd.rotation.set(-0.22, 0, Math.PI);
  g.add(tieEnd);

  // Chubby duckling side wings & flat webbed feet
  for (const sign of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.SphereGeometry(0.56, 16, 12), yuzu);
    wing.scale.set(0.54, 1.04, 1.14);
    wing.position.set(sign * 1.44, 1.48, 0.04);
    wing.rotation.z = sign * 0.26;
    g.add(wing);

    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.45, 14, 12), billMat);
    foot.scale.set(1.06, 0.44, 1.42);
    foot.position.set(sign * 0.72, 0.24, 0.88);
    foot.rotation.y = sign * 0.24;
    g.add(foot);
  }

  // Perky duckling tail puff
  const duckTail = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.68, 12), yuzu);
  duckTail.position.set(0, 0.96, -1.56);
  duckTail.rotation.x = -Math.PI * 0.34;
  g.add(duckTail);

  addPlushTushTag(g, [-1.16, 0.7, -0.82], [0.16, -0.86, 0.22]);
  enableShadows(g);
  return g;
}

/**
 * 7. 蓝莓小熊猫 (Blueberry Red Panda — RARE) — Cinnamon-chestnut velboa red panda
 * with cream eyebrows/ear-rims, blueberry-indigo knitted overalls with brass buttons,
 * and a chunky ring-striped fluffy tail!
 */
function buildBlueberryRedPanda(): THREE.Group {
  const g = new THREE.Group();
  const cinnamon = createPlushMaterial(0xd75533, {
    fabric: 'velboa',
    sheenTint: 0xf7b89c,
  });
  const cream = createPlushMaterial(0xfaf2e4, {
    fabric: 'velboa',
    sheenTint: 0xffffff,
  });
  const espresso = createPlushMaterial(0x3f2b24, {
    fabric: 'velboa',
    sheenTint: 0x7c6055,
  });
  const overalls = createPlushMaterial(0x3a59a8, {
    fabric: 'knit',
    sheenTint: 0x99b3e3,
  });
  const stripePale = createPlushMaterial(0xebb588, {
    fabric: 'velboa',
    sheenTint: 0xffe4cc,
  });

  addBaseShadow(g, 1.82, 1.76, 0.86);

  const body = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.48, 28, 22), {
      pearBulge: 0.1,
      seamTuck: 0.022,
      flattenBottom: 0.08,
      plumpSeed: 13.4,
    }),
    cinnamon
  );
  body.scale.set(1.06, 1.04, 0.98);
  body.position.set(0, 1.48, 0);
  g.add(body);

  // Blueberry-indigo knitted overalls trousers + front chest bib + straps + brass buttons
  const pants = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.54, 28, 22, 0, Math.PI * 2, Math.PI * 0.44, Math.PI * 0.56), {
      pearBulge: 0.1,
      seamTuck: 0.016,
      flattenBottom: 0.05,
      plumpSeed: 13.4,
    }),
    overalls
  );
  pants.scale.set(1.08, 1.04, 1.01);
  pants.position.set(0, 1.46, 0);
  g.add(pants);

  const bib = new THREE.Mesh(new RoundedBoxGeometry(1.26, 0.82, 0.32, 2, 0.15), overalls);
  bib.position.set(0, 1.8, 1.414);
  bib.rotation.x = -0.14;
  g.add(bib);

  for (const sign of [-1, 1]) {
    const strap = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.12, 0.85, 6, 8),
      overalls
    );
    strap.scale.set(1.1, 1.0, 0.42);
    strap.position.set(sign * 0.52, 2.104, 1.237);
    strap.rotation.set(-0.548, 0, -sign * 0.287);
    g.add(strap);

    const btn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.1, 0.08, 12),
      getBrassMaterial()
    );
    btn.rotation.x = Math.PI * 0.5;
    btn.position.set(sign * 0.426, 1.98, 1.563);
    g.add(btn);
  }

  const head = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.36, 28, 22), {
      pearBulge: 0.06,
      seamTuck: 0.02,
      plumpSeed: 14.2,
    }),
    cinnamon
  );
  head.scale.set(1.15, 0.98, 0.98);
  head.position.set(0, 3.08, 0.12);
  g.add(head);

  // Iconic Red Panda snowy-cream cheeks, muzzle, eyebrow spots & white-rimmed ears
  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.56, 18, 14), cream);
  muzzle.scale.set(1.06, 0.8, 0.88);
  muzzle.position.set(0, 2.86, 1.16);
  g.add(muzzle);

  for (const sign of [-1, 1]) {
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.52, 16, 12), cream);
    cheek.scale.set(1.0, 0.82, 0.58);
    cheek.position.set(sign * 0.716, 2.85, 1.061);
    cheek.rotation.y = sign * 0.39;
    g.add(cheek);

    const brow = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), cream);
    brow.scale.set(1.2, 0.85, 0.45);
    brow.position.set(sign * 0.51, 3.57, 1.28);
    brow.rotation.z = -sign * 0.28;
    g.add(brow);

    // Tear stripe under eye
    const stripe = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.34, 6, 8), espresso);
    stripe.position.set(sign * 0.698, 2.963, 1.324);
    stripe.rotation.set(0, sign * 0.36, sign * 0.68);
    g.add(stripe);

    // Rounded cream-rimmed red panda ears
    const earRim = new THREE.Mesh(new THREE.SphereGeometry(0.52, 16, 14), cream);
    earRim.scale.set(0.95, 1.05, 0.55);
    earRim.position.set(sign * 1.04, 4.02, 0.04);
    earRim.rotation.z = -sign * 0.32;
    g.add(earRim);

    const earCenter = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 10), cinnamon);
    earCenter.scale.set(0.92, 0.98, 0.45);
    earCenter.position.set(sign * 1.114, 4.104, 0.24);
    earCenter.rotation.z = -sign * 0.32;
    g.add(earCenter);
  }

  for (const sign of [-1, 1]) {
    const eye = createBeadEye(0.155, 0x161110);
    eye.position.set(sign * 0.564, 3.21, 1.38);
    eye.rotation.y = sign * 0.24;
    g.add(eye);
  }

  const nose = createEmbroideredNose(0.15, 0.105, 0.095, 0x261a16);
  nose.position.set(0, 3.0, 1.62);
  g.add(nose);

  sewSmile(g, muzzle, 2.84, 0.23, 0.1);

  // Dark espresso red-panda arms & seated paws
  for (const sign of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.64, 8, 12), espresso);
    arm.position.set(sign * 1.28, 1.76, 0.68);
    arm.rotation.set(-0.56, 0, sign * 0.48);
    g.add(arm);

    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.48, 14, 12), espresso);
    foot.scale.set(0.92, 0.68, 1.36);
    foot.position.set(sign * 0.86, 0.42, 1.04);
    foot.rotation.y = sign * 0.22;
    g.add(foot);
  }

  // Iconic big fluffy ring-striped red panda tail (alternating cinnamon & pale rings)
  const tailSegs: Array<[number, number, number, number, boolean]> = [
    [0.24, 0.78, -1.42, 0.44, false],
    [0.74, 0.92, -1.68, 0.48, true],
    [1.24, 1.14, -1.62, 0.5, false],
    [1.64, 1.44, -1.32, 0.48, true],
    [1.82, 1.76, -0.92, 0.42, false],
  ];
  for (const [tx, ty, tz, tr, isLight] of tailSegs) {
    const puff = new THREE.Mesh(
      new THREE.SphereGeometry(tr, 14, 12),
      isLight ? stripePale : cinnamon
    );
    puff.scale.set(1.06, 0.96, 1.06);
    puff.position.set(tx, ty, tz);
    g.add(puff);
  }

  addPlushTushTag(g, [-1.24, 0.78, -0.84], [0.16, -0.84, 0.24]);
  enableShadows(g);
  return g;
}

/**
 * 8. 焦糖水豚 (Caramel Capybara — RARE HEAVYWEIGHT) — Chunky mocha-caramel curly sherpa
 * capybara with peaceful half-closed stitched sleepy eyes, blocky snout, stubby paws,
 * and a bright knitted tangerine orange with felt green leaf balanced on its head!
 */
function buildCaramelCapybara(): THREE.Group {
  const g = new THREE.Group();
  const mocha = createPlushMaterial(0xad6a42, {
    fabric: 'sherpa',
    sheenTint: 0xe6c8ae,
  });
  const snoutBrown = createPlushMaterial(0x7c543a, {
    fabric: 'velboa',
    sheenTint: 0xc29e86,
  });
  const pawDark = createPlushMaterial(0x523728, {
    fabric: 'velboa',
    sheenTint: 0x917362,
  });
  const tangerine = createPlushMaterial(0xff761d, {
    fabric: 'knit',
    sheenTint: 0xffcfa0,
  });
  const leafGreen = createPlushMaterial(0x5da459, {
    fabric: 'velboa',
    sheenTint: 0xb2e3ae,
  });

  addBaseShadow(g, 2.1, 1.98, 0.88);

  // Chunky potato-shaped capybara plush body
  const body = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.86, 28, 22), {
      pearBulge: 0.12,
      seamTuck: 0.022,
      flattenBottom: 0.1,
      plumpSeed: 15.1,
    }),
    mocha
  );
  body.scale.set(1.08, 0.95, 1.05);
  body.position.set(0, 1.66, -0.06);
  g.add(body);

  // Rounded-blocky capybara head + iconic gentle flat snout
  const head = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.34, 26, 20), {
      pearBulge: 0.05,
      seamTuck: 0.018,
      plumpSeed: 16.3,
    }),
    mocha
  );
  head.scale.set(1.09, 0.93, 1.12);
  head.position.set(0, 3.16, 0.36);
  g.add(head);

  const snout = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(0.84, 20, 16), {
      pearBulge: 0.04,
      seamTuck: 0.012,
    }),
    snoutBrown
  );
  snout.scale.set(1.08, 0.82, 0.84);
  snout.position.set(0, 3.02, 1.44);
  g.add(snout);

  // Tiny tucked round capybara ears
  for (const sign of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 10), snoutBrown);
    ear.scale.set(0.82, 1.0, 0.56);
    ear.position.set(sign * 1.12, 3.88, -0.02);
    ear.rotation.z = -sign * 0.25;
    g.add(ear);
  }

  // Iconic peaceful half-closed zen stitched capybara eyes!
  for (const sign of [-1, 1]) {
    sewLine(g, [head, snout], [
      [sign * 0.68, 3.5], [sign * 0.78, 3.414], [sign * 0.9, 3.415], [sign * 1.0, 3.5],
    ], 0.042);

    // Subtle nostril dots on snout
    const nostril = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 8, 8),
      getStitchMaterial()
    );
    nostril.position.set(sign * 0.24, 3.16, 2.1);
    g.add(nostril);
  }

  // Peaceful inverted-Y stitched capybara mouth
  sewSmile(g, snout, 2.87, 0.27, 0.17, 0.035);

  // Bright knitted tangerine orange + felt sage-green leaf perched atop head!
  const orange = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(0.5, 18, 14), { pearBulge: 0.04 }),
    tangerine
  );
  orange.scale.set(1.06, 0.88, 1.06);
  orange.position.set(0, 4.42, 0.38);
  g.add(orange);

  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.055, 0.16, 8),
    pawDark
  );
  stem.position.set(0, 4.86, 0.38);
  g.add(stem);

  const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), leafGreen);
  leaf.scale.set(1.25, 0.36, 0.68);
  leaf.position.set(0.24, 4.9, 0.42);
  leaf.rotation.set(0.52, 0.18, 0.42);
  g.add(leaf);

  // Stubby dark-cocoa capybara paws
  for (const sign of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.56, 8, 12), pawDark);
    arm.position.set(sign * 1.56, 1.76, 0.88);
    arm.rotation.set(-0.62, 0, sign * 0.44);
    g.add(arm);

    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.56, 14, 12), pawDark);
    foot.scale.set(0.94, 0.68, 1.32);
    foot.position.set(sign * 1.08, 0.48, 1.24);
    foot.rotation.y = sign * 0.2;
    g.add(foot);
  }

  addPlushTushTag(g, [1.56, 0.88, -1.04], [0.16, 0.85, -0.22]);
  enableShadows(g);
  return g;
}

/**
 * 9. 星云独角兽 (Nebula Unicorn — LEGENDARY) — Dreamy pastel rose-blush & lavender sherpa
 * unicorn with spiraled champagne-gold satin horn, swirled pastel mane tufts, soft plush
 * shoulder wings, and fluffy cloud-curl tail! Reclines naturally atop the rear plush crest.
 */
function buildNebulaUnicorn(): THREE.Group {
  const g = new THREE.Group();
  const roseSherpa = createPlushMaterial(0xeaa6df, {
    fabric: 'sherpa',
    sheenTint: 0xfff0f6,
  });
  const creamVelboa = createPlushMaterial(0xfbf4ee, {
    fabric: 'velboa',
    sheenTint: 0xffffff,
  });
  const lilacMane = createPlushMaterial(0xb58afa, {
    fabric: 'velboa',
    sheenTint: 0xf1e8ff,
  });
  const mintMane = createPlushMaterial(0x7ce5de, {
    fabric: 'velboa',
    sheenTint: 0xe3fff6,
  });
  const goldHorn = createPlushMaterial(0xedd07e, {
    fabric: 'satin',
    sheenTint: 0xfff8dc,
  });
  const hoofGold = createPlushMaterial(0xe2bd74, {
    fabric: 'satin',
    sheenTint: 0xfff2cf,
  });

  addBaseShadow(g, 1.62, 1.58, 0.82);

  const body = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.28, 26, 20), {
      pearBulge: 0.08,
      seamTuck: 0.02,
      flattenBottom: 0.08,
      plumpSeed: 17.4,
    }),
    roseSherpa
  );
  body.scale.set(0.98, 1.06, 0.96);
  body.position.set(0, 1.38, 0);
  g.add(body);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.86, 18, 14), creamVelboa);
  belly.scale.set(0.92, 1.0, 0.46);
  belly.position.set(0, 1.32, 0.92);
  g.add(belly);

  const head = new THREE.Mesh(
    softenPlushGeometry(new THREE.SphereGeometry(1.2, 26, 20), {
      pearBulge: 0.04,
      seamTuck: 0.018,
      plumpSeed: 18.2,
    }),
    roseSherpa
  );
  head.scale.set(1.095, 1.0, 1.02);
  head.position.set(0, 2.94, 0.14);
  g.add(head);

  // Soft cream unicorn plush muzzle
  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.56, 18, 14), creamVelboa);
  muzzle.scale.set(1.06, 0.78, 0.94);
  muzzle.position.set(0, 2.74, 1.12);
  g.add(muzzle);

  // Spiraled champagne-gold satin fabric unicorn horn!
  const horn = new THREE.Mesh(new THREE.ConeGeometry(0.24, 1.02, 14), goldHorn);
  horn.position.set(0, 4.18, 0.56);
  horn.rotation.x = 0.28;
  g.add(horn);

  const spiral: THREE.Vector3[] = [];
  for (let i = 0; i <= 36; i++) {
    const t = i / 36;
    const angle = t * Math.PI * 5;
    const r = 0.165 - 0.145 * t;
    spiral.push(new THREE.Vector3(r * Math.cos(angle), -0.19 + t * 0.61, r * Math.sin(angle)));
  }
  const thread = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(spiral), 42, 0.022, 5);
  horn.add(new THREE.Mesh(thread, creamVelboa));

  // Unicorn ears with gold-satin inner sparkle
  for (const sign of [-1, 1]) {
    const ear = makePointedEar(roseSherpa, goldHorn);
    ear.position.set(sign * 0.87, 3.9, 0.14);
    ear.scale.set(0.82, 0.93, 0.86);
    ear.rotation.set(0.08, sign * 0.15, -sign * 0.34);
    g.add(ear);
  }

  // Swirled pastel lilac & mint fluffy mane tufts along forehead & neck back
  const maneTufts: Array<[number, number, number, number, boolean]> = [
    [-0.33, 3.736, 0.894, 0.314, false],
    [0.246, 3.71, 0.906, 0.285, true],
    [0.0, 3.86, -0.42, 0.38, false],
    [0.14, 3.36, -0.88, 0.42, true],
    [-0.08, 2.74, -1.04, 0.4, false],
    [0.12, 2.12, -1.06, 0.36, true],
  ];
  for (const [mx, my, mz, mr, isMint] of maneTufts) {
    const puff = new THREE.Mesh(
      new THREE.SphereGeometry(mr, 14, 12),
      isMint ? mintMane : lilacMane
    );
    puff.position.set(mx, my, mz);
    if (mz > 0) {
      puff.scale.set(1.31, 0.82, 0.8);
      puff.rotation.z = 0.54;
    }
    g.add(puff);
  }

  // Glossy espresso-violet glass safety-bead eyes + gentle blush
  for (const sign of [-1, 1]) {
    const eye = createBeadEye(0.155, 0x24162d);
    eye.position.set(sign * 0.55, 3.09, 1.24);
    eye.rotation.y = sign * 0.24;
    g.add(eye);

    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), lilacMane);
    cheek.scale.set(1.12, 0.72, 0.32);
    cheek.position.set(sign * 0.79, 2.812, 1.143);
    cheek.rotation.y = sign * 0.58;
    g.add(cheek);
  }

  for (const side of [-1, 1]) {
    const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 5), lilacMane);
    nostril.scale.set(0.95, 1.34, 0.52);
    nostril.position.set(side * 0.134, 2.854, 1.616);
    nostril.rotation.set(-0.25, side * 0.22, side * 0.29);
    g.add(nostril);
  }
  sewLine(g, [muzzle], [[-0.17, 2.69], [0, 2.61], [0.17, 2.69]], 0.032);

  // Soft tiny plush cloud wings on shoulders
  for (const sign of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.SphereGeometry(0.46, 14, 12), creamVelboa);
    wing.scale.set(0.48, 1.08, 0.92);
    wing.position.set(sign * 1.18, 1.92, -0.58);
    wing.rotation.set(-0.22, sign * 0.46, -sign * 0.38);
    g.add(wing);
  }

  // Arms & legs with soft champagne-gold satin hooves
  for (const sign of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.56, 8, 12), roseSherpa);
    arm.position.set(sign * 1.04, 1.64, 0.58);
    arm.rotation.set(-0.52, 0, sign * 0.45);
    g.add(arm);

    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 12), roseSherpa);
    foot.scale.set(0.86, 0.68, 1.26);
    foot.position.set(sign * 0.72, 0.38, 0.88);
    foot.rotation.y = sign * 0.2;
    g.add(foot);

    const hoof = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 10), hoofGold);
    hoof.scale.set(0.88, 0.84, 0.42);
    hoof.position.set(sign * 0.78, 0.38, 1.32);
    hoof.rotation.y = sign * 0.2;
    g.add(hoof);
  }

  // Swirling lilac & mint fluffy unicorn cloud tail
  const tailPuffs: Array<[number, number, number, number, boolean]> = [
    [0.0, 0.82, -1.32, 0.4, false],
    [0.54, 1.08, -1.52, 0.42, true],
    [0.98, 1.54, -1.34, 0.38, false],
    [1.14, 2.02, -0.96, 0.34, true],
  ];
  for (const [tx, ty, tz, tr, isMint] of tailPuffs) {
    const tp = new THREE.Mesh(
      new THREE.SphereGeometry(tr, 12, 10),
      isMint ? mintMane : lilacMane
    );
    tp.position.set(tx, ty, tz);
    g.add(tp);
  }

  addPlushTushTag(g, [-1.04, 0.74, -0.78], [0.16, -0.82, 0.22]);
  enableShadows(g);
  return g;
}

export const FLUFFYLAND_CAST: FluffylandPlushMeta[] = [
  {
    id: 'honey_bear',
    collectionNo: '#01',
    nameCn: '蜂蜜小熊',
    nameEn: 'Honey Bear',
    plushTitle: '绒绒屋 · 红围巾蜜糖短毛绒小熊',
    plushTitleEn: 'Fluffyland · Red-Scarf Honey Velour Bear',
    rarity: 'common',
    fabricLabel: '短毛绒 · 针织围巾',
    fabricLabelEn: 'Short Velour · Knit Scarf',
    accentHex: '#e6b24c',
    weightLabel: '轻盈 · 240g',
    weightLabelEn: 'Light · 240g',
    voiceLine: '蜂蜜小熊围着红围巾，摇摇晃晃跟你回家啦！',
    voiceLineEn: 'Honey Bear is waddling home with its cozy red scarf!',
  },
  {
    id: 'cream_bunny',
    collectionNo: '#02',
    nameCn: '奶油垂耳兔',
    nameEn: 'Cream Lop Bunny',
    plushTitle: '绒绒屋 · 羊羔绒蝴蝶结垂耳兔',
    plushTitleEn: 'Fluffyland · Sherpa Ribbon Lop Bunny',
    rarity: 'common',
    fabricLabel: '羊羔绒 · 缎面蝴蝶结',
    fabricLabelEn: 'Sherpa Fleece · Satin Bow',
    accentHex: '#eb8ca4',
    weightLabel: '轻盈 · 230g',
    weightLabelEn: 'Light · 230g',
    voiceLine: '软乎乎的奶油垂耳兔，蹭蹭你的掌心！',
    voiceLineEn: 'Fluffy Cream Lop Bunny hops straight into your hands!',
  },
  {
    id: 'peach_shiba',
    collectionNo: '#03',
    nameCn: '蜜桃柴犬',
    nameEn: 'Peach Shiba',
    plushTitle: '绒绒屋 · 格纹方巾小豆眉柴犬',
    plushTitleEn: 'Fluffyland · Plaid Bandana Peach Shiba',
    rarity: 'common',
    fabricLabel: '蜜桃绒 · 格纹棉布',
    fabricLabelEn: 'Peach Plush · Plaid Cotton',
    accentHex: '#df8c52',
    weightLabel: '适中 · 250g',
    weightLabelEn: 'Medium · 250g',
    voiceLine: '蜜桃柴犬甩着甜甜圈尾巴，汪呜一声入袋！',
    voiceLineEn: 'Peach Shiba wags its curly tail — woof, prize secured!',
  },
  {
    id: 'berry_cat',
    collectionNo: '#04',
    nameCn: '草莓三花猫',
    nameEn: 'Berry Calico Cat',
    plushTitle: '绒绒屋 · 铜铃铛项圈奶糖三花猫',
    plushTitleEn: 'Fluffyland · Brass-Bell Berry Calico Cat',
    rarity: 'common',
    fabricLabel: '奶绒布 · 铜铃铛',
    fabricLabelEn: 'Minky Fleece · Brass Bell',
    accentHex: '#d95b68',
    weightLabel: '轻巧 · 220g',
    weightLabelEn: 'Featherweight · 220g',
    voiceLine: '叮铃铃～草莓三花猫带着小铜铃跳进怀里！',
    voiceLineEn: 'Jingle jingle! Berry Calico Cat leaps right into the chute!',
  },
  {
    id: 'seasalt_penguin',
    collectionNo: '#05',
    nameCn: '海盐企鹅',
    nameEn: 'Seasalt Penguin',
    plushTitle: '绒绒屋 · 薄荷围脖胖嘟嘟海盐企鹅',
    plushTitleEn: 'Fluffyland · Mint-Snood Chubby Penguin',
    rarity: 'common',
    fabricLabel: '短毛绒 · 针织围脖',
    fabricLabelEn: 'Soft Velour · Mint Snood',
    accentHex: '#6fa2c2',
    weightLabel: '圆润 · 235g',
    weightLabelEn: 'Plump · 235g',
    voiceLine: '海盐企鹅拍拍小翅膀，冰冰凉凉超治愈！',
    voiceLineEn: 'Seasalt Penguin flaps its tiny flippers — cool catch!',
  },
  {
    id: 'yuzu_duck',
    collectionNo: '#06',
    nameCn: '柚子小鸭',
    nameEn: 'Yuzu Duckling',
    plushTitle: '绒绒屋 · 水手领呆毛柚子小鸭',
    plushTitleEn: 'Fluffyland · Sailor-Collar Yuzu Duckling',
    rarity: 'common',
    fabricLabel: '水蜜绒 · 格子水手领',
    fabricLabelEn: 'Peach Minky · Sailor Collar',
    accentHex: '#ebcc54',
    weightLabel: '轻巧 · 215g',
    weightLabelEn: 'Light · 215g',
    voiceLine: '嘎嘎！柚子小鸭翘着呆毛开心报到啦！',
    voiceLineEn: 'Quack quack! Yuzu Duckling reporting for cozy duty!',
  },
  {
    id: 'blueberry_redpanda',
    collectionNo: '#07',
    nameCn: '蓝莓小熊猫',
    nameEn: 'Blueberry Red Panda',
    plushTitle: '绒绒屋 · 背带裤大尾巴限定小熊猫',
    plushTitleEn: 'Fluffyland · Overalls Limited Red Panda',
    rarity: 'rare',
    fabricLabel: '短毛绒 · 针织背带裤',
    fabricLabelEn: 'Plush Velour · Knit Overalls',
    accentHex: '#4f72b0',
    weightLabel: '稀有沉手 · 340g',
    weightLabelEn: 'Rare Heavy · 340g',
    voiceLine: '哇！穿蓝莓背带裤的稀有小熊猫被你抱走啦！',
    voiceLineEn: 'Whoa! You landed the rare Blueberry Red Panda in knit overalls!',
  },
  {
    id: 'caramel_capybara',
    collectionNo: '#08',
    nameCn: '焦糖水豚',
    nameEn: 'Caramel Capybara',
    plushTitle: '绒绒屋 · 头顶橘子超重佛系羊羔绒水豚',
    plushTitleEn: 'Fluffyland · Yuzu-Topped Heavyweight Capybara',
    rarity: 'rare',
    fabricLabel: '厚羊羔绒 · 针织橘子',
    fabricLabelEn: 'Thick Sherpa · Knit Tangerine',
    accentHex: '#b37b52',
    weightLabel: '重量级稀有 · 480g',
    weightLabelEn: 'Heavyweight Rare · 480g',
    voiceLine: '太稳了！佛系重量级焦糖水豚连橘子一起捕获成功！',
    voiceLineEn: 'Steady hands! You hauled the heavyweight Caramel Capybara — tangerine and all!',
  },
  {
    id: 'nebula_unicorn',
    collectionNo: '#09',
    nameCn: '星云独角兽',
    nameEn: 'Nebula Unicorn',
    plushTitle: '绒绒屋 · 香槟金角星辰星云隐藏款',
    plushTitleEn: 'Fluffyland · Champagne-Horn Secret Nebula Unicorn',
    rarity: 'legendary',
    fabricLabel: '星云羊羔绒 · 香槟缎角',
    fabricLabelEn: 'Nebula Sherpa · Champagne Satin',
    accentHex: '#c88ce6',
    weightLabel: '隐藏传说款 · 210g',
    weightLabelEn: 'Secret Legendary · 210g',
    voiceLine: '奇迹降临！传说隐藏款星云独角兽闪耀收入囊中！',
    voiceLineEn: 'Jackpot! You captured the legendary Secret Nebula Unicorn!',
  },
];

export function createFluffylandPlushie(speciesId: PlushSpeciesId | string): THREE.Group {
  switch (speciesId) {
    case 'honey_bear':
      return buildHoneyBear();
    case 'cream_bunny':
      return buildCreamBunny();
    case 'peach_shiba':
      return buildPeachShiba();
    case 'berry_cat':
      return buildBerryCat();
    case 'seasalt_penguin':
      return buildSeasaltPenguin();
    case 'yuzu_duck':
      return buildYuzuDuck();
    case 'blueberry_redpanda':
      return buildBlueberryRedPanda();
    case 'caramel_capybara':
      return buildCaramelCapybara();
    case 'nebula_unicorn':
      return buildNebulaUnicorn();
    default:
      return buildHoneyBear();
  }
}
