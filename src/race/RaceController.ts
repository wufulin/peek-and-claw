import { plushText } from '../i18n/plush';
import type { ArcadeAudioEngine } from '../audio/ArcadeAudioEngine';
import { subscribeLocale, t } from '../i18n';
import {
  RoomTransport,
  type RoomScorePayload,
  type ServerRoomMessage,
} from '../network/RoomTransport';
import {
  buildPlushRosterFromLayout,
  buildPlushRosterFromSnapshot,
  decodeQuantizedSnapshot,
  encodeQuantizedSnapshot,
  type PlushRosterEntry,
} from '../network/SnapshotCodec';
import type {
  ClawPhysicsWorld,
  ClawPhase,
  ClawSimulationSnapshot,
} from '../physics/ClawPhysicsWorld';
import type { PileLayout } from '../physics/plush/PileGenerator';
import { CATALOG_HASH } from '../physics/plush/PlushCatalog';
import { FLUFFYLAND_CAST, type PlushRarity } from '../scene/FluffylandPlushies';
import { ArcadeAiRival, type AiDifficulty } from './ArcadeAiRival';
import { SnapshotInterpolator } from './SnapshotInterpolator';

export type RaceStatus =
  | 'IDLE'
  | 'LOBBY'
  | 'COUNTDOWN'
  | 'RACING'
  | 'OVERTIME'
  | 'FINISHED';

export type RaceDurationSec = 30 | 60 | 90 | 120;

export interface CaughtRaceItem {
  id: string;
  nameCn: string;
  rarity: PlushRarity;
  points: number;
  elapsedMs: number;
  isBuzzerBeater: boolean;
}

export interface RacerScoreState {
  name: string;
  count: number;
  rarityScore: number;
  attempts: number;
  caughtItems: CaughtRaceItem[];
  lastScoreElapsedMs: number;
  currentPhase: ClawPhase;
  statusLine: string;
}

export type WinReason =
  | 'count'
  | 'rarity-tiebreak'
  | 'speed-tiebreak'
  | 'draw'
  | null;

export interface OnlineRoomView {
  connected: boolean;
  roomCode: string | null;
  mySlot: 'p1' | 'p2' | null;
  p1Name: string | null;
  p2Name: string | null;
  p1Connected: boolean;
  p2Connected: boolean;
  pingMs: number;
  errorMessage: string | null;
  myRematchReady: boolean;
  rivalRematchReady: boolean;
}

export interface RaceSnapshot {
  status: RaceStatus;
  mode: 'ai' | 'online';
  durationSec: RaceDurationSec;
  laserGuide: boolean;
  aiDifficulty: AiDifficulty;
  matchSeed: number;
  countdownLabel: string;
  remainingSec: number;
  overtimeRemainingSec: number;
  me: RacerScoreState;
  rival: RacerScoreState;
  winner: 'me' | 'rival' | 'draw' | null;
  winReason: WinReason;
  online: OnlineRoomView;
  latestEventBanner: {
    id: string;
    title: string;
    subtitle: string;
    plushId: string;
    timestampMs: number;
  } | null;
}

const PROFILE_STORAGE_KEY = 'peek-and-claw:profile:v1';

const RARITY_POINTS: Record<PlushRarity, number> = {
  common: 100,
  rare: 200,
  legendary: 350,
};

export function getRarityPoints(rarity: PlushRarity): number {
  return RARITY_POINTS[rarity] ?? 100;
}

/**
 * Orchestrates 1v1 Separate-Cabinet Timed Catch Races for BOTH:
 * - Phase 5A: Local Smart Rapier3D AI Rival
 * - Phase 5B: Live 4-Char Room Code WebSocket Online PvP
 */
function localizedPlushName(id?: string | null, fallbackName?: string): string {
  if (id) {
    const meta = FLUFFYLAND_CAST.find((m) => m.id === id);
    if (meta) return plushText(meta).name;
  }
  if (fallbackName) {
    const byCn = FLUFFYLAND_CAST.find((m) => m.nameCn === fallbackName);
    if (byCn) return plushText(byCn).name;
    return fallbackName;
  }
  return t('raceStatusPlushFallback');
}

export class RaceController {
  private readonly playerWorld: ClawPhysicsWorld;
  private readonly aiRival: ArcadeAiRival;
  private readonly transport: RoomTransport;
  private readonly interpolator = new SnapshotInterpolator();
  private readonly audio: ArcadeAudioEngine;
  private readonly listeners = new Set<(snap: RaceSnapshot) => void>();

  private status: RaceStatus = 'IDLE';
  private mode: 'ai' | 'online' = 'ai';
  private durationSec: RaceDurationSec = 90;
  private laserGuide = false;
  private aiDifficulty: AiDifficulty = 'normal';
  private matchSeed = 790521;
  private matchLayout!: PileLayout;

  private myName = t('raceDefaultPlayerName');
  private rivalName = t('raceAiNormal');
  private hasCustomName = false;

