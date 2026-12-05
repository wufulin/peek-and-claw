import * as THREE from 'three';
import {
  createAnimeEye,
  createContactShadowMesh,
  createPlushMaterial,
} from './PlushMaterials';

export type PlushRarity = 'common' | 'rare' | 'legendary';

export interface PokemonPlushMeta {
  id: string;
  dexNo: string;
  nameCn: string;
  nameEn: string;
  plushTitle: string;
  rarity: PlushRarity;
  typeLabel: string;
  accentHex: string;
  weightLabel: string;
  voiceLine: string;
}

export interface PokemonPlushInstance {
  group: THREE.Group;
  meta: PokemonPlushMeta;
  baseY: number;
  isFloating?: boolean;
}

function enableShadows(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.name !== 'contact-shadow') {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
}

function addBaseShadow(g: THREE.Group, rx: number, rz = rx, opacity = 0.85): void {
  const shadow = createContactShadowMesh(rx, rz, opacity);
  shadow.name = 'contact-shadow';
  g.add(shadow);
}

/**
 * Creates a smooth curved mouth or closed-eye arc tube.
 */
function createArcTube(
  radius: number,
  startAngle: number,
  endAngle: number,
  tubeRadius: number,
  color = 0x222631
): THREE.Mesh {
  const pts: THREE.Vector3[] = [];
  const segs = 14;
  for (let i = 0; i <= segs; i++) {
    const a = startAngle + ((endAngle - startAngle) * i) / segs;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = new THREE.TubeGeometry(curve, 14, tubeRadius, 8, false);
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color }));
}

/**
 * 1. 皮卡丘 (Pikachu) — Rich warm Pikachu golden-yellow plush, softly curved leaf-tapered black-tipped ears,
 * balanced kawaii face ratio, rosy cheeks, brown back stripes & clearly visible 3D zigzag lightning tail!
 */
function buildPikachu(): THREE.Group {
  const g = new THREE.Group();
  const yellow = createPlushMaterial(0xffca1f, { sheenTint: 0xfff0a0 });
  const darkTip = createPlushMaterial(0x1f222a, { roughness: 0.78 });
  const brown = createPlushMaterial(0x8a5126, { roughness: 0.85 });
  const cheekRed = createPlushMaterial(0xf03d3a, { sheenTint: 0xff948f });

  addBaseShadow(g, 1.85, 1.75, 0.88);

  const body = new THREE.Mesh(new THREE.SphereGeometry(1.48, 28, 22), yellow);
  body.scale.set(1.02, 1.04, 0.94);
  body.position.set(0, 1.46, 0);
  g.add(body);

  for (const yOff of [1.14, 1.74]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.28, 0.35), brown);
    stripe.position.set(0, yOff, -1.24);
    g.add(stripe);
  }

  const head = new THREE.Mesh(new THREE.SphereGeometry(1.36, 28, 22), yellow);
  head.scale.set(1.06, 0.96, 0.98);
  head.position.set(0, 3.02, 0.14);
  g.add(head);

  // Softly curved plump leaf-tapered Pikachu ears with clean black tips
  for (const sign of [-1, 1]) {
    const earGroup = new THREE.Group();
    earGroup.position.set(sign * 0.76, 3.96, 0.08);
    earGroup.rotation.z = -sign * 0.48;
    earGroup.rotation.x = 0.08;

    const earBody = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 14), yellow);
    earBody.scale.set(0.76, 2.25, 0.56);
    earBody.position.y = 0.72;
    earGroup.add(earBody);

    const earTip = new THREE.Mesh(new THREE.ConeGeometry(0.27, 0.74, 14), darkTip);
    earTip.scale.set(1.0, 1.0, 0.65);
    earTip.position.set(sign * 0.06, 1.62, 0);
    earTip.rotation.z = -sign * 0.14;
    earGroup.add(earTip);
    g.add(earGroup);
  }

  // Raised balanced kawaii facial proportions
  for (const sign of [-1, 1]) {
    const eye = createAnimeEye(0.25);
    eye.position.set(sign * 0.56, 3.32, 1.37);
    eye.rotation.y = sign * 0.22;
    g.add(eye);

    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.31, 16, 14), cheekRed);
    cheek.scale.set(1.02, 0.94, 0.52);
    cheek.position.set(sign * 0.94, 2.88, 1.18);
    g.add(cheek);
  }

  const nose = new THREE.Mesh(
    new THREE.SphereGeometry(0.088, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0x1e2028 })
  );
  nose.scale.set(1.3, 0.82, 0.8);
  nose.position.set(0, 3.1, 1.46);
  g.add(nose);

  for (const sign of [-1, 1]) {
    const smile = createArcTube(0.16, Math.PI * 1.05, Math.PI * 1.95, 0.042, 0x3b261d);
    smile.position.set(sign * 0.15, 2.94, 1.43);
    g.add(smile);
  }

  for (const sign of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.29, 0.62, 8, 12), yellow);
    arm.position.set(sign * 1.18, 1.78, 0.72);
    arm.rotation.z = sign * 0.55;
    arm.rotation.x = -0.65;
    g.add(arm);

    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.45, 16, 12), yellow);
    foot.scale.set(0.85, 0.62, 1.45);
    foot.position.set(sign * 0.82, 0.32, 0.96);
    foot.rotation.y = sign * 0.25;
    g.add(foot);
  }

  // Iconic 3D zigzag lightning bolt tail with unmistakable brown base, tucked slightly back so Oshawott's shell stays clear
  const tailGroup = new THREE.Group();
  tailGroup.position.set(0.36, 0.9, -1.12);
  tailGroup.rotation.y = 0.44;

  const t1 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.92, 0.24), brown);
  t1.position.set(0.26, 0.34, -0.05);
  t1.rotation.z = -0.52;
  const t2 = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.94, 0.22), yellow);
  t2.position.set(0.7, 0.96, -0.1);
  t2.rotation.z = 0.52;
  const t3 = new THREE.Mesh(new THREE.BoxGeometry(0.84, 1.42, 0.24), yellow);
  t3.position.set(1.14, 1.88, -0.14);
  t3.rotation.z = -0.34;
  tailGroup.add(t1, t2, t3);
  g.add(tailGroup);

  enableShadows(g);
  return g;
}

