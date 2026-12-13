import {
  CABINET_DEPTH, CABINET_FLOOR_Y, CABINET_HALF_W, CABINET_HEIGHT, GRIP_PRESETS, OPENING_DISPLAY,
  type GripPresetId, type PlushSpeciesId,
} from '../physics/PhysicsConfig';
import {
  buildCanonicalInstanceSpecs, computeLayoutHash, type PileLayout, type PileLayoutInstance,
} from '../physics/plush/PileGenerator';
import { CATALOG_HASH } from '../physics/plush/PlushCatalog';
import type { RaceDurationSec } from '../race/RaceController';
import { FLUFFYLAND_CAST } from '../scene/FluffylandPlushies';
import type { Locale } from '../i18n';

export type Challenge = { grip: GripPresetId } & (
  | { kind: 'solo'; layout: PileLayout | null; target: PlushSpeciesId }
  | { kind: 'race'; layout: PileLayout; score: number; seconds: RaceDurationSec; laser: boolean }
);

// Seven signed 16-bit values per toy, in catalogue order. A full 92-toy
// challenge fits in a 2 KB link. The standard opening needs no pose data.
const roster = buildCanonicalInstanceSpecs();
const byteCount = roster.length * 14;
const positionScale = 100;
// An odd number of subdivisions keeps the 0.005 layout-hash rounding boundaries.
const rotationScale = 200 * 161;

function pack(layout: PileLayout): string {
  const byId = new Map(layout.instances.map(i => [i.instanceId, i]));
  const bytes = new Uint8Array(byteCount);
  const view = new DataView(bytes.buffer);
  let offset = 0;
  for (const { instanceId } of roster) {
    const { p, q } = byId.get(instanceId)!;
    for (const value of p) {
      view.setInt16(offset, Math.round(value * positionScale));
      offset += 2;
    }
    for (const value of q) {
      view.setInt16(offset, Math.round(value * rotationScale));
      offset += 2;
    }
  }
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function unpack(value: string, seed: number): PileLayout | null {
  if (value.length !== Math.ceil(byteCount * 4 / 3) || !/^[a-zA-Z0-9_-]+$/.test(value)) return null;
  const raw = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
  const view = new DataView(Uint8Array.from(raw, c => c.charCodeAt(0)).buffer);
  const instances: PileLayoutInstance[] = [];
  let offset = 0;
  function next(scale: number) {
    const value = view.getInt16(offset) / scale;
    offset += 2;
    return value;
  }
  for (const { instanceId, speciesId } of roster) {
    const x = next(positionScale), y = next(positionScale), z = next(positionScale);
    const q: PileLayoutInstance['q'] = [
      next(rotationScale), next(rotationScale), next(rotationScale), next(rotationScale),
    ];
    if (Math.abs(x) > CABINET_HALF_W || y < CABINET_FLOOR_Y || y > CABINET_FLOOR_Y + CABINET_HEIGHT ||
        z < -CABINET_DEPTH || z > 0 || Math.abs(Math.hypot(...q) - 1) > 0.0001) return null;
    instances.push({ instanceId, speciesId, p: [x, y, z], q });
  }
  return { version: 1, seed, catalogHash: CATALOG_HASH, instances, layoutHash: computeLayoutHash(instances) };
}

export function challengeUrl(page: URL, game: Challenge, locale: Locale, cardRevision: string): URL {
  // Never forward an existing room, nickname, camera selection or debug flags.
  const url = new URL(page.pathname, page.origin);
  const params = url.searchParams;
  params.set('challenge', game.kind);
  params.set('card', cardRevision);
  params.set('grip', game.grip);
  params.set('seed', String(game.layout?.seed ?? OPENING_DISPLAY.seed));
  params.set('lang', locale);
  params.set('source', 'drag');
  if (game.kind === 'race') {
    params.set('score', String(game.score));
    params.set('seconds', String(game.seconds));
    params.set('laser', game.laser ? '1' : '0');
  } else {
    params.set('target', game.target);
  }
  if (game.layout) {
    params.set('catalog', CATALOG_HASH);
    params.set('pile', pack(game.layout));

  }
  return url;
}

export function readChallenge(params: URLSearchParams): Challenge | null {
  if (params.has('room')) return null;
  const kind = params.get('challenge');
  const rawSeed = params.get('seed');
  const grip = params.get('grip');
  if (!rawSeed || !/^\d{1,10}$/.test(rawSeed) || Number(rawSeed) > 0xffffffff ||
      !grip || !Object.hasOwn(GRIP_PRESETS, grip)) return null;
  const seed = Number(rawSeed);
  const preset = GRIP_PRESETS[grip as GripPresetId].id;
  let layout = null;
  if (params.has('pile') || params.has('catalog')) {
    if (params.get('catalog') !== CATALOG_HASH) return null;
    layout = unpack(params.get('pile') ?? '', seed);
    if (!layout) return null;
  }
  if (kind === 'race') {
    const score = params.get('score');
    const seconds = Number(params.get('seconds'));
    const laser = params.get('laser');
    if (!layout || !score || !/^\d{1,3}$/.test(score) || (laser !== '0' && laser !== '1') ||
        (seconds !== 30 && seconds !== 60 && seconds !== 90 && seconds !== 120)) return null;
    return { grip: preset, kind, layout, score: Number(score), seconds, laser: laser === '1' };
  }
  if (kind !== 'solo' || (!layout && seed !== OPENING_DISPLAY.seed)) return null;
  const plush = FLUFFYLAND_CAST.find(p => p.id === params.get('target'));
  return plush ? { grip: preset, kind, layout, target: plush.id } : null;
}
