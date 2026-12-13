import './styles/main.css';
import './styles/arcade.css';
import { CLAW_BOUNDS, OPENING_DISPLAY } from './physics/PhysicsConfig';
import { cabinetViewport } from './scene/CabinetViewport';
import { ArcadeDeck } from './scene/ArcadeDeck';
import { COIN_RULES } from './arcade/CoinPlay';
import { readChallenge } from './arcade/Challenge';
import { ChallengeUI } from './ui/ChallengeUI';
import { ArcadeControls } from './arcade/ArcadeControls';
import * as THREE from 'three';
import {
  applyDocumentLocaleMeta,
  getLocale,
  setLocale,
  subscribeLocale,
  t,
  LANGUAGES,
  type Locale,
  type MessageKey,
} from './i18n';
import { plushText } from './i18n/plush';
import {
  ArcadeAudioEngine,
  type AudioSettings,
  type BgmTrackId,
} from './audio/ArcadeAudioEngine';
import { OffAxisCamera } from './camera/OffAxisCamera';
import {
  ClawPhysicsWorld,
  type ClawGrabTelemetry,
  type ClawPhase,
  type ClawSimulationSnapshot,
  type GripPresetId,
  type TestScenarioName,
  type TestScenarioResult,
} from './physics/ClawPhysicsWorld';
import type { ExposedPlushCandidate, PileMetrics } from './physics/PhysicsProbe';
import type { PileLayout } from './physics/plush/PileGenerator';
import { SPECIES_ORDER } from './physics/plush/PlushCatalog';
import { GlassReflection } from './scene/GlassReflection';
import { PhysicsDebugOverlay } from './scene/PhysicsDebugOverlay';
import { createArcadeEnvironment } from './scene/PlushMaterials';
import {
  evaluateSpeciesColliderCoverage,
  type SpeciesColliderCoverageReport,
} from './scene/PlushInstancePool';
import { FLUFFYLAND_CAST } from './scene/FluffylandPlushies';
import {
  FluffylandCabinet,
  type CabinetController,
} from './scene/FluffylandCabinet';
import { WhiteboxCabinet } from './scene/WhiteboxCabinet';
import { CollectionStore } from './storage/CollectionStore';
import type { AiDifficulty } from './race/ArcadeAiRival';
import {
  RaceController,
  type RaceDurationSec,
  type RaceSnapshot,
} from './race/RaceController';
import { HeadTracker } from './tracking/HeadTracker';
import { HeadPoseStabilizer, softClamp } from './tracking/OneEuroFilter';
import { VirtualHead } from './tracking/VirtualHead';
import {
  DEFAULT_TRACKING_CONFIG,
  type HeadPose,
  type InputSourceMode,
  type RuntimeMetrics,
  type TrackingConfig,
} from './types';
import { CameraPreview } from './ui/CameraPreview';
import { DebugPanel } from './ui/DebugPanel';
import { renderFluffylandPortraits } from './ui/PlushPortraitRenderer';
import { CollectionUI } from './ui/CollectionModal';
import { RaceModeUI } from './ui/RaceModeUI';
import { VinylPlayerUI } from './ui/VinylPlayerModal';

interface PeekClawDebugApi {
  setSource: (mode: InputSourceMode) => Promise<void>;
  setTheme: (theme: 'fluffyland' | 'whitebox') => void;
  setManualHeadPose: (x: number, y: number, z: number) => void;
  setStabilizationEnabled: (enabled: boolean) => void;
  setDummyNoiseAmplitude: (cm: number) => void;
  setPipVisible: (visible: boolean) => void;
  calibrateNow: () => void;
  resetJitterWindow: () => void;
  getMetrics: () => RuntimeMetrics;
  getConfig: () => TrackingConfig;
  // Phase 3 + Pile Physics hooks
  isPhysicsReady: () => boolean;
  setClawPosition: (x: number, z: number) => void;
  setGantryInput: (ix: number, iz: number) => void;
  insertCoin: () => boolean;
  dropClaw: () => boolean;
  resetPlushies: (opts?: { animatePour?: boolean; seed?: number }) => void;
  getClawSnapshot: () => ClawSimulationSnapshot | null;
  getGrabTelemetry: () => ClawGrabTelemetry | null;
  getGripPreset: () => GripPresetId;
  setGripPreset: (preset: GripPresetId) => void;
  getVisualProngAngles: () => [number, number, number];
  getPileMetrics: () => PileMetrics | null;
  getExposedPlushies: (limit?: number) => ExposedPlushCandidate[];
  getLayout: () => PileLayout | null;
  getLayoutHash: () => string;
  applyLayout: (layout: PileLayout) => void;
  setDebugColliders: (enabled: boolean) => void;
  getRenderStats: () => {
    calls: number;
    triangles: number;
    lines: number;
    points: number;
  };
  evaluateColliderCoverage: () => SpeciesColliderCoverageReport[];
  // Phase 3 Drop, Bounce, Capture, Auto-Restock & Feedback hooks
  spawnTestScenario: (
    name: TestScenarioName,
    opts?: { offsetX?: number; orientationIndex?: number; seed?: number }
  ) => TestScenarioResult;
  getAudioEventCount: () => number;
  resetAudioEventCount: () => void;
  getReticleDebugState: () => ReturnType<FluffylandCabinet['getReticleDebugState']>;
  getShadowedInstanceIds: () => string[];
  getDisplayRailDebugInfo: () => ReturnType<
    FluffylandCabinet['getDisplayRailDebugInfo']
  >;
  getSlipEventCount: () => number;
  setAutoRestockEnabled: (enabled: boolean) => void;
  // Audio, Blind Vinyl & Collection Drawer hooks
  openCollection: () => void;
  closeCollection: () => void;
  getCollectionSnapshot: () => ReturnType<CollectionStore['getSnapshot']>;
  clearCollection: () => void;
  isCaptureCardVisible: () => boolean;
  hideCaptureCard: () => void;
  openVinylPlayer: () => void;
  closeVinylPlayer: () => void;
  selectBgmTrack: (trackId: BgmTrackId) => void;
  setStylesRevealed: (revealed: boolean) => void;
  toggleMute: () => void;
  getAudioSettings: () => AudioSettings;
  setHudCollapsed: (opts: { top?: boolean; bottom?: boolean }) => void;
  getHudState: () => { topCollapsed: boolean; bottomCollapsed: boolean };
  setLocale: (locale: Locale) => void;
  getLocale: () => Locale;
  dismissOnboarding: () => void;
  // Phase 5A Timed Race & Live Rival Bay hooks
  openRaceLobby: () => void;
  closeRaceLobby: () => void;
  startAiRace: (opts?: {
    durationSec?: RaceDurationSec;
    laserGuide?: boolean;
    difficulty?: AiDifficulty;
    seed?: number;
  }) => void;
  exitRace: () => void;
  setRaceRemainingSec: (sec: number) => void;
  getRaceSnapshot: () => RaceSnapshot;
  isRivalBayLive: () => boolean;
  // Phase 5B Online 4-Char Room Code PvP & Phase 4 Sync hooks
  setRacerName: (name: string) => void;
  createOnlineRoom: () => Promise<boolean>;
  joinOnlineRoom: (code: string) => Promise<boolean>;
  startOnlineMatch: (seed?: number) => void;
  requestRematch: () => void;
  getNetSyncStats: () => ReturnType<RaceController['getNetSyncStats']>;
  getRivalSnapshot: () => ClawSimulationSnapshot | null;
  getRivalVisualProngAngles: () => [number, number, number];
}

declare global {
  interface Window {
    __PEEK_CLAW__?: PeekClawDebugApi;
  }
}