/**
 * 2. 伊布 (Eevee) — Rich caramel fox plush, wide leaf-shaped rounded ears with recessed chocolate interior,
 * forehead fur tuft, fluffy cream neck ruff & large bushy cream-tipped tail peeking out to the side!
 */
function buildEevee(): THREE.Group {
  const g = new THREE.Group();
  const coat = createPlushMaterial(0xbe7d44, { sheenTint: 0xf2c89f });
  const cream = createPlushMaterial(0xfcf0d6, { sheenTint: 0xffffff });
  const earDark = createPlushMaterial(0x4a291a, { roughness: 0.92 });

  addBaseShadow(g, 1.85, 1.8, 0.88);

  const body = new THREE.Mesh(new THREE.SphereGeometry(1.36, 26, 20), coat);
  body.scale.set(0.96, 1.0, 1.06);
  body.position.set(0, 1.35, -0.05);
  g.add(body);

  // Fluffy layered cream neck mane (ruff)
  const ruffGroup = new THREE.Group();
  ruffGroup.position.set(0, 2.2, 0.22);
  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * Math.PI * 2;
    const tuft = new THREE.Mesh(new THREE.SphereGeometry(0.56, 14, 12), cream);
    tuft.scale.set(1.02, 0.92, 0.9);
    tuft.position.set(
      Math.cos(angle) * 0.92,
      Math.sin(angle * 2) * 0.12,
      Math.sin(angle) * 0.86
    );
    ruffGroup.add(tuft);
  }
  const frontBib = new THREE.Mesh(new THREE.SphereGeometry(0.75, 16, 14), cream);
  frontBib.scale.set(1.06, 1.12, 0.72);
  frontBib.position.set(0, -0.2, 0.92);
  ruffGroup.add(frontBib);
  g.add(ruffGroup);

  // Softly rounded head + charming 3-tuft forehead crest
  const head = new THREE.Mesh(new THREE.SphereGeometry(1.28, 26, 20), coat);
  head.scale.set(1.06, 0.96, 0.98);
  head.position.set(0, 3.16, 0.22);
  g.add(head);

  const hairTufts = [
    [0, 4.3, 0.42, 0.34, 0.62, 0, 0.22],
    [-0.28, 4.22, 0.35, 0.24, 0.48, 0.32, 0.18],
    [0.28, 4.22, 0.35, 0.24, 0.48, -0.32, 0.18],
  ];
  for (const [x, y, z, r, h, rz, rx] of hairTufts) {
    const t = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), coat);
    t.scale.set(0.85, h / r, 0.75);
    t.position.set(x, y, z);
    t.rotation.set(rx, 0, rz);
    g.add(t);
  }

  // Iconic WIDE leaf/diamond-shaped softly-rounded Eevee ears (not thin knives!)
  for (const sign of [-1, 1]) {
    const ear = new THREE.Group();
    ear.position.set(sign * 0.78, 3.92, 0.14);
    ear.rotation.z = -sign * 0.48;
    ear.rotation.y = -sign * 0.16;

    const outerLeaf = new THREE.Mesh(new THREE.SphereGeometry(0.58, 18, 14), coat);
    outerLeaf.scale.set(0.95, 2.05, 0.4);
    outerLeaf.position.y = 0.96;
    ear.add(outerLeaf);

    const innerLeaf = new THREE.Mesh(
      new THREE.SphereGeometry(0.4, 16, 12),
      earDark
    );
    innerLeaf.scale.set(0.82, 1.82, 0.24);
    innerLeaf.position.set(0, 0.92, 0.17);
    ear.add(innerLeaf);

    g.add(ear);
  }

  for (const sign of [-1, 1]) {
    const eye = createAnimeEye(0.26, 0x5c341d);
    eye.position.set(sign * 0.52, 3.24, 1.39);
    eye.rotation.y = sign * 0.22;
    g.add(eye);
  }

  const nose = new THREE.Mesh(
    new THREE.SphereGeometry(0.085, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0x3b2218 })
  );
  nose.position.set(0, 3.0, 1.48);
  g.add(nose);

  for (const sign of [-1, 1]) {
    const smile = createArcTube(0.14, Math.PI * 1.05, Math.PI * 1.95, 0.036, 0x4b2a1c);
    smile.position.set(sign * 0.13, 2.86, 1.44);
    g.add(smile);
  }

  for (const sign of [-1, 1]) {
    const paw = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.55, 8, 12), coat);
    paw.position.set(sign * 0.78, 0.45, 0.95);
    paw.rotation.x = Math.PI * 0.42;
    g.add(paw);
  }

  // Big fluffy bushy cream-tipped tail curving visibly around Eevee's right flank!
  const tail = new THREE.Group();
  tail.position.set(1.05, 1.18, -0.78);
  tail.rotation.set(-0.18, 0.24, -0.58);
  const tailBase = new THREE.Mesh(new THREE.SphereGeometry(0.82, 18, 14), coat);
  tailBase.scale.set(0.95, 1.38, 0.88);
  tailBase.position.y = 0.65;
  const tailMid = new THREE.Mesh(new THREE.SphereGeometry(0.76, 16, 14), cream);
  tailMid.scale.set(0.92, 0.98, 0.84);
  tailMid.position.set(0.05, 1.42, 0.05);
  const tailTip = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.96, 14), cream);
  tailTip.position.set(0.12, 2.15, 0.08);
  tailTip.rotation.z = -0.15;
  tail.add(tailBase, tailMid, tailTip);
  g.add(tail);

  enableShadows(g);
  return g;
}

/**
 * 3. 木木枭 (Rowlet) — Plump spherical owl plush, white heart facial disc, emerald leaf bowtie & cocoa wings.
 */
