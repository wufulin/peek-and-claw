import { t } from '../i18n';
import type { HeadTrackerStatus } from '../tracking/HeadTracker';
import type { EyeLandmarks2D, HeadPose, InputSourceMode } from '../types';

/**
 * Renders eye-tracking reticle onto the bottom-right PiP camera preview canvas,
 * or renders a synthetic head position radar when in drag/virtual-dummy mode.
 */
export class CameraPreview {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly dotEl: HTMLElement;
  private readonly labelEl: HTMLElement;
  private readonly placeholderEl: HTMLElement;

  constructor(
    canvas: HTMLCanvasElement,
    dotEl: HTMLElement,
    labelEl: HTMLElement,
    placeholderEl: HTMLElement
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to acquire 2D overlay context');
    this.ctx = ctx;
    this.dotEl = dotEl;
    this.labelEl = labelEl;
    this.placeholderEl = placeholderEl;
  }

  render(
    mode: InputSourceMode,
    landmarks: EyeLandmarks2D | null,
    filteredPose: HeadPose,
    cameraStatus: HeadTrackerStatus
  ): void {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);

    if (mode === 'camera') {
      const cameraRunning = cameraStatus === 'running';
      this.placeholderEl.hidden = cameraRunning;
      if (cameraStatus === 'loading-model') {
        this.placeholderEl.textContent = t('pipPlaceholderLoading');
        this.labelEl.textContent = t('pipLabelLoading');
        this.dotEl.className = 'pip-dot warn';
      } else if (cameraStatus === 'requesting-camera') {
        this.placeholderEl.textContent = t('pipPlaceholderWaiting');
        this.labelEl.textContent = t('pipLabelRequesting');
        this.dotEl.className = 'pip-dot warn';
      } else if (cameraRunning) {
        this.labelEl.textContent = landmarks
          ? t('pipLabelLocked', { ipd: landmarks.ipdPx.toFixed(0) })
          : t('pipLabelSearching');
        this.dotEl.className = `pip-dot ${landmarks ? 'live' : 'warn'}`;
      } else {
        this.placeholderEl.textContent =
          cameraStatus === 'error'
            ? t('pipPlaceholderError')
            : t('pipPlaceholderWaiting');
        this.labelEl.textContent = t('pipLabelNotReady');
        this.dotEl.className = 'pip-dot off';
      }

      if (!landmarks) return;

      // Mirror X to match CSS scaleX(-1) on <video>
      const lx = (1 - landmarks.leftEye.x) * w;
      const ly = landmarks.leftEye.y * h;
      const rx = (1 - landmarks.rightEye.x) * w;
      const ry = landmarks.rightEye.y * h;
      const cx = (1 - landmarks.center.x) * w;
      const cy = landmarks.center.y * h;

      // Eye baseline
      ctx.strokeStyle = 'rgba(72, 234, 185, 0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(rx, ry);
      ctx.stroke();

      // Left & right eye dots
      for (const [x, y] of [
        [lx, ly],
        [rx, ry],
      ]) {
        ctx.fillStyle = '#48eab9';
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Center crosshair
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, 7, 0, Math.PI * 2);
      ctx.moveTo(cx - 11, cy);
      ctx.lineTo(cx + 11, cy);
      ctx.moveTo(cx, cy - 11);
      ctx.lineTo(cx, cy + 11);
      ctx.stroke();
      return;
    }

    // Synthetic radar view for drag / dummy modes
    this.placeholderEl.hidden = true;
    this.dotEl.className = 'pip-dot sim';
    this.labelEl.textContent =
      mode === 'drag'
        ? t('pipLabelDrag')
        : mode === 'dummy-static'
          ? t('pipLabelDummyStatic')
          : t('pipLabelDummySweep');

    ctx.fillStyle = 'rgba(14, 24, 42, 0.92)';
    ctx.fillRect(0, 0, w, h);

    // Subtle radar grid
    ctx.strokeStyle = 'rgba(130, 178, 240, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2, h);
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 52, 0, Math.PI * 2);
    ctx.stroke();

    // Virtual head position dot
    const px = w / 2 + (filteredPose.x / 30) * (w * 0.42);
    const py = h / 2 - (filteredPose.y / 20) * (h * 0.42);
    const radius = Math.max(5, Math.min(13, 460 / Math.max(25, filteredPose.z)));

    ctx.fillStyle = 'rgba(98, 176, 255, 0.25)';
    ctx.beginPath();
    ctx.arc(px, py, radius + 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#68b7ff';
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#d8e9ff';
    ctx.font = '11px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(
      `E(${filteredPose.x.toFixed(1)}, ${filteredPose.y.toFixed(1)}, ${filteredPose.z.toFixed(0)})cm`,
      10,
      h - 10
    );
  }
}
