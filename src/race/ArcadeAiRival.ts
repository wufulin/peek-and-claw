import {
  ClawPhysicsWorld,
  type ClawPhase,
  type ClawSimulationSnapshot,
} from '../physics/ClawPhysicsWorld';
import { MAIN_PLUSH_SPECS } from '../scene/PokemonThemeCabinet';

export type AiDifficulty = 'normal' | 'pro';

export interface AiRivalCallbacks {
  onCapture?: (id: string, nameCn: string) => void;
  onSlip?: (id: string, nameCn: string) => void;
  onPhaseChange?: (phase: ClawPhase) => void;
}

/**
 * Autonomous arcade opponent powered by its OWN real 60Hz Rapier3D ClawPhysicsWorld!
 * Drives the Right Neighbor Bay with authentic gantry motion, 3-prong grabs, slips, and chute drops.
 */
export class ArcadeAiRival {
  private readonly world: ClawPhysicsWorld;
  private difficulty: AiDifficulty = 'normal';
  private active = false;
  private restockWave = 1;

  private thinkCooldownSec = 0.6;
  private targetPlushId: string | null = null;
  private targetAimX = 0;
  private targetAimZ = -18;
  private targetHintNameCn: string | null = null;
  private rngState = 1234567;

  constructor(callbacks: AiRivalCallbacks = {}) {
    this.world = new ClawPhysicsWorld(MAIN_PLUSH_SPECS, {
      onCapture: (id, nameCn) => {
        callbacks.onCapture?.(id, nameCn);
      },
      onSlip: (id, nameCn) => {
        callbacks.onSlip?.(id, nameCn);
      },
      onPhaseChange: (phase) => {
        callbacks.onPhaseChange?.(phase);
      },
    });
  }

  public async init(): Promise<void> {
    await this.world.init();
  }

  public isReady(): boolean {
    return this.world.isReady();
  }

  private nextRand(): number {
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  public resetForMatch(seed: number, difficulty: AiDifficulty): void {
    this.difficulty = difficulty;
    this.rngState = (seed ^ 0x9e3779b9) >>> 0;
    this.restockWave = 1;
    this.world.resetWithSeed(seed);
    this.targetPlushId = null;
    this.targetHintNameCn = null;
    this.thinkCooldownSec = difficulty === 'pro' ? 0.35 : 0.75;
    this.active = false;
  }

  public setActive(active: boolean): void {
    this.active = active;
  }

  public getTargetHintNameCn(): string | null {
    return this.targetHintNameCn;
  }

  public getSnapshot(): ClawSimulationSnapshot | null {
    return this.world.isReady() ? this.world.getSnapshot() : null;
  }

  public step(dtSec: number, elapsedSec: number, canStartNewDrop: boolean): void {
    if (!this.world.isReady()) return;

    const snap = this.world.getSnapshot();

    // Auto-restock rival cabinet when <= 3 plushies remain and claw is idle
    if (snap.phase === 'IDLE' && this.world.getUncapturedCount() <= 3) {
      this.restockWave++;
      this.world.restockCapturedPlushies(this.rngState + this.restockWave * 97);
    }

    if (this.active && snap.phase === 'IDLE' && canStartNewDrop) {
      if (this.thinkCooldownSec > 0) {
        this.thinkCooldownSec -= dtSec;
      } else {
        if (!this.targetPlushId) {
          this.pickNextTarget(snap);
        }

        if (this.targetPlushId) {
          const dx = this.targetAimX - snap.clawX;
          const dz = this.targetAimZ - snap.clawZ;
          const dist = Math.hypot(dx, dz);

          if (dist <= 0.28) {
            this.world.setClawPosition(this.targetAimX, this.targetAimZ);
            this.world.triggerDrop();
            this.targetPlushId = null;
            this.thinkCooldownSec =
              this.difficulty === 'pro'
                ? 0.32 + this.nextRand() * 0.32
                : 0.68 + this.nextRand() * 0.55;
          } else {
            const speedScale = this.difficulty === 'pro' ? 0.96 : 0.82;
            const ix =
              Math.abs(dx) > 0.14 ? Math.sign(dx) * speedScale : dx * 2.5;
            const iz =
              Math.abs(dz) > 0.14 ? Math.sign(dz) * speedScale : dz * 2.5;
            this.world.moveGantry(ix, iz, dtSec);
          }
        }
      }
    }

    this.world.step(dtSec, elapsedSec);
  }

  private pickNextTarget(snap: ClawSimulationSnapshot): void {
    const candidates = snap.plushStates.filter(
      (p) => !p.captured && p.speed < 2.5 && p.pos.y > -12.0
    );
    if (candidates.length === 0) return;

    // Mix nearest reachable front/mid plushies with occasional bold Mew/rare picks
    const weighted = candidates.map((c) => {
      const dist = Math.hypot(c.pos.x - snap.clawX, c.pos.z - snap.clawZ);
      const bonus =
        this.difficulty === 'pro' && c.id === 'mew'
          ? 6
          : c.pos.z > -22
            ? 3
            : 0;
      return {
        plush: c,
        score: -dist * 0.35 + bonus + this.nextRand() * 8.5,
      };
    });
    weighted.sort((a, b) => b.score - a.score);
    const chosen = weighted[0].plush;

    // Human-like aiming jitter: occasional off-center slips keep the match exciting & realistic!
    const errMag = this.difficulty === 'pro' ? 0.36 : 0.68;
    const angle = this.nextRand() * Math.PI * 2;
    const radius = this.nextRand() * errMag;

    this.targetPlushId = chosen.id;
    this.targetHintNameCn = chosen.nameCn;
    this.targetAimX = Math.max(
      -10.0,
      Math.min(10.0, chosen.pos.x + Math.cos(angle) * radius)
    );
    this.targetAimZ = Math.max(
      -30.6,
      Math.min(-4.6, chosen.pos.z + Math.sin(angle) * radius)
    );
  }
}
