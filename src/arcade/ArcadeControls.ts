import type { ArcadeAudioEngine } from '../audio/ArcadeAudioEngine';
import { t } from '../i18n';
import type { ClawPhysicsWorld } from '../physics/ClawPhysicsWorld';
import type { RaceController } from '../race/RaceController';
import type { ArcadeDeck } from '../scene/ArcadeDeck';
import { COIN_RULES, CoinPlay, stickInput } from './CoinPlay';

export class ArcadeControls {
  private readonly credit = new CoinPlay();
  private readonly stick = document.querySelector<HTMLButtonElement>('#stick')!;
  private readonly drop = document.querySelector<HTMLButtonElement>('#btn-drop-claw')!;
  private readonly slot = document.querySelector<HTMLButtonElement>('#insert-coin')!;
  private readonly label = document.getElementById('coin-label')!;
  private readonly balance = document.getElementById('credits')!;
  private readonly message = document.getElementById('deck-message')!;
  private readonly timer = document.getElementById('seconds')!;
  private readonly deck = document.getElementById('arcade-deck')!;
  private pointer?: { id: number; x: number; y: number; radius: number };
  private lastTime = 0;
  private raceStatus;
  private raceSeconds = 0;
  private previousDisplay = '';
  private paused = false;
  private steering = { x: 0, z: 0 };

  constructor(
    private readonly world: ClawPhysicsWorld,
    race: RaceController,
    private readonly audio: ArcadeAudioEngine,
    private readonly model: ArcadeDeck,
    private readonly blocked: () => boolean,
    private readonly hideCard: () => void,
  ) {
    this.raceStatus = race.getSnapshot().status;
    race.subscribe(s => {
      this.raceStatus = s.status;
      this.raceSeconds = Math.ceil(s.remainingSec);
      document.body.classList.toggle('racing', race.isRaceInProgress());
    });
    this.deck.style.setProperty('--insert-time', COIN_RULES.insertMs + 'ms');
    this.slot.addEventListener('click', () => {
      audio.unlock();
      if (!this.canInsert()) return;
      if (this.credit.balance === 0) {
        this.credit.refill();
        audio.playUiClick();
        this.display('');
      } else {
        this.insertCoin();
      }
    });
    this.drop.addEventListener('click', () => {
      audio.unlock();
      this.dropClaw();
    });
    this.stick.addEventListener('pointerdown', e => {
      if (!this.canMove() || this.pointer || e.button !== 0) return;
      this.stick.setPointerCapture(e.pointerId);
      this.pointer = {
        id: e.pointerId, x: e.clientX, y: e.clientY,
        radius: Math.max(20, this.stick.clientHeight * 0.28),
      };
    });
    this.stick.addEventListener('pointermove', e => {
      const p = this.pointer;
      if (!p || e.pointerId !== p.id) return;
      this.steering = stickInput((e.clientX - p.x) / p.radius, (e.clientY - p.y) / p.radius);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      this.stick.addEventListener(type, e => {
        if (e.pointerId === this.pointer?.id) this.release();
      });
    }
    const pause = (paused: boolean) => {
      this.paused = paused;
      this.lastTime = 0;
      this.release();
      if (paused && this.credit.paid) this.credit.save();
    };
    window.addEventListener('blur', () => pause(true));
    window.addEventListener('focus', () => pause(false));
    document.addEventListener('visibilitychange', () => pause(document.hidden));
    window.addEventListener('pagehide', () => pause(true));
    window.addEventListener('pageshow', () => pause(false));
  }

  private release() {
    this.pointer = undefined;
    this.steering = { x: 0, z: 0 };
  }

  private ready() {
    return !this.paused && !document.hidden && !this.blocked() && this.world.canDrop();
  }

  private canInsert() {
    return this.raceStatus === 'IDLE' && !this.credit.paid && this.ready();
  }

  canMove() {
    return this.ready() && (this.raceStatus === 'RACING' ||
      (this.raceStatus === 'IDLE' && this.credit.active));
  }

  canReset() {
    return this.canInsert();
  }

  insertCoin() {
    if (!this.canInsert() || !this.credit.insert()) return false;
    this.lastTime = performance.now();
    this.hideCard();
    this.display('');
    return true;
  }

  private trigger = () => {
    if (!this.world.triggerDrop()) return false;
    this.hideCard();
    this.model.press();
    this.drop.querySelector('svg')!.animate(
      [{ top: '39%' }, { top: '46%' }, { top: '39%' }], { duration: 220 }
    );
    this.release();
    return true;
  };

  dropClaw() {
    if (!this.canMove()) return false;
    return this.raceStatus === 'RACING' ? this.trigger() : this.credit.drop(this.trigger);
  }

  step(now: number, phase: string) {
    const elapsed = this.lastTime ? Math.max(0, now - this.lastTime) : 0;
    this.lastTime = now;
    if (this.raceStatus === 'IDLE' && this.ready()) {
      const inserting = this.credit.inserting;
      const seconds = this.credit.seconds;
      this.credit.advance(elapsed, this.trigger);
      if (inserting && !this.credit.inserting) this.audio.playCoin();
      if (this.credit.active && seconds !== this.credit.seconds && this.credit.seconds <= 5) {
        this.audio.playCountdownTick();
      }
    }
    if (!this.canMove() && this.pointer) this.release();
    this.display(phase);
    return this.steering;
  }

  private display(phase: string) {
    const c = this.credit;
    const racing = this.raceStatus !== 'IDLE';
    const seconds = racing ? this.raceSeconds
      : c.paid ? c.seconds : this.world.canDrop() ? COIN_RULES.seconds : 0;
    const enabled = this.canMove();
    const insert = this.canInsert();
    const message = !this.world.canDrop() ? phase || t('loadingCoins')
      : racing ? t('playingRace') : c.inserting ? t('coinIn')
      : c.active ? t('playNow') : c.balance ? t('onePlay') : t('noCoins');
    const label = !c.paid && !c.balance ? t('addCoins') : t('insertCoin');
    const display = [enabled, insert, seconds, message, label, c.balance, racing].join('|');
    if (this.previousDisplay === display) return;
    this.previousDisplay = display;
    this.stick.disabled = this.drop.disabled = !enabled;
    this.slot.disabled = !insert;
    this.slot.hidden = racing;
    this.label.textContent = label;
    this.balance.textContent = String(c.balance).padStart(2, '0');
    this.timer.textContent = String(seconds).padStart(2, '0');
    this.message.textContent = message;
    this.deck.classList.toggle('urgent', enabled && seconds <= 5);
    this.deck.classList.toggle('inserting', c.inserting && !racing);
    this.deck.classList.toggle('enabled', enabled);
  }
}
