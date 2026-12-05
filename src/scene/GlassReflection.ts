import * as THREE from 'three';
import { createGlassCornerDecalTexture } from './PlushMaterials';

/**
 * Front-glass specular reflection plane + subtle Japanese arcade corner emblem
 * pinned strictly at z = 0 to anchor the monitor as a real display glass pane.
 */
export class GlassReflection {
  public readonly group = new THREE.Group();
  private readonly sheenMesh: THREE.Mesh;
  private readonly cornerDecal: THREE.Mesh;
  private readonly sheenUniforms: {
    uEyeOffset: { value: THREE.Vector2 };
    uOpacity: { value: number };
  };

  constructor(width: number, height: number) {
    this.sheenUniforms = {
      uEyeOffset: { value: new THREE.Vector2(0, 0) },
      uOpacity: { value: 0.34 },
    };

    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: this.sheenUniforms,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform vec2 uEyeOffset;
        uniform float uOpacity;

        void main() {
          // Crisp diagonal specular reflections sliding gently opposite to viewer head
          vec2 p = vUv + uEyeOffset * vec2(-0.24, -0.12);
          float diag = p.x * 0.86 + p.y * 0.52;

          float bandMain = smoothstep(0.55, 0.59, diag) * (1.0 - smoothstep(0.64, 0.70, diag));
          float bandThin = smoothstep(0.75, 0.77, diag) * (1.0 - smoothstep(0.785, 0.815, diag));
          float bandSoft = smoothstep(0.24, 0.29, diag) * (1.0 - smoothstep(0.35, 0.42, diag));

          // Subtle edge specular rim near glass perimeter
          vec2 edge = abs(vUv - 0.5) * 2.0;
          float border = smoothstep(0.91, 1.0, max(edge.x, edge.y));

          float alpha = (
            bandMain * 0.44 +
            bandThin * 0.36 +
            bandSoft * 0.16 +
            border * 0.28
          ) * uOpacity;

          vec3 glassTint = mix(vec3(0.93, 0.98, 1.0), vec3(1.0, 0.99, 0.96), bandMain);
          gl_FragColor = vec4(glassTint, alpha);
        }
      `,
    });

    this.sheenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      material
    );
    this.sheenMesh.position.set(0, 0, -0.05);
    this.sheenMesh.renderOrder = 20;
    this.group.add(this.sheenMesh);

    // Subtle frosted arcade unit sticker pinned inside upper-right main bay glass (z = -0.04),
    // cleanly clear below the top-right HUD pills in every viewing angle
    const decalTex = createGlassCornerDecalTexture();
    this.cornerDecal = new THREE.Mesh(
      new THREE.PlaneGeometry(4.8, 1.32),
      new THREE.MeshBasicMaterial({
        map: decalTex,
        transparent: true,
        opacity: 0.66,
        depthWrite: false,
      })
    );
    this.cornerDecal.position.set(10.0, 7.25, -0.04);
    this.cornerDecal.renderOrder = 21;
    this.group.add(this.cornerDecal);
  }

  resize(width: number, height: number): void {
    this.sheenMesh.geometry.dispose();
    this.sheenMesh.geometry = new THREE.PlaneGeometry(width, height);
  }

  update(eyeX: number, eyeY: number, visible: boolean): void {
    this.group.visible = visible;
    if (!visible) return;
    this.sheenUniforms.uEyeOffset.value.set(eyeX / 28, eyeY / 18);
  }
}
