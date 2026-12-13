import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { getContactShadowTexture } from './PlushMaterials';
import { mergeStaticGroupMeshes } from './PlushInstancePool';

// Front panel in a second viewport. Its controls stay under the player's fingers
// even when the glass above it responds to a large head movement.
export class ArcadeDeck {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 80, -80, 1, 1200);
  private readonly base = new THREE.Group();
  private readonly vents = new THREE.Group();
  private readonly stick = new THREE.Group();
  private readonly button = new THREE.Group();
  private readonly lever = new THREE.Group();
  private readonly cap = new THREE.Group();
  private readonly lamp = new THREE.MeshStandardMaterial({ color: 0xffce8e, emissive: 0xff8734 });
  private readonly key = new THREE.MeshPhysicalMaterial({
    color: 0xe81945, emissive: 0xff1434, roughness: 0.24, clearcoat: 1,
  });
  private width = 0;
  private height = 0;
  private pressTime = 0;

  constructor(environment: THREE.Texture) {
    this.scene.environment = environment;
    this.scene.environmentIntensity = 0.52;
    this.camera.position.set(0, 400, 400);
    this.camera.lookAt(0, 0, 0);
    const softbox = new THREE.DirectionalLight(0xfff2da, 2.15);
    softbox.position.set(-4, 9, 4);
    const rim = new THREE.DirectionalLight(0xffc6e2, 1.7);
    rim.position.set(2, 5, -6);
    this.scene.add(this.base, this.stick, this.button, softbox, rim,
      new THREE.HemisphereLight(0xfff8f2, 0xef91a7, 0.72));

    const chrome = new THREE.MeshStandardMaterial({
      color: 0xeae3eb, metalness: 0.94, roughness: 0.17, envMapIntensity: 1.3,
    });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x392235, roughness: 0.65 });
    const enamel = new THREE.MeshPhysicalMaterial({
      color: 0xffe2ca, roughness: 0.3, clearcoat: 0.65,
    });
    const shell = new THREE.MeshStandardMaterial({ color: 0xe43a67, roughness: 0.38 });
    const brass = new THREE.MeshStandardMaterial({
      color: 0xffb855, metalness: 0.7, roughness: 0.3,
    });
    // X is scaled on resize. Keep the bevel radius small along the wide axis.
    for (const [y, depth, material] of [
      [-24, 200, shell], [-16, 198, brass], [-13, 196, enamel],
    ] as const) {
      const panel = new THREE.Mesh(new RoundedBoxGeometry(800, 26, depth, 4, 10), material);
      panel.position.set(0, y, -17);
      this.base.add(panel);
    }
    // Recessed grille slots and fasteners share two draw calls across the panel.
    const vents = this.vents;
    for (const sign of [-1, 1]) {
      for (let i = -2; i <= 2; i++) {
        const vent = new THREE.Mesh(new RoundedBoxGeometry(4, 2, 46 - 4 * Math.abs(i), 2, 1), rubber);
        vent.position.set((366 + i * 8) * sign, 0, -16);
        vents.add(vent);
      }
      for (const z of [-86, 48]) {
        const screw = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 2, 14), chrome);
        screw.position.set(370 * sign, 1, z);
        vents.add(screw);
      }
    }
    mergeStaticGroupMeshes(vents);
    this.base.add(vents);
    const plate = (group: THREE.Group, r: number, y: number, h: number, mat: THREE.Material) => {
      const part = new THREE.Mesh(new THREE.CylinderGeometry(r, r + 1, h, 56), mat);
      part.position.y = y;
      group.add(part);
    };
    for (const group of [this.stick, this.button]) {
      const shade = new THREE.Mesh(new THREE.PlaneGeometry(170, 165),
        new THREE.MeshBasicMaterial({
          map: getContactShadowTexture(), transparent: true, opacity: 0.92, depthWrite: false,
        }));
      shade.rotation.x = -Math.PI / 2;
      shade.position.set(5, 0.15, 6);
      group.add(shade);
      plate(group, 56, 2, 4, brass);
      plate(group, 53, 5, 5, chrome);
      plate(group, 49, 8, 4, rubber);
    }
    plate(this.stick, 46, 10, 3, shell);
    for (let i = 0; i < 4; i++) {
      const boot = new THREE.Mesh(new THREE.TorusGeometry(30 - 6 * i, 4.5, 10, 40), rubber);
      boot.rotation.x = Math.PI / 2;
      boot.position.y = 13 + 4 * i;
      this.stick.add(boot);
    }
    mergeStaticGroupMeshes(this.stick);
    plate(this.lever, 5.2, 30, 60, chrome);
    plate(this.lever, 8.2, 43, 6, brass);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(30, 48, 32),
      new THREE.MeshPhysicalMaterial({
        color: 0xf41d55, roughness: 0.19, metalness: 0.14, clearcoat: 1, clearcoatRoughness: 0.09,
      }));
    ball.position.y = 65;
    const glint = new THREE.Mesh(new THREE.SphereGeometry(5.4, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xffe4d2, toneMapped: false }));
    glint.position.set(-11, 92, 4);
    glint.scale.set(1, 0.45, 0.68);
    glint.rotation.z = 0.44;
    this.lever.add(ball, glint);
    this.lever.position.y = 19;
    this.stick.add(this.lever);

    plate(this.button, 47, 11, 6, this.lamp);
    plate(this.button, 43, 14, 4, shell);
    plate(this.cap, 40, 21, 15, this.key);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(40, 48, 20), this.key);
    dome.scale.y = 0.24;
    dome.position.y = 27;
    this.cap.add(dome);
    this.button.add(this.cap);
  }

  resize(width: number, height: number) {
    this.width = width;
    this.height = height;
    const span = 160 * width / height;
    this.camera.left = -span / 2;
    this.camera.right = span / 2;
    this.camera.updateProjectionMatrix();
    this.base.scale.x = span / 800;
    this.vents.visible = span >= 620;
    const scale = Math.min(0.91, span / 540);
    this.stick.scale.setScalar(scale);
    this.button.scale.setScalar(scale);
    this.stick.position.set(-span * 0.326, 0, 18);
    this.button.position.set(span * 0.326, 0, 5);
  }

  press() { this.pressTime = 0.22; }

  render(renderer: THREE.WebGLRenderer, dt: number, time: number, x: number, z: number, enabled: boolean) {
    this.lever.rotation.z = THREE.MathUtils.damp(this.lever.rotation.z, -x * 0.56, 21, dt);
    this.lever.rotation.x = THREE.MathUtils.damp(this.lever.rotation.x, z * 0.56, 21, dt);
    const pulse = 0.5 + 0.5 * Math.sin(time * 4);
    this.lamp.emissiveIntensity = enabled ? 1.2 + pulse * 1.5 : 0.08;
    this.key.emissiveIntensity = enabled ? 0.28 + pulse * 0.35 : 0;
    this.pressTime = Math.max(0, this.pressTime - dt);
    this.cap.position.y = -11 * Math.sin(Math.PI * this.pressTime / 0.22);
    renderer.setViewport((window.innerWidth - this.width) / 2, 0, this.width, this.height);
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.autoClear = true;
  }
}
