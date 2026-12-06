import type { ArcadeAudioEngine } from '../audio/ArcadeAudioEngine';
import type {
  ClawPhysicsWorld,
  ClawPhase,
  ClawSimulationSnapshot,
} from '../physics/ClawPhysicsWorld';
import { POKEMON_CAST, type PlushRarity } from '../scene/PokemonPlushies';
import { ArcadeAiRival, type AiDifficulty } from './ArcadeAiRival';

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
  latestEventBanner: {
    id: string;
    title: string;
    subtitle: string;
    pokemonId: string;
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
 * Orchestrates 1v1 Separate-Cabinet Timed Catch Races (Phase 5A AI Rival + Phase 5B Online Rooms).
 */
export class RaceController {
  private readonly playerWorld: ClawPhysicsWorld;
  private readonly aiRival: ArcadeAiRival;
  private readonly audio: ArcadeAudioEngine;
  private readonly listeners = new Set<(snap: RaceSnapshot) => void>();

  private status: RaceStatus = 'IDLE';
  private mode: 'ai' | 'online' = 'ai';
  private durationSec: RaceDurationSec = 90;
  private laserGuide = true;
  private aiDifficulty: AiDifficulty = 'normal';
  private matchSeed = 790521;

  private myName = '真新镇小智';
  private rivalName = '劲敌小茂 · AI';

  private countdownSecLeft = 0;
  private lastCountdownInt = 0;
  private remainingSec = 90;
  private overtimeRemainingSec = 0;
  private matchElapsedMs = 0;
  private playerRestockWave = 1;

  private meState!: RacerScoreState;
  private rivalState!: RacerScoreState;
  private winner: 'me' | 'rival' | 'draw' | null = null;
  private winReason: WinReason = null;
  private latestEventBanner: RaceSnapshot['latestEventBanner'] = null;

  constructor(playerWorld: ClawPhysicsWorld, audio: ArcadeAudioEngine) {
    this.playerWorld = playerWorld;
    this.audio = audio;

    try {
      const saved = window.localStorage.getItem(PROFILE_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { nickname?: string };
        if (parsed.nickname && parsed.nickname.trim()) {
          this.myName = parsed.nickname.trim().slice(0, 12);
        }
      }
    } catch {
      // ignore
    }

    this.aiRival = new ArcadeAiRival({
      onCapture: (id, nameCn) => this.handleRivalCapture(id, nameCn),
      onSlip: (_id, nameCn) => {
        this.rivalState.statusLine = `差一点！【${nameCn}】半空滑脱了`;
        this.emit();
      },
      onPhaseChange: (phase) => {
        this.rivalState.currentPhase = phase;
        this.updateRivalStatusLine(phase);
      },
      onTargetLocked: (nameCn) => {
        if (this.status === 'RACING') {
          this.rivalState.statusLine = `蓝白超级球爪正在移动瞄准【${nameCn}】...`;
          this.emit();
        }
      },
    });

    this.resetScoreStates();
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
      statusLine: '待机对准中',
    };
    this.rivalState = {
      name: this.rivalName,
      count: 0,
      rarityScore: 0,
      attempts: 0,
      caughtItems: [],
      lastScoreElapsedMs: 0,
      currentPhase: 'IDLE',
      statusLine: '等待开赛...',
    };
    this.winner = null;
    this.winReason = null;
    this.latestEventBanner = null;
  }

  public setMyName(name: string): void {
    const clean = name.trim().slice(0, 12) || '真新镇小智';
    this.myName = clean;
    this.meState.name = clean;
    try {
      window.localStorage.setItem(
        PROFILE_STORAGE_KEY,
        JSON.stringify({ nickname: clean })
      );
    } catch {
      // ignore
    }
    this.emit();
  }

  public setDurationSec(sec: RaceDurationSec): void {
    this.durationSec = sec;
    if (this.status === 'IDLE' || this.status === 'LOBBY') {
      this.remainingSec = sec;
    }
    this.emit();
  }

  public setLaserGuide(enabled: boolean): void {
    this.laserGuide = enabled;
    this.emit();
  }

  public setAiDifficulty(diff: AiDifficulty): void {
    this.aiDifficulty = diff;
    this.rivalName = diff === 'pro' ? '冠军竹兰 · AI' : '劲敌小茂 · AI';
    if (this.status === 'IDLE' || this.status === 'LOBBY') {
      this.rivalState.name = this.rivalName;
    }
    this.emit();
  }

  public openLobby(): void {
    if (
      this.status === 'COUNTDOWN' ||
      this.status === 'RACING' ||
      this.status === 'OVERTIME'
    ) {
      return;
    }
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

  public startAiRace(customSeed?: number): void {
    this.mode = 'ai';
    this.matchSeed =
      customSeed ?? Math.floor(100000 + Math.random() * 899999);
    this.rivalName =
      this.aiDifficulty === 'pro' ? '冠军竹兰 · AI' : '劲敌小茂 · AI';
    this.resetScoreStates();

    this.playerRestockWave = 1;
    this.playerWorld.resetWithSeed(this.matchSeed);
    this.aiRival.resetForMatch(this.matchSeed, this.aiDifficulty);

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
    this.status = 'IDLE';
    this.laserGuide = true;
    this.latestEventBanner = null;
    this.playerWorld.resetAllPlushies();
    this.emit();
  }

  public notifyPlayerCapture(id: string, nameCn: string): void {
    if (this.status !== 'RACING' && this.status !== 'OVERTIME') return;
    const meta = POKEMON_CAST.find((m) => m.id === id);
    const rarity: PlushRarity = meta?.rarity ?? 'common';
    const points = getRarityPoints(rarity);
    const isBuzzer = this.status === 'OVERTIME' || this.remainingSec <= 3.0;

    this.meState.count++;
    this.meState.rarityScore += points;
    this.meState.lastScoreElapsedMs = Math.round(this.matchElapsedMs);
    this.meState.caughtItems.push({
      id,
      nameCn,
      rarity,
      points,
      elapsedMs: Math.round(this.matchElapsedMs),
      isBuzzerBeater: isBuzzer,
    });

    const diff = this.meState.count - this.rivalState.count;
    let diffText: string;
    if (diff > 0) {
      diffText = `当前 ${this.meState.count} vs ${this.rivalState.count} 领先 ${diff} 只！`;
    } else if (diff < 0) {
      diffText = `当前 ${this.meState.count} vs ${this.rivalState.count} 紧追对手！`;
    } else if (this.meState.rarityScore > this.rivalState.rarityScore) {
      diffText = `同为 ${this.meState.count} 只，凭稀有分 (${this.meState.rarityScore} vs ${this.rivalState.rarityScore}) 反超领先！`;
    } else if (this.meState.rarityScore < this.rivalState.rarityScore) {
      diffText = `追至 ${this.meState.count} 只，稀有分 (${this.meState.rarityScore} vs ${this.rivalState.rarityScore}) 仍落后！`;
    } else {
      diffText = `追至 ${this.meState.count} 只 ${this.meState.rarityScore} 分（对手更早达成，再抓 1 只反超）！`;
    }

    this.latestEventBanner = {
      id: `${id}-${Date.now()}`,
      title: `+1 抓获【${nameCn}】（+${points}分）· 已同步收录图鉴`,
      subtitle: `${isBuzzer ? '压哨命中 · ' : ''}${diffText}`,
      pokemonId: id,
      timestampMs: performance.now(),
    };
    this.emit();
  }

  private handleRivalCapture(id: string, nameCn: string): void {
    if (this.status !== 'RACING' && this.status !== 'OVERTIME') return;
    const meta = POKEMON_CAST.find((m) => m.id === id);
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
    this.rivalState.statusLine = `刚抓获【${nameCn}】(+${points}分)！`;
    this.audio.playRivalScoreAlert();
    this.emit();
  }

  private updateRivalStatusLine(phase: ClawPhase): void {
    const timeExpired = this.status === 'OVERTIME' || this.remainingSec <= 0;
    if (timeExpired && phase === 'IDLE') {
      this.rivalState.statusLine = '已收杆 · 等待压哨回合最终结算...';
      this.emit();
      return;
    }
    const target = this.aiRival.getTargetHintNameCn();
    if (phase === 'IDLE') {
      this.rivalState.statusLine = target
        ? `蓝白超级球爪正在瞄准【${target}】...`
        : '天车复位就绪 · 正在物色下一只目标...';
    } else if (phase === 'LOWERING' || phase === 'GRABBING') {
      this.rivalState.statusLine = `正在下爪抓取【${target ?? '宝可梦'}】！`;
    } else if (phase === 'LIFTING' || phase === 'RETURNING') {
      const snap = this.aiRival.getSnapshot();
      if (snap?.heldPlushId) {
        const meta = POKEMON_CAST.find((m) => m.id === snap.heldPlushId);
        this.rivalState.statusLine = `抓起【${meta?.nameCn ?? target ?? '宝可梦'}】送往洞口！`;
      } else {
        this.rivalState.statusLine = timeExpired
          ? '空爪回城 · 等待结算...'
          : '空爪回城调整中...';
      }
    }
    this.emit();
  }

  /**
   * Advances countdown, match clock, auto-restock, overtime grace, and AI Rival physics.
   */
  public update(dtSec: number, elapsedSec: number): ClawSimulationSnapshot | null {
    const pSnap = this.playerWorld.isReady()
      ? this.playerWorld.getSnapshot()
      : null;
    if (pSnap) {
      this.meState.currentPhase = pSnap.phase;
      this.meState.attempts = pSnap.dropAttemptCount;
    }

    if (this.status === 'IDLE' || this.status === 'LOBBY') {
      return null;
    }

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
        this.rivalState.statusLine = '蓝白超级球爪正在寻找目标...';
        this.audio.playCountdownTick(true);
        this.emit();
      }
      this.aiRival.step(dtSec, elapsedSec, false);
      return this.aiRival.getSnapshot();
    }

    if (this.status === 'RACING') {
      this.matchElapsedMs += dtSec * 1000;
      const prevCeil = Math.ceil(this.remainingSec);
      this.remainingSec = Math.max(0, this.remainingSec - dtSec);

      // Auto-restock player's cabinet if <= 3 uncaptured plushies remain while claw is IDLE
      if (
        pSnap &&
        pSnap.phase === 'IDLE' &&
        this.playerWorld.getUncapturedCount() <= 3
      ) {
        this.playerRestockWave++;
        this.playerWorld.restockCapturedPlushies(
          this.matchSeed + this.playerRestockWave * 131
        );
      }

      this.aiRival.step(dtSec, elapsedSec, this.remainingSec > 0.05);
      const rSnap = this.aiRival.getSnapshot();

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
            this.rivalState.statusLine = '已收杆 · 等待压哨回合最终结算...';
          }
          this.emit();
        } else {
          this.finishMatch();
        }
      }
      return rSnap;
    }

    if (this.status === 'OVERTIME') {
      this.matchElapsedMs += dtSec * 1000;
      this.overtimeRemainingSec = Math.max(0, this.overtimeRemainingSec - dtSec);
      this.aiRival.step(dtSec, elapsedSec, false);
      const rSnap = this.aiRival.getSnapshot();

      const playerBusy = pSnap ? pSnap.phase !== 'IDLE' : false;
      const rivalBusy = rSnap ? rSnap.phase !== 'IDLE' : false;
      if ((!playerBusy && !rivalBusy) || this.overtimeRemainingSec <= 0) {
        this.finishMatch();
      }
      return rSnap;
    }

    // FINISHED: keep rendering the resting Right Rival Bay cleanly behind the podium modal
    this.aiRival.step(dtSec, elapsedSec, false);
    return this.aiRival.getSnapshot();
  }

  private finishMatch(): void {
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

  /** Test hook for E2E verification of buzzer-beater overtime & match completion */
  public debugSetRemainingSec(sec: number): void {
    this.remainingSec = Math.max(0, sec);
    this.emit();
  }

  public getSnapshot(): RaceSnapshot {
    let countdownLabel = '';
    if (this.status === 'COUNTDOWN') {
      const n = Math.max(1, Math.ceil((this.countdownSecLeft / 2.4) * 3));
      countdownLabel = String(n);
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
      latestEventBanner: this.latestEventBanner
        ? { ...this.latestEventBanner }
        : null,
    };
  }
}
