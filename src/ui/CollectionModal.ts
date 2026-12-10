import type { ArcadeAudioEngine } from '../audio/ArcadeAudioEngine';
import { getLocale, subscribeLocale, t } from '../i18n';
import {
  FLUFFYLAND_CAST,
  type FluffylandPlushMeta,
  type PlushRarity,
} from '../scene/FluffylandPlushies';
import type {
  CaptureRecordResult,
  CollectionStore,
} from '../storage/CollectionStore';

function getRarityLabel(rarity: PlushRarity): string {
  if (rarity === 'legendary') return t('rarityLegendary');
  if (rarity === 'rare') return t('rarityRare');
  return t('rarityCommon');
}

/**
 * Manages:
 * 1) Celebratory Capture Showcase Card (pops up on scoring with 3D portrait & rarity halo)
 * 2) Persistent 9-slot Fluffyland Plushie Collection Drawer
 */
export class CollectionUI {
  private readonly store: CollectionStore;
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
    store: CollectionStore,
    audio: ArcadeAudioEngine,
    portraits: Map<string, string>
  ) {
    this.cardEl = cardEl;
    this.modalEl = modalEl;
    this.store = store;
    this.audio = audio;
    this.portraits = portraits;

    this.gridEl = modalEl.querySelector('#collection-grid') as HTMLElement;
    this.summaryEl = modalEl.querySelector('#collection-summary') as HTMLElement;

    this.cardEl.addEventListener('click', () => this.hideCaptureCard());

    modalEl.addEventListener('click', (e) => {
      if (e.target === modalEl) this.closeCollection();
    });
    modalEl
      .querySelector('#btn-close-collection')
      ?.addEventListener('click', () => this.closeCollection());
    modalEl
      .querySelector('#btn-clear-collection')
      ?.addEventListener('click', () => {
        this.audio.playUiClick();
        this.store.clearAll();
      });

    this.store.subscribe(() => this.renderGrid());
    subscribeLocale(() => this.renderGrid());
    this.renderGrid();
  }

  public showCaptureCard(id: string, result: CaptureRecordResult): void {
    const meta = FLUFFYLAND_CAST.find((m) => m.id === id);
    if (!meta) return;

    const isZh = getLocale() === 'zh';
    const primaryName = isZh ? meta.nameCn : meta.nameEn;
    const secondaryName = isZh ? meta.nameEn : meta.nameCn;
    const plushTitle = isZh ? meta.plushTitle : meta.plushTitleEn;
    const fabricLabel = isZh ? meta.fabricLabel : meta.fabricLabelEn;
    const weightLabel = isZh ? meta.weightLabel : meta.weightLabelEn;
    const voiceLine = isZh ? meta.voiceLine : meta.voiceLineEn;

    const portrait = this.portraits.get(id) ?? '';
    const rarityLabel = getRarityLabel(meta.rarity);

    this.cardEl.className = `capture-card rarity-${meta.rarity}`;
    this.cardEl.innerHTML = `
      <div class="capture-card-inner">
        <div class="capture-card-top">
          <span class="rarity-pill ${meta.rarity}">${rarityLabel}</span>
          ${
            result.isNew
              ? `<span class="new-badge">${t('captureNewBadge')}</span>`
              : `<span class="count-badge">${t('captureCountBadge', { count: result.count })}</span>`
          }
        </div>
        <div class="capture-portrait-wrap" style="--plush-accent: ${meta.accentHex}">
          <div class="portrait-halo"></div>
          ${portrait ? `<img src="${portrait}" alt="${primaryName}" class="capture-portrait-img" />` : ''}
        </div>
        <div class="capture-card-info">
          <div class="capture-name-row">
            <span class="dex-no">${meta.collectionNo}</span>
            <h2>${primaryName}</h2>
            <span class="name-en">${secondaryName}</span>
          </div>
          <p class="plush-subtitle">${plushTitle}</p>
          <div class="capture-meta-tags">
            <span>${fabricLabel}</span>
            <span>${weightLabel}</span>
          </div>
          <p class="capture-voice-quote">“${voiceLine}”</p>
        </div>
        <div class="capture-progress-row">
          <span>${t('captureProgressLabel')}</span>
          <strong>${result.uniqueCount} / ${result.totalCast}</strong>
        </div>
        <div class="capture-progress-bar">
          <div class="capture-progress-fill" style="width: ${(result.uniqueCount / result.totalCast) * 100}%"></div>
        </div>
        <div class="capture-dismiss-hint">${t('captureDismissHint')}</div>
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

  public isCollectionOpen(): boolean {
    return !this.modalEl.hidden;
  }

  public openCollection(): void {
    this.hideCaptureCard();
    this.renderGrid();
    this.modalEl.hidden = false;
    this.audio.playUiClick();
  }

  public closeCollection(): void {
    if (this.modalEl.hidden) return;
    this.modalEl.hidden = true;
    this.audio.playUiClick();
  }

  public toggleCollection(): void {
    if (this.isCollectionOpen()) {
      this.closeCollection();
    } else {
      this.openCollection();
    }
  }

  private renderGrid(): void {
    const isZh = getLocale() === 'zh';
    const snap = this.store.getSnapshot();
    const pct = Math.round((snap.uniqueCount / snap.totalCast) * 100);
    this.summaryEl.innerHTML = t('collectionSummaryHtml', {
      unique: snap.uniqueCount,
      total: snap.totalCast,
      pct,
      catches: snap.totalCatches,
    });

    this.gridEl.innerHTML = '';
    for (const meta of FLUFFYLAND_CAST) {
      const entry = snap.entries[meta.id];
      const unlocked = Boolean(entry);
      const portrait = this.portraits.get(meta.id) ?? '';
      const displayName = isZh ? meta.nameCn : meta.nameEn;
      const fabricLabel = isZh ? meta.fabricLabel : meta.fabricLabelEn;
      const voiceLine = isZh ? meta.voiceLine : meta.voiceLineEn;

      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = `dex-tile ${unlocked ? `unlocked rarity-${meta.rarity}` : 'locked'}`;
      tile.dataset.plushId = meta.id;
      tile.style.setProperty('--plush-accent', meta.accentHex);

      tile.innerHTML = `
        <div class="dex-tile-top">
          <span class="dex-tile-no">${meta.collectionNo}</span>
          ${
            unlocked
              ? `<span class="dex-tile-count">×${entry.count}</span>`
              : `<span class="dex-tile-lock">${t('dexLocked')}</span>`
          }
        </div>
        <div class="dex-tile-img-wrap">
          ${
            portrait
              ? `<img src="${portrait}" alt="${unlocked ? displayName : t('dexUnknownAlt')}" class="dex-tile-img ${unlocked ? '' : 'silhouette'}" />`
              : ''
          }
        </div>
        <div class="dex-tile-name">${unlocked ? displayName : '???'}</div>
        <div class="dex-tile-sub">${unlocked ? fabricLabel : t('dexLockedHint')}</div>
      `;

      if (unlocked) {
        tile.title = t('dexReplayTitle', { name: displayName });
        tile.addEventListener('click', () => {
          this.audio.unlock();
          this.audio.playCaptureFanfare(meta.rarity);
          this.audio.speakCapture(voiceLine);
        });
      }

      this.gridEl.appendChild(tile);
    }
  }

  public getMetaById(id: string): FluffylandPlushMeta | undefined {
    return FLUFFYLAND_CAST.find((m) => m.id === id);
  }
}