function getPhaseLabel(phase: ClawPhase): string {
  const keyMap: Record<ClawPhase, MessageKey> = {
    IDLE: 'phaseIDLE',
    LOWERING: 'phaseLOWERING',
    GRABBING: 'phaseGRABBING',
    LIFTING: 'phaseLIFTING',
    RETURNING: 'phaseRETURNING',
    RELEASING: 'phaseRELEASING',
    SCORING: 'phaseSCORING',
  };
  return t(keyMap[phase]);
}

class SlidingJitterMeter {
  private readonly maxSamples: number;
  private readonly xs: number[] = [];
  private readonly ys: number[] = [];

  constructor(maxSamples = 60) {
    this.maxSamples = maxSamples;
  }

  push(x: number, y: number): number {
    this.xs.push(x);
    this.ys.push(y);
    if (this.xs.length > this.maxSamples) {
      this.xs.shift();
      this.ys.shift();
    }
    if (this.xs.length < 4) return 0;

    let meanX = 0;
    let meanY = 0;
    for (let i = 0; i < this.xs.length; i++) {
      meanX += this.xs[i];
      meanY += this.ys[i];
    }
    meanX /= this.xs.length;
    meanY /= this.ys.length;

    let sumSq = 0;
    for (let i = 0; i < this.xs.length; i++) {
      const dx = this.xs[i] - meanX;
      const dy = this.ys[i] - meanY;
      sumSq += dx * dx + dy * dy;
    }
    return Math.sqrt(sumSq / this.xs.length);
  }

  reset(): void {
    this.xs.length = 0;
    this.ys.length = 0;
  }
}

