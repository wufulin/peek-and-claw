import type { ClawSimulationSnapshot } from '../physics/ClawPhysicsWorld';
import type { PileLayout } from '../physics/plush/PileGenerator';
import { CATALOG_HASH } from '../physics/plush/PlushCatalog';
import type { CaughtRaceItem, RaceDurationSec, WinReason } from '../race/RaceController';
import type { PlushRarity } from '../scene/FluffylandPlushies';
import type { QuantizedRivalSnapshot } from './SnapshotCodec';

export interface RoomPeerInfo {
  nickname: string;
  connected: boolean;
  rematchReady: boolean;
}

export interface RoomScorePayload {
  count: number;
  rarityScore: number;
  attempts: number;
  caughtItems: CaughtRaceItem[];
  lastScoreElapsedMs: number;
}

export type ServerRoomMessage =
  | { type: 'PONG'; clientTs: number; serverTs: number }
  | {
      type: 'ROOM_STATE';
      roomCode: string;
      mySlot: 'p1' | 'p2';
      phase: 'LOBBY' | 'COUNTDOWN' | 'RACING' | 'OVERTIME' | 'FINISHED';
      durationSec: RaceDurationSec;
      laserGuide: boolean;
      matchSeed: number;
      p1: RoomPeerInfo | null;
      p2: RoomPeerInfo | null;
    }
  | { type: 'ROOM_ERROR'; code: string; message: string; roomCode?: string }
  | {
      type: 'MATCH_START';
      roomCode: string;
      matchSeed: number;
      durationSec: RaceDurationSec;
      laserGuide: boolean;
      countdownSec: number;
      catalogHash?: string | null;
      layout?: PileLayout | null;
    }
  | {
      type: 'CLOCK_TICK';
      phase: 'COUNTDOWN' | 'RACING' | 'OVERTIME';
      countdownLabel: string;
      remainingSec: number;
      overtimeRemainingSec: number;
    }
  | {
      type: 'RIVAL_STATE_TICK';
      qSnap?: QuantizedRivalSnapshot;
      snap?: ClawSimulationSnapshot;
      statusLine: string;
      attempts: number;
    }
  | {
      type: 'SCORE_SYNC';
      scorerSlot: 'p1' | 'p2';
      item: CaughtRaceItem;
      p1Score: RoomScorePayload;
      p2Score: RoomScorePayload;
    }
  | {
      type: 'MATCH_FINISHED';
      winnerSlot: 'p1' | 'p2' | 'draw';
      winReason: WinReason;
      p1Score: RoomScorePayload;
      p2Score: RoomScorePayload;
    }
  | { type: 'REMATCH_STATE'; p1Ready: boolean; p2Ready: boolean }
  | { type: 'PEER_LEFT'; nickname: string };

const CLIENT_ID_SESSION_KEY = 'peek-and-claw:client-id:v1';

function getOrCreateTabClientId(): string {
  try {
    const existing = window.sessionStorage.getItem(CLIENT_ID_SESSION_KEY);
    if (existing) return existing;
    const created = `pc-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
    window.sessionStorage.setItem(CLIENT_ID_SESSION_KEY, created);
    return created;
  } catch {
    return `pc-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function normalizeWsUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') parsed.protocol = 'wss:';
    else if (parsed.protocol === 'http:') parsed.protocol = 'ws:';
    if (!parsed.pathname || parsed.pathname === '/') {
      parsed.pathname = '/ws-room';
    }
    return parsed.toString();
  } catch {
    return trimmed;
  }
}

