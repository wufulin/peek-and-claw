import {
  DEFAULT_GRIP_PRESET,
  GRIP_PRESETS,
  type GripPresetId,
} from '../physics/PhysicsConfig';
import type { ClawGrabTelemetry } from '../physics/ClawPhysicsWorld';
import { DEFAULT_TRACKING_CONFIG, type RuntimeMetrics, type TrackingConfig } from '../types';

interface SliderDef {
  key: keyof TrackingConfig;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

interface ToggleDef {
  key: keyof TrackingConfig;
  label: string;
}

const SLIDERS: SliderDef[] = [
  { key: 'parallaxGain', label: '视差增益 (Gain)', min: 0.4, max: 2.2, step: 0.05, unit: 'x' },
  { key: 'depthGain', label: 'Z 轴纵深敏感度', min: 0, max: 1.5, step: 0.05, unit: 'x' },
  { key: 'deadzoneCm', label: '死区防抖阈值', min: 0, max: 1.2, step: 0.05, unit: 'cm' },
  { key: 'minCutoffHz', label: 'One-Euro 静止截止频率', min: 0.1, max: 3.0, step: 0.05, unit: 'Hz' },
  { key: 'beta', label: 'One-Euro 快速跟手系数', min: 0.005, max: 0.2, step: 0.005 },
  { key: 'cameraFovDeg', label: '摄像头水平视角 FOV', min: 45, max: 85, step: 1, unit: '°' },
  { key: 'cameraOffsetYCm', label: '摄像头上边框偏移 Y', min: -5, max: 20, step: 0.5, unit: 'cm' },
];

const TOGGLES: ToggleDef[] = [
  { key: 'useFluffylandTheme', label: '绒绒屋精修物理橱窗（取消切回白模）' },
  { key: 'stabilizationEnabled', label: '启用 Deadzone + One-Euro 稳像' },
  { key: 'showGlassReflection', label: '显示前玻璃动态反光层' },
  { key: 'showDepthGrid', label: '显示机台内部深度参照网格' },
  { key: 'showPhysicsColliders', label: '显示 Rapier3D 物理碰撞体线框' },
];

export class DebugPanel {
  private readonly container: HTMLElement;
  private readonly config: TrackingConfig;
  private readonly onChange: () => void;
  private readonly onResetCalibration: () => void;
  private readonly onGripPresetChange?: (preset: GripPresetId) => void;

  private readonly sliderInputs = new Map<
    keyof TrackingConfig,
    { input: HTMLInputElement; readout: HTMLElement }
  >();
  private readonly toggleInputs = new Map<
    keyof TrackingConfig,
    HTMLInputElement
  >();
  private gripPresetSelect: HTMLSelectElement | null = null;
  private readonly telemetryEl: HTMLElement;

  constructor(
    container: HTMLElement,
    config: TrackingConfig,
    onChange: () => void,
    onResetCalibration: () => void,
    onGripPresetChange?: (preset: GripPresetId) => void
  ) {
    this.container = container;
    this.config = config;
    this.onChange = onChange;
    this.onResetCalibration = onResetCalibration;
    this.onGripPresetChange = onGripPresetChange;

    this.telemetryEl = document.createElement('div');
    this.telemetryEl.className = 'telemetry-box';
    this.container.appendChild(this.telemetryEl);

    this.buildControls();
  }

