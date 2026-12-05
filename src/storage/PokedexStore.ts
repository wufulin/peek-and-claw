import { POKEMON_CAST } from '../scene/PokemonPlushies';

export interface PokedexEntryRecord {
  id: string;
  count: number;
  firstCaughtAt: number;
  lastCaughtAt: number;
}

export interface PokedexState {
  entries: Record<string, PokedexEntryRecord>;
  totalCatches: number;
}

export interface CaptureRecordResult {
  isNew: boolean;
  count: number;
  uniqueCount: number;
  totalCast: number;
  totalCatches: number;
}

const STORAGE_KEY = 'peek-and-claw:pokedex:v1';

/**
 * Persistent localStorage Pokédex collection store.
 * Tracks unique unlocked Pokémon plushies, catch counts, and timestamps across reloads.
 */
export class PokedexStore {
  private state: PokedexState;
  private readonly listeners = new Set<() => void>();

  constructor() {
    this.state = this.load();
  }

  private load(): PokedexState {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { entries: {}, totalCatches: 0 };
      const parsed = JSON.parse(raw) as Partial<PokedexState>;
      return {
        entries: parsed.entries ?? {},
        totalCatches: parsed.totalCatches ?? 0,
      };
    } catch {
      return { entries: {}, totalCatches: 0 };
    }
  }

  private save(): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    for (const fn of this.listeners) fn();
  }

  public recordCapture(id: string): CaptureRecordResult {
    const now = Date.now();
    const existing = this.state.entries[id];
    const isNew = !existing;
    if (existing) {
      existing.count += 1;
      existing.lastCaughtAt = now;
    } else {
      this.state.entries[id] = {
        id,
        count: 1,
        firstCaughtAt: now,
        lastCaughtAt: now,
      };
    }
    this.state.totalCatches += 1;
    this.save();
    this.notify();

    return {
      isNew,
      count: this.state.entries[id].count,
      uniqueCount: this.getUniqueCount(),
      totalCast: POKEMON_CAST.length,
      totalCatches: this.state.totalCatches,
    };
  }

  public getEntry(id: string): PokedexEntryRecord | null {
    return this.state.entries[id] ?? null;
  }

  public getUniqueCount(): number {
    return Object.keys(this.state.entries).length;
  }

  public getTotalCatches(): number {
    return this.state.totalCatches;
  }

  public getSnapshot(): {
    entries: Record<string, PokedexEntryRecord>;
    uniqueCount: number;
    totalCast: number;
    totalCatches: number;
  } {
    return {
      entries: { ...this.state.entries },
      uniqueCount: this.getUniqueCount(),
      totalCast: POKEMON_CAST.length,
      totalCatches: this.state.totalCatches,
    };
  }

  public clearAll(): void {
    this.state = { entries: {}, totalCatches: 0 };
    this.save();
    this.notify();
  }
}
