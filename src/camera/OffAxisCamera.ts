import * as THREE from 'three';

/**
 * Robert Kooima's Generalized Perspective Projection (Off-Axis Projection).
 *
 * The virtual screen (front glass of the claw machine) is fixed on the z = 0 plane,
 * centered at (centerX, 0, 0) with physical dimensions (screenWidth, screenHeight) in cm.
 *
 * The camera moves to the viewer's physical eye coordinates (ex, ey, ez) while
 * keeping its orientation locked straight along -Z, shearing the viewing frustum
 * so all four screen corners map identically to NDC [-1, 1] x [-1, 1].
 */
export class OffAxisCamera extends THREE.PerspectiveCamera {
  public screenWidth = 39;
  public screenHeight = 22;

  constructor(screenHeightCm = 22, aspect = 16 / 9, near = 1.0, far = 320.0) {
    super(45, aspect, near, far);
    this.setScreenDimensions(screenHeightCm, aspect);
  }

  setScreenDimensions(screenHeightCm: number, aspect: number): void {
    this.screenHeight = screenHeightCm;
    this.screenWidth = screenHeightCm * Math.max(0.4, aspect);
    this.aspect = aspect;
  }

  /**
   * Updates camera position and asymmetric projection matrix for the given eye pose (cm).
   */
  updateOffAxis(eyeX: number, eyeY: number, eyeZ: number, centerX = 0): void {
    const safeZ = Math.max(this.near + 8, eyeZ);

    this.position.set(centerX + eyeX, eyeY, safeZ);
    this.quaternion.identity();
    this.updateMatrixWorld();

    const halfW = this.screenWidth * 0.5;
    const halfH = this.screenHeight * 0.5;
    const scale = this.near / safeZ;

    const left = (-halfW - eyeX) * scale;
    const right = (halfW - eyeX) * scale;
    const bottom = (-halfH - eyeY) * scale;
    const top = (halfH - eyeY) * scale;

    this.projectionMatrix.makePerspective(
      left,
      right,
      top,
      bottom,
      this.near,
      this.far
    );
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }

  /**
   * Projects a 3D world point to viewport pixel coordinates using the current matrix.
   */
  projectToScreenPx(
    worldPoint: THREE.Vector3,
    viewportWidth: number,
    viewportHeight: number
  ): { x: number; y: number } {
    const v = worldPoint.clone().project(this);
    return {
      x: (v.x * 0.5 + 0.5) * viewportWidth,
      y: (-v.y * 0.5 + 0.5) * viewportHeight,
    };
  }
}
