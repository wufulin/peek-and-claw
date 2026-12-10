import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { EyeLandmarks2D, HeadPose, TrackingConfig } from '../types';

export type HeadTrackerStatus =
  | 'idle'
  | 'loading-model'
  | 'requesting-camera'
  | 'running'
  | 'error';

export interface HeadTrackerCallbacks {
  onStatusChange?: (status: HeadTrackerStatus, message?: string) => void;
}

const AVERAGE_IPD_CM = 6.3;
const MODEL_LOCAL_URL = '/mediapipe/face_landmarker.task';
const MODEL_CDN_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

// MediaPipe FaceMesh landmark indices
const LEFT_EYE_OUTER = 33;
const LEFT_EYE_INNER = 133;
const RIGHT_EYE_INNER = 362;
const RIGHT_EYE_OUTER = 263;
const NOSE_TIP = 1;

/**
 * Webcam + MediaPipe FaceLandmarker head pose estimator.
 * All inference runs strictly locally inside the browser (WASM + WebGL GPU).
 */
export class HeadTracker {
  private faceLandmarker: FaceLandmarker | null = null;
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement;
  private callbacks: HeadTrackerCallbacks;
  private status: HeadTrackerStatus = 'idle';
  private lastVideoTime = -1;
  private lastPose: HeadPose = {
    x: 0,
    y: 0,
    z: 56,
    detected: false,
    timestamp: 0,
  };
  private lastLandmarks: EyeLandmarks2D | null = null;
  private startPromise: Promise<boolean> | null = null;

  constructor(video: HTMLVideoElement, callbacks: HeadTrackerCallbacks = {}) {
    this.video = video;
    this.callbacks = callbacks;
  }

  getStatus(): HeadTrackerStatus {
    return this.status;
  }

  getLastLandmarks(): EyeLandmarks2D | null {
    return this.lastLandmarks;
  }

  private setStatus(status: HeadTrackerStatus, message?: string): void {
    this.status = status;
    this.callbacks.onStatusChange?.(status, message);
  }

  async start(): Promise<boolean> {
    if (this.status === 'running') return true;
    if (this.startPromise) return this.startPromise;

    this.startPromise = this.doStart().finally(() => {
      this.startPromise = null;
    });
    return this.startPromise;
  }

  private async doStart(): Promise<boolean> {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        this.setStatus(
          'error',
          '当前浏览器环境不支持摄像头接口，已切换为降级交互模式'
        );
        return false;
      }