  private countdownSecLeft = 0;
  private onlineCountdownLabel = '3';
  private lastCountdownInt = 0;
  private lastOnlineBeepCeil = 999;
  private remainingSec = 90;
  private overtimeRemainingSec = 0;
  private matchElapsedMs = 0;
  private playerRestockWave = 1;
  private netTickAccSec = 0;
  private matchRoster: PlushRosterEntry[] = [];
  private lastStatePacketBytes = 0;
  private maxStatePacketBytes = 0;
  private lastRivalSnapshot: ClawSimulationSnapshot | null = null;

  private meState!: RacerScoreState;
  private rivalState!: RacerScoreState;
  private winner: 'me' | 'rival' | 'draw' | null = null;
  private winReason: WinReason = null;
  private latestEventBanner: RaceSnapshot['latestEventBanner'] = null;

  private onlineState: OnlineRoomView = {
    connected: false,
    roomCode: null,
    mySlot: null,
    p1Name: null,
    p2Name: null,
    p1Connected: false,
    p2Connected: false,
    pingMs: 0,
    errorMessage: null,
    myRematchReady: false,
    rivalRematchReady: false,
  };

  constructor(playerWorld: ClawPhysicsWorld, audio: ArcadeAudioEngine) {
    this.playerWorld = playerWorld;
    this.audio = audio;

    try {
      const saved = window.localStorage.getItem(PROFILE_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { nickname?: string };
        if (parsed.nickname && parsed.nickname.trim()) {
          this.myName = parsed.nickname.trim().slice(0, 12);
          this.hasCustomName = true;
        }
      }
    } catch {
      // ignore
    }

    this.aiRival = new ArcadeAiRival({
      onCapture: (id, nameCn) => this.handleAiRivalCapture(id, nameCn),
      onSlip: (id, nameCn) => {
        if (this.mode !== 'ai') return;
        this.rivalState.statusLine = t('raceStatusRivalSlip', {
          name: localizedPlushName(id, nameCn),
        });
        this.emit();
      },
      onPhaseChange: (phase) => {
        if (this.mode !== 'ai') return;
        this.rivalState.currentPhase = phase;
        this.updateAiRivalStatusLine(phase);
      },
      onTargetLocked: (targetName) => {
        if (this.mode === 'ai' && this.status === 'RACING') {
          this.rivalState.statusLine = t('raceStatusAiAiming', {
            name: targetName,
          });
          this.emit();
        }
      },
    });

    this.transport = new RoomTransport({
      onMessage: (msg) => this.handleServerMessage(msg),
      onConnectionChange: (connected) => {
        this.onlineState.connected = connected;
        this.emit();
      },
      onPingUpdate: (rttMs) => {
        this.onlineState.pingMs = rttMs;
        this.emit();
      },
    });

    this.resetScoreStates();

    subscribeLocale(() => {
      if (!this.hasCustomName) {
        this.myName = t('raceDefaultPlayerName');
        this.meState.name = this.myName;
      }
      if (this.mode === 'ai') {
        this.rivalName =
          this.aiDifficulty === 'pro' ? t('raceAiPro') : t('raceAiNormal');
        this.rivalState.name = this.rivalName;
      }
      this.emit();
    });
  }

  public async init(): Promise<void> {
    await this.aiRival.init();
  }

