import type { ArcadeAudioEngine } from '../audio/ArcadeAudioEngine';
import type { AiDifficulty } from '../race/ArcadeAiRival';
import {
  RaceController,
  type CaughtRaceItem,
  type RaceDurationSec,
  type RaceSnapshot,
} from '../race/RaceController';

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
    this.hudEl.innerHTML = `
      <div class="race-hud-top">
        <div class="score-wing me">
          <div class="wing-info">
            <div class="wing-name"><i class="dot-green"></i> <span id="race-me-name"></span></div>
            <div class="wing-minis" id="race-me-minis"></div>
          </div>
          <div class="wing-count">
            <div class="count-num"><span id="race-me-count">0</span><small>只</small></div>
            <div class="count-pts" id="race-me-pts">0 稀有分</div>
          </div>
        </div>

        <div class="race-clock" id="race-clock-box">
          <span class="clock-tag" id="race-clock-tag">分柜竞速</span>
          <span class="clock-digits" id="race-clock-digits">01:30</span>
          <span class="clock-ping" id="race-clock-mode">同种子公平局</span>
        </div>

        <div class="score-wing rival">
          <div class="wing-info">
            <div class="wing-name">
              <span id="race-rival-name"></span>
              <button type="button" class="race-quit-chip" id="btn-quit-race" title="退出本局返回单人模式">退出</button>
            </div>
            <div class="wing-minis" id="race-rival-minis"></div>
          </div>
          <div class="wing-count">
            <div class="count-num rival-num"><span id="race-rival-count">0</span><small>只</small></div>
            <div class="count-pts" id="race-rival-pts">0 稀有分</div>
          </div>
        </div>
      </div>

      <div class="race-countdown-center" id="race-countdown-box" hidden>
        <div class="countdown-num" id="race-countdown-num">3</div>
        <div class="countdown-sub">同随机种子已就位 · 准备抢抓！</div>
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
            <span class="rival-cam-badge">LIVE 隔壁 02号柜</span>
            <span class="rival-cam-title-inline" id="rival-cam-title"></span>
            <span class="rival-cam-score-chip" id="rival-cam-score-chip">0 只</span>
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
        pingEl.textContent = `双人已配对${pingStr}`;
      } else {
        pingEl.textContent = `房间已就绪${pingStr}`;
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
              <span>本局 4 位房间码（好友输入号码或点开邀请链接秒进）</span>
              <span class="status-pill-ok" id="lobby-ping-badge">${
                bothPaired ? `双人已配对${pingSuffix}` : `房间已就绪${pingSuffix}`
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
                <label for="input-racer-name">我的昵称</label>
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
              ${this.copySuccessToast ? '已复制对战链接！' : '复制对战邀请链接'}
            </button>
            <button type="button" class="btn-sub-ghost" id="btn-regen-code" ${bothPaired ? 'disabled' : ''}>
              重新生成号码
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
              <span>${joinedAsGuest ? '已成功连入好友房间 · 等待房主发车开赛' : '输入好友的 4 位房间码（支持粘贴或邀请链接直连）'}</span>
              <span class="${joinedAsGuest ? 'status-pill-ok' : 'status-pill-warn'}" id="lobby-ping-badge">
                ${joinedAsGuest ? `已配对成功${pingSuffix}` : '输入满 4 位自动入房'}
              </span>
            </div>
            <div class="racer-name-row">
              <input
                type="text"
                id="input-join-code"
                class="join-code-input ${joinedAsGuest ? 'locked' : ''}"
                maxlength="4"
                placeholder="PK79"
                value="${this.escapeHtml(shownCode)}"
                ${joinedAsGuest ? 'readonly' : ''}
              />
              <div class="nickname-inline-box">
                <label for="input-racer-name">我的昵称</label>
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
                ? `<button type="button" class="btn-sub-ghost" id="btn-leave-room">退出当前房间</button>`
                : `<button type="button" class="btn-copy-link" id="btn-submit-join">加入房间</button>`
            }
          </div>
        </div>
      `;
    } else {
      heroSectionHtml = `
        <div class="room-code-card">
          <div class="room-code-left">
            <div class="room-code-label">
              <span>训练家昵称与 AI 难度（右侧副柜与实况窗同步真实物理）</span>
              <span class="status-pill-ok">独立 Rapier3D 物理已就绪</span>
            </div>
            <div class="racer-name-row">
              <input
                type="text"
                id="input-racer-name"
                class="racer-name-input"
                maxlength="12"
                value="${this.escapeHtml(snap.me.name)}"
                placeholder="输入你的昵称"
              />
              <div class="ai-diff-pills">
                <button type="button" class="rule-pill ${snap.aiDifficulty === 'normal' ? 'on' : ''}" data-diff="normal">
                  对手：劲敌小茂（标准）
                </button>
                <button type="button" class="rule-pill ${snap.aiDifficulty === 'pro' ? 'on' : ''}" data-diff="pro">
                  对手：冠军竹兰（高手）
                </button>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    // Compute seat display for Left (P1) and Right (P2)
    let leftBadge = 'P1 房主 · 我方';
    let leftUnit = 'UNIT 01 居中操控';
    let leftName = snap.me.name;
    let leftMeta = '本机 0ms 物理 · 裸眼 3D 视窗就绪';

    let rightReady = false;
    let rightBadge = 'P2 挑战者';
    let rightUnit = 'UNIT 02 右侧实况';
    let rightName = '等待好友加入...';
    let rightMeta = '发房间码或邀请链接给好友，点开秒进无需注册';

    if (isAi) {
      rightReady = true;
      rightBadge = 'P2 街机 AI';
      rightName =
        snap.aiDifficulty === 'pro' ? '冠军竹兰 · AI' : '劲敌小茂 · AI';
      rightMeta = '蓝白超级球天车已就绪 · 同随机种子公平开局';
    } else if (snap.online.mySlot === 'p2') {
      leftBadge = 'P1 房主 · 对手';
      leftUnit = 'UNIT 02 右侧实况';
      leftName = snap.online.p1Name ?? '房主';
      leftMeta = `已就绪 · ${snap.durationSec}秒 · ${snap.laserGuide ? '准星开启' : '无准星硬核'}`;

      rightReady = true;
      rightBadge = 'P2 挑战者 · 我方';
      rightUnit = 'UNIT 01 居中操控';
      rightName = snap.me.name;
      rightMeta = `已连入房间 ${snap.online.roomCode ?? ''}${pingSuffix}`;
    } else if (bothPaired) {
      rightReady = true;
      rightBadge = 'P2 挑战者 · 对手';
      rightName = snap.online.p2Name ?? '挑战者';
      rightMeta = `好友已连入就绪${pingSuffix} · 可立即发车！`;
    }

    // Footer CTA
    let footerHtml = '';
    if (isAi) {
      footerHtml = `
        <button type="button" class="btn-primary-go" id="btn-start-ai-race">
          立即开启 ${snap.durationSec} 秒单人 vs AI 竞速对决！
        </button>
      `;
    } else if (snap.online.mySlot === 'p2' && snap.online.roomCode) {
      footerHtml = `
        <div class="btn-primary-wait ready-pulse">
          双方已就绪 (2 / 2)！等待房主【${this.escapeHtml(snap.online.p1Name ?? 'P1')}】点击发车...
        </div>
      `;
    } else if (bothPaired && snap.online.mySlot === 'p1') {
      footerHtml = `
        <button type="button" class="btn-primary-go" id="btn-start-online-race">
          双方已就绪！立即开启 ${snap.durationSec} 秒双人联机竞速 (2 / 2)
        </button>
      `;
    } else if (isJoin) {
      footerHtml = `
        <div class="btn-primary-wait">
          输入上方 4 位房间码连入好友房间后即可开赛
        </div>
        <button type="button" class="btn-sub-ghost" id="btn-switch-to-ai" style="padding: 13px 16px;">
          先和 AI 练手
        </button>
      `;
    } else {
      footerHtml = `
        <div class="btn-primary-wait">
          等待好友加入房间后即可发车 (1 / 2)
        </div>
        <button type="button" class="btn-sub-ghost" id="btn-switch-to-ai" style="padding: 13px 16px;">
          先和 AI 热身
        </button>
      `;
    }

    this.lobbyEl.innerHTML = `
      <div class="pvp-modal" role="dialog" aria-label="双人分柜限时竞速大厅">
        <div class="pvp-header">
          <div class="pvp-title-wrap">
            <div class="pokeball-dot"></div>
            <div class="pvp-title-text">
              <h2>双人分柜限时竞速 · 对战大厅</h2>
              <p>一人一柜 0 延迟独立抓取 · 规定时间内抓获宝可梦多者获胜</p>
            </div>
          </div>
          <button class="panel-close" id="btn-close-race-lobby" aria-label="关闭">✕</button>
        </div>

        <div class="pvp-tabs">
          <button type="button" class="pvp-tab ${isCreate ? 'active' : ''}" data-tab="create">
            创建房间（我是房主）
          </button>
          <button type="button" class="pvp-tab ${isJoin ? 'active' : ''}" data-tab="join">
            输入房间码加入
          </button>
          <button type="button" class="pvp-tab ${isAi ? 'active' : ''}" data-tab="ai">
            单人 vs 街机 AI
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
            <span class="rule-label">比赛限时（压哨下爪有效）${!canEditRules ? ' · 房主设定' : ''}</span>
            <div class="rule-pills">
              <button type="button" class="rule-pill ${snap.durationSec === 30 ? 'on' : ''}" data-dur="30" ${!canEditRules ? 'disabled' : ''}>30秒 极速</button>
              <button type="button" class="rule-pill ${snap.durationSec === 60 ? 'on' : ''}" data-dur="60" ${!canEditRules ? 'disabled' : ''}>60秒 闪电</button>
              <button type="button" class="rule-pill ${snap.durationSec === 90 ? 'on' : ''}" data-dur="90" ${!canEditRules ? 'disabled' : ''}>90秒 标准</button>
              <button type="button" class="rule-pill ${snap.durationSec === 120 ? 'on' : ''}" data-dur="120" ${!canEditRules ? 'disabled' : ''}>120秒 耐力</button>
            </div>
          </div>
          <div class="rule-group">
            <span class="rule-label">瞄准辅助模式${!canEditRules ? ' · 房主设定' : ''}</span>
            <div class="rule-pills">
              <button type="button" class="rule-pill ${snap.laserGuide ? 'on' : ''}" data-laser="on" ${!canEditRules ? 'disabled' : ''}>标准激光准星</button>
              <button type="button" class="rule-pill ${!snap.laserGuide ? 'on' : ''}" data-laser="off" ${!canEditRules ? 'disabled' : ''}>无准星纯裸眼硬核</button>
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
      ? '压哨判定中'
      : isUrgent
        ? '最后冲刺'
        : '分柜竞速';
    const clockStr = isOvertime
      ? `${snap.overtimeRemainingSec.toFixed(1)}s`
      : formatClock(snap.remainingSec);

    const setText = (id: string, text: string) => {
      const el = this.hudEl.querySelector(`#${id}`);
      if (el && el.textContent !== text) el.textContent = text;
    };

    setText('race-me-name', `${snap.me.name} (我)`);
    setText('race-me-count', String(snap.me.count));
    setText('race-me-pts', `${snap.me.rarityScore} 稀有分`);

    setText('race-rival-name', snap.rival.name);
    setText('race-rival-count', String(snap.rival.count));
    setText('race-rival-pts', `${snap.rival.rarityScore} 稀有分`);

    setText('race-clock-tag', clockTag);
    setText('race-clock-digits', clockStr);

    const modeBadge =
      snap.mode === 'online' && snap.online.roomCode
        ? `房间 ${snap.online.roomCode}${snap.online.pingMs > 0 ? ` · ${snap.online.pingMs}ms` : ''}`
        : snap.laserGuide
          ? '同种子公平局'
          : '无准星硬核局';
    setText('race-clock-mode', modeBadge);

    const clockBox = this.hudEl.querySelector('#race-clock-box');
    clockBox?.classList.toggle('urgent', isUrgent || isOvertime);

    const renderMinis = (items: CaughtRaceItem[]) =>
      items
        .slice(-5)
        .map((item) => {
          const src = this.portraits.get(item.id) ?? '';
          return src
            ? `<img class="mini-ava" src="${src}" alt="${item.nameCn}" />`
            : '';
        })
        .join('') || '<span class="wing-empty-hint">待首抓</span>';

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
            this.portraits.get(snap.latestEventBanner.pokemonId) ?? '';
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

    setText('rival-cam-score-chip', `${snap.rival.count} 只`);
    setText('rival-cam-title', snap.rival.name);
    setText('rival-cam-status', snap.rival.statusLine);
  }

  private renderResultModal(snap: RaceSnapshot): void {
    const isWin = snap.winner === 'me';
    const isLose = snap.winner === 'rival';
    const isDraw = snap.winner === 'draw';
    const winnerSubject = isWin ? '你' : this.escapeHtml(snap.rival.name);

    const headline = isWin
      ? `竞速胜利！${snap.me.count} 比 ${snap.rival.count} 赢得对决`
      : isDraw
        ? `势均力敌！${snap.me.count} 比 ${snap.rival.count} 战成平手`
        : `惜败对手！${snap.me.count} 比 ${snap.rival.count} 差一点翻盘`;

    let reasonSub = isWin
      ? '规定时间内你的抓获宝可梦数量领先获胜！'
      : `${this.escapeHtml(snap.rival.name)}在规定时间内抓获数量领先获胜，再来一局反超！`;
    if (snap.winReason === 'rarity-tiebreak') {
      reasonSub = `双方同抓 ${snap.me.count} 只，${winnerSubject}凭更高稀有度总分（${snap.me.rarityScore} vs ${snap.rival.rarityScore}）胜出！`;
    } else if (snap.winReason === 'speed-tiebreak') {
      reasonSub = `双方同抓 ${snap.me.count} 只（${snap.me.rarityScore} 分），${winnerSubject}凭更早达成时间绝杀胜出！`;
    } else if (snap.winReason === 'draw') {
      reasonSub = '双方战绩难分高下，再来一局决出真新镇抓娃王！';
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
      ? `${snap.durationSec}秒联机 · 房间 ${snap.online.roomCode}`
      : `${snap.durationSec}秒竞速 · 种子 #${snap.matchSeed}`;

    const rivalRematchNote = isOnline
      ? snap.online.rivalRematchReady
        ? `${this.escapeHtml(snap.rival.name)} 已发起再战邀请！（已准备 1 / 2）`
        : snap.online.myRematchReady
          ? `已发出再战邀请 · 等待 ${this.escapeHtml(snap.rival.name)} 确认...`
          : '点击下方「再来一局」或按 Space 发起同房再战'
      : `${this.escapeHtml(snap.rival.name)} 已准备就绪，随时可再战一局！`;

    const rivalRematchBubbleClass = isOnline
      ? snap.online.rivalRematchReady
        ? 'rematch-bubble'
        : 'rematch-bubble muted'
      : 'rematch-bubble';

    const rematchBtnLabel = isOnline
      ? snap.online.myRematchReady
        ? '已发出再战邀请 (1 / 2) · 等待对手...'
        : snap.online.rivalRematchReady
          ? '接受挑战 · 立即再战 (Space)'
          : '再来一局 (Space)'
      : '再来一局 (Space)';

    this.resultEl.innerHTML = `
      <div class="pvp-modal result-modal" role="dialog" aria-label="竞速赛果结算">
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
                <strong>${this.escapeHtml(snap.me.name)}（我） ${isWin ? '<span class="winner-crown-tag">胜方</span>' : ''}</strong>
                <span>下爪 ${snap.me.attempts} 次抓中 ${snap.me.count} 只 · 命中率 ${meHitRate}%</span>
              </div>
              <div class="res-big-score">
                <strong class="${isWin ? 'winner-score-gold' : 'neutral-score-color'}">${snap.me.count} 只</strong>
                <span>${snap.me.rarityScore} 稀有度分</span>
              </div>
            </div>
            <div class="caught-strip">
              ${this.renderCaughtStrip(snap.me.caughtItems)}
            </div>
            <div class="rematch-bubble gold">
              本局抓获的 ${snap.me.count} 只宝可梦已全部收录至本地图鉴
            </div>
          </div>

          <div class="result-card ${isLose ? 'winner' : ''}">
            <div class="res-head">
              <div class="res-player">
                <strong>${this.escapeHtml(snap.rival.name)}（隔壁副柜） ${isLose ? '<span class="winner-crown-tag">胜方</span>' : ''}</strong>
                <span>下爪 ${snap.rival.attempts} 次抓中 ${snap.rival.count} 只 · 命中率 ${rivalHitRate}%</span>
              </div>
              <div class="res-big-score">
                <strong class="${isLose ? 'winner-score-gold' : 'rival-score-color'}">${snap.rival.count} 只</strong>
                <span>${snap.rival.rarityScore} 稀有度分</span>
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
            返回大厅
          </button>
          <button type="button" class="btn-sub-ghost" id="btn-race-exit-single" style="padding: 13px 16px;">
            退出至单人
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
      const tag = item.isBuzzerBeater
        ? `+${item.points} 压哨`
        : item.rarity === 'legendary'
          ? `+${item.points} 传说`
          : item.rarity === 'rare'
            ? `+${item.points} 稀有`
            : `+${item.points}`;
      return `
        <div class="caught-item ${item.rarity}">
          ${src ? `<img src="${src}" alt="${item.nameCn}" />` : ''}
          <b>${item.nameCn}</b>
          <em>${tag}</em>
        </div>
      `;
    });

    while (cells.length < 4) {
      cells.push(`<div class="caught-item empty-slot">空槽位</div>`);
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
