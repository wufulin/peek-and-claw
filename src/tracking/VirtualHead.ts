import type { HeadPose } from '../types';

export type VirtualHeadPattern = 'sweep' | 'static-noisy' | 'manual';

/**
 * Synthetic "Virtual Head" (虚拟假人) generator.
 *
 * Used both for:
 * 1) Live preview without a webcam (`dummy-sweep` / `dummy-static`);
 * 2) Automated Playwright verification of FPS, static pixel jitter (< 1px),
 *    and off-axis parallax polarity.
 */
export class VirtualHead {
  private pattern: VirtualHeadPattern = 'sweep';
  private manualPose = { x: 0, y: 0, z: 56 };
  private noiseAmplitudeCm = 0.28; // Produces ~5-8px unfiltered jitter at mid-depth
  private startTimeMs = performance.now();

  setPattern(pattern: VirtualHeadPattern): void {
    this.pattern = pattern;
    this.startTimeMs = performance.now();
  }

  setManualPose(x: number, y: number, z: number): void {
    this.pattern = 'manual';
    this.manualPose = { x, y, z };
  }

  setNoiseAmplitude(cm: number): void {
    this.noiseAmplitudeCm = Math.max(0, cm);
  }

  sample(nowMs: number, defaultZ: number): HeadPose {
    const t = (nowMs - this.startTimeMs) / 1000;

    if (this.pattern === 'manual') {
      return {
        x: this.manualPose.x,
        y: this.manualPose.y,
        z: this.manualPose.z,
        detected: true,
        timestamp: nowMs,
      };
    }

    if (this.pattern === 'static-noisy') {
      // Deterministic multi-frequency tremor mimicking real RGB webcam landmark noise
      // (unfiltered amplitude produces ~6-8px jitter on a 1280px viewport)
      const nx =
        this.noiseAmplitudeCm *
        (0.55 * Math.sin(t * 29.3) +
          0.3 * Math.sin(t * 53.7 + 1.1) +
          0.15 * Math.cos(t * 89.1 + 2.4));
      const ny =
        this.noiseAmplitudeCm *
        (0.55 * Math.cos(t * 31.7 + 0.7) +
          0.3 * Math.sin(t * 61.3 + 2.0) +
          0.15 * Math.sin(t * 97.9));
      const nz =
        this.noiseAmplitudeCm *
        1.6 *
        (0.6 * Math.sin(t * 23.1 + 0.4) + 0.4 * Math.cos(t * 47.9 + 1.8));

      return {
        x: nx,
        y: ny,
        z: defaultZ + nz,
        detected: true,
        timestamp: nowMs,
      };
    }

    // Default 'sweep': smooth figure-8 peeking motion across X, Y, and gentle Z lean-in
    const x = 18 * Math.sin(t * 0.85);
    const y = 7.5 * Math.sin(t * 1.7);
    const z = defaultZ - 7 * Math.sin(t * 0.45);
    return {
      x,
      y,
      z,
      detected: true,
      timestamp: nowMs,
    };
  }
}