function buildRowlet(): THREE.Group {
  const g = new THREE.Group();
  const tan = createPlushMaterial(0xdcb486, { sheenTint: 0xfae7cf });
  const white = createPlushMaterial(0xfdfeff);
  const leafGreen = createPlushMaterial(0x3fb364, { sheenTint: 0x9cf0b6 });
  const cocoa = createPlushMaterial(0x744d32);
  const beakOrange = createPlushMaterial(0xf59532, { roughness: 0.6 });

  addBaseShadow(g, 1.9, 1.85, 0.88);

  const body = new THREE.Mesh(new THREE.SphereGeometry(1.78, 30, 24), tan);
  body.scale.set(1.04, 1.0, 0.98);
  body.position.set(0, 1.84, 0);
  g.add(body);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(1.52, 24, 20), white);
  belly.scale.set(0.95, 0.72, 0.68);
  belly.position.set(0, 1.24, 0.78);
  g.add(belly);

  for (const sign of [-1, 1]) {
    const disc = new THREE.Mesh(new THREE.SphereGeometry(0.86, 20, 16), white);
    disc.scale.set(1.0, 1.0, 0.45);
    disc.position.set(sign * 0.56, 2.38, 1.38);
    g.add(disc);

    const eye = createAnimeEye(0.25);
    eye.position.set(sign * 0.62, 2.42, 1.76);
    eye.rotation.y = sign * 0.16;
    g.add(eye);
  }

  const upperBeak = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.48, 12), white);
  upperBeak.rotation.x = Math.PI * 0.55;
  upperBeak.position.set(0, 2.36, 1.85);
  const lowerBeak = new THREE.Mesh(
    new THREE.ConeGeometry(0.21, 0.44, 12),
    beakOrange
  );
  lowerBeak.rotation.x = Math.PI * 0.68;
  lowerBeak.position.set(0, 2.15, 1.81);
  g.add(upperBeak, lowerBeak);

  // Signature emerald leaf bowtie
  for (const sign of [-1, 1]) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), leafGreen);
    leaf.scale.set(1.28, 0.66, 0.34);
    leaf.position.set(sign * 0.49, 1.56, 1.66);
    leaf.rotation.z = sign * 0.18;
    leaf.rotation.y = sign * 0.2;
    g.add(leaf);
  }
  const bowCenter = new THREE.Mesh(new THREE.SphereGeometry(0.21, 12, 10), leafGreen);
  bowCenter.position.set(0, 1.56, 1.79);
  g.add(bowCenter);

  for (const sign of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.SphereGeometry(0.92, 18, 14), cocoa);
    wing.scale.set(0.42, 1.15, 0.92);
    wing.position.set(sign * 1.68, 1.78, -0.05);
    wing.rotation.z = -sign * 0.18;
    g.add(wing);

    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), beakOrange);
    foot.scale.set(1.1, 0.55, 1.35);
    foot.position.set(sign * 0.62, 0.22, 0.62);
    g.add(foot);
  }

  enableShadows(g);
  return g;
}

/**
 * 4. 火球鼠 (Cyndaquil) — Unmistakable elongated cream pointed snout, happy curved squinting eyes (^ ^),
 * slate-teal dorsal back, and a lush multi-tiered glowing orange/gold flame burst visible from ALL angles!
 */
