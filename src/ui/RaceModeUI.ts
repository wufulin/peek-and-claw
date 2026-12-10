import type { ArcadeAudioEngine } from '../audio/ArcadeAudioEngine';
import { getLocale, subscribeLocale, t } from '../i18n';
import type { AiDifficulty } from '../race/ArcadeAiRival';
import {
  RaceController,
  type CaughtRaceItem,
  type RaceDurationSec,
  type RaceSnapshot,
} from '../race/RaceController';
import { FLUFFYLAND_CAST } from '../scene/FluffylandPlushies';

function getItemDisplayName(item: CaughtRaceItem): string {
  const meta = FLUFFYLAND_CAST.find((m) => m.id === item.id);
  if (meta) return getLocale() === 'zh' ? meta.nameCn : meta.nameEn;
  return item.nameCn;
}

export type LobbyTab = 'create' | 'join' | 'ai';

function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

/**
 * Renders the 1v1 Arcade Race Lobby (Online Create / Online Join / Local AI),
 * Live In-Game Scoreboard + 60FPS 3D Rival Monitor, 3-2-1 Countdown,
 * and Post-Match 3D Lineup Victory Podium with Synchronized Rematch.
 */
export class RaceModeUI {
  private readonly controller: RaceController;
  private readonly audio: ArcadeAudioEngine;
  private readonly portraits: Map<string, string>;

  private readonly lobbyEl: HTMLElement;
  private readonly hudEl: HTMLElement;
  private readonly resultEl: HTMLElement;

  private activeTab: LobbyTab = 'create';
  private draftJoinCode = '';
  private copySuccessToast = false;
  private lastLobbyStructKey = '';
  private lastResultKey = '';
  private hudMounted = false;
  private fastPillTimer: number | null = null;
  private lastBannerId = '';

  constructor(
    lobbyEl: HTMLElement,
    hudEl: HTMLElement,
    resultEl: HTMLElement,
    controller: RaceController,
    audio: ArcadeAudioEngine,
    portraits: Map<string, string>
  ) {
    this.lobbyEl = lobbyEl;
    this.hudEl = hudEl;
    this.resultEl = resultEl;
    this.controller = controller;
    this.audio = audio;
    this.portraits = portraits;

    this.lobbyEl.addEventListener('click', (e) => {
      if (e.target === this.lobbyEl) {
        this.audio.playUiClick();
        this.controller.closeLobby();
      }
    });

    this.mountHudSkeleton();
    this.controller.subscribe((snap) => this.sync(snap));
    subscribeLocale(() => {
      this.hudMounted = false;
      this.mountHudSkeleton();
      this.lastLobbyStructKey = '';
      this.lastResultKey = '';
      this.sync(this.controller.getSnapshot());
    });
    this.sync(this.controller.getSnapshot());
  }

  public setActiveTab(tab: LobbyTab, prefillCode?: string): void {
    this.activeTab = tab;
    if (prefillCode) {
      this.draftJoinCode = prefillCode.trim().toUpperCase().slice(0, 4);
    }
    this.lastLobbyStructKey = '';
    const snap = this.controller.getSnapshot();
    if (snap.status === 'LOBBY') {
      this.renderLobby(snap);
    }
  }

  public isBlockingModalOpen(): boolean {
    const s = this.controller.getSnapshot().status;
    return s === 'LOBBY' || s === 'FINISHED';
  }

  public getRivalMonitorViewportRect(): DOMRect | null {
    if (this.hudEl.hidden) return null;
    const el = this.hudEl.querySelector(
      '#rival-cam-viewport'
    ) as HTMLElement | null;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return rect.width > 10 && rect.height > 10 ? rect : null;
  }