      this.setStatus('requesting-camera', '正在请求本机前置摄像头权限...');
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30, max: 60 },
        },
        audio: false,
      });

      this.video.srcObject = this.stream;
      await this.video.play();

      if (!this.faceLandmarker) {
        this.setStatus('loading-model', '正在加载本地 MediaPipe 头部追踪模型...');
        const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
        this.faceLandmarker = await this.createLandmarker(vision);
      }

      this.lastVideoTime = -1;
      this.setStatus('running', '本机前置摄像头追踪已就绪');
      return true;
    } catch (err) {
      const msg = this.formatError(err);
      this.stopStreamOnly();
      this.setStatus('error', msg);
      return false;
    }
  }

  private async createLandmarker(
    vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>
  ): Promise<FaceLandmarker> {
    // Prefer locally bundled model (instant load, zero Google CDN stall), fallback to CDN
    const modelUrls = [MODEL_LOCAL_URL, MODEL_CDN_URL];
    let lastErr: unknown = null;
    for (const modelAssetPath of modelUrls) {
      for (const delegate of ['GPU', 'CPU'] as const) {
        try {
          return await FaceLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath,
              delegate,
            },
            runningMode: 'VIDEO',
            numFaces: 1,
            minFaceDetectionConfidence: 0.5,
            minFacePresenceConfidence: 0.5,
            minTrackingConfidence: 0.5,
          });
        } catch (err) {
          lastErr = err;
        }
      }
    }
    throw lastErr ?? new Error('Failed to initialize MediaPipe FaceLandmarker');
  }

  private formatError(err: unknown): string {
    if (err instanceof DOMException) {
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        return '摄像头权限被拒绝，请在浏览器地址栏允许访问或使用鼠标拖拽模式';
      }
      if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        return '未检测到可用摄像头，已自动切换为降级视角模式';
      }
      if (err.name === 'NotReadableError') {
        return '摄像头正被其他应用占用，请关闭占用后重试';
      }
    }
    return `摄像头或追踪模型启动失败：${err instanceof Error ? err.message : String(err)}`;
  }

  /**
   * Processes the latest webcam frame if updated and returns physical eye pose (cm).
   */
  detect(nowMs: number, config: TrackingConfig): HeadPose {
    if (
      this.status !== 'running' ||
      !this.faceLandmarker ||
      this.video.readyState < 2 ||
      this.video.videoWidth === 0
    ) {
      return {
        ...this.lastPose,
        detected: false,
        timestamp: nowMs,
      };
    }

    // Only run inference when a new camera frame arrives
    if (this.video.currentTime === this.lastVideoTime) {
      return {
        ...this.lastPose,
        timestamp: nowMs,
      };
    }
    this.lastVideoTime = this.video.currentTime;

    const result = this.faceLandmarker.detectForVideo(this.video, nowMs);
    if (!result.faceLandmarks || result.faceLandmarks.length === 0) {
      this.lastLandmarks = null;
      this.lastPose = {
        ...this.lastPose,
        detected: false,
        timestamp: nowMs,
      };
      return this.lastPose;
    }

    const lm = result.faceLandmarks[0];
    const vw = this.video.videoWidth;
    const vh = this.video.videoHeight;

    const leftEye = {
      x: (lm[LEFT_EYE_OUTER].x + lm[LEFT_EYE_INNER].x) * 0.5,
      y: (lm[LEFT_EYE_OUTER].y + lm[LEFT_EYE_INNER].y) * 0.5,
    };
    const rightEye = {
      x: (lm[RIGHT_EYE_INNER].x + lm[RIGHT_EYE_OUTER].x) * 0.5,
      y: (lm[RIGHT_EYE_INNER].y + lm[RIGHT_EYE_OUTER].y) * 0.5,
    };
    const center = {
      x: (leftEye.x + rightEye.x) * 0.5,
      y: (leftEye.y + rightEye.y) * 0.5,
    };
    const noseTip = {
      x: lm[NOSE_TIP].x,
      y: lm[NOSE_TIP].y,
    };

    const dxPx = (rightEye.x - leftEye.x) * vw;
    const dyPx = (rightEye.y - leftEye.y) * vh;
    const ipdPx = Math.max(8, Math.hypot(dxPx, dyPx));

    this.lastLandmarks = { leftEye, rightEye, center, noseTip, ipdPx };

    // Compute physical 3D position (cm) from webcam pinhole geometry
    const fovHRad = (config.cameraFovDeg * Math.PI) / 180;
    const tanHalfFovH = Math.tan(fovHRad * 0.5);
    const fxPx = vw / (2 * tanHalfFovH);
    const tanHalfFovV = tanHalfFovH * (vh / vw);

    // Estimated distance from camera in cm
    const rawZ = Math.min(115, Math.max(24, (AVERAGE_IPD_CM * fxPx) / ipdPx));

    // Mirror X: viewer moves left -> u increases (> 0.5) -> eyeX < 0
    // Invert Y: viewer moves up -> v decreases (< 0.5) -> eyeY > 0
    const xNorm = -(center.x - 0.5);
    const yNorm = -(center.y - 0.5);

    const eyeX = 2 * xNorm * rawZ * tanHalfFovH;
    const eyeY = 2 * yNorm * rawZ * tanHalfFovV + config.cameraOffsetYCm;

    this.lastPose = {
      x: eyeX,
      y: eyeY,
      z: rawZ,
      detected: true,
      timestamp: nowMs,
    };
    return this.lastPose;
  }

  private stopStreamOnly(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.video.srcObject = null;
  }

  stop(): void {
    this.stopStreamOnly();
    this.lastLandmarks = null;
    if (this.status === 'running') {
      this.setStatus('idle');
    }
  }

  dispose(): void {
    this.stop();
    this.faceLandmarker?.close();
    this.faceLandmarker = null;
  }
}