function buildCyndaquil(): THREE.Group {
  const g = new THREE.Group();
  const cream = createPlushMaterial(0xfce7b0, { sheenTint: 0xfff8e2 });
  const tealBack = createPlushMaterial(0x2e5b73, { sheenTint: 0x6ea9c7 });
  const flameOuter = createPlushMaterial(0xff4d1a, {
    emissive: 0xff3c0a,
    emissiveIntensity: 0.42,
    roughness: 0.5,
  });
  const flameMid = createPlushMaterial(0xff8c1a, {
    emissive: 0xff7700,
    emissiveIntensity: 0.45,
    roughness: 0.45,
  });
  const flameCore = createPlushMaterial(0xffe14a, {
    emissive: 0xffcf24,
    emissiveIntensity: 0.55,
    roughness: 0.4,
  });

  addBaseShadow(g, 1.8, 1.9, 0.88);

  // Plump pear-shaped sitting body
  const body = new THREE.Mesh(new THREE.SphereGeometry(1.38, 26, 20), cream);
  body.scale.set(0.98, 1.04, 1.05);
  body.position.set(0, 1.44, 0.05);
  g.add(body);

  // Slate-teal dorsal back coat
  const mantle = new THREE.Mesh(new THREE.SphereGeometry(1.42, 24, 20), tealBack);
  mantle.scale.set(0.95, 1.06, 0.94);
  mantle.position.set(0, 1.62, -0.36);
  g.add(mantle);

  // Head + unmistakable long protruding rounded cream snout!
  const head = new THREE.Mesh(new THREE.SphereGeometry(1.14, 24, 18), cream);
  head.position.set(0, 2.94, 0.24);
  g.add(head);

  const headHood = new THREE.Mesh(
    new THREE.SphereGeometry(1.18, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.56),
    tealBack
  );
  headHood.position.set(0, 3.04, 0.1);
  headHood.rotation.x = -0.42;
  g.add(headHood);

  // Iconic long conical-rounded anteater/echidna snout jutting cleanly forward & slightly up
  const snoutGroup = new THREE.Group();
  snoutGroup.position.set(0, 2.86, 1.05);
  snoutGroup.rotation.x = -0.14;

  const snoutBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.72, 1.25, 18),
    cream
  );
  snoutBase.rotation.x = Math.PI * 0.5;
  snoutBase.position.z = 0.55;
  snoutGroup.add(snoutBase);

  const snoutTip = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 14), cream);
  snoutTip.scale.set(0.95, 0.88, 1.15);
  snoutTip.position.z = 1.18;
  snoutGroup.add(snoutTip);

  // Cute tiny dark nose dot at tip of snout
  const noseDot = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0x3b2c26 })
  );
  noseDot.position.set(0, 0.06, 1.48);
  snoutGroup.add(noseDot);
  g.add(snoutGroup);

  // Happy closed-arc squinting eyes (^ ^) perched cleanly above snout cheeks
  for (const sign of [-1, 1]) {
    const squint = createArcTube(0.24, Math.PI * 0.14, Math.PI * 0.86, 0.058, 0x1b2630);
    squint.position.set(sign * 0.64, 3.1, 1.08);
    squint.rotation.y = sign * 0.5;
    g.add(squint);
  }

  for (const sign of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 0.56, 8, 10), cream);
    arm.position.set(sign * 1.14, 1.72, 0.72);
    arm.rotation.z = sign * 0.52;
    arm.rotation.x = -0.6;
    g.add(arm);

    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 12), cream);
    foot.scale.set(0.85, 0.6, 1.35);
    foot.position.set(sign * 0.78, 0.3, 0.88);
    g.add(foot);
  }

  // Soft plush-glowing layered 3D flame burst (teardrop bulbs + softened glowing yellow-gold core!)
  const flameGroup = new THREE.Group();
  flameGroup.position.set(0, 2.75, -0.82);

  const emberBase = new THREE.Mesh(new THREE.SphereGeometry(1.02, 18, 14), flameOuter);
  emberBase.scale.set(1.32, 0.85, 0.72);
  emberBase.position.set(0, 0.22, -0.32);
  flameGroup.add(emberBase);

  const emberCore = new THREE.Mesh(new THREE.SphereGeometry(0.74, 16, 12), flameCore);
  emberCore.scale.set(1.28, 0.78, 0.65);
  emberCore.position.set(0, 0.36, -0.16);
  flameGroup.add(emberCore);

  const flameSpecs: Array<[number, number, number, number, number]> = [
    [-1.16, 0.68, -0.25, 0.66, 1.48],
    [-0.76, 1.24, -0.28, 0.36, 1.88],
    [-0.31, 1.56, -0.3, 0.14, 2.12],
    [0.0, 1.68, -0.32, 0.0, 2.3],
    [0.31, 1.56, -0.3, -0.14, 2.12],
    [0.76, 1.24, -0.28, -0.36, 1.88],
    [1.16, 0.68, -0.25, -0.66, 1.48],
  ];
  for (const [fx, fy, fz, rz, len] of flameSpecs) {
    // Teardrop plush flame: rounded bulb base + softly tapered cone tip
    const tongue = new THREE.Group();
    tongue.position.set(fx, fy, fz);
    tongue.rotation.z = rz;
    tongue.rotation.x = -0.22;

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 12), flameOuter);
    bulb.scale.set(1.0, 1.25, 0.85);
    bulb.position.y = -len * 0.22;
    const tip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.38, len * 0.85, 12),
      flameOuter
    );
    tip.position.y = len * 0.08;
    const tipCap = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), flameMid);
    tipCap.position.y = len * 0.5;
    tongue.add(bulb, tip, tipCap);

    const mid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.28, len * 0.66, 10),
      flameMid
    );
    mid.position.set(0, -len * 0.08, 0.14);
    tongue.add(mid);

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 12, 10),
      flameCore
    );
    core.scale.set(0.92, len * 0.92, 0.72);
    core.position.set(0, -len * 0.22, 0.24);
    tongue.add(core);

    flameGroup.add(tongue);
  }
  g.add(flameGroup);

  enableShadows(g);
  return g;
}

/**
 * 5. 水水獭 (Oshawott) — Snow-white round head, snug navy otter ears, amber oval nose,
 * saturated sky-blue body & sculpted fluted scalloped yellow Scalchop seashell on its belly!
 */
function buildOshawott(): THREE.Group {
  const g = new THREE.Group();
  const white = createPlushMaterial(0xfcfdff);
  const skyBlue = createPlushMaterial(0x6bb8eb, { sheenTint: 0xcbeaff });
  const navy = createPlushMaterial(0x25457d, { sheenTint: 0x628cd9 });
  const shellCream = createPlushMaterial(0xffe170, { sheenTint: 0xfff8d4 });
  const shellRidge = createPlushMaterial(0xf2c64b);
  const noseAmber = createPlushMaterial(0xd46e2f, { roughness: 0.55 });

  addBaseShadow(g, 1.75, 1.7, 0.88);

  const body = new THREE.Mesh(new THREE.SphereGeometry(1.38, 26, 20), skyBlue);
  body.scale.set(1.0, 1.04, 0.96);
  body.position.set(0, 1.42, 0);
  g.add(body);

  // Sculpted scalloped seashell (Scalchop) with 5 fluted fan ribs & bottom hinge!
  const shellGroup = new THREE.Group();
  shellGroup.position.set(0, 1.52, 1.32);
  const shellBacking = new THREE.Mesh(
    new THREE.SphereGeometry(0.54, 16, 12),
    shellCream
  );
  shellBacking.scale.set(1.08, 0.96, 0.34);
  shellGroup.add(shellBacking);

  for (let i = -2; i <= 2; i++) {
    const angle = i * 0.32;
    const lobe = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.14, 0.42, 6, 10),
      i % 2 === 0 ? shellCream : shellRidge
    );
    lobe.position.set(Math.sin(angle) * 0.36, Math.cos(angle) * 0.14 + 0.08, 0.1);
    lobe.rotation.z = -angle;
    lobe.scale.set(1.0, 1.0, 0.58);
    shellGroup.add(lobe);
  }
  const shellHinge = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.2, 0.22),
    shellRidge
  );
  shellHinge.position.set(0, -0.44, 0.06);
  shellGroup.add(shellHinge);
  g.add(shellGroup);

  const head = new THREE.Mesh(new THREE.SphereGeometry(1.34, 28, 22), white);
  head.scale.set(1.08, 0.96, 0.98);
  head.position.set(0, 3.08, 0.12);
  g.add(head);

  // Snug softly-rounded navy otter ears hugging top-sides of the head
  for (const sign of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 12), navy);
    ear.scale.set(0.88, 1.25, 0.65);
    ear.position.set(sign * 1.12, 3.82, 0.06);
    ear.rotation.z = -sign * 0.62;
    g.add(ear);
  }

  for (const sign of [-1, 1]) {
    const eye = createAnimeEye(0.23);
    eye.position.set(sign * 0.55, 3.24, 1.36);
    eye.rotation.y = sign * 0.2;
    g.add(eye);

    for (let f = 0; f < 3; f++) {
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.052, 6, 6),
        new THREE.MeshBasicMaterial({ color: 0x614c42 })
      );
      dot.position.set(sign * (0.82 + f * 0.13), 2.86 - f * 0.04, 1.24 - f * 0.08);
      g.add(dot);
    }
  }

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), noseAmber);
  nose.scale.set(1.25, 0.85, 0.72);
  nose.position.set(0, 2.98, 1.47);
  g.add(nose);

  const smile = createArcTube(0.24, Math.PI * 1.12, Math.PI * 1.88, 0.042, 0x3b2c26);
  smile.position.set(0, 2.74, 1.4);
  g.add(smile);

  for (const sign of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.58, 8, 10), white);
    arm.position.set(sign * 1.22, 1.78, 0.65);
    arm.rotation.z = sign * 0.55;
    arm.rotation.x = -0.5;
    g.add(arm);

    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.44, 14, 12), navy);
    foot.scale.set(0.9, 0.55, 1.4);
    foot.position.set(sign * 0.76, 0.28, 0.88);
    g.add(foot);
  }

  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.28, 1.4), navy);
  tail.position.set(0, 0.65, -1.42);
  tail.rotation.x = 0.2;
  g.add(tail);

  enableShadows(g);
  return g;
}

