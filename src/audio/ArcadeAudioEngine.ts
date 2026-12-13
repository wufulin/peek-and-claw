import { getLocale } from '../i18n';
import type { PlushRarity } from '../scene/FluffylandPlushies';

export type BgmTrackId = 'retro-8bit' | 'sunny-toybox' | 'ufo-kawaii';

export interface BgmTrackMeta {
  id: BgmTrackId;
  blindCode: 'A' | 'B' | 'C';
  blindTitle: string;
  blindTitleEn: string;
  revealedTitle: string;
  revealedSubtitle: string;
  revealedSubtitleEn: string;
  bpm: number;
  vinylAccent: string;
}

export const BGM_TRACKS: BgmTrackMeta[] = [
  {
    id: 'retro-8bit',
    blindCode: 'A',
    blindTitle: '候选黑胶 A',
    blindTitleEn: 'Mystery Vinyl A',
    revealedTitle: 'Warm Plush 8-bit',
    revealedSubtitle: '复古掌机 8-bit 暖绒像素风',
    revealedSubtitleEn: 'Cozy retro handheld 8-bit chiptune',
    bpm: 126,
    vinylAccent: '#e69464',
  },
  {
    id: 'sunny-toybox',
    blindCode: 'B',
    blindTitle: '候选黑胶 B',
    blindTitleEn: 'Mystery Vinyl B',
    revealedTitle: 'Sunny Toybox',
    revealedSubtitle: '轻快晴空木琴八音盒风',
    revealedSubtitleEn: 'Breezy marimba & glockenspiel music box',
    bpm: 106,
    vinylAccent: '#eb8ca4',
  },
  {
    id: 'ufo-kawaii',
    blindCode: 'C',
    blindTitle: '候选黑胶 C',
    blindTitleEn: 'Mystery Vinyl C',
    revealedTitle: 'Fluffyland Arcade',
    revealedSubtitle: '日系绒绒屋电玩城轻快电子风',
    revealedSubtitleEn: 'Upbeat Japanese UFO-catcher synth pop',
    bpm: 132,
    vinylAccent: '#f0c259',
  },
];

export interface AudioSettings {
  trackId: BgmTrackId;
  bgmPlaying: boolean;
  muted: boolean;
  bgmVolume: number;
  sfxVolume: number;
  voiceEnabled: boolean;
  stylesRevealed: boolean;
}

const STORAGE_KEY = 'peek-and-claw:audio:v1';

const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  trackId: 'ufo-kawaii',
  bgmPlaying: true,
  muted: false,
  bgmVolume: 0.42,
  sfxVolume: 0.72,
  voiceEnabled: true,
  stylesRevealed: false,
};

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

interface TrackPattern {
  bpm: number;
  /** 32 eighth-note steps (MIDI note numbers, 0 = rest) */
  lead: number[];
  bass: number[];
  chords: number[][];
  leadWave: OscillatorType;
  bassWave: OscillatorType;
  leadCutoff: number;
  sparkleBell?: boolean;
}

