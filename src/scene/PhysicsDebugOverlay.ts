import * as THREE from 'three';

/**
 * Renders Rapier3D's `world.debugRender()` wireframe buffers directly inside the
 * Three.js main cabinet scene for automated & visual collider-alignment inspection.
 */
export class PhysicsDebugOverlay {
  public readonly lineSegments: THREE.LineSegments;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.LineBasicMaterial;
  private enabled = false;

  constructor() {
    this.geometry = new THREE.BufferGeometry();
    this.material = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthTest: true,
    });
    this.lineSegments = new THREE.LineSegments(this.geometry, this.material);
    this.lineSegments.visible = false;
    this.lineSegments.frustumCulled = false;
    this.lineSegments.renderOrder = 20;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.lineSegments.visible = enabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public updateFromBuffers(
    buffers: { vertices: Float32Array; colors: Float32Array } | null
  ): void {
    if (!this.enabled || !buffers || buffers.vertices.length === 0) {
      this.lineSegments.visible = false;
      return;
    }

    this.lineSegments.visible = true;
    const vertCount = buffers.vertices.length / 3;

    // Rapier outputs RGBA (4 floats/vertex); Three.js LineBasicMaterial uses RGB (3 floats/vertex)
    const rgb = new Float32Array(vertCount * 3);
    for (let i = 0; i < vertCount; i++) {
      rgb[i * 3] = buffers.colors[i * 4];
      rgb[i * 3 + 1] = buffers.colors[i * 4 + 1];
      rgb[i * 3 + 2] = buffers.colors[i * 4 + 2];
    }

    this.geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(buffers.vertices), 3)
    );
    this.geometry.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    this.geometry.computeBoundingSphere();
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