/**
 * 6. 波加曼 (Piplup) — Sky-blue penguin plush, royal-blue widow's-peak forehead hood crest,
 * scalloped light-blue cape collar, curved penguin flippers, plump yellow beak & belly buttons!
 */
function buildPiplup(): THREE.Group {
  const g = new THREE.Group();
  const skyBlue = createPlushMaterial(0x52a6eb, { sheenTint: 0xbce3ff });
  const royalBlue = createPlushMaterial(0x214f9e, { sheenTint: 0x6f9ceb });
  const white = createPlushMaterial(0xfefeff);
  const yellow = createPlushMaterial(0xffc92e, { roughness: 0.55 });

  addBaseShadow(g, 1.75, 1.7, 0.88);

  const body = new THREE.Mesh(new THREE.SphereGeometry(1.38, 26, 20), skyBlue);
  body.scale.set(1.0, 1.04, 0.96);
  body.position.set(0, 1.42, 0);
  g.add(body);

  // Scalloped royal-blue neck capelet collar
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.28, 12, 24), royalBlue);
  collar.rotation.x = Math.PI * 0.5;
  collar.position.set(0, 2.26, 0.06);
  g.add(collar);

  const frontCapePoint = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.55, 12), royalBlue);
  frontCapePoint.rotation.x = Math.PI;
  frontCapePoint.position.set(0, 2.02, 1.08);
  g.add(frontCapePoint);

  for (const sign of [-1, 1]) {
    const btn = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), white);
    btn.scale.set(1.0, 1.15, 0.45);
    btn.position.set(sign * 0.46, 1.42, 1.28);
    g.add(btn);
  }

  // Royal-blue hooded head + iconic light-blue crown crest dipping down onto forehead bridge!
  const head = new THREE.Mesh(new THREE.SphereGeometry(1.3, 28, 22), royalBlue);
  head.position.set(0, 3.16, 0.1);
  g.add(head);

  const crownCrest = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 14), skyBlue);
  crownCrest.scale.set(0.75, 1.25, 0.55);
  crownCrest.position.set(0, 3.68, 1.08);
  g.add(crownCrest);

  for (const sign of [-1, 1]) {
    const mask = new THREE.Mesh(new THREE.SphereGeometry(0.76, 18, 14), white);
    mask.scale.set(0.95, 1.02, 0.55);
    mask.position.set(sign * 0.48, 3.06, 0.96);
    g.add(mask);

    const eye = createAnimeEye(0.23);
    eye.position.set(sign * 0.54, 3.16, 1.38);
    eye.rotation.y = sign * 0.18;
    g.add(eye);
  }

  // Plump rounded penguin beak (upper + lower bill)
  const upperBeak = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 12), yellow);
  upperBeak.scale.set(1.02, 0.78, 1.52);
  upperBeak.position.set(0, 2.94, 1.52);
  const lowerBeak = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 10), yellow);
  lowerBeak.scale.set(0.92, 0.62, 1.25);
  lowerBeak.position.set(0, 2.76, 1.46);
  g.add(upperBeak, lowerBeak);

  // Softly curved tucked penguin flipper wings & yellow webbed feet
  for (const sign of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.SphereGeometry(0.76, 18, 14), skyBlue);
    wing.scale.set(0.38, 1.12, 0.72);
    wing.position.set(sign * 1.36, 1.56, 0.36);
    wing.rotation.z = -sign * 0.28;
    wing.rotation.y = -sign * 0.38;
    g.add(wing);

    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.44, 14, 12), yellow);
    foot.scale.set(1.05, 0.5, 1.35);
    foot.position.set(sign * 0.72, 0.24, 0.86);
    g.add(foot);
  }

  enableShadows(g);
  return g;
}

/**
 * 7. 耿鬼 (Gengar) — Rich royal-violet ghost plush, iconic sharp V-slanted menacing crimson half-moon eyes,
 * sweeping crescent mischievous toothy grin, forward-curved arms & spiky back crest!
 */