// Three distinct, joyful, loop-seamless 32-step (4-bar) boutique arcade arrangements
const TRACK_PATTERNS: Record<BgmTrackId, TrackPattern> = {
  // Track A: Warm Plush 8-bit (C Major joyful retro chip adventure)
  'retro-8bit': {
    bpm: 126,
    leadWave: 'square',
    bassWave: 'triangle',
    leadCutoff: 2300,
    lead: [
      72, 0, 76, 79, 84, 0, 79, 76,
      74, 0, 77, 81, 79, 0, 74, 0,
      76, 0, 79, 84, 86, 84, 81, 79,
      77, 76, 74, 72, 74, 0, 79, 0,
    ],
    bass: [
      48, 0, 55, 0, 48, 0, 55, 0,
      50, 0, 57, 0, 55, 0, 50, 0,
      52, 0, 59, 0, 57, 0, 52, 0,
      53, 0, 55, 0, 48, 55, 48, 0,
    ],
    chords: [
      [60, 64, 67],
      [62, 65, 69],
      [64, 67, 72],
      [65, 69, 72],
    ],
  },

  // Track B: Sunny Toybox (F Major cozy wooden marimba & glockenspiel waltz-feel)
  'sunny-toybox': {
    bpm: 106,
    leadWave: 'sine',
    bassWave: 'sine',
    leadCutoff: 3800,
    sparkleBell: true,
    lead: [
      77, 0, 81, 0, 84, 0, 81, 77,
      79, 0, 81, 79, 76, 0, 72, 0,
      74, 0, 77, 81, 86, 0, 84, 81,
      79, 0, 77, 76, 77, 0, 0, 0,
    ],
    bass: [
      53, 0, 0, 60, 53, 0, 0, 60,
      55, 0, 0, 62, 52, 0, 0, 59,
      50, 0, 0, 57, 58, 0, 0, 65,
      55, 0, 60, 0, 53, 0, 60, 0,
    ],
    chords: [
      [65, 69, 72],
      [67, 70, 74],
      [62, 65, 69],
      [65, 69, 72],
    ],
  },

  // Track C: UFO Kawaii Arcade (G Major bouncy Japanese claw arcade synth-pop!)
  'ufo-kawaii': {
    bpm: 132,
    leadWave: 'triangle',
    bassWave: 'sawtooth',
    leadCutoff: 3400,
    sparkleBell: true,
    lead: [
      79, 83, 86, 0, 84, 83, 79, 0,
      81, 83, 84, 86, 83, 0, 79, 0,
      86, 88, 91, 0, 88, 86, 83, 79,
      81, 0, 84, 83, 79, 0, 86, 0,
    ],
    bass: [
      43, 55, 43, 55, 48, 60, 48, 60,
      45, 57, 50, 62, 43, 55, 47, 59,
      48, 60, 48, 60, 47, 59, 52, 64,
      45, 57, 50, 62, 43, 55, 43, 0,
    ],
    chords: [
      [67, 71, 74],
      [69, 72, 76],
      [72, 76, 79],
      [67, 71, 74],
    ],
  },
};

/**
 * Pure Web Audio API synthesis engine providing:
 * - 3 distinct selectable BGM tracks (with blind vinyl tasting support)
 * - Tactile mechanical & physical arcade SFX (motor hum, winch drop/lift, prong click, slip, fanfare)
 * - Optional Chinese TTS voice celebration on plushie captures
 */
