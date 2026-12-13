// A credit buys one accepted physical drop. Rapier owns everything after that.
export const COIN_RULES = { allowance: 10, seconds: 30, insertMs: 850 } as const;
const walletKey = 'fluffyland-claw:wallet:v1';
const durationMs = COIN_RULES.seconds * 1000;

type WalletStorage = () => Pick<Storage, 'getItem' | 'setItem'>;

export class CoinPlay {
  private readonly storage: WalletStorage;
  private remainingMs = 0;
  private insertMs = 0;
  private coins: number = COIN_RULES.allowance;

  constructor(storage: WalletStorage = () => window.localStorage) {
    this.storage = storage;
    try {
      const raw = storage().getItem(walletKey);
      if (!raw) return;
      const { coins, remainingMs } = JSON.parse(raw);
      if (!Number.isSafeInteger(coins) || coins < 0 || coins > COIN_RULES.allowance ||
          !Number.isFinite(remainingMs) || remainingMs < 0 || remainingMs > durationMs) return;
      this.coins = coins;
      this.remainingMs = remainingMs;
    } catch {
      // Private browsing or invalid saved data. The cabinet still works in memory.
    }
  }

  get balance() { return this.coins; }
  get inserting() { return this.insertMs > 0; }
  get paid() { return this.remainingMs > 0; }
  get active() { return this.paid && !this.inserting; }
  get seconds() { return Math.ceil(this.remainingMs / 1000); }

  save(): void {
    try {
      this.storage().setItem(walletKey, JSON.stringify({
        coins: this.coins, remainingMs: this.remainingMs,
      }));
    } catch {
      // Web Storage can be disabled or out of quota.
    }
  }

  insert(): boolean {
    if (this.paid || !this.coins) return false;
    this.coins--;
    this.remainingMs = durationMs;
    this.insertMs = COIN_RULES.insertMs;
    this.save();
    return true;
  }

  refill(): void {
    if (this.coins || this.paid) return;
    this.coins = COIN_RULES.allowance;
    this.save();
  }

  drop(tryDrop: () => boolean): boolean {
    if (!this.active || !tryDrop()) return false;
    this.remainingMs = 0;
    this.save();
    return true;
  }

  // Only advance for playable foreground time. Keep the credit if the rig is busy.
  advance(elapsedMs: number, tryDrop: () => boolean): void {
    if (!this.paid) return;
    if (this.inserting) {
      const animation = Math.min(this.insertMs, elapsedMs);
      this.insertMs -= animation;
      elapsedMs -= animation;
    }
    if (elapsedMs >= this.remainingMs) {
      this.drop(tryDrop);
      return;
    }
    const previous = this.seconds;
    this.remainingMs -= elapsedMs;
    if (previous !== this.seconds) this.save();
  }
}

export function stickInput(x: number, z: number): { x: number; z: number } {
  const distance = Math.hypot(x, z);
  const deadZone = 0.12;
  if (distance <= deadZone) return { x: 0, z: 0 };
  const speed = Math.min(1, (distance - deadZone) / (1 - deadZone));
  return { x: x / distance * speed, z: z / distance * speed };
}
