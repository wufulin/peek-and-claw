import type { ArcadeAudioEngine } from '../audio/ArcadeAudioEngine';
import {
  POKEMON_CAST,
  type PlushRarity,
  type PokemonPlushMeta,
} from '../scene/PokemonPlushies';
import type { CaptureRecordResult, PokedexStore } from '../storage/PokedexStore';

const RARITY_LABELS: Record<PlushRarity, string> = {
  common: 'COMMON · 普通款',
  rare: 'RARE · 稀有款 ✨',
  legendary: 'LEGENDARY · 传说隐藏款 🌟',
};

/**
 * Manages:
 * 1) Celebratory Capture Showcase Card (pops up on scoring with 3D portrait & rarity halo)
 * 2) Persistent 9-slot Pokémon Legends Pokédex Collection Drawer
 */
export class PokedexUI {
  private readonly store: PokedexStore;
  private readonly audio: ArcadeAudioEngine;
  private readonly portraits: Map<string, string>;

  private readonly cardEl: HTMLElement;
  private readonly modalEl: HTMLElement;
  private readonly gridEl: HTMLElement;
  private readonly summaryEl: HTMLElement;
  private cardDismissTimer: number | null = null;

  constructor(
    cardEl: HTMLElement,
    modalEl: HTMLElement,
    store: PokedexStore,
    audio: ArcadeAudioEngine,
    portraits: Map<string, string>
  ) {
    this.cardEl = cardEl;
    this.modalEl = modalEl;
    this.store = store;
    this.audio = audio;
    this.portraits = portraits;

    this.gridEl = modalEl.querySelector('#pokedex-grid') as HTMLElement;
    this.summaryEl = modalEl.querySelector('#pokedex-summary') as HTMLElement;

    // Close card on click
    this.cardEl.addEventListener('click', () => this.hideCaptureCard());

    // Close modal on backdrop click or close button
    modalEl.addEventListener('click', (e) => {
      if (e.target === modalEl) this.closePokedex();
    });
    modalEl
      .querySelector('#btn-close-pokedex')
      ?.addEventListener('click', () => this.closePokedex());
    modalEl
      .querySelector('#btn-clear-pokedex')
      ?.addEventListener('click', () => {
        this.audio.playUiClick();
        this.store.clearAll();
      });

    this.store.subscribe(() => this.renderGrid());
    this.renderGrid();
  }

  public showCaptureCard(
    id: string,
    result: CaptureRecordResult
  ): void {
    const meta = POKEMON_CAST.find((m) => m.id === id);
    if (!meta) return;

    const portrait = this.portraits.get(id) ?? '';
    const rarityLabel = RARITY_LABELS[meta.rarity];

    this.cardEl.className = `capture-card rarity-${meta.rarity}`;
    this.cardEl.innerHTML = `
      <div class="capture-card-inner">
        <div class="capture-card-top">
          <span class="rarity-pill ${meta.rarity}">${rarityLabel}</span>
          ${
            result.isNew
              ? '<span class="new-badge">NEW! 新登录图鉴</span>'
              : `<span class="count-badge">已捕获 ×${result.count}</span>`
          }
        </div>
        <div class="capture-portrait-wrap" style="--plush-accent: ${meta.accentHex}">
          <div class="portrait-halo"></div>
          ${portrait ? `<img src="${portrait}" alt="${meta.nameCn}" class="capture-portrait-img" />` : ''}
        </div>
        <div class="capture-card-info">
          <div class="capture-name-row">
            <span class="dex-no">${meta.dexNo}</span>
            <h2>${meta.nameCn}</h2>
            <span class="name-en">${meta.nameEn}</span>
          </div>
          <p class="plush-subtitle">${meta.plushTitle}</p>
          <div class="capture-meta-tags">
            <span>${meta.typeLabel}</span>
            <span>${meta.weightLabel}</span>
          </div>
          <p class="capture-voice-quote">“${meta.voiceLine}”</p>
        </div>
        <div class="capture-progress-row">
          <span>图鉴收集进度</span>
          <strong>${result.uniqueCount} / ${result.totalCast}</strong>
        </div>
        <div class="capture-progress-bar">
          <div class="capture-progress-fill" style="width: ${(result.uniqueCount / result.totalCast) * 100}%"></div>
        </div>
        <div class="capture-dismiss-hint">点击卡片或继续操作即可收起</div>
      </div>
    `;
    this.cardEl.hidden = false;

    if (this.cardDismissTimer !== null) {
      window.clearTimeout(this.cardDismissTimer);
    }
    this.cardDismissTimer = window.setTimeout(() => {
      this.hideCaptureCard();
    }, 3800);
  }

  public hideCaptureCard(): void {
    this.cardEl.hidden = true;
    if (this.cardDismissTimer !== null) {
      window.clearTimeout(this.cardDismissTimer);
      this.cardDismissTimer = null;
    }
  }

  public isPokedexOpen(): boolean {
    return !this.modalEl.hidden;
  }

  public openPokedex(): void {
    this.hideCaptureCard();
    this.renderGrid();
    this.modalEl.hidden = false;
    this.audio.playUiClick();
  }

  public closePokedex(): void {
    if (this.modalEl.hidden) return;
    this.modalEl.hidden = true;
    this.audio.playUiClick();
  }

  public togglePokedex(): void {
    if (this.isPokedexOpen()) {
      this.closePokedex();
    } else {
      this.openPokedex();
    }
  }

  private renderGrid(): void {
    const snap = this.store.getSnapshot();
    const pct = Math.round((snap.uniqueCount / snap.totalCast) * 100);
    this.summaryEl.innerHTML = `
      <span>已解锁 <strong>${snap.uniqueCount} / ${snap.totalCast}</strong> (${pct}%)</span>
      <span>累计捕获 <strong>${snap.totalCatches}</strong> 次</span>
    `;

    this.gridEl.innerHTML = '';
    for (const meta of POKEMON_CAST) {
      const entry = snap.entries[meta.id];
      const unlocked = Boolean(entry);
      const portrait = this.portraits.get(meta.id) ?? '';

      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = `dex-tile ${unlocked ? `unlocked rarity-${meta.rarity}` : 'locked'}`;
      tile.dataset.pokemonId = meta.id;
      tile.style.setProperty('--plush-accent', meta.accentHex);

      tile.innerHTML = `
        <div class="dex-tile-top">
          <span class="dex-tile-no">${meta.dexNo}</span>
          ${
            unlocked
              ? `<span class="dex-tile-count">×${entry.count}</span>`
              : '<span class="dex-tile-lock">未捕获</span>'
          }
        </div>
        <div class="dex-tile-img-wrap">
          ${
            portrait
              ? `<img src="${portrait}" alt="${unlocked ? meta.nameCn : '未知宝可梦'}" class="dex-tile-img ${unlocked ? '' : 'silhouette'}" />`
              : ''
          }
        </div>
        <div class="dex-tile-name">${unlocked ? meta.nameCn : '???'}</div>
        <div class="dex-tile-sub">${unlocked ? meta.typeLabel : '橱窗中捕获即可解锁'}</div>
      `;

      if (unlocked) {
        tile.title = `点击重播 ${meta.nameCn} 捕获语音与庆祝音效`;
        tile.addEventListener('click', () => {
          this.audio.unlock();
          this.audio.playCaptureFanfare(meta.rarity);
          this.audio.speakCapture(meta.voiceLine);
        });
      }

      this.gridEl.appendChild(tile);
    }
  }

  public getMetaById(id: string): PokemonPlushMeta | undefined {
    return POKEMON_CAST.find((m) => m.id === id);
  }
}