  public subscribe(fn: (snap: RaceSnapshot) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const fn of this.listeners) {
      fn(snap);
    }
  }

  private resetScoreStates(): void {
    this.meState = {
      name: this.myName,
      count: 0,
      rarityScore: 0,
      attempts: 0,
      caughtItems: [],
      lastScoreElapsedMs: 0,
      currentPhase: 'IDLE',
      statusLine: t('raceStatusIdleAim'),
    };
    this.rivalState = {
      name: this.rivalName,
      count: 0,
      rarityScore: 0,
      attempts: 0,
      caughtItems: [],
      lastScoreElapsedMs: 0,
      currentPhase: 'IDLE',
      statusLine: t('raceStatusWaitingStart'),
    };
    this.winner = null;
    this.winReason = null;
    this.latestEventBanner = null;
  }

  public setMyName(name: string, persist = true): void {
    const trimmed = name.trim().slice(0, 12);
    const clean = trimmed || t('raceDefaultPlayerName');
    this.hasCustomName = Boolean(trimmed);
    this.myName = clean;
    this.meState.name = clean;
    if (persist) {
      try {
        window.localStorage.setItem(
          PROFILE_STORAGE_KEY,
          JSON.stringify({ nickname: clean })
        );
      } catch {
        // ignore
      }
    }
    if (this.onlineState.roomCode) {
      this.transport.updateProfile(clean);
    }
    this.emit();
  }

  public setDurationSec(sec: RaceDurationSec): void {
    this.durationSec = sec;
    if (this.status === 'IDLE' || this.status === 'LOBBY') {
      this.remainingSec = sec;
    }
    if (this.onlineState.roomCode && this.onlineState.mySlot === 'p1') {
      this.transport.updateRules({ durationSec: sec });
    }
    this.emit();
  }

  public setLaserGuide(enabled: boolean): void {
    this.laserGuide = enabled;
    if (this.onlineState.roomCode && this.onlineState.mySlot === 'p1') {
      this.transport.updateRules({ laserGuide: enabled });
    }
    this.emit();
  }

  public setAiDifficulty(diff: AiDifficulty): void {
    this.aiDifficulty = diff;
    if (this.mode === 'ai') {
      this.rivalName = diff === 'pro' ? t('raceAiPro') : t('raceAiNormal');
      if (this.status === 'IDLE' || this.status === 'LOBBY') {
        this.rivalState.name = this.rivalName;
      }
    }
    this.emit();
  }

  public openLobby(): void {
    if (this.isRaceInProgress()) return;
    this.status = 'LOBBY';
    this.emit();
  }

  public closeLobby(): void {
    if (this.status === 'LOBBY') {
      this.status = 'IDLE';
      this.emit();
    }
  }

  public isRaceInProgress(): boolean {
    return (
      this.status === 'COUNTDOWN' ||
      this.status === 'RACING' ||
      this.status === 'OVERTIME'
    );
  }

  public canPlayerControlClaw(): boolean {
    if (this.status === 'COUNTDOWN') return false;
    if (this.status === 'OVERTIME') return false;
    if (this.status === 'FINISHED') return false;
    return true;
  }

  // ==================== ONLINE ROOM LIFECYCLE (PHASE 5B) ====================

  public async createOnlineRoom(): Promise<boolean> {
    this.mode = 'online';
    this.onlineState.errorMessage = null;
    this.status = 'LOBBY';
    this.emit();
    const ok = await this.transport.createRoom(
      this.myName,
      this.durationSec,
      this.laserGuide
    );
    if (!ok) {
      this.onlineState.errorMessage = t('raceErrServerDown');
      this.emit();
    }
    return ok;
  }

  public regenerateOnlineRoomCode(): void {
    this.onlineState.errorMessage = null;
    this.transport.regenerateRoomCode();
  }

  public async joinOnlineRoom(roomCode: string): Promise<boolean> {
    const clean = roomCode.trim().toUpperCase();
    if (clean.length !== 4) {
      this.onlineState.errorMessage = t('raceErrBadCode');
      this.emit();
      return false;
    }
    this.mode = 'online';
    this.onlineState.errorMessage = null;
    this.status = 'LOBBY';
    this.emit();
    const ok = await this.transport.joinRoom(clean, this.myName);
    if (!ok) {
      this.onlineState.errorMessage = t('raceErrConnectJoin');
      this.emit();
    }
    return ok;
  }

  public leaveOnlineRoom(): void {
    if (this.onlineState.roomCode) {
      this.transport.leaveRoom();
    }
    this.onlineState = {
      ...this.onlineState,
      roomCode: null,
      mySlot: null,
      p1Name: null,
      p2Name: null,
      p1Connected: false,
      p2Connected: false,
      errorMessage: null,
      myRematchReady: false,
      rivalRematchReady: false,
    };
    this.interpolator.reset();
    this.clearUrlRoomParam();
    this.emit();
  }

  public startOnlineMatch(customSeed?: number): void {
    if (!this.onlineState.roomCode || this.onlineState.mySlot !== 'p1') return;
    this.onlineState.errorMessage = null;
    const seed =
      typeof customSeed === 'number'
        ? customSeed >>> 0
        : Math.floor(100000 + Math.random() * 899999);
    // Authoritative Host (P1) settles the match layout once and distributes it via START_MATCH
    this.playerWorld.resetWithSeed(seed);
    const layout = this.playerWorld.isReady() ? this.playerWorld.getLayout() : null;
    this.transport.startMatch(seed, layout, CATALOG_HASH);
  }

  public triggerRematch(): void {
    if (this.mode === 'online' && this.onlineState.roomCode) {
      this.onlineState.myRematchReady = true;
      if (this.onlineState.mySlot === 'p1' && this.playerWorld.isReady()) {
        // Host generates a brand-new authoritative seed + PileLayout for the synchronized rematch!
        let nextSeed = Math.floor(100000 + Math.random() * 899999);
        if (nextSeed === this.matchSeed) {
          nextSeed = ((nextSeed + 104729) % 899999) + 100000;
        }
        this.playerWorld.resetWithSeed(nextSeed);
        const rematchLayout = this.playerWorld.getLayout();
        this.transport.requestRematch(nextSeed, rematchLayout);
      } else {
        this.transport.requestRematch();
      }
      this.emit();
    } else {
      this.startAiRace();
    }
  }

  public getNetSyncStats(): {
    catalogHash: string;
    layoutHash: string;
    lastStatePacketBytes: number;
    maxStatePacketBytes: number;
    rosterCount: number;
  } {
    return {
      catalogHash: CATALOG_HASH,
      layoutHash: this.playerWorld.isReady()
        ? this.playerWorld.getLayoutHash()
        : '',
      lastStatePacketBytes: this.lastStatePacketBytes,
      maxStatePacketBytes: this.maxStatePacketBytes,
      rosterCount: this.matchRoster.length,
    };
  }

  public getLastRivalSnapshot(): ClawSimulationSnapshot | null {
    return this.lastRivalSnapshot;
  }

  private clearUrlRoomParam(): void {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('room')) {
        url.searchParams.delete('room');
        window.history.replaceState(null, '', url.toString());
      }
    } catch {
      // ignore
    }
  }

  private handleServerMessage(msg: ServerRoomMessage): void {
    // A room update can arrive after leaving the lobby to start a local race.
    if (this.mode !== 'online') return;

    if (msg.type === 'ROOM_ERROR') {
      const code = msg.roomCode || '';
      if (msg.code === 'NOT_FOUND') {
        this.onlineState.errorMessage = t('raceErrRoomNotFound', { code });
      } else if (msg.code === 'ROOM_FULL') {
        this.onlineState.errorMessage = t('raceErrRoomFull', { code });
      } else if (msg.code === 'IN_PROGRESS') {
        this.onlineState.errorMessage = t('raceErrRoomInProgress', { code });
      } else if (msg.code === 'NEED_OPPONENT') {
        this.onlineState.errorMessage = t('raceErrNeedOpponent');
      } else if (msg.code === 'CATALOG_MISMATCH') {
        this.onlineState.errorMessage = t('raceErrCatalogMismatch');
      } else {
        this.onlineState.errorMessage = msg.message;
      }
      this.emit();
      return;
    }

    if (msg.type === 'ROOM_STATE') {
      this.mode = 'online';
      this.onlineState.errorMessage = null;
      this.onlineState.roomCode = msg.roomCode;
      this.onlineState.mySlot = msg.mySlot;
      this.onlineState.p1Name = msg.p1?.nickname ?? null;
      this.onlineState.p2Name = msg.p2?.nickname ?? null;
      this.onlineState.p1Connected = Boolean(msg.p1?.connected);
      this.onlineState.p2Connected = Boolean(msg.p2?.connected);

      this.durationSec = msg.durationSec;
      this.laserGuide = msg.laserGuide;
      if (msg.phase === 'LOBBY') {
        this.remainingSec = msg.durationSec;
        if (this.status === 'IDLE' || this.status === 'FINISHED') {
          this.status = 'LOBBY';
        }
      }

      const oppName =
        msg.mySlot === 'p1'
          ? msg.p2?.nickname ?? t('raceSeatWaitingName')
          : msg.p1?.nickname ?? t('raceFallbackHost');
      this.rivalName = oppName;
      this.rivalState.name = oppName;
      this.emit();
      return;
    }

    if (msg.type === 'PEER_LEFT') {
      this.interpolator.reset();
      this.onlineState.myRematchReady = false;
      this.onlineState.rivalRematchReady = false;
      this.onlineState.errorMessage = t('raceErrRivalLeft', {
        name: msg.nickname,
      });
      this.status = 'LOBBY';
      this.playerWorld.resetAllPlushies();
      this.emit();
      return;
    }

    if (msg.type === 'MATCH_START') {
      this.mode = 'online';
      this.matchSeed = msg.matchSeed;
      this.durationSec = msg.durationSec;
      this.laserGuide = msg.laserGuide;
      this.onlineState.errorMessage = null;
      this.onlineState.myRematchReady = false;
      this.onlineState.rivalRematchReady = false;

      const oppName =
        this.onlineState.mySlot === 'p1'
          ? this.onlineState.p2Name ?? t('raceFallbackP2')
          : this.onlineState.p1Name ?? t('raceFallbackP1');
      this.rivalName = oppName;
      this.resetScoreStates();

      this.playerRestockWave = 1;
      this.playerWorld.setAutoRestockEnabled(false);
      if (msg.layout && msg.layout.instances?.length > 0) {
        if (msg.layout.catalogHash && msg.layout.catalogHash !== CATALOG_HASH) {
          this.onlineState.errorMessage = t('raceErrCatalogMismatch');
          this.emit();
          return;
        }
        this.playerWorld.applyLayout(msg.layout);
      } else {
        this.playerWorld.resetWithSeed(this.matchSeed);
      }
      this.interpolator.reset();
      this.lastStatePacketBytes = 0;
      this.maxStatePacketBytes = 0;
      if (this.playerWorld.isReady()) {
        this.matchLayout = this.playerWorld.getLayout();
        this.matchRoster = buildPlushRosterFromLayout(this.matchLayout);
        const initialSnap = this.playerWorld.getSnapshot();
        this.interpolator.pushTarget(initialSnap);
        this.lastRivalSnapshot = initialSnap;
      }

      this.remainingSec = msg.durationSec;
      this.overtimeRemainingSec = 0;
      this.onlineCountdownLabel = '3';
      this.lastCountdownInt = 3;
      this.lastOnlineBeepCeil = 999;
      this.netTickAccSec = 0;
      this.status = 'COUNTDOWN';
      this.rivalState.statusLine = t('raceStatusReadyLaunch');
      this.audio.playCountdownTick(false);
      this.emit();
      return;
    }

    if (msg.type === 'CLOCK_TICK') {
      const prevStatus = this.status;
      this.remainingSec = msg.remainingSec;
      this.overtimeRemainingSec = msg.overtimeRemainingSec;

      if (msg.phase === 'COUNTDOWN') {
        this.status = 'COUNTDOWN';
        this.onlineCountdownLabel = msg.countdownLabel || '1';
        const cdInt = Number(this.onlineCountdownLabel) || 1;
        if (cdInt < this.lastCountdownInt) {
          this.lastCountdownInt = cdInt;
          this.audio.playCountdownTick(false);
        }
      } else if (msg.phase === 'RACING') {
        if (prevStatus === 'COUNTDOWN') {
          this.audio.playCountdownTick(true);
          this.rivalState.statusLine = t('raceStatusRivalSearching');
        }
        this.status = 'RACING';
        const secCeil = Math.ceil(msg.remainingSec);
        if (
          secCeil > 0 &&
          secCeil <= 5 &&
          secCeil < this.lastOnlineBeepCeil
        ) {
          this.lastOnlineBeepCeil = secCeil;
          this.audio.playCountdownTick(false);
        }
      } else if (msg.phase === 'OVERTIME') {
        this.status = 'OVERTIME';
        if (this.rivalState.currentPhase === 'IDLE') {
          this.rivalState.statusLine = t('raceStatusOvertimeWait');
        }
      }
      this.emit();
      return;
    }

    if (msg.type === 'RIVAL_STATE_TICK') {
      let decoded: ClawSimulationSnapshot | null = null;
      if (msg.qSnap) {
        if (this.matchRoster.length === 0 && this.playerWorld.isReady()) {
          this.matchRoster = buildPlushRosterFromSnapshot(
            this.playerWorld.getSnapshot()
          );
        }
        decoded = decodeQuantizedSnapshot(msg.qSnap, this.matchRoster);
      } else if (msg.snap) {
        decoded = msg.snap;
      }
      if (!decoded) return;
      this.interpolator.pushTarget(decoded);
      this.rivalState.currentPhase = decoded.phase;
      this.rivalState.attempts = msg.attempts;
      if (
        this.status === 'OVERTIME' &&
        decoded.phase === 'IDLE'
      ) {
        this.rivalState.statusLine = t('raceStatusOvertimeWait');
      } else if (msg.statusLine) {
        this.rivalState.statusLine = msg.statusLine;
      }
      this.emit();
      return;
    }

    if (msg.type === 'SCORE_SYNC') {
      const amP1 = this.onlineState.mySlot === 'p1';
      const myScore = amP1 ? msg.p1Score : msg.p2Score;
      const oppScore = amP1 ? msg.p2Score : msg.p1Score;
      this.applyServerScore(this.meState, myScore);
      this.applyServerScore(this.rivalState, oppScore);

      if (msg.scorerSlot === this.onlineState.mySlot) {
        this.buildMyScoreBanner(msg.item);
      } else {
        this.rivalState.statusLine = t('raceStatusRivalCaught', {
          name: localizedPlushName(msg.item.id, msg.item.nameCn),
          pts: msg.item.points,
        });
        this.audio.playRivalScoreAlert();
      }
      this.emit();
      return;
    }

    if (msg.type === 'MATCH_FINISHED') {
      const amP1 = this.onlineState.mySlot === 'p1';
      this.applyServerScore(this.meState, amP1 ? msg.p1Score : msg.p2Score);
      this.applyServerScore(this.rivalState, amP1 ? msg.p2Score : msg.p1Score);

      this.status = 'FINISHED';
      this.winReason = msg.winReason;
      this.winner =
        msg.winnerSlot === 'draw'
          ? 'draw'
          : msg.winnerSlot === this.onlineState.mySlot
            ? 'me'
            : 'rival';

      if (this.winner === 'me') {
        this.audio.playCaptureFanfare('legendary');
      } else {
        this.audio.playCountdownTick(true);
      }
      this.emit();
      return;
    }

    if (msg.type === 'REMATCH_STATE') {
      const amP1 = this.onlineState.mySlot === 'p1';
      this.onlineState.myRematchReady = amP1 ? msg.p1Ready : msg.p2Ready;
      this.onlineState.rivalRematchReady = amP1 ? msg.p2Ready : msg.p1Ready;
      this.emit();
    }
  }

  private applyServerScore(
    target: RacerScoreState,
    payload: RoomScorePayload
  ): void {
    target.count = payload.count;
    target.rarityScore = payload.rarityScore;
    target.attempts = payload.attempts;
    target.caughtItems = [...payload.caughtItems];
    target.lastScoreElapsedMs = payload.lastScoreElapsedMs;
  }

  private buildMyScoreBanner(item: CaughtRaceItem): void {
    const diff = this.meState.count - this.rivalState.count;
    let diffText: string;
    if (diff > 0) {
      diffText = t('raceBannerLead', {
        me: this.meState.count,
        rival: this.rivalState.count,
        diff,
      });
    } else if (diff < 0) {
      diffText = t('raceBannerTrail', {
        me: this.meState.count,
        rival: this.rivalState.count,
      });
    } else if (this.meState.rarityScore > this.rivalState.rarityScore) {
      diffText = t('raceBannerTieRarityLead', {
        count: this.meState.count,
        mePts: this.meState.rarityScore,
        rivalPts: this.rivalState.rarityScore,
      });
    } else if (this.meState.rarityScore < this.rivalState.rarityScore) {
      diffText = t('raceBannerTieRarityTrail', {
        count: this.meState.count,
        mePts: this.meState.rarityScore,
        rivalPts: this.rivalState.rarityScore,
      });
    } else {
      diffText = t('raceBannerTieSpeed', {
        count: this.meState.count,
        pts: this.meState.rarityScore,
      });
    }

    this.latestEventBanner = {
      id: `${item.id}-${Date.now()}`,
      title: t('raceBannerTitle', {
        name: localizedPlushName(item.id, item.nameCn),
        pts: item.points,
      }),
      subtitle: `${item.isBuzzerBeater ? t('raceBannerBuzzerPrefix') : ''}${diffText}`,
      plushId: item.id,
      timestampMs: performance.now(),
    };
  }

  // ==================== LOCAL AI MODE (PHASE 5A) ====================

  // A rematch can prepare the next pile while the previous result is still on screen.
  public getMatchLayout(): PileLayout {
    return this.matchLayout;
  }

  public startAiRace(start?: number | PileLayout): void {
    if (this.onlineState.roomCode) {
      this.leaveOnlineRoom();
    }
    this.mode = 'ai';
    this.matchSeed = typeof start === 'object'
      ? start.seed
      : start ?? Math.floor(100000 + Math.random() * 899999);
    this.rivalName =
      this.aiDifficulty === 'pro' ? t('raceAiPro') : t('raceAiNormal');
    this.resetScoreStates();

    this.playerRestockWave = 1;
    this.playerWorld.setAutoRestockEnabled(false);
    if (typeof start === 'object') this.playerWorld.applyLayout(start);
    else this.playerWorld.resetWithSeed(this.matchSeed);
    this.matchLayout = this.playerWorld.getLayout();
    this.aiRival.resetForMatch(this.matchSeed, this.aiDifficulty, this.matchLayout);

    this.remainingSec = this.durationSec;
    this.overtimeRemainingSec = 0;
    this.matchElapsedMs = 0;
    this.countdownSecLeft = 2.4;
    this.lastCountdownInt = 3;
    this.status = 'COUNTDOWN';

    this.audio.playCountdownTick(false);
    this.emit();
  }

  public exitToSinglePlayer(): void {
    this.aiRival.setActive(false);
    if (this.onlineState.roomCode) {
      this.leaveOnlineRoom();
    }
    this.interpolator.reset();
    this.status = 'IDLE';
    this.laserGuide = false;
    this.latestEventBanner = null;
    this.playerWorld.setAutoRestockEnabled(true);
    this.playerWorld.resetAllPlushies();
    this.emit();
  }

  public notifyPlayerCapture(id: string, nameCn: string): void {
    if (this.status !== 'RACING' && this.status !== 'OVERTIME') return;
    const meta = FLUFFYLAND_CAST.find((m) => m.id === id);
    const rarity: PlushRarity = meta?.rarity ?? 'common';
    const points = getRarityPoints(rarity);

    if (this.mode === 'online' && this.onlineState.roomCode) {
      const attempts = this.playerWorld.isReady()
        ? this.playerWorld.getSnapshot().dropAttemptCount
        : this.meState.attempts;
      this.transport.sendCaptureScored(id, nameCn, rarity, points, attempts);
      return;
    }

    const isBuzzer = this.status === 'OVERTIME' || this.remainingSec <= 3.0;
    const item: CaughtRaceItem = {
      id,
      nameCn,
      rarity,
      points,
      elapsedMs: Math.round(this.matchElapsedMs),
      isBuzzerBeater: isBuzzer,
    };

    this.meState.count++;
    this.meState.rarityScore += points;
    this.meState.lastScoreElapsedMs = item.elapsedMs;
    this.meState.caughtItems.push(item);
    this.buildMyScoreBanner(item);
    this.emit();
  }

  private handleAiRivalCapture(id: string, nameCn: string): void {
    if (this.mode !== 'ai') return;
    if (this.status !== 'RACING' && this.status !== 'OVERTIME') return;
    const meta = FLUFFYLAND_CAST.find((m) => m.id === id);
    const rarity: PlushRarity = meta?.rarity ?? 'common';
    const points = getRarityPoints(rarity);
    const isBuzzer = this.status === 'OVERTIME' || this.remainingSec <= 3.0;

    this.rivalState.count++;
    this.rivalState.rarityScore += points;
    this.rivalState.lastScoreElapsedMs = Math.round(this.matchElapsedMs);
    this.rivalState.caughtItems.push({
      id,
      nameCn,
      rarity,
      points,
      elapsedMs: Math.round(this.matchElapsedMs),
      isBuzzerBeater: isBuzzer,
    });
    this.rivalState.statusLine = t('raceStatusRivalCaught', {
      name: localizedPlushName(id, nameCn),
      pts: points,
    });
    this.audio.playRivalScoreAlert();
    this.emit();
  }

  private updateAiRivalStatusLine(phase: ClawPhase): void {
    const timeExpired = this.status === 'OVERTIME' || this.remainingSec <= 0;
    if (timeExpired && phase === 'IDLE') {
      this.rivalState.statusLine = t('raceStatusOvertimeWait');
      this.emit();
      return;
    }
    const target = this.aiRival.getTargetHintNameCn();
    if (phase === 'IDLE') {
      this.rivalState.statusLine = target
        ? t('raceStatusAiAiming', { name: target })
        : t('raceStatusAiReset');
    } else if (phase === 'LOWERING' || phase === 'GRABBING') {
      this.rivalState.statusLine = t('raceStatusAiDropping', {
        name: target ?? t('raceStatusPlushFallback'),
      });
    } else if (phase === 'LIFTING' || phase === 'RETURNING') {
      const snap = this.aiRival.getSnapshot();
      if (snap?.heldPlushId) {
        this.rivalState.statusLine = t('raceStatusAiCarrying', {
          name: localizedPlushName(snap.heldPlushId, target ?? undefined),
        });
      } else {
        this.rivalState.statusLine = timeExpired
          ? t('raceStatusAiEmptyEnd')
          : t('raceStatusAiEmpty');
      }
    }
    this.emit();
  }

  private describeMyLiveStatus(snap: ClawSimulationSnapshot): string {
    if (this.status === 'OVERTIME' && snap.phase === 'IDLE') {
      return t('raceStatusOvertimeWait');
    }
    if (snap.phase === 'IDLE') {
      return t('raceStatusMeAiming');
    }
    if (snap.phase === 'LOWERING' || snap.phase === 'GRABBING') {
      return t('raceStatusMeDropping');
    }
    if (snap.phase === 'LIFTING' || snap.phase === 'RETURNING') {
      if (snap.heldPlushId) {
        return t('raceStatusAiCarrying', {
          name: localizedPlushName(snap.heldPlushId),
        });
      }
      return t('raceStatusAiEmpty');
    }
    if (snap.phase === 'SCORING') {
      return t('raceStatusMeScoring', {
        name: localizedPlushName(null, snap.lastCapturedNameCn ?? undefined),
      });
    }
    return t('raceStatusMeReleasing');
  }

  /**
   * Advances active match loop (either Online 20Hz sync + 60FPS interpolation OR Local AI).
   */
  public update(dtSec: number, elapsedSec: number): ClawSimulationSnapshot | null {
    const pSnap = this.playerWorld.isReady()
      ? this.playerWorld.getSnapshot()
      : null;
    if (pSnap) {
      this.meState.currentPhase = pSnap.phase;
      if (this.mode === 'ai') {
        this.meState.attempts = pSnap.dropAttemptCount;
      }
    }

    if (this.status === 'IDLE' || this.status === 'LOBBY') {
      return null;
    }

    // Auto-restock local player's cabinet when < 24 plushies remain
    if (
      this.status === 'RACING' &&
      pSnap &&
      pSnap.phase === 'IDLE' &&
      this.playerWorld.getUncapturedCount() < 24
    ) {
      this.playerRestockWave++;
      this.playerWorld.restockCapturedPlushies(
        this.matchSeed + this.playerRestockWave * 131,
        { staggered: true, staggerSec: 0.2 }
      );
    }

    // ---- ONLINE MODE ----
    if (this.mode === 'online') {
      if (this.status === 'OVERTIME' && this.overtimeRemainingSec > 0) {
        const prevTenth = Math.floor(this.overtimeRemainingSec * 10);
        this.overtimeRemainingSec = Math.max(
          0,
          this.overtimeRemainingSec - dtSec
        );
        if (Math.floor(this.overtimeRemainingSec * 10) !== prevTenth) {
          this.emit();
        }
      }
      if (
        pSnap &&
        (this.status === 'COUNTDOWN' ||
          this.status === 'RACING' ||
          this.status === 'OVERTIME')
      ) {
        this.netTickAccSec += dtSec;
        if (this.netTickAccSec >= 0.05) {
          this.netTickAccSec = 0;
          const qSnap = encodeQuantizedSnapshot(pSnap);
          const bytes = this.transport.sendStateTick(
            qSnap,
            this.describeMyLiveStatus(pSnap),
            pSnap.phase !== 'IDLE',
            pSnap.dropAttemptCount
          );
          if (bytes > 0) {
            this.lastStatePacketBytes = bytes;
            if (bytes > this.maxStatePacketBytes) {
              this.maxStatePacketBytes = bytes;
            }
          }
        }
      }
      const sampled = this.interpolator.sample(dtSec);
      this.lastRivalSnapshot = sampled;
      return sampled;
    }

    // ---- LOCAL AI MODE ----
    const rSnapBefore = this.aiRival.getSnapshot();
    if (rSnapBefore) {
      this.rivalState.attempts = rSnapBefore.dropAttemptCount;
    }

    if (this.status === 'COUNTDOWN') {
      this.countdownSecLeft -= dtSec;
      const ceilInt = Math.max(1, Math.ceil((this.countdownSecLeft / 2.4) * 3));
      if (this.countdownSecLeft > 0 && ceilInt < this.lastCountdownInt) {
        this.lastCountdownInt = ceilInt;
        this.audio.playCountdownTick(false);
        this.emit();
      }
      if (this.countdownSecLeft <= 0) {
        this.status = 'RACING';
        this.aiRival.setActive(true);
        this.rivalState.statusLine = t('raceStatusRivalSearching');
        this.audio.playCountdownTick(true);
        this.emit();
      }
      this.aiRival.step(dtSec, elapsedSec, false);
      const rSnapCd = this.aiRival.getSnapshot();
      this.lastRivalSnapshot = rSnapCd;
      return rSnapCd;
    }

    if (this.status === 'RACING') {
      this.matchElapsedMs += dtSec * 1000;
      const prevCeil = Math.ceil(this.remainingSec);
      this.remainingSec = Math.max(0, this.remainingSec - dtSec);

      this.aiRival.step(dtSec, elapsedSec, this.remainingSec > 0.05);
      const rSnap = this.aiRival.getSnapshot();
      this.lastRivalSnapshot = rSnap;

      if (Math.ceil(this.remainingSec) !== prevCeil) {
        if (this.remainingSec > 0 && Math.ceil(this.remainingSec) <= 5) {
          this.audio.playCountdownTick(false);
        }
        this.emit();
      }

      if (this.remainingSec <= 0) {
        const playerBusy = pSnap ? pSnap.phase !== 'IDLE' : false;
        const rivalBusy = rSnap ? rSnap.phase !== 'IDLE' : false;
        if (playerBusy || rivalBusy) {
          this.status = 'OVERTIME';
          this.overtimeRemainingSec = 7.5;
          this.aiRival.setActive(false);
          if (!rivalBusy) {
            this.rivalState.statusLine = t('raceStatusOvertimeWait');
          }
          this.emit();
        } else {
          this.finishAiMatch();
        }
      }
      return rSnap;
    }

    if (this.status === 'OVERTIME') {
      this.matchElapsedMs += dtSec * 1000;
      this.overtimeRemainingSec = Math.max(0, this.overtimeRemainingSec - dtSec);
      this.aiRival.step(dtSec, elapsedSec, false);
      const rSnap = this.aiRival.getSnapshot();
      this.lastRivalSnapshot = rSnap;

      const playerBusy = pSnap ? pSnap.phase !== 'IDLE' : false;
      const rivalBusy = rSnap ? rSnap.phase !== 'IDLE' : false;
      if ((!playerBusy && !rivalBusy) || this.overtimeRemainingSec <= 0) {
        this.finishAiMatch();
      }
      return rSnap;
    }

    this.aiRival.step(dtSec, elapsedSec, false);
    const rSnapEnd = this.aiRival.getSnapshot();
    this.lastRivalSnapshot = rSnapEnd;
    return rSnapEnd;
  }

  private finishAiMatch(): void {
    this.aiRival.setActive(false);
    this.status = 'FINISHED';

    if (this.meState.count > this.rivalState.count) {
      this.winner = 'me';
      this.winReason = 'count';
    } else if (this.rivalState.count > this.meState.count) {
      this.winner = 'rival';
      this.winReason = 'count';
    } else if (this.meState.rarityScore > this.rivalState.rarityScore) {
      this.winner = 'me';
      this.winReason = 'rarity-tiebreak';
    } else if (this.rivalState.rarityScore > this.meState.rarityScore) {
      this.winner = 'rival';
      this.winReason = 'rarity-tiebreak';
    } else if (
      this.meState.count > 0 &&
      this.meState.lastScoreElapsedMs !== this.rivalState.lastScoreElapsedMs
    ) {
      this.winner =
        this.meState.lastScoreElapsedMs < this.rivalState.lastScoreElapsedMs
          ? 'me'
          : 'rival';
      this.winReason = 'speed-tiebreak';
    } else {
      this.winner = 'draw';
      this.winReason = 'draw';
    }

    if (this.winner === 'me') {
      this.audio.playCaptureFanfare('legendary');
    } else {
      this.audio.playCountdownTick(true);
    }
    this.emit();
  }

  public debugSetRemainingSec(sec: number): void {
    if (this.mode === 'online' && this.onlineState.roomCode) {
      this.transport.debugSetRemainingSec(sec);
      return;
    }
    this.remainingSec = Math.max(0, sec);
    this.emit();
  }

  public getSnapshot(): RaceSnapshot {
    let countdownLabel = '';
    if (this.status === 'COUNTDOWN') {
      countdownLabel =
        this.mode === 'online'
          ? this.onlineCountdownLabel
          : String(Math.max(1, Math.ceil((this.countdownSecLeft / 2.4) * 3)));
    }
    return {
      status: this.status,
      mode: this.mode,
      durationSec: this.durationSec,
      laserGuide: this.laserGuide,
      aiDifficulty: this.aiDifficulty,
      matchSeed: this.matchSeed,
      countdownLabel,
      remainingSec: this.remainingSec,
      overtimeRemainingSec: this.overtimeRemainingSec,
      me: {
        ...this.meState,
        caughtItems: [...this.meState.caughtItems],
      },
      rival: {
        ...this.rivalState,
        caughtItems: [...this.rivalState.caughtItems],
      },
      winner: this.winner,
      winReason: this.winReason,
      online: { ...this.onlineState },
      latestEventBanner: this.latestEventBanner
        ? { ...this.latestEventBanner }
        : null,
    };
  }
}