function buildGengar(): THREE.Group {
  const g = new THREE.Group();
  const purple = createPlushMaterial(0x5c3e96, { sheenTint: 0xa786e6 });
  const crimson = new THREE.MeshPhysicalMaterial({
    color: 0xe6243b,
    roughness: 0.14,
    clearcoat: 0.9,
    emissive: 0xc41428,
    emissiveIntensity: 0.3,
  });
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32 });

  addBaseShadow(g, 2.25, 2.1, 0.9);

  const body = new THREE.Mesh(new THREE.SphereGeometry(1.96, 30, 24), purple);
  body.scale.set(1.08, 0.98, 0.96);
  body.position.set(0, 2.02, 0);
  g.add(body);

  for (const sign of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.58, 1.68, 14), purple);
    ear.position.set(sign * 1.42, 3.68, 0.05);
    ear.rotation.z = -sign * 0.45;
    g.add(ear);
  }

  const spikes = [
    [0, 4.1, 0.1, 0.34, 0.88, 0.06],
    [-0.46, 3.92, -0.1, 0.29, 0.74, 0.36],
    [0.46, 3.92, -0.1, 0.29, 0.74, -0.36],
    [0, 3.45, -1.35, 0.36, 0.95, 0],
    [0, 2.45, -1.75, 0.4, 1.05, 0],
  ];
  for (const [x, y, z, r, h, rz] of spikes) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(r, h, 10), purple);
    spike.position.set(x, y, z);
    spike.rotation.z = rz;
    if (z < -0.8) spike.rotation.x = -0.95;
    g.add(spike);
  }

  // Iconic sharp V-slanted menacing half-moon crimson eyes!
  for (const sign of [-1, 1]) {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(sign * 0.74, 2.66, 1.72);
    eyeGroup.rotation.y = sign * 0.32;
    eyeGroup.rotation.z = sign * 0.42; // Slants sharply DOWNWARD toward center nose (V-shape!)

    // Half-moon crimson eye (lower semicircle visible below diagonal brow cut)
    const eyeShape = new THREE.Shape();
    eyeShape.moveTo(-0.46, 0.12);
    eyeShape.lineTo(0.46, 0.12);
    eyeShape.absarc(0, 0.12, 0.46, 0, Math.PI, true);
    eyeShape.closePath();

    const eyeGeo = new THREE.ExtrudeGeometry(eyeShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelSize: 0.03,
      bevelThickness: 0.03,
      bevelSegments: 3,
    });
    eyeGeo.center();
    const sclera = new THREE.Mesh(eyeGeo, crimson);
    eyeGroup.add(sclera);

    // Sharp dark pupil + white catchlight
    const pupil = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0x160912 })
    );
    pupil.scale.set(0.85, 1.2, 0.5);
    pupil.position.set(-sign * 0.05, -0.04, 0.1);
    eyeGroup.add(pupil);

    const glint = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    glint.position.set(-sign * 0.1, 0.04, 0.14);
    eyeGroup.add(glint);

    g.add(eyeGroup);
  }

  // Sweeping upturned crescent-moon mischievous grin hugging the belly curve cleanly!
  const grinPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const u = t * 2 - 1; // -1 to +1
    const angle = u * 0.7;
    const x = Math.sin(angle) * 2.02;
    const z = Math.cos(angle) * 1.88;
    const y = 1.48 + u * u * 0.64; // Graceful upward smiling parabola!
    grinPts.push(new THREE.Vector3(x, y, z));
  }
  const grinCurve = new THREE.CatmullRomCurve3(grinPts);
  const grinTube = new THREE.Mesh(
    new THREE.TubeGeometry(grinCurve, 24, 0.26, 12, false),
    white
  );
  g.add(grinTube);

  // Subtle curved tooth divider grooves hugging the smile arc
  const toothLineMat = new THREE.MeshBasicMaterial({ color: 0x322054 });
  for (let i = 3; i <= 13; i += 2) {
    const t = i / 16;
    const p = grinCurve.getPoint(t);
    const tangent = grinCurve.getTangent(t);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.48, 0.14), toothLineMat);
    bar.position.copy(p).add(new THREE.Vector3(0, 0, 0.16));
    bar.rotation.z = Math.atan2(tangent.y, tangent.x);
    g.add(bar);
  }

  // Playful forward-hugging stubby arms & chunky legs
  for (const sign of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.85, 8, 12), purple);
    arm.position.set(sign * 1.88, 1.96, 0.78);
    arm.rotation.z = sign * 0.42;
    arm.rotation.x = -0.82;
    g.add(arm);

    const leg = new THREE.Mesh(new THREE.SphereGeometry(0.58, 16, 12), purple);
    leg.scale.set(0.9, 0.75, 1.35);
    leg.position.set(sign * 0.98, 0.46, 0.85);
    g.add(leg);
  }

  enableShadows(g);
  return g;
}

/**
 * 8. 卡比兽 (Snorlax) — Hefty rich teal-blue giant plush, scalloped cream face peak,
 * peaceful sleeping eyes, cute lower white fangs & padded clawed sitting feet!
 */