  private mountHudSkeleton(): void {
    if (this.hudMounted) return;
    this.hudMounted = true;
    const unitPlush = t('raceHudUnitPlush');
    const unitTag = unitPlush ? `<small>${unitPlush}</small>` : '';
    this.hudEl.innerHTML = `
      <div class="race-hud-top">
        <div class="score-wing me">
          <div class="wing-info">
            <div class="wing-name"><i class="dot-green"></i> <span id="race-me-name"></span></div>
            <div class="wing-minis" id="race-me-minis"></div>
          </div>
          <div class="wing-count">
            <div class="count-num"><span id="race-me-count">0</span>${unitTag}</div>
            <div class="count-pts" id="race-me-pts">${t('raceHudPts', { pts: 0 })}</div>
          </div>
        </div>

        <div class="race-clock" id="race-clock-box">
          <span class="clock-tag" id="race-clock-tag">${t('raceHudTagNormal')}</span>
          <span class="clock-digits" id="race-clock-digits">01:30</span>
          <span class="clock-ping" id="race-clock-mode">${t('raceHudModeSeed')}</span>
        </div>

        <div class="score-wing rival">
          <div class="wing-info">
            <div class="wing-name">
              <span id="race-rival-name"></span>
              <button type="button" class="race-quit-chip" id="btn-quit-race" title="${t('raceHudQuitTitle')}">${t('raceHudQuitBtn')}</button>
            </div>
            <div class="wing-minis" id="race-rival-minis"></div>
          </div>
          <div class="wing-count">
            <div class="count-num rival-num"><span id="race-rival-count">0</span>${unitTag}</div>
            <div class="count-pts" id="race-rival-pts">${t('raceHudPts', { pts: 0 })}</div>
          </div>
        </div>
      </div>

      <div class="race-countdown-center" id="race-countdown-box" hidden>
        <div class="countdown-num" id="race-countdown-num">3</div>
        <div class="countdown-sub">${t('raceHudCountdownSub')}</div>
      </div>

      <div class="fast-catch-pill" id="race-fast-catch-pill" hidden>
        <img id="race-fast-catch-img" src="" alt="" />
        <div class="fast-catch-text">
          <strong id="race-fast-catch-title"></strong>
          <span id="race-fast-catch-sub"></span>
        </div>
      </div>

      <div class="rival-bay-marker">
        <div class="rival-cam-card">
          <div class="rival-cam-header">
            <span class="rival-cam-badge">${t('raceHudRivalBadge')}</span>
            <span class="rival-cam-title-inline" id="rival-cam-title"></span>
            <span class="rival-cam-score-chip" id="rival-cam-score-chip">${t('raceHudRivalCount', { count: 0 })}</span>
          </div>
          <div class="rival-cam-viewport" id="rival-cam-viewport"></div>
          <div class="rival-cam-footer">
            <span id="rival-cam-status"></span>
          </div>
        </div>
      </div>
    `;

    this.hudEl
      .querySelector('#btn-quit-race')
      ?.addEventListener('click', () => {
        this.audio.playUiClick();
        this.controller.exitToSinglePlayer();
      });
  }

  private computeLobbyStructKey(snap: RaceSnapshot): string {
    return [
      this.activeTab,
      this.copySuccessToast ? '1' : '0',
      snap.mode,
      snap.durationSec,
      snap.laserGuide ? '1' : '0',
      snap.aiDifficulty,
      snap.me.name,
      snap.rival.name,
      snap.online.roomCode ?? '',
      snap.online.mySlot ?? '',
      snap.online.p1Name ?? '',
      snap.online.p2Name ?? '',
      snap.online.p1Connected ? '1' : '0',
      snap.online.p2Connected ? '1' : '0',
      snap.online.errorMessage ?? '',
    ].join('|');
  }

  private sync(snap: RaceSnapshot): void {
    // 1) Lobby visibility
    if (snap.status === 'LOBBY') {
      const wasHidden = this.lobbyEl.hidden;
      this.lobbyEl.hidden = false;
      // Auto-create an online room when opening directly onto the "create" tab with no active room
      if (
        wasHidden &&
        this.activeTab === 'create' &&
        !snap.online.roomCode
      ) {
        void this.controller.createOnlineRoom();
      }
      const key = this.computeLobbyStructKey(snap);
      if (key !== this.lastLobbyStructKey) {
        this.lastLobbyStructKey = key;
        this.renderLobby(snap);
      } else {
        this.updateLobbyPingOnly(snap);
      }
    } else {
      this.lobbyEl.hidden = true;
      this.lastLobbyStructKey = '';
    }

    // 2) Active In-Race HUD visibility
    const showHud =
      snap.status === 'COUNTDOWN' ||
      snap.status === 'RACING' ||
      snap.status === 'OVERTIME';
    this.hudEl.hidden = !showHud;
    if (showHud) {
      this.updateLiveHud(snap);
    }

    // 3) Result Podium visibility (re-renders when rematch readiness updates!)
    if (snap.status === 'FINISHED') {
      this.resultEl.hidden = false;
      const rKey = [
        snap.matchSeed,
        snap.me.count,
        snap.rival.count,
        snap.online.myRematchReady ? '1' : '0',
        snap.online.rivalRematchReady ? '1' : '0',
        snap.online.errorMessage ?? '',
      ].join('|');
      if (rKey !== this.lastResultKey) {
        this.lastResultKey = rKey;
        this.renderResultModal(snap);
      }
    } else {
      this.resultEl.hidden = true;
      this.lastResultKey = '';
    }
  }

  private updateLobbyPingOnly(snap: RaceSnapshot): void {
    const pingEl = this.lobbyEl.querySelector('#lobby-ping-badge');
    if (pingEl && snap.online.roomCode) {
      const pingStr =
        snap.online.pingMs > 0 ? ` · ${snap.online.pingMs}ms` : '';
      if (snap.online.p1Connected && snap.online.p2Connected) {
        pingEl.textContent = t('racePairedStatus', { ping: pingStr });
      } else {
        pingEl.textContent = t('raceRoomReadyStatus', { ping: pingStr });
      }
    }
  }

