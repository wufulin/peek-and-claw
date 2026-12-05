/**
 * Low-pass exponential smoother used inside One-Euro Filter.
 */
class LowPassFilter {
  private initialized = false;
  private y = 0;

  filter(value: number, alpha: number): number {
    if (!this.initialized) {
      this.y = value;
      this.initialized = true;
      return value;
    }
    this.y = alpha * value + (1 - alpha) * this.y;
    return this.y;
  }

  lastValue(): number {
    return this.y;
  }

  reset(value?: number): void {
    if (value === undefined) {
      this.initialized = false;
      this.y = 0;
    } else {
      this.initialized = true;
      this.y = value;
    }
  }
}

function computeAlpha(cutoffHz: number, dtSec: number): number {
  const safeCutoff = Math.max(0.001, cutoffHz);
  const tau = 1.0 / (2.0 * Math.PI * safeCutoff);
  return 1.0 / (1.0 + tau / Math.max(dtSec, 1e-4));
}

/**
 * 1D One-Euro Filter (Casiez et al., CHI 2012)
 * Adaptive low-pass filter: ultra-smooth at rest, low-latency during fast motion.
 */
export class OneEuroFilter {
  private readonly xFilter = new LowPassFilter();
  private readonly dxFilter = new LowPassFilter();
  private lastTimestampMs: number | null = null;
  private lastRaw = 0;

  filter(
    value: number,
    timestampMs: number,
    minCutoffHz: number,
    beta: number,
    dCutoffHz: number
  ): number {
    if (this.lastTimestampMs === null) {
      this.lastTimestampMs = timestampMs;
      this.lastRaw = value;
      this.dxFilter.reset(0);
      return this.xFilter.filter(value, 1.0);
    }

    const dtSec = Math.max((timestampMs - this.lastTimestampMs) / 1000, 1 / 240);
    this.lastTimestampMs = timestampMs;

    const rawDerivative = (value - this.lastRaw) / dtSec;
    this.lastRaw = value;

    const dAlpha = computeAlpha(dCutoffHz, dtSec);
    const edValue = this.dxFilter.filter(rawDerivative, dAlpha);

    const cutoff = minCutoffHz + beta * Math.abs(edValue);
    const alpha = computeAlpha(cutoff, dtSec);
    return this.xFilter.filter(value, alpha);
  }

  reset(value?: number, timestampMs?: number): void {
    this.xFilter.reset(value);
    this.dxFilter.reset(0);
    this.lastTimestampMs = timestampMs ?? null;
    this.lastRaw = value ?? 0;
  }
}

/**
 * 3D Deadzone + One-Euro Filter stabilizer for physical head coordinates (cm).
 *
 * Uses a smooth hysteresis deadzone on 3D displacement so sensor white noise
 * under `deadzoneCm` never moves the anchor, while intentional movement breaks
 * through continuously without a harsh step jump.
 */
export class HeadPoseStabilizer {
  private readonly fx = new OneEuroFilter();
  private readonly fy = new OneEuroFilter();
  private readonly fz = new OneEuroFilter();

  private anchorX = 0;
  private anchorY = 0;
  private anchorZ = 56;
  private initialized = false;

  update(
    rawX: number,
    rawY: number,
    rawZ: number,
    timestampMs: number,
    params: {
      deadzoneCm: number;
      minCutoffHz: number;
      beta: number;
      dCutoffHz: number;
      enabled: boolean;
    }
  ): { x: number; y: number; z: number } {
    if (!this.initialized) {
      this.initialized = true;
      this.anchorX = rawX;
      this.anchorY = rawY;
      this.anchorZ = rawZ;
      this.fx.reset(rawX, timestampMs);
      this.fy.reset(rawY, timestampMs);
      this.fz.reset(rawZ, timestampMs);
      return { x: rawX, y: rawY, z: rawZ };
    }

    if (!params.enabled) {
      this.anchorX = rawX;
      this.anchorY = rawY;
      this.anchorZ = rawZ;
      this.fx.reset(rawX, timestampMs);
      this.fy.reset(rawY, timestampMs);
      this.fz.reset(rawZ, timestampMs);
      return { x: rawX, y: rawY, z: rawZ };
    }

    // 1) Hysteresis deadzone in physical cm space (Z gets slightly wider tolerance)
    const dx = rawX - this.anchorX;
    const dy = rawY - this.anchorY;
    const dz = (rawZ - this.anchorZ) * 0.5;
    const dist = Math.hypot(dx, dy, dz);

    if (dist > params.deadzoneCm && params.deadzoneCm > 0) {
      const pull = (dist - params.deadzoneCm) / dist;
      this.anchorX += dx * pull;
      this.anchorY += dy * pull;
      this.anchorZ += (rawZ - this.anchorZ) * pull;
    } else if (params.deadzoneCm <= 0) {
      this.anchorX = rawX;
      this.anchorY = rawY;
      this.anchorZ = rawZ;
    }

    // 2) Adaptive One-Euro filtering
    const x = this.fx.filter(
      this.anchorX,
      timestampMs,
      params.minCutoffHz,
      params.beta,
      params.dCutoffHz
    );
    const y = this.fy.filter(
      this.anchorY,
      timestampMs,
      params.minCutoffHz,
      params.beta,
      params.dCutoffHz
    );
    const z = this.fz.filter(
      this.anchorZ,
      timestampMs,
      params.minCutoffHz * 0.65,
      params.beta * 0.5,
      params.dCutoffHz
    );

    return { x, y, z };
  }

  reset(x = 0, y = 0, z = 56, timestampMs?: number): void {
    this.initialized = true;
    this.anchorX = x;
    this.anchorY = y;
    this.anchorZ = z;
    this.fx.reset(x, timestampMs);
    this.fy.reset(y, timestampMs);
    this.fz.reset(z, timestampMs);
  }
}

/**
 * Smooth tanh soft-clamp so extreme head leans stay graceful near cabinet walls.
 */
export function softClamp(value: number, limit: number): number {
  if (limit <= 0) return 0;
  return limit * Math.tanh(value / limit);
}