  private buildControls(): void {
    const toggleSection = document.createElement('div');
    toggleSection.className = 'panel-section';
    for (const def of TOGGLES) {
      const row = document.createElement('label');
      row.className = 'toggle-row';

      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = Boolean(this.config[def.key]);
      input.addEventListener('change', () => {
        (this.config as unknown as Record<string, unknown>)[def.key] =
          input.checked;
        this.onChange();
      });

      const span = document.createElement('span');
      span.textContent = def.label;

      row.append(input, span);
      toggleSection.appendChild(row);
      this.toggleInputs.set(def.key, input);
    }
    this.container.appendChild(toggleSection);

    // Physical Claw Grip Feel Preset selector (Phase 2)
    const presetSection = document.createElement('div');
    presetSection.className = 'panel-section';
    const presetRow = document.createElement('div');
    presetRow.className = 'slider-row';
    const presetMeta = document.createElement('div');
    presetMeta.className = 'slider-meta';
    const presetLabel = document.createElement('span');
    presetLabel.textContent = '抓力手感预设';
    const presetSelect = document.createElement('select');
    presetSelect.id = 'debug-grip-preset';
    presetSelect.className = 'panel-select';
    for (const key of ['casual', 'arcade', 'hardcore'] as GripPresetId[]) {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = GRIP_PRESETS[key].labelCn;
      if (key === DEFAULT_GRIP_PRESET) opt.selected = true;
      presetSelect.appendChild(opt);
    }
    presetSelect.addEventListener('change', () => {
      this.onGripPresetChange?.(presetSelect.value as GripPresetId);
    });
    presetMeta.append(presetLabel, presetSelect);
    presetRow.appendChild(presetMeta);
    presetSection.appendChild(presetRow);
    this.container.appendChild(presetSection);
    this.gripPresetSelect = presetSelect;

    const sliderSection = document.createElement('div');
    sliderSection.className = 'panel-section';
    for (const def of SLIDERS) {
      const wrap = document.createElement('div');
      wrap.className = 'slider-row';

      const top = document.createElement('div');
      top.className = 'slider-meta';

      const label = document.createElement('span');
      label.textContent = def.label;

      const readout = document.createElement('strong');
      const val = Number(this.config[def.key]);
      readout.textContent = this.formatVal(val, def.step, def.unit);

      top.append(label, readout);

      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(def.min);
      input.max = String(def.max);
      input.step = String(def.step);
      input.value = String(val);
      input.addEventListener('input', () => {
        const num = Number(input.value);
        (this.config as unknown as Record<string, unknown>)[def.key] = num;
        readout.textContent = this.formatVal(num, def.step, def.unit);
        this.onChange();
      });

      wrap.append(top, input);
      sliderSection.appendChild(wrap);
      this.sliderInputs.set(def.key, { input, readout });
    }
    this.container.appendChild(sliderSection);

    const actions = document.createElement('div');
    actions.className = 'panel-actions';

    const resetBtn = document.createElement('button');
    resetBtn.className = 'panel-btn';
    resetBtn.textContent = '恢复默认参数';
    resetBtn.addEventListener('click', () => {
      Object.assign(this.config, DEFAULT_TRACKING_CONFIG);
      this.syncFromConfig();
      this.onResetCalibration();
      this.onChange();
    });

    actions.appendChild(resetBtn);
    this.container.appendChild(actions);
  }

  private formatVal(val: number, step: number, unit = ''): string {
    const decimals = step < 0.01 ? 3 : step < 0.1 ? 2 : step < 1 ? 1 : 0;
    return `${val.toFixed(decimals)}${unit}`;
  }

  syncFromConfig(): void {
    for (const def of SLIDERS) {
      const entry = this.sliderInputs.get(def.key);
      if (!entry) continue;
      const val = Number(this.config[def.key]);
      entry.input.value = String(val);
      entry.readout.textContent = this.formatVal(val, def.step, def.unit);
    }
    for (const def of TOGGLES) {
      const input = this.toggleInputs.get(def.key);
      if (input) input.checked = Boolean(this.config[def.key]);
    }
  }

  public setGripPresetValue(preset: GripPresetId): void {
    if (this.gripPresetSelect) {
      this.gripPresetSelect.value = preset;
    }
  }

  updateTelemetry(m: RuntimeMetrics, grab?: ClawGrabTelemetry | null): void {
    const fp = m.filteredPose;
    const rp = m.rawPose;
    const grabQualityLabel =
      grab?.lastGrabQuality === 'solid'
        ? '稳固 (solid)'
        : grab?.lastGrabQuality === 'unstable'
          ? '摇晃 (unstable)'
          : grab?.lastGrabQuality === 'miss'
            ? '未抓牢 (miss)'
            : '待机 (none)';
    const marginClass =
      (grab?.gripMargin ?? 0) >= 1.25
        ? 'ok'
        : (grab?.gripMargin ?? 0) >= 0.9
          ? 'warn'
          : '';
    const anglesText = grab
      ? grab.prongAngles.map((a) => `${((a * 180) / Math.PI).toFixed(0)}°`).join('/')
      : '—';
    this.telemetryEl.innerHTML = `
      <div class="tele-row"><span>渲染帧率</span><strong>${m.fps.toFixed(0)} FPS (${m.frameTimeMs.toFixed(1)} ms)</strong></div>
      <div class="tele-row"><span>原始抖动 (未滤波)</span><strong>${m.rawJitterPx.toFixed(2)} px</strong></div>
      <div class="tele-row"><span>稳像后抖动</span><strong class="${m.filteredJitterPx < 1.0 ? 'ok' : 'warn'}">${m.filteredJitterPx.toFixed(2)} px</strong></div>
      <div class="tele-row"><span>抓取质量</span><strong id="tele-grab-quality" class="${marginClass}">${grabQualityLabel}</strong></div>
      <div class="tele-row"><span>握持裕度 / 锚点</span><strong id="tele-grip-margin" class="${marginClass}">${(grab?.gripMargin ?? 0).toFixed(2)}× (${grab?.activeAnchorCount ?? 0})</strong></div>
      <div class="tele-row"><span>爪臂物理角</span><strong id="tele-prong-angles">${anglesText}</strong></div>
      <div class="tele-row"><span>人眼滤波坐标 (cm)</span><strong>${fp.x.toFixed(1)}, ${fp.y.toFixed(1)}, ${fp.z.toFixed(1)}</strong></div>
      <div class="tele-row"><span>原始输入坐标 (cm)</span><strong>${rp.x.toFixed(1)}, ${rp.y.toFixed(1)}, ${rp.z.toFixed(1)}</strong></div>
    `;
  }
}