  private renderLobby(snap: RaceSnapshot): void {
    // Sync tab if joined as guest via URL link
    if (snap.online.mySlot === 'p2' && this.activeTab === 'create') {
      this.activeTab = 'join';
    }

    const isCreate = this.activeTab === 'create';
    const isJoin = this.activeTab === 'join';
    const isAi = this.activeTab === 'ai';

    const roomCode = snap.online.roomCode ?? '----';
    const pingSuffix =
      snap.online.pingMs > 0 ? ` · ${snap.online.pingMs}ms` : '';
    const bothPaired =
      Boolean(snap.online.roomCode) &&
      snap.online.p1Connected &&
      snap.online.p2Connected;
    const joinedAsGuest =
      Boolean(snap.online.roomCode) && snap.online.mySlot === 'p2';
    const canEditRules =
      isAi || !snap.online.roomCode || snap.online.mySlot === 'p1';

    let heroSectionHtml = '';
    if (isCreate) {
      heroSectionHtml = `
        <div class="room-code-card">
          <div class="room-code-left">
            <div class="room-code-label">
              <span>${t('raceHostCodeHint')}</span>
              <span class="status-pill-ok" id="lobby-ping-badge">${
                bothPaired
                  ? t('racePairedStatus', { ping: pingSuffix })
                  : t('raceRoomReadyStatus', { ping: pingSuffix })
              }</span>
            </div>
            <div class="racer-name-row">
              <div class="code-digits">
                ${roomCode
                  .padEnd(4, '-')
                  .slice(0, 4)
                  .split('')
                  .map((ch) => `<div class="code-box">${ch}</div>`)
                  .join('')}
              </div>
              <div class="nickname-inline-box">
                <label for="input-racer-name">${t('raceMyNameLabel')}</label>
                <input
                  type="text"
                  id="input-racer-name"
                  class="racer-name-input"
                  maxlength="12"
                  value="${this.escapeHtml(snap.me.name)}"
                />
              </div>
            </div>
          </div>
          <div class="room-code-actions">
            <button type="button" class="btn-copy-link" id="btn-copy-invite-link">
              ${this.copySuccessToast ? t('raceCopiedLink') : t('raceCopyLink')}
            </button>
            <button type="button" class="btn-sub-ghost" id="btn-regen-code" ${bothPaired ? 'disabled' : ''}>
              ${t('raceRegenCode')}
            </button>
          </div>
        </div>
      `;
    } else if (isJoin) {
      const shownCode = joinedAsGuest
        ? snap.online.roomCode ?? ''
        : this.draftJoinCode;
      heroSectionHtml = `
        <div class="room-code-card ${joinedAsGuest ? 'paired-border' : ''}">
          <div class="room-code-left">
            <div class="room-code-label">
              <span>${joinedAsGuest ? t('raceJoinPairedHint') : t('raceJoinInputHint')}</span>
              <span class="${joinedAsGuest ? 'status-pill-ok' : 'status-pill-warn'}" id="lobby-ping-badge">
                ${joinedAsGuest ? t('raceJoinPairedBadge', { ping: pingSuffix }) : t('raceJoinAutoBadge')}
              </span>
            </div>
            <div class="racer-name-row">
              <input
                type="text"
                id="input-join-code"
                class="join-code-input ${joinedAsGuest ? 'locked' : ''}"
                maxlength="4"
                placeholder="FL79"
                value="${this.escapeHtml(shownCode)}"
                ${joinedAsGuest ? 'readonly' : ''}
              />
              <div class="nickname-inline-box">
                <label for="input-racer-name">${t('raceMyNameLabel')}</label>
                <input
                  type="text"
                  id="input-racer-name"
                  class="racer-name-input"
                  maxlength="12"
                  value="${this.escapeHtml(snap.me.name)}"
                />
              </div>
            </div>
          </div>
          <div class="room-code-actions">
            ${
              joinedAsGuest
                ? `<button type="button" class="btn-sub-ghost" id="btn-leave-room">${t('raceLeaveRoom')}</button>`
                : `<button type="button" class="btn-copy-link" id="btn-submit-join">${t('raceJoinBtn')}</button>`
            }
          </div>
        </div>
      `;
    } else {
      heroSectionHtml = `
        <div class="room-code-card">
          <div class="room-code-left">
            <div class="room-code-label">
              <span>${t('raceAiHeaderHint')}</span>
              <span class="status-pill-ok">${t('raceAiReadyBadge')}</span>
            </div>
            <div class="racer-name-row">
              <input
                type="text"
                id="input-racer-name"
                class="racer-name-input"
                maxlength="12"
                value="${this.escapeHtml(snap.me.name)}"
                placeholder="${t('raceMyNamePlaceholder')}"
              />
              <div class="ai-diff-pills">
                <button type="button" class="rule-pill ${snap.aiDifficulty === 'normal' ? 'on' : ''}" data-diff="normal">
                  ${t('raceAiNormalPill')}
                </button>
                <button type="button" class="rule-pill ${snap.aiDifficulty === 'pro' ? 'on' : ''}" data-diff="pro">
                  ${t('raceAiProPill')}
                </button>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    // Compute seat display for Left (P1) and Right (P2)
    let leftBadge = t('raceSeatP1Me');
    let leftUnit = t('raceUnit01');
    let leftName = snap.me.name;
    let leftMeta = t('raceSeatMeMeta');

    let rightReady = false;
    let rightBadge = t('raceSeatP2Guest');
    let rightUnit = t('raceUnit02');
    let rightName = t('raceSeatWaitingName');
    let rightMeta = t('raceSeatWaitingMeta');

    if (isAi) {
      rightReady = true;
      rightBadge = t('raceSeatP2Ai');
      rightName =
        snap.aiDifficulty === 'pro' ? t('raceAiPro') : t('raceAiNormal');
      rightMeta = t('raceSeatAiMeta');
    } else if (snap.online.mySlot === 'p2') {
      leftBadge = t('raceSeatP1Rival');
      leftUnit = t('raceUnit02');
      leftName = snap.online.p1Name ?? t('raceFallbackHost');
      leftMeta = t('raceSeatHostReadyMeta', { sec: snap.durationSec });

      rightReady = true;
      rightBadge = t('raceSeatP2Me');
      rightUnit = t('raceUnit01');
      rightName = snap.me.name;
      rightMeta = t('raceSeatGuestJoinedMeta', {
        code: snap.online.roomCode ?? '',
        ping: pingSuffix,
      });
    } else if (bothPaired) {
      rightReady = true;
      rightBadge = t('raceSeatP2Rival');
      rightName = snap.online.p2Name ?? t('raceFallbackP2');
      rightMeta = t('raceSeatFriendJoinedMeta', { ping: pingSuffix });
    }

    // Footer CTA
    let footerHtml = '';
    if (isAi) {
      footerHtml = `
        <button type="button" class="btn-primary-go" id="btn-start-ai-race">
          ${t('raceCtaStartAi', { sec: snap.durationSec })}
        </button>
      `;
    } else if (snap.online.mySlot === 'p2' && snap.online.roomCode) {
      footerHtml = `
        <div class="btn-primary-wait ready-pulse">
          ${t('raceCtaGuestWait', { host: this.escapeHtml(snap.online.p1Name ?? 'P1') })}
        </div>
      `;
    } else if (bothPaired && snap.online.mySlot === 'p1') {
      footerHtml = `
        <button type="button" class="btn-primary-go" id="btn-start-online-race">
          ${t('raceCtaHostStart', { sec: snap.durationSec })}
        </button>
      `;
    } else if (isJoin) {
      footerHtml = `
        <div class="btn-primary-wait">
          ${t('raceCtaJoinHint')}
        </div>
        <button type="button" class="btn-sub-ghost" id="btn-switch-to-ai" style="padding: 13px 16px;">
          ${t('raceCtaPracticeAi')}
        </button>
      `;
    } else {
      footerHtml = `
        <div class="btn-primary-wait">
          ${t('raceCtaHostWait')}
        </div>
        <button type="button" class="btn-sub-ghost" id="btn-switch-to-ai" style="padding: 13px 16px;">
          ${t('raceCtaPracticeAi')}
        </button>
      `;
    }

    this.lobbyEl.innerHTML = `
      <div class="pvp-modal" role="dialog" aria-label="${t('raceLobbyAria')}">
        <div class="pvp-header">
          <div class="pvp-title-wrap">
            <div class="fluffy-dot"></div>
            <div class="pvp-title-text">
              <h2>${t('raceLobbyTitle')}</h2>
              <p>${t('raceLobbySub')}</p>
            </div>
          </div>
          <button class="panel-close" id="btn-close-race-lobby" aria-label="${t('raceCloseAria')}">✕</button>
        </div>

        <div class="pvp-tabs">
          <button type="button" class="pvp-tab ${isCreate ? 'active' : ''}" data-tab="create">
            ${t('raceTabCreate')}
          </button>
          <button type="button" class="pvp-tab ${isJoin ? 'active' : ''}" data-tab="join">
            ${t('raceTabJoin')}
          </button>
          <button type="button" class="pvp-tab ${isAi ? 'active' : ''}" data-tab="ai">
            ${t('raceTabAi')}
          </button>
        </div>

        ${
          snap.online.errorMessage && !isAi
            ? `<div class="room-error-banner">${this.escapeHtml(snap.online.errorMessage)}</div>`
            : ''
        }

        ${heroSectionHtml}

        <div class="vs-seats">
          <div class="seat-card p1">
            <div class="seat-top">
              <span class="seat-badge red">${leftBadge}</span>
              <span class="seat-unit">${leftUnit}</span>
            </div>
            <div class="seat-player">${this.escapeHtml(leftName)}</div>
            <div class="seat-meta"><i class="dot-green"></i> ${this.escapeHtml(leftMeta)}</div>
          </div>

          <div class="vs-circle">VS</div>

          <div class="seat-card ${rightReady ? 'p2-ready' : 'waiting'}">
            <div class="seat-top">
              <span class="seat-badge blue">${rightBadge}</span>
              <span class="seat-unit">${rightUnit}</span>
            </div>
            <div class="seat-player">${this.escapeHtml(rightName)}</div>
            <div class="seat-meta">
              <i class="${rightReady ? 'dot-green' : 'dot-amber'}"></i>
              ${this.escapeHtml(rightMeta)}
            </div>
          </div>
        </div>

        <div class="rules-grid ${!canEditRules ? 'readonly-rules' : ''}">
          <div class="rule-group">
            <span class="rule-label">${t('raceRulesDuration')}${!canEditRules ? t('raceRulesHostOnly') : ''}</span>
            <div class="rule-pills">
              <button type="button" class="rule-pill ${snap.durationSec === 30 ? 'on' : ''}" data-dur="30" ${!canEditRules ? 'disabled' : ''}>${t('raceDur30')}</button>
              <button type="button" class="rule-pill ${snap.durationSec === 60 ? 'on' : ''}" data-dur="60" ${!canEditRules ? 'disabled' : ''}>${t('raceDur60')}</button>
              <button type="button" class="rule-pill ${snap.durationSec === 90 ? 'on' : ''}" data-dur="90" ${!canEditRules ? 'disabled' : ''}>${t('raceDur90')}</button>
              <button type="button" class="rule-pill ${snap.durationSec === 120 ? 'on' : ''}" data-dur="120" ${!canEditRules ? 'disabled' : ''}>${t('raceDur120')}</button>
            </div>
          </div>
          <div class="rule-group">
            <span class="rule-label">${t('raceRulesAimLabel')}</span>
            <div class="rule-pills">
              <span class="rule-pill on">${t('raceRulesAimValue')}</span>
            </div>
          </div>
        </div>

        <div class="pvp-footer">
          ${footerHtml}
        </div>
      </div>
    `;

    this.bindLobbyEvents(snap);
  }

  private bindLobbyEvents(snap: RaceSnapshot): void {
    this.lobbyEl
      .querySelector('#btn-close-race-lobby')
      ?.addEventListener('click', () => {
        this.audio.playUiClick();
        this.controller.closeLobby();
      });

    this.lobbyEl.querySelectorAll('.pvp-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playUiClick();
        const nextTab = (btn as HTMLElement).dataset.tab as LobbyTab | undefined;
        if (!nextTab || nextTab === this.activeTab) return;
        this.activeTab = nextTab;
        this.lastLobbyStructKey = '';
        if (nextTab === 'create') {
          if (!snap.online.roomCode || snap.online.mySlot !== 'p1') {
            void this.controller.createOnlineRoom();
          } else {
            this.renderLobby(this.controller.getSnapshot());
          }
        } else if (nextTab === 'join') {
          if (snap.online.roomCode && snap.online.mySlot === 'p1') {
            this.controller.leaveOnlineRoom();
          } else {
            this.renderLobby(this.controller.getSnapshot());
          }
        } else {
          if (snap.online.roomCode) {
            this.controller.leaveOnlineRoom();
          } else {
            this.renderLobby(this.controller.getSnapshot());
          }
        }
      });
    });

    this.lobbyEl
      .querySelector('#btn-switch-to-ai')
      ?.addEventListener('click', () => {
        this.audio.playUiClick();
        this.activeTab = 'ai';
        this.lastLobbyStructKey = '';
        if (snap.online.roomCode) {
          this.controller.leaveOnlineRoom();
        } else {
          this.renderLobby(this.controller.getSnapshot());
        }
      });

    const nameInput = this.lobbyEl.querySelector(
      '#input-racer-name'
    ) as HTMLInputElement | null;
    nameInput?.addEventListener('change', () => {
      this.controller.setMyName(nameInput.value);
    });

    this.lobbyEl
      .querySelector('#btn-copy-invite-link')
      ?.addEventListener('click', async () => {
        this.audio.playUiClick();
        const code = this.controller.getSnapshot().online.roomCode;
        if (!code) return;
        const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${code}`;
        try {
          await navigator.clipboard.writeText(inviteUrl);
        } catch {
          // fallback ignored in headless
        }
        this.copySuccessToast = true;
        this.lastLobbyStructKey = '';
        this.renderLobby(this.controller.getSnapshot());
        window.setTimeout(() => {
          this.copySuccessToast = false;
          this.lastLobbyStructKey = '';
          if (this.controller.getSnapshot().status === 'LOBBY') {
            this.renderLobby(this.controller.getSnapshot());
          }
        }, 2000);
      });

