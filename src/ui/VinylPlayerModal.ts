import {
  ArcadeAudioEngine,
  BGM_TRACKS,
  type BgmTrackId,
} from '../audio/ArcadeAudioEngine';
import { getLocale, subscribeLocale, t } from '../i18n';

/**
 * "隐名黑胶盲听选台" (Blind Vinyl BGM Selector) modal.
 * Players can listen and choose among 3 distinct synthesized BGM tracks blind
 * (候选黑胶 A / B / C), then click "揭晓曲风" to reveal their style names!
 */
export class VinylPlayerUI {
  private readonly modalEl: HTMLElement;
  private readonly listEl: HTMLElement;
  private readonly audio: ArcadeAudioEngine;

  private readonly revealBtn: HTMLButtonElement;
  private readonly playToggleBtn: HTMLButtonElement;
  private readonly muteToggleBtn: HTMLButtonElement;
  private readonly bgmVolInput: HTMLInputElement;
  private readonly sfxVolInput: HTMLInputElement;
  private readonly bgmVolVal: HTMLElement;
  private readonly sfxVolVal: HTMLElement;
  private readonly voiceCheck: HTMLInputElement;

  constructor(modalEl: HTMLElement, audio: ArcadeAudioEngine) {
    this.modalEl = modalEl;
    this.audio = audio;

    this.listEl = modalEl.querySelector('#vinyl-track-list') as HTMLElement;
    this.revealBtn = modalEl.querySelector(
      '#btn-reveal-styles'
    ) as HTMLButtonElement;
    this.playToggleBtn = modalEl.querySelector(
      '#btn-bgm-play-toggle'
    ) as HTMLButtonElement;
    this.muteToggleBtn = modalEl.querySelector(
      '#btn-audio-mute-toggle'
    ) as HTMLButtonElement;
    this.bgmVolInput = modalEl.querySelector(
      '#slider-bgm-vol'
    ) as HTMLInputElement;
    this.sfxVolInput = modalEl.querySelector(
      '#slider-sfx-vol'
    ) as HTMLInputElement;
    this.bgmVolVal = modalEl.querySelector('#val-bgm-vol') as HTMLElement;
    this.sfxVolVal = modalEl.querySelector('#val-sfx-vol') as HTMLElement;
    this.voiceCheck = modalEl.querySelector(
      '#check-voice-enabled'
    ) as HTMLInputElement;

    modalEl.addEventListener('click', (e) => {
      if (e.target === modalEl) this.close();
    });
    modalEl
      .querySelector('#btn-close-vinyl')
      ?.addEventListener('click', () => this.close());

    this.revealBtn.addEventListener('click', () => {
      const s = this.audio.getSettings();
      this.audio.unlock();
      this.audio.playUiClick();
      this.audio.setStylesRevealed(!s.stylesRevealed);
    });

    this.playToggleBtn.addEventListener('click', () => {
      this.audio.toggleBgmPlaying();
    });

    this.muteToggleBtn.addEventListener('click', () => {
      this.audio.toggleMute();
    });

    this.bgmVolInput.addEventListener('input', () => {
      this.audio.setBgmVolume(Number(this.bgmVolInput.value));
    });

    this.sfxVolInput.addEventListener('input', () => {
      this.audio.setSfxVolume(Number(this.sfxVolInput.value));
    });

    this.voiceCheck.addEventListener('change', () => {
      this.audio.setVoiceEnabled(this.voiceCheck.checked);
    });

    this.audio.subscribe(() => this.render());
    subscribeLocale(() => this.render());
    this.render();
  }

  public isOpen(): boolean {
    return !this.modalEl.hidden;
  }

  public open(): void {
    this.audio.unlock();
    this.audio.playUiClick();
    this.render();
    this.modalEl.hidden = false;
  }

  public close(): void {
    if (this.modalEl.hidden) return;
    this.modalEl.hidden = true;
    this.audio.playUiClick();
  }

  public toggle(): void {
    if (this.isOpen()) this.close();
    else this.open();
  }

  private render(): void {
    const isZh = getLocale() === 'zh';
    const s = this.audio.getSettings();
    const isActivelySpinning = s.bgmPlaying && !s.muted;

    this.revealBtn.textContent = s.stylesRevealed
      ? t('vinylHideBtn')
      : t('vinylRevealBtn');
    this.playToggleBtn.textContent = s.bgmPlaying
      ? t('vinylPauseBtn')
      : t('vinylPlayBtn');
    this.muteToggleBtn.textContent = s.muted
      ? t('vinylMuteOff')
      : t('vinylMuteOn');

    this.bgmVolInput.value = String(s.bgmVolume);
    this.sfxVolInput.value = String(s.sfxVolume);
    this.bgmVolVal.textContent = `${Math.round(s.bgmVolume * 100)}%`;
    this.sfxVolVal.textContent = `${Math.round(s.sfxVolume * 100)}%`;
    this.voiceCheck.checked = s.voiceEnabled;

    this.listEl.innerHTML = '';
    for (const track of BGM_TRACKS) {
      const selected = s.trackId === track.id;
      const spinning = selected && isActivelySpinning;

      const card = document.createElement('button');
      card.type = 'button';
      card.className = `vinyl-card ${selected ? 'selected' : ''} ${spinning ? 'spinning' : ''}`;
      card.dataset.trackId = track.id;
      card.style.setProperty('--vinyl-accent', track.vinylAccent);

      const title = s.stylesRevealed
        ? track.revealedTitle
        : isZh
          ? track.blindTitle
          : track.blindTitleEn;
      const revealedSub = isZh
        ? track.revealedSubtitle
        : track.revealedSubtitleEn;
      const subtitle = s.stylesRevealed
        ? `${revealedSub} · ${track.bpm} BPM`
        : t('vinylBlindSub', { bpm: track.bpm });

      card.innerHTML = `
        <div class="vinyl-disc">
          <div class="vinyl-grooves"></div>
          <div class="vinyl-label">${track.blindCode}</div>
        </div>
        <div class="vinyl-meta">
          <strong>${title}</strong>
          <span>${subtitle}</span>
        </div>
        <div class="vinyl-eq" aria-hidden="true">
          <i></i><i></i><i></i><i></i>
        </div>
        <span class="vinyl-badge">${
          selected
            ? spinning
              ? t('vinylPlayingBadge')
              : t('vinylSelectedBadge')
            : t('vinylAuditionBadge')
        }</span>
      `;

      card.addEventListener('click', () => {
        this.audio.selectTrack(track.id as BgmTrackId);
      });

      this.listEl.appendChild(card);
    }
  }
}