export class ArcadeAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;

  // Continuous subtle gantry motor hum nodes
  private motorOsc: OscillatorNode | null = null;
  private motorGain: GainNode | null = null;
  private motorActive = false;

  // Lookahead BGM scheduler
  private schedulerId: number | null = null;
  private nextNoteTime = 0;
  private currentStep = 0;
  private settings: AudioSettings;
  private readonly listeners = new Set<() => void>();

  constructor() {
    this.settings = this.loadSettings();
  }

  private loadSettings(): AudioSettings {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_AUDIO_SETTINGS };
      const parsed = JSON.parse(raw) as Partial<AudioSettings>;
      return {
        ...DEFAULT_AUDIO_SETTINGS,
        ...parsed,
      };
    } catch {
      return { ...DEFAULT_AUDIO_SETTINGS };
    }
  }

  private saveSettings(): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // Ignore storage quota / private mode failures
    }
  }

  public getSettings(): AudioSettings {
    return { ...this.settings };
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    for (const fn of this.listeners) fn();
  }

  /**
   * Lazily unlocks Web Audio context on first user gesture.
   */
  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();

      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;

      this.masterGain = this.ctx.createGain();
      this.bgmGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();

      this.bgmGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.masterGain.connect(compressor);
      compressor.connect(this.ctx.destination);

      this.applyGainSettings();
      this.initMotorHum();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    if (this.settings.bgmPlaying && !this.settings.muted) {
      this.startScheduler();
    }
  }

  private initMotorHum(): void {
    if (!this.ctx || !this.sfxGain) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 138;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 260;
    filter.Q.value = 2.4;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.0001;

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start();

    this.motorOsc = osc;
    this.motorGain = gain;
  }

  private applyGainSettings(): void {
    if (!this.ctx || !this.masterGain || !this.bgmGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(
      this.settings.muted ? 0.0 : 1.0,
      now,
      0.02
    );
    this.bgmGain.gain.setTargetAtTime(
      this.settings.bgmPlaying ? this.settings.bgmVolume : 0.0,
      now,
      0.04
    );
    this.sfxGain.gain.setTargetAtTime(this.settings.sfxVolume, now, 0.02);
  }

  public selectTrack(trackId: BgmTrackId): void {
    this.settings.trackId = trackId;
    this.settings.bgmPlaying = true;
    this.settings.muted = false;
    this.currentStep = 0;
    this.saveSettings();
    this.unlock();
    this.applyGainSettings();
    this.startScheduler();
    this.playUiClick();
    this.notify();
  }

  public toggleBgmPlaying(): void {
    this.settings.bgmPlaying = !this.settings.bgmPlaying;
    this.saveSettings();
    this.unlock();
    this.applyGainSettings();
    if (this.settings.bgmPlaying && !this.settings.muted) {
      this.startScheduler();
    } else {
      this.stopScheduler();
    }
    this.notify();
  }

  public toggleMute(): void {
    this.settings.muted = !this.settings.muted;
    this.saveSettings();
    this.applyGainSettings();
    if (this.settings.muted) {
      this.stopScheduler();
      this.cancelSpeech();
    } else if (this.settings.bgmPlaying) {
      this.unlock();
      this.startScheduler();
    }
    this.notify();
  }

  public setBgmVolume(vol: number): void {
    this.settings.bgmVolume = Math.max(0, Math.min(1, vol));
    this.saveSettings();
    this.applyGainSettings();
    this.notify();
  }

  public setSfxVolume(vol: number): void {
    this.settings.sfxVolume = Math.max(0, Math.min(1, vol));
    this.saveSettings();
    this.applyGainSettings();
    this.notify();
  }

  public setVoiceEnabled(enabled: boolean): void {
    this.settings.voiceEnabled = enabled;
    if (!enabled) this.cancelSpeech();
    this.saveSettings();
    this.notify();
  }

  public setStylesRevealed(revealed: boolean): void {
    this.settings.stylesRevealed = revealed;
    this.saveSettings();
    this.notify();
  }

  private startScheduler(): void {
    if (!this.ctx || this.schedulerId !== null) return;
    this.nextNoteTime = this.ctx.currentTime + 0.05;
    this.schedulerId = window.setInterval(() => this.scheduleAhead(), 35);
  }

  private stopScheduler(): void {
    if (this.schedulerId !== null) {
      window.clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
  }

  private scheduleAhead(): void {
    if (
      !this.ctx ||
      !this.bgmGain ||
      !this.settings.bgmPlaying ||
      this.settings.muted ||
      this.ctx.state !== 'running'
    ) {
      return;
    }
    const pattern = TRACK_PATTERNS[this.settings.trackId];
    const stepDuration = 60 / pattern.bpm / 2; // 8th-note grid

    while (this.nextNoteTime < this.ctx.currentTime + 0.14) {
      this.scheduleStep(pattern, this.currentStep, this.nextNoteTime, stepDuration);
      this.nextNoteTime += stepDuration;
      this.currentStep = (this.currentStep + 1) % 32;
    }
  }

  private scheduleStep(
    pattern: TrackPattern,
    step: number,
    time: number,
    dur: number
  ): void {
    if (!this.ctx || !this.bgmGain) return;

    // 1) Lead melody note
    const leadMidi = pattern.lead[step];
    if (leadMidi > 0) {
      this.playSynthNote(
        midiToFreq(leadMidi),
        time,
        dur * 0.85,
        pattern.leadWave,
        0.13,
        pattern.leadCutoff,
        this.bgmGain
      );
      if (pattern.sparkleBell) {
        // Shimmering upper harmonic chime for kawaii/toybox sweetness
        this.playSynthNote(
          midiToFreq(leadMidi + 12),
          time,
          dur * 0.55,
          'sine',
          0.045,
          5200,
          this.bgmGain
        );
      }
    }

    // 2) Bassline groove
    const bassMidi = pattern.bass[step];
    if (bassMidi > 0) {
      this.playSynthNote(
        midiToFreq(bassMidi),
        time,
        dur * 0.78,
        pattern.bassWave,
        pattern.bassWave === 'sawtooth' ? 0.075 : 0.14,
        620,
        this.bgmGain
      );
    }

    // 3) Soft off-beat chord stab (every 2 steps)
    if (step % 4 === 2) {
      const barIdx = Math.floor(step / 8) % pattern.chords.length;
      const chord = pattern.chords[barIdx];
      for (const note of chord) {
        this.playSynthNote(
          midiToFreq(note),
          time,
          dur * 0.9,
          'triangle',
          0.032,
          1800,
          this.bgmGain
        );
      }
    }

    // 4) Crisp light percussion groove
    if (this.settings.trackId !== 'sunny-toybox') {
      if (step % 4 === 0) {
        this.playSoftKick(time, this.bgmGain);
      } else if (step % 2 === 1) {
        this.playSoftHiHat(time, this.bgmGain);
      }
    }
  }

  private playSynthNote(
    freq: number,
    time: number,
    dur: number,
    wave: OscillatorType,
    peakGain: number,
    cutoffHz: number,
    dest: AudioNode
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, time);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, time);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(peakGain, time + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, time + Math.max(0.04, dur));

    osc.connect(filter);
    filter.connect(env);
    env.connect(dest);

    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private playSoftKick(time: number, dest: AudioNode): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(128, time);
    osc.frequency.exponentialRampToValueAtTime(48, time + 0.08);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.14, time);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.1);

    osc.connect(env);
    env.connect(dest);
    osc.start(time);
    osc.stop(time + 0.11);
  }

  private playSoftHiHat(time: number, dest: AudioNode): void {
    if (!this.ctx) return;
    const len = Math.floor(this.ctx.sampleRate * 0.03);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6200;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.032, time);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.028);

    src.connect(hp);
    hp.connect(env);
    env.connect(dest);
    src.start(time);
  }

  // ==================== TACTILE ARCADE SFX ====================

  public setGantryMoving(active: boolean): void {
    if (active === this.motorActive) return;
    this.motorActive = active;
    if (!this.ctx || !this.motorGain || !this.motorOsc) return;
    const now = this.ctx.currentTime;
    const target = active && !this.settings.muted ? 0.048 : 0.0001;
    this.motorGain.gain.setTargetAtTime(target, now, 0.035);
    this.motorOsc.frequency.setTargetAtTime(active ? 152 : 128, now, 0.05);
  }

  public playUiClick(): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    this.playSynthNote(780, now, 0.055, 'sine', 0.14, 4200, this.sfxGain);
    this.playSynthNote(1160, now + 0.02, 0.05, 'sine', 0.08, 5200, this.sfxGain);
  }

  public playCoin(): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    this.playSynthNote(1800, now, 0.12, 'triangle', 0.1, 6000, this.sfxGain);
    this.playSynthNote(2460, now + 0.075, 0.22, 'sine', 0.14, 7000, this.sfxGain);
    this.playSynthNote(380, now + 0.16, 0.07, 'triangle', 0.18, 1200, this.sfxGain);
  }

  public playClawDrop(): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    // Crisp arcade button thump
    this.playSynthNote(260, now, 0.08, 'triangle', 0.22, 1200, this.sfxGain);
    this.playSynthNote(520, now + 0.03, 0.09, 'sine', 0.16, 2600, this.sfxGain);

    // Smooth winch descend pitch glide
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(460, now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.55);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now + 0.08);
    env.gain.linearRampToValueAtTime(0.09, now + 0.14);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);

    osc.connect(env);
    env.connect(this.sfxGain);
    osc.start(now + 0.08);
    osc.stop(now + 0.6);
  }

  public playProngClose(): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    // Double mechanical servo snap
    this.playSynthNote(820, now, 0.05, 'square', 0.09, 2000, this.sfxGain);
    this.playSynthNote(420, now + 0.07, 0.09, 'triangle', 0.16, 1500, this.sfxGain);
  }

  public playClawLift(): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.45);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.085, now + 0.06);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);

    osc.connect(env);
    env.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.5);
  }

  public playClawRelease(): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    this.playSynthNote(980, now, 0.06, 'sine', 0.12, 4200, this.sfxGain);
    this.playSynthNote(640, now + 0.04, 0.1, 'triangle', 0.11, 2200, this.sfxGain);
  }

  public playSlipSigh(): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    // Cute playful descending 3-note arcade slip slide
    const notes = [520, 440, 310];
    notes.forEach((f, i) => {
      this.playSynthNote(
        f,
        now + i * 0.11,
        0.13,
        'triangle',
        0.15,
        1800,
        this.sfxGain!
      );
    });
  }

  public playCaptureFanfare(rarity: PlushRarity): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;

    // Joyful arcade celebratory arpeggio fanfare!
    const fanfare =
      rarity === 'legendary'
        ? [72, 76, 79, 84, 88, 91, 96]
        : rarity === 'rare'
          ? [72, 76, 79, 84, 88, 91]
          : [72, 76, 79, 84];

    fanfare.forEach((midi, idx) => {
      const t = now + idx * 0.085;
      const isLast = idx === fanfare.length - 1;
      const dur = isLast ? 0.65 : 0.14;
      this.playSynthNote(
        midiToFreq(midi),
        t,
        dur,
        'triangle',
        0.2,
        4800,
        this.sfxGain!
      );
      this.playSynthNote(
        midiToFreq(midi + 12),
        t,
        dur * 0.8,
        'sine',
        0.09,
        6200,
        this.sfxGain!
      );
    });
  }

  public playCountdownTick(isGo = false): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    if (isGo) {
      this.playSynthNote(783.99, now, 0.28, 'triangle', 0.22, 4600, this.sfxGain);
      this.playSynthNote(1046.5, now + 0.04, 0.36, 'sine', 0.18, 5600, this.sfxGain);
    } else {
      this.playSynthNote(523.25, now, 0.14, 'triangle', 0.18, 3600, this.sfxGain);
    }
  }

  public playRivalScoreAlert(): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    this.playSynthNote(587.33, now, 0.1, 'sine', 0.12, 3200, this.sfxGain);
    this.playSynthNote(783.99, now + 0.09, 0.18, 'triangle', 0.14, 3800, this.sfxGain);
  }

  /**
   * Impulse-driven physical collision SFX (Phase 3):
   * - 'plush-plush': soft muffled cotton thud ("噗") scaled by impact impulse
   * - 'plush-cabinet': crisp hollow acrylic/metal tap scaled by impact impulse
   */
  public playCollisionSfx(
    kind: 'plush-plush' | 'plush-cabinet',
    impulseMag: number
  ): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const intensity = Math.max(0.08, Math.min(1.0, (impulseMag - 1.5) / 28.0));

    if (kind === 'plush-plush') {
      // Soft muffled low-frequency cotton thud
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const env = this.ctx.createGain();
      osc.type = 'sine';
      const startFreq = 128 + intensity * 42 + (Math.random() - 0.5) * 18;
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.085);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(340 + intensity * 180, now);

      const peakGain = 0.04 + intensity * 0.13;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peakGain, now + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);

      osc.connect(filter);
      filter.connect(env);
      env.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.1);
    } else {
      // Light acrylic guard / cabinet wall tap
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const env = this.ctx.createGain();
      osc.type = 'triangle';
      const baseFreq = 560 + intensity * 240 + (Math.random() - 0.5) * 60;
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.62, now + 0.055);

      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1100 + intensity * 550, now);
      filter.Q.setValueAtTime(2.4, now);

      const peakGain = 0.03 + intensity * 0.11;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peakGain, now + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.068);

      osc.connect(filter);
      filter.connect(env);
      env.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.075);
    }
  }

  public speakCapture(text: string): void {
    if (!this.settings.voiceEnabled || this.settings.muted) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      const locale = getLocale();
      const targetLangPrefix = locale === 'zh' ? 'zh' : 'en';
      utter.lang = locale === 'zh' ? 'zh-CN' : 'en-US';
      utter.rate = locale === 'zh' ? 1.08 : 1.04;
      utter.pitch = 1.1;
      utter.volume = Math.min(1, Math.max(0.2, this.settings.sfxVolume));
      const voices = window.speechSynthesis.getVoices();
      const preferredVoice =
        voices.find(
          (v) => v.lang.toLowerCase().startsWith(targetLangPrefix) && v.localService
        ) ?? voices.find((v) => v.lang.toLowerCase().startsWith(targetLangPrefix));
      if (preferredVoice) utter.voice = preferredVoice;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore unsupported TTS environments
    }
  }

  public cancelSpeech(): void {
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // Ignore
    }
  }
}
