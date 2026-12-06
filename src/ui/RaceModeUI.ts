import type { ArcadeAudioEngine } from '../audio/ArcadeAudioEngine';
import type { AiDifficulty } from '../race/ArcadeAiRival';
import {
  RaceController,
  type CaughtRaceItem,
  type RaceDurationSec,
  type RaceSnapshot,
} from '../race/RaceController';

type LobbyTab = 'ai' | 'create' | 'join';

function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

/**
 * Renders the 1v1 Arcade Race Lobby, Live In-Game Scoreboard + Rival Bay Callout,
 * 3-2-1 Countdown, and Post-Match 3D Lineup Victory Podium.
 */
export class RaceModeUI {
  private readonly controller: RaceController;
  private readonly audio: ArcadeAudioEngine;
  private readonly portraits: Map<string, string>;

  private readonly lobbyEl: HTMLElement;
  private readonly hudEl: HTMLElement;
  private readonly resultEl: HTMLElement;

  private activeTab: LobbyTab = 'ai';
  private previewRoomCode = 'PK79';
  private lastRenderedStatus = '';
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

    this.controller.subscribe((snap) => this.sync(snap));
    this.sync(this.controller.getSnapshot());
  }

  public isBlockingModalOpen(): boolean {
    const s = this.controller.getSnapshot().status;
    return s === 'LOBBY' || s === 'FINISHED';
  }

  private sync(snap: RaceSnapshot): void {
    const prevStatus = this.lastRenderedStatus;
    this.lastRenderedStatus = snap.status;

    // 1) Lobby visibility
    if (snap.status === 'LOBBY') {
      this.lobbyEl.hidden = false;
      this.renderLobby(snap);
    } else {
      this.lobbyEl.hidden = true;
    }

    // 2) Active In-Race HUD visibility
    const showHud =
      snap.status === 'COUNTDOWN' ||
      snap.status === 'RACING' ||
      snap.status === 'OVERTIME';
    this.hudEl.hidden = !showHud;
    if (showHud) {
      this.renderLiveHud(snap);
    }

    // 3) Result Podium visibility
    if (snap.status === 'FINISHED') {
      this.resultEl.hidden = false;
      if (prevStatus !== 'FINISHED') {
        this.renderResultModal(snap);
      }
    } else {
      this.resultEl.hidden = true;
    }
  }

  private renderLobby(snap: RaceSnapshot): void {
    const isAi = this.activeTab === 'ai';
    const isCreate = this.activeTab === 'create';
    const isJoin = this.activeTab === 'join';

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
          <button type="button" class="pvp-tab ${isAi ? 'active' : ''}" data-tab="ai">
            单人 vs 街机 AI 竞速
          </button>
          <button type="button" class="pvp-tab ${isCreate ? 'active' : ''}" data-tab="create">
            创建联机房间
          </button>
          <button type="button" class="pvp-tab ${isJoin ? 'active' : ''}" data-tab="join">
            输入房间码加入
          </button>
        </div>

        ${
          isAi
            ? `
          <div class="room-code-card">
            <div class="room-code-left">
              <div class="room-code-label">
                <span>训练家昵称（右侧副柜将实时映射对手抓娃娃实况）</span>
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
        `
            : `
          <div class="room-code-card">
            <div class="room-code-left">
              <div class="room-code-label">
                <span>${isCreate ? '本局 4 位房间码（Phase 5B 联机服接入后激活跨机直连）' : '输入好友 4 位房间码加入对战'}</span>
                <span class="status-pill-warn">Phase 5B 即将开放跨网匹配</span>
              </div>
              <div class="code-digits">
                ${this.previewRoomCode
                  .split('')
                  .map((ch) => `<div class="code-box">${ch}</div>`)
                  .join('')}
              </div>
            </div>
            <div class="room-code-actions">
              <button type="button" class="btn-sub-ghost" id="btn-switch-to-ai">
                先玩单人 vs 街机 AI 竞速
              </button>
            </div>
          </div>
        `
        }

        <div class="vs-seats">
          <div class="seat-card p1">
            <div class="seat-top">
              <span class="seat-badge red">P1 我方主柜</span>
              <span class="seat-unit">UNIT 01 居中操控</span>
            </div>
            <div class="seat-player">${this.escapeHtml(snap.me.name)}</div>
            <div class="seat-meta"><i class="dot-green"></i> 本机 0ms 物理 · 裸眼 3D 视窗就绪</div>
          </div>

          <div class="vs-circle">VS</div>

          <div class="seat-card ${isAi ? 'p2-ready' : 'waiting'}">
            <div class="seat-top">
              <span class="seat-badge blue">P2 隔壁副柜</span>
              <span class="seat-unit">UNIT 02 右侧实况</span>
            </div>
            <div class="seat-player">${isAi ? this.escapeHtml(snap.rival.name) : '等待好友加入...'}</div>
            <div class="seat-meta">
              <i class="${isAi ? 'dot-green' : 'dot-amber'}"></i>
              ${isAi ? '蓝白超级球天车已就绪 · 同随机种子开局' : '当前可切至「单人 vs 街机 AI」立即开赛'}
            </div>
          </div>
        </div>

        <div class="rules-grid">
          <div class="rule-group">
            <span class="rule-label">比赛限时（压哨下爪有效）</span>
            <div class="rule-pills">
              <button type="button" class="rule-pill ${snap.durationSec === 60 ? 'on' : ''}" data-dur="60">60秒 闪电</button>
              <button type="button" class="rule-pill ${snap.durationSec === 90 ? 'on' : ''}" data-dur="90">90秒 标准</button>
              <button type="button" class="rule-pill ${snap.durationSec === 120 ? 'on' : ''}" data-dur="120">120秒 耐力</button>
            </div>
          </div>
          <div class="rule-group">
            <span class="rule-label">瞄准辅助模式</span>
            <div class="rule-pills">
              <button type="button" class="rule-pill ${snap.laserGuide ? 'on' : ''}" data-laser="on">标准激光准星</button>
              <button type="button" class="rule-pill ${!snap.laserGuide ? 'on' : ''}" data-laser="off">无准星纯裸眼硬核</button>
            </div>
          </div>
        </div>

        <div class="pvp-footer">
          <button type="button" class="btn-primary-go" id="btn-start-ai-race">
            立即开启 ${snap.durationSec} 秒分柜竞速对决！
          </button>
        </div>
      </div>
    `;

    this.lobbyEl
      .querySelector('#btn-close-race-lobby')
      ?.addEventListener('click', () => {
        this.audio.playUiClick();
        this.controller.closeLobby();
      });

    this.lobbyEl.querySelectorAll('.pvp-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playUiClick();
        const t = (btn as HTMLElement).dataset.tab as LobbyTab | undefined;
        if (t) {
          this.activeTab = t;
          this.renderLobby(this.controller.getSnapshot());
        }
      });
    });

    this.lobbyEl
      .querySelector('#btn-switch-to-ai')
      ?.addEventListener('click', () => {
        this.audio.playUiClick();
        this.activeTab = 'ai';
        this.renderLobby(this.controller.getSnapshot());
      });

    const nameInput = this.lobbyEl.querySelector(
      '#input-racer-name'
    ) as HTMLInputElement | null;
    nameInput?.addEventListener('change', () => {
      this.controller.setMyName(nameInput.value);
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
        this.audio.playUiClick();
        const sec = Number((btn as HTMLElement).dataset.dur) as RaceDurationSec;
        this.controller.setDurationSec(sec);
      });
    });

    this.lobbyEl.querySelectorAll('[data-laser]').forEach((btn) => {
      btn.addEventListener('click', () => {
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
  }

  private renderLiveHud(snap: RaceSnapshot): void {
    const isUrgent = snap.status === 'RACING' && snap.remainingSec <= 15;
    const isOvertime = snap.status === 'OVERTIME';
    const clockTag = isOvertime
      ? '压哨判定中'
      : isUrgent
        ? '最后冲刺'
        : '分柜竞速';
    const clockStr = isOvertime
      ? `+${snap.overtimeRemainingSec.toFixed(1)}s`
      : formatClock(snap.remainingSec);

    const meMinis = snap.me.caughtItems
      .slice(-5)
      .map((item) => {
        const src = this.portraits.get(item.id) ?? '';
        return src
          ? `<img class="mini-ava" src="${src}" alt="${item.nameCn}" />`
          : '';
      })
      .join('');

    const rivalMinis = snap.rival.caughtItems
      .slice(-5)
      .map((item) => {
        const src = this.portraits.get(item.id) ?? '';
        return src
          ? `<img class="mini-ava" src="${src}" alt="${item.nameCn}" />`
          : '';
      })
      .join('');

    // Manage transient fast-catch pill timeout
    if (snap.latestEventBanner && snap.latestEventBanner.id !== this.lastBannerId) {
      this.lastBannerId = snap.latestEventBanner.id;
      if (this.fastPillTimer !== null) window.clearTimeout(this.fastPillTimer);
      this.fastPillTimer = window.setTimeout(() => {
        const pill = this.hudEl.querySelector('#race-fast-catch-pill') as HTMLElement | null;
        if (pill) pill.hidden = true;
      }, 3200);
    }

    const showBanner =
      snap.latestEventBanner &&
      performance.now() - snap.latestEventBanner.timestampMs < 3200;
    const bannerImg = snap.latestEventBanner
      ? this.portraits.get(snap.latestEventBanner.pokemonId) ?? ''
      : '';

    this.hudEl.innerHTML = `
      <div class="race-hud-top">
        <div class="score-wing me">
          <div class="wing-info">
            <div class="wing-name"><i class="dot-green"></i> ${this.escapeHtml(snap.me.name)} (我)</div>
            <div class="wing-minis">${meMinis || '<span class="wing-empty-hint">待首抓</span>'}</div>
          </div>
          <div class="wing-count">
            <div class="count-num">${snap.me.count}<small>只</small></div>
            <div class="count-pts">${snap.me.rarityScore} 稀有分</div>
          </div>
        </div>

        <div class="race-clock ${isUrgent || isOvertime ? 'urgent' : ''}">
          <span class="clock-tag">${clockTag}</span>
          <span class="clock-digits">${clockStr}</span>
          <span class="clock-ping">${snap.laserGuide ? '同种子公平局' : '无准星硬核局'}</span>
        </div>

        <div class="score-wing rival">
          <div class="wing-info">
            <div class="wing-name">
              ${this.escapeHtml(snap.rival.name)}
              <button type="button" class="race-quit-chip" id="btn-quit-race" title="退出本局返回单人模式">退出</button>
            </div>
            <div class="wing-minis">${rivalMinis || '<span class="wing-empty-hint">待首抓</span>'}</div>
          </div>
          <div class="wing-count">
            <div class="count-num rival-num">${snap.rival.count}<small>只</small></div>
            <div class="count-pts">${snap.rival.rarityScore} 稀有分</div>
          </div>
        </div>
      </div>

      ${
        snap.status === 'COUNTDOWN'
          ? `
        <div class="race-countdown-center">
          <div class="countdown-num">${snap.countdownLabel}</div>
          <div class="countdown-sub">同随机种子已就位 · 准备抢抓！</div>
        </div>
      `
          : ''
      }

      ${
        showBanner && snap.latestEventBanner
          ? `
        <div class="fast-catch-pill" id="race-fast-catch-pill">
          ${bannerImg ? `<img src="${bannerImg}" alt="" />` : ''}
          <div class="fast-catch-text">
            <strong>${this.escapeHtml(snap.latestEventBanner.title)}</strong>
            <span>${this.escapeHtml(snap.latestEventBanner.subtitle)}</span>
          </div>
        </div>
      `
          : ''
      }

      <div class="rival-bay-marker">
        <div class="rival-neon-sign">
          <span class="live-badge">LIVE 隔壁实况</span>
          <div class="rival-sign-meta">
            <strong>右侧副柜 · ${this.escapeHtml(snap.rival.name)}（${snap.rival.count} 只）</strong>
            <span>${this.escapeHtml(snap.rival.statusLine)}</span>
          </div>
        </div>
        <div class="peek-tip-pill">向右探头（裸眼 3D 视差）即可直接瞥见右侧对手抓娃娃实况</div>
      </div>
    `;

    this.hudEl
      .querySelector('#btn-quit-race')
      ?.addEventListener('click', () => {
        this.audio.playUiClick();
        this.controller.exitToSinglePlayer();
      });
  }

  private renderResultModal(snap: RaceSnapshot): void {
    const isWin = snap.winner === 'me';
    const isDraw = snap.winner === 'draw';

    const headline = isWin
      ? `竞速胜利！${snap.me.count} 比 ${snap.rival.count} 赢得对决`
      : isDraw
        ? `势均力敌！${snap.me.count} 比 ${snap.rival.count} 战成平手`
        : `惜败对手！${snap.me.count} 比 ${snap.rival.count} 差一点翻盘`;

    let reasonSub = '规定时间内抓获宝可梦数量领先获胜！';
    if (snap.winReason === 'rarity-tiebreak') {
      reasonSub = `双方同抓 ${snap.me.count} 只，凭更高稀有度总分（${snap.me.rarityScore} vs ${snap.rival.rarityScore}）决出胜负！`;
    } else if (snap.winReason === 'speed-tiebreak') {
      reasonSub = '双方只数与稀有度分完全相同，凭更早达成时间绝杀胜出！';
    } else if (snap.winReason === 'draw') {
      reasonSub = '双方战绩难分高下，再来一局决出真新镇抓娃王！';
    }

    const meHitRate =
      snap.me.attempts > 0
        ? Math.round((snap.me.count / snap.me.attempts) * 100)
        : 0;
    const rivalHitRate =
      snap.rival.attempts > 0
        ? Math.round((snap.rival.count / snap.rival.attempts) * 100)
        : 0;

    this.resultEl.innerHTML = `
      <div class="pvp-modal result-modal" role="dialog" aria-label="竞速赛果结算">
        <div class="victory-banner ${isWin ? 'win' : isDraw ? 'draw' : 'lose'}">
          <div class="victory-left">
            <div class="trophy-orb">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#1c2434" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>
              </svg>
            </div>
            <div>
              <h2>${headline}</h2>
              <p>${reasonSub}</p>
            </div>
          </div>
          <div class="match-room-tag">${snap.durationSec}秒竞速 · 种子 #${snap.matchSeed}</div>
        </div>

        <div class="result-columns">
          <div class="result-card ${isWin ? 'winner' : ''}">
            <div class="res-head">
              <div class="res-player">
                <strong>${this.escapeHtml(snap.me.name)}（我${isWin ? ' · 胜方' : ''}）</strong>
                <span>下爪 ${snap.me.attempts} 次抓中 ${snap.me.count} 只 · 命中率 ${meHitRate}%</span>
              </div>
              <div class="res-big-score">
                <strong>${snap.me.count} 只</strong>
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

          <div class="result-card ${snap.winner === 'rival' ? 'winner' : ''}">
            <div class="res-head">
              <div class="res-player">
                <strong>${this.escapeHtml(snap.rival.name)}（隔壁副柜${snap.winner === 'rival' ? ' · 胜方' : ''}）</strong>
                <span>下爪 ${snap.rival.attempts} 次抓中 ${snap.rival.count} 只 · 命中率 ${rivalHitRate}%</span>
              </div>
              <div class="res-big-score">
                <strong class="rival-score-color">${snap.rival.count} 只</strong>
                <span>${snap.rival.rarityScore} 稀有度分</span>
              </div>
            </div>
            <div class="caught-strip">
              ${this.renderCaughtStrip(snap.rival.caughtItems)}
            </div>
            <div class="rematch-bubble">
              ${this.escapeHtml(snap.rival.name)} 已准备就绪，随时可再战一局！
            </div>
          </div>
        </div>

        <div class="pvp-footer">
          <button type="button" class="btn-primary-go" id="btn-race-rematch">
            再来一局 (Space)
          </button>
          <button type="button" class="btn-sub-ghost" id="btn-race-back-lobby" style="padding: 13px 16px;">
            调整规则
          </button>
          <button type="button" class="btn-sub-ghost" id="btn-race-exit-single" style="padding: 13px 16px;">
            返回单人橱窗
          </button>
        </div>
      </div>
    `;

    this.resultEl
      .querySelector('#btn-race-rematch')
      ?.addEventListener('click', () => {
        this.audio.unlock();
        this.controller.startAiRace();
      });
    this.resultEl
      .querySelector('#btn-race-back-lobby')
      ?.addEventListener('click', () => {
        this.audio.playUiClick();
        this.controller.exitToSinglePlayer();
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