function buildSnorlax(): THREE.Group {
  const g = new THREE.Group();
  const teal = createPlushMaterial(0x286375, { sheenTint: 0x6baec2 });
  const cream = createPlushMaterial(0xf7ebd0, { sheenTint: 0xffffff });
  const pawPad = createPlushMaterial(0xc49368);
  const clawWhite = createPlushMaterial(0xfefefe);

  addBaseShadow(g, 2.55, 2.35, 0.92);

  const body = new THREE.Mesh(new THREE.SphereGeometry(2.15, 30, 24), teal);
  body.scale.set(1.12, 0.96, 0.98);
  body.position.set(0, 2.02, 0);
  g.add(body);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(1.78, 26, 20), cream);
  belly.scale.set(1.06, 0.9, 0.62);
  belly.position.set(0, 1.92, 1.15);
  g.add(belly);

  const head = new THREE.Mesh(new THREE.SphereGeometry(1.42, 26, 20), teal);
  head.scale.set(1.12, 0.94, 0.95);
  head.position.set(0, 3.82, 0.14);
  g.add(head);

  const face = new THREE.Mesh(new THREE.SphereGeometry(1.16, 22, 18), cream);
  face.scale.set(1.08, 0.88, 0.58);
  face.position.set(0, 3.68, 0.96);
  g.add(face);

  // Iconic teal widow's-peak dip at top center of Snorlax's forehead!
  const foreheadPeak = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.65, 12), teal);
  foreheadPeak.rotation.x = Math.PI;
  foreheadPeak.position.set(0, 4.3, 1.44);
  g.add(foreheadPeak);

  for (const sign of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.98, 12), teal);
    ear.position.set(sign * 1.05, 4.88, 0.08);
    ear.rotation.z = -sign * 0.24;
    g.add(ear);

    const eyeLine = createArcTube(0.32, Math.PI * 0.15, Math.PI * 0.85, 0.058, 0x182028);
    eyeLine.position.set(sign * 0.56, 3.74, 1.57);
    eyeLine.rotation.y = sign * 0.22;
    g.add(eyeLine);
  }

  // Happy bold smile + clearly readable cute pair of little white fangs!
  const mouth = createArcTube(0.38, Math.PI * 1.08, Math.PI * 1.92, 0.072, 0x221816);
  mouth.position.set(0, 3.55, 1.6);
  g.add(mouth);

  for (const sign of [-1, 1]) {
    const fang = new THREE.Mesh(new THREE.ConeGeometry(0.145, 0.34, 10), clawWhite);
    fang.position.set(sign * 0.28, 3.38, 1.68);
    g.add(fang);
  }

  for (const sign of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.55, 1.05, 10, 14), teal);
    arm.position.set(sign * 2.15, 2.55, 0.65);
    arm.rotation.z = sign * 0.55;
    arm.rotation.x = -0.5;
    g.add(arm);

    const foot = new THREE.Group();
    foot.position.set(sign * 1.38, 0.82, 1.72);
    foot.rotation.y = sign * 0.24;

    const footBase = new THREE.Mesh(new THREE.SphereGeometry(0.86, 18, 14), cream);
    footBase.scale.set(0.95, 1.1, 0.55);
    foot.add(footBase);

    const pad = new THREE.Mesh(new THREE.SphereGeometry(0.52, 14, 12), pawPad);
    pad.scale.set(1.0, 1.05, 0.35);
    pad.position.set(0, -0.05, 0.38);
    foot.add(pad);

    for (let c = -1; c <= 1; c++) {
      const claw = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.36, 8), clawWhite);
      claw.position.set(c * 0.34, 0.88, 0.14);
      claw.rotation.z = -c * 0.22;
      foot.add(claw);
    }
    g.add(foot);
  }

  enableShadows(g);
  return g;
}

/**
 * 9. 梦幻 (Mew · 传说隐藏款 🌟) — Rich warm sakura-pink mythical plush that pops cleanly against the sky,
 * oversized graceful rabbit-like hind feet, tucked tiny paws, glowing sapphire anime eyes & sweeping S-tail!
 */
function buildMew(): THREE.Group {
  const g = new THREE.Group();
  const pink = createPlushMaterial(0xff9cc6, {
    sheenTint: 0xffe4f0,
    emissive: 0xff70ac,
    emissiveIntensity: 0.08,
  });
  const earInner = createPlushMaterial(0xeb78ab);
  const pawPad = createPlushMaterial(0xf27db0);

  const body = new THREE.Mesh(new THREE.SphereGeometry(1.12, 26, 20), pink);
  body.scale.set(0.92, 1.16, 0.88);
  body.position.set(0, 1.76, 0);
  g.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(1.2, 28, 22), pink);
  head.scale.set(1.08, 0.96, 0.96);
  head.position.set(0, 3.24, 0.16);
  g.add(head);

  // Soft feline cheeks / muzzle puff
  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.45, 16, 12), pink);
  muzzle.scale.set(1.3, 0.72, 0.85);
  muzzle.position.set(0, 2.94, 1.02);
  g.add(muzzle);

  for (const sign of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.88, 12), pink);
    ear.scale.set(1.0, 1.0, 0.65);
    ear.position.set(sign * 0.84, 4.18, 0.08);
    ear.rotation.z = -sign * 0.38;
    g.add(ear);

    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.23, 0.56, 10), earInner);
    inner.scale.set(1.0, 1.0, 0.4);
    inner.position.set(sign * 0.84, 4.14, 0.22);
    inner.rotation.z = -sign * 0.38;
    g.add(inner);
  }

  for (const sign of [-1, 1]) {
    const eye = createAnimeEye(0.34, 0x268cf5);
    eye.position.set(sign * 0.49, 3.32, 1.24);
    eye.rotation.y = sign * 0.22;
    g.add(eye);
  }

  const smile = createArcTube(0.16, Math.PI * 1.15, Math.PI * 1.85, 0.036, 0xa8416c);
  smile.position.set(0, 2.86, 1.38);
  g.add(smile);

  // Cute tucked chest paws & iconic oversized elongated oval hind feet!
  for (const sign of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.52, 8, 10), pink);
    arm.position.set(sign * 0.62, 2.18, 0.82);
    arm.rotation.z = sign * 0.85;
    arm.rotation.x = -0.75;
    g.add(arm);

    const thigh = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 12), pink);
    thigh.scale.set(0.85, 1.15, 0.95);
    thigh.position.set(sign * 0.82, 1.18, 0.14);
    g.add(thigh);

    // Signature large graceful oval plush hind feet facing playfully outward
    const footGroup = new THREE.Group();
    footGroup.position.set(sign * 0.96, 0.62, 0.88);
    footGroup.rotation.set(0.32, sign * 0.35, -sign * 0.28);

    const footBase = new THREE.Mesh(new THREE.SphereGeometry(0.56, 18, 14), pink);
    footBase.scale.set(0.76, 1.55, 0.52);
    footGroup.add(footBase);

    const pad = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), pawPad);
    pad.scale.set(0.76, 1.35, 0.28);
    pad.position.set(0, -0.06, 0.24);
    footGroup.add(pad);
    g.add(footGroup);
  }

  // Graceful sweeping S-curved tail with rounded teardrop tip
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 1.0, -0.75),
    new THREE.Vector3(1.0, 1.45, -1.55),
    new THREE.Vector3(1.95, 2.9, -1.25),
    new THREE.Vector3(1.45, 4.35, -0.4),
    new THREE.Vector3(2.1, 4.92, 0.28),
  ]);
  const tailTube = new THREE.Mesh(
    new THREE.TubeGeometry(tailCurve, 28, 0.14, 10, false),
    pink
  );
  g.add(tailTube);

  const tailTip = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 14), pink);
  tailTip.scale.set(0.86, 1.38, 0.86);
  tailTip.position.set(2.16, 4.98, 0.36);
  tailTip.rotation.z = -0.55;
  g.add(tailTip);

  enableShadows(g);
  return g;
}

