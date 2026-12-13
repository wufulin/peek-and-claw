import { challengeUrl, type Challenge } from '../arcade/Challenge';
import type { PileLayout } from '../physics/plush/PileGenerator';
import type { GripPresetId } from '../physics/PhysicsConfig';
import type { RaceSnapshot } from '../race/RaceController';
import { getLocale, t } from '../i18n';
import { plushText } from '../i18n/plush';
import { FLUFFYLAND_CAST } from '../scene/FluffylandPlushies';

declare const __CARD_REVISION__: string;

function goal(game: Challenge, result: boolean): string {
  if (game.kind === 'race') {
    return t(result ? 'shareScore' : 'challengeRace', { count: game.score, sec: game.seconds });
  }
  const { name } = plushText(FLUFFYLAND_CAST.find(p => p.id === game.target)!);
  return t(result ? 'sharePrize' : 'challengePrize', { name });
}

// Only draw our studio portraits. Never sample the screen, camera or player profile.
async function renderCard(title: string, invite: string, portraits: string[]) {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d')!;
  const bg = ctx.createLinearGradient(0, 0, 0, 630);
  bg.addColorStop(0, '#fff4d8');
  bg.addColorStop(1, '#ffafbb');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1200, 630);
  ctx.fillStyle = '#ffffff77';
  for (let x = 0; x < 1200; x += 36) {
    for (let y = 0; y < 630; y += 36) {
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  ctx.lineJoin = 'round';
  ctx.lineWidth = 12;
  ctx.strokeStyle = '#fff9ec';
  ctx.beginPath();
  ctx.roundRect(24, 24, 1152, 582, 50);
  ctx.stroke();
  ctx.textAlign = 'center';
  function label(text: string, x: number, y: number, size: number, color: string, width: number) {
    ctx.font = `900 ${size}px "Arial Rounded MT Bold", system-ui, sans-serif`;
    ctx.fillStyle = color;
    ctx.fillText(text, x, y, width);
  }
  ctx.save();
  ctx.translate(375, 216);
  ctx.rotate(-0.06);
  ctx.font = '900 110px "Arial Rounded MT Bold", system-ui, sans-serif';
  ctx.shadowColor = '#bc365c';
  ctx.shadowOffsetY = 8;
  ctx.strokeText('Fluffyland', 0, 0, 570);
  ctx.shadowOffsetY = 0;
  label('Fluffyland', 0, 0, 110, '#f54673', 570);
  ctx.restore();
  label(title, 375, 340, 65, '#702c44', 610);
  ctx.fillStyle = '#bd2957';
  ctx.beginPath();
  ctx.roundRect(122, 394, 506, 90, 45);
  ctx.fill();
  label(invite, 375, 454, 42, '#fffcee', 456);
  ctx.fillStyle = '#fff6df';
  ctx.beginPath();
  ctx.arc(916, 314, 208, 0, Math.PI * 2);
  ctx.fill();
  label('✦', 1072, 147, 91, '#ffb72d', 84);
  label('✦', 743, 507, 72, '#fffaf0', 66);
  const images = await Promise.all(portraits.map(async src => {
    const img = new Image();
    img.src = src;
    await img.decode();
    return img;
  }));
  ctx.shadowColor = '#8f345f44';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 12;
  if (images.length === 1) {
    ctx.drawImage(images[0], 672, 74, 488, 488);
  } else {
    images.forEach((img, i) => {
      const x = 916 + (i - (images.length - 1) / 2) * 126;
      ctx.drawImage(img, x - 145, i === 0 ? 122 : 207, 290, 290);
    });
  }
  return canvas;
}

export class ChallengeUI {
  private readonly dialog = document.createElement('dialog');

  active: Challenge | null = null;

  constructor(
    private readonly portraits: Map<string, string>,
    private readonly grip: () => GripPresetId,
  ) {
    this.dialog.className = 'challenge-dialog';
    this.dialog.setAttribute('aria-labelledby', 'challenge-heading');
    document.body.append(this.dialog);
  }

  get open() {
    return this.dialog.open;
  }

  close() {
    this.dialog.close();
  }

  private show(title: string, content: string) {
    this.dialog.innerHTML = `
      <header><h2 id="challenge-heading"></h2>
        <button class="challenge-close" aria-label="${t('collectionCloseAria')}">×</button>
      </header>${content}`;
    this.dialog.querySelector('h2')!.textContent = title;
    this.dialog.querySelector('button')!.onclick = () => this.close();
    this.dialog.showModal();
  }

  invite(game: Challenge, start: () => void) {
    const race = game.kind === 'race';
    const portrait = this.portraits.get(race ? 'honey_bear' : game.target);
    this.show(goal(game, false), `
      <img class="challenge-mascot" src="${portrait}" alt="">
      <p>${t(race ? 'challengeRaceHint' : 'challengeSoloHint')}</p>
      <button class="challenge-start">${t('challengeStart')}</button>`);
    this.dialog.querySelector<HTMLButtonElement>('.challenge-start')!.onclick = () => {
      this.close();
      start();
      this.active = game;
    };
  }

  raceResult(snap: RaceSnapshot, layout: PileLayout) {
    const active = this.active;
    const message = active?.kind === 'race'
      ? snap.me.count > active.score ? t('challengeWon') : goal(active, false)
      : '';
    const share = this.prepare({
      kind: 'race', layout, score: snap.me.count,
      grip: this.grip(), seconds: snap.durationSec, laser: snap.laserGuide,
    }, snap.me.caughtItems.map(item => item.id));
    return { message, share };
  }

  // Prepare the PNG while the result is visible, before a user gesture invokes Web Share.
  prepare(game: Challenge, caught: string[] = []) {
    const url = challengeUrl(new URL(location.href), game, getLocale(), __CARD_REVISION__).href;
    const title = goal(game, true);
    const invite = t('shareInvite');
    const text = `Fluffyland · ${title} ${invite}`;
    const ids = game.kind === 'race' ? caught.slice(0, 3) : [game.target];
    const sources = (ids.length ? ids : ['honey_bear']).map(id => this.portraits.get(id)!);
    const card = renderCard(title, invite, sources).then(canvas => new Promise<Blob | null>(
      resolve => canvas.toBlob(resolve, 'image/png')
    )).catch(() => null);

    return () => {
      const intent = new URL('https://twitter.com/intent/tweet');
      intent.searchParams.set('text', text);
      intent.searchParams.set('url', url);
      this.show(t('shareResult'), `
        <img class="share-preview" hidden>
        <div class="challenge-actions">
          <button class="share-copy">${t('shareCopy')}</button>
          <a class="share-x" target="_blank" rel="noopener noreferrer">${t('shareOnX')}</a>
          <a class="share-save" download="fluffyland.png" hidden>${t('shareSave')}</a>
          <button class="share-native" hidden>${t('shareNative')}</button>
        </div>
        <p role="status">${t('shareHint')}</p>
        <input readonly hidden aria-label="${t('shareCopy')}">`);
      const preview = this.dialog.querySelector('img')!;
      const copy = this.dialog.querySelector<HTMLButtonElement>('.share-copy')!;
      const save = this.dialog.querySelector<HTMLAnchorElement>('.share-save')!;
      const native = this.dialog.querySelector<HTMLButtonElement>('.share-native')!;
      const status = this.dialog.querySelector('p')!;
      const field = this.dialog.querySelector('input')!;
      this.dialog.querySelector<HTMLAnchorElement>('.share-x')!.href = intent.href;
      const manual = () => {
        status.textContent = t('shareManual');
        field.hidden = false;
        field.value = url;
        field.select();
      };
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(url);
          copy.textContent = t('raceCopiedLink');
        } catch {
          manual();
        }
      };
      void card.then(blob => {
        if (!this.open || !preview.isConnected) return;
        if (!blob) {
          status.textContent = title;
          return;
        }
        const src = URL.createObjectURL(blob);
        this.dialog.addEventListener('close', () => URL.revokeObjectURL(src), { once: true });
        preview.src = save.href = src;
        preview.alt = text;
        preview.hidden = save.hidden = false;
        const files = [new File([blob], 'fluffyland.png', { type: blob.type })];
        const data = { text, url, files };
        if (navigator.canShare?.(data)) {
          native.hidden = false;
          native.onclick = async () => {
            try {
              await navigator.share(data);
            } catch (error) {
              if (!(error instanceof DOMException && error.name === 'AbortError')) manual();
            }
          };
        }
      });
    };
  }
}
