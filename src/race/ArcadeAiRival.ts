import {
  ClawPhysicsWorld,
  type ClawPhase,
  type ClawSimulationSnapshot,
} from '../physics/ClawPhysicsWorld';
import { CLAW_BOUNDS } from '../physics/PhysicsConfig';
import type { PileLayout } from '../physics/plush/PileGenerator';

export type AiDifficulty = 'normal' | 'pro';

export interface AiRivalCallbacks {
  onCapture?: (id: string, nameCn: string) => void;
  onSlip?: (id: string, nameCn: string) => void;
  onPhaseChange?: (phase: ClawPhase) => void;
  onTargetLocked?: (nameCn: string) => void;
}

/**
 * Autonomous arcade opponent powered by its OWN real 120Hz Rapier3D ClawPhysicsWorld!
 * Drives the Right Neighbor Bay with authentic gantry motion, 3-prong grabs, slips, and chute drops.
 */
export class ArcadeAiRival {
  private readonly world: ClawPhysicsWorld;
  private difficulty: AiDifficulty = 'normal';
  private active = false;
  private restockWave = 1;

  private thinkCooldownSec = 0.6;
  private targetInstanceId: string | null = null;
  private targetAimX = 0;
  private targetAimZ = -18;
  private targetHintNameCn: string | null = null;
  private rngState = 1234567;

  private readonly callbacks: AiRivalCallbacks;

  constructor(callbacks: AiRivalCallbacks = {}) {
    this.callbacks = callbacks;
    this.world = new ClawPhysicsWorld({
      onCapture: (id, nameCn) => {
        this.targetHintNameCn = null;
        callbacks.onCapture?.(id, nameCn);
      },
      onSlip: (id, nameCn) => {
        this.targetHintNameCn = null;
        callbacks.onSlip?.(id, nameCn);
      },
      onPhaseChange: (phase) => {
        if (phase === 'IDLE') {
          this.targetHintNameCn = null;
        }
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

  public resetForMatch(
    seed: number,
    difficulty: AiDifficulty,
    sharedLayout?: PileLayout | null
  ): void {
    this.difficulty = difficulty;
    this.rngState = (seed ^ 0x9e3779b9) >>> 0;
    this.restockWave = 1;
    if (sharedLayout) {
      this.world.applyLayout(sharedLayout);
    } else {
      this.world.resetWithSeed(seed);
    }
    this.targetInstanceId = null;
    this.targetHintNameCn = null;
    this.thinkCooldownSec = difficulty === 'pro' ? 1.4 : 2.1;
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

    // Auto-restock rival cabinet when < 24 plushies remain and claw is idle
    if (snap.phase === 'IDLE' && this.world.getUncapturedCount() < 24) {
      this.restockWave++;
      this.world.restockCapturedPlushies(this.rngState + this.restockWave * 97);
    }

    if (this.active && snap.phase === 'IDLE' && canStartNewDrop) {
      if (this.thinkCooldownSec > 0) {
        this.thinkCooldownSec -= dtSec;
      } else {
        if (!this.targetInstanceId) {
          this.pickNextTarget(snap);
        }

        if (this.targetInstanceId) {
          const dx = this.targetAimX - snap.clawX;
          const dz = this.targetAimZ - snap.clawZ;
          const dist = Math.hypot(dx, dz);

          if (dist <= 0.28) {
            this.world.setClawPosition(this.targetAimX, this.targetAimZ);
            this.world.triggerDrop();
            this.targetInstanceId = null;
            this.thinkCooldownSec =
              this.difficulty === 'pro'
                ? 2.1 + this.nextRand() * 0.9
                : 2.8 + this.nextRand() * 1.1;
          } else {
            const speedScale = this.difficulty === 'pro' ? 0.78 : 0.65;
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
    const exposed = this.world.getExposedPlushies(12);
    if (exposed.length === 0) return;

    // Score exposed surface plushies by reachability, exposure, height, and rarity
    const weighted = exposed.map((c) => {
      const dist = Math.hypot(c.com.x - snap.clawX, c.com.z - snap.clawZ);
      const rarityBonus =
        this.difficulty === 'pro' && c.speciesId === 'mew'
          ? 7.5
          : c.speciesId === 'gengar' || c.speciesId === 'snorlax'
            ? 2.0
            : 0;
      const clearanceBonus = c.exposure * 6.0;
      return {
        candidate: c,
        score:
          clearanceBonus +
          rarityBonus -
          dist * 0.25 +
          this.nextRand() * (this.difficulty === 'pro' ? 4.0 : 7.5),
      };
    });
    weighted.sort((a, b) => b.score - a.score);
    const chosen = weighted[0].candidate;

    // Human-like aiming jitter (tighter for pro, looser for normal)
    const errMag = this.difficulty === 'pro' ? 0.95 : 1.55;
    const angle = this.nextRand() * Math.PI * 2;
    const radius = this.nextRand() * errMag;

    this.targetInstanceId = chosen.instanceId;
    this.targetHintNameCn = chosen.nameCn;
    this.callbacks.onTargetLocked?.(chosen.nameCn);
    this.targetAimX = Math.max(
      CLAW_BOUNDS.minX,
      Math.min(CLAW_BOUNDS.maxX, chosen.com.x + Math.cos(angle) * radius)
    );
    this.targetAimZ = Math.max(
      CLAW_BOUNDS.minZ,
      Math.min(CLAW_BOUNDS.maxZ, chosen.com.z + Math.sin(angle) * radius)
    );
  }
}