function bootstrap(): void {
  const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
  const video = document.getElementById('webcam-video') as HTMLVideoElement;
  const overlayCanvas = document.getElementById(
    'overlay-canvas'
  ) as HTMLCanvasElement;
  const pipDot = document.getElementById('pip-dot') as HTMLElement;
  const pipLabel = document.getElementById('pip-label') as HTMLElement;
  const pipPlaceholder = document.getElementById(
    'pip-placeholder'
  ) as HTMLElement;
  const cameraPip = document.getElementById('camera-pip') as HTMLElement;
  const debugPanelEl = document.getElementById('debug-panel') as HTMLElement;
  const debugPanelBody = document.getElementById(
    'debug-panel-body'
  ) as HTMLElement;
  const statusBanner = document.getElementById('status-banner') as HTMLElement;
  const statusBannerText = document.getElementById(
    'status-banner-text'
  ) as HTMLElement;
  const retryCameraBtn = document.getElementById(
    'btn-retry-camera'
  ) as HTMLButtonElement;

  const capturePill = document.getElementById('capture-pill') as HTMLButtonElement;
  const clawStatePill = document.getElementById('claw-state-pill') as HTMLElement;
  const fpsPill = document.getElementById('fps-pill') as HTMLElement;
  const jitterPill = document.getElementById('jitter-pill') as HTMLElement;
  const modePill = document.getElementById('mode-pill') as HTMLElement;

  const resetPlushBtn = document.getElementById(
    'btn-reset-plush'
  ) as HTMLButtonElement;
  const openVinylBtn = document.getElementById(
    'btn-open-vinyl'
  ) as HTMLButtonElement;
  const quickMuteBtn = document.getElementById(
    'btn-quick-mute'
  ) as HTMLButtonElement;
  const captureToast = document.getElementById('capture-toast') as HTMLElement;
  const captureToastText = document.getElementById(
    'capture-toast-text'
  ) as HTMLElement;
  const captureCardEl = document.getElementById('capture-card') as HTMLElement;
  const collectionModalEl = document.getElementById(
    'collection-modal'
  ) as HTMLElement;
  const vinylModalEl = document.getElementById('vinyl-modal') as HTMLElement;
  const openRaceBtn = document.getElementById('btn-open-race') as HTMLButtonElement;
  const raceHudOverlayEl = document.getElementById(
    'race-hud-overlay'
  ) as HTMLElement;
  const raceLobbyModalEl = document.getElementById(
    'race-lobby-modal'
  ) as HTMLElement;
  const raceResultModalEl = document.getElementById(
    'race-result-modal'
  ) as HTMLElement;

  const hudTopTray = document.getElementById('hud-top-tray') as HTMLElement;
  const hudBottomTray = document.getElementById('hud-bottom-tray') as HTMLElement;
  const toggleTopHudBtn = document.getElementById(
    'btn-toggle-top-hud'
  ) as HTMLButtonElement;
  const toggleBottomHudBtn = document.getElementById(
    'btn-toggle-bottom-hud'
  ) as HTMLButtonElement;
  const topHudMiniDex = document.getElementById(
    'top-hud-mini-dex'
  ) as HTMLElement;
  const languageMenus = document.querySelectorAll<HTMLSelectElement>('#btn-toggle-lang, #btn-onboard-lang');
  for (const menu of languageMenus) {
    for (const [locale, { name, tag }] of Object.entries(LANGUAGES)) {
      const option = new Option(name, locale);
      option.lang = tag;
      menu.add(option);
    }
  }
  const openGuideBtn = document.getElementById(
    'btn-open-guide'
  ) as HTMLButtonElement | null;
  const onboardingModalEl = document.getElementById(
    'onboarding-modal'
  ) as HTMLElement | null;
  const onboardCameraBtn = document.getElementById(
    'btn-onboard-camera'
  ) as HTMLButtonElement | null;
  const onboardMouseBtn = document.getElementById(
    'btn-onboard-mouse'
  ) as HTMLButtonElement | null;

  const applyStaticI18n = () => {
    applyDocumentLocaleMeta();
    document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
      const key = el.dataset.i18n as MessageKey | undefined;
      if (key) el.textContent = t(key, key === 'onboardSubtitle' ? { seconds: COIN_RULES.seconds } : undefined);
    });
    document.querySelectorAll<HTMLElement>('[data-i18n-html]').forEach((el) => {
      const key = el.dataset.i18nHtml as MessageKey | undefined;
      if (key) el.innerHTML = t(key);
    });
    document.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach((el) => {
      const key = el.dataset.i18nTitle as MessageKey | undefined;
      if (key) el.title = t(key);
    });
    document.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((el) => {
      const key = el.dataset.i18nAria as MessageKey | undefined;
      if (key) el.setAttribute('aria-label', t(key));
    });
    for (const menu of languageMenus) menu.value = getLocale();
  };
  applyStaticI18n();

  // Collapsible HUD persistence (collapsed by default for clean unobstructed 3D cabinet)
  const HUD_STORAGE_KEY = 'peek-and-claw:hud:v1';
  const hudState = { topCollapsed: true, bottomCollapsed: true };
  try {
    const rawHud = window.localStorage.getItem(HUD_STORAGE_KEY);
    if (rawHud) {
      const parsed = JSON.parse(rawHud) as Partial<typeof hudState>;
      if (typeof parsed.topCollapsed === 'boolean') {
        hudState.topCollapsed = parsed.topCollapsed;
      }
      if (typeof parsed.bottomCollapsed === 'boolean') {
        hudState.bottomCollapsed = parsed.bottomCollapsed;
      }
    }
  } catch {
    // ignore storage failures
  }

  const applyHudState = () => {
    hudTopTray.classList.toggle('collapsed', hudState.topCollapsed);
    toggleTopHudBtn.setAttribute('aria-expanded', String(!hudState.topCollapsed));
    hudBottomTray.classList.toggle('collapsed', hudState.bottomCollapsed);
    toggleBottomHudBtn.setAttribute(
      'aria-expanded',
      String(!hudState.bottomCollapsed)
    );
    try {
      window.localStorage.setItem(HUD_STORAGE_KEY, JSON.stringify(hudState));
    } catch {
      // ignore storage failures
    }
  };
  applyHudState();

  const config: TrackingConfig = { ...DEFAULT_TRACKING_CONFIG };

  // Web Audio Engine & Persistent Fluffyland Collection Store
  const audioEngine = new ArcadeAudioEngine();
  const collectionStore = new CollectionStore();

  const unlockAudioOnce = () => {
    audioEngine.unlock();
  };
  window.addEventListener('pointerdown', unlockAudioOnce, { once: true });
  window.addEventListener('keydown', unlockAudioOnce, { once: true });

  // Three.js Renderer & Scene
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.08;
  // Disable autoReset so multi-pass Race Mode (main viewport + PiP monitor) accumulates true total draw calls
  renderer.info.autoReset = false;
  let lastFrameRenderStats = { calls: 0, triangles: 0, lines: 0, points: 0 };
  let slipEventCount = 0;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xcce2f8);
  const arcadeEnv = createArcadeEnvironment(renderer);
  const deck = new ArcadeDeck(arcadeEnv);
  scene.environment = arcadeEnv;
  scene.environmentIntensity = 0.42;

  // Render crisp 3D studio portraits for all 9 original Fluffyland plushies
  const plushPortraits = renderFluffylandPortraits(renderer, arcadeEnv);
  const cast = document.getElementById('arcade-cast')!;
  for (const id of ['seasalt_penguin', 'honey_bear', 'cream_bunny']) {
    const portrait = new Image();
    portrait.src = plushPortraits.get(id)!;
    cast.append(portrait);
  }
  const collectionUI = new CollectionUI(
    captureCardEl,
    collectionModalEl,
    collectionStore,
    audioEngine,
    plushPortraits
  );
  const vinylPlayerUI = new VinylPlayerUI(vinylModalEl, audioEngine);

  const syncAudioButtons = () => {
    const s = audioEngine.getSettings();
    quickMuteBtn.textContent = t(s.muted ? 'unmuteSound' : 'muteSound');
  };
  audioEngine.subscribe(syncAudioButtons);
  syncAudioButtons();

  const fluffylandCabinet = new FluffylandCabinet();
  const physicsDebugOverlay = new PhysicsDebugOverlay();
  fluffylandCabinet.root.add(physicsDebugOverlay.lineSegments);
  const whiteboxCabinet = new WhiteboxCabinet();
  whiteboxCabinet.root.visible = !config.useFluffylandTheme;
  fluffylandCabinet.root.visible = config.useFluffylandTheme;
  scene.add(fluffylandCabinet.root);
  scene.add(whiteboxCabinet.root);

  const getActiveCabinet = (): CabinetController =>
    config.useFluffylandTheme ? fluffylandCabinet : whiteboxCabinet;

  const syncThemeVisibility = () => {
    fluffylandCabinet.root.visible = config.useFluffylandTheme;
    whiteboxCabinet.root.visible = !config.useFluffylandTheme;
    fluffylandCabinet.setGridVisible(config.showDepthGrid);
    whiteboxCabinet.setGridVisible(config.showDepthGrid);
    physicsDebugOverlay.setEnabled(config.showPhysicsColliders);
  };
  syncThemeVisibility();

  // Toast helper for slips & quick status
  let toastTimeoutId: number | null = null;
  const showGameToast = (message: string, isSlip = false) => {
    captureToastText.textContent = message;
    captureToast.classList.toggle('slip', isSlip);
    captureToast.hidden = false;
    if (toastTimeoutId !== null) window.clearTimeout(toastTimeoutId);
    toastTimeoutId = window.setTimeout(() => {
      captureToast.hidden = true;
      toastTimeoutId = null;
    }, 2600);
  };

  // Rapier3D Physics World wired to Audio SFX & Fluffyland Collection Showcase
  let latestClawSnapshot: ClawSimulationSnapshot | null = null;
  let syntheticGantryInput = { x: 0, z: 0 };

  const syncCollectionPill = () => {
    const unique = collectionStore.getUniqueCount();
    topHudMiniDex.textContent = `${unique}/${FLUFFYLAND_CAST.length}`;
  };
  collectionStore.subscribe(syncCollectionPill);
  syncCollectionPill();

  let lastClawPhase: ClawPhase = 'IDLE';
  const updateClawHud = (phase: ClawPhase) => {
    lastClawPhase = phase;
    clawStatePill.innerHTML = `${t('clawStateLabel')}: <strong class="${phase === 'SCORING' ? 'ok' : ''}">${getPhaseLabel(phase)}</strong>`;
    syncCollectionPill();
  };

  const bezel = document.querySelector('.bezel')!;
  const celebratePrize = () => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    bezel.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(1.55)' },
      { filter: 'brightness(1)' }], { duration: 440, iterations: 3 });
    for (let i = -3; i <= 3; i++) {
      const star = document.createElement('span');
      star.className = 'prize-star';
      star.textContent = '★';
      bezel.append(star);
      const top = 4 + (3 - Math.abs(i)) * 1.5;
      const burst = star.animate([
        { transform: 'scale(0)' },
        { transform: `translate(${i * 1.4}em, -${top}em) rotate(${i * 45}deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${i * 1.8}em, -${top - 2}em) scale(.5)`, opacity: 0 },
      ], { duration: 900, easing: 'ease-out' });
      burst.onfinish = () => star.remove();
    }
  };

  let openingLayout: PileLayout;
  let soloAttempt = false;
  const physicsWorld = new ClawPhysicsWorld({
    onPhaseChange(phase) {
      updateClawHud(phase);
      if (phase === 'IDLE' && soloAttempt) {
        soloAttempt = false;
        if (!raceController.isRaceInProgress()) showGameToast(t('tryAgain'), true);
      }
      if (phase === 'LOWERING') {
        soloAttempt = !raceController.isRaceInProgress();
        audioEngine.setGantryMoving(false);
        audioEngine.playClawDrop();
      } else if (phase === 'GRABBING') {
        audioEngine.playProngClose();
      } else if (phase === 'LIFTING') {
        audioEngine.playClawLift();
      } else if (phase === 'RELEASING') {
        audioEngine.playClawRelease();
      }
    },
    onCapture(id, nameCn) {
      soloAttempt = false;
      const record = collectionStore.recordCapture(id);
      const meta = FLUFFYLAND_CAST.find((m) => m.id === id);
      updateClawHud('SCORING');
      audioEngine.playCaptureFanfare(meta?.rarity ?? 'common');

      if (raceController.isRaceInProgress()) {
        raceController.notifyPlayerCapture(id, nameCn);
        return;
      }

      const plush = meta && plushText(meta);
      if (plush) audioEngine.speakCapture(plush.voiceLine);
      const layout = physicsWorld.getLayout();
      const share = challenges.prepare({
        kind: 'solo', layout: layout === openingLayout ? null : layout,
        target: id, grip: physicsWorld.getGripPreset(),
      });
      const active = challenges.active;
      const completed = !!active && active.kind !== 'race' && active.target === id;
      collectionUI.showCaptureCard(id, record, share, completed);
      if (completed) challenges.active = null;
      celebratePrize();
      showGameToast(
        t('toastCaptured', {
          name: plush?.name ?? nameCn,
          unique: record.uniqueCount,
          total: record.totalCast,
        }),
        false
      );
    },
    onSlip(id, nameCn) {
      soloAttempt = false;
      slipEventCount++;
      audioEngine.playSlipSigh();
      if (!raceController.isRaceInProgress()) {
        const meta = FLUFFYLAND_CAST.find((m) => m.id === id);
        const displayName = meta ? plushText(meta).name : nameCn;
        showGameToast(t('toastSlip', { name: displayName }), true);
      }
    },
    onContactImpulse(kind, impulseMag) {
      audioEngine.playCollisionSfx(kind, impulseMag);
    },
  });

  const challenges = new ChallengeUI(plushPortraits, () => physicsWorld.getGripPreset());
  const raceController = new RaceController(physicsWorld, audioEngine);
  const raceModeUI = new RaceModeUI(
    raceLobbyModalEl,
    raceHudOverlayEl,
    raceResultModalEl,
    raceController,
    audioEngine,
    plushPortraits,
    challenges
  );
  const raceReady = raceController.init();

  let pipExplicitlyHidden = true;
  const syncPipVisibility = () => {
    const hideForRace = raceController.isRaceInProgress();
    cameraPip.style.display =
      pipExplicitlyHidden || hideForRace ? 'none' : '';
  };

  raceController.subscribe((rSnap) => {
    fluffylandCabinet.setLaserGuideEnabled(rSnap.laserGuide);
    syncPipVisibility();
    openRaceBtn.hidden = rSnap.status !== 'IDLE' && rSnap.status !== 'LOBBY';
    if (rSnap.status === 'IDLE' && challenges.active?.kind === 'race') challenges.active = null;
    if (rSnap.status === 'COUNTDOWN') {
      challenges.close();
      if (challenges.active?.kind !== 'race' || challenges.active.layout.seed !== rSnap.matchSeed) {
        challenges.active = null;
      }
      collectionUI.hideCaptureCard();
      captureToast.hidden = true;
      hudState.topCollapsed = true;
      hudState.bottomCollapsed = true;
      applyHudState();
    }
  });

  document.getElementById('btn-preview')!.addEventListener('click', () => {
    pipExplicitlyHidden = !pipExplicitlyHidden;
    syncPipVisibility();
  });
  syncPipVisibility();

  const physicsInitPromise = physicsWorld.init(OPENING_DISPLAY.seed, OPENING_DISPLAY.frontRow).then(() => {
    openingLayout = physicsWorld.getLayout();
    latestClawSnapshot = physicsWorld.getSnapshot();
    fluffylandCabinet.syncFromPhysics(latestClawSnapshot, 0);
    updateClawHud(latestClawSnapshot.phase);
  });

  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  const camera = new OffAxisCamera(config.screenHeightCm, aspect, 1.0, 320.0);
  const rawCompareCamera = new OffAxisCamera(
    config.screenHeightCm,
    aspect,
    1.0,
    320.0
  );
  // Telephoto camera centered strictly on Unit 02 (x = +26.5, width = 24cm, height = 22cm)
  // Aspect 248:172 (~1.44) + FOV 25° pitched to -2.05 frames BOTH ceiling claw AND front floor/chute!
  const rivalMonitorCamera = new THREE.PerspectiveCamera(25, 248 / 172, 8.0, 95.0);
  rivalMonitorCamera.position.set(27.0, 1.35, 25.5);
  rivalMonitorCamera.lookAt(27.0, -2.05, -19.5);

  const glassReflection = new GlassReflection(
    camera.screenWidth,
    camera.screenHeight
  );
  scene.add(glassReflection.group);

  // Tracking subsystems
  const stabilizer = new HeadPoseStabilizer();
  const virtualHead = new VirtualHead();
  let sourceMode: InputSourceMode = 'camera';
  let calibrationOffset = { x: 0, y: 0, z: 0 };
  let lastDetectedTimeMs = performance.now();
  let lastValidRawPose: HeadPose = {
    x: 0,
    y: 0,
    z: config.defaultEyeZCm,
    detected: false,
    timestamp: performance.now(),
  };

  // Drag fallback state
  const dragPose = { x: 0, y: 0, z: config.defaultEyeZCm };
  let dragPointer: number | undefined;
  let lastPointer = { x: 0, y: 0 };

  const keys = new Set<string>();

  const showBanner = (text: string | null, showRetry = false) => {
    if (!text) {
      statusBanner.hidden = true;
      return;
    }
    statusBannerText.textContent = text;
    retryCameraBtn.hidden = !showRetry;
    statusBanner.hidden = false;
  };

  const headTracker = new HeadTracker(video, {
    onStatusChange(status, msg) {
      if (status === 'requesting-camera' || status === 'loading-model') {
        showBanner(msg ?? t('bannerCameraInit'), false);
      } else if (status === 'running') {
        showBanner(null);
      } else if (status === 'error') {
        showBanner(msg ?? t('bannerCameraFallback'), true);
        if (sourceMode === 'camera') {
          void setSourceMode('drag');
        }
      }
    },
  });

  const cameraPreview = new CameraPreview(
    overlayCanvas,
    pipDot,
    pipLabel,
    pipPlaceholder
  );

  const jitterAnchor = new THREE.Vector3();
  const filteredJitterMeter = new SlidingJitterMeter(60);
  const rawJitterMeter = new SlidingJitterMeter(60);

  const calibrateNow = () => {
    calibrationOffset = {
      x: lastValidRawPose.x,
      y: lastValidRawPose.y,
      z: lastValidRawPose.z - config.defaultEyeZCm,
    };
    stabilizer.reset(0, 0, config.defaultEyeZCm, performance.now());
    filteredJitterMeter.reset();
    rawJitterMeter.reset();
    audioEngine.playUiClick();
  };

  const resetCalibration = () => {
    calibrationOffset = { x: 0, y: 0, z: 0 };
    stabilizer.reset(0, 0, config.defaultEyeZCm, performance.now());
    filteredJitterMeter.reset();
    rawJitterMeter.reset();
  };

  const debugPanel = new DebugPanel(
    debugPanelBody,
    config,
    () => {
      syncThemeVisibility();
      filteredJitterMeter.reset();
      rawJitterMeter.reset();
    },
    resetCalibration,
    (preset) => {
      physicsWorld.setGripPreset(preset);
    }
  );

  const modeChips = Array.from(
    document.querySelectorAll<HTMLButtonElement>('.mode-chip[data-source]')
  );

  const updateModeUI = () => {
    for (const chip of modeChips) {
      const active = chip.dataset.source === sourceMode;
      chip.classList.toggle('active', active);
      chip.setAttribute('aria-pressed', String(active));
    }
    const labels: Record<InputSourceMode, string> = {
      camera: t('modeCamera'),
      drag: t('modeDrag'),
      'dummy-sweep': t('modeDummySweep'),
      'dummy-static': t('modeDummyStatic'),
    };
    modePill.innerHTML = `${t('modeLabel')}: <strong>${labels[sourceMode]}</strong>`;
  };

  subscribeLocale(() => {
    applyStaticI18n();
    syncAudioButtons();
    syncCollectionPill();
    updateClawHud(lastClawPhase);
    updateModeUI();
  });

  // First-run onboarding modal management
  const ONBOARD_STORAGE_KEY = 'fluffyland-claw:onboarded:v1';
  const isOnboardingOpen = (): boolean =>
    Boolean(onboardingModalEl && !onboardingModalEl.hidden);

  const openOnboarding = () => {
    if (!onboardingModalEl) return;
    collectionUI.closeCollection();
    vinylPlayerUI.close();
    raceController.closeLobby();
    onboardingModalEl.hidden = false;
  };

  const dismissOnboarding = (choice?: 'camera' | 'drag') => {
    if (onboardingModalEl) {
      onboardingModalEl.hidden = true;
    }
    if (choice) {
      try {
        window.localStorage.setItem(ONBOARD_STORAGE_KEY, choice);
      } catch {
        // ignore
      }
    }
  };

  for (const menu of languageMenus) {
    menu.addEventListener('change', () => {
      audioEngine.unlock();
      audioEngine.playUiClick();
      setLocale(menu.value as Locale);
    });
  }

  openGuideBtn?.addEventListener('click', () => {
    audioEngine.unlock();
    audioEngine.playUiClick();
    openOnboarding();
  });

  onboardCameraBtn?.addEventListener('click', () => {
    audioEngine.unlock();
    audioEngine.playUiClick();
    dismissOnboarding('camera');
    void setSourceMode('camera');
  });

  onboardMouseBtn?.addEventListener('click', () => {
    audioEngine.unlock();
    audioEngine.playUiClick();
    dismissOnboarding('drag');
    void setSourceMode('drag');
    showGameToast(t('toastMouseReady'), false);
  });

  onboardingModalEl?.addEventListener('click', (e) => {
    if (e.target === onboardingModalEl) {
      audioEngine.unlock();
      audioEngine.playUiClick();
      dismissOnboarding('drag');
      if (sourceMode === 'camera' && headTracker.getStatus() === 'idle') {
        void setSourceMode('drag');
      }
    }
  });

  const setSourceMode = async (mode: InputSourceMode) => {
    sourceMode = mode;
    updateModeUI();
    filteredJitterMeter.reset();
    rawJitterMeter.reset();

    if (mode === 'camera') {
      const ok = await headTracker.start();
      if (!ok && sourceMode === 'camera') {
        sourceMode = 'drag';
        updateModeUI();
      }
    } else {
      showBanner(null);
      if (mode === 'dummy-sweep') {
        virtualHead.setPattern('sweep');
      } else if (mode === 'dummy-static') {
        virtualHead.setPattern('static-noisy');
      }
      resetCalibration();
    }
  };

  // Wire UI interactions
  for (const chip of modeChips) {
    chip.addEventListener('click', () => {
      audioEngine.unlock();
      audioEngine.playUiClick();
      const next = chip.dataset.source as InputSourceMode | undefined;
      if (next) void setSourceMode(next);
    });
  }

  capturePill.addEventListener('click', () => {
    vinylPlayerUI.close();
    raceController.closeLobby();
    collectionUI.toggleCollection();
  });

  openRaceBtn.addEventListener('click', () => {
    audioEngine.unlock();
    audioEngine.playUiClick();
    collectionUI.closeCollection();
    vinylPlayerUI.close();
    raceController.openLobby();
  });

  openVinylBtn.addEventListener('click', () => {
    collectionUI.closeCollection();
    raceController.closeLobby();
    vinylPlayerUI.toggle();
  });

  quickMuteBtn.addEventListener('click', () => {
    audioEngine.unlock();
    audioEngine.toggleMute();
  });

  const controls = new ArcadeControls(
    physicsWorld, raceController, audioEngine, deck,
    () => challenges.open || isOnboardingOpen() || collectionUI.isCollectionOpen() ||
      vinylPlayerUI.isOpen() ||
      !raceController.canPlayerControlClaw(),
    () => collectionUI.hideCaptureCard()
  );

  const refillPile = () => {
    if (!controls.canReset()) return;
    audioEngine.unlock();
    audioEngine.playUiClick();
    collectionUI.hideCaptureCard();
    challenges.active = null;
    physicsWorld.resetAllPlushies({ animatePour: true });
    captureToast.hidden = true;
    updateClawHud('IDLE');
  };
  resetPlushBtn.addEventListener('click', refillPile);

  document.getElementById('btn-calibrate')?.addEventListener('click', calibrateNow);
  retryCameraBtn.addEventListener('click', () => void setSourceMode('camera'));

  const togglePanel = () => {
    audioEngine.playUiClick();
    debugPanelEl.classList.toggle('collapsed');
  };
  document
    .getElementById('btn-toggle-panel')
    ?.addEventListener('click', togglePanel);
  document
    .getElementById('btn-close-panel')
    ?.addEventListener('click', togglePanel);

  document.getElementById('btn-toggle-pip')?.addEventListener('click', () => {
    cameraPip.classList.toggle('minimized');
  });

  toggleTopHudBtn.addEventListener('click', () => {
    audioEngine.unlock();
    audioEngine.playUiClick();
    hudState.topCollapsed = !hudState.topCollapsed;
    if (!hudState.topCollapsed && window.innerWidth < 660) hudState.bottomCollapsed = true;
    applyHudState();
  });

  toggleBottomHudBtn.addEventListener('click', () => {
    audioEngine.unlock();
    audioEngine.playUiClick();
    hudState.bottomCollapsed = !hudState.bottomCollapsed;
    if (!hudState.bottomCollapsed && window.innerWidth < 660) hudState.topCollapsed = true;
    applyHudState();
  });

  const toggleAllHud = () => {
    audioEngine.playUiClick();
    const shouldCollapse = !hudState.topCollapsed || !hudState.bottomCollapsed;
    hudState.topCollapsed = shouldCollapse;
    hudState.bottomCollapsed = shouldCollapse;
    applyHudState();
  };

  // Mouse/touch drag fallback + wheel Z zoom
  canvas.addEventListener('pointerdown', (e) => {
    if (sourceMode !== 'drag' || dragPointer !== undefined) return;
    dragPointer = e.pointerId;
    lastPointer = { x: e.clientX, y: e.clientY };
    canvas.classList.add('dragging');
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== dragPointer || sourceMode !== 'drag') return;
    const dx = e.clientX - lastPointer.x;
    const dy = e.clientY - lastPointer.y;
    lastPointer = { x: e.clientX, y: e.clientY };
    dragPose.x = Math.max(-26, Math.min(26, dragPose.x + dx * 0.08));
    dragPose.y = Math.max(-16, Math.min(16, dragPose.y - dy * 0.08));
  });
  const endDrag = (e?: PointerEvent) => {
    if (e && e.pointerId !== dragPointer) return;
    dragPointer = undefined;
    canvas.classList.remove('dragging');
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('lostpointercapture', endDrag);
  window.addEventListener('blur', () => {
    endDrag();
    keys.clear();
    syntheticGantryInput = { x: 0, z: 0 };
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (sourceMode !== 'drag') return;
      e.preventDefault();
      dragPose.z = Math.max(28, Math.min(95, dragPose.z + e.deltaY * 0.04));
    },
    { passive: false }
  );

  // Keyboard shortcuts & arcade claw controls
  window.addEventListener('keydown', (e) => {
    if (challenges.open || (e.code === 'Space' &&
        e.target instanceof HTMLButtonElement && e.target.matches('.share-prize, #btn-share-race'))) return;
    const targetTag = (e.target as HTMLElement | null)?.tagName;
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT') {
      if (e.key === 'Escape') {
        (e.target as HTMLElement).blur();
      }
      return;
    }

    const k = e.key.toLowerCase();
    if (e.key === 'Escape') {
      if (isOnboardingOpen()) {
        dismissOnboarding('drag');
        if (sourceMode === 'camera' && headTracker.getStatus() === 'idle') {
          void setSourceMode('drag');
        }
        return;
      }
      collectionUI.closeCollection();
      collectionUI.hideCaptureCard();
      vinylPlayerUI.close();
      raceController.closeLobby();
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      if (e.repeat) return;
      if (raceController.getSnapshot().status === 'FINISHED') {
        raceController.triggerRematch();
        return;
      }
      controls.dropClaw();
      return;
    }
    if (e.repeat) return;
    if (controls.canMove()) keys.add(k);
    if (k === 'c') calibrateNow();
    if (k === 'h') togglePanel();
    if (k === 'v') {
      collectionUI.closeCollection();
      vinylPlayerUI.close();
      if (raceController.getSnapshot().status === 'LOBBY') {
        raceController.closeLobby();
      } else {
        raceController.openLobby();
      }
    }
    if (k === 'p') {
      vinylPlayerUI.close();
      raceController.closeLobby();
      collectionUI.toggleCollection();
    }
    if (k === 'b') {
      collectionUI.closeCollection();
      raceController.closeLobby();
      vinylPlayerUI.toggle();
    }
    if (k === 'm') {
      audioEngine.toggleMute();
    }
    if (k === 'u') {
      toggleAllHud();
    }
    if (k === 'r') refillPile();
  });
  window.addEventListener('keyup', (e) => {
    keys.delete(e.key.toLowerCase());
  });

  let racing = raceController.isRaceInProgress();
  let travel = 0;
  let glassHeight: number;
  let deckHeight: number;
  const onResize = () => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    renderer.setSize(w, h);
    const viewport = cabinetViewport(
      w, h, fluffylandCabinet.dims.mainWidth + 2, config.screenHeightCm, racing
    );
    deckHeight = viewport.deck;
    glassHeight = viewport.glass;
    const cabinetWidth = viewport.bay;
    travel = viewport.travel;
    const style = document.documentElement.style;
    style.setProperty('--bay', cabinetWidth + 'px');
    style.setProperty('--glass', glassHeight + 'px');
    style.setProperty('--deck', deckHeight + 'px');
    style.setProperty('--sky', viewport.sky + 'px');
    document.body.classList.toggle('tall', viewport.portrait);
    deck.resize(cabinetWidth, deckHeight);
    camera.setScreenDimensions(config.screenHeightCm, w / glassHeight);
    rawCompareCamera.setScreenDimensions(config.screenHeightCm, w / glassHeight);
    glassReflection.resize(camera.screenWidth, camera.screenHeight);
    filteredJitterMeter.reset();
    rawJitterMeter.reset();
  };
  window.addEventListener('resize', onResize);
  onResize();
  raceController.subscribe(() => {
    if (racing !== raceController.isRaceInProgress()) {
      racing = raceController.isRaceInProgress();
      onResize();
    }
  });

  const urlParams = new URLSearchParams(window.location.search);
  const challenge = readChallenge(urlParams);
  const initialSource = challenge ? 'drag' : urlParams.get('source') as InputSourceMode | null;

  let latestMetrics: RuntimeMetrics = {
    fps: 60,
    frameTimeMs: 16.67,
    filteredJitterPx: 0,
    rawJitterPx: 0,
    anchorScreenX: window.innerWidth * 0.5,
    anchorScreenY: window.innerHeight * 0.5,
    rawPose: { x: 0, y: 0, z: config.defaultEyeZCm, detected: false, timestamp: 0 },
    filteredPose: { x: 0, y: 0, z: config.defaultEyeZCm, detected: false, timestamp: 0 },
    sourceMode,
    faceDetected: false,
  };

  let lastFrameMs = performance.now();
  let fpsSmoothed = 60;
  let lastHudPaintMs = 0;

  window.__PEEK_CLAW__ = {
    setSource: setSourceMode,
    setTheme(theme: 'fluffyland' | 'whitebox') {
      config.useFluffylandTheme = theme === 'fluffyland';
      syncThemeVisibility();
      debugPanel.syncFromConfig();
    },
    setManualHeadPose(x: number, y: number, z: number) {
      sourceMode = 'dummy-sweep';
      virtualHead.setManualPose(x, y, z);
      calibrationOffset = { x: 0, y: 0, z: 0 };
      const clampedX = softClamp(x * config.parallaxGain, config.maxOffsetXCm);
      const clampedY = softClamp(y * config.parallaxGain, config.maxOffsetYCm);
      const clampedZ = Math.max(
        24,
        Math.min(
          115,
          config.defaultEyeZCm + (z - config.defaultEyeZCm) * config.depthGain
        )
      );
      stabilizer.reset(clampedX, clampedY, clampedZ, performance.now());
      filteredJitterMeter.reset();
      rawJitterMeter.reset();
      updateModeUI();
    },
    setStabilizationEnabled(enabled: boolean) {
      config.stabilizationEnabled = enabled;
      debugPanel.syncFromConfig();
      filteredJitterMeter.reset();
      rawJitterMeter.reset();
    },
    setDummyNoiseAmplitude(cm: number) {
      virtualHead.setNoiseAmplitude(cm);
      filteredJitterMeter.reset();
      rawJitterMeter.reset();
    },
    setPipVisible(visible: boolean) {
      pipExplicitlyHidden = !visible;
      syncPipVisibility();
    },
    calibrateNow,
    resetJitterWindow() {
      filteredJitterMeter.reset();
      rawJitterMeter.reset();
    },
    getMetrics: () => ({ ...latestMetrics }),
    getConfig: () => ({ ...config }),
    isPhysicsReady: () => physicsWorld.isReady(),
    setClawPosition(x: number, z: number) {
      if (controls.canMove()) physicsWorld.setClawPosition(x, z);
    },
    setGantryInput(ix: number, iz: number) {
      if (controls.canMove()) syntheticGantryInput = { x: ix, z: iz };
    },
    insertCoin: () => controls.insertCoin(),
    dropClaw: () => controls.dropClaw(),
    resetPlushies: (opts?: { animatePour?: boolean; seed?: number }) => {
      collectionUI.hideCaptureCard();
      physicsWorld.resetAllPlushies(opts);
      captureToast.hidden = true;
      updateClawHud('IDLE');
    },
    getClawSnapshot: () => (physicsWorld.isReady() ? physicsWorld.getSnapshot() : null),
    getGrabTelemetry: () =>
      physicsWorld.isReady() ? physicsWorld.getGrabTelemetry() : null,
    getGripPreset: () => physicsWorld.getGripPreset(),
    setGripPreset: (preset: GripPresetId) => {
      physicsWorld.setGripPreset(preset);
      debugPanel.setGripPresetValue(preset);
    },
    getVisualProngAngles: () => fluffylandCabinet.getVisualProngAngles(),
    getPileMetrics: () =>
      physicsWorld.isReady() ? physicsWorld.getPileMetrics() : null,
    getExposedPlushies: (limit = 12) =>
      physicsWorld.isReady() ? physicsWorld.getExposedPlushies(limit) : [],
    getLayout: () => (physicsWorld.isReady() ? physicsWorld.getLayout() : null),
    getLayoutHash: () =>
      physicsWorld.isReady() ? physicsWorld.getLayoutHash() : '',
    applyLayout: (layout: PileLayout) => physicsWorld.applyLayout(layout),
    setDebugColliders: (enabled: boolean) => {
      config.showPhysicsColliders = enabled;
      physicsDebugOverlay.setEnabled(enabled);
      debugPanel.syncFromConfig();
    },
    getRenderStats: () => ({ ...lastFrameRenderStats }),
    evaluateColliderCoverage: () =>
      SPECIES_ORDER.map((sp) => evaluateSpeciesColliderCoverage(sp)),
    // Drop, Bounce, Capture, Auto-Restock & Feedback hooks
    spawnTestScenario: (name, opts) => {
      collectionUI.hideCaptureCard();
      captureToast.hidden = true;
      return physicsWorld.spawnTestScenario(name, opts);
    },
    getAudioEventCount: () => physicsWorld.getAudioEventCount(),
    resetAudioEventCount: () => physicsWorld.resetAudioEventCount(),
    getReticleDebugState: () => fluffylandCabinet.getReticleDebugState(),
    getShadowedInstanceIds: () => fluffylandCabinet.getShadowedInstanceIds(),
    getDisplayRailDebugInfo: () => fluffylandCabinet.getDisplayRailDebugInfo(),
    getSlipEventCount: () => slipEventCount,
    setAutoRestockEnabled: (enabled) =>
      physicsWorld.setAutoRestockEnabled(enabled),
    // Audio, Blind Vinyl & Collection hooks
    openCollection: () => collectionUI.openCollection(),
    closeCollection: () => collectionUI.closeCollection(),
    getCollectionSnapshot: () => collectionStore.getSnapshot(),
    clearCollection: () => collectionStore.clearAll(),
    isCaptureCardVisible: () => !captureCardEl.hidden,
    hideCaptureCard: () => collectionUI.hideCaptureCard(),
    openVinylPlayer: () => vinylPlayerUI.open(),
    closeVinylPlayer: () => vinylPlayerUI.close(),
    selectBgmTrack: (trackId: BgmTrackId) => audioEngine.selectTrack(trackId),
    setStylesRevealed: (revealed: boolean) =>
      audioEngine.setStylesRevealed(revealed),
    toggleMute: () => audioEngine.toggleMute(),
    getAudioSettings: () => audioEngine.getSettings(),
    setHudCollapsed: (opts: { top?: boolean; bottom?: boolean }) => {
      if (typeof opts.top === 'boolean') hudState.topCollapsed = opts.top;
      if (typeof opts.bottom === 'boolean') hudState.bottomCollapsed = opts.bottom;
      applyHudState();
    },
    getHudState: () => ({ ...hudState }),
    setLocale: (loc: Locale) => setLocale(loc),
    getLocale: () => getLocale(),
    dismissOnboarding: () => dismissOnboarding(),
    // Phase 5A Timed Race & Live Rival Bay hooks
    openRaceLobby: () => raceController.openLobby(),
    closeRaceLobby: () => raceController.closeLobby(),
    startAiRace: (opts) => {
      if (opts?.durationSec) raceController.setDurationSec(opts.durationSec);
      if (typeof opts?.laserGuide === 'boolean') {
        raceController.setLaserGuide(opts.laserGuide);
      }
      if (opts?.difficulty) raceController.setAiDifficulty(opts.difficulty);
      raceController.startAiRace(opts?.seed);
    },
    exitRace: () => raceController.exitToSinglePlayer(),
    setRaceRemainingSec: (sec: number) => raceController.debugSetRemainingSec(sec),
    getRaceSnapshot: () => raceController.getSnapshot(),
    isRivalBayLive: () => fluffylandCabinet.isRivalBayLive(),
    // Online 4-Char Room Code PvP hooks
    setRacerName: (name: string) => raceController.setMyName(name),
    createOnlineRoom: () => {
      raceModeUI.setActiveTab('create');
      return raceController.createOnlineRoom();
    },
    joinOnlineRoom: (code: string) => {
      raceModeUI.setActiveTab('join', code);
      return raceController.joinOnlineRoom(code);
    },
    startOnlineMatch: (seed?: number) => raceController.startOnlineMatch(seed),
    requestRematch: () => raceController.triggerRematch(),
    getNetSyncStats: () => raceController.getNetSyncStats(),
    getRivalSnapshot: () => raceController.getLastRivalSnapshot(),
    getRivalVisualProngAngles: () => fluffylandCabinet.getRivalVisualProngAngles(),
  };

  const startClockMs = performance.now();

  const animate = (nowMs: number) => {
    requestAnimationFrame(animate);

    const dtMs = Math.max(1, Math.min(100, nowMs - lastFrameMs));
    lastFrameMs = nowMs;
    const dtSec = dtMs / 1000;
    const elapsedSec = (nowMs - startClockMs) / 1000;
    const instantFps = 1000 / dtMs;
    fpsSmoothed = fpsSmoothed * 0.9 + instantFps * 0.1;

    // 1) Acquire raw eye pose
    let rawPose: HeadPose;
    if (sourceMode === 'camera') {
      rawPose = headTracker.detect(nowMs, config);
      if (rawPose.detected) {
        lastDetectedTimeMs = nowMs;
        lastValidRawPose = rawPose;
      } else if (nowMs - lastDetectedTimeMs > 500) {
        const decay = 1 - Math.exp(-dtSec * 2.5);
        lastValidRawPose = {
          x:
            lastValidRawPose.x +
            (calibrationOffset.x - lastValidRawPose.x) * decay,
          y:
            lastValidRawPose.y +
            (calibrationOffset.y - lastValidRawPose.y) * decay,
          z:
            lastValidRawPose.z +
            (config.defaultEyeZCm + calibrationOffset.z - lastValidRawPose.z) *
              decay,
          detected: false,
          timestamp: nowMs,
        };
        rawPose = lastValidRawPose;
      } else {
        rawPose = { ...lastValidRawPose, detected: false, timestamp: nowMs };
      }
    } else if (sourceMode === 'drag') {
      rawPose = {
        x: dragPose.x,
        y: dragPose.y,
        z: dragPose.z,
        detected: true,
        timestamp: nowMs,
      };
      lastValidRawPose = rawPose;
    } else {
      rawPose = virtualHead.sample(nowMs, config.defaultEyeZCm);
      lastValidRawPose = rawPose;
    }

    // 2) Calibration, gain & soft-clamp
    const calX = (rawPose.x - calibrationOffset.x) * config.parallaxGain;
    const calY = (rawPose.y - calibrationOffset.y) * config.parallaxGain;
    const calZ =
      config.defaultEyeZCm +
      (rawPose.z - calibrationOffset.z - config.defaultEyeZCm) *
        config.depthGain;

    const clampedRawX = softClamp(calX, config.maxOffsetXCm);
    const clampedRawY = softClamp(calY, config.maxOffsetYCm);
    const clampedRawZ = Math.max(24, Math.min(115, calZ));

    // 3) Deadzone + One-Euro stabilization
    const stabilized = stabilizer.update(
      clampedRawX,
      clampedRawY,
      clampedRawZ,
      nowMs,
      {
        deadzoneCm: config.deadzoneCm,
        minCutoffHz: config.minCutoffHz,
        beta: config.beta,
        dCutoffHz: config.dCutoffHz,
        enabled: config.stabilizationEnabled,
      }
    );

    // 4) Update off-axis projection matrices
    // A portrait window follows the gantry. Keep room for the open prongs when
    // the viewer leans, including the far corners of the pile.
    const centerX = travel * (latestClawSnapshot?.clawX ?? 0) / CLAW_BOUNDS.maxX;
    const eyeLimit = travel > 0 ? camera.screenWidth * 0.32 : config.maxOffsetXCm;
    const eyeX = THREE.MathUtils.clamp(stabilized.x, -eyeLimit, eyeLimit);
    const rawX = THREE.MathUtils.clamp(clampedRawX, -eyeLimit, eyeLimit);
    camera.updateOffAxis(eyeX, stabilized.y, stabilized.z, centerX);
    rawCompareCamera.updateOffAxis(rawX, clampedRawY, clampedRawZ, centerX);
    glassReflection.group.position.x = centerX;

    // 5) Compute screen-space jitter metrics
    const activeCabinet = getActiveCabinet();
    const vw = window.innerWidth;
    const vh = Math.max(1, window.innerHeight);
    // Measure tracking jitter relative to the moving window, excluding gantry travel.
    jitterAnchor.copy(activeCabinet.jitterAnchor);
    jitterAnchor.x += centerX;
    const anchorFiltered = camera.projectToScreenPx(
      jitterAnchor,
      vw,
      glassHeight
    );
    const anchorRaw = rawCompareCamera.projectToScreenPx(
      jitterAnchor,
      vw,
      glassHeight
    );
    const filteredJitterPx = filteredJitterMeter.push(
      anchorFiltered.x,
      anchorFiltered.y
    );
    const rawJitterPx = rawJitterMeter.push(anchorRaw.x, anchorRaw.y);

    // 6) Step Rapier3D physics & gantry controls (paused for keyboard when modal open)
    const stick = controls.step(nowMs, lastClawPhase === 'IDLE' ? '' : getPhaseLabel(lastClawPhase));
    const enabled = controls.canMove();
    resetPlushBtn.disabled = !controls.canReset();
    if (!enabled) {
      keys.clear();
      syntheticGantryInput.x = syntheticGantryInput.z = 0;
    }
    const kbMoveX = Number(keys.has('d') || keys.has('arrowright')) -
      Number(keys.has('a') || keys.has('arrowleft'));
    const kbMoveZ = Number(keys.has('s') || keys.has('arrowdown')) -
      Number(keys.has('w') || keys.has('arrowup'));
    const divisor = Math.max(1, Math.hypot(kbMoveX, kbMoveZ));
    const { x: moveX, z: moveZ } = stick.x || stick.z ? stick
      : kbMoveX || kbMoveZ ? { x: kbMoveX / divisor, z: kbMoveZ / divisor }
      : syntheticGantryInput;
    const isMoving = moveX !== 0 || moveZ !== 0;

    if (physicsWorld.isReady()) {
      if (isMoving) {
        physicsWorld.moveGantry(moveX, moveZ, dtSec);
      }
      physicsWorld.step(dtSec, elapsedSec);
      latestClawSnapshot = physicsWorld.getSnapshot();
      audioEngine.setGantryMoving(isMoving && latestClawSnapshot.phase === 'IDLE');
      fluffylandCabinet.syncFromPhysics(latestClawSnapshot, elapsedSec);

      if (physicsDebugOverlay.isEnabled()) {
        physicsDebugOverlay.updateFromBuffers(
          physicsWorld.getDebugRenderBuffers()
        );
      }

      const rivalSnapshot = raceController.update(dtSec, elapsedSec);
      fluffylandCabinet.syncRivalBay(rivalSnapshot, elapsedSec);
    } else {
      if (isMoving) {
        fluffylandCabinet.updateGantry(moveX, moveZ, dtSec);
      }
      fluffylandCabinet.updateAnimation(dtSec, elapsedSec);
    }
    if (isMoving) {
      whiteboxCabinet.updateGantry(moveX, moveZ, dtSec);
    }

    // 7) Update glass reflection & render main Off-Axis viewport + optional Live 3D Rival Monitor inset
    glassReflection.update(
      eyeX,
      stabilized.y,
      config.showGlassReflection
    );
    renderer.info.reset();
    renderer.setViewport(0, deckHeight, vw, glassHeight);
    renderer.setScissorTest(false);
    renderer.render(scene, camera);

    const rivalRect = raceModeUI.getRivalMonitorViewportRect();
    if (rivalRect && config.useFluffylandTheme) {
      const prevGlassVis = glassReflection.group.visible;
      const prevShadowAuto = renderer.shadowMap.autoUpdate;
      glassReflection.group.visible = false;
      // Reuse the freshly rendered Pass-1 shadow map instead of redrawing the 2048x2048 shadow pass in PiP!
      renderer.shadowMap.autoUpdate = false;
      rivalMonitorCamera.aspect = rivalRect.width / Math.max(1, rivalRect.height);
      rivalMonitorCamera.updateProjectionMatrix();

      const vx = Math.round(rivalRect.left);
      const vy = Math.round(vh - rivalRect.bottom);
      const rvw = Math.round(rivalRect.width);
      const rvh = Math.round(rivalRect.height);

      renderer.setViewport(vx, vy, rvw, rvh);
      renderer.setScissor(vx, vy, rvw, rvh);
      renderer.setScissorTest(true);
      renderer.autoClear = false;
      renderer.clear(true, true, false);
      renderer.render(scene, rivalMonitorCamera);
      renderer.autoClear = true;
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, vw, vh);
      renderer.shadowMap.autoUpdate = prevShadowAuto;
      glassReflection.group.visible = prevGlassVis;
    }
    deck.render(renderer, dtSec, elapsedSec, moveX, moveZ, enabled);
    lastFrameRenderStats = {
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      lines: renderer.info.render.lines,
      points: renderer.info.render.points,
    };

    // 8) Telemetry & PiP overlay
    const filteredPose: HeadPose = {
      x: stabilized.x,
      y: stabilized.y,
      z: stabilized.z,
      detected: rawPose.detected,
      timestamp: nowMs,
    };

    latestMetrics = {
      fps: fpsSmoothed,
      frameTimeMs: dtMs,
      filteredJitterPx,
      rawJitterPx,
      anchorScreenX: anchorFiltered.x,
      anchorScreenY: anchorFiltered.y + vh - glassHeight - deckHeight,
      rawPose: {
        x: clampedRawX,
        y: clampedRawY,
        z: clampedRawZ,
        detected: rawPose.detected,
        timestamp: nowMs,
      },
      filteredPose,
      sourceMode,
      faceDetected: rawPose.detected,
    };

    cameraPreview.render(
      sourceMode,
      headTracker.getLastLandmarks(),
      filteredPose,
      headTracker.getStatus()
    );

    if (nowMs - lastHudPaintMs > 100) {
      lastHudPaintMs = nowMs;
      const fpsClass = fpsSmoothed >= 55 ? 'ok' : 'warn';
      const jitterClass = filteredJitterPx < 1.0 ? 'ok' : 'warn';
      fpsPill.innerHTML = `FPS: <strong class="${fpsClass}">${fpsSmoothed.toFixed(0)}</strong>`;
      jitterPill.innerHTML = `${t('jitterLabel')}: <strong class="${jitterClass}">${filteredJitterPx.toFixed(2)} px</strong>`;
      debugPanel.updateTelemetry(
        latestMetrics,
        physicsWorld.isReady() ? physicsWorld.getGrabTelemetry() : null
      );
    }
  };

  // Phase 5B: Auto-open & join room when launched via shared invite URL (?room=FL79)
  const urlNickname = urlParams.get('name');
  if (urlNickname && urlNickname.trim()) {
    raceController.setMyName(urlNickname.trim(), false);
  }
  const urlRoomCode = urlParams.get('room');
  const hasInviteRoom = Boolean(
    urlRoomCode && /^[A-Za-z0-9]{4}$/.test(urlRoomCode.trim())
  );
  const onboardingParam = urlParams.get('onboarding');
  let savedOnboardChoice: string | null = null;
  try {
    savedOnboardChoice = window.localStorage.getItem(ONBOARD_STORAGE_KEY);
  } catch {
    // ignore
  }
  const isAutomated = Boolean(navigator.webdriver);
  const shouldShowOnboarding =
    (!challenge && onboardingParam === '1') ||
    (!initialSource &&
      !hasInviteRoom &&
      onboardingParam !== '0' &&
      !isAutomated &&
      !savedOnboardChoice);

  if (
    initialSource &&
    ['camera', 'drag', 'dummy-sweep', 'dummy-static'].includes(initialSource)
  ) {
    void setSourceMode(initialSource);
  } else if (shouldShowOnboarding) {
    // Render crisp live 3D plush pile behind the onboarding glass card before asking for webcam
    sourceMode = 'drag';
    updateModeUI();
    openOnboarding();
  } else if (savedOnboardChoice === 'drag') {
    void setSourceMode('drag');
  } else {
    void setSourceMode('camera');
  }

  if (hasInviteRoom && urlRoomCode) {
    const cleanCode = urlRoomCode.trim().toUpperCase();
    raceModeUI.setActiveTab('join', cleanCode);
    void raceController.joinOnlineRoom(cleanCode);
  }

  // Wait for Rapier3D physics pre-settle & first sync before painting Frame 1 (no empty-cabinet flash!)
  void Promise.all([physicsInitPromise, raceReady]).then(() => {
    if (challenge) {
      challenges.invite(challenge, () => {
        audioEngine.unlock();
        physicsWorld.setGripPreset(challenge.grip);
        debugPanel.setGripPresetValue(challenge.grip);
        if (challenge.kind === 'race') {
          raceController.setDurationSec(challenge.seconds);
          raceController.setLaserGuide(challenge.laser);
          raceController.startAiRace(challenge.layout);
        } else if (challenge.layout) {
          physicsWorld.applyLayout(challenge.layout);
        }
      });
    }
    lastFrameMs = performance.now();
    requestAnimationFrame(animate);
  });
}

bootstrap();
