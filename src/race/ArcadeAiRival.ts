import { getLocale, t } from '../i18n';
import {
  ClawPhysicsWorld,
  type ClawPhase,
  type ClawSimulationSnapshot,
} from '../physics/ClawPhysicsWorld';
import { FLUFFYLAND_CAST } from '../scene/FluffylandPlushies';
import {
  CABINET_FLOOR_Y,
  CHUTE_CENTER_X,
  CHUTE_CENTER_Z,
  CHUTE_HALF_D,
  CHUTE_HALF_W,
  CHUTE_WALL_HEIGHT,
  CLAW_BOUNDS,
} from '../physics/PhysicsConfig';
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
 * Selects exposed surface plushies via raycast exposure, avoids buried targets,
 * and adds a chute-lip nudge strategy in 'pro' difficulty.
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
  private nudgeAttemptCount = 0;
  private recentTargetIds: string[] = [];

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
    this.world.setAutoRestockEnabled(false);
  }

  public isReady(): boolean {
    return this.world.isReady();
  }

  public getWorld(): ClawPhysicsWorld {
    return this.world;
  }

  public getNudgeAttemptCount(): number {
    return this.nudgeAttemptCount;
  }

  public getLayoutHash(): string {
    return this.world.isReady() ? this.world.getLayoutHash() : '';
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
    this.nudgeAttemptCount = 0;
    this.recentTargetIds = [];
    this.world.setAutoRestockEnabled(false);
    if (sharedLayout) {
      this.world.applyLayout(sharedLayout);
    } else {
      this.world.resetWithSeed(seed);
    }
    this.targetInstanceId = null;
    this.targetHintNameCn = null;
    this.thinkCooldownSec = difficulty === 'pro' ? 0.55 : 0.95;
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

    const phase = this.world.getPhase();

    // Staggered ceiling airdrop restock when < 24 plushies remain and claw is idle
    if (
      phase === 'IDLE' &&
      this.world.getPendingAirdropCount() === 0 &&
      this.world.getUncapturedCount() < 24
    ) {
      this.restockWave++;
      this.world.restockCapturedPlushies(
        this.rngState + this.restockWave * 97,
        { staggered: true, staggerSec: 0.2 }
      );
    }

    if (this.active && phase === 'IDLE' && canStartNewDrop) {
      if (this.thinkCooldownSec > 0) {
        this.thinkCooldownSec -= dtSec;
      } else {
        const clawPos = this.world.getClawXZ();
        if (!this.targetInstanceId) {
          this.pickNextTarget(clawPos.x, clawPos.z);
        }

        if (this.targetInstanceId) {
          const dx = this.targetAimX - clawPos.x;
          const dz = this.targetAimZ - clawPos.z;
          const dist = Math.hypot(dx, dz);

          if (dist <= 0.3) {
            this.world.setClawPosition(this.targetAimX, this.targetAimZ);
            this.world.triggerDrop();
            this.targetInstanceId = null;
            this.thinkCooldownSec =
              this.difficulty === 'pro'
                ? 1.15 + this.nextRand() * 0.65
                : 1.9 + this.nextRand() * 0.9;
          } else {
            const speedScale = this.difficulty === 'pro' ? 0.88 : 0.72;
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

  private pickNextTarget(clawX: number, clawZ: number): void {
    const exposed = this.world.getExposedPlushies(24);
    if (exposed.length === 0) return;

    const rightLipX = CHUTE_CENTER_X + CHUTE_HALF_W;
    const backLipZ = CHUTE_CENTER_Z - CHUTE_HALF_D;
    const lipMinY = CABINET_FLOOR_Y + CHUTE_WALL_HEIGHT - 1.2;

    // Score exposed surface plushies by exposure, height, distance, rarity, and pro chute-lip nudge opportunities
    const weighted = exposed.map((c) => {
      const dist = Math.hypot(c.com.x - clawX, c.com.z - clawZ);
      const recentPenalty = this.recentTargetIds.includes(c.instanceId)
        ? 4.5
        : 0;

      // Detect perched plushies right along the acrylic chute guard lip for pro nudge shots!
      const nearRightLip =
        c.com.x >= rightLipX - 0.5 &&
        c.com.x <= rightLipX + 2.6 &&
        c.com.z >= backLipZ - 0.4 &&
        c.com.z <= CHUTE_CENTER_Z + CHUTE_HALF_D + 0.5 &&
        c.topY >= lipMinY;
      const nearBackLip =
        c.com.z >= backLipZ - 2.6 &&
        c.com.z <= backLipZ + 0.5 &&
        c.com.x >= CHUTE_CENTER_X - CHUTE_HALF_W - 0.4 &&
        c.com.x <= rightLipX + 0.5 &&
        c.topY >= lipMinY;

      let nudgeOffsetX = 0;
      let nudgeOffsetZ = 0;
      let isLipNudge = false;
      if (this.difficulty === 'pro' && (nearRightLip || nearBackLip)) {
        isLipNudge = true;
        if (nearRightLip) {
          // Aim slightly on the pit side of the plushie to tip/nudge it over the right acrylic guard
          nudgeOffsetX = 1.15;
        } else {
          // Aim slightly behind to tip/nudge it forward over the rear acrylic guard
          nudgeOffsetZ = -1.15;
        }
      }

      const rarityBonus =
        this.difficulty === 'pro'
          ? c.speciesId === 'nebula_unicorn'
            ? 7.5
            : c.speciesId === 'caramel_capybara'
              ? -2.8
              : c.speciesId === 'blueberry_redpanda'
                ? -0.8
                : 1.2
          : c.speciesId === 'caramel_capybara'
            ? -1.2
            : 0;

      const lipNudgeBonus = isLipNudge ? 5.5 : 0;
      const clearanceBonus = c.exposure * 7.5 + (c.topY - CABINET_FLOOR_Y) * 0.4;
      const randJitter =
        this.nextRand() * (this.difficulty === 'pro' ? 2.6 : 6.2);

      return {
        candidate: c,
        isLipNudge,
        nudgeOffsetX,
        nudgeOffsetZ,
        score:
          clearanceBonus +
          rarityBonus +
          lipNudgeBonus -
          recentPenalty -
          dist * 0.16 +
          randJitter,
      };
    });

    weighted.sort((a, b) => b.score - a.score);
    const pick = weighted[0];
    const chosen = pick.candidate;

    if (pick.isLipNudge) {
      this.nudgeAttemptCount++;
    }

    // Track last 3 targets so AI naturally rotates across the pile instead of looping on one wedged plush
    this.recentTargetIds.push(chosen.instanceId);
    if (this.recentTargetIds.length > 3) {
      this.recentTargetIds.shift();
    }

    // Human-like aiming jitter (tighter for pro, broader for normal)
    const errMag = this.difficulty === 'pro' ? 0.82 : 1.82;
    const angle = this.nextRand() * Math.PI * 2;
    const radius = this.nextRand() * errMag;

    this.targetInstanceId = chosen.instanceId;
    const meta = FLUFFYLAND_CAST.find((m) => m.id === chosen.speciesId);
    const localizedName = meta
      ? getLocale() === 'zh'
        ? meta.nameCn
        : meta.nameEn
      : chosen.nameCn;
    this.targetHintNameCn = pick.isLipNudge
      ? t('raceAiNudgeSuffix', { name: localizedName })
      : localizedName;
    this.callbacks.onTargetLocked?.(this.targetHintNameCn);

    const rawAimX = chosen.com.x + pick.nudgeOffsetX + Math.cos(angle) * radius;
    const rawAimZ = chosen.com.z + pick.nudgeOffsetZ + Math.sin(angle) * radius;
    this.targetAimX = Math.max(
      CLAW_BOUNDS.minX,
      Math.min(CLAW_BOUNDS.maxX, rawAimX)
    );
    this.targetAimZ = Math.max(
      CLAW_BOUNDS.minZ,
      Math.min(CLAW_BOUNDS.maxZ, rawAimZ)
    );
  }
}