function resolveDefaultWsUrl(): string {
  const envUrl = (
    import.meta as unknown as { env?: Record<string, string | undefined> }
  ).env?.VITE_ROOM_WS_URL;
  if (envUrl && envUrl.trim()) {
    return normalizeWsUrl(envUrl);
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws-room`;
}

export interface RoomTransportHandlers {
  onMessage?: (msg: ServerRoomMessage) => void;
  onConnectionChange?: (connected: boolean) => void;
  onPingUpdate?: (rttMs: number) => void;
}

/**
 * Low-latency WebSocket client transport for 4-character Online 1v1 Race Rooms.
 */
export class RoomTransport {
  private ws: WebSocket | null = null;
  private connectPromise: Promise<boolean> | null = null;
  private pingTimer: number | null = null;
  private rttMs = 0;
  private readonly clientId = getOrCreateTabClientId();
  private readonly handlers: RoomTransportHandlers;

  constructor(handlers: RoomTransportHandlers = {}) {
    this.handlers = handlers;
  }

  public getClientId(): string {
    return this.clientId;
  }

  public getRttMs(): number {
    return this.rttMs;
  }

  public isConnected(): boolean {
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  public async ensureConnected(): Promise<boolean> {
    if (this.isConnected()) return true;
    if (this.connectPromise) return this.connectPromise;

    this.connectPromise = new Promise<boolean>((resolve) => {
      try {
        const socket = new WebSocket(resolveDefaultWsUrl());
        this.ws = socket;
        let settled = false;

        const finish = (ok: boolean) => {
          if (!settled) {
            settled = true;
            this.connectPromise = null;
            resolve(ok);
          }
        };

        socket.addEventListener('open', () => {
          this.handlers.onConnectionChange?.(true);
          this.startPingLoop();
          this.sendRaw({ type: 'PING', clientTs: performance.now() });
          finish(true);
        });

        socket.addEventListener('message', (ev) => {
          try {
            const parsed = JSON.parse(String(ev.data)) as ServerRoomMessage;
            if (parsed.type === 'PONG') {
              const sample = Math.max(
                1,
                Math.round(performance.now() - parsed.clientTs)
              );
              this.rttMs =
                this.rttMs === 0
                  ? sample
                  : Math.round(this.rttMs * 0.7 + sample * 0.3);
              this.handlers.onPingUpdate?.(this.rttMs);
              return;
            }
            this.handlers.onMessage?.(parsed);
          } catch {
            // ignore malformed packet
          }
        });

        socket.addEventListener('close', () => {
          this.stopPingLoop();
          if (this.ws === socket) {
            this.ws = null;
          }
          this.handlers.onConnectionChange?.(false);
          finish(false);
        });

        socket.addEventListener('error', () => {
          finish(false);
        });
      } catch {
        this.connectPromise = null;
        resolve(false);
      }
    });

    return this.connectPromise;
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingTimer = window.setInterval(() => {
      this.sendRaw({ type: 'PING', clientTs: performance.now() });
    }, 2000);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private sendRaw(payload: Record<string, unknown>): number {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      const encoded = JSON.stringify(payload);
      this.ws.send(encoded);
      return encoded.length;
    }
    return 0;
  }

  public async createRoom(
    nickname: string,
    durationSec: RaceDurationSec,
    laserGuide: boolean,
    catalogHash: string = CATALOG_HASH
  ): Promise<boolean> {
    const ok = await this.ensureConnected();
    if (!ok) return false;
    this.sendRaw({
      type: 'CREATE_ROOM',
      clientId: this.clientId,
      nickname,
      durationSec,
      laserGuide,
      catalogHash,
    });
    return true;
  }

  public regenerateRoomCode(): void {
    this.sendRaw({ type: 'REGENERATE_CODE' });
  }

  public async joinRoom(
    roomCode: string,
    nickname: string,
    catalogHash: string = CATALOG_HASH
  ): Promise<boolean> {
    const ok = await this.ensureConnected();
    if (!ok) return false;
    this.sendRaw({
      type: 'JOIN_ROOM',
      clientId: this.clientId,
      roomCode: roomCode.trim().toUpperCase(),
      nickname,
      catalogHash,
    });
    return true;
  }

  public leaveRoom(): void {
    this.sendRaw({ type: 'LEAVE_ROOM' });
  }

  public updateProfile(nickname: string): void {
    this.sendRaw({ type: 'UPDATE_PROFILE', nickname });
  }

  public updateRules(opts: {
    durationSec?: RaceDurationSec;
    laserGuide?: boolean;
  }): void {
    this.sendRaw({ type: 'UPDATE_RULES', ...opts });
  }

  public startMatch(
    seed?: number,
    layout?: PileLayout | null,
    catalogHash: string = CATALOG_HASH
  ): void {
    this.sendRaw({ type: 'START_MATCH', seed, layout: layout ?? null, catalogHash });
  }

  public sendStateTick(
    qSnap: QuantizedRivalSnapshot,
    statusLine: string,
    clawBusy: boolean,
    attempts: number
  ): number {
    return this.sendRaw({
      type: 'STATE_TICK',
      qSnap,
      statusLine,
      clawBusy,
      attempts,
    });
  }

  public sendCaptureScored(
    plushId: string,
    nameCn: string,
    rarity: PlushRarity,
    points: number,
    attempts: number
  ): void {
    this.sendRaw({
      type: 'CAPTURE_SCORED',
      plushId,
      nameCn,
      rarity,
      points,
      attempts,
    });
  }

  public requestRematch(seed?: number, layout?: PileLayout | null): void {
    this.sendRaw({
      type: 'REQUEST_REMATCH',
      seed,
      layout: layout ?? null,
    });
  }

  public debugSetRemainingSec(sec: number): void {
    this.sendRaw({ type: 'DEBUG_SET_REMAINING', sec });
  }

  public disconnect(): void {
    this.stopPingLoop();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