    this.lobbyEl
      .querySelector('#btn-regen-code')
      ?.addEventListener('click', () => {
        this.audio.playUiClick();
        this.controller.regenerateOnlineRoomCode();
      });

    const joinInput = this.lobbyEl.querySelector(
      '#input-join-code'
    ) as HTMLInputElement | null;
    joinInput?.addEventListener('input', () => {
      const cleaned = joinInput.value
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 4);
      joinInput.value = cleaned;
      this.draftJoinCode = cleaned;
      if (cleaned.length === 4) {
        if (nameInput && nameInput.value.trim()) {
          this.controller.setMyName(nameInput.value);
        }
        void this.controller.joinOnlineRoom(cleaned);
      }
    });

    this.lobbyEl
      .querySelector('#btn-submit-join')
      ?.addEventListener('click', () => {
        this.audio.playUiClick();
        if (nameInput && nameInput.value.trim()) {
          this.controller.setMyName(nameInput.value);
        }
        void this.controller.joinOnlineRoom(this.draftJoinCode);
      });

    this.lobbyEl
      .querySelector('#btn-leave-room')
      ?.addEventListener('click', () => {
        this.audio.playUiClick();
        this.draftJoinCode = '';
        this.controller.leaveOnlineRoom();
      });

    this.lobbyEl.querySelectorAll('[data-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playUiClick();
        const d = (btn as HTMLElement).dataset.diff as AiDifficulty;
        this.controller.setAiDifficulty(d);
      });
    });

    this.lobbyEl.querySelectorAll('[data-dur]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if ((btn as HTMLButtonElement).disabled) return;
        this.audio.playUiClick();
        const sec = Number((btn as HTMLElement).dataset.dur) as RaceDurationSec;
        this.controller.setDurationSec(sec);
      });
    });

    this.lobbyEl.querySelectorAll('[data-laser]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if ((btn as HTMLButtonElement).disabled) return;
        this.audio.playUiClick();
        const on = (btn as HTMLElement).dataset.laser === 'on';
        this.controller.setLaserGuide(on);
      });
    });

    this.lobbyEl
      .querySelector('#btn-start-ai-race')
      ?.addEventListener('click', () => {
        if (nameInput && nameInput.value.trim()) {
          this.controller.setMyName(nameInput.value);
        }
        this.audio.unlock();
        this.controller.startAiRace();
      });

    this.lobbyEl
      .querySelector('#btn-start-online-race')
      ?.addEventListener('click', () => {
        if (nameInput && nameInput.value.trim()) {
          this.controller.setMyName(nameInput.value);
        }
        this.audio.unlock();
        this.controller.startOnlineMatch();
      });
  }

  private updateLiveHud(snap: RaceSnapshot): void {
    const isUrgent = snap.status === 'RACING' && snap.remainingSec <= 15;
    const isOvertime = snap.status === 'OVERTIME';
    const clockTag = isOvertime
      ? t('raceHudTagOvertime')
      : isUrgent
        ? t('raceHudTagUrgent')
        : t('raceHudTagNormal');
    const clockStr = isOvertime
      ? `${snap.overtimeRemainingSec.toFixed(1)}s`
      : formatClock(snap.remainingSec);

    const setText = (id: string, text: string) => {
      const el = this.hudEl.querySelector(`#${id}`);
      if (el && el.textContent !== text) el.textContent = text;
    };

    setText('race-me-name', `${snap.me.name}${t('raceHudMeSuffix')}`);
    setText('race-me-count', String(snap.me.count));
    setText('race-me-pts', t('raceHudPts', { pts: snap.me.rarityScore }));

    setText('race-rival-name', snap.rival.name);
    setText('race-rival-count', String(snap.rival.count));
    setText('race-rival-pts', t('raceHudPts', { pts: snap.rival.rarityScore }));

    setText('race-clock-tag', clockTag);
    setText('race-clock-digits', clockStr);

    const modeBadge =
      snap.mode === 'online' && snap.online.roomCode
        ? t('raceHudModeRoom', {
            code: snap.online.roomCode,
            ping: snap.online.pingMs > 0 ? ` · ${snap.online.pingMs}ms` : '',
          })
        : t('raceHudModeSeed');
    setText('race-clock-mode', modeBadge);

    const clockBox = this.hudEl.querySelector('#race-clock-box');
    clockBox?.classList.toggle('urgent', isUrgent || isOvertime);

    const renderMinis = (items: CaughtRaceItem[]) =>
      items
        .slice(-5)
        .map((item) => {
          const src = this.portraits.get(item.id) ?? '';
          return src
            ? `<img class="mini-ava" src="${src}" alt="${getItemDisplayName(item)}" />`
            : '';
        })
        .join('') || `<span class="wing-empty-hint">${t('raceHudEmptyCatch')}</span>`;

    const meMinisEl = this.hudEl.querySelector(
      '#race-me-minis'
    ) as HTMLElement | null;
    const meMinisHtml = renderMinis(snap.me.caughtItems);
    if (meMinisEl && meMinisEl.dataset.count !== String(snap.me.count)) {
      meMinisEl.innerHTML = meMinisHtml;
      meMinisEl.dataset.count = String(snap.me.count);
    }

    const rivalMinisEl = this.hudEl.querySelector(
      '#race-rival-minis'
    ) as HTMLElement | null;
    const rivalMinisHtml = renderMinis(snap.rival.caughtItems);
    if (rivalMinisEl && rivalMinisEl.dataset.count !== String(snap.rival.count)) {
      rivalMinisEl.innerHTML = rivalMinisHtml;
      rivalMinisEl.dataset.count = String(snap.rival.count);
    }

    const cdBox = this.hudEl.querySelector(
      '#race-countdown-box'
    ) as HTMLElement | null;
    if (cdBox) {
      cdBox.hidden = snap.status !== 'COUNTDOWN';
      if (snap.status === 'COUNTDOWN') {
        setText('race-countdown-num', snap.countdownLabel);
      }
    }

    const pillEl = this.hudEl.querySelector(
      '#race-fast-catch-pill'
    ) as HTMLElement | null;
    if (snap.latestEventBanner && snap.latestEventBanner.id !== this.lastBannerId) {
      this.lastBannerId = snap.latestEventBanner.id;
      if (pillEl) {
        const imgEl = pillEl.querySelector(
          '#race-fast-catch-img'
        ) as HTMLImageElement | null;
        if (imgEl) {
          imgEl.src =
            this.portraits.get(snap.latestEventBanner.plushId) ?? '';
        }
        setText('race-fast-catch-title', snap.latestEventBanner.title);
        setText('race-fast-catch-sub', snap.latestEventBanner.subtitle);
        pillEl.hidden = false;
      }
      if (this.fastPillTimer !== null) window.clearTimeout(this.fastPillTimer);
      this.fastPillTimer = window.setTimeout(() => {
        if (pillEl) pillEl.hidden = true;
      }, 3200);
    } else if (!snap.latestEventBanner && pillEl) {
      pillEl.hidden = true;
    }

    setText('rival-cam-score-chip', t('raceHudRivalCount', { count: snap.rival.count }));
    setText('rival-cam-title', snap.rival.name);
    setText('rival-cam-status', snap.rival.statusLine);
  }

  private renderResultModal(snap: RaceSnapshot): void {
    const isWin = snap.winner === 'me';
    const isLose = snap.winner === 'rival';
    const isDraw = snap.winner === 'draw';
    const winnerSubject = isWin
      ? t('raceWinnerYou')
      : this.escapeHtml(snap.rival.name);

    const headline = isWin
      ? t('raceHeadlineWin', { me: snap.me.count, rival: snap.rival.count })
      : isDraw
        ? t('raceHeadlineDraw', { me: snap.me.count, rival: snap.rival.count })
        : t('raceHeadlineLose', { me: snap.me.count, rival: snap.rival.count });

    let reasonSub = isWin
      ? t('raceReasonWin')
      : t('raceReasonLose', { rival: this.escapeHtml(snap.rival.name) });
    if (snap.winReason === 'rarity-tiebreak') {
      reasonSub = t('raceReasonRarity', {
        count: snap.me.count,
        winner: winnerSubject,
        mePts: snap.me.rarityScore,
        rivalPts: snap.rival.rarityScore,
      });
    } else if (snap.winReason === 'speed-tiebreak') {
      reasonSub = t('raceReasonSpeed', {
        count: snap.me.count,
        pts: snap.me.rarityScore,
        winner: winnerSubject,
      });
    } else if (snap.winReason === 'draw') {
      reasonSub = t('raceReasonDraw');
    }

    const bannerIconSvg = isWin
      ? `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#1c2434" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>`
      : isLose
        ? `<svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="#e2ecff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 1.5"/><path d="M9 2h6"/></svg>`
        : `<svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="#102436" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;

    const meHitRate =
      snap.me.attempts > 0
        ? Math.round((snap.me.count / snap.me.attempts) * 100)
        : 0;
    const rivalHitRate =
      snap.rival.attempts > 0
        ? Math.round((snap.rival.count / snap.rival.attempts) * 100)
        : 0;

    const isOnline = snap.mode === 'online' && Boolean(snap.online.roomCode);
    const roomBadge = isOnline
      ? t('raceRoomBadgeOnline', {
          sec: snap.durationSec,
          code: snap.online.roomCode ?? '',
        })
      : t('raceRoomBadgeAi', {
          sec: snap.durationSec,
          seed: snap.matchSeed,
        });

    const rivalRematchNote = isOnline
      ? snap.online.rivalRematchReady
        ? t('raceRematchRivalAsked', { rival: this.escapeHtml(snap.rival.name) })
        : snap.online.myRematchReady
          ? t('raceRematchWaiting', { rival: this.escapeHtml(snap.rival.name) })
          : t('raceRematchIdleOnline')
      : t('raceRematchIdleAi', { rival: this.escapeHtml(snap.rival.name) });

    const rivalRematchBubbleClass = isOnline
      ? snap.online.rivalRematchReady
        ? 'rematch-bubble'
        : 'rematch-bubble muted'
      : 'rematch-bubble';

    const rematchBtnLabel = isOnline
      ? snap.online.myRematchReady
        ? t('raceRematchBtnWaiting')
        : snap.online.rivalRematchReady
          ? t('raceRematchBtnAccept')
          : t('raceRematchBtnDefault')
      : t('raceRematchBtnDefault');

    this.resultEl.innerHTML = `
      <div class="pvp-modal result-modal" role="dialog" aria-label="${t('raceResultAria')}">
        <div class="victory-banner ${isWin ? 'win' : isDraw ? 'draw' : 'lose'}">
          <div class="victory-left">
            <div class="trophy-orb ${isWin ? 'win' : isDraw ? 'draw' : 'lose'}">
              ${bannerIconSvg}
            </div>
            <div>
              <h2>${headline}</h2>
              <p>${reasonSub}</p>
            </div>
          </div>
          <div class="match-room-tag">${roomBadge}</div>
        </div>

        <div class="result-columns">
          <div class="result-card ${isWin ? 'winner' : ''}">
            <div class="res-head">
              <div class="res-player">
                <strong>${this.escapeHtml(snap.me.name)}${t('raceCardYouTag')} ${isWin ? `<span class="winner-crown-tag">${t('raceWinnerTag')}</span>` : ''}</strong>
                <span>${t('raceStatsLine', { attempts: snap.me.attempts, count: snap.me.count, rate: meHitRate })}</span>
              </div>
              <div class="res-big-score">
                <strong class="${isWin ? 'winner-score-gold' : 'neutral-score-color'}">${t('raceScoreCount', { count: snap.me.count })}</strong>
                <span>${t('raceScoreRarity', { pts: snap.me.rarityScore })}</span>
              </div>
            </div>
            <div class="caught-strip">
              ${this.renderCaughtStrip(snap.me.caughtItems)}
            </div>
            <div class="rematch-bubble gold">
              ${t('raceSavedCollection', { count: snap.me.count })}
            </div>
          </div>

          <div class="result-card ${isLose ? 'winner' : ''}">
            <div class="res-head">
              <div class="res-player">
                <strong>${this.escapeHtml(snap.rival.name)}${t('raceCardRivalTag')} ${isLose ? `<span class="winner-crown-tag">${t('raceWinnerTag')}</span>` : ''}</strong>
                <span>${t('raceStatsLine', { attempts: snap.rival.attempts, count: snap.rival.count, rate: rivalHitRate })}</span>
              </div>
              <div class="res-big-score">
                <strong class="${isLose ? 'winner-score-gold' : 'rival-score-color'}">${t('raceScoreCount', { count: snap.rival.count })}</strong>
                <span>${t('raceScoreRarity', { pts: snap.rival.rarityScore })}</span>
              </div>
            </div>
            <div class="caught-strip">
              ${this.renderCaughtStrip(snap.rival.caughtItems)}
            </div>
            <div class="${rivalRematchBubbleClass}">
              ${rivalRematchNote}
            </div>
          </div>
        </div>

        <div class="pvp-footer">
          <button type="button" class="${snap.online.myRematchReady ? 'btn-primary-wait' : 'btn-primary-go'}" id="btn-race-rematch" ${snap.online.myRematchReady ? 'disabled' : ''}>
            ${rematchBtnLabel}
          </button>
          <button type="button" class="btn-sub-ghost" id="btn-race-back-lobby" style="padding: 13px 16px;">
            ${t('raceBackLobbyBtn')}
          </button>
          <button type="button" class="btn-sub-ghost" id="btn-race-exit-single" style="padding: 13px 16px;">
            ${t('raceExitSingleBtn')}
          </button>
        </div>
      </div>
    `;

    this.resultEl
      .querySelector('#btn-race-rematch')
      ?.addEventListener('click', () => {
        this.audio.unlock();
        this.controller.triggerRematch();
      });
    this.resultEl
      .querySelector('#btn-race-back-lobby')
      ?.addEventListener('click', () => {
        this.audio.playUiClick();
        if (snap.mode === 'online' && snap.online.roomCode) {
          this.controller.leaveOnlineRoom();
        } else {
          this.controller.exitToSinglePlayer();
        }
        this.controller.openLobby();
      });
    this.resultEl
      .querySelector('#btn-race-exit-single')
      ?.addEventListener('click', () => {
        this.audio.playUiClick();
        this.controller.exitToSinglePlayer();
      });
  }

  private renderCaughtStrip(items: CaughtRaceItem[]): string {
    const shown = items.slice(0, 4);
    const cells: string[] = shown.map((item) => {
      const src = this.portraits.get(item.id) ?? '';
      const displayName = getItemDisplayName(item);
      const tag = item.isBuzzerBeater
        ? t('raceTagBuzzer', { pts: item.points })
        : item.rarity === 'legendary'
          ? t('raceTagLegendary', { pts: item.points })
          : item.rarity === 'rare'
            ? t('raceTagRare', { pts: item.points })
            : `+${item.points}`;
      return `
        <div class="caught-item ${item.rarity}">
          ${src ? `<img src="${src}" alt="${displayName}" />` : ''}
          <b>${displayName}</b>
          <em>${tag}</em>
        </div>
      `;
    });

    while (cells.length < 4) {
      cells.push(`<div class="caught-item empty-slot">${t('raceEmptySlot')}</div>`);
    }
    return cells.join('');
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
