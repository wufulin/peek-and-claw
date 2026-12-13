export type InputSourceMode =
  | 'camera'
  | 'drag'
  | 'dummy-sweep'
  | 'dummy-static';

/**
 * Physical 3D eye position relative to the center of the screen plane (z = 0),
 * measured in centimeters.
 * +X: viewer's right, +Y: up, +Z: out of screen toward viewer.
 */
export interface HeadPose {
  x: number;
  y: number;
  z: number;
  detected: boolean;
  timestamp: number;
}

export interface EyeLandmarks2D {
  leftEye: { x: number; y: number };
  rightEye: { x: number; y: number };
  center: { x: number; y: number };
  noseTip: { x: number; y: number };
  ipdPx: number;
}

export interface TrackingConfig {
  /** Multiplier for horizontal & vertical head parallax */
  parallaxGain: number;
  /** Multiplier for Z-axis depth reaction */
  depthGain: number;
  /** Physical virtual window height in cm */
  screenHeightCm: number;
  /** Default resting eye distance from screen in cm */
  defaultEyeZCm: number;
  /** Assumed webcam horizontal FOV in degrees */
  cameraFovDeg: number;
  /** Camera vertical mount offset above screen center in cm */
  cameraOffsetYCm: number;
  /** Deadzone radius in cm before One-Euro filter */
  deadzoneCm: number;
  /** One-Euro filter minimum cutoff frequency (Hz) — lower = steadier when still */
  minCutoffHz: number;
  /** One-Euro filter speed coefficient — higher = lower lag on fast moves */
  beta: number;
  /** One-Euro derivative cutoff frequency (Hz) */
  dCutoffHz: number;
  /** Max soft-clamped X offset in cm */
  maxOffsetXCm: number;
  /** Max soft-clamped Y offset in cm */
  maxOffsetYCm: number;
  /** Enable stabilization (deadzone + One-Euro). Disable to inspect raw jitter */
  stabilizationEnabled: boolean;
  /** Render polished Fluffyland original plush cabinet (false = whitebox comparison) */
  useFluffylandTheme: boolean;
  /** Show glass reflection layer */
  showGlassReflection: boolean;
  /** Show depth reference grid inside cabinet */
  showDepthGrid: boolean;
  /** Show live Rapier3D physics collider wireframe overlay */
  showPhysicsColliders: boolean;
}

export const DEFAULT_TRACKING_CONFIG: TrackingConfig = {
  parallaxGain: 1.15,
  // Preserve foreground depth travel with the lower fifth reserved for the controls.
  depthGain: 0.9,
  screenHeightCm: 22,
  defaultEyeZCm: 56,
  cameraFovDeg: 64,
  cameraOffsetYCm: 9.5,
  deadzoneCm: 0.35,
  minCutoffHz: 0.55,
  beta: 0.045,
  dCutoffHz: 1.0,
  maxOffsetXCm: 28,
  maxOffsetYCm: 18,
  stabilizationEnabled: true,
  useFluffylandTheme: true,
  showGlassReflection: true,
  showDepthGrid: false,
  showPhysicsColliders: false,
};

export interface RuntimeMetrics {
  fps: number;
  frameTimeMs: number;
  filteredJitterPx: number;
  rawJitterPx: number;
  anchorScreenX: number;
  anchorScreenY: number;
  rawPose: HeadPose;
  filteredPose: HeadPose;
  sourceMode: InputSourceMode;
  faceDetected: boolean;
}
