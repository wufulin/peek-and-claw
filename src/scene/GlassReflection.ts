import * as THREE from 'three';

/**
 * Subtle front-glass specular reflection plane pinned at z = 0.
 * Shifting the reflection highlight gently opposite to head movement amplifies
 * the brain's perception that the display is a real glass pane.
 */
export class GlassReflection {
  public readonly group = new THREE.Group();
  private readonly sheenMesh: THREE.Mesh;
  private readonly sheenUniforms: {
    uEyeOffset: { value: THREE.Vector2 };
    uOpacity: { value: number };
  };

  constructor(width: number, height: number) {
    this.sheenUniforms = {
      uEyeOffset: { value: new THREE.Vector2(0, 0) },
      uOpacity: { value: 0.2 },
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
          // Two diagonal soft specular streaks that shift subtly with viewer position
          vec2 p = vUv + uEyeOffset * vec2(-0.18, -0.1);
          float diag = p.x * 0.85 + p.y * 0.55;

          float band1 = smoothstep(0.56, 0.62, diag) * (1.0 - smoothstep(0.68, 0.76, diag));
          float band2 = smoothstep(0.79, 0.82, diag) * (1.0 - smoothstep(0.84, 0.88, diag));

          // Subtle edge fresnel-like rim near glass borders
          vec2 edge = abs(vUv - 0.5) * 2.0;
          float border = smoothstep(0.86, 1.0, max(edge.x, edge.y));

          float alpha = (band1 * 0.45 + band2 * 0.28 + border * 0.25) * uOpacity;
          gl_FragColor = vec4(0.92, 0.97, 1.0, alpha);
        }
      `,
    });

    const geo = new THREE.PlaneGeometry(width, height);
    this.sheenMesh = new THREE.Mesh(geo, material);
    this.sheenMesh.position.set(0, 0, -0.08);
    this.sheenMesh.renderOrder = 20;
    this.group.add(this.sheenMesh);
  }

  resize(width: number, height: number): void {
    this.sheenMesh.geometry.dispose();
    this.sheenMesh.geometry = new THREE.PlaneGeometry(width, height);
  }

  update(eyeX: number, eyeY: number, visible: boolean): void {
    this.group.visible = visible;
    if (!visible) return;
    this.sheenUniforms.uEyeOffset.value.set(eyeX / 30, eyeY / 20);
  }
}