export const POKEMON_CAST: PokemonPlushMeta[] = [
  {
    id: 'pikachu',
    dexNo: '#025',
    nameCn: '皮卡丘',
    nameEn: 'Pikachu',
    plushTitle: '十万伏特闪电尾棉花娃娃',
    rarity: 'common',
    typeLabel: '电',
    accentHex: '#ffca1f',
    weightLabel: '240g · 轻巧均衡',
    voiceLine: '皮卡皮卡！稳稳抓到了皮卡丘，十万伏特的伙伴归你啦！',
  },
  {
    id: 'eevee',
    dexNo: '#133',
    nameCn: '伊布',
    nameEn: 'Eevee',
    plushTitle: '奶油围脖毛绒小狐玩偶',
    rarity: 'common',
    typeLabel: '一般',
    accentHex: '#be7d44',
    weightLabel: '260g · 蓬松柔软',
    voiceLine: '哇哦！抓到了软乎乎的伊布，无限可能的进化伙伴归你啦！',
  },
  {
    id: 'rowlet',
    dexNo: '#722',
    nameCn: '木木枭',
    nameEn: 'Rowlet',
    plushTitle: '洗翠翠叶领结圆球枭玩偶',
    rarity: 'common',
    typeLabel: '草 / 飞行',
    accentHex: '#3fb364',
    weightLabel: '280g · 圆润饱满',
    voiceLine: '好耶！稳稳抓到了洗翠御三家木木枭，归你啦！',
  },
  {
    id: 'cyndaquil',
    dexNo: '#155',
    nameCn: '火球鼠',
    nameEn: 'Cyndaquil',
    plushTitle: '洗翠暖焰背火毛绒玩偶',
    rarity: 'common',
    typeLabel: '火',
    accentHex: '#ff5d24',
    weightLabel: '235g · 暖呼呼',
    voiceLine: '太棒了！抓到了暖呼呼的火球鼠，火焰活力满满，归你啦！',
  },
  {
    id: 'oshawott',
    dexNo: '#501',
    nameCn: '水水獭',
    nameEn: 'Oshawott',
    plushTitle: '洗翠扇贝贝壳海獭玩偶',
    rarity: 'common',
    typeLabel: '水',
    accentHex: '#6bb8eb',
    weightLabel: '245g · 清凉元气',
    voiceLine: '太赞了！抓到了带着金色扇贝的水水獭，归你啦！',
  },
  {
    id: 'piplup',
    dexNo: '#393',
    nameCn: '波加曼',
    nameEn: 'Piplup',
    plushTitle: '神奥蓝冠企鹅绒毛玩偶',
    rarity: 'common',
    typeLabel: '水',
    accentHex: '#214f9e',
    weightLabel: '240g · 傲娇可爱',
    voiceLine: '捕获成功！神奥人气小企鹅波加曼，归你啦！',
  },
  {
    id: 'gengar',
    dexNo: '#094',
    nameCn: '耿鬼',
    nameEn: 'Gengar',
    plushTitle: '暗影月牙笑稀有幽灵玩偶',
    rarity: 'rare',
    typeLabel: '幽灵 / 毒 · 稀有',
    accentHex: '#6e49b8',
    weightLabel: '360g · 偏重挑战',
    voiceLine: '哇塞！居然稳稳抓到了稀有款耿鬼，暗影调皮鬼归你啦！',
  },
  {
    id: 'snorlax',
    dexNo: '#143',
    nameCn: '卡比兽',
    nameEn: 'Snorlax',
    plushTitle: '特大号瞌睡巨兽抱枕玩偶',
    rarity: 'rare',
    typeLabel: '一般 · 超重稀有',
    accentHex: '#286375',
    weightLabel: '520g · 极重王者',
    voiceLine: '厉害！连最重的稀有特大号卡比兽都被你抓起来了！',
  },
  {
    id: 'mew',
    dexNo: '#151',
    nameCn: '梦幻',
    nameEn: 'Mew',
    plushTitle: '幻之传说樱粉星光限定玩偶',
    rarity: 'legendary',
    typeLabel: '超能力 · 传说隐藏款',
    accentHex: '#ff8cc0',
    weightLabel: '180g · 传说限定',
    voiceLine: '奇迹发生啦！成功捕获传说隐藏款梦幻，祝你欧气爆棚！',
  },
];

export function createPokemonPlushie(id: string): THREE.Group {
  switch (id) {
    case 'pikachu':
      return buildPikachu();
    case 'eevee':
      return buildEevee();
    case 'rowlet':
      return buildRowlet();
    case 'cyndaquil':
      return buildCyndaquil();
    case 'oshawott':
      return buildOshawott();
    case 'piplup':
      return buildPiplup();
    case 'gengar':
      return buildGengar();
    case 'snorlax':
      return buildSnorlax();
    case 'mew':
      return buildMew();
    default:
      return buildPikachu();
  }
}
